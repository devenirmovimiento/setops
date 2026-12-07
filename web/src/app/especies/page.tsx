import { permanentRedirect } from "next/navigation";

/**
 * /especies se juntó con las recetas en «Especies y recetas» (/recetas): cada especie lleva
 * allí su ficha y sus recetas. Esta ruta solo redirige, para los enlaces y marcadores de antes.
 * El navegador conserva el ancla al seguir la redirección: `/especies#girgola` acaba en
 * `/recetas#girgola`, la sección de esa especie (que `AbrirPlegada` despliega).
 */
export default function Especies(): never {
  permanentRedirect("/recetas");
}
