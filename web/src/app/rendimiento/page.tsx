import type { Metadata } from "next";
import { ayudaDePagina } from "@/app/componentes/ayuda-pagina";
import { rutaInformeCultivo } from "@/lib/secciones-cultivo";
import { textoCostePorKilo } from "@/lib/coste-cultivo";
import { motivoCorto } from "@/lib/cierre-cultivo";
import { textoTotales } from "@/lib/cosecha";
import Link from "@/app/componentes/enlace";
import { ahoraSegundos, gramos } from "@/lib/cultivos";
import { VARIABLES_CLIMA } from "@/lib/estadisticas";
import type { ParametrosPagina } from "@/lib/tabla";
import {
  AGRUPACIONES,
  MAXIMO_CURVAS,
  MINIMO_GRUPO,
  hayFiltrosRendimiento,
  leerPeticionRendimiento,
  parametrosRendimiento,
  pocoParaComparar,
  tableroRendimiento,
  type Agrupacion,
  type EstimacionOleada,
  type FichaRendimiento,
  type GrupoRendimiento,
  type OrigenFructificacion,
  type Periodo,
  type PuntoClima,
  type Tablero,
} from "@/lib/tablero-rendimiento";
import { enlaceCon } from "@/lib/vista";
import { zonaHoraria } from "@/lib/zona-horaria";
import { CabeceraSeccion } from "../componentes/cabecera-seccion";
import { numero, SIN_DATO } from "../componentes/clima-cultivo";
import { Ayuda, Explicacion, Seccion, EstadoVacio } from "../componentes/compartidos";
import { dias, InsigniaCultivo, porcentaje } from "../componentes/lista-cultivos";
import { TablaDatos, type ColumnaTabla } from "../componentes/tabla";
import {
  BarrasGrupos,
  CosechasApiladas,
  CurvasCosecha,
  decimal,
  lexicoTablero,
  metricasGrupo,
  type LexicoTablero,
  NubeClima,
  textoMedia,
} from "../componentes/tablero-rendimiento";
import { AyudaTermino } from "@/app/componentes/ayuda-termino";
import { cargarVista } from "@/lib/vista-activa";
import { BotonEnlace } from "@/app/componentes/boton";
import { Campo } from "@/app/componentes/campo";
import { TablaGrafica } from "@/app/componentes/primitivas-grafica";
import { Tarjeta } from "@/app/componentes/tarjeta";
import { formatoFecha } from "@/lib/fechas";
import { SelectorSegmentado } from "@/app/componentes/selector-segmentado";
import { BarraFiltros } from "@/app/componentes/barra-filtros";
import { SeccionPlegable } from "@/app/componentes/seccion-plegable";
import { AbrirPlegada } from "@/app/componentes/abrir-plegada";
import { conRutaBase } from "@/lib/ruta-base";
import { aplicaModulo, conArticulo, deTermino, mayuscula, nombreTanda, segundaTanda, ultimaTanda, vocabulario, type Termino } from "@/lib/tipo-cultivo";
import { ChipTipo, seEnsenaElTipo } from "../componentes/chip-tipo";

export const dynamic = "force-dynamic";

export const metadata: Metadata = { title: "Rendimiento" };

const RUTA = "/rendimiento";

/**
 * Tablero de rendimiento y cosechas: qué funciona mejor, de todos los cultivos a la vez.
 * Filtros por fechas, especie y caja en la URL (`?desde=&hasta=&especie=&caja=`), y
 * `agrupar` (especie, receta, caja, linaje o lote) y `periodo` (semana o mes). Los cálculos están en
 * src/lib/tablero-rendimiento.ts.
 */
