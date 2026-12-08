// GET /api/v1/tareas: las tareas pendientes con su urgencia (vencida, hoy, próxima o sin
// fecha), para integraciones como Home Assistant (docs/api-web.md). Solo lee de SQLite.

import { listaTareas } from "@/lib/api-v1";
import { accesoPermitido, metodoNoPermitido, respuestaJson, respuestaNoAutorizado } from "@/lib/api-v1-acceso";
import { haySesion } from "@/lib/sesion-servidor";

export const dynamic = "force-dynamic";

export async function GET(peticion: Request) {
  if (!(await accesoPermitido(peticion.headers, haySesion))) return respuestaNoAutorizado();
  return respuestaJson(listaTareas());
}

export const POST = metodoNoPermitido;
export const PUT = metodoNoPermitido;
export const PATCH = metodoNoPermitido;
export const DELETE = metodoNoPermitido;
export const OPTIONS = metodoNoPermitido;
