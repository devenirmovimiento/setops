// Subsecciones y secciones de un cultivo, con el mismo patrón que las de una estación
// (src/lib/secciones-estacion.ts): una lista única de la que salen las subpáginas del
// cultivo (`/cultivos/<id>`, `…/diario`, `…/fotos`, `…/fases`, `…/rendimiento` y `…/ajustes`), las
// pestañas de su cabecera, el orden en que se pinta cada sección y el nivel de detalle de
// cada subpágina: «Resumen» es la del día a día; las demás añaden profundidad. Sin
// dependencias de React ni de Next: la usan las páginas y los tests.

import { seCosecha, type TipoCultivo } from "./tipo-cultivo";
import { enlaceCon, type Vista } from "./vista";

/**
 * Informe de un cultivo (`/cultivos/<id>/informe`, src/lib/informe-cultivo.ts): no es una
 * pestaña, sino una página aparte para imprimir. De un cultivo cerrado, es su resumen.
 */
export function rutaInformeCultivo(id: number): string {
  return `/cultivos/${id}/informe`;
}

/** Subpáginas de un cultivo. */
export type PaginaCultivo = "resumen" | "diario" | "fotos" | "fases" | "rendimiento" | "ajustes";

/** Las subpáginas, en el orden de sus pestañas, con su ruta bajo `/cultivos/<id>` (la primera es la propia). */
export const PAGINAS_CULTIVO: readonly { id: PaginaCultivo; titulo: string; sufijo: string }[] = [
  { id: "resumen", titulo: "Resumen", sufijo: "" },
  { id: "diario", titulo: "Diario", sufijo: "/diario" },
  { id: "fotos", titulo: "Fotos", sufijo: "/fotos" },
  { id: "fases", titulo: "Fases", sufijo: "/fases" },
  { id: "rendimiento", titulo: "Rendimiento y clima", sufijo: "/rendimiento" },
  { id: "ajustes", titulo: "Ajustes", sufijo: "/ajustes" },
];

/**
 * El título de una subpágina en un cultivo de ese tipo. «Rendimiento y clima» es «Evolución y
 * clima» en los que no se cosechan (una planta de colección): allí están su línea de vida, sus
 * medidas y su clima, y no hay rendimiento que enseñar.
 */
export function tituloPaginaCultivo(pagina: PaginaCultivo, tipo?: TipoCultivo): string {
  if (pagina === "rendimiento" && tipo !== undefined && !seCosecha(tipo)) return "Evolución y clima";
  return PAGINAS_CULTIVO.find((p) => p.id === pagina)!.titulo;
}

/**
 * Nivel de detalle con el que se pintan los componentes de una subpágina: la primera es la
 * del día a día; en las demás va todo.
 */
export function nivelDePaginaCultivo(pagina: PaginaCultivo): Vista {
  return pagina === "resumen" ? "diario" : "profundo";
}

export interface SeccionCultivo {
  /** El `id` del `<section>` y el ancla de sus enlaces. */
  id: string;
  /** La subpágina en la que va. */
  pagina: PaginaCultivo;
  /** Texto del índice. */
  titulo: string;
}

/**
 * Las secciones de `/cultivos/<id>`, en el orden en que se pintan. Anotar no es una
 * sección: es un formulario del panel derecho (`?panel=anotar`), que se abre desde la
 * cabecera de cualquier subpágina.
 */
export const SECCIONES_CULTIVO = [
  { id: "resumen", pagina: "resumen", titulo: "Resumen" },
  // Lo inmediato para evaluar el cultivo: el clima de su caja ahora, cómo le ha ido el
  // último día y lo último anotado.
  { id: "estado", pagina: "resumen", titulo: "Cómo va" },
  // Lo que hay que hacerle a este cultivo (src/lib/tareas.ts).
  { id: "tareas", pagina: "resumen", titulo: "Tareas" },
  // Cuánto se ha salido el clima de lo que admite su especie, y en qué episodios (src/lib/estres-cultivo.ts).
  { id: "estres", pagina: "resumen", titulo: "Horas fuera de rango" },
  // Lo que se apunta una vez: insumos, coste, notas y linaje. Detrás de lo que cambia cada día.
  { id: "ficha", pagina: "resumen", titulo: "Ficha" },
  // En qué caja está, con quién la comparte y quién manda en sus consignas.
  { id: "caja", pagina: "resumen", titulo: "Caja" },
  { id: "diario", pagina: "diario", titulo: "Diario" },
  // Las fotos de todas sus anotaciones, por fecha y fase, con el visor, la comparación, la
  // portada y la foto en un toque (src/lib/diario.ts, src/lib/fotos.ts).
  { id: "galeria", pagina: "fotos", titulo: "Fotos" },
  // Los vídeos hechos con las fotos automáticas de la cámara de su caja (src/lib/timelapse.ts).
  { id: "timelapse", pagina: "fotos", titulo: "Timelapse" },
  { id: "programadas", pagina: "fases", titulo: "Cambios de fase" },
  // Su historia de un vistazo: fases, cajas, hitos del diario, clima de cada día y tareas
  // sobre un mismo eje (src/lib/linea-de-vida.ts).
  { id: "vida", pagina: "rendimiento", titulo: "Línea de vida" },
  // La subida del CO₂ con el ventilador parado a lo largo de su vida (src/lib/micelio.ts).
  { id: "micelio", pagina: "rendimiento", titulo: "Actividad del micelio" },
  { id: "rendimiento", pagina: "rendimiento", titulo: "Rendimiento" },
  // Lo que se mide en la planta o el bloque: altura, hojas, peso… (src/lib/medidas-cultivo.ts).
  { id: "medidas", pagina: "rendimiento", titulo: "Medidas" },
  { id: "clima", pagina: "rendimiento", titulo: "Clima del cultivo" },
  // Mandar en las consignas de la caja y trasladarlo a otra.
  { id: "traslado", pagina: "ajustes", titulo: "Caja y traslado" },
  { id: "cerrar", pagina: "ajustes", titulo: "Cerrar" },
  { id: "editar", pagina: "ajustes", titulo: "Editar" },
  { id: "borrar", pagina: "ajustes", titulo: "Borrar" },
] as const satisfies readonly SeccionCultivo[];

