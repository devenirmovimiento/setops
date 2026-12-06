import { respuestaCsvExplorador } from "@/lib/explorador-datos";

export const dynamic = "force-dynamic";

/**
 * Lo que se ve en el explorador de gráficas, en CSV: los mismos parámetros que `/graficas`
 * (cajas o cultivo, magnitudes, periodo y acercamiento) y la misma resolución.
 */
export function GET(peticion: Request): Response {
  return respuestaCsvExplorador(new URL(peticion.url).searchParams);
}
