import type { Metadata } from "next";
import { ayudaDePagina } from "@/app/componentes/ayuda-pagina";
import type { ReactNode } from "react";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { enMinuscula } from "@/lib/api-estacion/tipos";
import { estacionConMagnitud } from "@/lib/co2-historico";
import { esClaveMagnitud } from "@/lib/magnitudes";
import { ahoraSegundos, listarAnotaciones, listarCultivos } from "@/lib/cultivos";
import { fasesCultivo } from "@/lib/estadisticas";
import { seriesDeCultivo, tieneMedidas } from "@/lib/medidas-cultivo-datos";
import {
  COOKIE_CAJAS_GRAFICAS,
  ESTILOS_SERIE,
  IDS_MAGNITUD,
  MAX_ESTACIONES,
  RANGOS_RAPIDOS,
  TIPOS_GRAFICA,
  acercar,
  alejar,
  cajasParaCookie,
  consultaExplorador,
  desplazar,
  enlaceExplorador,
  leerCajasDeCookie,
  leerEstado,
  magnitudDe,
  marcasSinRepetir,
  maximoCajas,
  nombreCortoSerie,
  ordenarSeries,
  serieDeSalida,
  valoresEje,
  type EstadoExplorador,
  type IdSerie,
  type OrigenCajas,
  type Parametros,
  type Ventana,
} from "@/lib/explorador";
import { esActividadDeSalida, seriesDisponibles, type SeriesDisponibles } from "@/lib/magnitudes-disponibles";
import { MarcarLibreAlCambiarFecha } from "./marcar-libre";
import { cargarActividadExplorador } from "@/lib/actividad-datos";
import { cargarExplorador, type DatosExplorador } from "@/lib/explorador-datos";
import { fechaHora } from "@/lib/grafica";
import { RANGOS_HISTORICO } from "@/lib/historico";
import { MAGNITUDES_PATRON } from "@/lib/patrones";
import { cargarPatrones } from "@/lib/patrones-datos";
import { zonaHoraria } from "@/lib/zona-horaria";
import { CabeceraSeccion } from "../componentes/cabecera-seccion";
import { Explicacion, Seccion, EstadoVacio } from "../componentes/compartidos";
import { EnlacePanel, PanelDerecho, panelPedido } from "../componentes/panel-derecho";
import { GraficaExplorador } from "../componentes/grafica-explorador";
import { GraficaMedida } from "../componentes/grafica-medida";
import { ExplicacionMicelio } from "../componentes/micelio";
import { SeccionActividad } from "./actividad";
import { SeccionPatrones, SinSensor } from "./patrones";
import { cargarVista } from "@/lib/vista-activa";
import { DURACION_DENSIDAD_S } from "@/lib/inicio";
import { listarZonas, type Zona } from "@/lib/zonas";
import { DesplegableCajas } from "@/app/componentes/desplegable-cajas";
import { ListaCajasElegibles } from "@/app/componentes/lista-cajas-elegibles";
import { RecordarDensidad } from "@/app/componentes/recordar-densidad";
import { RejillaCajas } from "@/app/componentes/rejilla-cajas";
import { Boton, BotonEnlace } from "@/app/componentes/boton";
import { SelectorSegmentado } from "@/app/componentes/selector-segmentado";
import Link from "@/app/componentes/enlace";
import { Plegable } from "@/app/componentes/plegable";
import { BotonConfirmar } from "@/app/componentes/boton-confirmar";
import {
  LARGO_NOMBRE_GRAFICA,
  estadoParaGuardar,
  listarGraficasGuardadas,
  type GraficaGuardada,
} from "@/lib/graficas-guardadas";
import { borrarGraficaGuardada, guardarGraficaActual, renombrarGraficaGuardada } from "./acciones";
import { conRutaBase } from "@/lib/ruta-base";

export const dynamic = "force-dynamic";

export const metadata: Metadata = { title: "Gráficas" };

/**
 * Explorador de gráficas: varias cajas (o un cultivo, con sus estancias en cada una), las
 * magnitudes que se elijan y un periodo rápido o libre. Todo el estado va en la dirección
 * (src/lib/explorador.ts), así que el formulario es un GET y funciona sin JavaScript; con
 * él, además, se acerca arrastrando sobre una gráfica y se descarga como imagen. Lo mismo se
 * puede ver como mapa de calor por día y hora o como distribución (`tipo`, ./patrones.tsx).
 * Qué se ve se elige en el panel derecho (`?panel=configurar`), que solo se abre cuando hace
 * falta: la cabecera dice en una línea lo que se está viendo.
 */
