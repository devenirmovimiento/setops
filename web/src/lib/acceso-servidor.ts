// La segunda capa de «solo ver» (src/lib/acceso.ts), para `exigirSesion()`: lee la cabecera de la
// petición en curso. Aparte para que los tests que llaman a acciones fuera de una petición la
// sustituyan en un solo sitio (tests/aislar-base.ts).

import { headers } from "next/headers";
import { soloVer } from "./acceso";

/** ¿Manda esta petición alguien que solo puede ver? */
export async function peticionSoloVer(): Promise<boolean> {
  return soloVer(await headers());
}
