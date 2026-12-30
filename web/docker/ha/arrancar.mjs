// Arranque de la imagen de la app de Home Assistant (docs/home-assistant.md). Lo lanza el
// contenedor como root y hace, en este orden:
//
// 1. Lee las opciones de la app (`/data/options.json`, que escribe el Supervisor antes de cada
//    arranque) y las pasa a las variables de siempre de la web (`entornoDeOpciones`).
// 2. Pregunta al Supervisor por qué ruta sirve Home Assistant la app (`ingress_entry`,
//    «/api/hassio_ingress/<token>») y en qué puerto la espera (`ingress_port`).
// 3. Cambia la ruta marcadora de lo compilado por la ruta base de verdad, `<ingress_entry>/setops`
//    (ruta-base.mjs).
// 4. Si hay una base para importar (`/share/setops/importar.db`), la pone en lugar de la de la
//    app (`importarBase`), guardando la anterior.
// 5. Da la carpeta `/data` (de root, la crea el Supervisor) al usuario `setops`.
// 6. Con la opción `mqtt` (por defecto, sí) y sin broker propio en `variables`, pide al
//    Supervisor el del add-on Mosquitto (`GET /services/mqtt`) para las entidades de Home
//    Assistant por MQTT discovery (src/lib/mqtt-publicador.ts).
// 7. Abre el puerto de ingress con un proxy mínimo (`servidorIngress`) que solo acepta al
//    Supervisor (172.30.32.2) y pasa cada petición a Next con la ruta base delante: el
//    Supervisor se la quita, y Next, compilado con `basePath`, la espera. Con la opción
//    `puerto_web`, abre además ese puerto para entrar sin Home Assistant (`servidorDirecto`).
// 8. Deja de ser root (pasa a `setops`) y arranca Next (`server.js`) en 127.0.0.1, en un puerto
//    libre, dentro de este mismo proceso.
//
// Al parar (SIGTERM del Supervisor, o SIGINT), la parada es de este arranque, no de Next
// (`NEXT_MANUAL_SIG_HANDLE`): Next sale siempre con 143 (128 + SIGTERM) y el Supervisor lo
// anota como una app que no atiende SIGTERM. `parar` deja de aceptar peticiones, corta los
// flujos de avisos, espera a las que estén en curso, cierra la base y sale con 0.
//
// ¿Por qué `<ingress_entry>/setops` y no solo `<ingress_entry>`? Next escribe la raíz de la web
// sin barra final («/api/hassio_ingress/<token>»), y Home Assistant solo atiende las direcciones
// de ingress con algo detrás del token: la portada daría 404. Con un segmento más, la raíz es
// «…/<token>/setops» y todo cae dentro. `ingress_entry: setops` en config.yaml hace que el panel
// abra ahí.
//
// Para probarlo fuera de Home Assistant (tests/e2e o a mano): `SETOPS_HA_ENTRADA` y
// `SETOPS_HA_PUERTO` evitan preguntar al Supervisor, `SETOPS_HA_CLIENTES` cambia las IP
// admitidas, `SETOPS_HA_OPCIONES` el archivo de opciones, `SETOPS_HA_APP` la carpeta de la web,
// `SETOPS_HA_IMPORTAR` la base que se importa y `SETOPS_HA_ESTADO` el archivo de
// `ARCHIVO_ESTADO`.

