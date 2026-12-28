// GET /cultivos/timelapses/<id>: el vídeo de un timelapse (src/lib/timelapse.ts). Con
// `?descargar=1`, como adjunto.

import { carpetaCamara } from "@/lib/capturas";
import { responderArchivo } from "@/lib/servir-archivo";
import { haySesion, respuestaSinSesion } from "@/lib/sesion-servidor";
import { buscarTimelapse, rutaTimelapse } from "@/lib/timelapse";

export const dynamic = "force-dynamic";

export async function GET(peticion: Request, { params }: { params: Promise<{ id: string }> }) {
  if (!(await haySesion())) return respuestaSinSesion();
  const { id } = await params;
  const t = /^\d{1,15}$/.test(id) ? buscarTimelapse(Number(id)) : null;
  const forma = new URL(peticion.url).searchParams.get("descargar") === "1" ? "attachment" : "inline";
  const respuesta =
    t?.estado === "listo"
      ? responderArchivo(rutaTimelapse(t.id, carpetaCamara()), peticion, {
          "Content-Type": "video/mp4",
          "Content-Disposition": `${forma}; filename="setops-timelapse-${t.cultivo_id}-${t.id}.mp4"`,
          "Cache-Control": "private, max-age=31536000, immutable",
        })
      : null;
  return (
    respuesta ??
    Response.json({ error: "no_encontrado", mensaje: "Ese vídeo no existe." }, { status: 404, headers: { "Cache-Control": "no-store" } })
  );
}
