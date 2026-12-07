// Servidor HTTP del actualizador de setops (Node, sin dependencias). Pone las piezas de
// verdad a la lógica de logica.mjs: `docker` con execFile (lista de argumentos, nunca un
// intérprete de órdenes), el .env y el estado en la carpeta de la instalación, y la salud
// de la web por la red interna de Compose.
//
//   node servidor.mjs          servidor en el puerto 8080 (solo en la red interna)
//   node servidor.mjs relevo   recrea el servicio del actualizador con su imagen nueva y sale
//
// Configuración (variables de entorno, ver instalacion/docker-compose.yml):
//   SETOPS_ACTUALIZADOR_TOKEN   token compartido con la web, 32 caracteres o más
//   SETOPS_PROYECTO_DIR         carpeta de la instalación (docker-compose.yml y .env), ruta absoluta
//   SETOPS_IMAGEN, SETOPS_IMAGEN_ACTUALIZADOR, SETOPS_SERVICIO, SETOPS_SERVICIO_ACTUALIZADOR,
//   SETOPS_COMPOSE_PROYECTO, SETOPS_WEB_URL, SETOPS_ACTUALIZADOR_PUERTO (opcionales)

import { execFile } from "node:child_process";
import { createHash, randomUUID, timingSafeEqual } from "node:crypto";
import { readFile, rename, rm, writeFile, stat } from "node:fs/promises";
import { createServer } from "node:http";
import { hostname } from "node:os";
import { atender, crearActualizador, crearControlAcceso, leerConfig } from "./logica.mjs";

const registrar = (m) => console.log(`[actualizador] ${m}`);

let config;
try {
  config = leerConfig(process.env);
} catch (e) {
  console.error(`[actualizador] No arranca: ${e.message}`);
  process.exit(1);
}

const rutaEnv = `${config.directorio}/.env`;
const rutaEstado = `${config.directorio}/.actualizador-estado.json`;

// El entorno de `docker`: solo lo imprescindible. Compose interpola el docker-compose.yml con
// las variables del entorno antes que con las del .env; si heredara las de este proceso,
// una versión de aquí taparía la que se acaba de escribir en el .env.
const entornoDocker = Object.fromEntries(
  ["PATH", "HOME", "DOCKER_CONFIG", "DOCKER_HOST"].filter((k) => process.env[k]).map((k) => [k, process.env[k]]),
);

function docker(args) {
  return new Promise((resolver) => {
    execFile("docker", args, { env: entornoDocker, maxBuffer: 4 * 1024 * 1024, timeout: 15 * 60_000 }, (error, stdout, stderr) => {
      const salida = `${stdout ?? ""}${stderr ?? ""}`;
      resolver({ codigo: error ? (typeof error.code === "number" ? error.code : 1) : 0, salida });
    });
  });
}

/** Escribe `ruta` de golpe: temporal en la misma carpeta y renombrar, con los permisos del original. */
async function escribirAtomico(ruta, texto, modoPorDefecto = 0o600) {
  let modo = modoPorDefecto;
  try {
    modo = (await stat(ruta)).mode & 0o777;
  } catch {
    // No existía.
  }
  const temporal = `${ruta}.${randomUUID()}.tmp`;
  try {
    await writeFile(temporal, texto, { mode: modo });
    await rename(temporal, ruta);
  } catch (e) {
    await rm(temporal, { force: true }).catch(() => {});
    throw e;
  }
}

async function salud() {
  const r = await fetch(`${config.urlWeb}/api/salud`, { signal: AbortSignal.timeout(5000), cache: "no-store" });
  const datos = await r.json().catch(() => null);
  return datos && typeof datos === "object" ? { ok: datos.ok === true, version: typeof datos.version === "string" ? datos.version : null } : null;
}

/** El proyecto de Compose de este mismo contenedor (su etiqueta), para no adivinarlo por la carpeta. */
async function proyectoPropio() {
  const r = await docker(["inspect", "--format", '{{index .Config.Labels "com.docker.compose.project"}}', hostname()]);
  const nombre = r.codigo === 0 ? r.salida.trim() : "";
  return /^[a-z0-9][a-z0-9_-]*$/.test(nombre) ? nombre : null;
}

const sha = (t) => createHash("sha256").update(String(t)).digest();
const compararSecreto = (a, b) => timingSafeEqual(sha(a), sha(b));

const actualizador = crearActualizador(config, {
  docker,
  leerEnv: () => readFile(rutaEnv, "utf8"),
  escribirEnv: (texto) => escribirAtomico(rutaEnv, texto),
  leerEstado: async () => {
    try {
      return JSON.parse(await readFile(rutaEstado, "utf8"));
    } catch {
      return null;
    }
  },
  guardarEstado: (estado) => escribirAtomico(rutaEstado, `${JSON.stringify(estado, null, 2)}\n`, 0o600),
  salud,
  proyectoPropio,
  dormir: (ms) => new Promise((r) => setTimeout(r, ms)),
  ahora: () => Date.now(),
  registrar,
});

if (process.argv[2] === "relevo") {
  actualizador
    .relevo()
    .then(() => {
      registrar("relevo hecho");
      process.exit(0);
    })
    .catch((e) => {
      registrar(`relevo fallido: ${e.message}`);
      process.exit(1);
    });
} else {
  const acceso = crearControlAcceso(config.token, compararSecreto, Date.now);
  const puerto = Number(process.env.SETOPS_ACTUALIZADOR_PUERTO) || 8080;
  const servidor = createServer((req, res) => {
    const responder = (estado, cuerpo) => {
      res.writeHead(estado, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" });
      res.end(JSON.stringify(cuerpo));
    };
    let cuerpo = "";
    let demasiado = false;
    req.setEncoding("utf8");
    req.on("data", (trozo) => {
      if (demasiado) return;
      cuerpo += trozo;
      if (cuerpo.length > 4096) {
        demasiado = true;
        responder(413, { error: "grande" });
        req.destroy();
      }
    });
    req.on("end", () => {
      if (demasiado) return;
      const ruta = (req.url ?? "/").split("?")[0];
      atender(actualizador, acceso, { metodo: req.method, ruta, autorizacion: req.headers.authorization, cuerpo })
        .then((r) => responder(r.estado, r.cuerpo))
        .catch((e) => {
          registrar(`error: ${e.message}`);
          responder(500, { error: "interno" });
        });
    });
  });
  servidor.requestTimeout = 10_000;
  servidor.listen(puerto, "0.0.0.0", () => registrar(`versión ${config.version}, escuchando en el puerto ${puerto} de la red interna`));
}
