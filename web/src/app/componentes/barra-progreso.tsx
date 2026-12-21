// `BarraProgreso`: cuánto se ha andado de algo que tiene un final (el uso de una pieza hasta
// su recordatorio), en una barra con su cifra o su estado en palabras al lado. Un `div` con
// `role="progressbar"` y sus `aria-value*` en lugar de un `<progress>`, que no se deja vestir
// con los tokens en todos los navegadores: lo lee igual el lector de pantalla y no necesita
// JavaScript. El tono pinta el relleno; nunca va solo: el texto de al lado dice lo mismo.
//
// Sin hooks: sirve en el servidor y en el navegador. Estilos en
// `estilos/componentes/barra-progreso.css`; se enseña en el catálogo
// (/referencia/componentes/barra-progreso).

import type { CSSProperties } from "react";
import { clases } from "./tono";

export type TonoBarra = "normal" | "aviso" | "peligro";

/** De 0 a 100, redondeado, de `valor` sobre `maximo`. */
export function porcentajeDe(valor: number, maximo: number): number {
  if (!(maximo > 0) || !Number.isFinite(valor)) return 0;
  return Math.max(0, Math.min(100, Math.round((valor / maximo) * 100)));
}

export function BarraProgreso({
  porcentaje,
  etiqueta,
  texto,
  textoValor,
  tono = "normal",
  className,
}: {
  /** De 0 a 100 (lo de fuera se recorta). */
  porcentaje: number;
  /** El nombre accesible: «Uso del filtro HEPA». */
  etiqueta: string;
  /** Lo que se lee al lado de la barra; por defecto, «4 %». */
  texto?: string;
  /** Lo que dice el lector de pantalla del valor; por defecto, el `texto`. */
  textoValor?: string;
  tono?: TonoBarra;
  className?: string;
}) {
  const pct = Math.max(0, Math.min(100, Math.round(porcentaje)));
  const visible = texto ?? `${pct} %`;
  return (
    <div className={clases("barra-progreso", className)} data-tono={tono} data-barra-progreso={pct}>
      <div
        className="barra-progreso-pista"
        role="progressbar"
        aria-label={etiqueta}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={pct}
        aria-valuetext={textoValor ?? visible}
      >
        <span className="barra-progreso-relleno" style={{ "--avance": pct } as CSSProperties} />
      </div>
      <span className="barra-progreso-texto" aria-hidden="true">
        {visible}
      </span>
    </div>
  );
}
