import type { Metadata } from "next";
import { DetalleCultivo, tituloCultivo, type ParametrosCultivo } from "../cultivo";

export const dynamic = "force-dynamic";

export async function generateMetadata({ params }: Pick<ParametrosCultivo, "params">): Promise<Metadata> {
  return { title: await tituloCultivo(params, "ajustes") };
}

/** Cerrar, editar o borrar un cultivo. */
export default function Ajustes(props: ParametrosCultivo) {
  return <DetalleCultivo {...props} pagina="ajustes" />;
}
