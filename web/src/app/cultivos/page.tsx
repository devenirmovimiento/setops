import type { Metadata } from "next";
import Link from "@/app/componentes/enlace";
import { ahoraSegundos, fechaFormulario, listarCultivos } from "@/lib/cultivos";
import { listarEstaciones } from "@/lib/estaciones";
import { CATEGORIAS_DEL_CULTIVO, consumosDeRecetas, listarInsumos } from "@/lib/inventario";
import { faseDelCultivo, listarRecetas, resumenReceta } from "@/lib/recetas";
import { altaEnDiario, enlaceAsistente, enlaceNuevoCultivo } from "@/lib/secciones-cultivo";
import { parametrosDeTabla } from "@/lib/tabla";
import { vistaDePagina } from "@/lib/vista-servidor";
import { zonaHoraria } from "@/lib/zona-horaria";
import { Ayuda, NoDisponible, Seccion, Vacio } from "../componentes/compartidos";
import { FormularioCultivo } from "../componentes/formularios-cultivo";
import { FORMULARIO_COMPARAR, ListaCultivos } from "../componentes/lista-cultivos";
import { SubnavegacionCultivos } from "../componentes/subnavegacion-cultivos";
import { FranjaVista, PieProfundidad, type Omitido } from "../componentes/vista";
import { opcionesOrigen } from "@/lib/genealogia";
import { SIN_ORIGEN_FORMULARIO } from "@/lib/origen-formulario";

export const dynamic = "force-dynamic";

export const metadata: Metadata = { title: "Cultivos" };

/**
 * Cultivos de todas las estaciones y alta de uno nuevo (`?estacion=<id>` la deja elegida).
 * Día a día: los en curso con su fase y su día, y un botón al alta; si no hay ninguno en
 * curso, el formulario de alta. En profundidad, además: el formulario, los cerrados (una
 * tabla que se ordena, p. ej. con `?orden=eficiencia`, se filtra y se pagina desde la URL),
 * la comparación, el CSV y el texto que lo explica. Las dos listas son tablas: los
 * parámetros de la de en curso llevan el prefijo `curso-`.
 */
