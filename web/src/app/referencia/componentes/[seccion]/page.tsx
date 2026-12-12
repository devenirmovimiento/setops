import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { SUBSECCIONES_REFERENCIA, TITULO_REFERENCIA, tituloSubseccion } from "@/lib/secciones-web";
import { CabeceraSeccion } from "@/app/componentes/cabecera-seccion";
import Link from "@/app/componentes/enlace";
import { cargarVista } from "@/lib/vista-activa";
import { SECCIONES_CATALOGO } from "../secciones";
import { PIEZAS } from "../piezas";
import { RUTA_CATALOGO } from "../datos";
import { PanelEjemplo } from "../page";

type Parametros = Record<string, string | string[] | undefined>;

const seccionDe = (id: string) => SECCIONES_CATALOGO.find((s) => s.id === id);

export async function generateMetadata({ params }: { params: Promise<{ seccion: string }> }): Promise<Metadata> {
  const seccion = seccionDe((await params).seccion);
  return { title: tituloSubseccion(TITULO_REFERENCIA, SUBSECCIONES_REFERENCIA, "componentes", seccion?.titulo) };
}

/**
 * Una sola sección del catálogo, en su propia dirección (`/referencia/componentes/<id>`): para
 * mirarla o capturarla sin el resto. Pinta el mismo componente que la página entera.
 */
export default async function SeccionCatalogo({
  params,
  searchParams,
}: {
  params: Promise<{ seccion: string }>;
  searchParams: Promise<Parametros>;
}) {
  const seccion = seccionDe((await params).seccion);
  if (!seccion) notFound();
  await cargarVista();
  const parametros = await searchParams;
  const ruta = `${RUTA_CATALOGO}/${seccion.id}`;
  const Componente = PIEZAS[seccion.id];

  return (
    <>
      <CabeceraSeccion
        titulo="Catálogo de componentes"
        pestanas={SUBSECCIONES_REFERENCIA}
        actual="componentes"
        etiqueta="Subsecciones de Referencia"
      />
      <p className="ayuda-seccion volver-catalogo" data-ayuda-seccion>
        <Link href={`${RUTA_CATALOGO}#${seccion.id}`}>← Todo el catálogo</Link>
      </p>
      <Componente ruta={ruta} parametros={parametros} />
      <PanelEjemplo ruta={ruta} parametros={parametros} />
    </>
  );
}
