// Lado del servidor de la actualización en vivo (src/lib/en-vivo.ts): un tablón de avisos
// del proceso, en el que escriben el recolector, el motor de alertas y las funciones que
// cambian tareas, anotaciones y cambios de fase, y la respuesta de `GET /api/eventos`, que
// los reparte por un flujo de eventos (`text/event-stream`) a las pestañas abiertas.
//
// El tablón es del proceso (vive en `globalThis`, como el recolector, para que lo
// compartan el código de `instrumentation.ts` y el de las rutas). Con dos procesos sobre
// la misma base (despliegue rodante) cada uno avisa de lo suyo: las lecturas, solo el que
// sondea. Sin nadie escuchando, avisar no cuesta nada.
//
// No depende de Next: la ruta (src/app/api/eventos/route.ts) solo llama a
// `responderEventos`, y los tests la prueban con un `Request` normal.

import type { DatabaseSync } from "node:sqlite";
import { LATIDO_MS, textoMensaje, type MensajeCambio, type TipoCambio } from "./en-vivo";
import { COOKIE_SESION, claveConfigurada, sesionValida } from "./sesion";

type Oyente = (m: MensajeCambio) => void;

const global_ = globalThis as unknown as {
  __setopsOyentesEnVivo?: Set<Oyente>;
  __setopsConexionesEnVivo?: Map<string, number>;
  __setopsGeneracionDiario?: number;
};

function oyentes(): Set<Oyente> {
  return (global_.__setopsOyentesEnVivo ??= new Set());
}

function conexiones(): Map<string, number> {
  return (global_.__setopsConexionesEnVivo ??= new Map());
}

/** Si hay alguna pestaña escuchando (para no calcular un aviso que nadie va a leer). */
export function hayOyentes(): boolean {
  return oyentes().size > 0;
}

/** Se apunta a los avisos; devuelve cómo borrarse. */
export function escucharCambios(oyente: Oyente): () => void {
  oyentes().add(oyente);
  return () => {
    oyentes().delete(oyente);
  };
}

/**
 * Los avisos que pueden cambiar las marcas del «Histórico» (src/lib/periodo-historico.ts):
 * el diario, los cambios de fase, las alertas y los sucesos de una caja (un traslado, un
 * cierre). Las lecturas y las conexiones, que llegan a cada sondeo, no.
 */
const TIPOS_DIARIO: ReadonlySet<TipoCambio> = new Set<TipoCambio>(["alerta", "anotacion", "fase", "evento"]);

/**
 * Cuántos cambios del diario, de las fases, de las alertas o de los sucesos ha avisado este
 * proceso: la caché del «Histórico» se recalcula cuando sube. Cuenta haya o no pestañas
 * escuchando.
 */
export function generacionDiario(): number {
  return global_.__setopsGeneracionDiario ?? 0;
}

function apuntarGeneracion(tipo: TipoCambio): void {
  if (TIPOS_DIARIO.has(tipo)) global_.__setopsGeneracionDiario = generacionDiario() + 1;
}

/**
 * Avisa de un cambio a las pestañas abiertas. Nunca lanza: un aviso que no sale no puede
 * romper una lectura del recolector ni una acción de la persona.
 */
export function avisarCambio(m: MensajeCambio | (() => MensajeCambio | null)): void {
  if (typeof m !== "function") apuntarGeneracion(m.tipo);
  if (!hayOyentes()) return;
  let mensaje: MensajeCambio | null;
  try {
    mensaje = typeof m === "function" ? m() : m;
  } catch {
    return;
  }
  if (!mensaje) return;
  for (const oyente of [...oyentes()]) {
    try {
      oyente(mensaje);
    } catch {
      // Una conexión rota se borra sola al cerrarse.
    }
  }
}

/** Aviso de un cambio en una tarea: de su cultivo y de su estación (o la del cultivo). */
export function avisarTarea(id: number, db: DatabaseSync): void {
  avisarCambio(() => {
    const t = db
      .prepare(
        `SELECT t.cultivo_id, COALESCE(t.estacion_id, c.estacion_id) AS estacion_id
           FROM tareas t LEFT JOIN cultivos c ON c.id = t.cultivo_id WHERE t.id = ?`,
      )
      .get(id) as { cultivo_id: number | null; estacion_id: number | null } | undefined;
    return { tipo: "tarea", ...ids(t?.estacion_id, t?.cultivo_id) };
  });
}

/** Aviso de un cambio en el diario o en los cambios de fase de un cultivo, con su estación. */
export function avisarCultivo(tipo: "anotacion" | "fase", cultivoId: number, db: DatabaseSync): void {
  apuntarGeneracion(tipo);
  avisarCambio(() => {
    const c = db.prepare("SELECT estacion_id FROM cultivos WHERE id = ?").get(cultivoId) as
      | { estacion_id: number | null }
      | undefined;
    return { tipo, ...ids(c?.estacion_id, cultivoId) };
  });
}

function ids(estacion: number | null | undefined, cultivo: number | null | undefined): Omit<MensajeCambio, "tipo"> {
  const r: Omit<MensajeCambio, "tipo"> = {};
  if (estacion != null) r.estacion = estacion;
  if (cultivo != null) r.cultivo = cultivo;
  return r;
}

/**
 * Conexiones abiertas a la vez por sesión. Por HTTP/1.1 el navegador abre como mucho seis
 * por web, y cada pestaña visible con un flujo gasta una: más de cuatro dejarían a la
 * página sin conexiones para lo demás. Las pestañas ocultas cierran el suyo.
 */
export const MAX_CONEXIONES_POR_SESION = 4;

/**
 * Sin contraseña no hay sesiones: todas las pestañas, de todos los aparatos, cuentan
 * juntas, con un límite mayor.
 */
