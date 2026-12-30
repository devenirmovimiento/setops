// `npm run medir:escrituras -- [--minutos N] [--cajas 1,30]`: cuánto escribe la web en disco sin
// que nadie la toque, con cajas simuladas y la web compilada. Saca por la salida, en Markdown y
// por hora: las sincronizaciones (fsync y fdatasync) y los bytes de la base y de su WAL, lo que
// dice el núcleo que ha ido al disco (`write_bytes` de /proc/<pid>/io) y qué tablas se escriben.
//
// Mide minutos enteros (uno por defecto) y lo lleva a una hora. Lo que pasa cada más tiempo no
// se ve en un minuto: con `--minutos 30` entran también las medidas del disco y el volcado del WAL
// (src/lib/disco.ts).
//
// Solo en Linux y con un compilador de C (`cc`): cuenta con tests/e2e/contar-escrituras.c. La
// base va en `datos/`, dentro de web/, y no en la carpeta temporal, que suele estar en memoria.

import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import net from "node:net";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { sembrarMuchasCajas } from "../../scripts/sembrar-muchas-cajas";
import { arrancarMuchasCajas } from "../../simulador/muchas-cajas";
import { compilarContador } from "./contador-escrituras";
import { arrancarEntorno } from "./entorno";

const AQUI = path.dirname(fileURLToPath(import.meta.url));
const DATOS = path.resolve(AQUI, "..", "..", "datos");
/** Lo que se espera antes de medir: el arranque, el mantenimiento y los primeros sondeos. */
const ASENTARSE_MS = 25_000;
const CLASES = ["WAL", "Base", "Otros"] as const;

async function puertoLibre(): Promise<number> {
  return new Promise((ok, ko) => {
    const s = net.createServer();
    s.once("error", ko);
    s.listen(0, "127.0.0.1", () => {
      const { port } = s.address() as net.AddressInfo;
      s.close(() => ok(port));
    });
  });
}

/** Los bytes que el núcleo ha mandado al disco por los procesos que llevan esa variable de entorno. */
function bytesAlDisco(marca: string): number {
  let total = 0;
  for (const pid of readdirSync("/proc").filter((n) => /^\d+$/.test(n))) {
    try {
      if (!readFileSync(`/proc/${pid}/environ`, "utf8").includes(marca)) continue;
      total += Number(/^write_bytes: (\d+)/m.exec(readFileSync(`/proc/${pid}/io`, "utf8"))?.[1] ?? 0);
    } catch {
      // Ha terminado o es de otra persona.
    }
  }
  return total;
}

interface CuentaTablas {
  transacciones: number;
  tablas: Record<string, { sentencias: number; filas: number; sueltas: number }>;
}

async function medir(cajas: number, minutos: number, biblioteca: string, carpeta: string): Promise<string> {
  const archivo = path.join(carpeta, `cuentas-${cajas}`);
  writeFileSync(archivo, Buffer.alloc(9 * 8));
  const leer = () => Array.from(new BigInt64Array(new Uint8Array(readFileSync(archivo)).buffer), Number);
  const puerto = await puertoLibre();
  const variables = {
    LD_PRELOAD: biblioteca,
    SETOPS_CONTAR_CARPETA: carpeta,
    SETOPS_CONTAR_ARCHIVO: archivo,
    NODE_OPTIONS: `--import ${path.join(AQUI, "contar-tablas.mjs")}`,
    SETOPS_CONTAR_TABLAS_PUERTO: String(puerto),
    SETOPS_BUSCAR_VERSIONES: "no",
  };
  const muchas = cajas === 30 ? await arrancarMuchasCajas({ puertoBase: 0 }) : null;
  const entorno = muchas
    ? await arrancarEntorno([], (db) => void sembrarMuchasCajas(db, { horas: 24, direcciones: muchas.direcciones }), variables)
    : await arrancarEntorno(Array.from({ length: cajas }, (_, i) => ({ nombre: `medida-${i + 1}` })), undefined, variables);
  try {
    await new Promise((ok) => setTimeout(ok, ASENTARSE_MS));
    await fetch(`http://127.0.0.1:${puerto}/reiniciar`);
    const antes = leer();
    const discoAntes = bytesAlDisco(`SETOPS_CONTAR_ARCHIVO=${archivo}`);
    await new Promise((ok) => setTimeout(ok, minutos * 60_000));
    const cuentas = leer().map((n, i) => n - antes[i]);
    const disco = bytesAlDisco(`SETOPS_CONTAR_ARCHIVO=${archivo}`) - discoAntes;
    const { transacciones, tablas } = (await (await fetch(`http://127.0.0.1:${puerto}/`)).json()) as CuentaTablas;
    const hora = (n: number) => Math.round((n * 60) / minutos).toLocaleString("es-ES");
    const megas = (n: number) => `${((n * 60) / minutos / 1024 ** 2).toFixed(1)} MB`;
    const lineas = [
      `## ${cajas} ${cajas === 1 ? "caja" : "cajas"}, por hora (medido en ${minutos} min)\n`,
      "| Archivo | Sincronizaciones | Escrituras | Bytes escritos |",
      "|---|---:|---:|---:|",
      ...CLASES.map((c, i) => `| ${c} | ${hora(cuentas[i * 3])} | ${hora(cuentas[i * 3 + 1])} | ${megas(cuentas[i * 3 + 2])} |`),
      `| **Total** | **${hora(cuentas[0] + cuentas[3] + cuentas[6])}** | ${hora(cuentas[1] + cuentas[4] + cuentas[7])} | ${megas(cuentas[2] + cuentas[5] + cuentas[8])} |`,
      `\nAl disco según el núcleo (\`write_bytes\`): ${megas(disco)}. Transacciones de varias sentencias: ${hora(transacciones)}.\n`,
      "| Tabla | Sentencias que escriben | De ellas, sueltas | Filas |",
      "|---|---:|---:|---:|",
      ...Object.entries(tablas)
        .sort((a, b) => b[1].sentencias - a[1].sentencias)
        .map(([t, c]) => `| \`${t}\` | ${hora(c.sentencias)} | ${hora(c.sueltas)} | ${hora(c.filas)} |`),
    ];
    return lineas.join("\n");
  } finally {
    await entorno.parar();
    await muchas?.parar();
  }
}

async function principal(): Promise<void> {
  const { values } = parseArgs({ options: { minutos: { type: "string", default: "1" }, cajas: { type: "string", default: "1,30" } } });
  const minutos = Number(values.minutos);
  const cajas = values.cajas.split(",").map(Number);
  if (!Number.isInteger(minutos) || minutos < 1) throw new Error("--minutos: un número entero, 1 o más.");
  if (cajas.some((n) => !Number.isInteger(n) || n < 1)) throw new Error("--cajas: números separados por comas (con 30, el escenario «muchas cajas»).");
  mkdirSync(DATOS, { recursive: true });
  const carpeta = mkdtempSync(path.join(DATOS, "medir-escrituras-"));
  process.env.TMPDIR = carpeta;
  try {
    const biblioteca = compilarContador(carpeta);
    if (!biblioteca) throw new Error("Hace falta Linux y un compilador de C (`cc`).");
    // Las dos a la vez: cada una tiene su proceso, su base y sus cuentas.
    for (const tabla of await Promise.all(cajas.map((n) => medir(n, minutos, biblioteca, carpeta)))) console.log(`${tabla}\n`);
  } finally {
    rmSync(carpeta, { recursive: true, force: true });
  }
}

await principal();
