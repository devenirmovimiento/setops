// Comparación de dos capturas para `npm run test:visual`, y la imagen de diferencias que se
// deja cuando no coinciden: la referencia en gris claro, con los píxeles que cambian en rojo
// y lo que sobra o falta (si cambia el tamaño) en magenta.
//
// El umbral (web/README.md, «Regresión visual»): un píxel cuenta como distinto si alguno de
// sus canales (R, G, B o alfa) se mueve más de `TOLERANCIA_CANAL` (de 255), y una captura
// falla si hay más de `MAXIMO_DISTINTOS` píxeles distintos. En la misma máquina y con la misma
// versión de Chromium dos ejecuciones salen casi idénticas: lo único que se mueve, de vez en
// cuando, es el antialias del borde de una foto escalada (entre 1 y 8 píxeles, un canal 5
// unidades). El margen es pequeño a propósito: lo justo para eso, nunca tanto como para que
// pase un cambio de color de un token (mover el azul de `--musgo` 5 unidades cambia miles de
// píxeles en «Botones») o una letra que cambia.

import type { Imagen } from "./png";

/** Diferencia máxima en un canal (0-255) para que un píxel siga contando como igual. */
export const TOLERANCIA_CANAL = 4;
/** Píxeles distintos que se toleran en una captura entera antes de darla por cambiada. */
export const MAXIMO_DISTINTOS = 8;

export interface Comparacion {
  /** Píxeles fuera de la tolerancia (los que sobran o faltan, si cambia el tamaño, también). */
  distintos: number;
  /** ¿Cambió el tamaño de la captura? */
  otroTamano: boolean;
  /** La imagen de diferencias, del tamaño de la mayor de las dos. */
  diferencias: Imagen;
}

export function comparar(
  referencia: Imagen,
  actual: Imagen,
  tolerancia: number = TOLERANCIA_CANAL,
): Comparacion {
  const ancho = Math.max(referencia.ancho, actual.ancho);
  const alto = Math.max(referencia.alto, actual.alto);
  const datos = new Uint8Array(ancho * alto * 4);
  let distintos = 0;
  for (let y = 0; y < alto; y++) {
    for (let x = 0; x < ancho; x++) {
      const o = (y * ancho + x) * 4;
      const enRef = x < referencia.ancho && y < referencia.alto;
      const enAct = x < actual.ancho && y < actual.alto;
      if (!enRef || !enAct) {
        distintos++;
        datos.set([255, 0, 255, 255], o);
        continue;
      }
      const r = (y * referencia.ancho + x) * 4;
      const a = (y * actual.ancho + x) * 4;
      const d = Math.max(
        Math.abs(referencia.datos[r] - actual.datos[a]),
        Math.abs(referencia.datos[r + 1] - actual.datos[a + 1]),
        Math.abs(referencia.datos[r + 2] - actual.datos[a + 2]),
        Math.abs(referencia.datos[r + 3] - actual.datos[a + 3]),
      );
      if (d > tolerancia) {
        distintos++;
        datos.set([230, 0, 0, 255], o);
      } else {
        // La referencia en gris, aclarada: el contexto se reconoce y el rojo salta a la vista.
        const gris = 0.299 * referencia.datos[r] + 0.587 * referencia.datos[r + 1] + 0.114 * referencia.datos[r + 2];
        const claro = Math.round(255 - (255 - gris) * 0.25);
        datos.set([claro, claro, claro, 255], o);
      }
    }
  }
  const otroTamano = referencia.ancho !== actual.ancho || referencia.alto !== actual.alto;
  return { distintos, otroTamano, diferencias: { ancho, alto, datos } };
}
