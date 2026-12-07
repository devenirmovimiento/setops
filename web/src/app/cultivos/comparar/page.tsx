import { permanentRedirect } from "next/navigation";
import { destinoComparar } from "@/lib/comparar";

export const dynamic = "force-dynamic";

/**
 * /cultivos/comparar fue una subsección aparte hasta diciembre de 2026; ahora la comparación
 * se pinta en «Todos» (/cultivos/todos). Redirige (308) conservando `ids` (como `?ids=1,2` o
 * repetido) y lleva al ancla de la comparación; sin ids, al formulario de las casillas.
 */
export default async function CompararCultivos({
  searchParams,
}: {
  searchParams: Promise<{ ids?: string | string[] }>;
}): Promise<never> {
  permanentRedirect(destinoComparar((await searchParams).ids));
}

