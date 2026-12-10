// Distribución de una magnitud (tipo «distribucion» del explorador, /graficas): un histograma
// en SVG generado en el servidor con `MarcoGrafica` y sus primitivas, como las demás gráficas. Cada barra es la parte del tiempo
// que la magnitud pasó en ese intervalo; de fondo, la franja de la consigna (o la línea de su
// máximo), y encima la mediana y los percentiles 5 y 95, cada uno con su rótulo. Los
// intervalos y la altura vienen de fuera para que los histogramas de varias cajas, o de las
// fases de un cultivo, se comparen barra a barra. Debajo, las cifras en una frase y la tabla
// con el porcentaje de cada intervalo.

import { MAGNITUDES, type IdMagnitud } from "@/lib/explorador";
import {
  bordeIntervalo,
  formatoNumero,
  textoDistribucion,
  textoFranja,
  textoPorcentaje,
  type Distribucion,
  type FranjaConsigna,
  type Intervalos,
} from "@/lib/patrones";
import { ALTO_ESTRECHO, ANCHO_ESTRECHO, escalaVertical, escalaX, geometria, redondear, type Geometria, type PuntoLectura } from "@/lib/grafica";
import { MarcoGrafica } from "./marco-grafica";
import { Barras, EjeX, EjeY, LineaBase, SinDatos, TablaGrafica } from "./primitivas-grafica";

interface Props {
  /** Único en la página: va en los `id` del resumen. */
  id: string;
  titulo: string;
  magnitud: IdMagnitud;
  cifras: Distribucion;
  /** Porcentaje del tiempo en cada intervalo. */
  barras: number[];
  intervalos: Intervalos | null;
  /** Lo más alto del eje (la barra mayor de los histogramas que se comparan). */
  barraMaxima: number;
  /** La consigna que se marca: la que más tiempo estuvo puesta. */
  franja: FranjaConsigna | null;
  variasConsignas?: boolean;
  /** Parte del periodo sale de medias horarias (la retención borró sus minutos). */
  recortado?: boolean;
}

/** Arriba, sitio para los rótulos de la mediana y los percentiles; abajo, para los valores. */
const MARGENES_DISTRIBUCION = { arr: 30, aba: 28 };

/** Clase de tono de cada magnitud (las de `.grafica.hr`… en estilos/componentes/graficas.css). */
const TONO: Partial<Record<IdMagnitud, string>> = { humedad: "hr", temperatura: "temp", co2: "co2", vpd: "vpd" };

/** Techo redondo para el eje de porcentajes. */
function techo(pct: number): number {
  for (const t of [1, 2, 5, 10, 20, 25, 40, 50, 75, 100]) if (pct <= t) return t;
  return 100;
}