export default async function Rendimiento({ searchParams }: { searchParams: Promise<ParametrosPagina> }) {
  // La vista de este navegador (src/lib/vista-activa.ts), para sus secciones y su «Editar vista».
  await cargarVista();
  const parametros = await searchParams;
  const zona = zonaHoraria();
  const ahora_s = ahoraSegundos();
  const peticion = leerPeticionRendimiento(parametros, zona);
  const t = tableroRendimiento(peticion, zona, ahora_s);
  const fecha = formatoFecha("fecha", zona);
  // Las palabras («oleada», «corte») y los módulos (la eficiencia, solo de setas) de los cultivos
  // que pasan el filtro (src/lib/tipo-cultivo.ts): con solo setas, los de siempre.
  const lex = lexicoTablero(t.fichas.map((f) => f.cultivo.tipo));
  const { tanda } = lex.voc;
  const enlace = (cambio: Partial<{ agrupar: Agrupacion; periodo: Periodo | null }>, ancla?: string) =>
    enlaceCon(RUTA, { ...parametros, ...parametrosRendimiento({ ...t.peticion, ...cambio }) }, ancla);

  const cabecera = ayudaDePagina({
    titulo: "Rendimiento",
    ayuda: (
      <Ayuda>
        Qué funciona mejor: lo cosechado por todos los cultivos, agrupado por especie, receta, caja, linaje o lote de origen, con sus curvas
        de cosecha, el clima de la fructificación y cuándo vendrá {conArticulo(tanda)} siguiente. Para ver un cultivo a fondo, su
        página («Rendimiento y clima»); para poner unos pocos lado a lado,{" "}
        <Link href="/cultivos/todos#comparar">Comparar</Link> (en Todos).
      </Ayuda>
    ),
  });

  return (
    <>
      <CabeceraSeccion
        junto={cabecera.junto}
        titulo="Rendimiento" />
      {/* En el móvil, lo que va tras «Por grupos» sale plegado; un ancla a una sección la abre. */}
      <AbrirPlegada />
      <Seccion id="intro" titulo="Sobre el rendimiento" tituloSoloLector ayuda={cabecera.ayuda}>
        {t.total > 0 ? <FiltrosRendimiento t={t} /> : null}
        {peticion.avisos.map((a) => (
          <p key={a} className="error" role="alert">
            {a}
          </p>
        ))}
      </Seccion>

      {t.total === 0 ? (
        <EstadoVacio
          data-rendimiento-vacio
          para="El rendimiento compara lo cosechado por cultivo, especie, receta y caja, y lo relaciona con el clima."
          accion={
            <BotonEnlace href="/cultivos/nuevo">
              Empezar un cultivo
            </BotonEnlace>
          }
        >
          Todavía no hay cultivos: sus cosechas saldrán aquí.
        </EstadoVacio>
      ) : t.fichas.length === 0 ? (
        <EstadoVacio
          data-rendimiento-vacio="filtro"
          motivo="filtro"
          accion={
            <BotonEnlace href={RUTA} variante="secundario">
              Quitar los filtros
            </BotonEnlace>
          }
        >
          Ningún cultivo pasa el filtro.
        </EstadoVacio>
      ) : (
        <>
          <Indicadores t={t} lex={lex} />

          <Seccion
            id="grupos"
            titulo="Por grupos"
            ayuda={
              <Ayuda>
                Las medias de {lex.conEficiencia ? "eficiencia, " : ""}gramos por {tanda.singular} y {tanda.plural} son de los cultivos cerrados (los en curso aún no han
                dado todo); los días hasta la primera cosecha cuentan también los en curso que ya la tienen. Con menos de{" "}
                {MINIMO_GRUPO} cultivos en un grupo no se da media: se dice cuántos hay. La caja de un cultivo es en la que
                estaba en su primera cosecha. El linaje es el primer cultivo de su cadena de origen (él mismo si no viene
                de otro), y el lote de origen, el lote externo de ese primero: sirven para ver si una cepa o un proveedor
                rinden mejor, se contaminan más (la columna «Cerrados por contaminación», de los cerrados con ese motivo)
                o sale más caro el kilo. El coste por kilo es solo el de los insumos: la energía estimada, que suman el
                resumen y el informe de cada cultivo con el precio del kWh puesto, no entra aquí.
              </Ayuda>
            }
          >
            <SelectorSegmentado
              etiqueta="Agrupar los cultivos"
              desplazar={false}
              actual={peticion.agrupar}
              opciones={(Object.keys(AGRUPACIONES) as Agrupacion[]).map((a) => ({ id: a, texto: AGRUPACIONES[a], href: enlace({ agrupar: a }, "grupos") }))}
            />
            <TablaGrupos grupos={t.grupos} parametros={parametros} agrupar={peticion.agrupar} lex={lex} />
            <BarrasRendimiento grupos={t.grupos} agrupar={peticion.agrupar} lex={lex} />
          </Seccion>

          <SeccionPlegable id="cultivos" titulo="Cultivo a cultivo" soloEstrecho>
            <Seccion
              id="cultivos"
              titulo="Cultivo a cultivo"
              ayuda={
                <Ayuda>
                  Cerrados y en curso. En los en curso, lo cosechado{lex.conEficiencia ? " y la eficiencia" : ""} son hasta hoy.{" "}
                  <a href={conRutaBase(enlaceCon(`${RUTA}/rendimiento.csv`, parametrosRendimiento({ ...t.peticion, agrupar: "especie", periodo: null })))} download data-csv-rendimiento>
                    Descargar esta tabla en CSV
                  </a>{" "}
                  (con los mismos filtros).
                </Ayuda>
              }
            >
              <TablaCultivos fichas={t.fichas} parametros={parametros} fecha={fecha} lex={lex} />
            </Seccion>
          </SeccionPlegable>

          {/* Las dos gráficas grandes, a la par en una pantalla ancha (rendimiento.css). */}
          <div className="graficas pareja-rendimiento" data-graficas="pareja">
            <SeccionPlegable id="curvas" titulo="Curvas de cosecha acumulada" soloEstrecho>
              <Seccion
                id="curvas"
                titulo="Curvas de cosecha acumulada"
                ayuda={
                  <Ayuda>
                    Gramos acumulados frente a días desde el inicio, una línea por cultivo: cuanto antes sube y más alto llega,
                    mejor ritmo. Cada línea lleva su número al final.
                    {t.curvas.omitidas > 0
                      ? ` Salen los ${MAXIMO_CURVAS} cultivos más recientes con cosechas pesadas; ${t.curvas.omitidas} más no caben (filtra por fechas, especie o caja para verlos).`
                      : ""}
                  </Ayuda>
                }
              >
                {t.curvas.curvas.length === 0 ? (
                  <EstadoVacio>Ningún cultivo tiene todavía una cosecha pesada.</EstadoVacio>
                ) : (
                  <CurvasCosecha curvas={t.curvas.curvas} />
                )}
              </Seccion>
            </SeccionPlegable>

            <SeccionPlegable id="tiempo" titulo="Cosechas en el tiempo" soloEstrecho>
              <Seccion
                id="tiempo"
                titulo="Cosechas en el tiempo"
                acciones={
                  t.tiempo ? (
                    <SelectorSegmentado
                      etiqueta="Agrupar las cosechas"
                      desplazar={false}
                      actual={t.tiempo?.periodo}
                      opciones={(["semana", "mes"] as const).map((p) => ({
                        id: p,
                        texto: p === "semana" ? "Por semanas" : "Por meses",
                        href: enlace({ periodo: p }, "tiempo"),
                      }))}
                    />
                  ) : null
                }
              >
                {t.tiempo === null ? (
                  <EstadoVacio>Ninguna cosecha pesada en el rango.</EstadoVacio>
                ) : (
                  <>
                    {t.tiempo.forzado ? (
                      <p className="meta">Son demasiadas semanas para una gráfica: va por meses.</p>
                    ) : null}
                    <CosechasApiladas datos={t.tiempo} />
                  </>
                )}
              </Seccion>
            </SeccionPlegable>
          </div>

          {/* La eficiencia frente al clima: solo si hay cultivos de setas, que son los que la llevan. */}
          {lex.conEficiencia ? (
            <SeccionPlegable id="clima" titulo="Clima y rendimiento" soloEstrecho>
              <SeccionClima puntos={t.clima} />
            </SeccionPlegable>
          ) : null}

          <SeccionPlegable id="proxima" titulo={tituloProxima(tanda)} soloEstrecho>
            <SeccionProximas proximas={t.proximas} fecha={fecha} tanda={tanda} />
          </SeccionPlegable>
        </>
      )}
    </>
  );
}

