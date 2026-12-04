import type { Metadata } from "next";
import Link from "next/link";
import { ahoraSegundos, fechaFormulario, listarCultivos } from "@/lib/cultivos";
import { listarEstaciones } from "@/lib/estaciones";
import { listarRecetas, resumenReceta } from "@/lib/recetas";
import { zonaHoraria } from "@/lib/zona-horaria";
import { FormularioCultivo } from "../componentes/formularios-cultivo";
import { FORMULARIO_COMPARAR, ListaCultivos } from "../componentes/lista-cultivos";
import { SubnavegacionCultivos } from "../componentes/subnavegacion-cultivos";

export const dynamic = "force-dynamic";

export const metadata: Metadata = { title: "Cultivos" };

/** Cultivos de todas las estaciones y alta de uno nuevo (`?estacion=<id>` la deja elegida). */
export default async function Cultivos({ searchParams }: { searchParams: Promise<{ estacion?: string | string[] }> }) {
  const { estacion: pedida } = await searchParams;
  const zona = zonaHoraria();
  const ahora_s = ahoraSegundos();
  const cultivos = listarCultivos();
  const enCurso = cultivos.filter((c) => c.fin === null);
  const cerrados = cultivos.filter((c) => c.fin !== null);
  const estaciones = listarEstaciones().map((e) => ({
    id: e.id,
    nombre: e.nombre,
    ocupada: enCurso.find((c) => c.estacion_id === e.id)?.nombre ?? null,
  }));
  const elegida = typeof pedida === "string" && /^\d+$/.test(pedida) ? Number(pedida) : undefined;
  const libres = estaciones.filter((e) => e.ocupada === null);
  // Casillas para comparar: solo si hay al menos dos cultivos.
  const comparar = cultivos.length >= 2;

  return (
    <>
      <SubnavegacionCultivos actual="cultivos" />

      <section>
        <h1>Cultivos</h1>
        <p className="ayuda-seccion">
          Cada cultivo es un lote en una estación, de su inicio a su cierre, con un diario de notas, cambios de fase,
          cosechas e incidencias. Una estación tiene como mucho un cultivo en curso.
        </p>
        <h2>En curso</h2>
        {enCurso.length === 0 ? (
          <p className="vacio">Ninguna estación tiene un cultivo en curso.</p>
        ) : (
          <ListaCultivos cultivos={enCurso} ahora_s={ahora_s} zona={zona} comparar={comparar} />
        )}
      </section>

      <section id="nuevo">
        <h2>Empezar un cultivo</h2>
        <p className="ayuda-seccion">
          Con una <Link href="/recetas">receta</Link>, los cambios de perfil de cada fase quedan programados desde el
          alta.
        </p>
        {estaciones.length === 0 ? (
          <p className="no-disponible">Primero da de alta una estación en <Link href="/sistema">Sistema</Link>.</p>
        ) : libres.length === 0 ? (
          <p className="no-disponible">Todas las estaciones tienen un cultivo en curso: cierra uno para empezar otro.</p>
        ) : (
          <FormularioCultivo
            estaciones={estaciones}
            recetas={listarRecetas().map((r) => ({ id: r.id, nombre: r.nombre, resumen: resumenReceta(r) }))}
            valores={{
              estacion: libres.some((e) => e.id === elegida) ? elegida : libres.length === 1 ? libres[0].id : undefined,
              nombre: "",
              especie: "",
              sustrato: "",
              sustrato_g: null,
              inicio: fechaFormulario(ahora_s, zona),
              notas: "",
            }}
          />
        )}
      </section>

      {cerrados.length > 0 ? (
        <section>
          <h2>Cerrados</h2>
          <ListaCultivos cultivos={cerrados} ahora_s={ahora_s} zona={zona} comparar={comparar} />
        </section>
      ) : null}

      {comparar ? (
        <section>
          {/* Las casillas de las dos listas apuntan a este formulario con su atributo form. */}
          <form id={FORMULARIO_COMPARAR} method="get" action="/cultivos/comparar" className="formulario-comparar">
            <button type="submit">Comparar</button>
            <span className="meta">
              Marca de dos a cuatro cultivos, en curso o cerrados, para verlos lado a lado.
            </span>
          </form>
        </section>
      ) : null}

      {cultivos.length > 0 ? (
        <section className="exportar">
          <p>
            Descargar en CSV los cultivos de todas las estaciones, con lo cosechado y la eficiencia:{" "}
            <a href="/cultivos/cultivos.csv" download>
              cultivos
            </a>{" "}
            y su diario,{" "}
            <a href="/cultivos/anotaciones.csv" download>
              anotaciones
            </a>
            . Los une la columna <code>cultivo_id</code>.
          </p>
        </section>
      ) : null}
    </>
  );
}
