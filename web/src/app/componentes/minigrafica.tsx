// Minigráfica de la portada: la línea de las últimas 24 h de una magnitud, sin ejes ni
// consigna, junto a su valor. El SVG es decorativo (aria-hidden); lo que dice va en un
// texto oculto que leen los lectores de pantalla («últimas 24 h: de 86 a 93 %»).

import { escalaY, tramos, type PuntoSerie } from "@/lib/grafica";
import { reducirSerie } from "@/lib/portada";

/** Cubos de la línea: 24 h en 96 puntos de 15 min, en vez de uno por minuto. */
const CUBO_24H_S = 15 * 60;
const ANCHO = 100;
const ALTO = 24;

function fmt(v: number, decimales: number): string {
  return v.toLocaleString("es-ES", { maximumFractionDigits: decimales, minimumFractionDigits: decimales });
}

/** «últimas 24 h: de 86 a 93 %» (o del `periodo` que se diga), o `null` si la serie no tiene ningún valor. */
export function textoMinigrafica(serie: PuntoSerie[], unidad: string, decimales: number, periodo = "últimas 24 h"): string | null {
  const valores = serie.flatMap((p) => (p.v === null ? [] : [p.v]));
  if (valores.length === 0) return null;
  const min = fmt(Math.min(...valores), decimales);
  const max = fmt(Math.max(...valores), decimales);
  return min === max ? `${periodo}: ${min} ${unidad}` : `${periodo}: de ${min} a ${max} ${unidad}`;
}

export function Minigrafica(props: {
  serie: PuntoSerie[];
  desde_s: number;
  hasta_s: number;
  unidad: string;
  decimales: number;
  /** Rango mínimo del eje Y, para que el ruido de una serie plana no parezca un pico. */
  minimoRango: number;
  /** Clase de color: `hr`, `co2` o `temp` (variables `--serie-*` de globals.css). */
  tono: "hr" | "co2" | "temp";
  /** Tamaño de cada cubo de la línea (por defecto, 15 min) si la serie no es de 24 h. */
  cubo_s?: number;
  /** Lo que se lee en vez de «últimas 24 h: de … a …», si la serie es de otro periodo. */
  texto?: string;
}) {
  const { serie, desde_s, hasta_s, unidad, decimales, minimoRango, tono } = props;
  const CUBO_S = props.cubo_s ?? CUBO_24H_S;
  const calculado = textoMinigrafica(serie, unidad, decimales);
  if (calculado === null) return null;
  const texto = props.texto ?? calculado;

  const reducida = reducirSerie(serie, CUBO_S);
  const y = escalaY(
    reducida.map((p) => p.v as number),
    minimoRango,
  );
  // Cada punto representa su cubo: va en el centro, sin salirse del periodo.
  const enPeriodo = (t: number) => Math.min(hasta_s, Math.max(desde_s, t));
  const px = (t: number) => ((enPeriodo(t + CUBO_S / 2) - desde_s) / (hasta_s - desde_s)) * ANCHO;
  const py = (v: number) => 1 + (1 - (v - y.min) / (y.max - y.min)) * (ALTO - 2);
  // Un cubo suelto entre huecos se dibuja como un trazo corto para que se vea.
  const caminos = tramos(reducida, CUBO_S * 2).map((ps) =>
    ps.length === 1
      ? `M${(px(ps[0].t) - 0.5).toFixed(1)},${py(ps[0].v as number).toFixed(1)}h1`
      : ps.map((p, i) => `${i ? "L" : "M"}${px(p.t).toFixed(1)},${py(p.v as number).toFixed(1)}`).join(""),
  );

  return (
    <span className={`minigrafica ${tono}`} data-minigrafica={tono}>
      <svg viewBox={`0 0 ${ANCHO} ${ALTO}`} preserveAspectRatio="none" aria-hidden="true" focusable="false">
        {caminos.map((d, i) => (
          <path key={i} d={d} />
        ))}
      </svg>
      <span className="solo-lector">{texto}</span>
    </span>
  );
}
