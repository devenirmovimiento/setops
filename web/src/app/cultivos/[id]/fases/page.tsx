import type { Metadata } from "next";
import { DetalleCultivo, tituloCultivo, type ParametrosCultivo } from "../cultivo";

export const dynamic = "force-dynamic";

export async function generateMetadata({ params }: Pick<ParametrosCultivo, "params">): Promise<Metadata> {
  return { title: await tituloCultivo(params, "fases") };
}

/** Los cambios de fase programados de un cultivo. */
export default function Fases(props: ParametrosCultivo) {
  return <DetalleCultivo {...props} pagina="fases" />;
}
