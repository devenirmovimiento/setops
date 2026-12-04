// «Fuera de servicio» tal como lo define docs/api.md («/api/servicio»). La autoridad es
// el firmware (lib/setops_core/src/api.cpp); esta copia la usan el simulador y la web para
// no enviar lo que la estación va a rechazar.

import type { DetalleError } from "./tipos";

export type ResultadoServicio = { ok: true; fuera_de_servicio: boolean } | { ok: false; detalles: DetalleError[] };

/**
 * Valida el cuerpo de `PUT /api/servicio`: `fuera_de_servicio` obligatorio y booleano de
 * verdad (ni `1` ni `"true"`), y ningún otro campo. Mismos motivos que el firmware.
 */
export function validarServicio(cuerpo: unknown): ResultadoServicio {
  if (typeof cuerpo !== "object" || cuerpo === null || Array.isArray(cuerpo)) {
    return { ok: false, detalles: [{ campo: "", motivo: "el cuerpo debe ser un objeto" }] };
  }
  const detalles: DetalleError[] = [];
  const { fuera_de_servicio, ...resto } = cuerpo as Record<string, unknown>;
  for (const campo of Object.keys(resto)) detalles.push({ campo, motivo: "campo desconocido" });
  if (!("fuera_de_servicio" in cuerpo)) {
    detalles.push({ campo: "fuera_de_servicio", motivo: "falta" });
  } else if (typeof fuera_de_servicio !== "boolean") {
    detalles.push({ campo: "fuera_de_servicio", motivo: "debe ser true o false" });
  }
  if (detalles.length > 0) return { ok: false, detalles };
  return { ok: true, fuera_de_servicio: fuera_de_servicio as boolean };
}
