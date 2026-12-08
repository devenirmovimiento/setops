// GET /api/v1/estaciones/<id>: estado en vivo de una estación (valores de control, VPD y
// punto de rocío, actuadores con su motivo, consignas, avisos, alertas activas y cultivo
// en curso) y la antigüedad del dato (docs/api-web.md). Lee de la memoria del recolector y
// de SQLite: nunca pregunta a la estación.

import { detalleEstacion, idDeRuta } from "@/lib/api-v1";
import {
  accesoPermitido,
  metodoNoPermitido,
  respuestaJson,
  respuestaNoAutorizado,
  respuestaNoEncontrada,
} from "@/lib/api-v1-acceso";
import { recolector } from "@/lib/recolector";
import { haySesion } from "@/lib/sesion-servidor";

export const dynamic = "force-dynamic";

export async function GET(peticion: Request, { params }: { params: Promise<{ id: string }> }) {
  if (!(await accesoPermitido(peticion.headers, haySesion))) return respuestaNoAutorizado();
  const id = idDeRuta((await params).id);
  const detalle = id === null ? null : detalleEstacion(id, recolector());
  return detalle ? respuestaJson(detalle) : respuestaNoEncontrada();
}

export const POST = metodoNoPermitido;
export const PUT = metodoNoPermitido;
export const PATCH = metodoNoPermitido;
export const DELETE = metodoNoPermitido;
export const OPTIONS = metodoNoPermitido;
