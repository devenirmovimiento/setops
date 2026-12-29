// Gráfica de histórico en SVG, generada en el servidor (sin librerías) con `MarcoGrafica` y
// sus primitivas. Encima, la capa cliente común (lectura-grafica.tsx) da la hora y el valor
// del punto bajo el puntero o el teclado; sin JavaScript la gráfica es la misma. Dibuja la serie medida y, superpuesta, la consigna: una banda
// objetivo ± banda (humedad y temperatura) o una línea de máximo (CO₂). Debajo, una
// franja por cada actuador que actúa sobre esa magnitud, con la fracción de cada cubo
// en que estuvo encendido (altura de la barra), y un resumen en texto. Para quien no ve
// la gráfica: mínimo, máximo, media y último valor del rango en texto, y una tabla
// desplegable con la media de cada hora. Además de un campo del histórico, puede dibujar
// una serie ya calculada (el VPD, src/lib/psicrometria.ts), y la consigna puede faltar.
// Puede llevar una segunda serie (la temperatura del sustrato junto a la del aire), con
// otro trazo y una leyenda en texto: solo se dibuja si tiene algún dato en el periodo. Los cambios de fase, las cosechas, las incidencias del diario
// de cultivo y las alertas van como líneas verticales, también listadas en texto; igual los reinicios de
// la placa en la gráfica de su señal WiFi (bloque «Salud» de /placas/<id>).

import { sufijoUnidad } from "@/lib/magnitudes";
import {
  ALTO_ESTRECHO,
  ALTO_GRAFICA,
  ALTO_PANORAMICO,
  ANCHO_ESTRECHO,
  ANCHO_PANORAMICO,
  MARGENES,
  aclararMarcas,
  cifra,
  escalaVertical,
  escalaX,
  escalaY,
  etiquetaX,
  fechaHora,
  geometria,
  juntarAlertas,
  marcasX,
  porcentajeActividad,
  posicionarMarcas,
  redondear,
  resumenActividad,
  resumenSerie,
  serieFueraDeConsigna,
  tramos,
  tramosActividad,
  valoresPorHora,
  type Geometria,
  type MarcaGrafica,
  type PuntoLectura,
  type PuntoSerie,
} from "@/lib/grafica";
import { puntoMaximo } from "@/lib/explorador";
import type { PuntoHistorico } from "@/lib/historico";
import type { ColumnaConsigna, ColumnaMaximo, ColumnaMedida, ColumnaRegulada } from "@/lib/magnitudes";
import { MarcoGrafica } from "./marco-grafica";
import {
  BandaConsigna,
  EjeX,
  EjeY,
  ALTO_FRANJA,
  FranjasActuador,
  Leyenda,
  MarcasVerticales,
  MuestraTrazo,
  SerieLinea,
  SinDatos,
  TablaGrafica,
  type PuntoConsigna,
} from "./primitivas-grafica";
import { Explicacion } from "./compartidos";

export type Consigna =
  /** `maximo`: el que ventila, aparte de la banda (humedad y temperatura). */
  | { tipo: "banda"; objetivo: ColumnaConsigna; banda: ColumnaConsigna; maximo?: ColumnaMaximo }
  | { tipo: "maximo"; maximo: ColumnaConsigna }
  /** Magnitud sin consigna propia (el VPD): solo la serie. */
  | { tipo: "ninguna" };

type CampoActividad = "atomizador_a_on" | "atomizador_b_on" | "ventilador_on" | "calentador_on";

/**
 * Actuador cuya actividad se dibuja en una franja bajo la gráfica: una de las cuatro de
 * siempre por su `campo`, o una salida añadida por su id (`salida`, de `PuntoHistorico.salidas`).
 */
export interface ActuadorFranja {
  campo?: CampoActividad;
  salida?: string;
  /** Nombre completo, para el rótulo de la franja y el resumen: «Atomizador A». */
  nombre: string;
  /** Verbo en pasado: «ha nebulizado». */
  verbo: string;
}

/**
 * Qué se dibuja: un campo del histórico, o una serie ya calculada con un `id` propio (para
 * el id del resumen en texto, que tiene que ser único en la página).
 */
type Datos = { campo: ColumnaRegulada; serie?: never; id?: never } | { campo?: never; serie: PuntoSerie[]; id: string };

