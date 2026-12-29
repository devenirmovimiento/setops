// Quien solo puede ver (app de Home Assistant, opción `acceso_usuarios: ver`). El proxy de
// ingress (docker/ha/arrancar.mjs) sabe por el Supervisor si quien entra es administrador de
// Home Assistant; si no lo es y la opción lo admite para mirar, pone `CABECERA_ACCESO: ver`.
// Con ella, la web no escribe nada (src/proxy.ts rechaza lo que no sea GET o HEAD;
// `exigirSesion()`, también) y cierra lo de administradores (`rutaDeAdministrador`).
//
// La cabecera solo quita permisos, nunca los da: sin ella la web va como siempre, así que
// fuera de Home Assistant no hay nada que falsear.
//
// Sin dependencias de Next, de Node ni de la base: lo usan el proxy, el layout, la guarda del
// navegador y los tests.

/** La cabecera interna del proxy de ingress. Igual que `CABECERA_ACCESO` de arrancar.mjs. */
export const CABECERA_ACCESO = "x-setops-acceso";

export const TEXTO_SOLO_VER = "Tu usuario de Home Assistant solo puede ver.";
/** Qué hacer para poder más: quién lo cambia y dónde. */
export const TEXTO_PEDIR_PERMISO = "Un administrador puede cambiarlo en la configuración de la app setops.";

/** ¿Es de alguien que solo puede ver esta petición? */
export function soloVer(cabeceras: { get(nombre: string): string | null }): boolean {
  return cabeceras.get(CABECERA_ACCESO) === "ver";
}

/** ¿Solo puede ver quien tiene abierta esta página? En el navegador: el layout pone `data-solo-ver` en `<html>`. */
export function soloVerEnEstaPagina(): boolean {
  return typeof document !== "undefined" && document.documentElement.hasAttribute("data-solo-ver");
}

/**
 * Lo que no abre quien solo puede ver: Sistema entero (versiones, borrados, registro de errores y
 * la dirección del calendario, que lleva el token de la API) y la copia de la base, que lo trae
 * todo, también las contraseñas de las cajas. Se compara ya descodificada, como la ve Next.
 */
export function rutaDeAdministrador(ruta: string): boolean {
  let limpia: string;
  try {
    limpia = decodeURIComponent(ruta);
  } catch {
    return true;
  }
  limpia = limpia.replace(/\/{2,}/g, "/").toLowerCase();
  return ["/sistema", "/api/copia"].some((r) => limpia === r || limpia.startsWith(`${r}/`));
}
