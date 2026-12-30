// Acceso a la API de lectura (`/api/v1/`, src/lib/api-v1.ts y docs/api-web.md). Separado
// para que el proxy (src/proxy.ts) lo use sin cargar el recolector ni la base de datos.
//
// Con `SETOPS_API_TOKEN`, una cabecera `Authorization: Bearer <token>` con ese token vale
// (se compara en tiempo constante); un `Bearer` con otro token da 401. Sin `Bearer`, vale
// lo mismo que en el resto de la web: la sesión si hay `SETOPS_CLAVE`, y abierto si no. El
// token no se escribe en el registro ni en ninguna respuesta, y no abre ninguna otra ruta.
//
// El calendario (`/api/v1/calendario.ics`) es distinto: lo piden aplicaciones de calendario
// que no saben poner cabeceras, así que admite el token también en la URL (`?token=`), y
// solo responde con el token: sin `SETOPS_API_TOKEN`, o sin token en la petición, da 401
// aunque la web esté abierta o haya sesión (`accesoCalendario`).

import { claveCorrecta } from "./sesion";

/** Prefijo de las rutas de esta API. */
export const PREFIJO_API_V1 = "/api/v1";

/** Ruta del calendario en iCal, la única que admite el token en la URL. */
export const RUTA_CALENDARIO_ICS = `${PREFIJO_API_V1}/calendario.ics`;

/** ¿Es una ruta de la API de lectura? */
export function rutaApiV1(ruta: string): boolean {
  return ruta === PREFIJO_API_V1 || ruta.startsWith(`${PREFIJO_API_V1}/`);
}

/** El token de la API, o `null` si no está definido (variable ausente o vacía). */
export function tokenApiConfigurado(entorno: Record<string, string | undefined> = process.env): string | null {
  const token = entorno.SETOPS_API_TOKEN?.trim();
  return token ? token : null;
}

/** El token de una cabecera `Authorization: Bearer <token>`, o `null` si no trae uno. */
export function bearerDe(autorizacion: string | null | undefined): string | null {
  const m = /^Bearer[ \t]+(\S+)[ \t]*$/i.exec(autorizacion ?? "");
  return m ? m[1] : null;
}

/**
 * ¿Trae la petición un `Bearer` que la ruta tiene que comprobar? Solo con
 * `SETOPS_API_TOKEN` definida: sin ella, la cabecera no cuenta y manda la sesión.
 */
export function traeBearerDeApi(cabeceras: Headers, entorno: Record<string, string | undefined> = process.env): boolean {
  return tokenApiConfigurado(entorno) !== null && bearerDe(cabeceras.get("authorization")) !== null;
}

/**
 * ¿Trae la petición al calendario un `?token=` que la ruta tiene que comprobar? Como
 * `traeBearerDeApi`, solo con `SETOPS_API_TOKEN` definida y solo en `RUTA_CALENDARIO_ICS`.
 */
export function traeTokenEnUrl(
  ruta: string,
  busqueda: URLSearchParams,
  entorno: Record<string, string | undefined> = process.env,
): boolean {
  return ruta === RUTA_CALENDARIO_ICS && tokenApiConfigurado(entorno) !== null && Boolean(busqueda.get("token"));
}

/**
 * Acceso al calendario en iCal: `token` (el de la API, en `Authorization: Bearer` o en
 * `?token=`), `token_invalido`, `sin_token` (no trae ninguno) o `sin_configurar` (no hay
 * `SETOPS_API_TOKEN`). Solo `token` deja pasar.
 */
export function accesoCalendario(
  cabeceras: Headers,
  busqueda: URLSearchParams,
  entorno: Record<string, string | undefined> = process.env,
): ComprobacionToken | "sin_configurar" {
  const token = tokenApiConfigurado(entorno);
  if (token === null) return "sin_configurar";
  const pedido = bearerDe(cabeceras.get("authorization")) ?? busqueda.get("token");
  if (!pedido) return "sin_token";
  return claveCorrecta(pedido, token) ? "token" : "token_invalido";
}

