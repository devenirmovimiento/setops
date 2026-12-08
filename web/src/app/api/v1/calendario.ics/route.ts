// GET /api/v1/calendario.ics: el calendario de /calendario en iCalendar, para suscribirse
// desde otra aplicación (docs/api-web.md). Solo con el token de la API, en
// `Authorization: Bearer` o en `?token=`; admite los filtros de la página (`tipo`, `caja`,
// `cultivo`). Solo lee de SQLite.

import { respuestaCalendarioIcal } from "@/lib/calendario-ics";
import { metodoNoPermitido } from "@/lib/api-v1-acceso";

export const dynamic = "force-dynamic";

export async function GET(peticion: Request) {
  return respuestaCalendarioIcal(peticion);
}

export const POST = metodoNoPermitido;
export const PUT = metodoNoPermitido;
export const PATCH = metodoNoPermitido;
export const DELETE = metodoNoPermitido;
export const OPTIONS = metodoNoPermitido;
