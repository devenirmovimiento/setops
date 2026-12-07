import type { Metadata } from "next";
import Link from "@/app/componentes/enlace";
import { notFound } from "next/navigation";
import { buscarEstacion } from "@/lib/estaciones";
import { FORMATOS_ETIQUETA, etiquetaEstacion, leerCopias, leerFormatoEtiqueta } from "@/lib/etiquetas";
import { baseQrDeLaPeticion } from "@/lib/etiquetas-servidor";
import { Ayuda } from "../../../componentes/compartidos";
import { HojasEtiquetas, OpcionesImpresion } from "../../../componentes/etiquetas";
import { CabeceraSeccion } from "../../../componentes/cabecera-seccion";
import { pestanasEstacion } from "@/lib/secciones-estacion";
import { cargarVista } from "@/lib/vista-activa";

export const dynamic = "force-dynamic";

type Parametros = {
  params: Promise<{ id: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

function estacionPedida(id: string) {
  return /^\d+$/.test(id) ? buscarEstacion(Number(id)) : null;
}

export async function generateMetadata({ params }: Pick<Parametros, "params">): Promise<Metadata> {
  const estacion = estacionPedida((await params).id);
  return { title: estacion ? `Etiqueta · ${estacion.nombre} · Estaciones` : "Estación no encontrada" };
}

/** Etiqueta imprimible de una estación (`?formato=` y `?copias=`), con el QR que abre su panel. */
export default async function EtiquetaEstacion({ params, searchParams }: Parametros) {
  // La vista de este navegador (src/lib/vista-activa.ts), para sus secciones y su «Editar vista».
  await cargarVista();
  const estacion = estacionPedida((await params).id);
  if (!estacion) notFound();
  const parametros = await searchParams;
  const formato = leerFormatoEtiqueta(parametros.formato);
  const copias = leerCopias(parametros.copias, formato);
  const datos = etiquetaEstacion(estacion, await baseQrDeLaPeticion());
  const ruta = `/estaciones/${estacion.id}/etiqueta`;

  return (
    <>
      {/* Sin migas: la cabecera de la estación, con «Mantenimiento» (de donde se enlaza) marcada, lleva de vuelta. */}
      <CabeceraSeccion
        className="cabecera-estacion"
        titulo={`Etiqueta de «${estacion.nombre}»`}
        pestanas={pestanasEstacion(estacion.id)}
        actual="mantenimiento"
        etiqueta="Subsecciones de la estación"
      />
      <section className="pantalla-etiquetas">
        <Ayuda>
          Para pegarla en la caja: al escanear el QR se abre su panel. El QR lleva <code>{datos.url}</code>; si desde el
          móvil la web tiene otra dirección, cámbiala en <Link href="/sistema#etiquetas">Sistema</Link>.
        </Ayuda>
        <OpcionesImpresion accion={ruta} formato={formato} formatos={FORMATOS_ETIQUETA} copias={copias} />
      </section>
      <HojasEtiquetas etiquetas={Array.from({ length: copias }, () => datos)} formato={formato} />
    </>
  );
}
