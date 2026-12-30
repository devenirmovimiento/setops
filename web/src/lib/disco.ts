// El trabajo lento con el disco, en otro hilo: con `node:sqlite` toda llamada es síncrona y,
// con una tarjeta SD saturada, una sola sincronización puede tener la web entera parada
// durante segundos. Aquí van:
//
// - la medida: cada 10 min sincroniza el WAL y apunta lo que ha tardado (src/lib/disco-medidas.ts,
//   que enseña «Sistema»). De paso, lleva al disco lo que `enSegundoPlano` (src/lib/db/segundo-plano.ts)
//   haya dejado pendiente;
// - el volcado del WAL a la base (`wal_checkpoint(PASSIVE)`), cada 30 min. SQLite lo haría en la
//   conexión de la web, dentro de la escritura a la que le tocara; ahí queda solo de reserva, a
//   los `PAGINAS_RESERVA`;
// - la copia de la base y su comprobación (`copiarBaseEnHilo`), que la leen entera.
//
// Los hilos son código en una cadena y no un archivo: así no dependen de cómo empaqueta Next.

import path from "node:path";
import type { DatabaseSync } from "node:sqlite";
import { Worker } from "node:worker_threads";
import { db as dbCompartida, rutaBaseDeDatos } from "./db";
import { UMBRAL_DISCO_LENTO_MS, acabarMedida, empezarMedida, textoTiempoDisco } from "./disco-medidas";

export const PERIODO_MEDIDA_MS = 10 * 60_000;
/** Cada cuántas medidas se vuelca además el WAL. */
export const MEDIDAS_POR_VOLCADO = 3;
/** La primera medida, tras el arranque. */
const PRIMERA_MEDIDA_MS = 10_000;
/** Páginas del WAL a las que la conexión de la web lo vuelca ella misma, si el hilo no ha podido (unos 32 MB). */
export const PAGINAS_RESERVA = 8_000;

const CODIGO_MEDIDA = `
const { parentPort, workerData } = require("node:worker_threads");
const fs = require("node:fs");
const { DatabaseSync } = require("node:sqlite");
parentPort.on("message", ({ volcar }) => {
  try {
    let ms = null;
    const inicio = performance.now();
    if (volcar) {
      const db = new DatabaseSync(workerData.ruta);
      try {
        db.prepare("PRAGMA wal_checkpoint(PASSIVE)").get();
      } finally {
        db.close();
      }
      ms = performance.now() - inicio;
    } else if (fs.existsSync(workerData.ruta + "-wal")) {
      // Solo el WAL: abrir y cerrar aquí la base misma soltaría los candados de SQLite en ella.
      const fd = fs.openSync(workerData.ruta + "-wal", "r+");
      try {
        fs.fdatasyncSync(fd);
      } finally {
        fs.closeSync(fd);
      }
      ms = performance.now() - inicio;
    }
    parentPort.postMessage({ ms });
  } catch (e) {
    parentPort.postMessage({ ms: null, error: e.message });
  }
});
`;

const CODIGO_COPIA = `
const { parentPort, workerData } = require("node:worker_threads");
const fs = require("node:fs");
const { DatabaseSync } = require("node:sqlite");
const db = new DatabaseSync(workerData.ruta);
try {
  db.exec("PRAGMA busy_timeout = 5000");
  db.prepare("VACUUM INTO ?").run(workerData.destino);
} finally {
  db.close();
}
if (workerData.comprobar) {
  const copia = new DatabaseSync(workerData.destino, { readOnly: true });
  try {
    const mensajes = copia.prepare("PRAGMA integrity_check").all().map((f) => f.integrity_check);
    if (mensajes.length !== 1 || mensajes[0] !== "ok") {
      throw new Error("la copia no pasa la comprobación de integridad: " + mensajes.slice(0, 3).join("; "));
    }
  } finally {
    copia.close();
  }
  // VACUUM INTO no sincroniza: sin esto, un corte de luz podría dejar una copia vacía con su nombre bueno.
  const fd = fs.openSync(workerData.destino, "r+");
  try {
    fs.fsyncSync(fd);
  } finally {
    fs.closeSync(fd);
  }
}
parentPort.postMessage("hecha");
`;