import {
  chownSync,
  closeSync,
  copyFileSync,
  existsSync,
  lstatSync,
  mkdirSync,
  openSync,
  readFileSync,
  readSync,
  readdirSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { createHmac } from "node:crypto";
import { lookup } from "node:dns/promises";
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

/**
 * Lo que espera como mucho la parada a las peticiones en curso antes de cortarlas. Muy por
 * debajo del `timeout` de config.yaml (30 s), tras el que el Supervisor mata la app.
 */
export const TOPE_PARADA_MS = 10_000;

/** La base que se importa al arrancar si existe (`importarBase`). */
export const ARCHIVO_IMPORTAR = "/share/setops/importar.db";
/** Opciones que usa el propio arranque, no la web: no pasan a variables. */
export const OPCIONES_DEL_ARRANQUE = ["puerto_web", "mqtt", "acceso_usuarios"];
/** Lo que puede hacer en setops quien no administra Home Assistant (opción `acceso_usuarios`). */
export const ACCESOS = ["ninguno", "ver", "todo"];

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

  if (typeof opciones.latido_url === "string" && opciones.latido_url.trim() !== "") variables.SETOPS_LATIDO_URL = opciones.latido_url.trim();

  const copias = typeof opciones.carpeta_copias === "string" ? opciones.carpeta_copias.trim() : "";
  if (copias) {
    if (/^\/(share|data)\/[^\0]+$/.test(copias) && !copias.split("/").includes("..")) variables.SETOPS_COPIAS_DIR = copias;
    else avisos.push(`carpeta_copias ignorada: tiene que estar dentro de /share o de /data («${copias}»).`);
  }

  // Sin MQTT, aunque se haya puesto un broker en `variables`.
  const mqtt = opciones.mqtt !== false;
  if (!mqtt) {
    for (const nombre of Object.keys(variables)) {
      if (nombre.startsWith("SETOPS_MQTT_")) {
        delete variables[nombre];
        avisos.push(`Variable ignorada: ${nombre} (la opción mqtt está apagada).`);
      }
    }
  }

  let puertoWeb = 0;
  if (opciones.puerto_web !== undefined && opciones.puerto_web !== 0) {
    if (Number.isInteger(opciones.puerto_web) && opciones.puerto_web > 0 && opciones.puerto_web < 65536) puertoWeb = opciones.puerto_web;
    else avisos.push(`puerto_web ignorado: tiene que ser un puerto entre 1 y 65535 («${opciones.puerto_web}»).`);
  }

  // Ante la duda, cerrado: setops maneja aparatos de verdad.
  let accesoUsuarios = "ninguno";
  if (ACCESOS.includes(opciones.acceso_usuarios)) accesoUsuarios = opciones.acceso_usuarios;
  else if (opciones.acceso_usuarios !== undefined) {
    avisos.push(`acceso_usuarios ignorado: tiene que ser ${ACCESOS.join(", ")} («${opciones.acceso_usuarios}»). Solo entran los administradores.`);
  }

  return { variables, avisos, mqtt, puertoWeb, accesoUsuarios };
}

/**
 * Las variables del broker MQTT a partir de lo que da el Supervisor (`GET /services/mqtt`:
 * `host`, `port`, `ssl`, `username`, `password`). `host` es el que se usa de verdad (el
 * arranque lo cambia por 127.0.0.1 si no se resuelve). `null` si faltan datos.
 */
export function variablesMqtt(datos, host = datos?.host) {
  if (!datos || typeof host !== "string" || !host || !Number.isInteger(datos.port)) return null;
  const esquema = datos.ssl ? "mqtts" : "mqtt";
  const h = host.includes(":") ? `[${host}]` : host;
  return {
    SETOPS_MQTT_URL: `${esquema}://${h}:${datos.port}`,
    ...(datos.username ? { SETOPS_MQTT_USUARIO: String(datos.username) } : {}),
    ...(datos.password ? { SETOPS_MQTT_CLAVE: String(datos.password) } : {}),
  };
}

/** «2026-12-15T09-30-05»: una fecha para el nombre de un archivo (sin «:»). */
export function fechaArchivo(fecha = new Date()) {
  return fecha.toISOString().slice(0, 19).replace(/:/g, "-");
}

/** Si el archivo empieza por la cabecera de SQLite («SQLite format 3\0»). */
export function esSqlite(ruta) {
  const cabecera = Buffer.alloc(16);
  let fd;
  try {
    fd = openSync(ruta, "r");
    if (readSync(fd, cabecera, 0, 16, 0) < 16) return false;
  } catch {
    return false;
  } finally {
    if (fd !== undefined) closeSync(fd);
  }
  return cabecera.equals(Buffer.from("SQLite format 3\0", "latin1"));
}

