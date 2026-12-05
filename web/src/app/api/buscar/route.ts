// GET /api/buscar?q=…: la búsqueda global para la paleta (Ctrl+K), en JSON. Es de uso
// interno de la web: solo con sesión (ni siquiera vale el token de la API de lectura), y
// sin sesión no llega a tocar la base de datos. La página `/buscar` da lo mismo sin JavaScript.

import { LIMITE_PALETA, buscar } from "@/lib/busqueda";
import { haySesion, respuestaSinSesion } from "@/lib/sesion-servidor";

export const dynamic = "force-dynamic";

export async function GET(peticion: Request) {
  if (!(await haySesion())) return respuestaSinSesion();
  const consulta = new URL(peticion.url).searchParams.get("q");
  return Response.json(buscar(consulta, { limite: LIMITE_PALETA }), { headers: { "Cache-Control": "no-store" } });
}
