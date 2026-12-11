// GET /api/copia/<nombre>: una de las copias programadas de `SETOPS_COPIAS_DIR`, como
// descarga (src/lib/copias-programadas.ts). Solo nombres con el patrón de `nombreCopia`
// (`setops-copia-AAAA-MM-DD-HHMM.db`); cualquier otro, 404. En la demo, 403 (y el proxy ya lo
// corta antes).

import { respuestaCopiaGuardada } from "@/lib/copias-programadas";
import { haySesion, respuestaSinSesion } from "@/lib/sesion-servidor";

export const dynamic = "force-dynamic";

export async function GET(_peticion: Request, { params }: { params: Promise<{ nombre: string }> }) {
  // El proxy ya lo filtra; esto es por si deja de pasar por él.
  if (!(await haySesion())) return respuestaSinSesion();
  return respuestaCopiaGuardada((await params).nombre);
}
