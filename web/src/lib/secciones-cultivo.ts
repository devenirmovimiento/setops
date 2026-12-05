// Secciones de la página de un cultivo (`/cultivos/<id>`) y de la lista (`/cultivos`) en
// los dos modos de vista (src/lib/vista.ts), con el mismo patrón que el panel de una
// estación (src/lib/secciones-estacion.ts): una lista única de la que salen el orden, el
// índice de anclas del modo en profundidad y el pie «En profundidad hay además». Sin
// dependencias de React ni de Next: la usan las páginas y los tests.

import { enlaceVista, type Vista } from "./vista";

export interface SeccionCultivo {
  /** El `id` del `<section>` y el ancla de sus enlaces. */
  id: string;
  /** Texto del índice. */
  titulo: string;
  /** Nivel mínimo: `diario` sale en los dos modos; `profundo`, solo en profundidad. */
  nivel: Vista;
  /**
   * Lo que el modo en profundidad tiene de esta sección y el día a día no, para el pie: la
   * sección entera si es de nivel `profundo`, o lo que se le añade si es de nivel `diario`.
   */
  enProfundidad?: string;
}

/** Las secciones de `/cultivos/<id>`, en el orden en que se pintan. */
export const SECCIONES_CULTIVO = [
  { id: "resumen", titulo: "Resumen", nivel: "diario" },
  { id: "anotar", titulo: "Anotar", nivel: "diario" },
  {
    id: "programadas",
    titulo: "Cambios de fase",
    nivel: "diario",
    enProfundidad: "los cambios de fase ya aplicados o cancelados y programar otro",
  },
  {
    id: "rendimiento",
    titulo: "Rendimiento",
    nivel: "diario",
    enProfundidad: "la tabla y el gráfico del rendimiento por oleada",
  },
  { id: "clima", titulo: "Clima del cultivo", nivel: "profundo", enProfundidad: "la tabla «Clima del cultivo»" },
  { id: "diario", titulo: "Diario", nivel: "diario", enProfundidad: "el diario completo" },
  {
    id: "caja",
    titulo: "Caja",
    nivel: "diario",
    enProfundidad: "trasladarlo a otra caja y elegir qué cultivo manda en las consignas",
  },
  { id: "cerrar", titulo: "Cerrar", nivel: "profundo", enProfundidad: "cerrar el cultivo" },
  { id: "editar", titulo: "Editar", nivel: "profundo", enProfundidad: "editar sus datos" },
] as const satisfies readonly SeccionCultivo[];

export type IdSeccionCultivo = (typeof SECCIONES_CULTIVO)[number]["id"];

/** Anotaciones del diario que se ven en día a día; el resto, en profundidad. */
export const ANOTACIONES_EN_DIARIO = 10;

type Marcas = Partial<Record<IdSeccionCultivo, boolean>>;

/**
 * Las secciones que se pintan en un modo, en orden. `presentes` quita las que este cultivo
 * no tiene (p. ej. `cerrar: false` si ya está cerrado); lo que no se nombra, está.
 */
export function seccionesCultivo(vista: Vista, presentes: Marcas = {}): SeccionCultivo[] {
  return SECCIONES_CULTIVO.filter((s) => (vista === "profundo" || s.nivel === "diario") && presentes[s.id] !== false);
}

/**
 * Lo que el día a día deja fuera de un cultivo, para `PieProfundidad`. `completas` marca
 * las secciones de nivel `diario` que en este cultivo ya se ven enteras en día a día (un
 * diario de pocas anotaciones), para no anunciar en el pie algo que no añade nada.
 */
export function omitidoCultivo(presentes: Marcas = {}, completas: Marcas = {}): { texto: string; ancla: string }[] {
  return SECCIONES_CULTIVO.filter(
    (s: SeccionCultivo) =>
      s.enProfundidad &&
      presentes[s.id as IdSeccionCultivo] !== false &&
      !(s.nivel === "diario" && completas[s.id as IdSeccionCultivo]),
  ).map((s: SeccionCultivo) => ({ texto: s.enProfundidad!, ancla: s.id }));
}

/**
 * En `/cultivos`, el formulario de alta sale también en día a día cuando no hay ningún
 * cultivo en curso (el estado vacío manda: es lo único que hay que hacer). Si hay alguno,
 * en día a día solo hay un botón que lleva al formulario en profundidad.
 */
export function altaEnDiario(cultivosEnCurso: number): boolean {
  return cultivosEnCurso === 0;
}

/**
 * Enlace al formulario de alta (`/cultivos#nuevo`), con la estación ya elegida si se da.
 * Fuerza `?vista=profundo` salvo que se sepa que el formulario también se ve en día a día
 * (`enDiario`), para no llevar a un ancla que en ese modo no existe.
 */
export function enlaceNuevoCultivo(estacionId?: number, enDiario = false): string {
  return enlaceVista(
    "/cultivos",
    { estacion: estacionId === undefined ? undefined : String(estacionId) },
    enDiario ? undefined : "profundo",
    "nuevo",
  );
}
