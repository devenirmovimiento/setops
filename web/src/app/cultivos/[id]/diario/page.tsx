import type { Metadata } from "next";
import { DetalleCultivo, tituloCultivo, type ParametrosCultivo } from "../cultivo";

export const dynamic = "force-dynamic";

export async function generateMetadata({ params }: Pick<ParametrosCultivo, "params">): Promise<Metadata> {
  return { title: await tituloCultivo(params, "diario") };
}

/** El diario de un cultivo: sus anotaciones, con las fotos. */
export default function Diario(props: ParametrosCultivo) {
  return <DetalleCultivo {...props} pagina="diario" />;
}
