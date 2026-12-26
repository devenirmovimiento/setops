// GET /especies/especies.json: las especies propias como archivo JSON, para importarlas en otra
// instalación (src/lib/especies-archivo.ts). Sin parámetros, todas; con `?especie=<número>` (se
// puede repetir), solo esas.

import { respuestaArchivoEspecies } from "@/lib/especies-archivo";
import { haySesion, respuestaSinSesion } from "@/lib/sesion-servidor";

export const dynamic = "force-dynamic";

export async function GET(peticion: Request) {
  // El proxy ya lo filtra; esto es por si deja de pasar por él.
  if (!(await haySesion())) return respuestaSinSesion();
  return respuestaArchivoEspecies(new URL(peticion.url).searchParams.getAll("especie"));
}
