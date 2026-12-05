import type { Metadata } from "next";
import { PanelEstacion, tituloPanel, type ParametrosPanel } from "../panel";

export const dynamic = "force-dynamic";

export async function generateMetadata({ params }: Pick<ParametrosPanel, "params">): Promise<Metadata> {
  return { title: await tituloPanel(params, "mantenimiento") };
}

/** Mantenimiento de una estación: tareas, prueba de salidas y firmware. */
export default function Mantenimiento(props: ParametrosPanel) {
  return <PanelEstacion {...props} pagina="mantenimiento" />;
}
