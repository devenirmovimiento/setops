// GET /estaciones/<id>/exportar.csv?desde=AAAA-MM-DD&hasta=AAAA-MM-DD: las lecturas de
// la estación, una por minuto y sin agregar, como CSV (src/lib/exportar.ts). Sin fechas,
// los últimos 30 días.

import { respuestaExportacion } from "@/lib/exportar";
import { haySesion, respuestaSinSesion } from "@/lib/sesion-servidor";

export const dynamic = "force-dynamic";

export async function GET(peticion: Request, { params }: { params: Promise<{ id: string }> }) {
  // El proxy ya lo filtra; esto es por si deja de pasar por él.
  if (!(await haySesion())) return respuestaSinSesion();
  const { id } = await params;
  return respuestaExportacion(id, new URL(peticion.url).searchParams);
}
