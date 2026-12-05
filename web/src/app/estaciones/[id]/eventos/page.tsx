import type { Metadata } from "next";
import Link from "@/app/componentes/enlace";
import { notFound } from "next/navigation";
import { buscarEstacion } from "@/lib/estaciones";
import { listarEventos } from "@/lib/eventos";
import { zonaHoraria } from "@/lib/zona-horaria";
import { ListaEventos } from "../../../componentes/lista-eventos";
import { Migas } from "../../../componentes/migas";

export const dynamic = "force-dynamic";

function estacionPedida(id: string) {
  return /^\d+$/.test(id) ? buscarEstacion(Number(id)) : null;
}

/** Título de la pestaña: «Eventos · caja1 · Estaciones · setops». */
export async function generateMetadata({ params }: { params: Promise<{ id: string }> }): Promise<Metadata> {
  const estacion = estacionPedida((await params).id);
  return { title: estacion ? `Eventos · ${estacion.nombre} · Estaciones` : "Estación no encontrada" };
}

/** Registro completo de eventos de una estación, por páginas (`?pagina=2`). */
export default async function EventosEstacion({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ pagina?: string | string[] }>;
}) {
  const { id } = await params;
  const { pagina: paginaPedida } = await searchParams;
  const estacion = estacionPedida(id);
  if (!estacion) notFound();
  const pedida = typeof paginaPedida === "string" && /^\d+$/.test(paginaPedida) ? Number(paginaPedida) : 1;
  const { eventos, total, pagina, paginas, porPagina } = listarEventos(estacion.id, { pagina: pedida });
  const base = `/estaciones/${estacion.id}/eventos`;
  const primero = (pagina - 1) * porPagina + 1;

  return (
    <>
      <Migas
        niveles={[
          { texto: "Estaciones", href: "/estaciones" },
          { texto: estacion.nombre, href: `/estaciones/${estacion.id}` },
          { texto: "Eventos" },
        ]}
      />

      <section>
        <h1>Eventos de {estacion.nombre}</h1>
        {total === 0 ? (
          <p className="vacio">
            Todavía no hay eventos. Aquí aparecen las desconexiones, los fallos de sensor, los reinicios y los cambios
            de consignas desde que la web la vigila.
          </p>
        ) : (
          <>
            <p className="meta">
              {total} eventos, del más reciente al más antiguo. Mostrando del {primero} al {primero + eventos.length - 1}.
            </p>
            <ListaEventos eventos={eventos} zona={zonaHoraria()} />
            {paginas > 1 ? (
              <nav className="paginacion" aria-label="Páginas de eventos">
                {pagina > 1 ? (
                  <Link href={`${base}?pagina=${pagina - 1}`} rel="prev">
                    ← Más recientes
                  </Link>
                ) : (
                  <span />
                )}
                <span className="meta">
                  Página {pagina} de {paginas}
                </span>
                {pagina < paginas ? (
                  <Link href={`${base}?pagina=${pagina + 1}`} rel="next">
                    Más antiguos →
                  </Link>
                ) : (
                  <span />
                )}
              </nav>
            ) : null}
          </>
        )}
      </section>
    </>
  );
}
