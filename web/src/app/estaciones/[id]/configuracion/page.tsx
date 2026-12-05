import type { Metadata } from "next";
import { PanelEstacion, tituloPanel, type ParametrosPanel } from "../panel";

export const dynamic = "force-dynamic";

export async function generateMetadata({ params }: Pick<ParametrosPanel, "params">): Promise<Metadata> {
  return { title: await tituloPanel(params, "configuracion") };
}

/** Configuración de una estación: consignas, nombre, token, instalación y quitarla. */
export default function Configuracion(props: ParametrosPanel) {
  return <PanelEstacion {...props} pagina="configuracion" />;
}
