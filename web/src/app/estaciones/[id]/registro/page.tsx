import type { Metadata } from "next";
import { PanelEstacion, tituloPanel, type ParametrosPanel } from "../panel";

export const dynamic = "force-dynamic";

export async function generateMetadata({ params }: Pick<ParametrosPanel, "params">): Promise<Metadata> {
  return { title: await tituloPanel(params, "registro") };
}

/** Registro de una estación: eventos, arranques, alertas e informe semanal. */
export default function Registro(props: ParametrosPanel) {
  return <PanelEstacion {...props} pagina="registro" />;
}
