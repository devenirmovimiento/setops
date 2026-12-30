// GET /especies/especie.json?especie=<número>: una especie propia con sus recetas y sus perfiles en
// un solo archivo JSON, para compartirla (src/lib/especie-completa.ts). `fuentes`, opcional, es el
// texto que se escribe en «Compartir».

import { respuestaEspecieCompleta } from "@/lib/especie-completa";
import { haySesion, respuestaSinSesion } from "@/lib/sesion-servidor";

export const dynamic = "force-dynamic";

export async function GET(peticion: Request) {
  // El proxy ya lo filtra; esto es por si deja de pasar por él.
  if (!(await haySesion())) return respuestaSinSesion();
  const parametros = new URL(peticion.url).searchParams;
  return respuestaEspecieCompleta(parametros.get("especie"), parametros.get("fuentes") ?? "");
}
