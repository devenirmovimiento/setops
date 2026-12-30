// Hechos propios de una planta de colección (src/lib/tipo-cultivo.ts): lo que le pasa a una
// planta que se mantiene años y no se cosecha. Florece, se trasplanta, se poda y se divide. No
// son un tipo de anotación nuevo: cada uno se guarda como una nota del diario con su etiqueta
// («floración», «trasplante»…), así que se buscan, se filtran y se marcan en las gráficas como
// cualquier otra, y una receta puede esperarlos como hito («Al anotar: una nota con esa palabra»).
//
// La división, además, saca una planta nueva: la crea `dividirCultivo` (src/lib/cultivos.ts),
// enlazada con su madre en la genealogía. Sin dependencias de la base ni de React.

import { seCosecha, type TipoCultivo } from "./tipo-cultivo";

export type HechoPlanta = "floracion" | "trasplante" | "poda" | "division";

export interface TextosHecho {
  /** «Floración»: lo que dice su opción y, si no se escribe nada, el texto de la nota. */
  nombre: string;
  /** La etiqueta con la que queda en el diario. */
  etiqueta: string;
  /** Ejemplo para el campo del comentario. */
  ejemplo: string;
  boton: string;
}

/** Los hechos, en el orden en que se ofrecen: solo se escriben aquí. */
export const HECHOS_PLANTA: Record<HechoPlanta, TextosHecho> = {
  floracion: { nombre: "Floración", etiqueta: "floración", ejemplo: "Abre la primera flor de la vara", boton: "Anotar la floración" },
  trasplante: { nombre: "Trasplante", etiqueta: "trasplante", ejemplo: "A maceta de 14 cm, corteza nueva", boton: "Anotar el trasplante" },
  poda: { nombre: "Poda", etiqueta: "poda", ejemplo: "Cortada la vara seca por encima del segundo nudo", boton: "Anotar la poda" },
  division: { nombre: "División", etiqueta: "división", ejemplo: "Separado un keiki con tres raíces", boton: "Anotar la división" },
};

export const LISTA_HECHOS = Object.keys(HECHOS_PLANTA) as HechoPlanta[];

/**
 * Los que se anotan desde el formulario del diario. La división no: se hace con «Dividir la
 * planta», que además crea la planta nueva.
 */
export const HECHOS_ANOTABLES: readonly HechoPlanta[] = ["floracion", "trasplante", "poda"];

export function esHechoPlanta(v: unknown): v is HechoPlanta {
  return typeof v === "string" && Object.hasOwn(HECHOS_PLANTA, v);
}

/** Si en un cultivo de ese tipo se ofrecen estos hechos: en los que se mantienen y no se cosechan. */
export function tieneHechos(tipo: TipoCultivo): boolean {
  return !seCosecha(tipo);
}

/**
 * La nota con la que se guarda un hecho: el texto escrito o, si va vacío, su nombre, y sus
 * etiquetas con la del hecho añadida (sin repetirla).
 */
export function notaDeHecho(hecho: HechoPlanta, texto: string, etiquetas: readonly string[] = []): { tipo: "nota"; texto: string; etiquetas: string[] } {
  const { nombre, etiqueta } = HECHOS_PLANTA[hecho];
  return { tipo: "nota", texto: texto.trim() || nombre, etiquetas: etiquetas.includes(etiqueta) ? [...etiquetas] : [...etiquetas, etiqueta] };
}

/** El hecho que dice una anotación por sus etiquetas (el primero, en el orden de siempre), o `null`. */
export function hechoDeEtiquetas(etiquetas: readonly string[]): HechoPlanta | null {
  return LISTA_HECHOS.find((h) => etiquetas.includes(HECHOS_PLANTA[h].etiqueta)) ?? null;
}
