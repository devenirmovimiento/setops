// Entorno de las pruebas de extremo a extremo: estaciones simuladas, una base de datos
// temporal con ellas dadas de alta y la web compilada sirviendo con `next start`.
// Todo en 127.0.0.1 y en puertos libres; nada sale a la red. `parar()` cierra los
// procesos y borra los temporales.

import { spawn, type ChildProcess } from "node:child_process";
import { existsSync, mkdtempSync, readdirSync, rmSync, statSync } from "node:fs";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { arrancarSimulador, type OpcionesSimulador, type SimuladorEnMarcha } from "../../simulador/estacion-simulada";
import type { DatabaseSync } from "node:sqlite";
import { abrirBaseDeDatos } from "../../src/lib/db";
import { guardarEstacion } from "../../src/lib/estaciones";

const WEB = fileURLToPath(new URL("../..", import.meta.url));
const NEXT = path.join(WEB, "node_modules", "next", "dist", "bin", "next");

/** Variables de entorno de los procesos hijos. */
type Entorno = Record<string, string | undefined>;

export interface EstacionDeAlta {
  id: number;
  nombre: string;
  sim: SimuladorEnMarcha;
}

/** Opciones de `fetch` y, aparte, la cabecera `Cookie` que mandar. */
export type OpcionesPedir = RequestInit & { cookie?: string };

export interface EntornoE2E {
  url: string;
  /** La base de `SETOPS_DB` del proceso de la web (la que sembró `sembrar`). */
  base: string;
  estaciones: Record<string, EstacionDeAlta>;
  /**
   * `fetch` a la web con la ruta relativa (y, si se dan, las opciones de `fetch`). Sin
   * `cookie` va sin cookies, como un navegador nuevo; con ella (`"setops_tema=oscuro"`),
   * la manda en la cabecera `Cookie`.
   */
  pedir: (ruta: string, opciones?: OpcionesPedir) => Promise<Response>;
  parar: () => Promise<void>;
}

/** Un puerto TCP libre en 127.0.0.1. */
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

/** Fecha de modificación más reciente de los archivos de una carpeta (recursivo). */
function ultimaModificacion(ruta: string): number {
  const st = statSync(ruta);
  if (!st.isDirectory()) return st.mtimeMs;
  let max = st.mtimeMs;
  for (const e of readdirSync(ruta)) max = Math.max(max, ultimaModificacion(path.join(ruta, e)));
  return max;
}

/** Hay que compilar si no hay compilación o si `src/` o la configuración son más nuevos que ella. */
function hayQueCompilar(): boolean {
  const buildId = path.join(WEB, ".next", "BUILD_ID");
  if (!existsSync(buildId)) return true;
  const compilado = statSync(buildId).mtimeMs;
  // scripts/ y simulador/ también: el modo demo los lleva dentro (src/lib/demo-arranque.ts).
  const fuentes = ["src", "scripts", "simulador", "next.config.ts", "package-lock.json"].map((f) => path.join(WEB, f));
  return fuentes.some((f) => existsSync(f) && ultimaModificacion(f) > compilado);
}

function ejecutarNext(args: string[], env: Entorno, salida: string[]): ChildProcess {
  // Grupo de procesos propio (detached) para poder cerrar también los hijos de Next.
  const hijo = spawn(process.execPath, [NEXT, ...args], {
    cwd: WEB,
    // Vitest pone NODE_ENV=test; next build y next start lo quieren en production.
    env: { ...env, NODE_ENV: "production" },
    detached: true, stdio: ["ignore", "pipe", "pipe"] });
  const guardar = (d: Buffer) => {
    salida.push(d.toString());
    if (salida.length > 400) salida.shift();
  };
  hijo.stdout?.on("data", guardar);
  hijo.stderr?.on("data", guardar);
  return hijo;
}

async function compilar(env: Entorno): Promise<void> {
  const salida: string[] = [];
  const hijo = ejecutarNext(["build"], env, salida);
  const codigo = await new Promise<number | null>((ok) => hijo.once("exit", (c) => ok(c)));
  if (codigo !== 0) throw new Error(`next build ha fallado (código ${codigo}):\n${salida.join("")}`);
}

