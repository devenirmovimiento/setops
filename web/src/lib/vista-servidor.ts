// El modo de vista (src/lib/vista.ts) de la petición en curso, dentro del servidor de Next:
// el `?vista=` de la página y la cookie del dispositivo.

import { cookies } from "next/headers";
import { COOKIE_VISTA, PARAMETRO_VISTA, leerVista, resolverVista, type Vista, type VistaPeticion } from "./vista";

/** La preferencia guardada en este dispositivo (la cabecera la marca en el conmutador). */
export async function vistaPreferida(): Promise<Vista> {
  return leerVista(undefined, (await cookies()).get(COOKIE_VISTA)?.value);
}

/** El modo con el que pintar una página, a partir de sus `searchParams`. */
export async function vistaDePagina(
  parametros: Record<string, string | string[] | undefined> | undefined,
): Promise<VistaPeticion> {
  return resolverVista(parametros?.[PARAMETRO_VISTA], (await cookies()).get(COOKIE_VISTA)?.value);
}
