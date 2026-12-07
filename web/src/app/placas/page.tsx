import type { Metadata } from "next";
import Link from "@/app/componentes/enlace";
import { listarEstaciones } from "@/lib/estaciones";
import { leerPlaca } from "@/lib/placas";
import { zonaHoraria } from "@/lib/zona-horaria";
import { AutoRefresco } from "../componentes/auto-refresco";
import { Ayuda, Vacio } from "../componentes/compartidos";
import { CabeceraSeccion } from "../componentes/cabecera-seccion";
import { TarjetaPlaca } from "./piezas";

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
  await searchParams;
  const placas = await Promise.all(listarEstaciones().map((estacion) => leerPlaca(estacion)));
  const datos = horaDeLosDatos(placas);

  return (
    <>
      <CabeceraSeccion titulo="Placas" junto={<AutoRefresco segundos={5} datos={datos} zona={zonaHoraria()} />} />
      <section>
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
              <TarjetaPlaca key={p.estacion.id} datos={p} vista="diario" />
            ))}
          </ul>
        )}
        {placas.length > 0 ? (
          <p className="meta">La MAC, la red WiFi, los pines y la salud de cada placa, en su ficha: la pestaña «Placa» de su estación.</p>
        ) : null}
      </section>
    </>
  );
}