export type IdSeccionCultivo = (typeof SECCIONES_CULTIVO)[number]["id"];

type Marcas = Partial<Record<IdSeccionCultivo, boolean>>;

/**
 * Las secciones que se pintan, en orden. `presentes` quita las que este cultivo no tiene
 * (p. ej. `cerrar: false` si ya está cerrado); lo que no se nombra, está.
 */
export function seccionesCultivo(presentes: Marcas = {}, pagina?: PaginaCultivo): SeccionCultivo[] {
  return SECCIONES_CULTIVO.filter((s) => presentes[s.id] !== false && (pagina === undefined || s.pagina === pagina));
}

/** Ruta de una subpágina de un cultivo. */
export function rutaPaginaCultivo(cultivoId: number, pagina: PaginaCultivo): string {
  return `/cultivos/${cultivoId}${PAGINAS_CULTIVO.find((p) => p.id === pagina)!.sufijo}`;
}

/**
 * Enlace a una anotación del diario: `?anotacion=<id>` hace que el servidor abra la página
 * del diario que la contiene (son de 50 en 50) y el ancla la pone a la vista. Funciona sin
 * JavaScript, por antigua que sea.
 */
export function enlaceAnotacion(cultivoId: number, anotacionId: number): string {
  return enlaceCon(rutaPaginaCultivo(cultivoId, "diario"), { anotacion: String(anotacionId) }, `anotacion-${anotacionId}`);
}

/** Ruta de la subpágina en la que está una sección (sin el ancla). */
export function rutaSeccionCultivo(cultivoId: number, id: IdSeccionCultivo): string {
  return rutaPaginaCultivo(cultivoId, SECCIONES_CULTIVO.find((s) => s.id === id)!.pagina);
}

/** Las pestañas de la cabecera de un cultivo, en su orden; no sale la subpágina que se quedaría vacía. */
export function pestanasCultivo(cultivoId: number, presentes: Marcas = {}, tipo?: TipoCultivo): { id: PaginaCultivo; titulo: string; href: string }[] {
  return PAGINAS_CULTIVO.filter((p) => seccionesCultivo(presentes, p.id).length > 0).map((p) => ({
    id: p.id,
    titulo: tituloPaginaCultivo(p.id, tipo),
    href: rutaPaginaCultivo(cultivoId, p.id),
  }));
}

/** Enlace que abre el formulario de anotar de un cultivo en el panel derecho. */
export function enlaceAnotar(cultivoId: number, tipo?: "cosecha" | "medida"): string {
  return enlaceCon(`/cultivos/${cultivoId}`, { panel: "anotar", anotar: tipo });
}

/** Enlace al asistente para empezar un cultivo (`/cultivos/nuevo`), con la caja ya elegida si se da. */
export function enlaceAsistente(estacionId?: number): string {
  return estacionId === undefined ? "/cultivos/nuevo" : `/cultivos/nuevo?estacion=${estacionId}`;
}

/**
 * Enlace al formulario de alta rápida, que se abre en el panel derecho de `/cultivos`
 * (`?panel=nuevo`), con la estación ya elegida si se da y, si se da, el cultivo del que sale.
 */
export function enlaceNuevoCultivo(estacionId?: number, origenId?: number): string {
  return enlaceCon("/cultivos", {
    panel: "nuevo",
    estacion: estacionId === undefined ? undefined : String(estacionId),
    origen: origenId === undefined ? undefined : String(origenId),
  });
}
