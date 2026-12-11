// GET /recetas/<id>/receta.json: una receta (predefinida o propia) como archivo JSON, para
// importarla en otra instalación (src/lib/recetas-archivo.ts). El id va con guion:
// `/recetas/propia-3/receta.json`, `/recetas/predefinida-girgola/receta.json`.

import { respuestaArchivoReceta } from "@/lib/recetas-archivo";
import { haySesion, respuestaSinSesion } from "@/lib/sesion-servidor";

export const dynamic = "force-dynamic";

export async function GET(_peticion: Request, { params }: { params: Promise<{ id: string }> }) {
  // El proxy ya lo filtra; esto es por si deja de pasar por él.
  if (!(await haySesion())) return respuestaSinSesion();
  const { id } = await params;
  return respuestaArchivoReceta(id);
}