/** El formulario GET de los filtros. Conserva cómo se agrupa y el periodo. */
function FiltrosRendimiento({ t }: { t: Tablero }) {
  const { filtros, agrupar, periodo } = t.peticion;
  return (
    <>
      <BarraFiltros
        accion={RUTA}
        etiqueta="Filtrar los cultivos del tablero"
        className="filtros-rendimiento"
        plegarEnEstrecho
        ocultos={[...(agrupar !== "especie" ? [["agrupar", agrupar] as const] : []), ...(periodo ? [["periodo", periodo] as const] : [])]}
        quitar={
          hayFiltrosRendimiento(filtros)
            ? enlaceCon(RUTA, { agrupar: agrupar === "especie" ? undefined : agrupar, periodo: periodo ?? undefined })
            : null
        }
      >
        <Campo etiqueta="Desde">
          <input id="rendimiento-desde" type="date" name="desde" defaultValue={filtros.desde ?? ""} />
        </Campo>
        <Campo etiqueta="Hasta">
          <input id="rendimiento-hasta" type="date" name="hasta" defaultValue={filtros.hasta ?? ""} />
        </Campo>
        <Campo etiqueta="Especie">
          <select id="rendimiento-especie" name="especie" defaultValue={filtros.especie ?? ""}>
            <option value="">Todas</option>
            {t.opciones.especies.map((o) => (
              <option key={o.valor} value={o.valor}>
                {o.texto}
              </option>
            ))}
          </select>
        </Campo>
        <Campo etiqueta="Caja">
          <select id="rendimiento-caja" name="caja" defaultValue={filtros.caja === null ? "" : String(filtros.caja)}>
            <option value="">Todas</option>
            {t.opciones.cajas.map((o) => (
              <option key={o.valor} value={o.valor}>
                {o.texto}
              </option>
            ))}
          </select>
        </Campo>
      </BarraFiltros>
      <p className="meta">
        En marcha en el rango: {t.fichas.length} de {t.total} cultivos.
      </p>
    </>
  );
}