type Props = Datos & {
  titulo: string;
  unidad: string;
  decimales: number;
  /** Rango mínimo del eje Y, para que el ruido no parezca una montaña. */
  minimoRango: number;
  consigna: Consigna;
  puntos: PuntoHistorico[];
  desde_s: number;
  hasta_s: number;
  cubo_s: number;
  /** Clase de color: `hr`, `co2` o `temp`. */
  tono: string;
  /** Zona horaria IANA de las horas del eje X (`zonaHoraria()`). */
  zona: string;
  /**
   * Actuadores instalados cuya actividad se muestra debajo. Los que no tienen ningún dato
   * en el periodo (filas antiguas, o no instalado entonces) no tienen franja.
   */
  actuadores?: ActuadorFranja[];
  /** Marcas verticales: fases, cosechas e incidencias del diario, alertas, reinicios. */
  marcas?: MarcaGrafica[];
  /** De dónde salen las marcas, para el texto alternativo. Por defecto, «Diario». */
  tituloMarcas?: string;
  /** No lista las marcas bajo la gráfica (siguen las líneas, el texto alternativo y la lectura): para cuando varias gráficas comparten marcas y se listan una vez aparte. */
  sinListaMarcas?: boolean;
  /** Frase que explica la magnitud, bajo el título. */
  nota?: string;
  /**
   * Segunda serie, en la misma escala: `campo` del histórico, su nombre para la leyenda
   * («Sustrato») y el de la serie principal («Aire»). Sin ningún dato en el periodo (la
   * caja no lleva esa sonda) no sale ni la línea ni la leyenda.
   */
  segunda?: { campo: Exclude<ColumnaMedida, ColumnaRegulada>; nombre: string; nombrePrincipal: string };
  /** Va sola en su sección: en una pantalla ancha llena la fila con un dibujo panorámico. */
  sola?: boolean;
  /** Grupo del cursor compartido: las gráficas apiladas de la sección marcan el mismo instante. */
  cursor?: string;
};

/** Solo los puntos con dato. */
function conValor(serie: PuntoSerie[]): PuntoSerie[] {
  return serie.filter((p) => p.v !== null && Number.isFinite(p.v));
}

