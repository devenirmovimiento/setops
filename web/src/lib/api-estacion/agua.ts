// Las sondas de pH y de conductividad (EC) del agua (capacidad `ph_ec`, firmware 0.42.0). Los
// límites y la validación de `POST /api/calibracion/agua`, copia de
// firmware/lib/setops_core/src/agua.{h,cpp}. Solo informan: nada las mira y no hay dosificación.
// Sin React ni Next: lo usan el cliente, el simulador, el asistente de calibración y los tests.

import type { DetalleError } from "./tipos";

export const IDS_SONDAS_AGUA = ["ph", "ec"] as const;
export type IdSondaAgua = (typeof IDS_SONDAS_AGUA)[number];

export function esSondaAgua(id: string): id is IdSondaAgua {
  return (IDS_SONDAS_AGUA as readonly string[]).includes(id);
}

/** «Sonda de pH» o «Sonda de conductividad». */
export function nombreSondaAgua(id: IdSondaAgua): string {
  return id === "ph" ? "Sonda de pH" : "Sonda de conductividad";
}

/** Los puntos de cada sonda, en el orden en que se calibran; `borrar` olvida todos. */
export const PUNTOS_AGUA = {
  ph: ["medio", "bajo", "alto", "borrar"],
  ec: ["seco", "patron", "borrar"],
} as const satisfies Record<IdSondaAgua, readonly string[]>;
export type PuntoAgua = (typeof PUNTOS_AGUA)[IdSondaAgua][number];

/** Lo que puede valer la solución de cada punto; `fabrica`, lo que pone la placa si no se dice. */
export const VALORES_PUNTO_AGUA: Partial<Record<PuntoAgua, { minimo: number; maximo: number; fabrica: number | null; unidad: string }>> = {
  medio: { minimo: 6.5, maximo: 7.5, fabrica: 7, unidad: "" },
  bajo: { minimo: 1, maximo: 6, fabrica: 4, unidad: "" },
  alto: { minimo: 8, maximo: 13, fabrica: 10, unidad: "" },
  patron: { minimo: 50, maximo: 150_000, fabrica: null, unidad: "µS/cm" },
};

/** El cuerpo de `POST /api/calibracion/agua`. */
export interface PeticionCalibracionAgua {
  sonda: IdSondaAgua;
  punto: PuntoAgua;
  /** Con `medio`, `bajo` y `alto` se puede omitir (7, 4 y 10); con `patron` es obligatorio. */
  valor?: number;
}

export type ResultadoCalibracionAgua = "hecha" | "rechazada" | "sin_respuesta";

/** Una sonda en `GET /api/calibracion/agua`. */
export interface CalibracionAgua {
  /** Cuántos puntos tiene puestos; `null`, la placa aún no se lo ha preguntado. */
  puntos: number | null;
  en_curso: boolean;
  /** La última pedida desde el arranque; `null`, ninguna. */
  ultima: { punto: PuntoAgua; resultado: ResultadoCalibracionAgua } | null;
}

/** `GET` y `POST /api/calibracion/agua`: `null`, la caja no lleva esa sonda. */
export type CalibracionesAgua = Record<IdSondaAgua, CalibracionAgua | null>;

/** Lee el cuerpo de una calibración, con los motivos del firmware. */
export function leerCalibracionAgua(
  cuerpo: Record<string, unknown>,
): { ok: true; peticion: PeticionCalibracionAgua } | { ok: false; detalles: DetalleError[] } {
  const detalles: DetalleError[] = [];
  for (const campo of Object.keys(cuerpo)) {
    if (campo !== "sonda" && campo !== "punto" && campo !== "valor") detalles.push({ campo, motivo: "campo desconocido" });
  }
  const { sonda, punto, valor } = cuerpo;
  if (typeof sonda !== "string" || !esSondaAgua(sonda)) {
    return { ok: false, detalles: [...detalles, { campo: "sonda", motivo: "debe ser ph o ec" }] };
  }
  const elegido = (PUNTOS_AGUA[sonda] as readonly string[]).find((p) => p === punto) as PuntoAgua | undefined;
  if (!elegido) {
    const motivo = sonda === "ph" ? "debe ser medio, bajo, alto o borrar" : "debe ser seco, patron o borrar";
    return { ok: false, detalles: [...detalles, { campo: "punto", motivo }] };
  }
  const rango = VALORES_PUNTO_AGUA[elegido];
  let elValor: number | undefined;
  if (!rango) {
    if (valor !== undefined) detalles.push({ campo: "valor", motivo: "ese punto no lleva valor" });
  } else if (valor === undefined) {
    if (rango.fabrica === null) detalles.push({ campo: "valor", motivo: "falta" });
    else elValor = rango.fabrica;
  } else if (typeof valor !== "number" || !Number.isFinite(valor)) {
    detalles.push({ campo: "valor", motivo: "debe ser un número" });
  } else if (valor < rango.minimo || valor > rango.maximo) {
    detalles.push({ campo: "valor", motivo: `debe estar entre ${rango.minimo} y ${rango.maximo}${rango.unidad ? ` (${rango.unidad})` : ""}` });
  } else elValor = valor;
  if (detalles.length > 0) return { ok: false, detalles };
  return { ok: true, peticion: { sonda, punto: elegido, ...(elValor === undefined ? {} : { valor: elValor }) } };
}
