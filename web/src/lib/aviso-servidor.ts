// Poner y quitar el aviso temporal (src/lib/aviso-temporal.ts) desde una acción de servidor.

import { cookies } from "next/headers";
import { COOKIE_AVISO, DURACION_COOKIE_AVISO_S, codificarAviso, type AvisoTemporal } from "./aviso-temporal";

/** Deja un aviso para la página que se pinta tras la acción. Sustituye al que hubiera. */
export async function ponerAviso(aviso: Omit<AvisoTemporal, "marca">): Promise<void> {
  (await cookies()).set(COOKIE_AVISO, codificarAviso({ ...aviso, marca: Date.now() }), {
    path: "/",
    sameSite: "lax",
    maxAge: DURACION_COOKIE_AVISO_S,
    httpOnly: true,
  });
}

export async function quitarAviso(): Promise<void> {
  (await cookies()).delete(COOKIE_AVISO);
}
