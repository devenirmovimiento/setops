// La clase de una fase de receta: qué papel tiene en el cultivo, se llame como se llame.
// La elige quien escribe la receta (`receta_fases.clase`, migración 56) y es lo que mira todo
// lo que antes adivinaba por el nombre: la columna del tablero (src/lib/tablero-fases.ts), la
// cuenta atrás de la próxima cosecha en el inicio y el tramo de producción de /rendimiento.
// Cómo se llama cada clase en cada tipo de cultivo («Incubación», «Germinación»…) está en
// src/lib/tipo-cultivo.ts.
//
// El nombre de una fase solo se interpreta para lo que es de antes de que hubiera clases: en
// la migración 56 (una vez, en SQL) y al importar un archivo de receta antiguo
// (`deducirClaseAntigua`, src/lib/recetas-archivo.ts). Sin dependencias de la base ni de React.

import type { TipoCultivo } from "./tipo-cultivo";

export type ClaseFase = "arranque" | "crecimiento" | "produccion" | "reposo" | "final";

/** Las clases, en el orden en que suele pasar por ellas un cultivo. */
export const CLASES_FASE: readonly ClaseFase[] = ["arranque", "crecimiento", "produccion", "reposo", "final"];

/** Lo que dice cada opción al elegir la clase: vale para todos los tipos. */
export const OPCIONES_CLASE: Record<ClaseFase, string> = {
  arranque: "Arranque (incubación, germinación, enraizado)",
  crecimiento: "Crecimiento (vegetativo)",
  produccion: "Producción (fructificación, floración, cosecha)",
  reposo: "Reposo (entre cosechas)",
  final: "Final (agotado o terminado)",
};

/**
 * Las opciones con las palabras de un tipo que no las llama como los demás: en una planta de
 * colección no hay cosecha, y «Producción» es su floración. En el resto, las de siempre.
 */
export function opcionesClase(tipo: TipoCultivo): Record<ClaseFase, string> {
  if (tipo !== "coleccion") return OPCIONES_CLASE;
  return {
    arranque: "Adaptación (recién llegada, dividida o trasplantada)",
    crecimiento: "Crecimiento (hojas y raíces)",
    produccion: "Floración",
    reposo: "Reposo (invernal o tras la floración)",
    final: "Retirada (ya no está en la colección)",
  };
}

export function esClaseFase(v: unknown): v is ClaseFase {
  return typeof v === "string" && (CLASES_FASE as readonly string[]).includes(v);
}

/**
 * La clase que se propone para una fase por su sitio (`indice`, desde 0) y el tipo de cultivo.
 * La primera es siempre el arranque. Las demás: en setas, producción; en propagación,
 * crecimiento; en colección, crecimiento, floración (producción) y reposo; en plantas y brotes, crecimiento salvo la última, que es producción. Sin `total`
 * (una fase que se añade, y no se sabe si vendrán más), la segunda es crecimiento y las
 * siguientes, producción.
 */
export function proponerClase(tipo: TipoCultivo, indice: number, total?: number): ClaseFase {
  if (indice === 0) return "arranque";
  if (tipo === "seta") return "produccion";
  if (tipo === "propagacion") return "crecimiento";
  // Una planta de colección: adaptación, crecimiento, floración y reposo, y vuelta a empezar.
  if (tipo === "coleccion") return indice === 1 ? "crecimiento" : indice === 2 ? "produccion" : "reposo";
  const produce = total === undefined ? indice >= 2 : indice === total - 1;
  return produce ? "produccion" : "crecimiento";
}

/**
 * La clase de una fase de un archivo de receta de antes de que las hubiera: por su nombre y, si
 * no dice nada, por su perfil y su sitio. Es la misma regla con la que la migración 56 rellenó
 * las recetas guardadas (tests/clase-fase.test.ts comprueba que coinciden). Solo para eso: en
 * una receta de ahora la clase se lee, no se deduce.
 */
export function deducirClaseAntigua(fase: { nombre: string; perfil: string }, indice: number, tipo: TipoCultivo): ClaseFase {
  const n = fase.nombre.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
  if (/reposo|descanso|rehidrat|remojo/.test(n)) return "reposo";
  if (/agotad|cosechad|terminad|acabad|final|retir|cierre|cerrar/.test(n)) return "final";
  if (/incuba|coloniza|inocula/.test(n)) return "arranque";
  if (/fructifica|induc|primordio|oleada|cosecha/.test(n)) return "produccion";
  if (tipo !== "seta") {
    if (/germina|enraiza|siembra/.test(n)) return "arranque";
    if (/vegetativ|crecimiento/.test(n)) return "crecimiento";
    if (/flora/.test(n)) return "produccion";
  }
  if (indice === 0) return "arranque";
  return fase.perfil === "predefinido:incubacion" ? "reposo" : "produccion";
}
