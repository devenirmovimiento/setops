// GET /inventario/movimientos.csv: los movimientos del inventario, uno por línea, con lo que quedó tras cada uno, como CSV
// (src/lib/exportar-inventario.ts).

import { respuestaExportacionInventario } from "@/lib/exportar-inventario";
import { haySesion, respuestaSinSesion } from "@/lib/sesion-servidor";

export const dynamic = "force-dynamic";

export async function GET() {
  // El proxy ya lo filtra; esto es por si deja de pasar por él.
  if (!(await haySesion())) return respuestaSinSesion();
  return respuestaExportacionInventario("movimientos");
}
