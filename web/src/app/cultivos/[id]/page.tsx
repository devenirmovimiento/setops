import type { Metadata } from "next";
import { DetalleCultivo, tituloCultivo, type ParametrosCultivo } from "./cultivo";

export const dynamic = "force-dynamic";

/** Título de la pestaña: el nombre del cultivo («Gírgola otoño · Cultivos · setops»). */
export async function generateMetadata({ params }: Pick<ParametrosCultivo, "params">): Promise<Metadata> {
  return { title: await tituloCultivo(params, "resumen") };
}

/** Primera subpágina de un cultivo: su resumen, la anotación rápida y su caja. */
export default function Resumen(props: ParametrosCultivo) {
  return <DetalleCultivo {...props} pagina="resumen" />;
}