/** «Próxima oleada» / «Próximo corte». */
function tituloProxima(tanda: Termino): string {
  return `${tanda.femenino ? "Próxima" : "Próximo"} ${tanda.singular}`;
}

function Indicadores({ t, lex }: { t: Tablero; lex: LexicoTablero }) {
  const i = t.indicadores;
  const filtrado = hayFiltrosRendimiento(t.peticion.filtros);
  return (
    <Seccion id="indicadores" titulo="Indicadores" tituloSoloLector>
      <dl className="indicadores-rendimiento" data-indicadores>
        <div>
          <dt>Cosechado este mes</dt>
          <dd>{textoTotales(i.mes_g, i.mes_por_unidad)}</dd>
          <dd className="meta">{i.mes}</dd>
        </div>
        <div>
          <dt>Cosechado este año</dt>
          <dd>{textoTotales(i.anio_g, i.anio_por_unidad)}</dd>
          <dd className="meta">{i.anio}</dd>
        </div>
        {lex.conEficiencia ? (
          <div>
            <dt>
              Eficiencia biológica media
              <AyudaTermino clave="eficiencia-biologica" />
            </dt>
            <dd>{i.eficiencia.media === null ? SIN_DATO : `${decimal(i.eficiencia.media)} %`}</dd>
            <dd className="meta">
              {i.eficiencia.n === 0
                ? "ningún cerrado con peso de sustrato"
                : `de ${i.eficiencia.n} ${i.eficiencia.n === 1 ? "cultivo cerrado" : "cultivos cerrados"}`}
            </dd>
          </div>
        ) : null}
        <div>
          <dt>Cultivos cerrados</dt>
          <dd>{i.cerrados}</dd>
          <dd className="meta">y {i.en_curso} en curso</dd>
        </div>
        <div>
          <dt>Hasta la primera cosecha</dt>
          <dd>{i.dias_primera.media === null ? SIN_DATO : `${decimal(i.dias_primera.media)} días`}</dd>
          <dd className="meta">
            {i.dias_primera.n === 0 ? "ninguno ha cosechado" : `media de ${i.dias_primera.n} ${i.dias_primera.n === 1 ? "cultivo" : "cultivos"}`}
          </dd>
        </div>
      </dl>
      {filtrado ? <p className="meta">Las cifras son de los cultivos que pasan el filtro.</p> : null}
    </Seccion>
  );
}

