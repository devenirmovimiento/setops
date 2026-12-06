// El eje de la línea de vida de un cultivo (src/lib/linea-de-vida.ts): cada cuántos días va
// una fecha y cuánto se puede acercar. Aparte y sin dependencias, porque lo usa también la
// capa cliente del dibujo (src/app/componentes/zoom-linea-de-vida.tsx), que no puede
// arrastrar la base de datos al navegador.

/** Pasos del eje (cada cuántos días va una marca con su fecha). */
export const PASOS_EJE = [1, 2, 7, 14, 28, 56, 112] as const;

/** El paso con el que caben las fechas: unas doce marcas en lo que se ve. */
export function pasoEje(diasVisibles: number): number {
  return PASOS_EJE.find((p) => diasVisibles / p <= 12) ?? PASOS_EJE[PASOS_EJE.length - 1];
}

/**
 * Niveles de acercamiento (×1, ×2, ×4…): el mayor deja a la vista unas dos semanas. Un
 * cultivo corto tiene solo el ×1 y no necesita botones.
 */
export function nivelesZoom(dias: number): number[] {
  const niveles = [1];
  while (dias / niveles[niveles.length - 1] > 14 && niveles.length < 7) niveles.push(niveles[niveles.length - 1] * 2);
  return niveles;
}
