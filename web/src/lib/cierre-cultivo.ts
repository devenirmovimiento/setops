// Motivos del cierre de un cultivo (src/lib/cultivos.ts, `cerrarCultivo`). Aparte, sin base
// de datos, porque también los usa el formulario de cierre en el navegador.

/** Por qué se cierra un cultivo. */
export type MotivoCierre = "terminado" | "agotado" | "contaminado" | "otro";

export const MOTIVOS_CIERRE: Record<MotivoCierre, string> = {
  terminado: "Terminado: dio lo que se esperaba",
  agotado: "Agotado: ya no da más oleadas",
  contaminado: "Contaminado",
  otro: "Otro motivo",
};

/** El motivo en corto, para fichas y tablas. */
export const MOTIVOS_CIERRE_CORTOS: Record<MotivoCierre, string> = {
  terminado: "terminado",
  agotado: "agotado",
  contaminado: "contaminado",
  otro: "otro motivo",
};

export function esMotivoCierre(v: unknown): v is MotivoCierre {
  return typeof v === "string" && Object.hasOwn(MOTIVOS_CIERRE, v);
}

/** Lo que se dice al cerrar un cultivo: el motivo y la valoración, los dos opcionales. */
export interface DatosCierre {
  motivo?: MotivoCierre | null;
  valoracion?: string;
}
