// GET /placas/<id>/esquema.svg: el esquema de conexión de la estación como archivo SVG, para
// abrirlo solo e imprimirlo o, con `?descargar=1`, descargarlo. Lleva el cableado, sin el
// estado en vivo: es un documento para tener al lado de la caja, no una pantalla.

import { buscarEstacion } from "@/lib/estaciones";
import { esquemaDePlaca, svgDePlaca } from "@/lib/esquema-placa";
import { leerPlaca } from "@/lib/placas";

export const dynamic = "force-dynamic";

const texto = (cuerpo: string, status: number) =>
  new Response(cuerpo, { status, headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store" } });

export async function GET(peticion: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const estacion = /^\d+$/.test(id) ? buscarEstacion(Number(id)) : null;
  if (!estacion) return texto("No hay ninguna estación con ese número.\n", 404);
  const datos = await leerPlaca(estacion);
  const dibujo = esquemaDePlaca(datos);
  if (!dibujo) return texto("La web todavía no sabe cómo está montada esta estación: no puede dibujar su esquema.\n", 503);
  const descargar = new URL(peticion.url).searchParams.has("descargar");
  // El nombre de red ya es [a-z0-9-]; por si acaso, nada más en el nombre del archivo.
  const archivo = `esquema-${estacion.nombre_red.replace(/[^a-z0-9-]/gi, "") || estacion.id}.svg`;
  return new Response(svgDePlaca(datos, dibujo.esquema, { enVivo: false }), {
    headers: {
      "Content-Type": "image/svg+xml; charset=utf-8",
      "Content-Disposition": `${descargar ? "attachment" : "inline"}; filename="${archivo}"`,
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
      // Un SVG abierto solo es un documento: que no cargue ni ejecute nada.
      "Content-Security-Policy": "default-src 'none'; style-src 'unsafe-inline'",
    },
  });
}
