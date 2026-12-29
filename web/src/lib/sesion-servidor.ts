// Comprobación de la sesión dentro del servidor de Next (acciones de servidor, rutas y
// componentes). El proxy ya filtra las peticiones, pero cada acción la repite: si una
// acción cambia de ruta o el proxy no la cubre, sigue sin poder llamarse sin sesión.

import { cookies } from "next/headers";
import { TEXTO_SOLO_VER } from "./acceso";
import { peticionSoloVer } from "./acceso-servidor";
import { TEXTO_SOLO_LECTURA, modoDemo } from "./demo";
import { COOKIE_SESION, claveConfigurada, sesionValida } from "./sesion";

export class SinSesion extends Error {
  constructor() {
    super("Hace falta iniciar sesión en la web.");
    this.name = "SinSesion";
  }
}

/**
 * En modo demo no se escribe nada (src/lib/demo.ts). El proxy ya rechaza toda petición que no
 * sea GET o HEAD; esto es la segunda capa, por si una acción llega por otro camino.
 */
export class SoloLectura extends Error {
  constructor(mensaje = TEXTO_SOLO_LECTURA) {
    super(mensaje);
    this.name = "SoloLectura";
  }
}

/**
 * Lanza `SoloLectura` en modo demo. La llaman `exigirSesion()` y las acciones que no piden
 * sesión (el tema, la barra, los atajos, entrar y salir): ninguna acción escribe en la demo.
 */
export function rechazarEnDemo(): void {
  if (modoDemo()) throw new SoloLectura();
}

/** `true` si no hay contraseña configurada o si la petición trae una sesión válida. */
export async function haySesion(): Promise<boolean> {
  const clave = claveConfigurada();
  if (!clave) return true;
  return sesionValida((await cookies()).get(COOKIE_SESION)?.value, clave);
}

/**
 * Lanza `SinSesion` si hay contraseña configurada y la petición no trae una sesión válida, y
 * `SoloLectura` en modo demo o si quien la manda solo puede ver (src/lib/acceso.ts). Toda acción de servidor que escribe empieza por aquí
 * (tests/acciones-protegidas.test.ts lo comprueba).
 */
export async function exigirSesion(): Promise<void> {
  rechazarEnDemo();
  if (await peticionSoloVer()) throw new SoloLectura(TEXTO_SOLO_VER);
  if (!(await haySesion())) throw new SinSesion();
}

/** Respuesta 401 para las rutas que devuelven archivos (exportación y copia). */
export function respuestaSinSesion(): Response {
  return Response.json(
    { error: "no_autorizado", mensaje: "Hace falta iniciar sesión en la web." },
    { status: 401, headers: { "Cache-Control": "no-store" } },
  );
}
