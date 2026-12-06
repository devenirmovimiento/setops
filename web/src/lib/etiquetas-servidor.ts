// La base de los QR de las etiquetas en una página del servidor: la puesta en /sistema o,
// sin ella, la dirección con la que se está viendo la web (src/lib/etiquetas.ts).

import { headers } from "next/headers";
import { baseQr, leerDireccionQr, origenDeCabeceras } from "./etiquetas";

export async function baseQrDeLaPeticion(): Promise<string> {
  return baseQr(leerDireccionQr(), origenDeCabeceras(await headers()));
}
