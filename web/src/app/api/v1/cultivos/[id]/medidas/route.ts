// GET /api/v1/cultivos/<id>/medidas: lo que se ha medido a mano en la planta o el bloque de un
// cultivo, en curso o cerrado (src/lib/medidas-cultivo-datos.ts). Solo lee SQLite (docs/api-web.md).

import { idDeRuta, medidasCultivo } from "@/lib/api-v1";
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
  const id = idDeRuta((await params).id);
  const medidas = id === null ? null : medidasCultivo(id);
  return medidas ? respuestaJson(medidas) : respuestaNoEncontrada("No hay ningún cultivo con ese id.");
}

export const POST = metodoNoPermitido;
export const PUT = metodoNoPermitido;
export const PATCH = metodoNoPermitido;
export const DELETE = metodoNoPermitido;
export const OPTIONS = metodoNoPermitido;