/** Quiénes se comparan en cada agrupación, para decir cuándo saldrán las gráficas. */
const SE_COMPARAN: Record<Agrupacion, string> = {
  especie: "dos especies o más con al menos {n} cultivos cerrados cada una",
  receta: "dos recetas o más con al menos {n} cultivos cerrados cada una",
  caja: "dos cajas o más con al menos {n} cultivos cerrados cada una",
  linaje: "dos linajes o más con al menos {n} cultivos cerrados cada uno",
  lote: "dos lotes de origen o más con al menos {n} cultivos cerrados cada uno",
};

/** Una gráfica de barras por cifra, solo de las que comparan algo: dos grupos o más con media. */
function BarrasRendimiento({ grupos, agrupar, lex }: { grupos: GrupoRendimiento[]; agrupar: Agrupacion; lex: LexicoTablero }) {
  const graficas = metricasGrupo(lex)
    .map((m) => ({ metrica: m, con: grupos.filter((g) => m.valor(g).media !== null) }))
    .filter(({ con }) => con.length >= 2);
  if (graficas.length === 0) {
    return (
      <p className="meta" data-sin-barras>
        Con {SE_COMPARAN[agrupar].replace("{n}", String(MINIMO_GRUPO))}, aquí se comparan.
      </p>
    );
  }
  return (
    <div className="graficas barras-rendimiento">
      {graficas.map(({ metrica, con }) => (
        <BarrasGrupos key={metrica.id} grupos={con} metrica={metrica} />
      ))}
    </div>
  );
}

function TablaGrupos({
  grupos,
  parametros,
  agrupar,
  lex,
}: {
  grupos: GrupoRendimiento[];
  parametros: ParametrosPagina;
  agrupar: Agrupacion;
  lex: LexicoTablero;
}) {
  const titulo = { especie: "Especie", receta: "Receta", caja: "Caja", linaje: "Linaje", lote: "Lote de origen" }[agrupar];
  const columnas: ColumnaTabla<GrupoRendimiento>[] = [
    { id: "grupo", titulo, celda: (g) => g.nombre, cabeceraDeFila: true, orden: (g) => g.nombre },
    {
      id: "cultivos",
      titulo: "Cultivos",
      celda: (g) => `${g.cultivos} (${g.cerrados} ${g.cerrados === 1 ? "cerrado" : "cerrados"})`,
      orden: (g) => g.cultivos,
      primero: "desc",
      numerica: true,
    },
    ...metricasGrupo(lex).map(
      (m): ColumnaTabla<GrupoRendimiento> => ({
        id: m.id,
        titulo: m.titulo,
        celda: (g) => {
          const v = m.valor(g);
          // Si ningún grupo tiene nada en la columna, una raya en vez de «sin datos» en cada fila.
          if (grupos.every((o) => m.valor(o).n === 0)) {
            return (
              <span className="poco-para-comparar">
                <span aria-hidden="true">{SIN_DATO}</span>
                <span className="solo-lector">sin datos</span>
              </span>
            );
          }
          return v.media === null ? <span className="poco-para-comparar">{pocoParaComparar(v.n)}</span> : textoMedia(v, m.formato);
        },
        orden: (g) => m.valor(g).media,
        primero: "desc",
        numerica: true,
      }),
    ),
  ];
  return (
    <TablaDatos
      titulo={`Rendimiento por ${titulo.toLowerCase()}`}
      columnas={columnas}
      filas={grupos}
      clave={(g) => g.clave}
      url={{ ruta: RUTA, parametros, ancla: "grupos" }}
      opciones={{ prefijo: "g", porPagina: 0 }}
      data-tabla-grupos={agrupar}
    />
  );
}

