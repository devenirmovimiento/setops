// GET /sw.js: el service worker de la web instalada (src/lib/aplicacion.ts). Solo guarda la
// página sin conexión; no guarda datos. Libre de sesión (lo pide el navegador por su cuenta).

import { scriptServiceWorker } from "@/lib/aplicacion";

export const dynamic = "force-static";

export function GET() {
  return new Response(scriptServiceWorker(), {
    headers: {
      "Content-Type": "text/javascript; charset=utf-8",
      // Que el navegador pregunte siempre si hay uno nuevo.
      "Cache-Control": "no-cache",
    },
  });
}
