import type { Metadata } from "next";
import Link from "@/app/componentes/enlace";
import { rutaArmado } from "@/lib/secciones-estacion";
import { PanelEstacion, tituloPanel, type ParametrosPanel } from "../panel";

export const dynamic = "force-dynamic";

export async function generateMetadata({ params }: Pick<ParametrosPanel, "params">): Promise<Metadata> {
  return { title: await tituloPanel(params, "composicion") };
}

/**
 * Composición de una estación: sus salidas y sensores, con qué los conmuta y en qué pin van, y sus cambios.
 * Debajo, el enlace a su «Armado» (`armado/`): materiales, esquema y pasos de montaje.
 */
export default async function Composicion(props: ParametrosPanel) {
  const { id } = await props.params;
  return (
    <>
      <PanelEstacion {...props} pagina="composicion" />
      {/^\d+$/.test(id) ? (
        <p className="acciones-fila" data-enlace-armado>
          <Link href={rutaArmado(Number(id))}>Armado: lista de materiales, esquema y pasos de montaje de esta caja</Link>
        </p>
      ) : null}
    </>
  );
}
