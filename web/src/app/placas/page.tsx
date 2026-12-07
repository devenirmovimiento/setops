import { permanentRedirect } from "next/navigation";

export const dynamic = "force-dynamic";

/**
 * /placas fue la lista del hardware de todas las estaciones hasta diciembre de 2026. Ahora la
 * placa de cada una se mira desde su estación (la subsección «Placa»), así que la lista
 * redirige (308) a Estaciones. La ficha de cada placa (/placas/<id>) sigue en su sitio.
 */
export default function Placas(): never {
  permanentRedirect("/estaciones");
}
