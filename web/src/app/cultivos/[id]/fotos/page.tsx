import type { Metadata } from "next";
import { DetalleCultivo, tituloCultivo, type ParametrosCultivo } from "../cultivo";

export const dynamic = "force-dynamic";

export async function generateMetadata({ params }: Pick<ParametrosCultivo, "params">): Promise<Metadata> {
  return { title: await tituloCultivo(params, "fotos") };
}

/** Las fotos de un cultivo: la galería por fases, la comparación, el pase por días y la portada. */
export default function Fotos(props: ParametrosCultivo) {
  return <DetalleCultivo {...props} pagina="fotos" />;
}