export const MAX_CONEXIONES_SIN_CLAVE = 16;

/** Cuántas conexiones hay abiertas con esa sesión (para los tests y /sistema). */
export function conexionesAbiertas(clave?: string): number {
  if (clave !== undefined) return conexiones().get(clave) ?? 0;
  let n = 0;
  for (const v of conexiones().values()) n += v;
  return n;
}

/** Ocupa una plaza de esa sesión; `null` si ya están todas ocupadas. Devuelve cómo soltarla (una sola vez). */
export function ocuparConexion(clave: string, maximo: number): (() => void) | null {
  const mapa = conexiones();
  const n = mapa.get(clave) ?? 0;
  if (n >= maximo) return null;
  mapa.set(clave, n + 1);
  let suelta = false;
  return () => {
    if (suelta) return;
    suelta = true;
    const quedan = (mapa.get(clave) ?? 1) - 1;
    if (quedan > 0) mapa.set(clave, quedan);
    else mapa.delete(clave);
  };
}

/** El valor de una cookie en la cabecera `Cookie`, o `undefined`. */
export function leerCookie(cabecera: string | null, nombre: string): string | undefined {
  if (!cabecera) return undefined;
  for (const parte of cabecera.split(";")) {
    const i = parte.indexOf("=");
    if (i < 0) continue;
    if (parte.slice(0, i).trim() === nombre) return parte.slice(i + 1).trim();
  }
  return undefined;
}

/**
 * Cabeceras del flujo. `no-cache` y `no-transform` para que ni el navegador ni un proxy lo
 * guarden ni lo compriman (comprimir obliga a esperar a tener un bloque, y los avisos no
 * llegarían); `X-Accel-Buffering: no` para que nginx no lo almacene.
 */
export const CABECERAS_FLUJO: Record<string, string> = {
  "Content-Type": "text/event-stream; charset=utf-8",
  "Cache-Control": "no-cache, no-store, no-transform",
  "X-Accel-Buffering": "no",
};

export interface OpcionesEventos {
  latido_ms?: number;
  entorno?: Record<string, string | undefined>;
  /** Reloj en segundos Unix, para comprobar la caducidad de la sesión (tests). */
  ahora_s?: () => number;
}

function respuestaJson(status: number, cuerpo: object, extra: Record<string, string> = {}): Response {
  return Response.json(cuerpo, { status, headers: { "Cache-Control": "no-store", ...extra } });
}

/**
 * `GET /api/eventos`. Sin sesión (si hay contraseña), 401 sin abrir nada. Con todas las
 * plazas de la sesión ocupadas, 429: la pestaña sigue con el refresco periódico. Si no,
 * el flujo: un saludo (`event: hola`), un aviso por cambio (`data: {"tipo":…}`) y un
 * latido (`event: latido`) cada `LATIDO_MS`. En cada latido se vuelve a mirar la sesión:
 * si ha caducado o la contraseña ha cambiado, se cierra. Al cerrarse (la pestaña se va,
 * se oculta o se corta la red) suelta su plaza y deja de escuchar.
 */
export function responderEventos(peticion: Request, opciones: OpcionesEventos = {}): Response {
  const entorno = opciones.entorno ?? process.env;
  const ahora_s = opciones.ahora_s ?? (() => Math.floor(Date.now() / 1000));
  const latido_ms = opciones.latido_ms ?? LATIDO_MS;
  const clave = claveConfigurada(entorno);
  const cookie = leerCookie(peticion.headers.get("cookie"), COOKIE_SESION);
  const conSesion = () => clave === null || sesionValida(cookie, clave, ahora_s());
  if (!conSesion()) {
    return respuestaJson(401, { error: "no_autorizado", mensaje: "Hace falta iniciar sesión en la web." });
  }
  const soltar = clave === null ? ocuparConexion("sin-clave", MAX_CONEXIONES_SIN_CLAVE) : ocuparConexion(`sesion:${cookie}`, MAX_CONEXIONES_POR_SESION);
  if (!soltar) {
    return respuestaJson(
      429,
      { error: "demasiadas_conexiones", mensaje: "Hay demasiadas pestañas con la actualización en vivo abierta." },
      { "Retry-After": "30" },
    );
  }

  const codificador = new TextEncoder();
  let terminar: () => void = () => {};
  const cuerpo = new ReadableStream<Uint8Array>({
    start(control) {
      let cerrado = false;
      const escribir = (texto: string) => {
        if (cerrado) return;
        try {
          control.enqueue(codificador.encode(texto));
        } catch {
          terminar();
        }
      };
      const dejarDeEscuchar = escucharCambios((m) => escribir(`data: ${textoMensaje(m)}\n\n`));
      const latido = setInterval(() => {
        if (!conSesion()) {
          terminar();
          return;
        }
        escribir(`event: latido\ndata: ${Date.now()}\n\n`);
      }, latido_ms);
      latido.unref?.();
      terminar = () => {
        if (cerrado) return;
        cerrado = true;
        clearInterval(latido);
        dejarDeEscuchar();
        soltar();
        peticion.signal.removeEventListener("abort", terminar);
        try {
          control.close();
        } catch {
          // Ya cerrado por el otro lado.
        }
      };
      peticion.signal.addEventListener("abort", terminar);
      // El saludo dice que el flujo llega de verdad hasta el navegador (no se queda en un proxy).
      escribir(`event: hola\ndata: ${JSON.stringify({ latido_ms })}\n\n`);
    },
    cancel() {
      terminar();
    },
  });
  if (peticion.signal.aborted) terminar();
  return new Response(cuerpo, { status: 200, headers: CABECERAS_FLUJO });
}
