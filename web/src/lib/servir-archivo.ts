// Servir un archivo grande del disco (un vídeo) por trozos: con `Range`, que es como lo piden
// los reproductores para saltar a un punto (Safari no lo reproduce sin ello).

import { createReadStream, statSync } from "node:fs";
import { Readable } from "node:stream";

/** El trozo que pide una cabecera `Range` de un solo tramo; `null` si no hay, `"no-vale"` si se sale. */
export function leerRango(cabecera: string | null, tamano: number): { desde: number; hasta: number } | null | "no-vale" {
  const m = /^bytes=(\d*)-(\d*)$/.exec(cabecera?.trim() ?? "");
  if (!m || (!m[1] && !m[2])) return null;
  const desde = m[1] ? Number(m[1]) : Math.max(0, tamano - Number(m[2]));
  const hasta = m[1] && m[2] ? Math.min(Number(m[2]), tamano - 1) : tamano - 1;
  return desde > hasta || desde >= tamano ? "no-vale" : { desde, hasta };
}

/** La respuesta con el archivo o su trozo; `null` si no está. */
export function responderArchivo(ruta: string, peticion: Request, cabeceras: Record<string, string>): Response | null {
  let tamano: number;
  try {
    const st = statSync(ruta);
    if (!st.isFile()) return null;
    tamano = st.size;
  } catch {
    return null;
  }
  const rango = leerRango(peticion.headers.get("range"), tamano);
  if (rango === "no-vale") return new Response(null, { status: 416, headers: { "Content-Range": `bytes */${tamano}` } });
  const { desde, hasta } = rango ?? { desde: 0, hasta: tamano - 1 };
  const cuerpo = Readable.toWeb(createReadStream(ruta, { start: desde, end: hasta })) as ReadableStream<Uint8Array>;
  return new Response(cuerpo, {
    status: rango ? 206 : 200,
    headers: {
      ...cabeceras,
      "Accept-Ranges": "bytes",
      "Content-Length": String(hasta - desde + 1),
      "X-Content-Type-Options": "nosniff",
      ...(rango ? { "Content-Range": `bytes ${desde}-${hasta}/${tamano}` } : {}),
    },
  });
}
