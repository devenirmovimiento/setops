// Lo de las tareas que también usa el navegador (el formulario): tipos, ejemplos y
// longitudes. Sin base de datos ni nada de Node. Lo demás está en tareas.ts.

export const TIPOS_TAREA = {
  cultivo: "Cultivo",
  mantenimiento: "Mantenimiento",
  compra: "Compra",
  preparacion: "Preparación",
  general: "General",
} as const;

export type TipoTarea = keyof typeof TIPOS_TAREA;

export function esTipoTarea(v: unknown): v is TipoTarea {
  return typeof v === "string" && Object.hasOwn(TIPOS_TAREA, v);
}

/** Ideas de para qué sirve cada tipo, para el formulario. */
export const EJEMPLOS_TAREA: Record<TipoTarea, string> = {
  cultivo: "Revisar si hay contaminación, cosechar, regar, rehidratar el bloque",
  mantenimiento: "Limpiar la caja, cambiar el filtro, revisar los atomizadores",
  compra: "Sustrato, grano inoculado, semillas, filtros, discos, bolsas",
  preparacion: "Pasteurizar la paja, inocular, llenar bandejas o alvéolos",
  general: "Cualquier otra cosa",
};

export const LONGITUD_TAREA = { titulo: 120, detalle: 1000 } as const;

/**
 * El enlace a una tarea pendiente en `/tareas`: el ancla la enfoca y `?tarea=` dice al servidor
 * en qué página de las que no corren prisa está (`repartirPendientes`, src/lib/tareas.ts).
 */
export function enlaceTarea(id: number): string {
  return `/tareas?tarea=${id}#tarea-${id}`;
}
