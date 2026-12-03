// GET /api/copia: copia de seguridad coherente de la base de datos SQLite, hecha en
// caliente con VACUUM INTO (src/lib/copia.ts). Se abre con cualquier cliente de SQLite
// y, para restaurarla, se pone en lugar de setops.db con la web parada.

import { respuestaCopia } from "@/lib/copia";
import { haySesion, respuestaSinSesion } from "@/lib/sesion-servidor";

export const dynamic = "force-dynamic";

export async function GET() {
  // El proxy ya lo filtra; esto es por si deja de pasar por él.
  if (!(await haySesion())) return respuestaSinSesion();
  return respuestaCopia();
}
