import type { Metadata } from "next";
import { PanelEstacion, tituloPanel, type ParametrosPanel } from "../panel";

export const dynamic = "force-dynamic";

export async function generateMetadata({ params }: Pick<ParametrosPanel, "params">): Promise<Metadata> {
  return { title: await tituloPanel(params, "diagnostico") };
}

/** Diagnóstico de una estación: su identidad, las medidas derivadas y el estado de la placa. */
export default function Diagnostico(props: ParametrosPanel) {
  return <PanelEstacion {...props} pagina="diagnostico" />;
}
