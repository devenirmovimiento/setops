import type { Metadata } from "next";
import { DetalleCultivo, tituloCultivo, type ParametrosCultivo } from "../cultivo";

export const dynamic = "force-dynamic";

export async function generateMetadata({ params }: Pick<ParametrosCultivo, "params">): Promise<Metadata> {
  return { title: await tituloCultivo(params, "rendimiento") };
}

/** Lo cosechado por oleada y el clima que tuvo el cultivo. */
export default function Rendimiento(props: ParametrosCultivo) {
  return <DetalleCultivo {...props} pagina="rendimiento" />;
}
