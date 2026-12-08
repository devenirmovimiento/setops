import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { buscarEstacion } from "@/lib/estaciones";
import { listarEventos, type GravedadEvento } from "@/lib/eventos";
import { leerEstadoTabla } from "@/lib/tabla";
import { zonaHoraria } from "@/lib/zona-horaria";
import { ListaEventos, OPCIONES_TABLA_EVENTOS, columnasEventos } from "../../../componentes/lista-eventos";
import { CabeceraSeccion } from "../../../componentes/cabecera-seccion";
import { pestanasEstacion } from "@/lib/secciones-estacion";
import { Seccion, EstadoVacio } from "@/app/componentes/compartidos";
import { cargarVista } from "@/lib/vista-activa";

export const dynamic = "force-dynamic";

function estacionPedida(id: string) {
  return /^\d+$/.test(id) ? buscarEstacion(Number(id)) : null;
}

/** Título de la pestaña: «Eventos · caja1 · Estaciones · setops». */
export async function generateMetadata({ params }: { params: Promise<{ id: string }> }): Promise<Metadata> {
  const estacion = estacionPedida((await params).id);
  return { title: estacion ? `Eventos · ${estacion.nombre} · Estaciones` : "Estación no encontrada" };
}

/**
 * Registro completo de eventos de una estación, en una tabla que se ordena (`?orden=fecha.asc`,
 * `?orden=gravedad`), se filtra (`?buscar=`, `?filtro-gravedad=grave`) y se pagina
 * (`?pagina=2`, `?por=100`) desde la URL.
 */
export default async function EventosEstacion({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  // La vista de este navegador (src/lib/vista-activa.ts), para sus secciones y su «Editar vista».
  await cargarVista();
  const { id } = await params;
  const parametros = await searchParams;
  const estacion = estacionPedida(id);
  if (!estacion) notFound();
  const zona = zonaHoraria();
  const estado = leerEstadoTabla(parametros, columnasEventos(zona), OPCIONES_TABLA_EVENTOS);
  const { eventos, total, sinFiltrar, pagina, paginas, porPagina } = listarEventos(estacion.id, {
    pagina: estado.pagina,
    porPagina: estado.porPagina,
    orden: estado.orden?.columna === "gravedad" ? "gravedad" : "fecha",
    sentido: estado.orden?.sentido,
    gravedad: estado.filtros.gravedad as GravedadEvento | undefined,
    texto: estado.texto,
  });

  return (
    <>
      {/* Sin migas: la cabecera de la estación, con «Registro» marcada, lleva de vuelta. */}
      <CabeceraSeccion
        className="cabecera-estacion"
        titulo={`Eventos de ${estacion.nombre}`}
        pestanas={pestanasEstacion(estacion.id)}
        actual="registro"
        etiqueta="Subsecciones de la estación"
      />

      <Seccion id="eventos" titulo="Eventos" tituloSoloLector>
        {sinFiltrar === 0 ? (
          <EstadoVacio dibujo="en-orden">
            Todavía no hay eventos. Aquí aparecen las desconexiones, los fallos de sensor, los reinicios y los cambios
            de consignas desde que la web la vigila.
          </EstadoVacio>
        ) : (
          <>
            <p className="meta">
              {sinFiltrar} eventos. Se ordenan pulsando «Fecha» o «Gravedad», y se filtran por texto o por gravedad.
            </p>
            <ListaEventos
              eventos={eventos}
              zona={zona}
              pagina={{ filas: eventos, total, sinFiltrar, pagina, paginas, porPagina }}
              estado={estado}
              url={{ ruta: `/estaciones/${estacion.id}/eventos`, parametros }}
            />
          </>
        )}
      </Seccion>
    </>
  );
}