/**
 * Resultado de comprobar el acceso: `token` (Bearer correcto), `token_invalido` (Bearer
 * con otro token) o `sin_token` (no trae Bearer, o no hay token configurado: decide la
 * sesión).
 */
export type ComprobacionToken = "token" | "token_invalido" | "sin_token";

export function comprobarToken(cabeceras: Headers, entorno: Record<string, string | undefined> = process.env): ComprobacionToken {
  const token = tokenApiConfigurado(entorno);
  const bearer = bearerDe(cabeceras.get("authorization"));
  if (token === null || bearer === null) return "sin_token";
  return claveCorrecta(bearer, token) ? "token" : "token_invalido";
}

const SIN_CACHE = { "Cache-Control": "no-store" };

export function respuestaJson(cuerpo: unknown, status = 200, cabeceras: Record<string, string> = {}): Response {
  return Response.json(cuerpo, { status, headers: { ...SIN_CACHE, ...cabeceras } });
}

/** 401 de la API. No dice qué token llegó ni cuál se esperaba. */
export function respuestaNoAutorizado(
  mensaje = "Hace falta el token de la API (Authorization: Bearer) o una sesión en la web.",
): Response {
  return respuestaJson(
    {
      error: "no_autorizado",
      mensaje,
    },
    401,
    { "WWW-Authenticate": 'Bearer realm="setops"' },
  );
}

/** Lo que dice el 401 del calendario según lo que falte (`accesoCalendario`). */
export const MENSAJES_CALENDARIO: Record<Exclude<ReturnType<typeof accesoCalendario>, "token">, string> = {
  sin_configurar: "El calendario necesita el token de la API: define SETOPS_API_TOKEN en la web.",
  sin_token: "Hace falta el token de la API (Authorization: Bearer o ?token=).",
  token_invalido: "Hace falta el token de la API (Authorization: Bearer o ?token=).",
};

/**
 * El 401 de una ruta de `/api/v1` cuando el proxy la corta antes de llegar a la ruta: el
 * mismo que daría la ruta (con `WWW-Authenticate` y, en el calendario, el mensaje de lo que
 * falta), para que una integración vea siempre la misma respuesta.
 */
export function respuestaNoAutorizadoApiV1(
  ruta: string,
  cabeceras: Headers,
  busqueda: URLSearchParams,
  entorno: Record<string, string | undefined> = process.env,
): Response {
  if (ruta !== RUTA_CALENDARIO_ICS) return respuestaNoAutorizado();
  const acceso = accesoCalendario(cabeceras, busqueda, entorno);
  return respuestaNoAutorizado(MENSAJES_CALENDARIO[acceso === "token" ? "token_invalido" : acceso]);
}

/**
 * 405 para todo lo que no sea `GET` (o `HEAD`, que Next responde con el mismo `GET`).
 * También `OPTIONS`: sin exportarlo, Next respondería `204` por su cuenta.
 */
export function metodoNoPermitido(): Response {
  return respuestaJson(
    { error: "metodo_no_permitido", mensaje: "Esta API solo admite GET." },
    405,
    { Allow: "GET, HEAD" },
  );
}

export function respuestaNoEncontrada(mensaje = "No hay ninguna estación con ese id."): Response {
  return respuestaJson({ error: "no_encontrada", mensaje }, 404);
}

/**
 * Comprueba el acceso de una petición. `haySesion` es la comprobación de la sesión de la
 * web (src/lib/sesion-servidor.ts); se pasa para no depender de Next aquí.
 */
export async function accesoPermitido(
  cabeceras: Headers,
  haySesion: () => Promise<boolean>,
  entorno: Record<string, string | undefined> = process.env,
): Promise<boolean> {
  const token = comprobarToken(cabeceras, entorno);
  if (token === "token") return true;
  if (token === "token_invalido") return false;
  return haySesion();
}
