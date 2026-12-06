import type { Metadata } from "next";
import Link from "@/app/componentes/enlace";
import { notFound } from "next/navigation";
import { buscarCultivo } from "@/lib/cultivos";
import { FORMATOS_ETIQUETA, etiquetaCultivo, leerCopias, leerFormatoEtiqueta } from "@/lib/etiquetas";
import { baseQrDeLaPeticion } from "@/lib/etiquetas-servidor";
import { ascendencia } from "@/lib/genealogia";
import { zonaHoraria } from "@/lib/zona-horaria";
import { Ayuda } from "../../../componentes/compartidos";
import { HojasEtiquetas, OpcionesImpresion } from "../../../componentes/etiquetas";
import { Migas } from "../../../componentes/migas";

export const dynamic = "force-dynamic";

type Parametros = {
  params: Promise<{ id: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

function cultivoPedido(id: string) {
  return /^\d+$/.test(id) ? buscarCultivo(Number(id)) : null;
}

export async function generateMetadata({ params }: Pick<Parametros, "params">): Promise<Metadata> {
  const cultivo = cultivoPedido((await params).id);
  return { title: cultivo ? `Etiqueta · ${cultivo.nombre} · Cultivos` : "Cultivo no encontrado" };
}

/**
 * Etiqueta imprimible de un cultivo (`?formato=` y `?copias=`): nombre, especie, inicio,
 * origen y el QR que abre su página en el móvil, lista para anotar delante del bloque.
 */
export default async function EtiquetaCultivo({ params, searchParams }: Parametros) {
  const cultivo = cultivoPedido((await params).id);
  if (!cultivo) notFound();
  const parametros = await searchParams;
  const formato = leerFormatoEtiqueta(parametros.formato);
  const copias = leerCopias(parametros.copias, formato);
  const base = await baseQrDeLaPeticion();
  const datos = etiquetaCultivo(cultivo, ascendencia(cultivo.id), base, zonaHoraria());
  const ruta = `/cultivos/${cultivo.id}/etiqueta`;

  return (
    <>
      <Migas
        niveles={[
          { texto: "Cultivos", href: "/cultivos" },
          { texto: cultivo.nombre, href: `/cultivos/${cultivo.id}` },
          { texto: "Etiqueta" },
        ]}
      />
      <section className="pantalla-etiquetas">
        <h1>Etiqueta de «{cultivo.nombre}»</h1>
        <Ayuda>
          Al escanear el QR con el móvil se abre este cultivo, con lo que se hace con el bloque delante: anotar, hacer
          una foto o apuntar una cosecha. El QR lleva <code>{datos.url}</code>; si desde el móvil la web tiene otra
          dirección, cámbiala en <Link href="/sistema#etiquetas">Sistema</Link>. Para varias a la vez,{" "}
          <Link href={`/cultivos/etiquetas?ids=${cultivo.id}`}>la hoja de etiquetas</Link>.
        </Ayuda>
        <OpcionesImpresion accion={ruta} formato={formato} formatos={FORMATOS_ETIQUETA} copias={copias} />
      </section>
      <HojasEtiquetas etiquetas={Array.from({ length: copias }, () => datos)} formato={formato} />
    </>
  );
}