export default async function Graficas({ searchParams }: { searchParams: Promise<Parametros> }) {
  // La vista de este navegador (src/lib/vista-activa.ts), para sus secciones y su «Editar vista».
  await cargarVista();
  const zona = zonaHoraria();
  const parametros = await searchParams;
  // Los campos de partida del formulario (`r0`, `desde0`, `hasta0`) solo sirven para leerlo:
  // la dirección que queda, y la que se comparte, es la limpia.
  if (parametros.r0 !== undefined || parametros.desde0 !== undefined || parametros.hasta0 !== undefined) {
    redirect(enlaceExplorador(leerEstado(parametros)));
  }
  const cultivos = listarCultivos();
  const guardadas = listarGraficasGuardadas();
  const { tipo } = leerEstado(parametros);
  // Sin cajas en la dirección y con muchas, se parte de las que tienen alertas o de las últimas elegidas.
  const ultimas = leerCajasDeCookie((await cookies()).get(COOKIE_CAJAS_GRAFICAS)?.value);
  if (tipo === "actividad") {
    const actividad = cargarActividadExplorador(parametros, { zona, ultimas });
    return (
      <>
        <Cabecera datos={actividad} disponibles={seriesDisponibles(actividad.vistas, actividad.salidas)} cultivos={cultivos} parametros={parametros} guardadas={guardadas} />
        {actividad.estaciones.length > 0 ? <SeccionActividad datos={actividad} zona={zona} /> : null}
      </>
    );
  }
  if (tipo !== "lineas" && tipo !== "cajas") {
    const patrones = cargarPatrones(parametros, { zona, ultimas });
    return (
      <>
        <Cabecera datos={patrones} disponibles={seriesDisponibles(patrones.vistas, patrones.salidas)} cultivos={cultivos} parametros={parametros} guardadas={guardadas} />
        {patrones.estaciones.length > 0 ? <SeccionPatrones datos={patrones} zona={zona} /> : null}
      </>
    );
  }
  const datos = cargarExplorador(parametros, { zona, ultimas });
  const { estado, rango, visible, resolucion, series } = datos;
  // De los puntos ya leídos: saber qué tiene datos no vuelve a recorrer el histórico.
  const disponibles = seriesDisponibles(
    series.map((s) => ({ id: s.estacion.id, tramos: s.tramos, puntos: s.puntos })),
    datos.salidas,
  );
  const acercado = estado.zoom !== null;
  const hrefSinZoom = enlaceExplorador(estado, { zoom: null });
  // El enlace de un paso del zoom, o ninguno (inactivo) si ese paso no se puede dar.
  const paso = (a: Ventana | null, activo: boolean) => (a && activo ? enlaceExplorador(estado, { zoom: a }) : null);
  const consulta = consultaExplorador(estado);
  const enRejilla = estado.tipo === "cajas";
  const variasCajas = series.length > 1;
  // Las cajas que no llevan el sensor de una magnitud (y sin datos de cuando lo llevaran) no salen
  // en su gráfica: ni la de CO₂ ni la del micelio sin SCD40, ni la del sustrato sin sonda.
  const seriesDe = (m: IdSerie) =>
    esClaveMagnitud(m) ? series.filter((s) => estacionConMagnitud(s.estacion.id, m, s.puntos.some((p) => magnitudDe(m).valor(p) !== null))) : series;
  const sinSensor = estado.magnitudes.filter(esClaveMagnitud).filter((m) => series.length > 0 && seriesDe(m).length === 0);
  // Con una sola gráfica en la página, su dibujo panorámico: en un monitor ancho llena la fila.
  const unaSola = estado.magnitudes.length * (estado.modo === "juntas" ? 1 : series.length) === 1;
  // Con una gráfica por caja, las de una misma magnitud comparten escala: lo que abarcan todas.
  const dominio = (m: IdSerie): readonly number[] | undefined => {
    if (estado.modo !== "separadas" || !variasCajas) return undefined;
    let min = Infinity;
    let max = -Infinity;
    for (const s of series) {
      for (const v of valoresEje(s.puntos, m, estado.consigna)) {
        if (v < min) min = v;
        if (v > max) max = v;
      }
    }
    return min <= max ? [min, max] : undefined;
  };
  // Cómo se dibuja: la media con su banda (por defecto) o el detalle, solo con líneas.
  const queCadaPunto = enRejilla
    ? `la media de ${resolucion.tramo}`
    : datos.extremos
    ? `la media de ${resolucion.tramo}, con una banda del mínimo al máximo de sus lecturas`
    : resolucion.nombre;

  const marcasDe = (estacionId?: number) =>
    estacionId === undefined
      ? marcasSinRepetir(
          datos.marcas.map((m) => ({
            ...m,
            // Con varias cajas en la misma gráfica, cada marca dice de cuál es (un traslado ya nombra las dos).
            texto:
              variasCajas && m.tipo !== "traslado"
                ? `${m.texto} (${series.find((s) => s.estacion.id === m.estacion_id)?.estacion.nombre ?? ""})`
                : m.texto,
          })),
        )
      : datos.marcas.filter((m) => m.estacion_id === estacionId);
  const marcasJuntas = marcasDe();
  // Lo medido en el propio cultivo, debajo del clima y con su mismo eje.
  const medidas =
    estado.medidas && datos.cultivo && !enRejilla
      ? { series: seriesDeCultivo(datos.cultivo.id), fases: fasesCultivo(datos.cultivo, listarAnotaciones(datos.cultivo.id), ahoraSegundos()) }
      : null;

  return (
    <>
      <Cabecera datos={datos} disponibles={disponibles} cultivos={cultivos} parametros={parametros} guardadas={guardadas} />

      {series.length > 0 ? (
        <Seccion id="graficas" data-resolucion={resolucion.cubo_s} data-desde={visible.desde_s} data-hasta={visible.hasta_s} titulo={<>{datos.cultivo ? `«${datos.cultivo.nombre}»: ` : ""}del {fechaHora(visible.desde_s, zona)} al{" "}
              {fechaHora(visible.hasta_s, zona)}</>} acciones={<SelectorSegmentado
              etiqueta="Acercar y desplazar"
              desplazar={false}
              opciones={[
                { id: "antes", texto: "← Antes", href: paso(desplazar(visible, rango, -1), acercado) },
                { id: "acercar", texto: "Acercar", href: paso(acercar(visible, rango), true) },
                { id: "alejar", texto: "Alejar", href: acercado ? enlaceExplorador(estado, { zoom: alejar(visible, rango) }) : null },
                { id: "despues", texto: "Después →", href: paso(desplazar(visible, rango, 1), acercado) },
                { id: "todo", texto: "Ver todo el periodo", href: acercado ? hrefSinZoom : null, datos: { "data-volver": "" } },
              ]}
            />}>
          {enRejilla ? null : <SelectorSegmentado
            etiqueta="Cómo se dibuja"
            desplazar={false}
            actual={estado.detalle ? "detalle" : "banda"}
            data-como-se-dibuja
            opciones={[
              { id: "banda", texto: "Media y banda", href: enlaceExplorador(estado, { detalle: false }) },
              { id: "detalle", texto: "Minuto a minuto", href: enlaceExplorador(estado, { detalle: true }) },
            ]}
          />}
          <p className="meta">
            {acercado
              ? `Tramo acercado dentro del periodo elegido (del ${fechaHora(rango.desde_s, zona)} al ${fechaHora(rango.hasta_s, zona)}). `
              : ""}
            Cada punto: {queCadaPunto}.{" "}
            {datos.recortado
              ? "Las lecturas por minuto de parte de este tramo ya se han borrado (retención del histórico): se usan los resúmenes por hora. "
              : ""}
            {enRejilla ? (
              "Una minigráfica por caja, con la consigna de fondo si la hay; pulsa el nombre de una para verla sola y en grande. Para acercar, usa los botones."
            ) : (
              <>
                Para acercar, arrastra sobre una gráfica el tramo que quieras ver, o usa los botones
                {datos.extremos ? "; de unas 5 horas para abajo se ve minuto a minuto" : ""}. Al leer una gráfica, las demás marcan el
                mismo instante.
              </>
            )}{" "}
            Horas en la zona {zona}.
          </p>
          {estado.magnitudes.includes("micelio") ? (
            <ExplicacionMicelio>
              Se calcula por hora: con puntos de menos de una hora, cada uno lleva el valor de su hora. Con varios
              cultivos en una caja, es la de la caja entera.
            </ExplicacionMicelio>
          ) : null}

          {estado.magnitudes.includes("dli") ? (
            <Explicacion resumen="Cómo se estima la luz diaria">
              <p className="ayuda-seccion">
                Es una estimación, con el sensor de luz o con el horario y el brillo, según lo que hayas puesto de cada lámpara en «Placa y
                composición». Hay un valor por día: todos los puntos de un día llevan el mismo. Hoy y los días con huecos se quedan sin línea.
              </p>
            </Explicacion>
          ) : null}

          <SinSensor magnitudes={sinSensor} />

          {enRejilla
            ? estado.magnitudes.map((m) =>
                seriesDe(m).length === 0 ? null : (
                  <RejillaCajas
                    key={m}
                    magnitud={m}
                    visible={visible}
                    cubo_s={resolucion.cubo_s}
                    consigna={estado.consigna}
                    cajas={seriesDe(m).map((s) => ({
                      ...s.estacion,
                      puntos: s.puntos,
                      href: enlaceExplorador(estado, { tipo: "lineas", cultivo: null, estaciones: [s.estacion.id], rango: estado.rango === "cultivo" ? null : estado.rango }),
                    }))}
                  />
                ),
              )
            : null}

          {enRejilla ? null : <div className="graficas series-explorador" data-graficas="series">
            {estado.magnitudes.flatMap((m): ReactNode[] =>
              seriesDe(m).length === 0 ? [] : estado.modo === "juntas"
                ? [
                    <GraficaExplorador
                      key={m}
                      id={idDeGrafica(m)}
                      magnitud={m}
                      series={seriesDe(m).map((s) => ({ nombre: s.estacion.nombre, indice: s.indice, puntos: s.puntos }))}
                      visible={visible}
                      cubo_s={resolucion.cubo_s}
                      zona={zona}
                      marcas={marcasJuntas}
                      consigna={estado.consigna}
                      hrefZoom={hrefSinZoom}
                      cursor="explorador"
                      sola={unaSola}
                    />,
                  ]
                : seriesDe(m).map((s) => (
                    <GraficaExplorador
                      key={`${m}-${s.estacion.id}`}
                      id={`${idDeGrafica(m)}-${s.estacion.id}`}
                      magnitud={m}
                      titulo={`${magnitudDe(m).titulo} · ${s.estacion.nombre}`}
                      series={[{ nombre: s.estacion.nombre, indice: s.indice, puntos: s.puntos }]}
                      visible={visible}
                      cubo_s={resolucion.cubo_s}
                      zona={zona}
                      marcas={marcasDe(s.estacion.id)}
                      consigna={estado.consigna}
                      hrefZoom={hrefSinZoom}
                      dominio={dominio(m)}
                      cursor="explorador"
                      sola={unaSola}
                    />
                  )),
            )}
            {medidas?.series.map((s) => (
              <GraficaMedida
                key={s.clave}
                id={`medida-${s.clave.replace(/[^a-z0-9]+/g, "-")}`}
                serie={s}
                fases={medidas.fases}
                visible={visible}
                zona={zona}
                cursor="explorador"
                hrefZoom={hrefSinZoom}
              />
            ))}
          </div>}
          {medidas && medidas.series.length === 0 ? (
            <p className="meta" data-sin-medidas>
              En este cultivo no hay ninguna medida apuntada.
            </p>
          ) : null}

          {estado.marcas && !enRejilla ? (
            <div className="marcas-explorador" id="marcas">
              <h3>Marcas del periodo</h3>
              {marcasJuntas.length === 0 ? (
                <p className="meta">
                  No hay anotaciones del diario, cambios de fase, traslados ni alertas en este tramo.
                </p>
              ) : (
                <>
                  <p className="meta">
                    Líneas verticales de las gráficas; al señalar una se lee su texto.
                    {datos.marcasOmitidas > 0
                      ? ` Hay ${datos.marcasOmitidas} más que no se dibujan para no tapar la gráfica: acerca un tramo para verlas.`
                      : ""}
                  </p>
                  <ul className="lista-marcas">
                    {marcasJuntas.map((m, i) => (
                      <li key={i} className={`marca-${m.tipo}`} data-marca={m.tipo}>
                        <time>{fechaHora(m.t, zona)}</time> · {m.texto}
                      </li>
                    ))}
                  </ul>
                </>
              )}
            </div>
          ) : null}

          <div className="exportar">
            <p>
              <a href={conRutaBase(`/graficas/exportar.csv?${consulta}`)} download>
                Descargar lo que se ve en CSV
              </a>{" "}
              (una fila por estación e instante, con {resolucion.nombre}{enRejilla ? "" : "; con «Minuto a minuto», lo más fino que cabe"}).{" "}
              {enRejilla
                ? null
                : "Cada gráfica se descarga además como imagen (PNG o SVG) con «Descargar la imagen», debajo de cada una. "}
              {variasCajas && !enRejilla ? (
                <>
                  Las cajas se distinguen por el trazo y el marcador de su línea, no solo por el color:{" "}
                  {series
                    .map((s) => {
                      const estilo = ESTILOS_SERIE[s.indice % ESTILOS_SERIE.length];
                      return `${s.estacion.nombre}, línea ${estilo.trazo} con ${estilo.marcador}`;
                    })
                    .join("; ")}
                  .
                </>
              ) : null}
            </p>
          </div>
        </Seccion>
      ) : datos.estaciones.length > 0 ? (
        <Seccion id="graficas" titulo="Gráficas" tituloSoloLector>
          <EstadoVacio motivo="filtro">No hay nada que enseñar con lo elegido.</EstadoVacio>
        </Seccion>
      ) : null}
    </>
  );
}

