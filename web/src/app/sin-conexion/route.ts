// GET /sin-conexion: la página que enseña la web instalada cuando no llega al servidor
// (src/lib/aplicacion.ts). La guarda el service worker al instalarse; aquí se sirve para eso
// y para verla. Libre de sesión: no dice nada de las estaciones.

import { paginaSinConexion } from "@/lib/aplicacion";

export const dynamic = "force-static";

export function GET() {
  return new Response(paginaSinConexion(), {
    headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-cache" },
  });
}
