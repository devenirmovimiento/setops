// Distribución de una magnitud (tipo «distribucion» del explorador, /graficas): un histograma
// en SVG generado en el servidor, como las demás gráficas. Cada barra es la parte del tiempo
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
import { Plegable } from "./plegable";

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

const ANCHO = 720;
const ALTO = 220;
const M = { izq: 44, der: 12, arr: 30, aba: 28 };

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
  const ancho = ANCHO - M.izq - M.der;
  const alto = ALTO - M.arr - M.aba;
  const y1 = M.arr + alto;
  const yMax = techo(Math.max(props.barraMaxima, ...barras, 0.1));
  const n = intervalos?.n ?? 1;
  const desde = intervalos?.desde ?? 0;
  const hasta = intervalos ? bordeIntervalo(intervalos, n) : 1;
  const px = (v: number) => M.izq + (Math.min(Math.max(v, desde), hasta) - desde) / (hasta - desde) * ancho;
  const py = (pct: number) => y1 - (Math.min(pct, yMax) / yMax) * alto;
  const num = (v: number) => formatoNumero(v, mag.decimales);
  // Como mucho unas ocho etiquetas en el eje X.
  const cada = Math.max(1, Math.ceil(n / 8));
  const rotulos: { v: number; texto: string; clase: string }[] = conDatos
    ? [
        { v: cifras.p5!, texto: "P5", clase: "linea-percentil" },
        { v: cifras.mediana!, texto: "mediana", clase: "linea-mediana" },
        { v: cifras.p95!, texto: "P95", clase: "linea-percentil" },
      ]
    : [];
  // El del percentil 5 va hacia la izquierda y el del 95 hacia la derecha, salvo que no quepan.
  const ancla = (i: number, x: number) =>
    i === 1 ? "middle" : i === 0 ? (x < M.izq + 70 ? "start" : "end") : x > ANCHO - M.der - 70 ? "end" : "start";
  const descripcionConsigna = franja ? (franja.tipo === "banda" ? ", con la franja de la consigna" : ", con el máximo de la consigna") : "";

  return (
    <figure className={`grafica grafica-distribucion ${TONO[magnitud] ?? ""}`} data-magnitud={magnitud} data-grafica={id} data-grafica-distribucion>
      <figcaption>
        <span className="titulo-grafica">{titulo}</span>
        <span className="meta">{mag.unidad}</span>
      </figcaption>
      <svg
        viewBox={`0 0 ${ANCHO} ${ALTO}`}
        role="img"
        aria-describedby={idResumen}
        aria-label={
          conDatos
            ? `${titulo}: histograma del tiempo en cada valor${descripcionConsigna}, la mediana y los percentiles 5 y 95`
            : `${titulo}: sin datos en este periodo`
        }
      >
        {[0, yMax / 2, yMax].map((v) => (
          <g key={`y${v}`}>
            <line className="rejilla" x1={M.izq} x2={ANCHO - M.der} y1={py(v)} y2={py(v)} />
            <text className="eje" x={M.izq - 6} y={py(v) + 4} textAnchor="end">
              {formatoNumero(v, v % 1 === 0 ? 0 : 1)} %
            </text>
          </g>
        ))}
        {conDatos
          ? Array.from({ length: n + 1 }, (_, i) => i)
              .filter((i) => i % cada === 0)
              .map((i) => (
                <text key={`x${i}`} className="eje" x={px(bordeIntervalo(intervalos, i))} y={ALTO - 9} textAnchor={i === n ? "end" : "middle"}>
                  {num(bordeIntervalo(intervalos, i))}
                </text>
              ))
          : null}

        {conDatos && franja?.tipo === "banda" ? (
          <g className="franja-consigna" data-franja-consigna>
            <rect className="banda" data-consigna="banda" x={px(franja.abajo)} y={M.arr} width={Math.max(0, px(franja.arriba) - px(franja.abajo))} height={alto} />
            <line className="objetivo" data-consigna="objetivo" x1={px(franja.abajo)} x2={px(franja.abajo)} y1={M.arr} y2={y1} />
            <line className="objetivo" data-consigna="objetivo" x1={px(franja.arriba)} x2={px(franja.arriba)} y1={M.arr} y2={y1} />
          </g>
        ) : null}

        {conDatos
          ? barras.map((pct, i) =>
              pct > 0 ? (
                <rect
                  key={i}
                  className="barra-distribucion"
                  data-barra-distribucion
                  x={px(bordeIntervalo(intervalos, i)) + 0.5}
                  y={py(pct)}
                  width={Math.max(1, ancho / n - 1)}
                  height={Math.max(1, y1 - py(pct))}
                >
                  <title>{`De ${num(bordeIntervalo(intervalos, i))} a ${num(bordeIntervalo(intervalos, i + 1))} ${mag.unidad}: ${textoPorcentaje(pct)} del tiempo`}</title>
                </rect>
              ) : null,
            )
          : null}

        {conDatos && franja?.tipo === "maximo" ? (
          <line className="maximo" data-consigna="maximo" x1={px(franja.maximo)} x2={px(franja.maximo)} y1={M.arr} y2={y1} />
        ) : null}

        {rotulos.map((r, i) => (
          <g key={r.texto} className={r.clase}>
            <line x1={px(r.v)} x2={px(r.v)} y1={M.arr - 4} y2={y1} />
            {/* Los tres rótulos, a alturas distintas para que no se pisen si caen juntos. */}
            <text className="eje rotulo-percentil" x={px(r.v)} y={M.arr - 8 - (i === 1 ? 10 : 0)} textAnchor={ancla(i, px(r.v))}>
              {r.texto} {num(r.v)}
            </text>
          </g>
        ))}

        <line className="rejilla base-distribucion" x1={M.izq} x2={ANCHO - M.der} y1={y1} y2={y1} />
        {!conDatos ? (
          <text className="sin-datos" x={M.izq + ancho / 2} y={M.arr + alto / 2} textAnchor="middle">
            Sin datos en este periodo
          </text>
        ) : null}
      </svg>
      <p className="resumen-serie" id={idResumen}>
        {textoDistribucion(cifras, magnitud)}
        {conDatos && franja
          ? ` Consigna marcada: ${textoFranja(franja, magnitud)}${props.variasConsignas ? " (la que más tiempo estuvo puesta: cambió en el periodo, y los porcentajes usan la de cada momento)" : ""}.`
          : ""}
        {conDatos && props.recortado
          ? " Parte de este periodo ya no tiene lecturas por minuto (retención del histórico): ahí cuentan las medias de cada hora, que suavizan los extremos."
          : ""}
      </p>
      {conDatos ? (
        <Plegable className="tabla-grafica" resumen="Ver los datos en una tabla (tiempo en cada intervalo)">
          {/* Desplazable con el teclado: recibe el foco. */}
          <div className="tabla-desplazable" tabIndex={0} role="region" aria-label={`Tabla de ${titulo}`}>
            <table>
              <caption>
                {titulo}: parte del tiempo con dato en cada intervalo de valores.
              </caption>
              <thead>
                <tr>
                  <th scope="col">Intervalo ({mag.unidad})</th>
                  <th scope="col">Tiempo</th>
                </tr>
              </thead>
              <tbody>
                {barras.map((pct, i) => (
                  <tr key={i}>
                    <th scope="row">
                      de {num(bordeIntervalo(intervalos, i))} a {num(bordeIntervalo(intervalos, i + 1))}
                    </th>
                    <td>{textoPorcentaje(pct)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Plegable>
      ) : null}
    </figure>
  );
}
