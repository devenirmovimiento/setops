// Cuándo un gesto con el dedo es «deslizar» para pasar de subsección (teclas-pestanas.tsx), sin
// DOM: así se prueba solo (tests/deslizar.test.ts).
//
// Deslizar hacia la izquierda (el dedo va de derecha a izquierda) lleva a la subsección
// siguiente, como pasar una página; hacia la derecha, a la anterior. Para no confundirlo con
// desplazar la página ni con un toque, el gesto tiene que ser claramente horizontal, largo y
// rápido, y no empezar pegado al borde de la pantalla, donde el navegador o el sistema tienen el
// suyo (volver atrás en iOS y en Android).

export interface Toque {
  x: number;
  y: number;
  /** En milisegundos (`performance.now()` o `event.timeStamp`). */
  t: number;
}

/** Distancia horizontal mínima, en px CSS. */
export const DESLIZAR_MIN_PX = 64;
/** Como mínimo, esta fracción del ancho de la pantalla (en una tablet, 64 px es poco). */
export const DESLIZAR_MIN_FRACCION = 0.18;
/** Lo horizontal tiene que ser al menos este múltiplo de lo vertical. */
export const DESLIZAR_PROPORCION = 2;
/** Duración máxima: más lento ya es arrastrar o leer con el dedo. */
export const DESLIZAR_MAX_MS = 700;
/** Franja de cada borde de la pantalla que es del navegador o del sistema. */
export const DESLIZAR_BORDE_PX = 24;

/**
 * La dirección del gesto, si lo es: `"siguiente"` (hacia la izquierda), `"anterior"` (hacia la
 * derecha) o `null` si no es deslizar.
 */
export function direccionDeslizar(inicio: Toque, fin: Toque, anchoPantalla: number): "anterior" | "siguiente" | null {
  if (inicio.x < DESLIZAR_BORDE_PX || inicio.x > anchoPantalla - DESLIZAR_BORDE_PX) return null;
  const dx = fin.x - inicio.x;
  const dy = fin.y - inicio.y;
  const dt = fin.t - inicio.t;
  if (dt < 0 || dt > DESLIZAR_MAX_MS) return null;
  const minimo = Math.max(DESLIZAR_MIN_PX, anchoPantalla * DESLIZAR_MIN_FRACCION);
  if (Math.abs(dx) < minimo) return null;
  if (Math.abs(dx) < DESLIZAR_PROPORCION * Math.abs(dy)) return null;
  return dx < 0 ? "siguiente" : "anterior";
}
