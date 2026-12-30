// Copia de seguridad de la base de datos en caliente. `VACUUM INTO` escribe una copia
// coherente (una foto de un instante, sin el WAL a medias) en un archivo temporal, que
// se envía y se borra. La web sigue funcionando y guardando lecturas mientras tanto.

import { mkdtemp, open, rm, type FileHandle } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import type { DatabaseSync } from "node:sqlite";
import { db as dbCompartida, rutaBaseDeDatos } from "./db";
import { modoDemo } from "./demo";
import { copiarBaseEnHilo } from "./disco";
import { anotarSucesoWeb } from "./sucesos-web";
import { partesLocales, zonaHoraria } from "./zona-horaria";

const TROZO = 64 * 1024;

const dos = (n: number) => String(n).padStart(2, "0");

/** `setops-copia-2026-12-03-1015.db`, con la hora en la zona de la web. */
export function nombreCopia(ahora_s: number, zona: string): string {
  const p = partesLocales(Math.floor(ahora_s), zona);
  return `setops-copia-${p.anio}-${dos(p.mes)}-${dos(p.dia)}-${dos(p.hora)}${dos(p.minuto)}.db`;
}

/** La copia de antes de restablecer la instalación (src/lib/restablecer.ts), con segundos: nunca pisa otra. */
export const PATRON_COPIA_RESTABLECER = /^setops-antes-de-restablecer-\d{4}-\d{2}-\d{2}-\d{6}\.db$/;

export function nombreCopiaRestablecer(ahora_s: number, zona: string): string {
  const base = nombreCopia(ahora_s, zona).replace("setops-copia-", "setops-antes-de-restablecer-");
  return base.replace(/\.db$/, `${dos(Math.floor(ahora_s) % 60)}.db`);
}

/** Junto a la base: es lo que hay siempre, también sin copias programadas. */
export function carpetaCopiasRestablecer(): string {
  return path.dirname(rutaBaseDeDatos());
}

/**
 * Escribe en `ruta` una copia coherente de la base con `VACUUM INTO`. `ruta` no puede
 * existir (SQLite se niega a sobrescribir). Para la web mientras dura: solo para las copias de
 * antes de actualizar o de restablecer, que tienen que acabar antes de seguir. La descarga y las
 * programadas van en otro hilo (`copiarBaseEnHilo`, src/lib/disco.ts).
 */
export function volcarBase(db: DatabaseSync, ruta: string): void {
  db.prepare("VACUUM INTO ?").run(ruta);
}

export interface OpcionesCopia {
  db?: DatabaseSync;
  zona?: string;
  ahora_s?: number;
  /** Carpeta donde crear la temporal (por defecto la del sistema, `TMPDIR`). */
  dirTemporal?: string;
}

/**
 * Respuesta de `GET /api/copia`: el archivo SQLite completo como descarga, o 500 si no se
 * pudo hacer la copia. La carpeta temporal se borra en cuanto se abre el archivo (en
 * Linux se sigue leyendo por el descriptor) y, si eso falla, al terminar o cortar la descarga.
 */
export async function respuestaCopia(opciones: OpcionesCopia = {}): Promise<Response> {
  // En la demo no se entrega la base ni se hace un VACUUM por visita (el proxy ya da 403).
  if (modoDemo()) {
    return Response.json(
      { error: "demo", mensaje: "En la demo no se descarga la copia de la base de datos." },
      { status: 403, headers: { "Cache-Control": "no-store" } },
    );
  }
  const db = opciones.db ?? dbCompartida();
  const zona = opciones.zona ?? zonaHoraria();
  const ahora_s = opciones.ahora_s ?? Date.now() / 1000;
  const fallo = (e: unknown) => {
    console.error("No se pudo hacer la copia de la base de datos:", e);
    return Response.json(
      { error: `No se pudo hacer la copia de la base de datos: ${(e as Error).message}` },
      { status: 500, headers: { "Cache-Control": "no-store" } },
    );
  };
  let carpeta: string;
  try {
    carpeta = await mkdtemp(path.join(opciones.dirTemporal ?? tmpdir(), "setops-copia-"));
  } catch (e) {
    return fallo(e);
  }
  let borrada = false;
  const borrar = async () => {
    if (borrada) return;
    try {
      await rm(carpeta, { recursive: true, force: true });
      borrada = true;
    } catch {
      // Archivo aún abierto en un sistema que no deja borrarlo: se reintenta al cerrar.
    }
  };

  let archivo: FileHandle;
  let tamano: number;
  try {
    const ruta = path.join(carpeta, "setops.db");
    await copiarBaseEnHilo(db, ruta, false);
    archivo = await open(ruta, "r");
    // Después de volcar: la copia no lleva su propio apunte. Queda en la actividad (/actividad).
    anotarSucesoWeb(
      { tipo: "copia_descargada", gravedad: "info", mensaje: "Copia de seguridad descargada desde la web", datos: { archivo: nombreCopia(ahora_s, zona) } },
      ahora_s,
      db,
    );
    tamano = (await archivo.stat()).size;
  } catch (e) {
    await borrar();
    return fallo(e);
  }
  await borrar();

  let cerrado = false;
  const cerrar = async () => {
    if (cerrado) return;
    cerrado = true;
    await archivo.close().catch(() => {});
    await borrar();
  };

  const cuerpo = new ReadableStream<Uint8Array>({
    async pull(controlador) {
      try {
        const buffer = new Uint8Array(TROZO);
        const { bytesRead } = await archivo.read(buffer, 0, TROZO, null);
        if (bytesRead === 0) {
          await cerrar();
          controlador.close();
          return;
        }
        controlador.enqueue(buffer.subarray(0, bytesRead));
      } catch (e) {
        await cerrar();
        controlador.error(e);
      }
    },
    async cancel() {
      await cerrar();
    },
  });

  return new Response(cuerpo, {
    headers: {
      "Content-Type": "application/vnd.sqlite3",
      "Content-Length": String(tamano),
      "Content-Disposition": `attachment; filename="${nombreCopia(ahora_s, zona)}"`,
      "Cache-Control": "no-store",
    },
  });
}
