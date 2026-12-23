// `npm run muchas-cajas`: el escenario de 30 cajas (simulador/muchas-cajas.ts) entero, con un
// solo comando, para ver la web con muchas estaciones:
//
// 1. siembra una base propia (`datos/muchas-cajas.db`; la de siempre no se toca) con las 30
//    cajas, sus cultivos, tareas, alertas y 24 h de lecturas (scripts/sembrar-muchas-cajas.ts);
// 2. levanta sus estaciones simuladas en los puertos 8101 a 8130 (la caída no se levanta);
// 3. arranca la web contra esa base en http://127.0.0.1:3030.
//
// Cada arranque empieza de cero: borra la base y la siembra otra vez con las fechas de ahora
// (unos 15 s), salvo con `--conservar`. Ctrl+C lo para todo. La medición de
// docs/interfaz/muchas-cajas.md se hace con tests/e2e/medir-muchas-cajas.ts.

import { spawn, type ChildProcess } from "node:child_process";
import { existsSync, mkdirSync, rmSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { DESCRIPCION_MUCHAS_CAJAS, PUERTO_BASE_MUCHAS_CAJAS, arrancarMuchasCajas, direccionesMuchasCajas } from "../simulador/muchas-cajas";
import { leerHoras, sembrarYContar } from "./sembrar-muchas-cajas";

const WEB = fileURLToPath(new URL("..", import.meta.url));
const NEXT = path.join(WEB, "node_modules", "next", "dist", "bin", "next");
const BASE_POR_DEFECTO = path.join("datos", "muchas-cajas.db");
const PUERTO_WEB = 3030;

const AYUDA = `npm run muchas-cajas -- [opciones]

Siembra y simula el escenario «muchas cajas» (${DESCRIPCION_MUCHAS_CAJAS})
y arranca la web contra él. Usa su propia base: la de siempre no se toca.

  --puerto N        Puerto de la web (por defecto ${PUERTO_WEB}).
  --puerto-cajas N  Puerto de la primera caja simulada (por defecto ${PUERTO_BASE_MUCHAS_CAJAS}); las demás, los siguientes.
  --horas N         Horas de histórico de cada caja (por defecto 24).
  --base RUTA       Base de datos del escenario (por defecto ${BASE_POR_DEFECTO}).
  --conservar       No borra ni vuelve a sembrar la base si ya existe: sigue con lo que tenía.
  --compilada       Sirve la web compilada (next start; antes, npm run build) en vez de next dev.
  --sin-web         Solo siembra y simula: la web la arrancas tú con SETOPS_DB=<base>.
  -h, --ayuda       Esta ayuda.
`;

function leerPuerto(texto: string, opcion: string): number {
  const n = Number(texto);
  if (!Number.isInteger(n) || n < 1 || n > 65_535) throw new Error(`${opcion} no vale («${texto}»): un puerto entre 1 y 65535.`);
  return n;
}

async function principal(): Promise<void> {
  const { values } = parseArgs({
    options: {
      puerto: { type: "string", default: String(PUERTO_WEB) },
      "puerto-cajas": { type: "string", default: String(PUERTO_BASE_MUCHAS_CAJAS) },
      horas: { type: "string" },
      base: { type: "string", default: BASE_POR_DEFECTO },
      conservar: { type: "boolean", default: false },
      compilada: { type: "boolean", default: false },
      "sin-web": { type: "boolean", default: false },
      ayuda: { type: "boolean", short: "h", default: false },
    },
  });
  if (values.ayuda) {
    console.log(AYUDA);
    return;
  }
  const puertoWeb = leerPuerto(values.puerto, "--puerto");
  const puertoCajas = leerPuerto(values["puerto-cajas"], "--puerto-cajas");
  const horas = leerHoras(values.horas);
  const base = path.resolve(values.base);

  if (values.conservar && existsSync(base)) {
    console.log(`Se conserva la base ${base} (sin --conservar se borra y se siembra de nuevo).`);
  } else {
    mkdirSync(path.dirname(base), { recursive: true });
    for (const sufijo of ["", "-wal", "-shm", "-journal"]) rmSync(`${base}${sufijo}`, { force: true });
    sembrarYContar(base, horas, { direcciones: direccionesMuchasCajas(puertoCajas) });
  }

  const cajas = await arrancarMuchasCajas({ puertoBase: puertoCajas });
  console.log(`${cajas.simuladores.length} estaciones simuladas entre 127.0.0.1:${puertoCajas} y :${puertoCajas + Object.keys(cajas.direcciones).length - 1}.`);

  let web: ChildProcess | null = null;
  let parando = false;
  const parar = async (codigo: number) => {
    if (parando) return;
    parando = true;
    console.log("\nParando el escenario…");
    if (web && web.exitCode === null) {
      const salida = new Promise<void>((ok) => web!.once("exit", () => ok()));
      web.kill("SIGTERM");
      await Promise.race([salida, new Promise((ok) => setTimeout(ok, 5_000))]);
    }
    await cajas.parar();
    process.exit(codigo);
  };
  process.on("SIGINT", () => void parar(0));
  process.on("SIGTERM", () => void parar(0));

  if (values["sin-web"]) {
    console.log(`Sin web. Para verlas: SETOPS_DB=${base} SETOPS_MDNS=no npm run dev`);
    return;
  }
  // Sin mDNS ni salidas a internet: solo las 30 cajas del escenario, todo en esta máquina.
  const env = { ...process.env, SETOPS_DB: base, SETOPS_MDNS: "no", SETOPS_BUSCAR_VERSIONES: "no", NEXT_TELEMETRY_DISABLED: "1" };
  delete (env as Record<string, string | undefined>).SETOPS_DEMO;
  const orden = values.compilada ? ["start", "-p", String(puertoWeb), "-H", "127.0.0.1"] : ["dev", "-p", String(puertoWeb), "-H", "127.0.0.1"];
  web = spawn(process.execPath, [NEXT, ...orden], { cwd: WEB, env, stdio: "inherit" });
  web.once("exit", (codigo) => void parar(codigo ?? 0));
  console.log(`La web del escenario: http://127.0.0.1:${puertoWeb}/inicio (Ctrl+C para pararlo todo).`);
}

principal().catch((e: unknown) => {
  console.error(e instanceof Error ? e.message : String(e));
  process.exit(1);
});