/** El id de una gráfica en la página: el de su serie, sin los dos puntos de `salida:<id>` (va en `id` y en `url(#…)`). */
function idDeGrafica(serie: IdSerie): string {
  return serie.replace(":", "-");
}

/** Lo que se está viendo, en una línea: el tipo, las cajas o el cultivo, las magnitudes y el periodo. */
function resumenDeLoQueSeVe(
  datos: Pick<DatosExplorador, "estado" | "estaciones">,
  cultivos: ReturnType<typeof listarCultivos>,
): string {
  const { estado } = datos;
  const quien =
    estado.cultivo !== null
      ? `el cultivo «${cultivos.find((c) => c.id === estado.cultivo)?.nombre ?? estado.cultivo}»`
      : estado.estaciones.length > MAX_ESTACIONES
        ? `${estado.estaciones.length} de ${datos.estaciones.length} cajas`
        : datos.estaciones
            .filter((e) => estado.estaciones.includes(e.id))
            .map((e) => e.nombre)
            .join(", ") || "ninguna estación";
  const periodo =
    estado.rango === "cultivo"
      ? "todo el cultivo"
      : estado.rango === "libre"
        ? `del ${estado.desde ?? "?"} al ${estado.hasta ?? "?"}`
        : RANGOS_HISTORICO[estado.rango].etiqueta.toLowerCase();
  const magnitudes =
    estado.tipo === "actividad" ? "" : ` · ${estado.magnitudes.map((m) => enMinuscula(magnitudDe(m).titulo)).join(", ")}`;
  return `${TIPOS_GRAFICA[estado.tipo]} · ${quien}${magnitudes} · ${periodo}`;
}

