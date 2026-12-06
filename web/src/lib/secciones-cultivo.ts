// Secciones de un cultivo y de la lista (`/cultivos`) en los dos modos de vista
// (src/lib/vista.ts), con el mismo patrón que el panel de una estación
// (src/lib/secciones-estacion.ts): una lista única de la que salen las subpáginas del
// cultivo (`/cultivos/<id>`, `…/diario`, `…/fases`, `…/rendimiento` y `…/ajustes`), sus
// pestañas, el orden en que se pinta cada una y el pie «En profundidad hay además». Sin
// dependencias de React ni de Next: la usan las páginas y los tests.

import { enlaceVista, type Vista } from "./vista";

/**
 * Informe de un cultivo (`/cultivos/<id>/informe`, src/lib/informe-cultivo.ts): no es una
 * pestaña, sino una página aparte para imprimir. De un cultivo cerrado, es su resumen.
 */
export function rutaInformeCultivo(id: number): string {
  return `/cultivos/${id}/informe`;
}

/** Subpáginas de un cultivo. */
export type PaginaCultivo = "resumen" | "diario" | "fases" | "rendimiento" | "ajustes";

/** Las subpáginas, en el orden de sus pestañas, con su ruta bajo `/cultivos/<id>` (la primera es la propia). */
export const PAGINAS_CULTIVO: readonly { id: PaginaCultivo; titulo: string; sufijo: string }[] = [
  { id: "resumen", titulo: "Resumen", sufijo: "" },
  { id: "diario", titulo: "Diario", sufijo: "/diario" },
  { id: "fases", titulo: "Fases", sufijo: "/fases" },
  { id: "rendimiento", titulo: "Rendimiento y clima", sufijo: "/rendimiento" },
  { id: "ajustes", titulo: "Ajustes", sufijo: "/ajustes" },
];

export interface SeccionCultivo {
  /** El `id` del `<section>` y el ancla de sus enlaces. */
  id: string;
  /** La subpágina en la que va. */
  pagina: PaginaCultivo;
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
  { id: "resumen", pagina: "resumen", titulo: "Resumen", nivel: "diario" },
  // Lo inmediato para evaluar el cultivo: el clima de su caja ahora, cómo le ha ido el
  // último día y lo último anotado.
  { id: "estado", pagina: "resumen", titulo: "Cómo va", nivel: "diario" },
  { id: "anotar", pagina: "resumen", titulo: "Anotar", nivel: "diario" },
  // Lo que hay que hacerle a este cultivo (src/lib/tareas.ts).
  { id: "tareas", pagina: "resumen", titulo: "Tareas", nivel: "diario" },
  {
    id: "caja",
    pagina: "resumen",
    titulo: "Caja",
    nivel: "diario",
    enProfundidad: "trasladarlo a otra caja y elegir qué cultivo manda en las consignas",
  },
  // Las fotos de todas sus anotaciones, por fecha y fase, con el visor y la comparación
  // (src/lib/diario.ts).
  { id: "galeria", pagina: "diario", titulo: "Fotos", nivel: "diario" },
  { id: "diario", pagina: "diario", titulo: "Diario", nivel: "diario", enProfundidad: "el diario completo" },
  {
    id: "programadas",
    pagina: "fases",
    titulo: "Cambios de fase",
    nivel: "diario",
    enProfundidad: "los cambios de fase ya aplicados o cancelados y programar otro",
  },
  // Su historia de un vistazo: fases, cajas, hitos del diario, clima de cada día y tareas
  // sobre un mismo eje (src/lib/linea-de-vida.ts).
  { id: "vida", pagina: "rendimiento", titulo: "Línea de vida", nivel: "diario" },
  // La subida del CO₂ con el ventilador parado a lo largo de su vida (src/lib/micelio.ts).
  { id: "micelio", pagina: "rendimiento", titulo: "Actividad del micelio", nivel: "diario" },
  {
    id: "rendimiento",
    pagina: "rendimiento",
    titulo: "Rendimiento",
    nivel: "diario",
    enProfundidad: "la tabla y el gráfico del rendimiento por oleada",
  },
  {
    id: "clima",
    pagina: "rendimiento",
    titulo: "Clima del cultivo",
    nivel: "profundo",
    enProfundidad: "la tabla «Clima del cultivo»",
  },
  { id: "cerrar", pagina: "ajustes", titulo: "Cerrar", nivel: "profundo", enProfundidad: "cerrar el cultivo" },
  { id: "editar", pagina: "ajustes", titulo: "Editar", nivel: "profundo", enProfundidad: "editar sus datos" },
  { id: "borrar", pagina: "ajustes", titulo: "Borrar", nivel: "profundo", enProfundidad: "borrar el cultivo" },
] as const satisfies readonly SeccionCultivo[];

