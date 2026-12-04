// Modo de vista de las pantallas de consulta: «Día a día» (`diario`, por defecto) con lo
// necesario para el uso diario, y «En profundidad» (`profundo`), que añade el resto. La
// etiqueta visible no es «Diario» porque esa palabra ya nombra el diario de cultivo.
//
// La preferencia va en una cookie por dispositivo, como el tema (src/lib/tema.ts), para que
// el servidor pinte el modo en el primer HTML. El parámetro `?vista=` manda solo en esa
// petición y no cambia la cookie: precedencia URL > cookie > `diario`.
//
// Reglas (web/README.md, «Modo día a día y modo en profundidad»): el profundo añade y nunca
// sustituye, y lo que no toca en el modo se omite en el servidor, no se oculta con CSS.

export const COOKIE_VISTA = "setops_vista";

export type Vista = "diario" | "profundo";

export const VISTAS: readonly Vista[] = ["diario", "profundo"];

/** Por defecto: lo que ve quien llega sin cookie ni parámetro. */
export const VISTA_POR_DEFECTO: Vista = "diario";

/** Un año, igual que la del tema: es solo una preferencia de presentación. */
export const DURACION_VISTA_S = 365 * 24 * 60 * 60;

/** Nombre del parámetro de la URL que fuerza el modo en una petición. */
export const PARAMETRO_VISTA = "vista";

/** Texto visible de cada modo. */
export const NOMBRES_VISTA: Record<Vista, string> = {
  diario: "Día a día",
  profundo: "En profundidad",
};

/** El valor, si es uno de los dos modos; si no (vacío, repetido, otra cosa), `null`. */
export function comoVista(valor: unknown): Vista | null {
  return valor === "diario" || valor === "profundo" ? valor : null;
}

/**
 * El modo de una petición: el de la URL si es válido, si no el de la cookie, y si tampoco,
 * `diario`. Un parámetro repetido (`?vista=a&vista=b`, que llega como lista) no cuenta.
 */
export function leerVista(valorUrl: unknown, valorCookie: unknown): Vista {
  return comoVista(valorUrl) ?? comoVista(valorCookie) ?? VISTA_POR_DEFECTO;
}

/** El modo de una petición y si es la URL quien lo impone frente a la preferencia guardada. */
export interface VistaPeticion {
  vista: Vista;
  /** La preferencia del dispositivo (cookie o, sin ella, `diario`). */
  preferida: Vista;
  /** La URL pide un modo distinto del preferido: se enseña la franja para volver. */
  forzada: boolean;
}

export function resolverVista(valorUrl: unknown, valorCookie: unknown): VistaPeticion {
  const vista = leerVista(valorUrl, valorCookie);
  const preferida = leerVista(undefined, valorCookie);
  return { vista, preferida, forzada: vista !== preferida };
}

type Parametros = Record<string, string | readonly string[] | undefined | null>;

/**
 * Enlace a `ruta` con sus `parametros` (p. ej. `{ rango: "7d" }`) y el modo:
 * - `vista` dada: la fuerza con `?vista=` (para enlazar a lo que solo hay en profundidad);
 * - `vista` `null`: quita `?vista=` y deja mandar la preferencia;
 * - sin `vista` (`undefined`): conserva el `vista` que venga en `parametros`.
 * `ancla` va detrás, sin `#`. Los parámetros vacíos o `null` se omiten.
 */
export function enlaceVista(ruta: string, parametros: Parametros = {}, vista?: Vista | null, ancla?: string): string {
  const busqueda = new URLSearchParams();
  for (const [clave, valor] of Object.entries(parametros)) {
    if (clave === PARAMETRO_VISTA && vista !== undefined) continue;
    if (valor === undefined || valor === null) continue;
    for (const v of typeof valor === "string" ? [valor] : valor) if (v !== "") busqueda.append(clave, v);
  }
  if (vista) busqueda.set(PARAMETRO_VISTA, vista);
  const consulta = busqueda.toString();
  return `${ruta}${consulta ? `?${consulta}` : ""}${ancla ? `#${ancla}` : ""}`;
}

/**
 * Para la acción que guarda la preferencia: la ruta a la que volver si la página desde la
 * que se cambió llevaba `?vista=` (si no, el parámetro seguiría mandando sobre la cookie
 * recién guardada y parecería que el conmutador no hace nada). Solo rutas del mismo
 * origen; si no hay que volver a ninguna parte, `null`.
 */
export function rutaSinVista(referer: string | null | undefined, origen: string | null | undefined): string | null {
  if (!referer) return null;
  let url: URL;
  try {
    url = new URL(referer);
  } catch {
    return null;
  }
  if (!url.searchParams.has(PARAMETRO_VISTA)) return null;
  if (origen && url.host !== origen) return null;
  url.searchParams.delete(PARAMETRO_VISTA);
  return `${url.pathname}${url.search}`;
}
