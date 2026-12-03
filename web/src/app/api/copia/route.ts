// GET /api/copia: copia de seguridad coherente de la base de datos SQLite, hecha en
// caliente con VACUUM INTO (src/lib/copia.ts). Se abre con cualquier cliente de SQLite
// y, para restaurarla, se pone en lugar de setops.db con la web parada.

import { respuestaCopia } from "@/lib/copia";

export const dynamic = "force-dynamic";

export function GET() {
  return respuestaCopia();
}