/**
 * Por qué se ven esas cajas si no se ha pedido ninguna y no caben todas: hay que decirlo, o
 * parecería que son las únicas.
 */
const TEXTO_ORIGEN: Partial<Record<OrigenCajas, string>> = {
  alertas: "Sin elegir cajas, se ven las que tienen alertas.",
  ultimas: "Sin elegir cajas ni alertas activas, se ven las últimas que elegiste en este navegador.",
  primeras: "Sin elegir cajas ni alertas activas, se ven las primeras de la lista.",
};

/** Lo que piden las casillas de cajas: cada una con su zona. */
function cajasElegibles(estaciones: DatosExplorador["estaciones"]) {
  return estaciones.map((e) => ({ id: e.id, nombre: e.nombre, zona: e.zona_id }));
}

/** El tipo admite más cajas que las superpuestas: las líneas pasan solas a «Comparar cajas». */
const llegaARejilla = (tipo: EstadoExplorador["tipo"]) => tipo === "lineas" || tipo === "cajas";

/**
 * Lo de arriba de la página, igual para todos los tipos de gráfica: la cabecera con lo
 * que se ve y el botón «Configurar», los avisos y, si está abierto, el panel con el formulario.
 */
function Cabecera({
  datos,
  disponibles,
  cultivos,
  parametros,
  guardadas,
}: {
  datos: Pick<DatosExplorador, "estado" | "estaciones" | "origen" | "salidas" | "avisos">;
  disponibles: SeriesDisponibles;
  cultivos: ReturnType<typeof listarCultivos>;
  parametros: Parametros;
  guardadas: GraficaGuardada[];
}) {
  const { estado } = datos;
  // En el panel van todas: el tipo se cambia ahí mismo.
  const reparto = repartirSeries([...IDS_MAGNITUD, ...datos.salidas.map(serieDeSalida)], estado.magnitudes, disponibles);
  const configurar = panelPedido(parametros) === "configurar" && datos.estaciones.length > 0;
  const zonas = listarZonas();
  const pedidas = leerEstado(parametros);
  // Lo que se guardaría ahora: lo pedido en la dirección (sin cajas marcadas siguen siendo las de
  // partida, no las que tocaron hoy), sin el acercamiento.
  const consultaGuardable = consultaExplorador(estadoParaGuardar(leerEstado(parametros)));
  const cabecera = ayudaDePagina({
    titulo: "Gráficas",
    ayuda: (
      <p className="ayuda-seccion" data-ayuda-seccion>
        Explora el histórico: varias estaciones a la vez o un cultivo entero, las magnitudes y el periodo que elijas
        con «Configurar». La dirección de la página guarda lo que ves: cópiala para compartirlo.
      </p>
    ),
  });

  return (
    <>
      <CabeceraSeccion
        junto={cabecera.junto}
        titulo="Gráficas"
        debajo={
          datos.estaciones.length > 0 ? (
            <>
              <p data-lo-que-se-ve>{resumenDeLoQueSeVe(datos, cultivos)}</p>
              {TEXTO_ORIGEN[datos.origen] ? (
                <p className="meta" data-origen-cajas={datos.origen}>
                  {TEXTO_ORIGEN[datos.origen]}
                </p>
              ) : null}
            </>
          ) : null
        }
        acciones={
          datos.estaciones.length > 0 ? (
            <EnlacePanel ruta="/graficas" parametros={parametros} panel="configurar" variante="primario">
              Configurar
            </EnlacePanel>
          ) : null
        }
      />

      {datos.estaciones.length > 0 && guardadas.length > 0 ? (
        <FilaGuardadas guardadas={guardadas} actual={consultaGuardable} />
      ) : null}

      {/* Las cajas pedidas en la dirección, para partir de ellas la próxima vez. */}
      {pedidas.estaciones.length > 0 && pedidas.cultivo === null ? (
        <RecordarDensidad densidad={cajasParaCookie(estado.estaciones)} cookie={COOKIE_CAJAS_GRAFICAS} duracion_s={DURACION_DENSIDAD_S} />
      ) : null}

      {datos.estaciones.length > 0 ? <AjustesRapidos datos={datos} disponibles={disponibles} cultivos={cultivos} zonas={zonas} /> : null}

      <Seccion id="intro" titulo="Sobre el explorador" tituloSoloLector ayuda={cabecera.ayuda}>
        {datos.avisos.map((a) => (
          <p key={a} className="error" role="alert">
            {a}
          </p>
        ))}

        {datos.estaciones.length === 0 ? (
          <EstadoVacio
            para="El explorador compara las medidas de varias cajas a la vez, en cualquier rango de fechas."
            accion={
              <BotonEnlace href="/estaciones">
                Dar de alta una estación
              </BotonEnlace>
            }
          >
            Todavía no hay ninguna estación dada de alta.
          </EstadoVacio>
        ) : null}
      </Seccion>

      {configurar ? (
        <PanelDerecho id="configurar" titulo="Configurar la gráfica" subtitulo="Qué se ve, el periodo y cómo" ruta="/graficas" parametros={parametros}>
          <form method="get" action={conRutaBase("/graficas")} className="formulario-explorador">
            <input type="hidden" name="r0" value={estado.rango ?? ""} />
            <input type="hidden" name="desde0" value={estado.desde ?? ""} />
            <input type="hidden" name="hasta0" value={estado.hasta ?? ""} />
            <fieldset>
              <legend>Tipo de gráfica</legend>
              <div className="opciones-explorador">
                {(Object.keys(TIPOS_GRAFICA) as (keyof typeof TIPOS_GRAFICA)[]).map((t) => (
                  <label key={t}>
                    <input type="radio" name="tipo" value={t} defaultChecked={estado.tipo === t} /> {TIPOS_GRAFICA[t]}
                  </label>
                ))}
              </div>
              <p className="meta">
                El mapa de calor y la distribución enseñan lo que una línea esconde: lo que se repite a la misma hora y
                cuánto tiempo pasa la caja en cada valor. Los hay de humedad, temperatura, CO₂ y déficit de presión de vapor.
                La actividad cuenta, por día, cuánto trabajó cada salida y el agua y la energía que gastó (estimadas).
              </p>
            </fieldset>

            <fieldset>
              <legend>Qué se ve</legend>
              <div role="group" aria-label="Estaciones">
                <ListaCajasElegibles
                  key={estado.estaciones.join(",")}
                  id="configurar-cajas"
                  cajas={cajasElegibles(datos.estaciones)}
                  zonas={zonas}
                  elegidas={estado.cultivo === null ? estado.estaciones : []}
                  maximo={maximoCajas("cajas")}
                  juntas={MAX_ESTACIONES}
                />
              </div>
              {datos.estaciones.length > MAX_ESTACIONES ? (
                <p className="meta">
                  En el mapa de calor, la distribución y la actividad, las {MAX_ESTACIONES} primeras de las marcadas.
                </p>
              ) : null}
              {cultivos.length > 0 ? (
                <label className="campo-cultivo">
                  O un cultivo, con sus estancias en cada caja{" "}
                  <select name="c" defaultValue={estado.cultivo ?? ""}>
                    <option value="">Ninguno: las estaciones marcadas</option>
                    {cultivos.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.nombre} ({c.estacion_nombre}
                        {c.fin === null ? ", en curso" : ""})
                      </option>
                    ))}
                  </select>
                </label>
              ) : null}
            </fieldset>

            <fieldset data-sin-actividad>
              <legend>Magnitudes</legend>
              <div className="opciones-explorador">
                {reparto.magnitudes.map((m) => (
                  <CasillaMagnitud key={m} id={m} marcada={estado.magnitudes.includes(m)} soloLineas={soloEnLineas(m)} />
                ))}
              </div>
              <p className="meta" data-solo-patrones>
                En el mapa de calor y la distribución, solo humedad, temperatura, CO₂ y déficit de presión de vapor.
              </p>
              {reparto.salidas.length > 0 ? (
                <div className="opciones-explorador" role="group" aria-label="Actividad de las salidas" data-lineas-y-cajas>
                  <span className="meta">Actividad de cada salida (parte del tiempo encendida):</span>
                  {/* Las de siempre y, detrás, las añadidas. */}
                  {reparto.salidas.map((m) => (
                    <CasillaMagnitud key={m} id={m} marcada={estado.magnitudes.includes(m)} corto />
                  ))}
                </div>
              ) : null}
              <MasMagnitudes
                sinDatos={reparto.sinDatos}
                soloLineas={soloEnLineas}
                grupo={(_, series) => (
                  <div className="opciones-explorador">
                    {series.map((m) => (
                      <CasillaMagnitud key={m} id={m} marcada={false} corto={esActividadDeSalida(m)} soloLineas={soloEnLineas(m)} />
                    ))}
                  </div>
                )}
              />
              {datos.salidas.length > 0 ? (
                <p className="meta" data-lineas-y-cajas>
                  Las salidas añadidas son las de las cajas que se ven ahora; una caja que no tiene esa salida deja su
                  línea vacía.
                </p>
              ) : null}
            </fieldset>

            <fieldset>
              <legend>Periodo</legend>
              <div className="opciones-explorador">
                {RANGOS_RAPIDOS.map((r) => (
                  <label key={r}>
                    <input type="radio" name="r" value={r} defaultChecked={estado.rango === r} /> {RANGOS_HISTORICO[r].etiqueta}
                  </label>
                ))}
                {cultivos.length > 0 ? (
                  <label>
                    <input type="radio" name="r" value="cultivo" defaultChecked={estado.rango === "cultivo"} /> Todo el
                    cultivo elegido
                  </label>
                ) : null}
              </div>
              <div className="opciones-explorador">
                <label>
                  <input type="radio" name="r" value="libre" defaultChecked={estado.rango === "libre"} /> Entre dos fechas:
                </label>
                <label>
                  desde <input type="date" name="desde" defaultValue={estado.desde ?? ""} data-fecha-libre />
                </label>
                <label>
                  hasta <input type="date" name="hasta" defaultValue={estado.hasta ?? ""} data-fecha-libre />
                </label>
                <MarcarLibreAlCambiarFecha />
              </div>
            </fieldset>

            <fieldset data-como-se-ve>
              <legend>Cómo se ve</legend>
              <div className="opciones-explorador" data-solo-lineas>
                <label>
                  <input type="radio" name="modo" value="juntas" defaultChecked={estado.modo === "juntas"} /> Todas las cajas
                  en la misma gráfica
                </label>
                <label>
                  <input type="radio" name="modo" value="separadas" defaultChecked={estado.modo === "separadas"} /> Una
                  gráfica por caja, con el mismo eje de tiempo
                </label>
              </div>
              <div className="opciones-explorador" data-lineas-y-cajas>
                <label data-solo-lineas>
                  <input type="checkbox" name="marcas" value="no" defaultChecked={!estado.marcas} /> Ocultar las marcas
                  (diario, fases, traslados y alertas)
                </label>
                <label>
                  <input type="checkbox" name="consigna" value="no" defaultChecked={!estado.consigna} /> Ocultar la consigna
                </label>
                {cultivos.length > 0 ? (
                  <label data-solo-lineas>
                    <input type="checkbox" name="medidas" value="si" defaultChecked={estado.medidas} /> Las medidas del cultivo
                    elegido (altura, peso…), debajo del clima
                  </label>
                ) : null}
                <label data-solo-lineas>
                  <input type="checkbox" name="detalle" value="si" defaultChecked={estado.detalle} /> Minuto a minuto: todas
                  las lecturas que caben, solo con líneas (sin la banda del mínimo al máximo)
                </label>
              </div>
              <div className="opciones-explorador" role="group" aria-label="Color del mapa de calor" data-solo-calor>
                <span className="meta">El mapa de calor se colorea por:</span>
                <label>
                  <input type="radio" name="color" value="valor" defaultChecked={estado.color === "valor"} /> el valor de cada
                  hora
                </label>
                <label>
                  <input type="radio" name="color" value="consigna" defaultChecked={estado.color === "consigna"} /> su
                  distancia a la consigna
                </label>
              </div>
            </fieldset>

            <p className="enviar-explorador" data-enviar-explorador>
              <Boton type="submit">Ver</Boton>
            </p>
          </form>
          <GestionGuardadas guardadas={guardadas} consulta={consultaGuardable} />
        </PanelDerecho>
      ) : null}
    </>
  );
}