export function GraficaDistribucion(props: Props) {
  const { id, titulo, magnitud, cifras, barras, intervalos, franja } = props;
  const mag = MAGNITUDES[magnitud];
  const conDatos = cifras.minutos > 0 && intervalos !== null;
  const idResumen = `resumen-${id}`;
  const geo = geometria({ margenes: MARGENES_DISTRIBUCION });
  // La del móvil: más estrecha y más alta (MarcoGrafica enseña una u otra).
  const geoEstrecha = geometria({ ancho: ANCHO_ESTRECHO, alto: ALTO_ESTRECHO, margenes: MARGENES_DISTRIBUCION });
  const yMax = techo(Math.max(props.barraMaxima, ...barras, 0.1));
  const n = intervalos?.n ?? 1;
  const desde = intervalos?.desde ?? 0;
  const hasta = intervalos ? bordeIntervalo(intervalos, n) : 1;
  const num = (v: number) => formatoNumero(v, mag.decimales);
  const rotulos: { v: number; texto: string; clase: string }[] = conDatos
    ? [
        { v: cifras.p5!, texto: "P5", clase: "linea-percentil" },
        { v: cifras.mediana!, texto: "mediana", clase: "linea-mediana" },
        { v: cifras.p95!, texto: "P95", clase: "linea-percentil" },
      ]
    : [];
  const descripcionConsigna = franja ? (franja.tipo === "banda" ? ", con la franja de la consigna" : ", con el máximo de la consigna") : "";
  const intervalo = (i: number) => `de ${num(bordeIntervalo(intervalos!, i))} a ${num(bordeIntervalo(intervalos!, i + 1))}`;

  // El dibujo y su lectura en una geometría: la ancha o la estrecha del móvil.
  const dibujar = (geo: Geometria, estrecha: boolean) => {
    const enX = escalaX(geo, desde, hasta);
    const px = (v: number) => enX(Math.min(Math.max(v, desde), hasta));
    const enY = escalaVertical(geo, 0, yMax);
    const py = (pct: number) => enY(Math.min(pct, yMax));
    const anchoBarra = geo.anchoArea / n;
    // Como mucho unas ocho etiquetas en el eje X (cuatro en la estrecha).
    const cada = Math.max(1, Math.ceil(n / (estrecha ? 4 : 8)));
    // El del percentil 5 va hacia la izquierda y el del 95 hacia la derecha, salvo que no quepan.
    const ancla = (i: number, x: number) =>
      i === 1 ? "middle" : i === 0 ? (x < geo.x0 + 70 ? "start" : "end") : x > geo.x1 - 70 ? "end" : "start";

    // Lo que se lee con el puntero o el teclado: un punto por intervalo, en el centro de su barra.
    const lectura: PuntoLectura[] = conDatos
      ? barras.map((pct, i) => ({
          x: redondear(px(bordeIntervalo(intervalos, i)) + anchoBarra / 2),
          titulo: `${intervalo(i)} ${mag.unidad}`,
          valores: [{ texto: `${textoPorcentaje(pct)} del tiempo`, y: redondear(py(pct)) }],
        }))
      : [];
    return {
      lectura: { puntos: lectura, distanciaMax: anchoBarra / 2 },
      nodo: (
        <>
          <EjeY
            geo={geo}
            marcas={[0, yMax / 2, yMax].map((v) => ({ v, texto: `${formatoNumero(v, v % 1 === 0 ? 0 : 1)} %` }))}
            y={py}
          />
          {conDatos ? (
            <EjeX
              geo={geo}
              rejilla={false}
              yTexto={geo.alto - 9}
              marcas={Array.from({ length: n + 1 }, (_, i) => i)
                .filter((i) => i % cada === 0)
                .map((i) => ({ v: bordeIntervalo(intervalos, i), texto: num(bordeIntervalo(intervalos, i)), ancla: i === n ? "end" : "middle" }))}
              x={px}
            />
          ) : null}

          {conDatos && franja?.tipo === "banda" ? (
            <g data-franja-consigna>
              <rect className="banda" data-consigna="banda" x={px(franja.abajo)} y={geo.y0} width={Math.max(0, px(franja.arriba) - px(franja.abajo))} height={geo.altoArea} />
              <line className="objetivo" data-consigna="objetivo" x1={px(franja.abajo)} x2={px(franja.abajo)} y1={geo.y0} y2={geo.y1} />
              <line className="objetivo" data-consigna="objetivo" x1={px(franja.arriba)} x2={px(franja.arriba)} y1={geo.y0} y2={geo.y1} />
            </g>
          ) : null}

          {conDatos ? (
            <Barras
              className="barra-distribucion"
              barras={barras.flatMap((pct, i) =>
                pct > 0
                  ? [
                      {
                        clave: i,
                        x: px(bordeIntervalo(intervalos, i)) + 0.5,
                        y: py(pct),
                        ancho: Math.max(1, anchoBarra - 1),
                        alto: Math.max(1, geo.y1 - py(pct)),
                        titulo: `De ${num(bordeIntervalo(intervalos, i))} a ${num(bordeIntervalo(intervalos, i + 1))} ${mag.unidad}: ${textoPorcentaje(pct)} del tiempo`,
                        datos: { "data-barra-distribucion": true },
                      },
                    ]
                  : [],
              )}
            />
          ) : null}

          {conDatos && franja?.tipo === "maximo" ? (
            <line className="maximo" data-consigna="maximo" x1={px(franja.maximo)} x2={px(franja.maximo)} y1={geo.y0} y2={geo.y1} />
          ) : null}

          {rotulos.map((r, i) => (
            <g key={r.texto} className={r.clase}>
              <line x1={px(r.v)} x2={px(r.v)} y1={geo.y0 - 4} y2={geo.y1} />
              {/* Los tres rótulos, a alturas distintas para que no se pisen si caen juntos. */}
              <text className="eje rotulo-percentil" x={px(r.v)} y={geo.y0 - 8 - (i === 1 ? 10 : 0)} textAnchor={ancla(i, px(r.v))}>
                {r.texto} {num(r.v)}
              </text>
            </g>
          ))}

          <LineaBase geo={geo} className="base-distribucion" />
          {!conDatos ? <SinDatos geo={geo} /> : null}
        </>
      ),
    };
  };
  const ancha = dibujar(geo, false);
  const estrecha = dibujar(geoEstrecha, true);

  return (
    <MarcoGrafica
      className={["grafica-distribucion", TONO[magnitud]].filter(Boolean).join(" ")}
      data-magnitud={magnitud}
      data-grafica={id}
      data-grafica-distribucion
      titulo={titulo}
      meta={mag.unidad}
      geo={geo}
      svg={{
        "aria-describedby": idResumen,
        "aria-label": conDatos
          ? `${titulo}: histograma del tiempo en cada valor${descripcionConsigna}, la mediana y los percentiles 5 y 95`
          : `${titulo}: sin datos en este periodo`,
      }}
      lectura={{ ...ancha.lectura, nombre: `Leer los valores de ${titulo}` }}
      estrecha={{ geo: geoEstrecha, lectura: estrecha.lectura, children: estrecha.nodo }}
      despues={
        <p className="resumen-serie" id={idResumen}>
          {textoDistribucion(cifras, magnitud)}
          {conDatos && franja
            ? ` Consigna marcada: ${textoFranja(franja, magnitud)}${props.variasConsignas ? " (la que más tiempo estuvo puesta: cambió en el periodo, y los porcentajes usan la de cada momento)" : ""}.`
            : ""}
          {conDatos && props.recortado
            ? " Parte de este periodo ya no tiene lecturas por minuto (retención del histórico): ahí cuentan las medias de cada hora, que suavizan los extremos."
            : ""}
        </p>
      }
      tabla={
        conDatos ? (
          <TablaGrafica
            resumen="Ver los datos en una tabla (tiempo en cada intervalo)"
            etiqueta={`Tabla de ${titulo}`}
            caption={<>{titulo}: parte del tiempo con dato en cada intervalo de valores.</>}
            columnas={[`Intervalo (${mag.unidad})`, "Tiempo"]}
            filas={barras.map((pct, i) => ({ clave: i, cabecera: intervalo(i), celdas: [textoPorcentaje(pct)] }))}
          />
        ) : null
      }
    >
      {ancha.nodo}
    </MarcoGrafica>
  );
}
