import { notFound, redirect } from "next/navigation";
import { buscarEstacion } from "@/lib/estaciones";
import { rutaPlaca } from "@/lib/secciones-estacion";

export const dynamic = "force-dynamic";

/**
 * La ficha de una placa se juntó con la composición en la subsección «Placa y composición»
 * de su estación (`/estaciones/<id>/composicion`). Esta ruta queda para los enlaces y
 * marcadores de antes: redirige allí, y el navegador conserva el ancla (`#correccion`,
 * `#consumo`, `#esquema`, `#salud`: las mismas secciones, con el mismo id). El archivo del
 * esquema sigue aquí: `/placas/<id>/esquema.svg`.
 */
export default async function FichaDePlaca({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const estacion = /^\d+$/.test(id) ? buscarEstacion(Number(id)) : null;
  if (!estacion) notFound();
  redirect(rutaPlaca(estacion.id));
}