/**
 * Las gráficas guardadas, bajo la cabecera: un enlace a cada una (la que se está viendo, marcada).
 * Sin ninguna guardada no sale nada y la página queda como siempre.
 */
function FilaGuardadas({ guardadas, actual }: { guardadas: GraficaGuardada[]; actual: string }) {
  return (
    <div className="graficas-guardadas" data-graficas-guardadas>
      <span className="meta" aria-hidden="true">
        Guardadas
      </span>
      <SelectorSegmentado
        etiqueta="Gráficas guardadas"
        actual={String(guardadas.find((g) => g.consulta === actual)?.id ?? "")}
        opciones={guardadas.map((g) => ({ id: String(g.id), texto: g.nombre, href: g.href, datos: { "data-guardada": g.nombre } }))}
      />
    </div>
  );
}

/**
 * En «Configurar»: guardar lo que se ve con un nombre y, de las ya guardadas, renombrar y borrar
 * (borrar, con el modal de confirmación: no hay papelera para esto). Son formularios aparte del de
 * «Ver», porque escriben (POST, con sesión) y guardan lo que se ve, no lo que se está eligiendo.
 */
function GestionGuardadas({ guardadas, consulta }: { guardadas: GraficaGuardada[]; consulta: string }) {
  return (
    <div className="gestion-guardadas" data-gestion-guardadas>
      <h3>Gráficas guardadas</h3>
      <form action={guardarGraficaActual} className="fila" data-guardar-grafica>
        <input type="hidden" name="consulta" value={consulta} />
        <label htmlFor="grafica-nombre">Guardar esta gráfica como</label>
        <input id="grafica-nombre" name="nombre" required maxLength={LARGO_NOMBRE_GRAFICA} placeholder="Por ejemplo, «Humedad de las dos cajas»" />
        <Boton type="submit" variante="secundario">
          Guardar esta gráfica
        </Boton>
      </form>
      <p className="meta">
        Guarda lo que se ve ahora (sin el tramo acercado); si has cambiado algo arriba, pulsa antes «Ver». Un periodo
        rápido queda relativo («7 días» son siempre los últimos siete) y uno entre dos fechas, con sus fechas.
      </p>
      {guardadas.length > 0 ? (
        <ul className="lista-guardadas">
          {guardadas.map((g) => {
            const objeto = `la gráfica «${g.nombre}»`;
            return (
              <li key={g.id} data-guardada-fila={g.nombre}>
                <Link href={g.href}>{g.nombre}</Link>
                <span className="fila hueco-2">
                  <Plegable resumen="Renombrar">
                    <form action={renombrarGraficaGuardada} className="fila">
                      <input type="hidden" name="grafica" value={g.id} />
                      <label className="solo-lector" htmlFor={`grafica-nombre-${g.id}`}>
                        Nombre nuevo de {objeto}
                      </label>
                      <input id={`grafica-nombre-${g.id}`} name="nombre" defaultValue={g.nombre} required maxLength={LARGO_NOMBRE_GRAFICA} />
                      <Boton type="submit" tamano="pequeno">
                        Guardar el nombre
                      </Boton>
                    </form>
                  </Plegable>
                  <BotonConfirmar
                    accion={borrarGraficaGuardada}
                    campos={{ grafica: g.id }}
                    objeto={objeto}
                    aviso="Se borra solo el acceso guardado: las lecturas no se tocan. No se puede deshacer."
                  />
                </span>
              </li>
            );
          })}
        </ul>
      ) : null}
    </div>
  );
}

