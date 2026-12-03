// Validación de los ajustes de la instalación tal como los define docs/api.md
// («/api/ajustes»). La autoridad es el firmware (lib/setops_core/src/ajustes.cpp); esta
// copia la usan el simulador y la web para avisar antes de enviar. Si cambian los
// rangos, cambian en los tres sitios a la vez.

import type { Ajustes, DetalleError } from "./tipos";

export const ALTITUD_MINIMA_M = 0;
export const ALTITUD_MAXIMA_M = 3000;

/** Valores de fábrica: con calentador, a nivel del mar y sin autocalibración del CO₂. */
export const AJUSTES_DE_FABRICA: Ajustes = {
  calentador_instalado: true,
  altitud_m: 0,
  co2_autocalibracion: false,
};

export type ResultadoAjustes = { ok: true; ajustes: Ajustes } | { ok: false; detalles: DetalleError[] };

function esObjeto(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

/**
 * Combina un cambio (todo o parte) con los ajustes actuales y lo valida. Todo o nada: si
 * hay algún error no devuelve ajustes. Mismos campos y motivos que el firmware.
 */
export function combinarYValidarAjustes(actuales: Ajustes, cambio: unknown): ResultadoAjustes {
  if (!esObjeto(cambio)) {
    return { ok: false, detalles: [{ campo: "", motivo: "el cuerpo debe ser un objeto" }] };
  }
  const detalles: DetalleError[] = [];
  const resultado: Ajustes = { ...actuales };

  for (const [campo, valor] of Object.entries(cambio)) {
    switch (campo) {
      case "calentador_instalado":
      case "co2_autocalibracion":
        if (typeof valor !== "boolean") detalles.push({ campo, motivo: "debe ser true o false" });
        else resultado[campo] = valor;
        break;
      case "altitud_m":
        if (typeof valor !== "number" || !Number.isInteger(valor)) {
          detalles.push({ campo, motivo: "debe ser un número entero" });
        } else if (valor < ALTITUD_MINIMA_M || valor > ALTITUD_MAXIMA_M) {
          detalles.push({ campo, motivo: `debe estar entre ${ALTITUD_MINIMA_M} y ${ALTITUD_MAXIMA_M}` });
        } else {
          resultado.altitud_m = valor;
        }
        break;
      default:
        detalles.push({ campo, motivo: "campo desconocido" });
    }
  }

  if (detalles.length > 0) return { ok: false, detalles };
  return { ok: true, ajustes: resultado };
}
