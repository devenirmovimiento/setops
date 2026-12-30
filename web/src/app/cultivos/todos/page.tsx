import type { Metadata } from "next";
import Link from "@/app/componentes/enlace";
import { Boton, BotonEnlace } from "@/app/componentes/boton";
import { conCo2 } from "@/lib/co2-historico";
import {
  ANCLA_COMPARACION,
  MAXIMO_COMPARAR,
  RUTA_COMPARAR,
  compararCultivos,
  enlaceComparar,
  leerIdsComparar,
  type CultivoComparado,
} from "@/lib/comparar";
import { ahoraSegundos, diasTranscurridos, listarCultivos } from "@/lib/cultivos";
import { gruposDeOrigen } from "@/lib/genealogia";
import { medidasComparadas } from "@/lib/medidas-cultivo";
import { seriesDeCultivo } from "@/lib/medidas-cultivo-datos";
import { fasesDeCultivos } from "@/lib/recetas";
import { SUBSECCIONES_CULTIVOS, tituloSubseccion, TITULO_CULTIVOS } from "@/lib/secciones-web";
import { zonaHoraria } from "@/lib/zona-horaria";
import { CabeceraSeccion } from "../../componentes/cabecera-seccion";
import { Ayuda, Seccion, EstadoVacio } from "../../componentes/compartidos";
import { BarrasOleadasComparar, GraficaComparar, GraficaCompararMedida, TablaComparar } from "../../componentes/comparar-cultivos";
import { FORMULARIO_COMPARAR, ListaCultivos } from "../../componentes/lista-cultivos";
import { cargarVista } from "@/lib/vista-activa";
import { conRutaBase } from "@/lib/ruta-base";
import { aplicaModuloAAlguno, vocabularioComun } from "@/lib/tipo-cultivo";

export const dynamic = "force-dynamic";

export const metadata: Metadata = { title: tituloSubseccion(TITULO_CULTIVOS, SUBSECCIONES_CULTIVOS, "todos") };

/**
 * «Todos», la subsección de Cultivos que va más allá del día a día: los en curso y los
 * cerrados (tablas que se ordenan, p. ej. con `?orden=eficiencia`, se filtran y se paginan
 * desde la URL; los parámetros de la de en curso llevan el prefijo `curso-`), las casillas
 * para comparar y la descarga en CSV. Con dos a cuatro marcados (`?ids=1,2` o `ids`
 * repetido, como lo manda el formulario) la comparación se pinta arriba, en
 * `#comparacion`: tabla lado a lado y una gráfica por magnitud en días de cultivo.
 * (/cultivos/comparar redirige aquí.)
 */