/** El archivo de la conexión, o `null` si está en memoria. */
function archivoDe(db: DatabaseSync): string | null {
  const filas = db.prepare("PRAGMA database_list").all() as { name: string; file: string }[];
  return filas.find((f) => f.name === "main")?.file || null;
}

/**
 * Escribe en `destino` (que no puede existir) una copia coherente de la base sin parar la web. Con
 * `comprobar`, le pasa además `integrity_check` y la deja en el disco antes de volver.
 */
export async function copiarBaseEnHilo(db: DatabaseSync, destino: string, comprobar: boolean): Promise<void> {
  const ruta = archivoDe(db);
  if (ruta === null) {
    // En memoria (los tests) otro hilo no la ve: la escribe esta misma conexión.
    db.prepare("VACUUM INTO ?").run(destino);
    return;
  }
  await new Promise<void>((bien, mal) => {
    const hilo = new Worker(CODIGO_COPIA, { eval: true, workerData: { ruta, destino: path.resolve(destino), comprobar } });
    let hecha = false;
    hilo.once("message", () => (hecha = true));
    hilo.once("error", mal);
    hilo.once("exit", (codigo) => (hecha ? bien() : mal(new Error(`la copia se ha cortado (código ${codigo})`))));
  });
}

const global_ = globalThis as unknown as { __setopsHiloDisco?: { parar: () => Promise<void> } };

export interface OpcionesDisco {
  db?: DatabaseSync;
  ruta?: string;
  primera_ms?: number;
  periodo_ms?: number;
}

/** Arranca las medidas y los volcados. Devuelve con qué pararlos (para tests). */
export function iniciarDisco(o: OpcionesDisco = {}): () => Promise<void> {
  if (global_.__setopsHiloDisco) return global_.__setopsHiloDisco.parar;
  const db = o.db ?? dbCompartida();
  const ruta = o.ruta ?? rutaBaseDeDatos();
  let hilo: Worker | null = null;
  let ocupado = false;
  let vueltas = 0;

  const alAcabar = (ms: number | null, error?: string) => {
    ocupado = false;
    acabarMedida(ms);
    if (error) console.warn(`[setops] Disco: no se ha podido medir o volcar el WAL: ${error}`);
    // Solo en la consola del proceso y sin el prefijo: con él iría al registro de errores, que es
    // otra escritura en un disco que no puede con las que tiene.
    else if (ms !== null && ms >= UMBRAL_DISCO_LENTO_MS) console.warn(`Disco lento: guardar ha tardado ${textoTiempoDisco(ms)}.`);
  };
  const crear = (): Worker => {
    const w = new Worker(CODIGO_MEDIDA, { eval: true, workerData: { ruta } });
    w.unref();
    w.on("message", ({ ms, error }: { ms: number | null; error?: string }) => alAcabar(ms, error));
    w.on("error", (e) => {
      hilo = null;
      alAcabar(null, (e as Error).message);
    });
    return w;
  };
  const medir = () => {
    // La anterior sigue esperando al disco: «Sistema» ya cuenta lo que lleva.
    if (ocupado) return;
    ocupado = true;
    vueltas++;
    empezarMedida();
    try {
      hilo ??= crear();
      hilo.postMessage({ volcar: vueltas % MEDIDAS_POR_VOLCADO === 0 });
    } catch (e) {
      alAcabar(null, (e as Error).message);
    }
  };

  db.exec(`PRAGMA wal_autocheckpoint = ${PAGINAS_RESERVA}`);
  const primera = setTimeout(medir, o.primera_ms ?? PRIMERA_MEDIDA_MS);
  const periodo = setInterval(medir, o.periodo_ms ?? PERIODO_MEDIDA_MS);
  primera.unref();
  periodo.unref();
  const parar = async () => {
    clearTimeout(primera);
    clearInterval(periodo);
    global_.__setopsHiloDisco = undefined;
    await hilo?.terminate();
  };
  global_.__setopsHiloDisco = { parar };
  return parar;
}
