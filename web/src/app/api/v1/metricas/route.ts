// GET /api/v1/metricas: las estaciones en el formato de texto de Prometheus
// (docs/api-web.md), con el mismo acceso que el resto de /api/v1. Lee de la memoria del
// recolector y de SQLite: nunca pregunta a una estación.

import { accesoPermitido, metodoNoPermitido, respuestaNoAutorizado } from "@/lib/api-v1-acceso";
import { formatearMetricas, muestrasDeEstaciones, TIPO_METRICAS } from "@/lib/metricas";
import { recolector } from "@/lib/recolector";
import { haySesion } from "@/lib/sesion-servidor";

export const dynamic = "force-dynamic";

export async function GET(peticion: Request) {
  if (!(await accesoPermitido(peticion.headers, haySesion))) return respuestaNoAutorizado();
  return new Response(formatearMetricas(muestrasDeEstaciones(recolector())), {
    headers: { "Content-Type": TIPO_METRICAS, "Cache-Control": "no-store" },
  });
}

export const POST = metodoNoPermitido;
export const PUT = metodoNoPermitido;
export const PATCH = metodoNoPermitido;
export const DELETE = metodoNoPermitido;
export const OPTIONS = metodoNoPermitido;