export default async function TodosLosCultivos({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  // La vista de este navegador (src/lib/vista-activa.ts), para sus secciones y su «Editar vista».
  await cargarVista();
  const parametros = await searchParams;
  const zona = zonaHoraria();
  const ahora_s = ahoraSegundos();
  const peticion = leerIdsComparar(parametros.ids);
  const comparacion = peticion.tipo === "valida" ? compararCultivos(peticion.ids, ahora_s, zona) : null;
  const problema =
    peticion.tipo === "invalida" ? peticion.mensaje : comparacion?.tipo === "invalida" ? comparacion.mensaje : null;
  const elegidos = peticion.tipo === "vacia" ? [] : peticion.ids;
  const cultivos = listarCultivos();
  const enCurso = cultivos.filter((c) => c.fin === null);
  const cerrados = cultivos.filter((c) => c.fin !== null);
  const fases = fasesDeCultivos(enCurso, ahora_s, zona);
  const ruta = "/cultivos/todos";
  // Casillas para comparar: solo si hay al menos dos cultivos.
  const comparar = cultivos.length >= 2;

  return (
    <>
      <CabeceraSeccion titulo={TITULO_CULTIVOS} pestanas={SUBSECCIONES_CULTIVOS} actual="todos" etiqueta="Subsecciones de Cultivos" />

      <Ayuda>
        Cada cultivo es un lote en una estación, de su inicio a su cierre, con un diario de notas, cambios de fase,
        cosechas e incidencias. Una estación tiene como mucho un cultivo en curso por plaza.
      </Ayuda>

      {peticion.tipo !== "vacia" ? (
        <Comparacion problema={problema} comparados={comparacion?.tipo === "valida" ? comparacion.cultivos : null} />
      ) : null}

      {cultivos.length === 0 ? (
        <EstadoVacio
          para="Aquí salen todos los cultivos, en curso y cerrados, para ordenarlos, filtrarlos, compararlos y descargarlos."
          accion={
            <BotonEnlace href="/cultivos?panel=nuevo">Empezar un cultivo</BotonEnlace>
          }
        >
          Todavía no hay ningún cultivo.
        </EstadoVacio>
      ) : null}

      {enCurso.length > 0 ? (
        <Seccion id="en-curso" titulo="En curso">
          <ListaCultivos
            titulo="Cultivos en curso"
            cultivos={enCurso}
            ahora_s={ahora_s}
            zona={zona}
            comparar={comparar}
            elegidos={elegidos}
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
            elegidos={elegidos}
            tabla={{ ruta, parametros, ancla: "cerrados", filtros: true }}
          />
        </Seccion>
      ) : null}

      {comparar ? (
        <Seccion id="comparar" titulo="Elegir los cultivos que comparar" tituloSoloLector>
          {/* Las casillas de las dos listas apuntan a este formulario con su atributo form. */}
          {/* La comparación sale en esta misma página: el ancla lleva a ella. El orden y los
              filtros de las tablas viajan en campos ocultos para no perderlos. */}
          <form
            id={FORMULARIO_COMPARAR}
            method="get"
            action={conRutaBase(`${RUTA_COMPARAR}#${ANCLA_COMPARACION}`)}
            className="formulario-comparar"
          >
            {Object.entries(parametros).flatMap(([clave, valor]) =>
              clave === "ids" || clave === "panel" || valor === undefined
                ? []
                : (Array.isArray(valor) ? valor : [valor]).map((v, i) => (
                    <input key={`${clave}-${i}`} type="hidden" name={clave} value={v} />
                  )),
            )}
            <Boton type="submit">Comparar</Boton>
            <span className="meta">Marca de dos a cuatro cultivos, en curso o cerrados, para verlos lado a lado.</span>
          </form>
          <PorOrigen />
        </Seccion>
      ) : null}

      {cultivos.length > 0 ? (
        <Seccion id="exportar" className="exportar" titulo="Descargar en CSV" tituloSoloLector>
          <p>
            Descargar en CSV los cultivos de todas las estaciones, con lo cosechado y la eficiencia:{" "}
            <a href={conRutaBase("/cultivos/cultivos.csv")} download>
              cultivos
            </a>{" "}
            y su diario,{" "}
            <a href={conRutaBase("/cultivos/anotaciones.csv")} download>
              anotaciones
            </a>
            . Los une la columna <code>cultivo_id</code>.
          </p>
        </Seccion>
      ) : null}
    </>
  );
}

/**
 * La comparación de los cultivos marcados (`#comparacion`): la tabla lado a lado y las
 * tres gráficas, o, si lo pedido no vale (uno solo, más de cuatro, uno que no existe), el
 * problema; las casillas de las listas siguen con lo elegido marcado para corregirlo.
 */
function Comparacion({
  problema,
  comparados,
}: {
  problema: string | null;
  comparados: CultivoComparado[] | null;
}) {
  return (
    <Seccion id={ANCLA_COMPARACION} titulo="Comparar" ayuda={<p className="ayuda-seccion" data-ayuda-seccion>
        De dos a cuatro cultivos lado a lado:{" "}
        {comparados && !aplicaModuloAAlguno(comparados.map((c) => c.cultivo.tipo), "cosecha")
          ? "lo que costaron, cuánto"
          : `lo cosechado en cada ${comparados ? vocabularioComun(comparados.map((c) => c.cultivo.tipo)).tanda.singular : "oleada"}, lo que costaron (también por kilo), cuánto`}{" "}
        duraron y el clima que tuvieron. Las gráficas ponen a
        todos en el mismo punto de partida: el eje horizontal son los días desde el inicio de cada cultivo.
      </p>}>
      {problema ? (
        <p className="error" role="alert">
          {problema} Marca otros en las listas de abajo.
        </p>
      ) : null}
      {comparados ? (
        <>
          <div className="clima-cultivo">
            <h3>Lado a lado</h3>
            <TablaComparar cultivos={comparados} />
          </div>
          {comparados.some((c) => c.oleadas.length > 0) ? (
            <div className="graficas">
              <BarrasOleadasComparar cultivos={comparados} />
            </div>
          ) : null}
          <h3>Clima por día de cultivo</h3>
          <p className="ayuda-seccion" data-ayuda-seccion>
            Media de cada día, sacada de los resúmenes por hora del histórico (la hora en curso aún no cuenta). Un día sin
            datos corta la línea.
          </p>
          <div className="graficas">
            <GraficaComparar cultivos={comparados} variable="humedad" titulo="Humedad relativa" unidad="%" decimales={1} minimoRango={4} />
            <GraficaComparar cultivos={comparados} variable="temperatura" titulo="Temperatura" unidad="°C" decimales={1} minimoRango={2} />
            {conCo2(...comparados.map((c) => c.clima)) ? (
              <GraficaComparar cultivos={comparados} variable="co2" titulo="CO₂" unidad="ppm" decimales={0} minimoRango={200} />
            ) : null}
          </div>
          <MedidasComparadas comparados={comparados} />
          <p>
            <Link href={RUTA_COMPARAR}>Dejar de comparar</Link>
          </p>
        </>
      ) : null}
    </Seccion>
  );
}

/** Lo que se ha medido en al menos dos de los cultivos (altura, peso…), por día de cultivo. */
function MedidasComparadas({ comparados }: { comparados: CultivoComparado[] }) {
  const zona = zonaHoraria();
  const medidas = medidasComparadas(
    comparados.map(({ cultivo: c }) => ({ series: seriesDeCultivo(c.id), dia: (ts) => diasTranscurridos(c.inicio, Math.max(c.inicio, ts), zona) })),
  );
  if (medidas.length === 0) return null;
  return (
    <>
      <h3 id="comparar-medidas">Medidas por día de cultivo</h3>
      <p className="ayuda-seccion" data-ayuda-seccion>
        Lo que has medido en la planta o el bloque de al menos dos de estos cultivos. Con varios ejemplares, la media
        de los medidos ese día.
      </p>
      <div className="graficas">
        {medidas.map((m) => (
          <GraficaCompararMedida key={m.clave} cultivos={comparados} medida={m} />
        ))}
      </div>
    </>
  );
}

/**
 * Atajos para comparar los de un mismo linaje o un mismo lote de origen (src/lib/genealogia.ts):
 * sirve para ver si una cepa o un proveedor rinden mejor o se contaminan más.
 */
function PorOrigen() {
  const grupos = gruposDeOrigen();
  if (grupos.length === 0) return null;
  return (
    <div className="comparar-por-origen" data-comparar-por-origen>
      <h3>Por linaje o lote de origen</h3>
      <ul>
        {grupos.map((g) => (
          <li key={`${g.tipo}-${g.clave}`} data-grupo-origen={g.tipo}>
            <Link href={enlaceComparar(g.ids.slice(0, MAXIMO_COMPARAR))}>
              {g.tipo === "linaje" ? `Linaje de «${g.nombre}»` : `Lote ${g.nombre}`}
            </Link>
            <span className="meta">
              {" "}
              · {g.ids.length} cultivos
              {g.ids.length > MAXIMO_COMPARAR ? ` (se comparan los ${MAXIMO_COMPARAR} más recientes)` : ""}
            </span>
          </li>
        ))}
      </ul>
      <p className="meta">
        Para todos a la vez, con medias por grupo, <Link href="/rendimiento?agrupar=linaje#grupos">Rendimiento por linaje</Link> o{" "}
        <Link href="/rendimiento?agrupar=lote#grupos">por lote de origen</Link>.
      </p>
    </div>
  );
}
