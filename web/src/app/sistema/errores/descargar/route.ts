// GET /sistema/errores/descargar?estacion=&desde=&hasta=&comentario=: el registro de errores
// entero, como archivo de texto (src/lib/registro-errores.ts), para adjuntarlo al correo.

import { componerRegistro, redesDeLasCajas } from "@/lib/registro-errores";
import { haySesion, respuestaSinSesion } from "@/lib/sesion-servidor";

export const dynamic = "force-dynamic";

export async function GET(peticion: Request) {
  // El proxy ya lo filtra; esto es por si deja de pasar por él.
  if (!(await haySesion())) return respuestaSinSesion();
  const q = new URL(peticion.url).searchParams;
  try {
    const r = componerRegistro({ estacion: q.get("estacion"), desde: q.get("desde"), hasta: q.get("hasta"), comentario: q.get("comentario") }, { redes: await redesDeLasCajas() });
    return new Response(r.texto, {
      headers: {
        "Content-Type": "text/plain; charset=utf-8",
        "Content-Disposition": `attachment; filename="${r.archivo}"`,
        "Cache-Control": "no-store",
      },
    });
  } catch (e) {
    return Response.json({ error: "peticion", mensaje: (e as Error).message }, { status: 400, headers: { "Cache-Control": "no-store" } });
  }
}