export type IdSeccionCultivo = (typeof SECCIONES_CULTIVO)[number]["id"];

/** Anotaciones del diario que se ven en día a día; el resto, en profundidad. */
export const ANOTACIONES_EN_DIARIO = 10;

type Marcas = Partial<Record<IdSeccionCultivo, boolean>>;

/**
 * Las secciones que se pintan en un modo, en orden. `presentes` quita las que este cultivo
 * no tiene (p. ej. `cerrar: false` si ya está cerrado); lo que no se nombra, está.
 */
export function seccionesCultivo(vista: Vista, presentes: Marcas = {}, pagina?: PaginaCultivo): SeccionCultivo[] {
  return SECCIONES_CULTIVO.filter(
    (s) => (vista === "profundo" || s.nivel === "diario") && presentes[s.id] !== false && (pagina === undefined || s.pagina === pagina),
  );
}

/** Ruta de una subpágina de un cultivo. */
export function rutaPaginaCultivo(cultivoId: number, pagina: PaginaCultivo): string {
  return `/cultivos/${cultivoId}${PAGINAS_CULTIVO.find((p) => p.id === pagina)!.sufijo}`;
}

/** Ruta de la subpágina en la que está una sección (sin el ancla ni el modo). */
export function rutaSeccionCultivo(cultivoId: number, id: IdSeccionCultivo): string {
  return rutaPaginaCultivo(cultivoId, SECCIONES_CULTIVO.find((s) => s.id === id)!.pagina);
}

export interface PaginaCultivoConSecciones {
  id: PaginaCultivo;
  titulo: string;
  secciones: SeccionCultivo[];
  /** En ese modo no tiene nada: su pestaña lleva `?vista=profundo`. */
  soloProfundo: boolean;
}

/** Las subpáginas para las pestañas, en su orden; no sale la que no tendría nada ni en profundidad. */
export function paginasCultivo(vista: Vista, presentes: Marcas = {}): PaginaCultivoConSecciones[] {
  return PAGINAS_CULTIVO.filter((p) => seccionesCultivo("profundo", presentes, p.id).length > 0).map((p) => {
    const secciones = seccionesCultivo(vista, presentes, p.id);
    return { id: p.id, titulo: p.titulo, secciones, soloProfundo: secciones.length === 0 };
  });
}

/**
 * Lo que el día a día deja fuera de un cultivo, para `PieProfundidad`. `completas` marca
 * las secciones de nivel `diario` que en este cultivo ya se ven enteras en día a día (un
 * diario de pocas anotaciones), para no anunciar en el pie algo que no añade nada.
 */
export function omitidoCultivo(
  presentes: Marcas = {},
  completas: Marcas = {},
  pagina?: PaginaCultivo,
): { texto: string; ancla: string }[] {
  return SECCIONES_CULTIVO.filter(
    (s: SeccionCultivo) =>
      s.enProfundidad &&
      (pagina === undefined || s.pagina === pagina) &&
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

/** Enlace al asistente para empezar un cultivo (`/cultivos/nuevo`), con la caja ya elegida si se da. */
export function enlaceAsistente(estacionId?: number): string {
  return estacionId === undefined ? "/cultivos/nuevo" : `/cultivos/nuevo?estacion=${estacionId}`;
}

/**
 * Enlace al formulario de alta rápida (`/cultivos#nuevo`), con la estación ya elegida si se da.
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
