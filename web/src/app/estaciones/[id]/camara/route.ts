// GET /estaciones/<id>/camara: lo que ve ahora la cámara de la estación (src/lib/camara.ts). Se
// lo pide la web a la cámara: el navegador no tiene por qué llegar a ella. Sin `tam`, la foto
// entera, tal como sale; con `?tam=vista`, reducida para la página de la caja.

import { CamaraNoResponde, LADO_VISTA_CAMARA, fotoDeEstacion } from "@/lib/camara";
import { reductorSharp } from "@/lib/fotos-tamanos";
import { haySesion, respuestaSinSesion } from "@/lib/sesion-servidor";

export const dynamic = "force-dynamic";

const sinCache = { "Cache-Control": "no-store" };

export async function GET(peticion: Request, { params }: { params: Promise<{ id: string }> }) {
  if (!(await haySesion())) return respuestaSinSesion();
  const { id } = await params;
  const foto = /^\d{1,15}$/.test(id)
    ? await fotoDeEstacion(Number(id)).catch((e: unknown) => {
        if (e instanceof CamaraNoResponde) return e;
        throw e;
      })
    : null;
  if (foto === null) {
    return Response.json({ error: "sin_camara", mensaje: "Esa estación no tiene cámara." }, { status: 404, headers: sinCache });
  }
  if (foto instanceof CamaraNoResponde) {
    return Response.json({ error: "camara_no_responde", mensaje: foto.message }, { status: 502, headers: sinCache });
  }
  let { mime, datos } = foto;
  if (new URL(peticion.url).searchParams.get("tam") === "vista" && Math.max(foto.ancho, foto.alto) > LADO_VISTA_CAMARA) {
    const reducir = await reductorSharp();
    try {
      if (reducir) {
        datos = await reducir(datos, LADO_VISTA_CAMARA, 80);
        mime = "image/jpeg";
      }
    } catch {
      // No se deja reducir: va entera.
    }
  }
  return new Response(Buffer.from(datos), {
    headers: { "Content-Type": mime, "Content-Length": String(datos.length), "X-Content-Type-Options": "nosniff", ...sinCache },
  });
}
