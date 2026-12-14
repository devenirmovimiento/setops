// La web instalada como aplicación (web/README.md, «Como aplicación»): qué se abre al tocar el
// icono, los accesos directos del icono, el service worker y la página sin conexión.
//
// - Al tocar el icono se abre `/abrir` (el `start_url` del manifiesto, src/app/manifest.ts), que
//   lleva al panel o a las acciones rápidas según lo que haya elegido este dispositivo en
//   Ajustes (una cookie, como el tema).
// - El service worker (`/sw.js`, src/app/sw.js/route.ts) solo guarda una cosa: la página sin
//   conexión. Las navegaciones van siempre a la red y, si la red falla, se enseña esa página.
//   Nada más pasa por él: ni datos, ni páginas, ni estáticos. La web es local y en vivo, y unos
//   datos viejos en pantalla harían creer que la caja está bien cuando no se sabe.
//
// Sin dependencias de Next ni de la base: lo usan las rutas, el manifiesto y los tests. Lo que
// necesita el navegador (las rutas) está aparte, en src/lib/aplicacion-rutas.ts.

import { createHash } from "node:crypto";
import { RUTA_SIN_CONEXION } from "./aplicacion-rutas";
import { iconoSvg } from "./icono";
import { valorEn } from "./paleta";
import { conRutaBase } from "./ruta-base";

export { RUTA_ABRIR, RUTA_SIN_CONEXION, RUTA_SW } from "./aplicacion-rutas";

/** Qué se abre al tocar el icono, en este dispositivo. */
export const COOKIE_AL_ABRIR = "setops_al_abrir";
/** Un año, como el tema: es una preferencia de este dispositivo. */
export const DURACION_AL_ABRIR_S = 365 * 24 * 60 * 60;

export type AlAbrir = "panel" | "rapido";

export const OPCIONES_AL_ABRIR: readonly { valor: AlAbrir; texto: string }[] = [
  { valor: "panel", texto: "El panel" },
  { valor: "rapido", texto: "Las acciones rápidas" },
];

/** Interpreta el valor de la cookie o del formulario; cualquier otra cosa es el panel. */
export function leerAlAbrir(valor: unknown): AlAbrir {
  return valor === "rapido" ? "rapido" : "panel";
}

/**
 * ¿Deja el navegador instalar la web abierta en `origen` («http://setops.lan:3000»)? Solo en
 * un contexto seguro: HTTPS, o HTTP en `localhost` o en la propia máquina (127.x, ::1).
 */
export function esOrigenSeguro(origen: string): boolean {
  let url: URL;
  try {
    url = new URL(origen);
  } catch {
    return false;
  }
  if (url.protocol === "https:") return true;
  if (url.protocol !== "http:") return false;
  const host = url.hostname.replace(/^\[|\]$/g, "");
  return host === "localhost" || host.endsWith(".localhost") || /^127\.\d+\.\d+\.\d+$/.test(host) || host === "::1";
}

/** A dónde lleva `/abrir`: el panel (`/inicio` en la demo, donde la portada es la promoción) o /rapido. */
export function rutaAlAbrir(eleccion: AlAbrir, demo: boolean): string {
  if (eleccion === "rapido") return "/rapido";
  return demo ? "/inicio" : "/";
}

/**
 * Los accesos directos del icono (mantener pulsado en Android, clic derecho en el escritorio).
 * El panel va a `/inicio`, que sin demo lleva a la portada: el manifiesto es el mismo con y
 * sin demo.
 */
export const ACCESOS_DIRECTOS: readonly { nombre: string; corto: string; descripcion: string; url: string }[] = [
  { nombre: "Panel", corto: "Panel", descripcion: "Las cajas y los cultivos, en vivo", url: "/inicio" },
  { nombre: "Anotar", corto: "Anotar", descripcion: "Una nota o una incidencia en el diario de un cultivo", url: "/rapido?accion=anotar" },
  { nombre: "Tareas", corto: "Tareas", descripcion: "Las de hoy y las vencidas", url: "/tareas" },
];

/**
 * La página sin conexión: HTML suelto, sin scripts ni hojas externas (no hay red cuando se
 * enseña), con los colores de la paleta en los dos temas y el icono en línea. No dice nada de
 * las estaciones: se sirve sin sesión.
 */
