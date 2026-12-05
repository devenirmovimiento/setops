"use client";

// Capa de lectura de una gráfica del histórico (mejora progresiva): al mover el puntero o
// tocar la gráfica, una línea vertical, un punto y una etiqueta con la hora y el valor del
// punto más cercano. En el servidor y sin JavaScript solo es un contenedor alrededor del
// SVG, que queda como estaba. La capa es decorativa (aria-hidden) y no es una región viva:
// la alternativa accesible siguen siendo el resumen en texto y la tabla por horas.

import { useRef, useState, type PointerEvent, type ReactNode } from "react";
import { fechaHora, puntoMasCercano, type PuntoSerie } from "@/lib/grafica";

/** Lo que la capa necesita para pasar de píxeles a instantes y de valores a alturas. */
export interface GeometriaLectura {
  /** viewBox del SVG: ancho y alto totales. */
  ancho: number;
  alto: number;
  /** Área de la gráfica, en unidades del viewBox. */
  x0: number;
  x1: number;
  y0: number;
  y1: number;
  desde_s: number;
  hasta_s: number;
  cubo_s: number;
  /** Dominio del eje Y. */
  min: number;
  max: number;
}

interface Props {
  geometria: GeometriaLectura;
  /** Serie principal y, si la hay, la segunda con el nombre de cada una. */
  serie: PuntoSerie[];
  segunda?: { serie: PuntoSerie[]; nombre: string; nombrePrincipal: string };
  unidad: string;
  decimales: number;
  zona: string;
  children: ReactNode;
}

interface Lectura {
  /** Instante del punto (inicio de su cubo) y su posición en el viewBox. */
  t: number;
  x: number;
  principal: { v: number; y: number } | null;
  segunda: { v: number; y: number } | null;
}

function fmt(v: number, decimales: number): string {
  return v.toLocaleString("es-ES", { maximumFractionDigits: decimales, minimumFractionDigits: decimales });
}

export function LecturaGrafica({ geometria: g, serie, segunda, unidad, decimales, zona, children }: Props) {
  const ref = useRef<HTMLDivElement>(null);
  const [lectura, setLectura] = useState<Lectura | null>(null);

  // Cada punto se dibuja en el centro de su cubo.
  const xDe = (t: number) =>
    g.x0 + ((Math.min(g.hasta_s, t + g.cubo_s / 2) - g.desde_s) / (g.hasta_s - g.desde_s)) * (g.x1 - g.x0);
  const yDe = (v: number) => g.y0 + (1 - (v - g.min) / (g.max - g.min)) * (g.y1 - g.y0);

  function leer(e: PointerEvent<HTMLDivElement>) {
    const caja = ref.current?.getBoundingClientRect();
    if (!caja || caja.width === 0 || !(g.hasta_s > g.desde_s)) return;
    const x = ((e.clientX - caja.left) / caja.width) * g.ancho;
    if (x < g.x0 || x > g.x1) {
      setLectura(null);
      return;
    }
    const instante = g.desde_s + ((x - g.x0) / (g.x1 - g.x0)) * (g.hasta_s - g.desde_s) - g.cubo_s / 2;
    // A más de un cubo del puntero no hay dato de ese instante: es un hueco.
    const p = puntoMasCercano(serie, instante, g.cubo_s);
    const s = segunda ? puntoMasCercano(segunda.serie, p?.t ?? instante, p ? 0 : g.cubo_s) : null;
    const t = p?.t ?? s?.t;
    if (t === undefined) {
      setLectura(null);
      return;
    }
    setLectura({
      t,
      x: xDe(t),
      principal: p ? { v: p.v, y: yDe(p.v) } : null,
      segunda: s ? { v: s.v, y: yDe(s.v) } : null,
    });
  }

  const texto = lectura
    ? segunda
      ? [
          lectura.principal ? `${segunda.nombrePrincipal} ${fmt(lectura.principal.v, decimales)} ${unidad}` : null,
          lectura.segunda ? `${segunda.nombre} ${fmt(lectura.segunda.v, decimales)} ${unidad}` : null,
        ]
          .filter(Boolean)
          .join(" · ")
      : `${fmt(lectura.principal!.v, decimales)} ${unidad}`
    : "";
  // La etiqueta se ancla al lado izquierdo o derecho de la línea según dónde quepa.
  const izquierda = lectura ? lectura.x > (g.x0 + g.x1) / 2 : false;

  return (
    <div
      ref={ref}
      className="lienzo-grafica"
      onPointerMove={leer}
      onPointerDown={leer}
      onPointerLeave={(e) => {
        // Con el dedo la lectura se queda hasta el siguiente toque.
        if (e.pointerType === "mouse") setLectura(null);
      }}
    >
      {children}
      {lectura ? (
        <div className="capa-lectura" aria-hidden="true">
          <svg viewBox={`0 0 ${g.ancho} ${g.alto}`} preserveAspectRatio="xMidYMid meet">
            <line className="linea-lectura" x1={lectura.x} x2={lectura.x} y1={g.y0} y2={g.y1} />
            {lectura.principal ? (
              <circle className="punto-lectura" cx={lectura.x} cy={lectura.principal.y} r={3.5} />
            ) : null}
            {lectura.segunda ? (
              <circle className="punto-lectura punto-lectura-segunda" cx={lectura.x} cy={lectura.segunda.y} r={3.5} />
            ) : null}
          </svg>
          <p
            className={`etiqueta-lectura${izquierda ? " a-la-izquierda" : ""}`}
            style={{ left: `${(lectura.x / g.ancho) * 100}%` }}
          >
            <span className="hora-lectura">{fechaHora(lectura.t, zona)}</span> {texto}
          </p>
        </div>
      ) : null}
    </div>
  );
}
