// Arranque de la imagen de la app de Home Assistant (docs/home-assistant.md). Lo lanza el
// contenedor como root y hace, en este orden:
//
// 1. Lee las opciones de la app (`/data/options.json`, que escribe el Supervisor antes de cada
//    arranque) y las pasa a las variables de siempre de la web (`entornoDeOpciones`).
// 2. Pregunta al Supervisor por qué ruta sirve Home Assistant la app (`ingress_entry`,
//    «/api/hassio_ingress/<token>») y en qué puerto la espera (`ingress_port`).
// 3. Cambia la ruta marcadora de lo compilado por la ruta base de verdad, `<ingress_entry>/setops`
//    (ruta-base.mjs).
// 4. Da la carpeta `/data` (de root, la crea el Supervisor) al usuario `setops`.
// 5. Abre el puerto de ingress con un proxy mínimo (`servidorIngress`) que solo acepta al
//    Supervisor (172.30.32.2) y pasa cada petición a Next con la ruta base delante: el
//    Supervisor se la quita, y Next, compilado con `basePath`, la espera.
// 6. Deja de ser root (pasa a `setops`) y arranca Next (`server.js`) en 127.0.0.1, en un puerto
//    libre, dentro de este mismo proceso.
//
// ¿Por qué `<ingress_entry>/setops` y no solo `<ingress_entry>`? Next escribe la raíz de la web
// sin barra final («/api/hassio_ingress/<token>»), y Home Assistant solo atiende las direcciones
// de ingress con algo detrás del token: la portada daría 404. Con un segmento más, la raíz es
// «…/<token>/setops» y todo cae dentro. `ingress_entry: setops` en config.yaml hace que el panel
// abra ahí.
//
// Para probarlo fuera de Home Assistant (tests/e2e o a mano): `SETOPS_HA_ENTRADA` y
// `SETOPS_HA_PUERTO` evitan preguntar al Supervisor, `SETOPS_HA_CLIENTES` cambia las IP
// admitidas, `SETOPS_HA_OPCIONES` el archivo de opciones y `SETOPS_HA_APP` la carpeta de la web.