export function paginaSinConexion(): string {
  const c = (nombre: Parameters<typeof valorEn>[0]) => `light-dark(${valorEn(nombre, "claro")}, ${valorEn(nombre, "oscuro")})`;
  const icono = iconoSvg()
    .replace("<svg ", '<svg width="64" height="64" aria-hidden="true" ')
    .replace(/\s*<title>[^<]*<\/title>/, "")
    .trim();
  return `<!doctype html>
<html lang="es">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex">
<meta name="color-scheme" content="light dark">
<meta name="theme-color" media="(prefers-color-scheme: light)" content="${valorEn("fondo", "claro")}">
<meta name="theme-color" media="(prefers-color-scheme: dark)" content="${valorEn("fondo", "oscuro")}">
<title>Sin conexión · setops</title>
<style>
  :root { color-scheme: light dark; }
  body { margin: 0; min-height: 100vh; display: grid; place-items: center; background: ${c("fondo")}; color: ${c("tinta")}; font: 1.0625rem/1.55 system-ui, sans-serif; }
  main { max-width: 32rem; padding: 2rem 1.25rem; }
  h1 { font-size: 1.5rem; line-height: 1.25; margin: 1rem 0 0.75rem; }
  p { margin: 0 0 0.875rem; }
  .suave { color: ${c("suave")}; }
  a { display: inline-flex; align-items: center; min-height: 44px; margin-top: 0.5rem; padding: 0 1.25rem; border-radius: 0.5rem; background: ${c("primario")}; color: ${c("sobre-primario")}; font-weight: 600; text-decoration: none; }
  a:focus-visible { outline: 3px solid ${c("vinculo")}; outline-offset: 3px; }
</style>
</head>
<body>
<main data-sin-conexion>
${icono}
<h1>No llego a la web de setops</h1>
<p>La web es local: solo se alcanza desde la red de casa, donde está el ordenador que la sirve. Comprueba que estás conectado a la wifi de casa (o a tu VPN, si entras desde fuera) y que ese ordenador está encendido.</p>
<p class="suave">Aquí no se enseñan datos guardados: serían viejos. Las cajas siguen funcionando solas, porque el control vive en cada estación y no en la web.</p>
<a href="">Volver a intentarlo</a>
</main>
</body>
</html>
`;
}

/**
 * El service worker. Su caché lleva en el nombre la huella de la página sin conexión: si la
 * página cambia, cambia el script, el navegador instala el nuevo y este borra la caché vieja.
 * Solo atiende navegaciones GET (abrir una página o recargarla); lo demás (los datos en vivo,
 * las acciones, los estáticos) ni pasa por él.
 */
export function scriptServiceWorker(): string {
  const huella = createHash("sha256").update(paginaSinConexion()).digest("hex").slice(0, 12);
  const prefijo = "setops-sin-conexion-";
  return `// Service worker de setops (src/lib/aplicacion.ts): solo la página sin conexión.
// No guarda datos ni páginas: la web es local y en vivo.
const PREFIJO = ${JSON.stringify(prefijo)};
const CACHE = PREFIJO + ${JSON.stringify(huella)};
const PAGINA = ${JSON.stringify(conRutaBase(RUTA_SIN_CONEXION))};

self.addEventListener("install", (evento) => {
  evento.waitUntil(
    caches
      .open(CACHE)
      .then((cache) => cache.add(new Request(PAGINA, { cache: "reload" })))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener("activate", (evento) => {
  evento.waitUntil(
    (async () => {
      for (const nombre of await caches.keys()) {
        if (nombre.startsWith(PREFIJO) && nombre !== CACHE) await caches.delete(nombre);
      }
      if (self.registration.navigationPreload) await self.registration.navigationPreload.enable();
      await self.clients.claim();
    })(),
  );
});

self.addEventListener("fetch", (evento) => {
  const peticion = evento.request;
  if (peticion.mode !== "navigate" || peticion.method !== "GET") return;
  evento.respondWith(
    (async () => {
      try {
        const adelantada = await evento.preloadResponse;
        if (adelantada) return adelantada;
        return await fetch(peticion);
      } catch {
        const pagina = await caches.match(PAGINA, { cacheName: CACHE });
        return pagina || Response.error();
      }
    })(),
  );
});
`;
}
