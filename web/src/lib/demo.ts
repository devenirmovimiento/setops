// Modo demo (`SETOPS_DEMO=si`, web/README.md, «Modo demo»): la misma web, para enseñarla en
// internet sin datos ni estaciones reales. Con él la web usa siempre su propia base desechable
// (nunca la de `SETOPS_DB` ni `DATABASE_URL`), la siembra al arrancar y arranca dentro de su
// proceso dos estaciones simuladas (src/lib/demo-arranque.ts); se entra sin contraseña, la
// portada es la promoción y el panel pasa a `/inicio`; y no se puede escribir nada: el proxy
// rechaza toda petición que no sea GET o HEAD (src/proxy.ts), `exigirSesion()` también
// (src/lib/sesion-servidor.ts) y los botones avisan (src/app/componentes/guarda-demo.tsx).
//
// Sin dependencias de Next, de Node ni de la base: lo usan el proxy, el layout, la base, los
// tests y también el navegador (`rutaInicio`, en src/lib/navegacion.ts). La ruta de la base
// de la demo está en src/lib/db (`rutaBaseDemo`). Sin `SETOPS_DEMO` nada de esto cambia el
// comportamiento de la web.

type Entorno = Record<string, string | undefined>;

/** El repositorio de setops, para la promoción (cómo instalar, enlaces). */
export const REPOSITORIO = "devenirmovimiento/setops";
export const URL_REPOSITORIO = `https://github.com/${REPOSITORIO}`;
export const URL_RELEASES = `${URL_REPOSITORIO}/releases`;
/** `instalar.sh` de la raíz del repositorio, en la rama principal. */
export const URL_INSTALAR = `https://raw.githubusercontent.com/${REPOSITORIO}/main/instalar.sh`;

/** Lo que dice la leyenda fija y los botones que escribirían. */
export const TEXTO_LEYENDA_DEMO = "Instancia de demostración: datos de ejemplo y estaciones simuladas. Nada de lo que hagas se guarda.";
export const TEXTO_SOLO_LECTURA = "En la demo no se puede modificar nada.";

/** La ruta del panel en demo; en modo normal el panel es la portada. */
export const RUTA_PANEL_DEMO = "/inicio";

/** Valores de `SETOPS_DEMO` que la encienden (sin distinguir mayúsculas). */
const ENCENDIDA = new Set(["si", "sí", "1", "true"]);

/** ¿Está la web en modo demo? Solo con `SETOPS_DEMO` en `si`, `1` o `true`. */
export function modoDemo(env: Entorno = process.env): boolean {
  const valor = env.SETOPS_DEMO?.trim().toLowerCase();
  return valor !== undefined && ENCENDIDA.has(valor);
}

/**
 * ¿Está en demo la página que se está pintando? En el servidor, `modoDemo()`; en el navegador
 * (donde no llega `SETOPS_DEMO`), el atributo `data-demo` que el layout pone en `<html>`.
 */
export function demoEnEstaPagina(): boolean {
  if (typeof document !== "undefined") return document.documentElement.hasAttribute("data-demo");
  return typeof process !== "undefined" && modoDemo(process.env);
}

/** La ruta del panel: `/inicio` en demo (la portada es la promoción), `/` si no. */
export function rutaInicio(): string {
  return demoEnEstaPagina() ? RUTA_PANEL_DEMO : "/";
}

export const DIAS_DEMO_POR_DEFECTO = 60;

/** Días de histórico que se siembran (`SETOPS_DEMO_DIAS`, de 1 a 400; por defecto 60). */
export function diasDemo(env: Entorno = process.env): number {
  const texto = env.SETOPS_DEMO_DIAS?.trim();
  if (!texto) return DIAS_DEMO_POR_DEFECTO;
  const n = Number(texto);
  if (!/^\d+$/.test(texto) || n < 1 || n > 400) {
    throw new Error(`SETOPS_DEMO_DIAS debe ser un número de días entre 1 y 400 (es «${texto}»)`);
  }
  return n;
}

export const PUERTO_DEMO_POR_DEFECTO = 8081;

/**
 * Puerto de la primera estación simulada (`SETOPS_DEMO_PUERTO`, por defecto 8081; la segunda,
 * el siguiente). `0`: dos puertos libres cualesquiera (para las pruebas). Escuchan solo en
 * 127.0.0.1.
 */
export function puertoDemo(env: Entorno = process.env): number {
  const texto = env.SETOPS_DEMO_PUERTO?.trim();
  if (!texto) return PUERTO_DEMO_POR_DEFECTO;
  const n = Number(texto);
  if (!/^\d+$/.test(texto) || n > 65534) throw new Error(`SETOPS_DEMO_PUERTO debe ser un puerto entre 0 y 65534 (es «${texto}»)`);
  return n;
}

export const REINICIO_DEMO_POR_DEFECTO = "04:30";

/**
 * Hora del reinicio diario (`SETOPS_DEMO_REINICIO`, `HH:MM` en `SETOPS_TZ`, por defecto
 * 04:30), como minutos desde la medianoche; `null` con `no` (no se reinicia).
 */
export function reinicioDemo(env: Entorno = process.env): { hora: number; minuto: number } | null {
  const texto = (env.SETOPS_DEMO_REINICIO?.trim() || REINICIO_DEMO_POR_DEFECTO).toLowerCase();
  if (texto === "no") return null;
  const m = /^(\d{1,2}):(\d{2})$/.exec(texto);
  if (!m || Number(m[1]) > 23 || Number(m[2]) > 59) {
    throw new Error(`SETOPS_DEMO_REINICIO debe ser una hora HH:MM o «no» (es «${texto}»)`);
  }
  return { hora: Number(m[1]), minuto: Number(m[2]) };
}

/**
 * ¿Se congelan las estaciones simuladas de la demo? (`SETOPS_DEMO_CONGELADA=si`). Sus medidas
 * y salidas se quedan como al arrancar, sin ruido, en vez de avanzar un segundo simulado por
 * segundo real: lo usan las capturas de `npm run test:visual`, que tienen que salir iguales siempre.
 */
export function demoCongelada(env: Entorno = process.env): boolean {
  const valor = env.SETOPS_DEMO_CONGELADA?.trim().toLowerCase();
  return valor !== undefined && ENCENDIDA.has(valor);
}

/**
 * ¿Pide escribir esta petición? Todo lo que no es GET ni HEAD: las acciones de servidor van
 * por POST, y en la demo no pasa ninguna, sin excepciones.
 */
export function metodoQueEscribe(metodo: string): boolean {
  const m = metodo.toUpperCase();
  return m !== "GET" && m !== "HEAD";
}

/** Rutas GET que en la demo responden 403: la copia entera de la base (y su `VACUUM` por visita). */
export function rutaVetadaEnDemo(ruta: string): boolean {
  return ruta === "/api/copia" || ruta.startsWith("/api/copia/");
}
