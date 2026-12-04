// GET /cultivos/cultivos.csv?estacion=<id>: los cultivos, uno por línea, con lo cosechado y la eficiencia, como
// CSV (src/lib/exportar-cultivos.ts). Sin `estacion`, los de todas las estaciones.

import { respuestaExportacionCultivos } from "@/lib/exportar-cultivos";
import { haySesion, respuestaSinSesion } from "@/lib/sesion-servidor";

export const dynamic = "force-dynamic";

export async function GET(peticion: Request) {
  // El proxy ya lo filtra; esto es por si deja de pasar por él.
  if (!(await haySesion())) return respuestaSinSesion();
  return respuestaExportacionCultivos("cultivos", new URL(peticion.url).searchParams);
}
