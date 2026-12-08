import { respuestaCsvExplorador } from "@/lib/explorador-datos";
import { haySesion, respuestaSinSesion } from "@/lib/sesion-servidor";

export const dynamic = "force-dynamic";

/**
 * Lo que se ve en el explorador de gráficas, en CSV: los mismos parámetros que `/graficas`
 * (cajas o cultivo, magnitudes, periodo y acercamiento) y la misma resolución.
 */
export async function GET(peticion: Request): Promise<Response> {
  // El proxy ya lo filtra; esto es por si deja de pasar por él.
  if (!(await haySesion())) return respuestaSinSesion();
  return respuestaCsvExplorador(new URL(peticion.url).searchParams);
}
