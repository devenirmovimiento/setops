// GET /cultivos/capturas/<id>: una foto automática de la cámara de una caja (src/lib/capturas.ts),
// entera o, con `?tam=miniatura`, reducida. Una captura no cambia: caché larga, solo en el navegador.

import { readFile } from "node:fs/promises";
import { rutaCaptura } from "@/lib/capturas";
import { buscarCaptura } from "@/lib/capturas-cultivo";
import { TAMANOS_FOTO } from "@/lib/fotos-formato";
import { reductorSharp } from "@/lib/fotos-tamanos";
import { haySesion, respuestaSinSesion } from "@/lib/sesion-servidor";

export const dynamic = "force-dynamic";

export async function GET(peticion: Request, { params }: { params: Promise<{ id: string }> }) {
  if (!(await haySesion())) return respuestaSinSesion();
  const { id } = await params;
  const captura = /^\d{1,15}$/.test(id) ? buscarCaptura(Number(id)) : null;
  let datos: Uint8Array | null = null;
  if (captura) datos = await readFile(rutaCaptura(captura.estacion_id, captura.ts)).catch(() => null);
  if (!captura || !datos) {
    return Response.json({ error: "no_encontrada", mensaje: "Esa foto no existe." }, { status: 404, headers: { "Cache-Control": "no-store" } });
  }
  if (new URL(peticion.url).searchParams.get("tam") === "miniatura") {
    const reducir = await reductorSharp();
    if (reducir) datos = await reducir(datos, TAMANOS_FOTO.miniatura, 70).catch(() => datos!);
  }
  return new Response(Buffer.from(datos), {
    headers: {
      "Content-Type": "image/jpeg",
      "Content-Length": String(datos.length),
      "Content-Disposition": `inline; filename="setops-captura-${captura.ts}.jpg"`,
      "X-Content-Type-Options": "nosniff",
      "Cache-Control": "private, max-age=31536000, immutable",
    },
  });
}
