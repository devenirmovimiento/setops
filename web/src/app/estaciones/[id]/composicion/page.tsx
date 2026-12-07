import type { Metadata } from "next";
import { PanelEstacion, tituloPanel, type ParametrosPanel } from "../panel";

export const dynamic = "force-dynamic";

export async function generateMetadata({ params }: Pick<ParametrosPanel, "params">): Promise<Metadata> {
  return { title: await tituloPanel(params, "composicion") };
}

/**
 * «Placa y composición» de una estación: arriba sus salidas y sus sensores con su pieza, pin,
 * conmutador y estado; debajo, plegados, cambiar la composición, sus cambios, la corrección del
 * SHT45, el consumo, el esquema de conexión, el chip y la red y la salud de 30 días. Enlaza a su
 * «Armado» (`armado/`): materiales, esquema y pasos de montaje. `/placas/<id>` redirige aquí.
 */
export default function Composicion(props: ParametrosPanel) {
  return <PanelEstacion {...props} pagina="composicion" />;
}
