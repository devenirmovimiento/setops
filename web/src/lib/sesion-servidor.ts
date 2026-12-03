// Comprobación de la sesión dentro del servidor de Next (acciones de servidor, rutas y
// componentes). El proxy ya filtra las peticiones, pero cada acción la repite: si una
// acción cambia de ruta o el proxy no la cubre, sigue sin poder llamarse sin sesión.

import { cookies } from "next/headers";
import { COOKIE_SESION, claveConfigurada, sesionValida } from "./sesion";

export class SinSesion extends Error {
  constructor() {
    super("Hace falta iniciar sesión en la web.");
    this.name = "SinSesion";
  }
}

/** `true` si no hay contraseña configurada o si la petición trae una sesión válida. */
export async function haySesion(): Promise<boolean> {
  const clave = claveConfigurada();
  if (!clave) return true;
  return sesionValida((await cookies()).get(COOKIE_SESION)?.value, clave);
}

/** Lanza `SinSesion` si hay contraseña configurada y la petición no trae una sesión válida. */
export async function exigirSesion(): Promise<void> {
  if (!(await haySesion())) throw new SinSesion();
}

/** Respuesta 401 para las rutas que devuelven archivos (exportación y copia). */
export function respuestaSinSesion(): Response {
  return Response.json(
    { error: "no_autorizado", mensaje: "Hace falta iniciar sesión en la web." },
    { status: 401, headers: { "Cache-Control": "no-store" } },
  );
}