import { chownSync, existsSync, lstatSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import http from "node:http";
import net from "node:net";
import path from "node:path";
import { aplicar, rutaValida } from "./ruta-base.mjs";

/** El segmento que va tras la ruta de ingress (ver arriba). Igual que `ingress_entry` de config.yaml. */
export const SEGMENTO = "/setops";
/** La única dirección de la que llegan las peticiones de ingress. */
export const IP_SUPERVISOR = "172.30.32.2";
/** Lo que el arranque deja para la comprobación de salud de la imagen (salud.mjs). */
export const ARCHIVO_ESTADO = "/tmp/setops-ha.json";

/** Variables que pone el arranque y que la opción `variables` no puede cambiar. */
const RESERVADAS = new Set(["SETOPS_RUTA_BASE", "SETOPS_HOME_ASSISTANT", "SETOPS_DB", "SETOPS_DEMO_DB"]);

const log = (texto) => console.log(`[setops] ${texto}`);
const aviso = (texto) => console.warn(`[setops] ${texto}`);

/**
 * Las variables de la web que salen de las opciones de la app. `entorno` es el del contenedor
 * (el Supervisor pone `TZ` con la zona horaria del sistema). Lo que no vale se ignora con un
 * aviso, nunca impide arrancar. Devuelve las variables y los avisos.
 */
export function entornoDeOpciones(opciones, entorno = {}) {
  const variables = {
    // Home Assistant avisa de las versiones nuevas de la app: la web no pregunta a GitHub.
    SETOPS_BUSCAR_VERSIONES: "no",
    // El firmware para actualizar las estaciones desde la web, en los datos de la app.
    SETOPS_FIRMWARE_DIR: "/data/firmware",
  };
  const avisos = [];

  for (const linea of Array.isArray(opciones.variables) ? opciones.variables : []) {
    const m = /^(SETOPS_[A-Z0-9_]+)=(.*)$/s.exec(String(linea));
    if (!m) avisos.push(`Variable ignorada (tiene que ser SETOPS_NOMBRE=valor): «${String(linea).split("=")[0]}»`);
    else if (RESERVADAS.has(m[1])) avisos.push(`Variable ignorada: ${m[1]} la pone la app.`);
    else variables[m[1]] = m[2];
  }

  const zona = typeof opciones.zona_horaria === "string" && opciones.zona_horaria.trim() ? opciones.zona_horaria.trim() : entorno.TZ;
  if (zona) variables.SETOPS_TZ = zona;

  if (Number.isInteger(opciones.retencion_dias) && opciones.retencion_dias > 0) variables.SETOPS_RETENCION_DIAS = String(opciones.retencion_dias);

  if (typeof opciones.descubrir_estaciones === "boolean") variables.SETOPS_MDNS = opciones.descubrir_estaciones ? "si" : "no";

  if (typeof opciones.clave === "string" && opciones.clave !== "") variables.SETOPS_CLAVE = opciones.clave;

  const copias = typeof opciones.carpeta_copias === "string" ? opciones.carpeta_copias.trim() : "";
  if (copias) {
    if (/^\/(share|data)\/[^\0]+$/.test(copias) && !copias.split("/").includes("..")) variables.SETOPS_COPIAS_DIR = copias;
    else avisos.push(`carpeta_copias ignorada: tiene que estar dentro de /share o de /data («${copias}»).`);
  }

  return { variables, avisos };
}

/** La ruta de ingress que da el Supervisor («/api/hassio_ingress/<token>»), si vale. */
export function entradaValida(entrada) {
  return typeof entrada === "string" && entrada !== "" && rutaValida(entrada);
}

/**
 * Qué hacer con una petición que llega del Supervisor (sin la ruta de ingress): pasarla a Next
 * con la ruta de ingress delante, o, si no es de la web (la raíz de ingress), llevar a ella.
 */
export function destinoIngress(url, entrada) {
  const ruta = url.split(/[?#]/)[0];
  if (ruta === SEGMENTO || ruta.startsWith(`${SEGMENTO}/`)) return { pasar: entrada + url };
  return { redirigir: entrada + SEGMENTO };
}

/**
 * Un `Location` de Next con la dirección interna (`http://127.0.0.1:<puerto>/…` o el host que
 * vio Next) se queda en su ruta: el navegador la completa con la de Home Assistant. Uno a
 * otro sitio, tal cual.
 */
export function limpiarLocation(location, hostsInternos) {
  let url;
  try {
    url = new URL(location);
  } catch {
    return location; // ya es una ruta
  }
  return hostsInternos.includes(url.host) ? url.pathname + url.search + url.hash : location;
}

function normalizarIp(ip) {
  return (ip ?? "").replace(/^::ffff:/, "");
}

/** El proxy del puerto de ingress (punto 5 de arriba). */
export function servidorIngress({ entrada, puertoNext, clientes = [IP_SUPERVISOR] }) {
  const servidor = http.createServer((peticion, respuesta) => {
    if (!clientes.includes(normalizarIp(peticion.socket.remoteAddress))) {
      respuesta.writeHead(403, { "Content-Type": "text/plain; charset=utf-8" });
      respuesta.end("setops solo se abre desde Home Assistant.\n");
      return;
    }
    const destino = destinoIngress(peticion.url ?? "/", entrada);
    if (destino.redirigir) {
      respuesta.writeHead(302, { Location: destino.redirigir, "Cache-Control": "no-store" });
      respuesta.end();
      return;
    }
    const haciaNext = http.request(
      { host: "127.0.0.1", port: puertoNext, method: peticion.method, path: destino.pasar, headers: peticion.headers },
      (deNext) => {
        const cabeceras = { ...deNext.headers };
        if (typeof cabeceras.location === "string") {
          const hosts = [`127.0.0.1:${puertoNext}`, peticion.headers.host, peticion.headers["x-forwarded-host"]].filter(Boolean);
          cabeceras.location = limpiarLocation(cabeceras.location, hosts);
        }
        respuesta.writeHead(deNext.statusCode ?? 502, cabeceras);
        // Sin búfer: el flujo de avisos (SSE, /api/eventos) pasa trozo a trozo.
        respuesta.flushHeaders();
        deNext.pipe(respuesta);
      },
    );
    haciaNext.on("error", (e) => {
      if (!respuesta.headersSent) {
        respuesta.writeHead(502, { "Content-Type": "text/plain; charset=utf-8" });
        respuesta.end("La web de setops todavía está arrancando. Prueba otra vez en unos segundos.\n");
      } else respuesta.destroy(e);
    });
    // Si el navegador se va (cierra la página del flujo de avisos), se corta también con Next.
    respuesta.on("close", () => haciaNext.destroy());
    peticion.pipe(haciaNext);
  });
  // El flujo de avisos dura lo que la página abierta.
  servidor.requestTimeout = 0;
  return servidor;
}

/** Un puerto libre en 127.0.0.1 para Next. */
export function puertoLibre() {
  return new Promise((resolver, rechazar) => {
    const s = net.createServer();
    s.once("error", rechazar);
    s.listen(0, "127.0.0.1", () => {
      const { port } = s.address();
      s.close(() => resolver(port));
    });
  });
}

async function datosDeIngress(entorno) {
  if (entorno.SETOPS_HA_ENTRADA) return { entrada: entorno.SETOPS_HA_ENTRADA, puerto: Number(entorno.SETOPS_HA_PUERTO ?? 8099) };
  const token = entorno.SUPERVISOR_TOKEN;
  if (!token) throw new Error("falta SUPERVISOR_TOKEN: esta imagen es para instalarla como app de Home Assistant (docs/home-assistant.md)");
  let ultimo;
  for (let intento = 1; intento <= 10; intento++) {
    try {
      const r = await fetch("http://supervisor/addons/self/info", {
        headers: { Authorization: `Bearer ${token}` },
        signal: AbortSignal.timeout(10_000),
      });
      const cuerpo = await r.json();
      if (cuerpo.result !== "ok") throw new Error(cuerpo.message ?? `respuesta ${r.status}`);
      return { entrada: cuerpo.data.ingress_entry, puerto: cuerpo.data.ingress_port };
    } catch (e) {
      ultimo = e;
      await new Promise((r) => setTimeout(r, 2_000));
    }
  }
  throw new Error(`el Supervisor no dice la ruta de ingress: ${ultimo?.message ?? ultimo}`);
}

/** uid y gid del usuario `setops` de la imagen. */
function usuarioSetops() {
  const linea = readFileSync("/etc/passwd", "utf8")
    .split("\n")
    .find((l) => l.startsWith("setops:"));
  if (!linea) throw new Error("la imagen no tiene el usuario setops");
  const [, , uid, gid] = linea.split(":");
  return { uid: Number(uid), gid: Number(gid) };
}

function darCarpeta(ruta, uid, gid) {
  const datos = lstatSync(ruta);
  if (datos.isSymbolicLink()) return;
  if (datos.uid !== uid || datos.gid !== gid) chownSync(ruta, uid, gid);
  if (datos.isDirectory()) for (const nombre of readdirSync(ruta)) darCarpeta(path.join(ruta, nombre), uid, gid);
}

async function principal() {
  const entorno = process.env;
  const app = entorno.SETOPS_HA_APP ?? "/app";
  const archivoOpciones = entorno.SETOPS_HA_OPCIONES ?? "/data/options.json";

  const opciones = existsSync(archivoOpciones) ? JSON.parse(readFileSync(archivoOpciones, "utf8")) : {};
  const { variables, avisos } = entornoDeOpciones(opciones, entorno);
  for (const a of avisos) aviso(a);
  Object.assign(entorno, variables, { SETOPS_HOME_ASSISTANT: "si" });
  log(
    `App de Home Assistant. Zona horaria: ${entorno.SETOPS_TZ ?? "la del sistema"}; descubrimiento mDNS: ${entorno.SETOPS_MDNS ?? "no"}; ` +
      `contraseña propia: ${entorno.SETOPS_CLAVE ? "sí" : "no"}; copias automáticas: ${entorno.SETOPS_COPIAS_DIR ?? "no"}.`,
  );

  const { entrada, puerto } = await datosDeIngress(entorno);
  if (!entradaValida(entrada)) throw new Error(`ruta de ingress no válida: «${entrada}»`);
  if (!Number.isInteger(puerto) || puerto <= 0) throw new Error(`puerto de ingress no válido: «${puerto}»`);
  const rutaBase = entrada + SEGMENTO;
  const reescritos = aplicar(app, rutaBase);
  log(reescritos ? `Ruta base ${rutaBase} aplicada (${reescritos} archivos).` : `Ruta base ${rutaBase} (ya aplicada).`);

  const root = typeof process.getuid === "function" && process.getuid() === 0;
  const usuario = root ? usuarioSetops() : null;
  const datos = path.dirname(entorno.DATABASE_URL?.replace(/^file:/, "") || "/data/setops.db");
  if (usuario) {
    mkdirSync(datos, { recursive: true });
    darCarpeta(datos, usuario.uid, usuario.gid);
  }

  const puertoNext = await puertoLibre();
  const clientes = (entorno.SETOPS_HA_CLIENTES ?? IP_SUPERVISOR).split(",").map((s) => s.trim()).filter(Boolean);
  const servidor = servidorIngress({ entrada, puertoNext, clientes });
  await new Promise((resolver, rechazar) => {
    servidor.once("error", rechazar);
    servidor.listen(puerto, "0.0.0.0", resolver);
  });
  log(`Ingress en el puerto ${puerto} (solo ${clientes.join(", ")}); la web, en 127.0.0.1:${puertoNext}.`);
  writeFileSync(ARCHIVO_ESTADO, JSON.stringify({ puerto: puertoNext, rutaBase }));
  // Al parar la app: se cortan las conexiones de ingress (el flujo de avisos de cada página
  // abierta), para que Next pueda cerrar las suyas y salir (lo hace él con SIGTERM). Si en
  // unos segundos no ha salido, sale esto: el Supervisor espera `timeout` (config.yaml).
  process.once("SIGTERM", () => {
    servidor.close();
    servidor.closeAllConnections();
    setTimeout(() => process.exit(143), 10_000).unref();
  });

  if (usuario) {
    process.setgroups([usuario.gid]);
    process.setgid(usuario.gid);
    process.setuid(usuario.uid);
  }
  Object.assign(entorno, { PORT: String(puertoNext), HOSTNAME: "127.0.0.1" });
  await import(path.join(app, "server.js"));
}

if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(new URL(import.meta.url).pathname)) {
  principal().catch((e) => {
    console.error(`[setops] No se puede arrancar: ${e.message}`);
    process.exit(1);
  });
}