function TablaCultivos({
  fichas,
  parametros,
  fecha,
  lex,
}: {
  fichas: FichaRendimiento[];
  parametros: ParametrosPagina;
  fecha: Intl.DateTimeFormat;
  lex: LexicoTablero;
}) {
  const { tanda } = lex.voc;
  const columnas: ColumnaTabla<FichaRendimiento>[] = [
    {
      id: "cultivo",
      titulo: "Cultivo",
      celda: (f) => (
        <>
          <Link href={`/cultivos/${f.cultivo.id}/rendimiento`}>{f.cultivo.nombre}</Link>
          {seEnsenaElTipo() ? (
            <>
              {" "}
              <ChipTipo tipo={f.cultivo.tipo} />
            </>
          ) : null}
          {f.en_curso ? null : (
            <>
              {" "}
              <Link href={rutaInformeCultivo(f.cultivo.id)} className="meta" data-enlace-informe>
                informe
              </Link>
            </>
          )}
        </>
      ),
      cabeceraDeFila: true,
      orden: (f) => f.cultivo.nombre,
      texto: (f) => `${f.cultivo.nombre} ${f.especie.nombre} ${f.cultivo.especie} ${f.cultivo.receta ?? ""} ${f.caja.nombre}`,
    },
    {
      id: "estado",
      titulo: "Estado",
      celda: (f) => <InsigniaCultivo enCurso={f.en_curso} />,
      filtro: {
        valor: (f) => (f.en_curso ? "en_curso" : "cerrado"),
        opciones: [
          { valor: "cerrado", texto: "Cerrados" },
          { valor: "en_curso", texto: "En curso" },
        ],
      },
    },
    {
      id: "especie",
      titulo: "Especie",
      celda: (f) => (f.cultivo.especie.trim() ? f.especie.nombre : SIN_DATO),
      orden: (f) => (f.cultivo.especie.trim() ? f.especie.nombre : null),
    },
    { id: "receta", titulo: "Receta", celda: (f) => f.cultivo.receta ?? SIN_DATO, orden: (f) => f.cultivo.receta },
    { id: "caja", titulo: "Caja", celda: (f) => f.caja.nombre, orden: (f) => f.caja.nombre },
    {
      id: "inicio",
      titulo: "Inicio",
      celda: (f) => fecha.format(new Date(f.cultivo.inicio * 1000)),
      orden: (f) => f.cultivo.inicio,
      primero: "desc",
    },
    {
      id: "cosechado",
      titulo: "Cosechado",
      celda: (f) => (f.rendimiento.cosechas === 0 ? "sin cosechas" : textoTotales(f.rendimiento.total_g, f.rendimiento.por_unidad)),
      orden: (f) => f.rendimiento.total_g,
      primero: "desc",
      numerica: true,
    },
    ...(lex.conEficiencia
      ? [
          {
            id: "eficiencia",
            titulo: "Eficiencia",
            celda: (f: FichaRendimiento) =>
              aplicaModulo(f.cultivo.tipo, "eficiencia") ? (porcentaje(f.cultivo.eficiencia_pct) ?? "sin peso de sustrato") : SIN_DATO,
            orden: (f: FichaRendimiento) => f.cultivo.eficiencia_pct,
            primero: "desc" as const,
            numerica: true,
          },
        ]
      : []),
    { id: "oleadas", titulo: mayuscula(tanda.plural), celda: (f) => String(f.oleadas), orden: (f) => f.oleadas, primero: "desc", numerica: true },
    {
      id: "por_oleada",
      titulo: `Por ${tanda.singular}`,
      celda: (f) => (f.gramos_por_oleada === null ? SIN_DATO : gramos(Math.round(f.gramos_por_oleada))),
      orden: (f) => f.gramos_por_oleada,
      primero: "desc",
      numerica: true,
    },
    {
      id: "primera",
      titulo: "Hasta la 1.ª cosecha",
      celda: (f) => (f.rendimiento.dias_hasta_primera === null ? SIN_DATO : dias(f.rendimiento.dias_hasta_primera)),
      orden: (f) => f.rendimiento.dias_hasta_primera,
      numerica: true,
    },
    {
      id: "incidencias",
      titulo: "Incidencias",
      celda: (f) => String(f.incidencias),
      orden: (f) => f.incidencias,
      primero: "desc",
      numerica: true,
    },
    {
      id: "insumos_kg",
      titulo: "Insumos por kg",
      celda: (f) => textoCostePorKilo(f.coste),
      orden: (f) => f.coste.por_kg,
      numerica: true,
    },
    {
      id: "cierre",
      titulo: "Cierre",
      celda: (f) => (f.cultivo.cierre_motivo ? motivoCorto(f.cultivo.cierre_motivo, f.cultivo.tipo) : f.en_curso ? "en curso" : SIN_DATO),
      orden: (f) => f.cultivo.cierre_motivo,
    },
  ];
  return (
    <TablaDatos
      titulo="Rendimiento de cada cultivo"
      columnas={columnas}
      filas={fichas}
      clave={(f) => f.cultivo.id}
      buscar="Buscar un cultivo"
      url={{ ruta: RUTA, parametros, ancla: "cultivos" }}
      opciones={{ prefijo: "c" }}
      fila={(f) => ({ "data-cultivo": f.cultivo.nombre })}
      data-tabla-cultivos
    />
  );
}

