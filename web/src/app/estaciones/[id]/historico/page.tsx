import type { Metadata } from "next";
import { PanelEstacion, tituloPanel, type ParametrosPanel } from "../panel";

export const dynamic = "force-dynamic";

export async function generateMetadata({ params }: Pick<ParametrosPanel, "params">): Promise<Metadata> {
  return { title: await tituloPanel(params, "historico") };
}

/** Histórico de una estación: las gráficas y la descarga en CSV. */
export default function Historico(props: ParametrosPanel) {
  return <PanelEstacion {...props} pagina="historico" />;
}
