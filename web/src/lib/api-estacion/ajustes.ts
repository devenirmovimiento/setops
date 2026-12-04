// Validación de los ajustes de la instalación tal como los define docs/api.md
// («/api/ajustes»). La autoridad es el firmware (lib/setops_core/src/ajustes.cpp); esta
// copia la usan el simulador y la web para avisar antes de enviar. Si cambian los
// rangos, cambian en los tres sitios a la vez.

import type { Ajustes, DetalleError } from "./tipos";

export const ALTITUD_MINIMA_M = 0;
export const ALTITUD_MAXIMA_M = 3000;
export const VENTILADOR_POTENCIA_MINIMA_PCT = 30;
export const VENTILADOR_POTENCIA_MAXIMA_PCT = 100;
export const VENTILADOR_POTENCIA_PASO_PCT = 5;
/** Las potencias que admite `ventilador_potencia_pct`: 30, 35… 100. */
export const POTENCIAS_VENTILADOR: readonly number[] = Array.from(
  { length: (VENTILADOR_POTENCIA_MAXIMA_PCT - VENTILADOR_POTENCIA_MINIMA_PCT) / VENTILADOR_POTENCIA_PASO_PCT + 1 },
  (_, i) => VENTILADOR_POTENCIA_MINIMA_PCT + i * VENTILADOR_POTENCIA_PASO_PCT,
);

/**
 * Valores de fábrica de un firmware con las capacidades `deposito`, `sustrato` y
 * `ventilador_pwm`: con calentador, a nivel del mar, sin autocalibración del CO₂, sin sensor
 * de nivel en el depósito, sin sonda en el sustrato y con el ventilador al 100 %.
 */
export const AJUSTES_DE_FABRICA: Ajustes = {
  calentador_instalado: true,
  altitud_m: 0,
  co2_autocalibracion: false,
  deposito_sensor: false,
  sonda_sustrato: false,
  ventilador_potencia_pct: VENTILADOR_POTENCIA_MAXIMA_PCT,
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

/** `true` si esos ajustes traen `ventilador_potencia_pct` (firmware con la capacidad `ventilador_pwm`). */
export function conPotenciaVentilador(a: Ajustes): a is Ajustes & { ventilador_potencia_pct: number } {
  return a.ventilador_potencia_pct !== undefined;
}

/** Los mismos ajustes sin `ventilador_potencia_pct`, como los da un firmware sin la capacidad `ventilador_pwm`. */
export function sinPotenciaVentilador(a: Ajustes): Ajustes {
  const { ventilador_potencia_pct: _sin, ...resto } = a;
  void _sin;
  return resto;
}

/**
 * Los valores de fábrica con los mismos campos opcionales que trae `visto` (lo que un
 * firmware dio en su `GET /api/ajustes`): sin `deposito_sensor`, sin `sonda_sustrato` o sin
 * `ventilador_potencia_pct` si ese firmware no los conoce.
 */
export function ajustesDeFabricaComo(visto: unknown): Ajustes {
  let base = AJUSTES_DE_FABRICA;
  if (!esObjeto(visto) || !("deposito_sensor" in visto)) base = sinSensorDeposito(base);
  if (!esObjeto(visto) || !("sonda_sustrato" in visto)) base = sinSondaSustrato(base);
  if (!esObjeto(visto) || !("ventilador_potencia_pct" in visto)) base = sinPotenciaVentilador(base);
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
      case "ventilador_potencia_pct":
        // Y con la capacidad `ventilador_pwm`.
        if (!conPotenciaVentilador(actuales)) {
          detalles.push({ campo, motivo: "campo desconocido" });
        } else if (typeof valor !== "number" || !Number.isInteger(valor)) {
          detalles.push({ campo, motivo: "debe ser un número entero" });
        } else if (valor < VENTILADOR_POTENCIA_MINIMA_PCT || valor > VENTILADOR_POTENCIA_MAXIMA_PCT) {
          detalles.push({
            campo,
            motivo: `debe estar entre ${VENTILADOR_POTENCIA_MINIMA_PCT} y ${VENTILADOR_POTENCIA_MAXIMA_PCT}`,
          });
        } else if (valor % VENTILADOR_POTENCIA_PASO_PCT !== 0) {
          detalles.push({ campo, motivo: `debe ser múltiplo de ${VENTILADOR_POTENCIA_PASO_PCT}` });
        } else {
          resultado.ventilador_potencia_pct = valor;
        }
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
