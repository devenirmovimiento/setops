// GET /abrir: lo que abre el icono de la web instalada (el `start_url` de src/app/manifest.ts).
// Lleva al panel o a las acciones rápidas, según lo que haya elegido este dispositivo en
// Ajustes («Como aplicación», src/lib/aplicacion.ts). Pide sesión como cualquier página: sin
// ella, el proxy lleva antes a /entrar.

import { cookies } from "next/headers";
import { COOKIE_AL_ABRIR, leerAlAbrir, rutaAlAbrir } from "@/lib/aplicacion";
import { modoDemo } from "@/lib/demo";
import { conRutaBase } from "@/lib/ruta-base";

export const dynamic = "force-dynamic";

export async function GET() {
  const eleccion = leerAlAbrir((await cookies()).get(COOKIE_AL_ABRIR)?.value);
  return new Response(null, {
    status: 307,
    // Relativa: tras un proxy, la URL que ve el servidor no es la del navegador. Con la ruta base
    // (src/lib/ruta-base.ts), que una cabecera escrita a mano no lleva sola.
    headers: { Location: conRutaBase(rutaAlAbrir(eleccion, modoDemo())), "Cache-Control": "no-store" },
  });
}
