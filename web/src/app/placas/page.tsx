import type { Metadata } from "next";
import Link from "@/app/componentes/enlace";
import { listarEstaciones } from "@/lib/estaciones";
import { leerPlaca } from "@/lib/placas";
import { vistaDePagina } from "@/lib/vista-servidor";
import { zonaHoraria } from "@/lib/zona-horaria";
import { AutoRefresco } from "../componentes/auto-refresco";
import { Ayuda, Vacio } from "../componentes/compartidos";
import { FranjaVista, PieProfundidad } from "../componentes/vista";
import { OMITIDO_PLACAS, TarjetaPlaca } from "./piezas";

// Lee la base de datos, el recolector y la caché de la ficha en cada visita.
export const dynamic = "force-dynamic";

export const metadata: Metadata = { title: "Placas" };

/** La hora (ms) de los datos que se ven: la de la instantánea más reciente del recolector. */
function horaDeLosDatos(placas: { ahora: number }[]): number {
  return placas.reduce((max, p) => Math.max(max, p.ahora), 0) || Date.now();
}

/**
 * El hardware de todas las estaciones: una tarjeta por placa, con lo que es, cómo está su
 * conexión, cuántos sensores responden y cuántas salidas tiene, y sus avisos. La ficha
 * completa de cada una está en `/placas/<id>`.
 */
export default async function Placas({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const vista = await vistaDePagina(await searchParams);
  const placas = await Promise.all(listarEstaciones().map((estacion) => leerPlaca(estacion)));
  const datos = horaDeLosDatos(placas);

  return (
    <>
      <FranjaVista vista={vista} ruta="/placas" />
      <section>
        <div className="titulo-seccion">
          <h1>Placas</h1>
          <AutoRefresco segundos={5} datos={datos} zona={zonaHoraria()} />
        </div>
        <Ayuda>
          El hardware de cada estación: la placa, sus sensores y sus salidas. Cómo se cablea una caja está en{" "}
          <Link href="/cableado">Cableado</Link>.
        </Ayuda>
        {placas.length === 0 ? (
          <Vacio
            para="Aquí se comprueba el hardware de cada estación: si responden sus sensores y en qué estado están sus salidas."
            accion={
              <Link href="/estaciones" className="boton">
                Dar de alta una estación
              </Link>
            }
          >
            Todavía no hay estaciones.
          </Vacio>
        ) : (
          <ul className="estaciones placas">
            {placas.map((p) => (
              <TarjetaPlaca key={p.estacion.id} datos={p} vista={vista.vista} />
            ))}
          </ul>
        )}
        {placas.length > 0 ? <PieProfundidad vista={vista.vista} omitido={OMITIDO_PLACAS} ruta="/placas" /> : null}
      </section>
    </>
  );
}