/**
 * Lo que más se cambia, a un toque y sin abrir el panel: el tipo, el periodo, las cajas y las
 * magnitudes. Son enlaces (funcionan sin JavaScript) a la misma página con eso cambiado, y
 * quitan el acercamiento, que es de otro periodo. Lo demás sigue en «Configurar». En una
 * pantalla estrecha van plegados tras una línea: la cabecera ya dice lo que se ve.
 */
function AjustesRapidos({
  datos,
  disponibles,
  cultivos,
  zonas,
}: {
  datos: Pick<DatosExplorador, "estado" | "estaciones" | "origen" | "salidas">;
  disponibles: SeriesDisponibles;
  cultivos: ReturnType<typeof listarCultivos>;
  zonas: readonly Zona[];
}) {
  const { estado } = datos;
  const ir = (cambios: Partial<EstadoExplorador>) => enlaceExplorador(estado, { zoom: null, ...cambios });
  // Las cajas que se ven, ya resueltas.
  const vistas = estado.estaciones;
  /**
   * Las cajas al cambiar de tipo: las mismas si las ha elegido alguien y caben. Si no, ninguna, y
   * el tipo nuevo parte de las suyas (todas en «Comparar cajas»; al volver a líneas, las que
   * tienen alertas, no las seis primeras de treinta).
   */
  const cajasEnTipo = (t: EstadoExplorador["tipo"]) => {
    const deRejilla = t === "cajas" || estado.tipo === "cajas";
    return vistas.length > maximoCajas(t) || (deRejilla && t !== estado.tipo && datos.origen !== "elegidas") ? [] : vistas;
  };
  // Una caja o magnitud que no se puede quitar (la última) o poner (pasado el máximo) sale inactiva.
  const cambiarCaja = (id: number): string | null => {
    if (vistas.includes(id)) return vistas.length > 1 ? ir({ estaciones: vistas.filter((v) => v !== id) }) : null;
    return vistas.length < MAX_ESTACIONES ? ir({ estaciones: [...vistas, id] }) : null;
  };
  // En el mapa de calor y la distribución solo hay cuatro; la actividad no tiene magnitudes.
  // En líneas, además, la actividad de las salidas añadidas de las cajas que se ven.
  const posibles: readonly IdSerie[] =
    llegaARejilla(estado.tipo)
      ? [...IDS_MAGNITUD, ...datos.salidas.map(serieDeSalida)]
      : estado.tipo === "actividad"
        ? []
        : MAGNITUDES_PATRON;
  const puestas = estado.magnitudes.filter((m) => posibles.includes(m));
  const reparto = repartirSeries(posibles, puestas, disponibles);
  const cambiarMagnitud = (m: IdSerie): string | null => {
    if (puestas.includes(m)) return puestas.length > 1 ? ir({ magnitudes: puestas.filter((p) => p !== m) }) : null;
    return ir({ magnitudes: ordenarSeries([...puestas, m]) });
  };
  const selectorDeSeries = (etiqueta: string, series: readonly IdSerie[]) => (
    <SelectorSegmentado
      etiqueta={etiqueta}
      desplazar={false}
      elegidas={puestas}
      opciones={series.map((m) => ({ id: m, texto: nombreCortoSerie(m), href: cambiarMagnitud(m) }))}
    />
  );
  const rangoActual = estado.rango ?? (estado.cultivo !== null ? "cultivo" : "24h");
  const fila = (rotulo: string, selector: ReactNode) => (
    <div className="ajuste-rapido">
      <span className="meta rotulo-ajuste" aria-hidden="true">
        {rotulo}
      </span>
      {selector}
    </div>
  );
  return (
    <Plegable className="plegable-estrecho" resumen="Cambiar lo que se ve">
      <div className="ajustes-rapidos" role="group" aria-label="Ajustes rápidos" data-ajustes-rapidos>
        {fila(
          "Tipo",
          <SelectorSegmentado
            etiqueta="Tipo de gráfica"
            desplazar={false}
            actual={estado.tipo}
            opciones={(Object.keys(TIPOS_GRAFICA) as (keyof typeof TIPOS_GRAFICA)[]).map((t) => ({
              id: t,
              texto: TIPOS_GRAFICA_CORTOS[t],
              href: ir({ tipo: t, estaciones: cajasEnTipo(t) }),
            }))}
          />,
        )}
        {fila(
          "Periodo",
          <SelectorSegmentado
            etiqueta="Periodo"
            desplazar={false}
            actual={rangoActual}
            opciones={[
              ...RANGOS_RAPIDOS.map((r) => ({ id: r, texto: RANGOS_HISTORICO[r].etiqueta, href: ir({ rango: r }) })),
              ...(estado.cultivo !== null ? [{ id: "cultivo", texto: "Todo el cultivo", href: ir({ rango: "cultivo" }) }] : []),
              ...(estado.rango === "libre"
                ? [{ id: "libre", texto: `${estado.desde ?? "?"} → ${estado.hasta ?? "?"}`, href: ir({}) }]
                : []),
            ]}
          />,
        )}
        {estado.cultivo === null && datos.estaciones.length > 1 ? (
          fila(
            "Cajas",
            // Con las que caben a la vez, un botón por caja; con más, el desplegable por zonas.
            datos.estaciones.length <= MAX_ESTACIONES ? (
              <SelectorSegmentado
                etiqueta="Cajas que se ven"
                desplazar={false}
                elegidas={vistas.map(String)}
                opciones={datos.estaciones.map((e) => ({ id: String(e.id), texto: e.nombre, href: cambiarCaja(e.id) }))}
              />
            ) : (
              <DesplegableCajas
                ruta="/graficas"
                ocultos={ocultosSinCajas(estado)}
                cajas={cajasElegibles(datos.estaciones)}
                zonas={zonas}
                elegidas={vistas}
                maximo={maximoCajas(llegaARejilla(estado.tipo) ? "cajas" : estado.tipo)}
                juntas={estado.tipo === "lineas" ? MAX_ESTACIONES : null}
              />
            ),
          )
        ) : estado.cultivo !== null ? (
          <p className="meta ajuste-cultivo">
            Cultivo «{cultivos.find((c) => c.id === estado.cultivo)?.nombre ?? estado.cultivo}», con sus estancias en
            cada caja.{" "}
            <Link href={ir({ cultivo: null, rango: estado.rango === "cultivo" ? null : estado.rango })} scroll={false}>
              Ver las cajas
            </Link>
            {estado.tipo === "lineas" && (estado.medidas || tieneMedidas(estado.cultivo)) ? (
              <>
                {" · "}
                <Link href={ir({ medidas: !estado.medidas })} scroll={false} data-alternar-medidas>
                  {estado.medidas ? "Quitar sus medidas" : "Añadir sus medidas (altura, peso…)"}
                </Link>
              </>
            ) : null}
          </p>
        ) : null}
        {reparto.magnitudes.length > 0 ? fila("Magnitudes", selectorDeSeries("Magnitudes", reparto.magnitudes)) : null}
        {reparto.salidas.length > 0 ? fila("Salidas", selectorDeSeries("Actividad de las salidas", reparto.salidas)) : null}
        <MasMagnitudes className="ajuste-mas" sinDatos={reparto.sinDatos} grupo={selectorDeSeries} />
      </div>
    </Plegable>
  );
}