/**
 * Pone `origen` (la base de otra instalación, en /share) en lugar de `destino` (la de la app),
 * antes de arrancar la web, que le aplica sus migraciones. La anterior, si la había, queda como
 * `<destino>.antes-<fecha>` (con su `-wal`, para que la copia salga entera) y los `-shm` viejos se
 * borran; `origen` pasa a `<origen>.importada-<fecha>` para no importarlo otra vez. Si `origen`
 * no es una base SQLite, o trae al lado un `-wal` con datos (se copió con la web en marcha y le
 * faltaría lo último), no toca nada y lo dice. Devuelve qué ha hecho; `null` si no hay nada que
 * importar.
 */
export function importarBase({ origen, destino, fecha = new Date(), propietario = null }) {
  if (!existsSync(origen)) return null;
  const sufijo = fechaArchivo(fecha);
  if (!statSync(origen).isFile() || !esSqlite(origen)) {
    return { importada: false, mensaje: `${origen} no es una base de datos SQLite: no se importa (la base de la app no cambia).` };
  }
  const walOrigen = `${origen}-wal`;
  if (existsSync(walOrigen) && statSync(walOrigen).size > 0) {
    return {
      importada: false,
      mensaje:
        `${origen} trae al lado ${path.basename(walOrigen)} con datos: se copió con la web en marcha. No se importa; ` +
        "cópiala con la web parada o con «sqlite3 setops.db \".backup importar.db\"».",
    };
  }

  mkdirSync(path.dirname(destino), { recursive: true });
  // Primero la copia al lado, y luego el cambio: nunca queda una base a medias en su sitio.
  const temporal = `${destino}.importando`;
  copyFileSync(origen, temporal);
  let antes = null;
  if (existsSync(destino)) {
    antes = `${destino}.antes-${sufijo}`;
    renameSync(destino, antes);
    if (existsSync(`${destino}-wal`)) renameSync(`${destino}-wal`, `${antes}-wal`);
  }
  rmSync(`${destino}-wal`, { force: true });
  rmSync(`${destino}-shm`, { force: true });
  rmSync(`${destino}-journal`, { force: true });
  renameSync(temporal, destino);
  if (propietario) {
    for (const ruta of [destino, antes, antes && `${antes}-wal`]) {
      if (ruta && existsSync(ruta)) chownSync(ruta, propietario.uid, propietario.gid);
    }
  }
  const importada = `${origen}.importada-${sufijo}`;
  renameSync(origen, importada);
  rmSync(walOrigen, { force: true });
  rmSync(`${origen}-shm`, { force: true });
  return {
    importada: true,
    antes,
    mensaje:
      `Base importada de ${origen} a ${destino}` +
      (antes ? `; la anterior queda en ${antes}` : "") +
      `. El archivo importado pasa a ${importada}.`,
  };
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

/**
 * Qué hacer con una petición del puerto directo (`puerto_web`): la web está compilada con la
 * ruta de ingress, así que lo que ya la trae pasa tal cual (los enlaces de la web la llevan) y
 * lo que no, se le pone delante (`http://host:puerto/` y `/tareas` funcionan).
 */
export function destinoDirecto(url, rutaBase) {
  const ruta = url.split(/[?#]/)[0];
  if (ruta === rutaBase || ruta.startsWith(`${rutaBase}/`)) return { pasar: url };
  if (ruta === "/") return { pasar: rutaBase + url.slice(1) };
  return { pasar: rutaBase + url };
}

/**
 * Cabeceras que solo pone Home Assistant (el Supervisor, en ingress): en el puerto directo
 * puede mandarlas cualquiera, así que no pasan a Next.
 */
export const CABECERAS_DE_HOME_ASSISTANT = [
  "x-ingress-path",
  "x-forwarded-prefix",
  "x-hass-source",
  "x-remote-user-id",
  "x-remote-user-name",
  "x-remote-user-display-name",
  "x-remote-user-groups",
  "x-supervisor-token",
  "x-setops-acceso",
];

/**
 * Las cabeceras de una petición del puerto directo para Next: sin las de Home Assistant y con
 * la IP de quien conecta al final de `X-Forwarded-For`, como haría cualquier proxy (lo mismo que
 * ve la imagen de Docker detrás de un proxy inverso).
 */
export function cabecerasDirecto(cabeceras, ip) {
  const limpias = { ...cabeceras };
  for (const nombre of CABECERAS_DE_HOME_ASSISTANT) delete limpias[nombre];
  const previa = typeof limpias["x-forwarded-for"] === "string" ? limpias["x-forwarded-for"].trim() : "";
  if (ip) limpias["x-forwarded-for"] = previa ? `${previa}, ${ip}` : ip;
  return limpias;
}

/**
 * Un proxy hacia Next: `destino(url)` dice a dónde pasa cada petición (o a dónde redirigir),
 * `admitir(peticion)` si se atiende (si no, 403), `rechazo(peticion)` la página del 403 de quien
 * no tiene acceso (o `null`) y `cabeceras(peticion)` con qué cabeceras.
 */
function servidorProxy({ puertoNext, destino, admitir = () => true, rechazo = () => null, cabeceras = (p) => p.headers }) {
  /** Las respuestas abiertas del flujo de avisos: no acaban solas, `parar` las corta. */
  const flujos = new Set();
  const servidor = http.createServer((peticion, respuesta) => {
    if (!admitir(peticion)) {
      respuesta.writeHead(403, { "Content-Type": "text/plain; charset=utf-8" });
      respuesta.end("setops solo se abre desde Home Assistant.\n");
      return;
    }
    const sinAcceso = rechazo(peticion);
    if (sinAcceso) {
      respuesta.writeHead(403, { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" });
      respuesta.end(sinAcceso);
      return;
    }
    const d = destino(peticion.url ?? "/");
    if (d.redirigir) {
      respuesta.writeHead(302, { Location: d.redirigir, "Cache-Control": "no-store" });
      respuesta.end();
      return;
    }
    const haciaNext = http.request(
      { host: "127.0.0.1", port: puertoNext, method: peticion.method, path: d.pasar, headers: cabeceras(peticion) },
      (deNext) => {
        const salida = { ...deNext.headers };
        if (typeof salida.location === "string") {
          const hosts = [`127.0.0.1:${puertoNext}`, peticion.headers.host, peticion.headers["x-forwarded-host"]].filter(Boolean);
          salida.location = limpiarLocation(salida.location, hosts);
        }
        respuesta.writeHead(deNext.statusCode ?? 502, salida);
        // Sin búfer: el flujo de avisos (SSE, /api/eventos) pasa trozo a trozo.
        respuesta.flushHeaders();
        if (String(salida["content-type"] ?? "").startsWith("text/event-stream")) {
          flujos.add(respuesta);
          respuesta.on("close", () => flujos.delete(respuesta));
        }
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
  servidor.flujos = flujos;
  return servidor;
}

/** Nombre de la cookie de sesión de la web (src/lib/sesion.ts, `COOKIE_SESION`). */
export const COOKIE_SESION = "setops_sesion";
/** Lo que dura una sesión (src/lib/sesion.ts, `DURACION_SESION_S`). */
const DURACION_SESION_S = 30 * 24 * 3600;

/**
 * Una cookie de sesión válida para `clave`, con el mismo formato y la misma firma que
 * `crearValorSesion` de src/lib/sesion.ts (`<caduca>.<HMAC en base64url>`; lo comprueba
 * tests/app-home-assistant.test.ts contra ese módulo).
 */
export function valorSesion(clave, ahora = Math.floor(Date.now() / 1000)) {
  const caduca = ahora + DURACION_SESION_S;
  const deFirma = createHmac("sha256", "setops-sesion-v1").update(clave, "utf8").digest();
  return `${caduca}.${createHmac("sha256", deFirma).update(`sesion.${caduca}`).digest("base64url")}`;
}

/**
 * Las cabeceras de una petición de ingress para Next. Con contraseña de setops (`clave`), la
 * sesión la pone este proxy: por ingress solo llega quien ya ha entrado en Home Assistant (lo
 * comprueba el Supervisor, la única IP que se admite aquí), y pedirle además la de setops sería
 * entrar dos veces. Se cambia la cookie de sesión que traiga el navegador por una recién firmada;
 * las demás cookies pasan tal cual. El puerto directo no hace esto: allí la contraseña es lo único
 * que protege la web.
 */
export function cabecerasIngress(cabeceras, clave, ahora) {
  if (!clave) return cabeceras;
  const otras = String(cabeceras.cookie ?? "")
    .split(";")
    .map((c) => c.trim())
    .filter((c) => c && !c.startsWith(`${COOKIE_SESION}=`));
  return { ...cabeceras, cookie: [...otras, `${COOKIE_SESION}=${valorSesion(clave, ahora)}`].join("; ") };
}

/** La cabecera con la que la web sabe que quien entra solo puede ver (src/lib/acceso.ts, `CABECERA_ACCESO`). */
export const CABECERA_ACCESO = "x-setops-acceso";
/** El grupo de los administradores de Home Assistant (el dueño también lo lleva). */
const GRUPO_ADMINISTRADORES = "system-admin";

/**
 * Qué puede hacer quien manda esta petición de ingress: `todo`, `ver` o `ninguno`. Los grupos los
 * pone el Supervisor (`X-Remote-User-Groups`, desde 2026.11) después de quitar los que mande el
 * navegador. Sin ellos (un Supervisor anterior, o Home Assistant arrancando) no se sabe quién es, y
 * vale lo que se haya dado a los que no administran.
 */
export function accesoDe(cabeceras, accesoUsuarios = "ninguno") {
  const grupos = String(cabeceras["x-remote-user-groups"] ?? "").split(",").map((g) => g.trim());
  return grupos.includes(GRUPO_ADMINISTRADORES) ? "todo" : accesoUsuarios;
}

/** Las cabeceras para Next con el acceso que decide este proxy, nunca el que mande el navegador. */
export function conAcceso(cabeceras, acceso) {
  const limpias = { ...cabeceras };
  delete limpias[CABECERA_ACCESO];
  if (acceso === "ver") limpias[CABECERA_ACCESO] = "ver";
  return limpias;
}

/** Lo que ve quien no puede entrar. `sinGrupos`: el Supervisor no ha dicho quién es. */
export function paginaSinAcceso(sinGrupos) {
  const detalle = sinGrupos
    ? "<p>Home Assistant no ha dicho a setops qué permisos tienes. Recarga la página en un minuto. Si administras Home Assistant y sigue igual, actualiza el Supervisor (2026.11 o posterior) en Ajustes › Sistema › Actualizaciones.</p>"
    : "<p>Pide a quien administra Home Assistant que te dé acceso: en Ajustes › Apps › setops › Configuración, «Acceso de los usuarios que no son administradores».</p>";
  return `<!doctype html>
<html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="color-scheme" content="light dark"><title>Sin acceso · setops</title></head>
<body style="font-family: system-ui, sans-serif; max-width: 36rem; margin: 3rem auto; padding: 0 1rem; line-height: 1.5">
<main><h1>Tu usuario no tiene acceso a setops</h1>
${detalle}</main>
</body></html>
`;
}

/** El proxy del puerto de ingress (punto 7 de arriba): solo el Supervisor. */
export function servidorIngress({ entrada, puertoNext, clientes = [IP_SUPERVISOR], clave = null, accesoUsuarios = "ninguno" }) {
  return servidorProxy({
    puertoNext,
    destino: (url) => destinoIngress(url, entrada),
    admitir: (peticion) => clientes.includes(normalizarIp(peticion.socket.remoteAddress)),
    rechazo: (peticion) => (accesoDe(peticion.headers, accesoUsuarios) === "ninguno" ? paginaSinAcceso(!peticion.headers["x-remote-user-groups"]) : null),
    cabeceras: (peticion) => cabecerasIngress(conAcceso(peticion.headers, accesoDe(peticion.headers, accesoUsuarios)), clave),
  });
}

/**
 * El proxy del puerto directo (`puerto_web`): cualquiera de la red, sin pasar por Home
 * Assistant, así que sin filtro de IP y sin fiarse de las cabeceras de Home Assistant. Lo que
 * protege la web aquí es su contraseña (`clave`).
 */
export function servidorDirecto({ rutaBase, puertoNext }) {
  return servidorProxy({
    puertoNext,
    destino: (url) => destinoDirecto(url, rutaBase),
    cabeceras: (peticion) => cabecerasDirecto(peticion.headers, normalizarIp(peticion.socket.remoteAddress)),
  });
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

function sinCredenciales(url) {
  return url.replace(/\/\/[^@/]*@/, "//");
}

/**
 * Pide al Supervisor el broker MQTT (el del add-on Mosquitto; `services: mqtt:want` en
 * config.yaml) y lo pone en `SETOPS_MQTT_*`. Con la red del sistema (`host_network`), el nombre
 * interno del broker («core-mosquitto») puede no resolverse: entonces se usa 127.0.0.1 con el
 * mismo puerto, el que Mosquitto publica en el sistema. Sin broker, sigue sin MQTT.
 */
async function brokerDelSupervisor(entorno) {
  const token = entorno.SUPERVISOR_TOKEN;
  if (!token) return;
  let datos;
  try {
    const r = await fetch("http://supervisor/services/mqtt", { headers: { Authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(10_000) });
    const cuerpo = await r.json();
    if (cuerpo.result !== "ok") {
      log("No hay broker MQTT en Home Assistant (instala el add-on Mosquitto para tener las entidades por MQTT).");
      return;
    }
    datos = cuerpo.data;
  } catch (e) {
    aviso(`No se ha podido preguntar al Supervisor por el broker MQTT: ${e.message}`);
    return;
  }
  let host = datos?.host;
  if (typeof host === "string" && host && net.isIP(host) === 0) {
    try {
      await lookup(host);
    } catch {
      log(`El broker MQTT «${host}» no se resuelve desde la red del sistema: se usa 127.0.0.1:${datos.port}.`);
      host = "127.0.0.1";
    }
  }
  const variables = variablesMqtt(datos, host);
  if (variables) Object.assign(entorno, variables);
  else aviso("El Supervisor no da los datos del broker MQTT: sin MQTT.");
}

/**
 * Abre el puerto directo (`puerto_web`). Si no se puede (ocupado, o es el de ingress), lo dice
 * y sigue: el panel de Home Assistant va igual.
 */
async function abrirPuertoDirecto({ puertoWeb, puertoIngress, rutaBase, puertoNext, conClave }) {
  if (puertoWeb === puertoIngress) {
    aviso(`puerto_web ${puertoWeb} es el de ingress: no se abre.`);
    return null;
  }
  const servidor = servidorDirecto({ rutaBase, puertoNext });
  try {
    await new Promise((resolver, rechazar) => {
      servidor.once("error", rechazar);
      servidor.listen(puertoWeb, "0.0.0.0", resolver);
    });
  } catch (e) {
    aviso(`No se puede abrir puerto_web ${puertoWeb}: ${e.message}. La web sigue en el panel de Home Assistant.`);
    return null;
  }
  log(`Acceso directo en el puerto ${puertoWeb}, sin pasar por Home Assistant.`);
  if (!conClave) {
    aviso(
      `ATENCIÓN: el puerto ${puertoWeb} está abierto a toda la red SIN CONTRASEÑA: cualquiera que llegue a él ve y cambia ` +
        "las cajas. Pon una en la opción clave (y más aún si un proxy inverso lo publica en internet).",
    );
  }
  return servidor;
}

/**
 * Parada ordenada de los proxys (ingress y directo) y de la base: deja de aceptar conexiones,
 * corta los flujos de avisos (no acaban nunca solos), espera a que acaben las peticiones en
 * curso (un formulario que guarda llega a Next y vuelve) cerrando cada conexión en cuanto se
 * queda libre y, cuando no queda ninguna, cierra la base (`cerrarBase`). Si en `tope` ms
 * sigue habiendo alguna, la corta, lo dice en el log y cierra igual. Devuelve el código con
 * el que salir: 0 en los dos casos, porque la app ha atendido la parada.
 *
 * La base (`node:sqlite`, síncrona) nunca está a medias entre dos vueltas del bucle de
 * eventos: sus transacciones empiezan y acaban sin un `await` en medio, así que cerrarla aquí no
 * corta ninguna escritura; el cierre además vuelca el WAL en el archivo de la base.
 */
export async function parar({ servidores, cerrarBase = () => {}, tope = TOPE_PARADA_MS, registrar = log, avisar = aviso }) {
  const activos = servidores.filter(Boolean);
  const cerrados = Promise.all(activos.map((s) => new Promise((resolver) => (s.listening ? s.close(() => resolver()) : resolver()))));
  for (const s of activos) for (const flujo of s.flujos ?? []) flujo.destroy();
  // Las conexiones que quedan libres al acabar su petición (keep-alive) se cierran enseguida.
  const libres = () => activos.forEach((s) => s.closeIdleConnections());
  libres();
  const vigilancia = setInterval(libres, 50);
  let temporizador;
  const forzada = await Promise.race([
    cerrados.then(() => false),
    new Promise((resolver) => {
      temporizador = setTimeout(() => resolver(true), tope);
    }),
  ]);
  clearInterval(vigilancia);
  clearTimeout(temporizador);
  if (forzada) {
    for (const s of activos) s.closeAllConnections();
    avisar(`Parada forzada: tras ${Math.round(tope / 1000)} s seguía habiendo peticiones en curso y se han cortado.`);
  }
  try {
    cerrarBase();
  } catch (e) {
    avisar(`No se ha podido cerrar la base de datos: ${e.message}`);
  }
  registrar(forzada ? "Parada (forzada)." : "Parada limpia.");
  return 0;
}

/** Cierra la conexión de la web con la base (`globalThis.__setopsDb`, src/lib/db/index.ts), si está abierta. */
function cerrarBaseDeLaWeb() {
  const base = globalThis.__setopsDb;
  if (base?.isOpen !== false) base?.close();
}

async function principal() {
  const entorno = process.env;
  const app = entorno.SETOPS_HA_APP ?? "/app";
  const archivoOpciones = entorno.SETOPS_HA_OPCIONES ?? "/data/options.json";

  // La parada es de este arranque desde el principio: antes de abrir los puertos no hay nada
  // que cerrar, y luego `parar` cierra lo que haya (los proxys se apuntan aquí al abrirse).
  const abiertos = [];
  let parando = false;
  const alParar = (senal) => {
    if (parando) return;
    parando = true;
    log(`${senal}: parando…`);
    parar({ servidores: abiertos, cerrarBase: cerrarBaseDeLaWeb }).then(
      (codigo) => process.exit(codigo),
      (e) => {
        aviso(`Error al parar: ${e.message}`);
        process.exit(0);
      },
    );
  };
  process.on("SIGTERM", () => alParar("SIGTERM"));
  process.on("SIGINT", () => alParar("SIGINT"));

  const opciones = existsSync(archivoOpciones) ? JSON.parse(readFileSync(archivoOpciones, "utf8")) : {};
  const { variables, avisos, mqtt, puertoWeb, accesoUsuarios } = entornoDeOpciones(opciones, entorno);
  for (const a of avisos) aviso(a);
  // Con la opción mqtt apagada no vale ni un broker que viniera en el entorno del contenedor.
  if (!mqtt) for (const nombre of Object.keys(entorno)) if (nombre.startsWith("SETOPS_MQTT_")) delete entorno[nombre];
  Object.assign(entorno, variables, { SETOPS_HOME_ASSISTANT: "si" });
  log(
    `App de Home Assistant. Zona horaria: ${entorno.SETOPS_TZ ?? "la del sistema"}; descubrimiento mDNS: ${entorno.SETOPS_MDNS ?? "no"}; ` +
      `contraseña propia: ${entorno.SETOPS_CLAVE ? "sí" : "no"}; copias automáticas: ${entorno.SETOPS_COPIAS_DIR ?? "no"}.`,
  );
  if (mqtt && !entorno.SETOPS_MQTT_URL) await brokerDelSupervisor(entorno);
  log(entorno.SETOPS_MQTT_URL ? `Entidades de Home Assistant por MQTT: ${sinCredenciales(entorno.SETOPS_MQTT_URL)}.` : "Sin MQTT.");

  const { entrada, puerto } = await datosDeIngress(entorno);
  if (!entradaValida(entrada)) throw new Error(`ruta de ingress no válida: «${entrada}»`);
  if (!Number.isInteger(puerto) || puerto <= 0) throw new Error(`puerto de ingress no válido: «${puerto}»`);
  const rutaBase = entrada + SEGMENTO;
  const reescritos = aplicar(app, rutaBase);
  log(reescritos ? `Ruta base ${rutaBase} aplicada (${reescritos} archivos).` : `Ruta base ${rutaBase} (ya aplicada).`);

  const root = typeof process.getuid === "function" && process.getuid() === 0;
  const usuario = root ? usuarioSetops() : null;
  const base = entorno.DATABASE_URL?.replace(/^file:/, "") || "/data/setops.db";
  const datos = path.dirname(base);
  try {
    const importacion = importarBase({ origen: entorno.SETOPS_HA_IMPORTAR ?? ARCHIVO_IMPORTAR, destino: base, propietario: usuario });
    if (importacion?.importada) log(importacion.mensaje);
    else if (importacion) aviso(importacion.mensaje);
  } catch (e) {
    aviso(`No se ha podido importar la base: ${e.message}. Se arranca con la de la app.`);
  }
  if (usuario) {
    mkdirSync(datos, { recursive: true });
    darCarpeta(datos, usuario.uid, usuario.gid);
  }

  const puertoNext = await puertoLibre();
  const clientes = (entorno.SETOPS_HA_CLIENTES ?? IP_SUPERVISOR).split(",").map((s) => s.trim()).filter(Boolean);
  const servidor = servidorIngress({ entrada, puertoNext, clientes, clave: entorno.SETOPS_CLAVE || null, accesoUsuarios });
  log(`Usuarios de Home Assistant que no son administradores: ${{ ninguno: "sin acceso", ver: "solo ver", todo: "acceso completo" }[accesoUsuarios]}.`);
  await new Promise((resolver, rechazar) => {
    servidor.once("error", rechazar);
    servidor.listen(puerto, "0.0.0.0", resolver);
  });
  abiertos.push(servidor);
  log(`Ingress en el puerto ${puerto} (solo ${clientes.join(", ")}); la web, en 127.0.0.1:${puertoNext}.`);
  const directo = puertoWeb ? await abrirPuertoDirecto({ puertoWeb, puertoIngress: puerto, rutaBase, puertoNext, conClave: Boolean(entorno.SETOPS_CLAVE) }) : null;
  if (directo) abiertos.push(directo);
  writeFileSync(entorno.SETOPS_HA_ESTADO ?? ARCHIVO_ESTADO, JSON.stringify({ puerto: puertoNext, rutaBase }));

  if (usuario) {
    process.setgroups([usuario.gid]);
    process.setgid(usuario.gid);
    process.setuid(usuario.uid);
  }
  // Next no se queda con SIGTERM ni SIGINT: los atiende `alParar` (arriba).
  Object.assign(entorno, { PORT: String(puertoNext), HOSTNAME: "127.0.0.1", NEXT_MANUAL_SIG_HANDLE: "1" });
  await import(path.join(app, "server.js"));
}

if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(new URL(import.meta.url).pathname)) {
  principal().catch((e) => {
    console.error(`[setops] No se puede arrancar: ${e.message}`);
    process.exit(1);
  });
}
