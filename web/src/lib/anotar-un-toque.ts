// La anotación en un toque desde la tarjeta de un cultivo en el panel de inicio
// (src/app/componentes/anotar-un-toque.tsx): una foto, un peso opcional y una línea de texto,
// sin elegir el tipo. Aquí se decide qué anotación es con lo que se ha rellenado; la guarda
// la acción de siempre (`anotarEnDiario`), que valida igual que con el formulario entero.
//
// Sin dependencias de React ni de Next: lo usan el componente y los tests.

export interface CamposUnToque {
  /** El peso tal y como se ha escrito («315,5»), o vacío. */
  peso: string;
  /** La línea de texto, o vacía. */
  texto: string;
  /** Cuántas fotos lleva. */
  fotos: number;
}

export type AnotacionUnToque = { ok: true; tipo: "nota" | "cosecha"; texto: string } | { ok: false; mensaje: string };

/** Lo que dice el texto de una nota que solo lleva fotos (una anotación lleva siempre texto). */
export const TEXTO_SOLO_FOTO = "Foto";

export const MENSAJE_VACIA = "Haz una foto, pon el peso o escribe una línea.";

/**
 * Con peso, es una cosecha (en la oleada de la última, como el formulario sin el campo de
 * oleada) y el texto es su comentario, que puede ir vacío. Sin peso, es una nota: con su
 * texto o, si solo lleva fotos, «Foto». Sin nada, no hay qué anotar.
 */
export function anotacionUnToque({ peso, texto, fotos }: CamposUnToque): AnotacionUnToque {
  const linea = texto.trim();
  if (peso.trim()) return { ok: true, tipo: "cosecha", texto: linea };
  if (linea) return { ok: true, tipo: "nota", texto: linea };
  if (fotos > 0) return { ok: true, tipo: "nota", texto: TEXTO_SOLO_FOTO };
  return { ok: false, mensaje: MENSAJE_VACIA };
}