function textoOrigen(o: OrigenFructificacion): string {
  if (o.tipo === "fase") return `fase «${o.fase}»`;
  if (o.tipo === "primera-cosecha") return `desde «${o.fase}», la fase de la primera cosecha`;
  return "todo el cultivo (sin cambios de fase)";
}

function SeccionClima({ puntos }: { puntos: PuntoClima[] }) {
  return (
    <Seccion
      id="clima"
      titulo="Clima y rendimiento"
      ayuda={
        <Ayuda>
          Para los cultivos cerrados con peso de sustrato: la eficiencia biológica frente al porcentaje del tiempo en
          consigna de cada magnitud durante la fructificación (las fases de clase «producción» de su receta; si no hay, desde la
          fase de su primera cosecha hasta el cierre). Es una descripción, no una explicación: con tan pocos cultivos no
          se puede decir que el clima sea la causa de una diferencia, ni calcular si es significativa. Sirve para ver si
          los mejores tuvieron algo en común.
        </Ayuda>
      }
    >
      {puntos.length === 0 ? (
        <EstadoVacio>Ningún cultivo cerrado con peso de sustrato y con fructificación que medir.</EstadoVacio>
      ) : (
        <>
          <div className="graficas nubes-clima">
            {VARIABLES_CLIMA.map((v) => (
              <NubeClima key={v} puntos={puntos} variable={v} />
            ))}
          </div>
          <TablaGrafica
            resumen="Ver los datos en una tabla"
            etiqueta="Tabla de clima y rendimiento"
            datosTabla={{ "data-tabla-clima-rendimiento": true }}
            caption={
              <>
                Eficiencia y tiempo en consigna durante la fructificación de cada cultivo cerrado (el número es el de su
                punto).
              </>
            }
            columnas={["Cultivo", "Eficiencia", "Humedad en consigna", "Temperatura en consigna", "CO₂ bajo el máximo", "Tramo"]}
            filas={puntos.map((p, i) => ({
              clave: p.id,
              cabecera: (
                <>
                  {i + 1}. <Link href={`/cultivos/${p.id}/rendimiento`}>{p.nombre}</Link>
                </>
              ),
              celdas: [
                `${decimal(p.eficiencia_pct)} %`,
                ...VARIABLES_CLIMA.map((v) =>
                  p.recortado ? (
                    <span key={v} className="no-disponible">
                      no disponible
                    </span>
                  ) : p.en_consigna[v] === null ? (
                    SIN_DATO
                  ) : (
                    `${numero(p.en_consigna[v], 0)} %`
                  ),
                ),
                textoOrigen(p.origen),
              ],
            }))}
          />
          {puntos.some((p) => p.recortado) ? (
            <p className="meta">
              «No disponible»: la retención del histórico ya borró las lecturas por minuto de ese tramo, y los resúmenes por
              hora no guardan si cada minuto estaba en consigna.
            </p>
          ) : null}
        </>
      )}
    </Seccion>
  );
}

