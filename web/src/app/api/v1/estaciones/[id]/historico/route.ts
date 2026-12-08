// GET /api/v1/estaciones/<id>/historico?rango=24h|7d|30d|90d|1a: los puntos del histórico
// de una estación, agregados como en las gráficas del panel (src/lib/historico.ts,
// `leerHistorico`). Solo lee SQLite (docs/api-web.md).

import { historicoEstacion, idDeRuta, rangoDeConsulta, respuestaRangoInvalido } from "@/lib/api-v1";
import {
  accesoPermitido,
  metodoNoPermitido,
  respuestaJson,
  respuestaNoAutorizado,
  respuestaNoEncontrada,
} from "@/lib/api-v1-acceso";
import { haySesion } from "@/lib/sesion-servidor";

export const dynamic = "force-dynamic";

export async function GET(peticion: Request, { params }: { params: Promise<{ id: string }> }) {
  if (!(await accesoPermitido(peticion.headers, haySesion))) return respuestaNoAutorizado();
  const rango = rangoDeConsulta(new URL(peticion.url).searchParams.get("rango"));
  if (rango === null) return respuestaRangoInvalido();
  const id = idDeRuta((await params).id);
  const historico = id === null ? null : historicoEstacion(id, rango);
  return historico ? respuestaJson(historico) : respuestaNoEncontrada();
}

export const POST = metodoNoPermitido;
export const PUT = metodoNoPermitido;
export const PATCH = metodoNoPermitido;
export const DELETE = metodoNoPermitido;
export const OPTIONS = metodoNoPermitido;
