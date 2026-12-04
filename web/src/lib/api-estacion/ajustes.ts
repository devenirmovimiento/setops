// Validación de los ajustes de la instalación tal como los define docs/api.md
// («/api/ajustes»). La autoridad es el firmware (lib/setops_core/src/ajustes.cpp); esta
// copia la usan el simulador y la web para avisar antes de enviar. Si cambian los
// rangos, cambian en los tres sitios a la vez.

import type { Ajustes, DetalleError } from "./tipos";

export const ALTITUD_MINIMA_M = 0;
export const ALTITUD_MAXIMA_M = 3000;

/**
 * Valores de fábrica de un firmware con las capacidades `deposito` y `sustrato`: con
 * calentador, a nivel del mar, sin autocalibración del CO₂, sin sensor de nivel en el
 * depósito y sin sonda en el sustrato.
 */
export const AJUSTES_DE_FABRICA: Ajustes = {
  calentador_instalado: true,
  altitud_m: 0,
  co2_autocalibracion: false,
  deposito_sensor: false,
  sonda_sustrato: false,
};

/** `true` si esos ajustes traen `deposito_sensor` (firmware con la capacidad `deposito`). */
export function conSensorDeposito(a: Ajustes): a is Ajustes & { deposito_sensor: boolean } {
  return a.deposito_sensor !== undefined;
}

/** Los mismos ajustes sin `deposito_sensor`, como los da un firmware sin la capacidad `deposito`. */
export function sinSensorDeposito(a: Ajustes): Ajustes {
  const { deposito_sensor: _sin, ...resto } = a;
  void _sin;
  return resto;
}

/** `true` si esos ajustes traen `sonda_sustrato` (firmware con la capacidad `sustrato`). */
export function conSondaSustrato(a: Ajustes): a is Ajustes & { sonda_sustrato: boolean } {
  return a.sonda_sustrato !== undefined;
}

/** Los mismos ajustes sin `sonda_sustrato`, como los da un firmware sin la capacidad `sustrato`. */
export function sinSondaSustrato(a: Ajustes): Ajustes {
  const { sonda_sustrato: _sin, ...resto } = a;
  void _sin;
  return resto;
}

/**
 * Los valores de fábrica con los mismos campos opcionales que trae `visto` (lo que un
 * firmware dio en su `GET /api/ajustes`): sin `deposito_sensor` o sin `sonda_sustrato` si
 * ese firmware no los conoce.
 */
export function ajustesDeFabricaComo(visto: unknown): Ajustes {
  let base = AJUSTES_DE_FABRICA;
  if (!esObjeto(visto) || !("deposito_sensor" in visto)) base = sinSensorDeposito(base);
  if (!esObjeto(visto) || !("sonda_sustrato" in visto)) base = sinSondaSustrato(base);
  return base;
}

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
      case "deposito_sensor":
        // Un firmware sin la capacidad `deposito` no lo conoce: como cualquier otro campo.
        if (!conSensorDeposito(actuales)) detalles.push({ campo, motivo: "campo desconocido" });
        else if (typeof valor !== "boolean") detalles.push({ campo, motivo: "debe ser true o false" });
        else resultado.deposito_sensor = valor;
        break;
      case "sonda_sustrato":
        // Lo mismo con la capacidad `sustrato`.
        if (!conSondaSustrato(actuales)) detalles.push({ campo, motivo: "campo desconocido" });
        else if (typeof valor !== "boolean") detalles.push({ campo, motivo: "debe ser true o false" });
        else resultado.sonda_sustrato = valor;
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
