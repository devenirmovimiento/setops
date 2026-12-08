// GET /api/v1/estaciones: lista de estaciones con su conexión y un resumen, para
// integraciones como Home Assistant (docs/api-web.md). Lee de la memoria del recolector y
// de SQLite: nunca pregunta a una estación.

import { listaEstaciones } from "@/lib/api-v1";
import { accesoPermitido, metodoNoPermitido, respuestaJson, respuestaNoAutorizado } from "@/lib/api-v1-acceso";
import { recolector } from "@/lib/recolector";
import { haySesion } from "@/lib/sesion-servidor";

export const dynamic = "force-dynamic";

export async function GET(peticion: Request) {
  if (!(await accesoPermitido(peticion.headers, haySesion))) return respuestaNoAutorizado();
  return respuestaJson(listaEstaciones(recolector()));
}

export const POST = metodoNoPermitido;
export const PUT = metodoNoPermitido;
export const PATCH = metodoNoPermitido;
export const DELETE = metodoNoPermitido;
export const OPTIONS = metodoNoPermitido;