export default async function Cultivos({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const parametros = await searchParams;
  const pedida = parametros.estacion;
  const vista = await vistaDePagina(parametros);
  const profundo = vista.vista === "profundo";
  const zona = zonaHoraria();
  const ahora_s = ahoraSegundos();
  const cultivos = listarCultivos();
  const enCurso = cultivos.filter((c) => c.fin === null);
  const cerrados = cultivos.filter((c) => c.fin !== null);
  const fases = new Map(enCurso.map((c) => [c.id, faseDelCultivo(c, ahora_s, zona)]));
  const estaciones = listarEstaciones().map((e) => ({
    id: e.id,
    nombre: e.nombre,
    // Sin plazas libres no se puede elegir: dice quién las ocupa.
    ocupada:
      enCurso.filter((c) => c.estacion_id === e.id).length >= e.plazas
        ? enCurso
            .filter((c) => c.estacion_id === e.id)
            .map((c) => c.nombre)
            .join(", ")
        : null,
  }));
  const elegida = typeof pedida === "string" && /^\d+$/.test(pedida) ? Number(pedida) : undefined;
  // `?origen=<id>` («Empezar uno que salga de este», en la página de un cultivo): el alta sale
  // con ese cultivo elegido como origen.
  const origenes = opcionesOrigen();
  const origenPedido =
    typeof parametros.origen === "string" && origenes.some((o) => String(o.id) === parametros.origen) ? Number(parametros.origen) : null;
  const libres = estaciones.filter((e) => e.ocupada === null);
  // El formulario de alta: siempre en profundidad, y en día a día si no hay nada en curso.
  const conAlta = profundo || altaEnDiario(enCurso.length);
  // Casillas para comparar: en profundidad y solo si hay al menos dos cultivos.
  const comparar = profundo && cultivos.length >= 2;
  const ruta = "/cultivos";
  // Lo que conservan el conmutador de modo y el pie: la estación y el estado de las dos tablas.
  const conservar = {
    estacion: elegida === undefined ? undefined : String(elegida),
    origen: origenPedido === null ? undefined : String(origenPedido),
    ...parametrosDeTabla(parametros),
    ...parametrosDeTabla(parametros, "curso"),
  };

  const omitido: Omitido[] = [];
  if (!conAlta && libres.length > 0) omitido.push({ texto: "el formulario para empezar un cultivo", ancla: "nuevo" });
  if (cerrados.length > 0) omitido.push({ texto: "los cultivos cerrados, que se pueden ordenar, filtrar y paginar", ancla: "cerrados" });
  if (cultivos.length >= 2) omitido.push({ texto: "comparar cultivos", ancla: "comparar" });
  if (cultivos.length > 0) omitido.push({ texto: "la descarga en CSV", ancla: "exportar" });

  return (
    <>
      <SubnavegacionCultivos actual="cultivos" />
      <FranjaVista vista={vista} ruta={ruta} parametros={conservar} />

      <section>
        <h1>Cultivos</h1>
        <Ayuda larga vista={vista.vista}>
          Cada cultivo es un lote en una estación, de su inicio a su cierre, con un diario de notas, cambios de fase,
          cosechas e incidencias. Una estación tiene como mucho un cultivo en curso.
        </Ayuda>
        <h2>En curso</h2>
        {enCurso.length === 0 ? (
          <Vacio
            para="Cada cultivo es un lote en una caja, de su inicio a su cierre, con su diario, sus fases y sus cosechas."
            accion={
              <Link href="/cultivos/nuevo" className="boton">
                Empezar un cultivo
              </Link>
            }
          >
            Ninguna estación tiene un cultivo en curso.
          </Vacio>
        ) : (
          <ListaCultivos
            titulo="Cultivos en curso"
            cultivos={enCurso}
            ahora_s={ahora_s}
            zona={zona}
            comparar={comparar}
            fases={fases}
            tabla={{ ruta, parametros, prefijo: "curso" }}
          />
        )}
        {!conAlta && libres.length > 0 ? (
          <p className="acciones-fila">
            <Link href={enlaceAsistente(elegida)} className="boton" data-empezar-cultivo>
              Empezar un cultivo
            </Link>
            <Link href={enlaceNuevoCultivo(elegida)} data-alta-rapida>
              Alta rápida
            </Link>
          </p>
        ) : null}
        {enCurso.length > 0 ? (
          <p className="meta">
            <Link href="/cultivos/etiquetas" data-enlace-etiquetas>
              Imprimir las etiquetas con QR
            </Link>{" "}
            de los cultivos en curso, o de los que elijas.
          </p>
        ) : null}
      </section>

      {conAlta ? (
        <Seccion
          id="nuevo"
          titulo="Empezar un cultivo"
          ayuda={
            <Ayuda larga vista={vista.vista}>
              Con una <Link href="/recetas">receta</Link>, los cambios de perfil de cada fase quedan programados desde
              el alta.
            </Ayuda>
          }
        >
          {estaciones.length === 0 ? (
            <NoDisponible>
              Primero da de alta una estación en <Link href="/sistema">Sistema</Link>.
            </NoDisponible>
          ) : libres.length === 0 ? (
            <NoDisponible>
              Todas las estaciones tienen sus plazas ocupadas: cierra o traslada un cultivo, o dale más plazas a una caja
              en su panel (Cultivo, en profundidad).
            </NoDisponible>
          ) : (
            <>
            <p className="aviso-asistente" data-enlace-asistente>
              <Link href={enlaceAsistente(elegida)} className="boton secundario">
                Paso a paso, con el asistente
              </Link>{" "}
              <span className="meta">
                Te enseña el calendario de la receta, qué cajas tienen sitio y si casan sus consignas, y lo que se va a
                crear antes de empezar. Este formulario es el alta rápida: todo de una vez.
              </span>
            </p>
            <FormularioCultivo
              estaciones={estaciones}
              recetas={listarRecetas().map((r) => ({ id: r.id, nombre: r.nombre, resumen: resumenReceta(r) }))}
              insumos={listarInsumos()
                .filter((i) => CATEGORIAS_DEL_CULTIVO.includes(i.categoria))
                .map((i) => ({
                id: i.id,
                nombre: i.nombre,
                categoria: i.categoria,
                unidad: i.unidad,
                existencias: i.existencias,
              }))}
              consumos={consumosDeRecetas()}
              valores={{
                estacion: libres.some((e) => e.id === elegida)
                  ? elegida
                  : libres.length === 1
                    ? libres[0].id
                    : undefined,
                nombre: "",
                especie: "",
                sustrato: "",
                sustrato_g: null,
                inicio: fechaFormulario(ahora_s, zona),
                notas: "",
                origen:
                  origenPedido === null
                    ? SIN_ORIGEN_FORMULARIO
                    : { ...SIN_ORIGEN_FORMULARIO, tipo: "cultivo", cultivo: origenPedido },
              }}
              origenes={origenes}
            />
            </>
          )}
        </Seccion>
      ) : null}

      {profundo && cerrados.length > 0 ? (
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

      {profundo && cultivos.length > 0 ? (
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

      <PieProfundidad vista={vista.vista} omitido={omitido} ruta={ruta} parametros={conservar} />
    </>
  );
}