function SeccionProximas({ proximas, fecha, tanda }: { proximas: EstimacionOleada[]; fecha: Intl.DateTimeFormat; tanda: Termino }) {
  const dia = (t: number) => fecha.format(new Date(t * 1000));
  // Cada cultivo, con la palabra de su tipo; los textos de la sección, con la común.
  const de = (p: EstimacionOleada) => vocabulario(p.tipo).tanda;
  return (
    <Seccion
      id="proxima"
      titulo={tituloProxima(tanda)}
      ayuda={
        <Ayuda>
          Para los cultivos en curso con {tanda.femenino ? "alguna" : "algún"} {tanda.singular}: cuándo vendría{" "}
          {tanda.femenino ? "la" : "el"} siguiente, contando desde la primera cosecha {deTermino({ ...tanda, singular: ultimaTanda(tanda) })}. El rango va del intervalo entre {tanda.plural} más corto al más largo que se han visto en ese cultivo
          y en los cerrados de su misma especie. Es una estimación sencilla: sin intervalos de los que partir, no se
          estima.
        </Ayuda>
      }
    >
      {proximas.length === 0 ? (
        <EstadoVacio>
          Ningún cultivo en curso tiene todavía {tanda.femenino ? "una" : "un"} {tanda.singular} {tanda.femenino ? "cosechada" : "cosechado"}.
        </EstadoVacio>
      ) : (
        <ul className="lista-proximas" data-proximas>
          {proximas.map((p) => (
            <Tarjeta como="li" key={p.id} data-proxima={p.nombre} data-estado={p.base?.estado ?? "sin-base"}>
              <p>
                <Link href={`/cultivos/${p.id}/rendimiento`}>
                  <strong>{p.nombre}</strong>
                </Link>
                {p.especie ? ` (${p.especie})` : ""}: {de(p).singular} {p.ultima_oleada} desde el {dia(p.ultima_desde_s)}, hace{" "}
                {dias(p.dias_desde_ultima)}.
              </p>
              {p.base === null ? (
                <Explicacion resumen="Sin estimación">
                  <p className="meta">
                    Sin estimación: hace falta {segundaTanda(de(p))} en este cultivo
                    {p.especie ? ` o algún cultivo cerrado de «${p.especie}» con dos o más` : " (no tiene especie, así que no se puede mirar a otros)"}.
                  </p>
                </Explicacion>
              ) : (
                <>
                  <p>
                    {nombreTanda(de(p), p.ultima_oleada + 1)}:{" "}
                    <strong>
                      {p.base.minimo === p.base.maximo
                        ? `hacia el ${dia(p.base.desde_s)}`
                        : `entre el ${dia(p.base.desde_s)} y el ${dia(p.base.hasta_s)}`}
                    </strong>{" "}
                    {p.base.estado === "por-venir"
                      ? "(aún no toca)"
                      : p.base.estado === "en-rango"
                        ? "(ya puede llegar)"
                        : "(ya ha pasado el rango: se retrasa o ya no dará más)"}
                    .
                  </p>
                  <Explicacion resumen="De dónde sale">
                    <p className="meta">
                      {p.base.minimo === p.base.maximo
                        ? `${dias(p.base.minimo)} después`
                        : `De ${p.base.minimo} a ${p.base.maximo} días después (lo típico, ${decimal(p.base.tipico)})`}
                      , según {explicarBase(p.base, p.especie)}.
                    </p>
                  </Explicacion>
                </>
              )}
            </Tarjeta>
          ))}
        </ul>
      )}
    </Seccion>
  );
}

function explicarBase(base: NonNullable<EstimacionOleada["base"]>, especie: string): string {
  const partes: string[] = [];
  const lista = (v: number[]) => v.join(", ");
  if (base.propios.length > 0) {
    partes.push(
      `${base.propios.length === 1 ? "1 intervalo" : `${base.propios.length} intervalos`} de este cultivo (${lista(base.propios)} días)`,
    );
  }
  if (base.ajenos.length > 0) {
    partes.push(
      `${base.ajenos.length === 1 ? "1 intervalo" : `${base.ajenos.length} intervalos`} de ${
        base.cultivos_ajenos === 1 ? "1 cultivo cerrado" : `${base.cultivos_ajenos} cultivos cerrados`
      } de «${especie}» (${lista(base.ajenos)} días)`,
    );
  }
  return partes.join(" y ");
}
