// Pausa de mantenimiento tal como la define docs/api.md («/api/pausa»). La autoridad es
// el firmware (lib/setops_core/src/api.cpp y control.h); esta copia la usan el simulador
// y la web para no enviar lo que la estación va a rechazar. Si cambia el rango, cambia en
// los tres sitios a la vez.

import type { DetalleError } from "./tipos";

/** Rango de `duracion_s` en `POST /api/pausa`. */
export const PAUSA_MINIMA_S = 60;
export const PAUSA_MAXIMA_S = 1800;

/** Duraciones que ofrece el panel, en minutos. */
export const MINUTOS_DE_PAUSA = [10, 20, 30] as const;

export type ResultadoPausa = { ok: true; duracion_s: number } | { ok: false; detalles: DetalleError[] };

/**
 * Valida el cuerpo de `POST /api/pausa`: `duracion_s` obligatorio, entero y dentro de
 * rango, y ningún otro campo. Mismos motivos que el firmware.
 */
export function validarPausa(cuerpo: unknown): ResultadoPausa {
  if (typeof cuerpo !== "object" || cuerpo === null || Array.isArray(cuerpo)) {
    return { ok: false, detalles: [{ campo: "", motivo: "el cuerpo debe ser un objeto" }] };
  }
  const detalles: DetalleError[] = [];
  const { duracion_s, ...resto } = cuerpo as Record<string, unknown>;
  for (const campo of Object.keys(resto)) detalles.push({ campo, motivo: "campo desconocido" });
  if (!("duracion_s" in cuerpo)) {
    detalles.push({ campo: "duracion_s", motivo: "falta" });
  } else if (typeof duracion_s !== "number" || !Number.isInteger(duracion_s)) {
    detalles.push({ campo: "duracion_s", motivo: "debe ser un número entero" });
  } else if (duracion_s < PAUSA_MINIMA_S || duracion_s > PAUSA_MAXIMA_S) {
    detalles.push({ campo: "duracion_s", motivo: `debe estar entre ${PAUSA_MINIMA_S} y ${PAUSA_MAXIMA_S}` });
  }
  if (detalles.length > 0) return { ok: false, detalles };
  return { ok: true, duracion_s: duracion_s as number };
}
