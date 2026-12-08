// GET /api/v1/resumen: un objeto pequeño para un panel (cajas conectadas, alertas, tareas que
// tocan y el próximo cambio de fase), para integraciones como Home Assistant
// (docs/api-web.md). Lee de la memoria del recolector y de SQLite: nunca pregunta a una estación.

import { resumenGeneral } from "@/lib/api-v1";
import { accesoPermitido, metodoNoPermitido, respuestaJson, respuestaNoAutorizado } from "@/lib/api-v1-acceso";
import { recolector } from "@/lib/recolector";
import { haySesion } from "@/lib/sesion-servidor";

export const dynamic = "force-dynamic";

export async function GET(peticion: Request) {
  if (!(await accesoPermitido(peticion.headers, haySesion))) return respuestaNoAutorizado();
  return respuestaJson(resumenGeneral(recolector()));
}

export const POST = metodoNoPermitido;
export const PUT = metodoNoPermitido;
export const PATCH = metodoNoPermitido;
export const DELETE = metodoNoPermitido;
export const OPTIONS = metodoNoPermitido;
