// GET /rendimiento/rendimiento.csv?desde=&hasta=&especie=&caja=: la tabla de cultivos del tablero de
// rendimiento, uno por línea, con los mismos filtros que la página (src/lib/exportar-cultivos.ts).

import { respuestaExportacionRendimiento } from "@/lib/exportar-cultivos";
import { haySesion, respuestaSinSesion } from "@/lib/sesion-servidor";

export const dynamic = "force-dynamic";

export async function GET(peticion: Request) {
  // El proxy ya lo filtra; esto es por si deja de pasar por él.
  if (!(await haySesion())) return respuestaSinSesion();
  return respuestaExportacionRendimiento(new URL(peticion.url).searchParams);
}