/** Lo que se ofrece para elegir: a la vista, lo que tiene datos o ya está puesto; el resto, por su motivo. */
interface RepartoSeries {
  magnitudes: IdSerie[];
  salidas: IdSerie[];
  sinDatos: { motivo: string; series: IdSerie[] }[];
}

function repartirSeries(posibles: readonly IdSerie[], puestas: readonly IdSerie[], { conDato, sinDato }: SeriesDisponibles): RepartoSeries {
  const aLaVista = posibles.filter((m) => puestas.includes(m) || conDato.includes(m));
  const porMotivo = new Map<string, IdSerie[]>();
  for (const { serie, motivo } of sinDato) {
    if (!posibles.includes(serie) || puestas.includes(serie)) continue;
    porMotivo.set(motivo, [...(porMotivo.get(motivo) ?? []), serie]);
  }
  return {
    magnitudes: aLaVista.filter((m) => !esActividadDeSalida(m)),
    salidas: aLaVista.filter(esActividadDeSalida),
    sinDatos: [...porMotivo].map(([motivo, series]) => ({ motivo, series })),
  };
}

/** Solo se dibuja en líneas y en «Comparar cajas». */
const soloEnLineas = (m: IdSerie) => !(MAGNITUDES_PATRON as readonly IdSerie[]).includes(m);