export function Grafica(props: Props) {
  const { titulo, unidad, decimales, minimoRango, consigna, puntos, desde_s, hasta_s, cubo_s, tono, zona } = props;
  const actuadores = props.actuadores ?? [];
  const valor = (p: PuntoHistorico, k: keyof PuntoHistorico) => p[k] as number | null;
  const fmt = cifra;

  const campo = props.campo;
  const serie: PuntoSerie[] = campo !== undefined ? puntos.map((p) => ({ t: p.t, v: valor(p, campo) })) : props.serie;
  const limites: PuntoConsigna[] = puntos.map((p) => {
    if (consigna.tipo === "ninguna") return { t: p.t, v: null, arriba: 0, abajo: 0 };
    if (consigna.tipo === "banda") {
      const o = valor(p, consigna.objetivo);
      const b = valor(p, consigna.banda);
      return o === null || b === null ? { t: p.t, v: null, arriba: 0, abajo: 0 } : { t: p.t, v: o, arriba: o + b, abajo: o - b };
    }
    const m = valor(p, consigna.maximo);
    return { t: p.t, v: m, arriba: m ?? 0, abajo: m ?? 0 };
  });

  // El máximo que ventila (humedad y temperatura), aparte de la banda.
  const campoMaximo = consigna.tipo === "banda" ? consigna.maximo : undefined;
  const maximos: PuntoConsigna[] = campoMaximo ? puntos.map((p) => puntoMaximo(p, campoMaximo)) : [];
  const conMaximo = maximos.some((m) => m.v !== null);

  const serieSegunda: PuntoSerie[] = props.segunda
    ? puntos.map((p) => ({ t: p.t, v: valor(p, props.segunda!.campo) }))
    : [];
  const resumenSegunda = resumenSerie(serieSegunda);
  const segunda = props.segunda && resumenSegunda ? props.segunda : null;

  const huecoMax = cubo_s * 3;
  const tramosSegunda = segunda ? tramos(serieSegunda, huecoMax) : [];
  const tramosSerie = tramos(serie, huecoMax);
  const tramosConsigna = tramos(limites, huecoMax);
  const tramosMaximo = tramos(maximos, huecoMax);
  // Los ratos fuera de consigna, en un segundo trazo encima de la serie (solo con `campo`: la
  // serie va punto a punto con sus límites).
  const tramosFuera =
    campo !== undefined && consigna.tipo !== "ninguna" ? tramos(serieFueraDeConsigna(serie, limites, consigna.tipo), huecoMax).filter((t) => t.length > 1) : [];
  const conDatos = tramosSerie.length > 0;

  const valores = [
    ...serie.flatMap((p) => (p.v === null ? [] : [p.v])),
    ...(segunda ? serieSegunda.flatMap((p) => (p.v === null ? [] : [p.v])) : []),
    ...limites.flatMap((l) => (l.v === null ? [] : [l.arriba, l.abajo])),
    ...maximos.flatMap((m) => (m.v === null ? [] : [m.v])),
  ];
  const y = escalaY(valores, minimoRango);

  // Franjas de actividad: solo de los actuadores con algún dato en el periodo.
  const franjas = actuadores.flatMap((a) => {
    const fracciones = puntos.map((p) => ({
      t: p.t,
      f: a.campo !== undefined ? valor(p, a.campo) : (p.salidas?.[a.salida ?? ""] ?? null),
    }));
    const resumen = resumenActividad(fracciones, cubo_s);
    if (resumen.fraccion === null) return [];
    const texto =
      `${a.nombre}: ${a.verbo} el ${porcentajeActividad(resumen.fraccion)} del tiempo` +
      (resumen.ciclos === null ? "" : `; ${resumen.ciclos} ${resumen.ciclos === 1 ? "ciclo" : "ciclos"}`);
    return [{ clave: (a.campo ?? a.salida)!, nombre: a.nombre, tramos: tramosActividad(fracciones, cubo_s), texto }];
  });
  // Las franjas van entre el área de la gráfica y las etiquetas del eje X: agrandan el margen de abajo.
  const altoFranjas = franjas.length * ALTO_FRANJA;
  const margenes = { aba: MARGENES.aba + altoFranjas };
  const geo = geometria({ alto: ALTO_GRAFICA + altoFranjas, margenes });
  // La del móvil: más estrecha y más alta (MarcoGrafica enseña una u otra).
  const geoEstrecha = geometria({ ancho: ANCHO_ESTRECHO, alto: ALTO_ESTRECHO + altoFranjas, margenes });
  // La de una gráfica sola en una pantalla ancha.
  const geoPanoramica = geometria({ ancho: ANCHO_PANORAMICO, alto: ALTO_PANORAMICO + altoFranjas, margenes });

  const ultimo = [...serie].reverse().find((p) => p.v !== null);
  const resumen = resumenSerie(serie);
  const porHora = valoresPorHora(serie, zona);
  const porHoraSegunda = new Map(segunda ? valoresPorHora(serieSegunda, zona).map((f) => [f.t, f.media]) : []);
  const descripcionSegunda = segunda
    ? `, con ${segunda.nombrePrincipal.toLowerCase()} en línea continua y ${segunda.nombre.toLowerCase()} en línea de raya y punto`
    : "";
  const idResumen = `resumen-${campo ?? props.id}`;
  const conUnidad = (v: number) => `${fmt(v, decimales)}${sufijoUnidad(unidad)}`;
  const frase = (r: typeof resumen) =>
    r
      ? `En el periodo: mínimo ${conUnidad(r.minimo)}, máximo ${conUnidad(r.maximo)}, ` +
        `media ${conUnidad(r.media)}, último ${conUnidad(r.ultimo)}.`
      : "Sin datos en este periodo.";
  // Un solo texto: con dos series, cada frase dice de cuál habla.
  const textoResumen = segunda
    ? `${segunda.nombrePrincipal}. ${frase(resumen)} ${segunda.nombre}. ${frase(resumenSegunda)}`
    : frase(resumen);
  const conHora = hasta_s - desde_s <= 2 * 86_400;
  const descripcionConsigna =
    consigna.tipo === "banda" ? ` con banda de consigna${conMaximo ? " y el máximo que ventila" : ""}` : consigna.tipo === "maximo" ? " con máximo de consigna" : "";

  const etiquetaFranjas = franjas.length ? `. Actividad: ${franjas.map((f) => f.texto).join(". ")}` : "";
  const marcasEn = (g: Geometria) =>
    posicionarMarcas(props.marcas ?? [], desde_s, hasta_s, g.x0, g.anchoArea).map((m) => ({
      ...m,
      texto: `${m.etiqueta}, ${fechaHora(m.t, zona)}`,
    }));
  const marcas = marcasEn(geo);
  const etiquetaMarcas = marcas.length ? `. ${props.tituloMarcas ?? "Diario"}: ${marcas.map((m) => m.texto).join(". ")}` : "";

  // Lo que se lee con el puntero o el teclado: un punto por cubo con dato, con el valor de
  // cada serie (lo que viaja al navegador).
  const principal = new Map(conValor(serie).map((p) => [p.t, p.v as number]));
  const deSegunda = new Map(segunda ? conValor(serieSegunda).map((p) => [p.t, p.v as number]) : []);
  const instantes = [...new Set([...principal.keys(), ...deSegunda.keys()])].sort((a, b) => a - b);
  const ticks = marcasX(desde_s, hasta_s, zona);

  // El dibujo y su lectura en una geometría: la ancha, la estrecha del móvil o la panorámica.
  const dibujar = (g: Geometria, estrecha: boolean) => {
    const px = escalaX(g, desde_s, hasta_s);
    const py = escalaVertical(g, y.min, y.max);
    // Cada punto representa su cubo: se dibuja en el centro.
    const xc = (t: number) => px(Math.min(hasta_s, t + cubo_s / 2));
    // Las alertas pegadas, en una marca con su número; la lista de debajo las lleva todas.
    const marcasG = juntarAlertas(posicionarMarcas(props.marcas ?? [], desde_s, hasta_s, g.x0, g.anchoArea).map((m) => ({ ...m, texto: m.etiqueta })), zona).map(
      (m) => (m.cuantas > 1 ? m : { ...m, texto: `${m.texto}, ${fechaHora(m.t, zona)}` }),
    );
    const lectura: PuntoLectura[] = instantes.map((t) => {
      const v = principal.get(t);
      const s = deSegunda.get(t);
      const valores = [
        v === undefined ? null : { texto: segunda ? `${segunda.nombrePrincipal} ${conUnidad(v)}` : conUnidad(v), y: redondear(py(v)) },
        s === undefined || !segunda ? null : { texto: `${segunda.nombre} ${conUnidad(s)}`, y: redondear(py(s)), clase: "punto-lectura-segunda" },
      ].filter((x) => x !== null);
      return { x: redondear(xc(t)), titulo: fechaHora(t, zona), valores };
    });
    return {
      lectura: {
        puntos: lectura,
        distanciaMax: (cubo_s / (hasta_s - desde_s)) * g.anchoArea,
        marcas: marcasG.map((m) => ({ x: redondear(m.x), texto: m.texto })),
      },
      nodo: (
        <>
          <EjeY geo={g} marcas={y.marcas} y={py} />
          <EjeX geo={g} marcas={(estrecha ? aclararMarcas(ticks, 4) : ticks).map((t) => ({ v: t, texto: etiquetaX(t, conHora, zona) }))} x={px} />
          <BandaConsigna tramos={tramosConsigna} tipo={consigna.tipo} cubo_s={cubo_s} hasta_s={hasta_s} x={px} y={py} />
          <BandaConsigna tramos={tramosMaximo} tipo="maximo" cubo_s={cubo_s} hasta_s={hasta_s} x={px} y={py} />
          <SerieLinea tramos={tramosSerie} x={xc} y={py} className="serie" datos={{ "data-serie": "principal" }} />
          <SerieLinea tramos={tramosSegunda} x={xc} y={py} className="serie serie-segunda" datos={{ "data-serie": "segunda" }} />
          {tramosFuera.length > 0 ? <SerieLinea tramos={tramosFuera} x={xc} y={py} className="serie serie-fuera" datos={{ "data-serie": "fuera" }} /> : null}
          <MarcasVerticales geo={g} marcas={marcasG} />
          <FranjasActuador geo={g} franjas={franjas} x={px} desde_s={desde_s} hasta_s={hasta_s} />
          {!conDatos && !segunda ? <SinDatos geo={g} /> : null}
        </>
      ),
    };
  };
  const ancha = dibujar(geo, false);
  const estrecha = dibujar(geoEstrecha, true);
  const panoramica = props.sola ? dibujar(geoPanoramica, false) : null;

  return (
    <MarcoGrafica
      className={tono}
      data-grafica-lineas={tono}
      titulo={titulo}
      meta={ultimo ? `último promedio ${fmt(ultimo.v as number, decimales)}${sufijoUnidad(unidad)}` : null}
      antes={
        props.nota ? (
          <Explicacion resumen="Qué es">
            <p className="meta nota-grafica">{props.nota}</p>
          </Explicacion>
        ) : null
      }
      geo={geo}
      svg={{
        "aria-describedby": idResumen,
        "aria-label":
          (conDatos || segunda
            ? `${titulo}: histórico${descripcionConsigna}${descripcionSegunda}`
            : `${titulo}: sin datos en este periodo`) +
          (tramosFuera.length > 0 ? ", con los ratos fuera de consigna resaltados" : "") +
          etiquetaFranjas +
          etiquetaMarcas,
      }}
      lectura={{
        ...ancha.lectura,
        nombre: `Leer los valores de ${titulo}`,
        inicio: "ultimo",
        cursor: props.cursor ? { grupo: props.cursor, desde_s, hasta_s } : undefined,
      }}
      estrecha={{ geo: geoEstrecha, lectura: estrecha.lectura, children: estrecha.nodo }}
      panoramica={panoramica && { geo: geoPanoramica, lectura: panoramica.lectura, children: panoramica.nodo }}
      despues={
        <>
          {segunda ? (
            <Leyenda
              className="leyenda-series"
              data-leyenda-series
              entradas={[
                { clave: "principal", muestra: <MuestraTrazo className="serie" />, texto: `${segunda.nombrePrincipal} (línea continua)` },
                { clave: "segunda", muestra: <MuestraTrazo className="serie serie-segunda" />, texto: `${segunda.nombre} (raya y punto)` },
              ]}
            />
          ) : null}
          {/* El mínimo, el máximo, la media y el último, y lo que trabajó cada salida: su texto
              alternativo (aria-describedby), tras un «?» en las vistas que pliegan las explicaciones.
              Sin nada que contar, «Sin datos» a la vista: no hay cifras que plegar. */}
          {!conDatos && !segunda && franjas.length === 0 ? (
            <p className="resumen-serie" id={idResumen}>
              {textoResumen}
            </p>
          ) : (
            <Explicacion resumen="En cifras">
              <p className="resumen-serie" id={idResumen}>
                {textoResumen}
              </p>
              {franjas.length ? (
                <ul className="resumen-actividad">
                  {franjas.map((f) => (
                    <li key={f.clave}>{f.texto}</li>
                  ))}
                </ul>
              ) : null}
            </Explicacion>
          )}
          {marcas.length && !props.sinListaMarcas ? (
            <ul className="resumen-actividad resumen-marcas">
              {marcas.map((m, i) => (
                <li key={i} className={`marca-${m.tipo}`}>
                  {m.texto}
                </li>
              ))}
            </ul>
          ) : null}
        </>
      }
      tabla={
        porHora.length ? (
          <TablaGrafica
            resumen="Ver los datos en una tabla (media de cada hora)"
            etiqueta={`Tabla de ${titulo}`}
            caption={
              <>
                {titulo}: media de cada hora{unidad ? `, en ${unidad}` : ""}. Horas en la zona {zona}.
              </>
            }
            columnas={[
              "Hora",
              `${segunda ? segunda.nombrePrincipal : titulo}${unidad ? ` (${unidad})` : ""}`,
              ...(segunda ? [`${segunda.nombre}${unidad ? ` (${unidad})` : ""}`] : []),
            ]}
            filas={porHora.map((f) => {
              const s = porHoraSegunda.get(f.t) ?? null;
              return {
                clave: f.t,
                cabecera: fechaHora(f.t, zona),
                celdas: [
                  f.media === null ? "sin dato" : fmt(f.media, decimales),
                  ...(segunda ? [s === null ? "sin dato" : fmt(s, decimales)] : []),
                ],
              };
            })}
          />
        ) : null
      }
    >
      {ancha.nodo}
    </MarcoGrafica>
  );
}
