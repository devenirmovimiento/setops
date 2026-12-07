import type { Metadata } from "next";
import Link from "@/app/componentes/enlace";
import { ahoraSegundos, listarCultivos } from "@/lib/cultivos";
import { faseDelCultivo } from "@/lib/recetas";
import { SUBSECCIONES_CULTIVOS } from "@/lib/secciones-web";
import { zonaHoraria } from "@/lib/zona-horaria";
import { CabeceraSeccion } from "../../componentes/cabecera-seccion";
import { Ayuda, Seccion, Vacio } from "../../componentes/compartidos";
import { FORMULARIO_COMPARAR, ListaCultivos } from "../../componentes/lista-cultivos";

export const dynamic = "force-dynamic";

export const metadata: Metadata = { title: "Todos los cultivos" };

/**
 * «Todos», la subsección de Cultivos que va más allá del día a día: los en curso y los
 * cerrados (tablas que se ordenan, p. ej. con `?orden=eficiencia`, se filtran y se paginan
 * desde la URL; los parámetros de la de en curso llevan el prefijo `curso-`), las casillas
 * para comparar y la descarga en CSV.
 */
export default async function TodosLosCultivos({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const parametros = await searchParams;
  const zona = zonaHoraria();
  const ahora_s = ahoraSegundos();
  const cultivos = listarCultivos();
  const enCurso = cultivos.filter((c) => c.fin === null);
  const cerrados = cultivos.filter((c) => c.fin !== null);
  const fases = new Map(enCurso.map((c) => [c.id, faseDelCultivo(c, ahora_s, zona)]));
  const ruta = "/cultivos/todos";
  // Casillas para comparar: solo si hay al menos dos cultivos.
  const comparar = cultivos.length >= 2;

  return (
    <>
      <CabeceraSeccion titulo="Cultivos" pestanas={SUBSECCIONES_CULTIVOS} actual="todos" etiqueta="Subsecciones de Cultivos" />

      <Ayuda>
        Cada cultivo es un lote en una estación, de su inicio a su cierre, con un diario de notas, cambios de fase,
        cosechas e incidencias. Una estación tiene como mucho un cultivo en curso por plaza.
      </Ayuda>

      {cultivos.length === 0 ? (
        <Vacio
          para="Aquí salen todos los cultivos, en curso y cerrados, para ordenarlos, filtrarlos, compararlos y descargarlos."
          accion={
            <Link href="/cultivos?panel=nuevo" className="boton">
              Empezar un cultivo
            </Link>
          }
        >
          Todavía no hay ningún cultivo.
        </Vacio>
      ) : null}

      {enCurso.length > 0 ? (
        <Seccion id="en-curso" titulo="En curso">
          <ListaCultivos
            titulo="Cultivos en curso"
            cultivos={enCurso}
            ahora_s={ahora_s}
            zona={zona}
            comparar={comparar}
            fases={fases}
            tabla={{ ruta, parametros, prefijo: "curso", ancla: "en-curso" }}
          />
        </Seccion>
      ) : null}

      {cerrados.length > 0 ? (
        <Seccion id="cerrados" titulo="Cerrados">
          <ListaCultivos
            titulo="Cultivos cerrados"
            cultivos={cerrados}
            ahora_s={ahora_s}
            zona={zona}
            comparar={comparar}
            tabla={{ ruta, parametros, ancla: "cerrados", filtros: true }}
          />
        </Seccion>
      ) : null}

      {comparar ? (
        <section id="comparar">
          {/* Las casillas de las dos listas apuntan a este formulario con su atributo form. */}
          <form id={FORMULARIO_COMPARAR} method="get" action="/cultivos/comparar" className="formulario-comparar">
            <button type="submit">Comparar</button>
            <span className="meta">Marca de dos a cuatro cultivos, en curso o cerrados, para verlos lado a lado.</span>
          </form>
        </section>
      ) : null}

      {cultivos.length > 0 ? (
        <section id="exportar" className="exportar">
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
