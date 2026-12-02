// Gráfica de histórico en SVG, generada en el servidor (sin librerías ni JavaScript en
// el navegador). Dibuja la serie medida y, superpuesta, la consigna: una banda
// objetivo ± banda (humedad y temperatura) o una línea de máximo (CO₂).

import { escalaY, marcasX, tramos, type PuntoSerie } from "@/lib/grafica";
import type { PuntoHistorico } from "@/lib/historico";

type CampoValor = "humedad_pct" | "co2_ppm" | "temperatura_c";

export type Consigna =
  | { tipo: "banda"; objetivo: keyof PuntoHistorico; banda: keyof PuntoHistorico }
  | { tipo: "maximo"; maximo: keyof PuntoHistorico };

interface Props {
  titulo: string;
  unidad: string;
  decimales: number;
  /** Rango mínimo del eje Y, para que el ruido no parezca una montaña. */
  minimoRango: number;
  campo: CampoValor;
  consigna: Consigna;
  puntos: PuntoHistorico[];
  desde_s: number;
  hasta_s: number;
  cubo_s: number;
  /** Clase de color: `hr`, `co2` o `temp`. */
  tono: string;
}

const ANCHO = 720;
const ALTO = 220;
const M = { izq: 52, der: 12, arr: 10, aba: 26 };

function fmt(v: number, decimales: number): string {
  return v.toLocaleString("es-ES", { maximumFractionDigits: decimales, minimumFractionDigits: decimales });
}

function etiquetaX(t: number, conHora: boolean): string {
  const d = new Date(t * 1000);
  return conHora
    ? d.toLocaleTimeString("es-ES", { hour: "2-digit", minute: "2-digit" })
    : d.toLocaleDateString("es-ES", { day: "numeric", month: "short" });
}

export function Grafica(props: Props) {
  const { titulo, unidad, decimales, minimoRango, campo, consigna, puntos, desde_s, hasta_s, cubo_s, tono } = props;
  const valor = (p: PuntoHistorico, k: keyof PuntoHistorico) => p[k] as number | null;

  const serie: PuntoSerie[] = puntos.map((p) => ({ t: p.t, v: valor(p, campo) }));
  const limites: { t: number; v: number | null; arriba: number; abajo: number }[] = puntos.map((p) => {
    if (consigna.tipo === "banda") {
      const o = valor(p, consigna.objetivo);
      const b = valor(p, consigna.banda);
      return o === null || b === null ? { t: p.t, v: null, arriba: 0, abajo: 0 } : { t: p.t, v: o, arriba: o + b, abajo: o - b };
    }
    const m = valor(p, consigna.maximo);
    return { t: p.t, v: m, arriba: m ?? 0, abajo: m ?? 0 };
  });

  const huecoMax = cubo_s * 3;
  const tramosSerie = tramos(serie, huecoMax);
  const tramosConsigna = tramos(limites, huecoMax);
  const conDatos = tramosSerie.length > 0;

  const valores = [
    ...serie.flatMap((p) => (p.v === null ? [] : [p.v])),
    ...limites.flatMap((l) => (l.v === null ? [] : [l.arriba, l.abajo])),
  ];
  const y = escalaY(valores, minimoRango);
  const ancho = ANCHO - M.izq - M.der;
  const alto = ALTO - M.arr - M.aba;
  const px = (t: number) => M.izq + ((t - desde_s) / (hasta_s - desde_s)) * ancho;
  const py = (v: number) => M.arr + (1 - (v - y.min) / (y.max - y.min)) * alto;
  // Cada punto representa su cubo: se dibuja en el centro.
  const xc = (t: number) => px(Math.min(hasta_s, t + cubo_s / 2));
  const linea = (ps: { t: number; v: number | null }[]) =>
    ps.map((p, i) => `${i ? "L" : "M"}${xc(p.t).toFixed(1)},${py(p.v as number).toFixed(1)}`).join("");

  const ultimo = [...serie].reverse().find((p) => p.v !== null);
  const mx = marcasX(desde_s, hasta_s);
  const conHora = hasta_s - desde_s <= 2 * 86_400;
  const descripcionConsigna = consigna.tipo === "banda" ? "banda de consigna" : "máximo de consigna";

  return (
    <figure className={`grafica ${tono}`}>
      <figcaption>
        <span className="titulo-grafica">{titulo}</span>
        {ultimo ? (
          <span className="meta">
            último promedio {fmt(ultimo.v as number, decimales)} {unidad}
          </span>
        ) : null}
      </figcaption>
      <svg
        viewBox={`0 0 ${ANCHO} ${ALTO}`}
        role="img"
        aria-label={
          conDatos
            ? `${titulo}: histórico con ${descripcionConsigna}`
            : `${titulo}: sin datos en este periodo`
        }
      >
        {y.marcas.map((v) => (
          <g key={`y${v}`}>
            <line className="rejilla" x1={M.izq} x2={ANCHO - M.der} y1={py(v)} y2={py(v)} />
            <text className="eje" x={M.izq - 6} y={py(v) + 4} textAnchor="end">
              {fmt(v, v % 1 === 0 ? 0 : 1)}
            </text>
          </g>
        ))}
        {mx.map((t) => (
          <g key={`x${t}`}>
            <line className="rejilla" x1={px(t)} x2={px(t)} y1={M.arr} y2={ALTO - M.aba} />
            <text className="eje" x={px(t)} y={ALTO - 8} textAnchor="middle">
              {etiquetaX(t, conHora)}
            </text>
          </g>
        ))}

        {tramosConsigna.map((tr, i) =>
          consigna.tipo === "banda" ? (
            <g key={`c${i}`}>
              <path
                className="banda"
                d={
                  tr.map((p, j) => `${j ? "L" : "M"}${xc(p.t).toFixed(1)},${py(p.arriba).toFixed(1)}`).join("") +
                  [...tr]
                    .reverse()
                    .map((p) => `L${xc(p.t).toFixed(1)},${py(p.abajo).toFixed(1)}`)
                    .join("") +
                  "Z"
                }
              />
              <path className="objetivo" d={linea(tr)} />
            </g>
          ) : (
            <path key={`c${i}`} className="maximo" d={linea(tr)} />
          ),
        )}

        {tramosSerie.map((tr, i) =>
          tr.length === 1 ? (
            <circle key={`s${i}`} className="punto-serie" cx={xc(tr[0].t)} cy={py(tr[0].v as number)} r={2} />
          ) : (
            <path key={`s${i}`} className="serie" d={linea(tr)} />
          ),
        )}

        {!conDatos ? (
          <text className="sin-datos" x={M.izq + ancho / 2} y={M.arr + alto / 2} textAnchor="middle">
            Sin datos en este periodo
          </text>
        ) : null}
      </svg>
    </figure>
  );
}
