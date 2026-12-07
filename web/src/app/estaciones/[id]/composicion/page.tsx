import type { Metadata } from "next";
import { PanelEstacion, tituloPanel, type ParametrosPanel } from "../panel";

export const dynamic = "force-dynamic";

export async function generateMetadata({ params }: Pick<ParametrosPanel, "params">): Promise<Metadata> {
  return { title: await tituloPanel(params, "composicion") };
}

/** Composición de una estación: sus salidas y sensores, con qué los conmuta y en qué pin van, y sus cambios. */
export default function Composicion(props: ParametrosPanel) {
  return <PanelEstacion {...props} pagina="composicion" />;
}
