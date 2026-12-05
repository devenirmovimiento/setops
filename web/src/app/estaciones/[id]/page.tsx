import type { Metadata } from "next";
import { PanelEstacion, tituloPanel, type ParametrosPanel } from "./panel";

export const dynamic = "force-dynamic";

/** Título de la pestaña: el nombre de la estación («caja1 · Estaciones · setops»). */
export async function generateMetadata({ params }: Pick<ParametrosPanel, "params">): Promise<Metadata> {
  return { title: await tituloPanel(params, "ahora") };
}

/** Primera subpágina del panel de una estación: cómo está ahora, sus acciones y su cultivo. */
export default function Ahora(props: ParametrosPanel) {
  return <PanelEstacion {...props} pagina="ahora" />;
}
