import type { Metadata } from "next";
import type { ReactNode } from "react";
import { redirect } from "next/navigation";
import { estacionConMagnitud } from "@/lib/co2-historico";
import { esClaveMagnitud } from "@/lib/magnitudes";
import { listarCultivos } from "@/lib/cultivos";
import {
  ESTILOS_SERIE,
  IDS_MAGNITUD,
  MAGNITUDES_DE_SALIDA,
  MAX_ESTACIONES,
  RANGOS_RAPIDOS,
  TIPOS_GRAFICA,
  acercar,
  alejar,
  consultaExplorador,
  desplazar,
  enlaceExplorador,
  leerEstado,
  magnitudDe,
  marcasSinRepetir,
  nombreCortoSerie,
  ordenarSeries,
  serieDeSalida,
  valoresEje,
  type EstadoExplorador,
  type IdSerie,
  type Parametros,
  type Ventana,
} from "@/lib/explorador";
import { MarcarLibreAlCambiarFecha } from "./marcar-libre";
import { cargarActividadExplorador } from "@/lib/actividad-datos";
import { cargarExplorador, type DatosExplorador } from "@/lib/explorador-datos";
import { fechaHora } from "@/lib/grafica";
import { RANGOS_HISTORICO } from "@/lib/historico";
import { MAGNITUDES_PATRON } from "@/lib/patrones";
import { cargarPatrones } from "@/lib/patrones-datos";
import { zonaHoraria } from "@/lib/zona-horaria";
import { CabeceraSeccion } from "../componentes/cabecera-seccion";
import { Seccion, EstadoVacio } from "../componentes/compartidos";
import { EnlacePanel, PanelDerecho, panelPedido } from "../componentes/panel-derecho";
import { GraficaExplorador } from "../componentes/grafica-explorador";
import { ExplicacionMicelio } from "../componentes/micelio";
import { SeccionActividad } from "./actividad";
import { SeccionPatrones, SinSensor } from "./patrones";
import { cargarVista } from "@/lib/vista-activa";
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
  if (leerEstado(parametros).tipo === "actividad") {
    const actividad = cargarActividadExplorador(parametros, { zona });
    return (
      <>
        <Cabecera datos={actividad} cultivos={cultivos} parametros={parametros} guardadas={guardadas} />
        {actividad.estaciones.length > 0 ? <SeccionActividad datos={actividad} zona={zona} /> : null}
      </>
    );
  }
  if (leerEstado(parametros).tipo !== "lineas") {
    const patrones = cargarPatrones(parametros, { zona });
    return (
      <>
        <Cabecera datos={patrones} cultivos={cultivos} parametros={parametros} guardadas={guardadas} />
        {patrones.estaciones.length > 0 ? <SeccionPatrones datos={patrones} zona={zona} /> : null}
      </>
    );
  }
  const datos = cargarExplorador(parametros, { zona });
  const { estado, rango, visible, resolucion, series } = datos;
  const acercado = estado.zoom !== null;
  const hrefSinZoom = enlaceExplorador(estado, { zoom: null });
  // El enlace de un paso del zoom, o ninguno (inactivo) si ese paso no se puede dar.
  const paso = (a: Ventana | null, activo: boolean) => (a && activo ? enlaceExplorador(estado, { zoom: a }) : null);
  const consulta = consultaExplorador(estado);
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
  const queCadaPunto = datos.extremos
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

  return (
    <>
      <Cabecera datos={datos} cultivos={cultivos} parametros={parametros} guardadas={guardadas} />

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
          <SelectorSegmentado
            etiqueta="Cómo se dibuja"
            desplazar={false}
            actual={estado.detalle ? "detalle" : "banda"}
            data-como-se-dibuja
            opciones={[
              { id: "banda", texto: "Media y banda", href: enlaceExplorador(estado, { detalle: false }) },
              { id: "detalle", texto: "Minuto a minuto", href: enlaceExplorador(estado, { detalle: true }) },
            ]}
          />
          <p className="meta">
            {acercado
              ? `Tramo acercado dentro del periodo elegido (del ${fechaHora(rango.desde_s, zona)} al ${fechaHora(rango.hasta_s, zona)}). `
              : ""}
            Cada punto: {queCadaPunto}.{" "}
            {datos.recortado
              ? "Las lecturas por minuto de parte de este tramo ya se han borrado (retención del histórico): se usan los resúmenes por hora. "
              : ""}
            Para acercar, arrastra sobre una gráfica el tramo que quieras ver, o usa los botones
            {datos.extremos ? "; de unas 5 horas para abajo se ve minuto a minuto" : ""}. Al leer una gráfica, las demás marcan el
            mismo instante. Horas en la zona {zona}.
          </p>
          {estado.magnitudes.includes("micelio") ? (
            <ExplicacionMicelio>
              Se calcula por hora: con puntos de menos de una hora, cada uno lleva el valor de su hora. Con varios
              cultivos en una caja, es la de la caja entera.
            </ExplicacionMicelio>
          ) : null}

          <SinSensor magnitudes={sinSensor} />

          <div className="graficas series-explorador" data-graficas="series">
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
          </div>

          {estado.marcas ? (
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
              (una fila por estación e instante, con {resolucion.nombre}; con «Minuto a minuto», lo más fino que cabe). Cada gráfica se descarga además como imagen
              (PNG o SVG) con «Descargar la imagen», debajo de cada una.{" "}
              {variasCajas ? (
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

/** «Humedad relativa» → «humedad relativa», pero «CO₂» y «VPD» se quedan como están. */
function enMinuscula(titulo: string): string {
  return /^\p{Lu}\p{Ll}/u.test(titulo) ? titulo[0].toLowerCase() + titulo.slice(1) : titulo;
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
 * Lo de arriba de la página, igual para los tres tipos de gráfica: la cabecera con lo
 * que se ve y el botón «Configurar», los avisos y, si está abierto, el panel con el formulario.
 */
function Cabecera({
  datos,
  cultivos,
  parametros,
  guardadas,
}: {
  datos: Pick<DatosExplorador, "estado" | "estaciones" | "salidas" | "avisos">;
  cultivos: ReturnType<typeof listarCultivos>;
  parametros: Parametros;
  guardadas: GraficaGuardada[];
}) {
  const { estado } = datos;
  const configurar = panelPedido(parametros) === "configurar" && datos.estaciones.length > 0;
  // Lo que se guardaría ahora: lo pedido en la dirección (sin cajas marcadas siguen siendo «todas»,
  // no las que tocaron hoy), sin el acercamiento.
  const consultaGuardable = consultaExplorador(estadoParaGuardar(leerEstado(parametros)));
  return (
    <>
      <CabeceraSeccion
        titulo="Gráficas"
        debajo={datos.estaciones.length > 0 ? <p data-lo-que-se-ve>{resumenDeLoQueSeVe(datos, cultivos)}</p> : null}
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

      {datos.estaciones.length > 0 ? <AjustesRapidos datos={datos} cultivos={cultivos} /> : null}

      <Seccion id="intro" titulo="Sobre el explorador" tituloSoloLector ayuda={<p className="ayuda-seccion" data-ayuda-seccion>
          Explora el histórico: varias estaciones a la vez o un cultivo entero, las magnitudes y el periodo que elijas
          con «Configurar». La dirección de la página guarda lo que ves: cópiala para compartirlo.
        </p>}>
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
              <div className="opciones-explorador" role="group" aria-label="Estaciones">
                {datos.estaciones.map((e) => (
                  <label key={e.id}>
                    <input
                      type="checkbox"
                      name="e"
                      value={e.id}
                      defaultChecked={estado.cultivo === null && estado.estaciones.includes(e.id)}
                    />{" "}
                    {e.nombre}
                  </label>
                ))}
              </div>
              {datos.estaciones.length > MAX_ESTACIONES ? (
                <p className="meta">Como mucho {MAX_ESTACIONES} estaciones a la vez.</p>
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
                {IDS_MAGNITUD.filter((m) => !MAGNITUDES_DE_SALIDA.includes(m)).map((m) => (
                  <CasillaMagnitud
                    key={m}
                    id={m}
                    marcada={estado.magnitudes.includes(m)}
                    soloLineas={!MAGNITUDES_PATRON.includes(m)}
                  />
                ))}
              </div>
              <p className="meta" data-solo-patrones>
                En el mapa de calor y la distribución, solo humedad, temperatura, CO₂ y déficit de presión de vapor.
              </p>
              <div className="opciones-explorador" role="group" aria-label="Actividad de las salidas" data-solo-lineas>
                <span className="meta">Actividad de cada salida (parte del tiempo encendida):</span>
                {/* Las cuatro de siempre y, detrás, las añadidas con dato de las cajas que se ven. */}
                {[...MAGNITUDES_DE_SALIDA, ...datos.salidas.map(serieDeSalida)].map((m) => (
                  <CasillaMagnitud key={m} id={m} marcada={estado.magnitudes.includes(m)} corto />
                ))}
              </div>
              {datos.salidas.length > 0 ? (
                <p className="meta" data-solo-lineas>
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
              <div className="opciones-explorador" data-solo-lineas>
                <label>
                  <input type="checkbox" name="marcas" value="no" defaultChecked={!estado.marcas} /> Ocultar las marcas
                  (diario, fases, traslados y alertas)
                </label>
                <label>
                  <input type="checkbox" name="consigna" value="no" defaultChecked={!estado.consigna} /> Ocultar la consigna
                </label>
                <label>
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
  cultivos,
}: {
  datos: Pick<DatosExplorador, "estado" | "estaciones" | "salidas">;
  cultivos: ReturnType<typeof listarCultivos>;
}) {
  const { estado } = datos;
  const ir = (cambios: Partial<EstadoExplorador>) => enlaceExplorador(estado, { zoom: null, ...cambios });
  // Las cajas que se ven: las pedidas o, sin ninguna, todas (como hace el explorador).
  const vistas = estado.estaciones.length > 0 ? estado.estaciones : datos.estaciones.slice(0, MAX_ESTACIONES).map((e) => e.id);
  // Una caja o magnitud que no se puede quitar (la última) o poner (pasado el máximo) sale inactiva.
  const cambiarCaja = (id: number): string | null => {
    if (vistas.includes(id)) return vistas.length > 1 ? ir({ estaciones: vistas.filter((v) => v !== id) }) : null;
    return vistas.length < MAX_ESTACIONES ? ir({ estaciones: [...vistas, id] }) : null;
  };
  // En el mapa de calor y la distribución solo hay cuatro; la actividad no tiene magnitudes.
  // En líneas, además, la actividad de las salidas añadidas de las cajas que se ven.
  const posibles: readonly IdSerie[] =
    estado.tipo === "lineas"
      ? [...IDS_MAGNITUD, ...datos.salidas.map(serieDeSalida)]
      : estado.tipo === "actividad"
        ? []
        : MAGNITUDES_PATRON;
  const puestas = estado.magnitudes.filter((m) => posibles.includes(m));
  const cambiarMagnitud = (m: IdSerie): string | null => {
    if (puestas.includes(m)) return puestas.length > 1 ? ir({ magnitudes: puestas.filter((p) => p !== m) }) : null;
    return ir({ magnitudes: ordenarSeries([...puestas, m]) });
  };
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
              href: ir({ tipo: t }),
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
            <SelectorSegmentado
              etiqueta="Cajas que se ven"
              desplazar={false}
              elegidas={vistas.map(String)}
              opciones={datos.estaciones.map((e) => ({ id: String(e.id), texto: e.nombre, href: cambiarCaja(e.id) }))}
            />,
          )
        ) : estado.cultivo !== null ? (
          <p className="meta ajuste-cultivo">
            Cultivo «{cultivos.find((c) => c.id === estado.cultivo)?.nombre ?? estado.cultivo}», con sus estancias en
            cada caja.{" "}
            <Link href={ir({ cultivo: null, rango: estado.rango === "cultivo" ? null : estado.rango })} scroll={false}>
              Ver las cajas
            </Link>
          </p>
        ) : null}
        {posibles.length > 0
          ? fila(
              "Magnitudes",
              <SelectorSegmentado
                etiqueta="Magnitudes"
                desplazar={false}
                elegidas={puestas}
                opciones={posibles.map((m) => ({ id: m, texto: nombreCortoSerie(m), href: cambiarMagnitud(m) }))}
              />,
            )
          : null}
      </div>
    </Plegable>
  );
}

/** El tipo de gráfica en una o dos palabras, para los ajustes rápidos. */
const TIPOS_GRAFICA_CORTOS: Record<keyof typeof TIPOS_GRAFICA, string> = {
  lineas: "Líneas",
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
  /** Solo se dibuja en líneas: el panel la esconde con otro tipo marcado (paginas/graficas.css). */
  soloLineas?: boolean;
}) {
  const { titulo, unidad } = magnitudDe(id);
  return (
    <label data-solo-lineas={soloLineas ? "" : undefined}>
      <input type="checkbox" name="m" value={id} defaultChecked={marcada} />{" "}
      {corto ? nombreCortoSerie(id) : `${titulo} (${unidad})`}
    </label>
  );
}

/** Un botón de la barra que no se puede usar ahora: se ve, pero no es un enlace. */
