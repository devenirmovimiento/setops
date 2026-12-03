// GET /estaciones/<id>/exportar.csv?desde=AAAA-MM-DD&hasta=AAAA-MM-DD: las lecturas de
// la estación, una por minuto y sin agregar, como CSV (src/lib/exportar.ts). Sin fechas,
// los últimos 30 días.

import { respuestaExportacion } from "@/lib/exportar";

export const dynamic = "force-dynamic";

export async function GET(peticion: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return respuestaExportacion(id, new URL(peticion.url).searchParams);
}