/** Las que no tienen datos en lo que se ve, plegadas y agrupadas por su motivo. Sin ninguna, nada. */
function MasMagnitudes({
  sinDatos,
  grupo,
  soloLineas,
  className,
}: {
  sinDatos: RepartoSeries["sinDatos"];
  /** Cómo se eligen las de un grupo: enlaces en los ajustes rápidos, casillas en el panel. */
  grupo: (motivo: string, series: readonly IdSerie[]) => ReactNode;
  /** En el panel: las que se esconden con un tipo que no las dibuja. */
  soloLineas?: (m: IdSerie) => boolean;
  className?: string;
}) {
  if (sinDatos.length === 0) return null;
  const escondible = (series: readonly IdSerie[]) => (soloLineas && series.every(soloLineas) ? "" : undefined);
  const todas = sinDatos.flatMap((g) => g.series);
  return (
    <Plegable className={className} resumen={`Más magnitudes (${todas.length} sin datos)`} data-mas-magnitudes data-lineas-y-cajas={escondible(todas)}>
      {sinDatos.map((g) => (
        <div key={g.motivo} className="grupo-sin-datos" data-lineas-y-cajas={escondible(g.series)}>
          <p className="meta motivo-sin-datos">{g.motivo}:</p>
          {grupo(g.motivo, g.series)}
        </div>
      ))}
    </Plegable>
  );
}

/**
 * Todo lo de la dirección menos las cajas y el acercamiento, como campos ocultos del desplegable.
 * Con `r0`, la página limpia la dirección al recibirlo (`e=1,2` en vez de `e=1&e=2`).
 */
function ocultosSinCajas(estado: EstadoExplorador): [string, string][] {
  return [
    ...new URLSearchParams(consultaExplorador(estado, { estaciones: [], zoom: null })),
    ["r0", estado.rango ?? ""],
    ["desde0", estado.desde ?? ""],
    ["hasta0", estado.hasta ?? ""],
  ];
}

/** El tipo de gráfica en una o dos palabras, para los ajustes rápidos. */
const TIPOS_GRAFICA_CORTOS: Record<keyof typeof TIPOS_GRAFICA, string> = {
  lineas: "Líneas",
  cajas: "Comparar cajas",
  calor: "Mapa de calor",
  distribucion: "Distribución",
  actividad: "Actividad",
};

function CasillaMagnitud({
  id,
  marcada,
  corto = false,
  soloLineas = false,
}: {
  id: IdSerie;
  marcada: boolean;
  corto?: boolean;
  /** Solo se dibuja en líneas y en «Comparar cajas»: el panel la esconde con otro tipo marcado (paginas/graficas.css). */
  soloLineas?: boolean;
}) {
  const { titulo, unidad } = magnitudDe(id);
  return (
    <label data-lineas-y-cajas={soloLineas ? "" : undefined}>
      <input type="checkbox" name="m" value={id} defaultChecked={marcada} />{" "}
      {corto ? nombreCortoSerie(id) : `${titulo} (${unidad})`}
    </label>
  );
}

/** Un botón de la barra que no se puede usar ahora: se ve, pero no es un enlace. */
