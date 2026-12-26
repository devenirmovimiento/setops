// Los tipos de cosas que van a la papelera (src/lib/papelera.ts), sin base de datos ni nada
// de Node: lo usan también los avisos temporales, que llegan al navegador.

export type TipoPapelera = "tarea" | "anotacion" | "fase" | "especie";

/** Los tipos, en el orden en que salen en la papelera. */
export const TITULOS_PAPELERA: Record<TipoPapelera, string> = {
  tarea: "Tareas",
  anotacion: "Anotaciones del diario",
  fase: "Cambios de fase cancelados",
  especie: "Especies propias",
};

export function esTipoPapelera(v: unknown): v is TipoPapelera {
  return typeof v === "string" && Object.hasOwn(TITULOS_PAPELERA, v);
}