async function cerrar(hijo: ChildProcess): Promise<void> {
  if (hijo.exitCode !== null || hijo.signalCode !== null || hijo.pid === undefined) return;
  const salido = new Promise<void>((ok) => hijo.once("exit", () => ok()));
  const matar = (senal: NodeJS.Signals) => {
    try {
      process.kill(-hijo.pid!, senal);
    } catch {
      // Ya no existe.
    }
  };
  matar("SIGTERM");
  const aTiempo = await Promise.race([salido.then(() => true), new Promise<boolean>((ok) => setTimeout(() => ok(false), 5000))]);
  if (!aTiempo) {
    matar("SIGKILL");
    await salido;
  }
}

async function esperarSalud(url: string, hijo: ChildProcess, salida: string[], limite_ms = 60_000): Promise<void> {
  const fin = Date.now() + limite_ms;
  while (Date.now() < fin) {
    if (hijo.exitCode !== null) throw new Error(`next start ha terminado (código ${hijo.exitCode}):\n${salida.join("")}`);
    try {
      const r = await fetch(`${url}/api/salud`, { signal: AbortSignal.timeout(2000) });
      if (r.ok) return;
    } catch {
      // Aún no escucha.
    }
    await new Promise((ok) => setTimeout(ok, 250));
  }
  throw new Error(`La web no responde en ${url}/api/salud tras ${limite_ms} ms:\n${salida.join("")}`);
}

/**
 * Arranca un simulador por estación, las da de alta en una base temporal (como haría el
 * formulario con su `/api/info`), compila la web si hace falta y la sirve con `next start`.
 * `sembrar`, si se da, escribe datos de partida (cultivos, recetas…) en la base antes de arrancar.
 * `variables` se añaden al entorno de `next start` (p. ej. `SETOPS_CLAVE`), no al de la compilación.
 */
export async function arrancarEntorno(
  estaciones: OpcionesSimulador[],
  sembrar?: (db: DatabaseSync, estaciones: Record<string, EstacionDeAlta>) => void,
  variables: Record<string, string> = {},
): Promise<EntornoE2E> {
  const temporal = mkdtempSync(path.join(os.tmpdir(), "setops-e2e-"));
  const sims: SimuladorEnMarcha[] = [];
  let web: ChildProcess | null = null;

  const parar = async () => {
    if (web) await cerrar(web);
    await Promise.all(sims.map((s) => s.parar()));
    rmSync(temporal, { recursive: true, force: true });
  };

  try {
    const env: Entorno = {
      ...process.env,
      SETOPS_DB: path.join(temporal, "setops.db"),
      SETOPS_MDNS: "no",
      NEXT_TELEMETRY_DISABLED: "1",
    };

    const db = abrirBaseDeDatos(env.SETOPS_DB!);
    const deAlta: Record<string, EstacionDeAlta> = {};
    try {
      for (const opciones of estaciones) {
        const sim = await arrancarSimulador({ calentamiento_s: 180, ...opciones, host: "127.0.0.1", puerto: 0 });
        // En consigna: recién arrancada se pasa un poco y saldría el aviso de condensación. A los
        // 180 s está en el reposo de la segunda ráfaga, con su niebla ya en el aire.
        sim.estacion.humedad_pct = 90;
        sims.push(sim);
        const { estacion } = guardarEstacion(sim.estacion.info(), `127.0.0.1:${sim.puerto}`, "manual", db);
        deAlta[opciones.nombre] = { id: estacion.id, nombre: estacion.nombre, sim };
      }
      sembrar?.(db, deAlta);
    } finally {
      db.close();
    }

    // La compilación también ejecuta instrumentation.ts: con su propia base, para no tocar datos/.
    if (hayQueCompilar()) await compilar({ ...env, SETOPS_DB: path.join(temporal, "compilacion.db") });

    const puerto = await puertoLibre();
    const url = `http://127.0.0.1:${puerto}`;
    const salida: string[] = [];
    web = ejecutarNext(["start", "-p", String(puerto), "-H", "127.0.0.1"], { ...env, ...variables }, salida);
    await esperarSalud(url, web, salida);

    return {
      url,
      base: env.SETOPS_DB!,
      estaciones: deAlta,
      pedir: (ruta, { cookie, ...opciones } = {}) => {
        const cabeceras = new Headers(opciones.headers);
        if (cookie) cabeceras.set("cookie", cookie);
        return fetch(`${url}${ruta}`, { signal: AbortSignal.timeout(15_000), ...opciones, headers: cabeceras });
      },
      parar,
    };
  } catch (e) {
    await parar();
    throw e;
  }
}
