// GET /cultivos/fotos/<id>: una foto del diario de cultivo (src/lib/fotos.ts), con el tipo
// que se reconoció al subirla. Pide sesión como el resto de la web. Solo salen JPEG, PNG y
// WebP: nunca SVG ni HTML, y `nosniff` impide que el navegador la interprete como otra cosa.
// Con `?miniatura=1`, su miniatura (la de la galería del diario) o, si no tiene, la original.

import { leerFoto, leerMiniatura } from "@/lib/fotos";
import { esTipoFoto } from "@/lib/fotos-formato";
import { haySesion, respuestaSinSesion } from "@/lib/sesion-servidor";

export const dynamic = "force-dynamic";

const EXTENSION = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp" } as const;

function noEncontrada(): Response {
  return Response.json(
    { error: "no_encontrada", mensaje: "Esa foto no existe." },
    { status: 404, headers: { "Cache-Control": "no-store" } },
  );
}

export async function GET(peticion: Request, { params }: { params: Promise<{ id: string }> }) {
  // El proxy ya lo filtra; esto es por si deja de pasar por él.
  if (!(await haySesion())) return respuestaSinSesion();
  const { id } = await params;
  if (!/^\d{1,15}$/.test(id)) return noEncontrada();
  const pideMiniatura = new URL(peticion.url).searchParams.get("miniatura") === "1";
  const foto = pideMiniatura ? leerMiniatura(Number(id)) : leerFoto(Number(id));
  // La tabla solo admite esos tres tipos; si algún día hubiera otro, no se sirve.
  if (!foto || !esTipoFoto(foto.mime)) return noEncontrada();
  return new Response(Buffer.from(foto.datos), {
    headers: {
      "Content-Type": foto.mime,
      "Content-Length": String(foto.datos.length),
      "Content-Disposition": `inline; filename="setops-foto-${foto.id}${pideMiniatura ? "-miniatura" : ""}.${EXTENSION[foto.mime]}"`,
      "X-Content-Type-Options": "nosniff",
      // Una foto no cambia y su id no se reutiliza: caché larga, pero solo en el navegador
      // de quien tiene sesión, nunca en un proxy compartido.
      "Cache-Control": "private, max-age=31536000, immutable",
    },
  });
}
