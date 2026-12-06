// Flujo de avisos de la actualización en vivo (src/lib/en-vivo-servidor.ts): dice a las
// pestañas abiertas cuándo hay algo nuevo, nunca los datos. Solo con sesión: el proxy ya
// responde 401 sin ella, y `responderEventos` lo vuelve a comprobar.

import { responderEventos } from "@/lib/en-vivo-servidor";

export const dynamic = "force-dynamic";

export function GET(peticion: Request) {
  return responderEventos(peticion);
}
