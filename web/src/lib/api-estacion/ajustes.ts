// Validación de los ajustes de la instalación tal como los define docs/api.md
// («/api/ajustes»). La autoridad es el firmware (lib/setops_core/src/ajustes.cpp); esta
// copia la usan el simulador y la web para avisar antes de enviar. Si cambian los
// rangos, cambian en los tres sitios a la vez.

import { IDS_ACTUADOR, LUGARES_SONDA, type Ajustes, type DetalleError, type IdActuador } from "./tipos";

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
 * La ráfaga y el reposo de la niebla como ajustes de la caja (capacidad `rafagas_caja`, firmware
 * 0.29.0): enteros, en segundos.
 */
export const RAFAGA_MINIMA_S = 5;
export const RAFAGA_MAXIMA_S = 600;
export const REPOSO_MINIMO_S = 0;
export const REPOSO_MAXIMO_S = 600;

/** Límites de la corrección de calibración del SHT45: de −límite a +límite. */
export const CORRECCION_HUMEDAD_MAXIMA_PCT = 10;
export const CORRECCION_TEMPERATURA_MAXIMA_C = 3;

/** Los dos campos de la corrección del SHT45, con su límite. */
export const CAMPOS_CORRECCION = {
  correccion_humedad_pct: CORRECCION_HUMEDAD_MAXIMA_PCT,
  correccion_temperatura_c: CORRECCION_TEMPERATURA_MAXIMA_C,
} as const;
export type CampoCorreccion = keyof typeof CAMPOS_CORRECCION;

/**
 * Los dos campos de la corrección del segundo sensor de clima (capacidad `clima_2`), con los
 * mismos límites que los del SHT45.
 */
export const CAMPOS_CORRECCION_2 = {
  correccion_humedad_2_pct: CORRECCION_HUMEDAD_MAXIMA_PCT,
  correccion_temperatura_2_c: CORRECCION_TEMPERATURA_MAXIMA_C,
} as const;
export type CampoCorreccion2 = keyof typeof CAMPOS_CORRECCION_2;

/**
 * Límite de la corrección de calibración de la sonda del sustrato (`correccion_sustrato_c`):
 * de −10 a 10 °C. Más ancho que el del SHT45: hay DS18B20 no originales que se desvían varios
 * grados con una diferencia fija.
 */
export const CORRECCION_SUSTRATO_MAXIMA_C = 10;

/**
 * La lectura de la sonda del sustrato con la corrección sumada, como la publica el firmware
 * (`corregir_sustrato`): a cuatro decimales (la sonda da dieciseisavos) y, con la corrección a
 * 0, la medida tal cual.
 */
export function corregirSustrato(medido_c: number, correccion_c: number): number {
  if (correccion_c === 0) return medido_c;
  return Math.round((medido_c + correccion_c) * 10000) / 10000 + 0;
}

/**
 * Valida una corrección de calibración como el firmware (`asignar_correccion`): un número de
 * −limite a +limite con un decimal como mucho. Devuelve el motivo del error o el valor limpio.
 */
function validarCorreccion(valor: unknown, limite: number): { motivo: string } | { valor: number } {
  if (typeof valor !== "number" || !Number.isFinite(valor)) return { motivo: "debe ser un número" };
  if (valor < -limite || valor > limite) return { motivo: `debe estar entre -${limite} y ${limite}` };
  if (Math.abs(valor * 10 - Math.round(valor * 10)) > 1e-6) return { motivo: "debe tener un decimal como mucho" };
  // Sin ruido binario ni «-0».
  return { valor: Math.round(valor * 10) / 10 + 0 };
}

/**
 * La lectura del SHT45 con la corrección sumada, como la publica el firmware
 * (`corregir_sht45`): con un decimal y la humedad recortada a 0–100 %.
 */
export function corregirSht45(
  medido: { humedad_pct: number; temperatura_c: number },
  correccion: { humedad_pct: number; temperatura_c: number },
): { humedad_pct: number; temperatura_c: number } {
  const r1 = (n: number) => Math.round(n * 10) / 10 + 0;
  return {
    humedad_pct: r1(Math.min(100, Math.max(0, medido.humedad_pct + correccion.humedad_pct))),
    temperatura_c: r1(medido.temperatura_c + correccion.temperatura_c),
  };
}

export const MOTIVO_POLARIDAD_INVALIDA =
  "debe ser una lista con atomizador_a, atomizador_b, ventilador o calentador, sin repetir";

/**
 * Lee `salidas_activas_bajo`: una lista de ids de actuador sin repetir. La devuelve en el
 * orden de la API (atomizador_a… calentador), o `null` si no vale.
 */
export function leerSalidasActivasBajo(v: unknown): IdActuador[] | null {
  if (!Array.isArray(v)) return null;
  const ids: readonly string[] = IDS_ACTUADOR;
  if (v.some((x) => typeof x !== "string" || !ids.includes(x))) return null;
  if (new Set(v).size !== v.length) return null;
  return IDS_ACTUADOR.filter((id) => v.includes(id));
}

/** `true` si las dos listas marcan las mismas salidas, en el orden que sea. */
export function mismasSalidas(a: readonly string[], b: readonly string[]): boolean {
  return a.length === b.length && a.every((id) => b.includes(id));
}

/** `true` si un valor de los ajustes (escalar o la lista de salidas) es igual a otro. */
export function mismoValorDeAjuste(a: unknown, b: unknown): boolean {
  if (Array.isArray(a) && Array.isArray(b)) return mismasSalidas(a, b);
  return a === b;
}

/**
 * Valores de fábrica de un firmware con las capacidades `deposito`, `sustrato`,
 * `ventilador_pwm`, `autoajuste_rafaga`, `correccion_sht45`, `correccion_sustrato`, `clima_2` y
 * `polaridad`: con calentador, a nivel del mar, sin autocalibración del CO₂, sin sensor de
 * nivel en el depósito, sin sonda en el sustrato, con el ventilador al 100 %, con el
 * autoajuste de la ráfaga, el SHT45 y la sonda sin corrección y todas las salidas activas a
 * nivel alto. La ráfaga y el reposo de un firmware con `rafagas_caja` van aparte
 * (`RAFAGA_CAJA_DE_FABRICA`): el simulador los lleva fuera de estos ajustes.
 */
export const AJUSTES_DE_FABRICA: Ajustes = {
  calentador_instalado: true,
  altitud_m: 0,
  co2_autocalibracion: false,
  deposito_sensor: false,
  sonda_sustrato: false,
  ventilador_potencia_pct: VENTILADOR_POTENCIA_MAXIMA_PCT,
  atomizadores_autoajuste: true,
  correccion_humedad_pct: 0,
  correccion_temperatura_c: 0,
  correccion_sustrato_c: 0,
  correccion_humedad_2_pct: 0,
  correccion_temperatura_2_c: 0,
  sonda_sustrato_en: "sustrato",
  salidas_activas_bajo: [],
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
  const { sonda_sustrato: _sin, sonda_sustrato_en: _lugar, ...resto } = a;
  void _sin;
  void _lugar;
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

/** `true` si esos ajustes traen `atomizadores_autoajuste` (firmware con la capacidad `autoajuste_rafaga`). */
export function conAutoajuste(a: Ajustes): a is Ajustes & { atomizadores_autoajuste: boolean } {
  return a.atomizadores_autoajuste !== undefined;
}

/** Los mismos ajustes sin `atomizadores_autoajuste`, como los da un firmware sin la capacidad `autoajuste_rafaga`. */
export function sinAutoajuste(a: Ajustes): Ajustes {
  const { atomizadores_autoajuste: _sin, ...resto } = a;
  void _sin;
  return resto;
}

/** De fábrica en un firmware con la capacidad `rafagas_caja` (0.29.0): 30 s de niebla y 90 s de reposo. */
export const RAFAGA_CAJA_DE_FABRICA = { atomizadores_rafaga_s: 30, atomizadores_reposo_s: 90 } as const;

/**
 * `true` si esos ajustes traen la ráfaga y el reposo de la niebla (firmware con la capacidad
 * `rafagas_caja`): entonces se editan aquí y no en las consignas.
 */
export function conRafagaCaja(
  a: Ajustes,
): a is Ajustes & { atomizadores_rafaga_s: number; atomizadores_reposo_s: number } {
  return a.atomizadores_rafaga_s !== undefined && a.atomizadores_reposo_s !== undefined;
}

/** Los mismos ajustes sin la ráfaga ni el reposo, como los da un firmware sin la capacidad `rafagas_caja`. */
export function sinRafagaCaja(a: Ajustes): Ajustes {
  const { atomizadores_rafaga_s: _r, atomizadores_reposo_s: _p, ...resto } = a;
  void _r;
  void _p;
  return resto;
}

/** `true` si esos ajustes traen la corrección del SHT45 (firmware con la capacidad `correccion_sht45`). */
export function conCorreccionSht45(
  a: Ajustes,
): a is Ajustes & { correccion_humedad_pct: number; correccion_temperatura_c: number } {
  return a.correccion_humedad_pct !== undefined && a.correccion_temperatura_c !== undefined;
}

/** Los mismos ajustes sin la corrección del SHT45, como los da un firmware sin la capacidad `correccion_sht45`. */
export function sinCorreccionSht45(a: Ajustes): Ajustes {
  const { correccion_humedad_pct: _h, correccion_temperatura_c: _t, ...resto } = a;
  void _h;
  void _t;
  return resto;
}

/** `true` si esos ajustes traen `correccion_sustrato_c` (firmware con la capacidad `correccion_sustrato`). */
export function conCorreccionSustrato(a: Ajustes): a is Ajustes & { correccion_sustrato_c: number } {
  return a.correccion_sustrato_c !== undefined;
}

/** Los mismos ajustes sin `correccion_sustrato_c`, como los da un firmware sin la capacidad `correccion_sustrato`. */
export function sinCorreccionSustrato(a: Ajustes): Ajustes {
  const { correccion_sustrato_c: _sin, ...resto } = a;
  void _sin;
  return resto;
}

/** `true` si esos ajustes traen la corrección del segundo sensor de clima (firmware con la capacidad `clima_2`). */
export function conCorreccionClima2(
  a: Ajustes,
): a is Ajustes & { correccion_humedad_2_pct: number; correccion_temperatura_2_c: number } {
  return a.correccion_humedad_2_pct !== undefined && a.correccion_temperatura_2_c !== undefined;
}

/** Los mismos ajustes sin la corrección del segundo sensor de clima, como los da un firmware sin la capacidad `clima_2`. */
export function sinCorreccionClima2(a: Ajustes): Ajustes {
  const { correccion_humedad_2_pct: _h, correccion_temperatura_2_c: _t, ...resto } = a;
  void _h;
  void _t;
  return resto;
}

/** Los mismos ajustes sin `sonda_sustrato_en`, como los da un firmware sin la capacidad `ph_ec`. */
export function sinLugarSonda(a: Ajustes): Ajustes {
  const { sonda_sustrato_en: _sin, ...resto } = a;
  void _sin;
  return resto;
}

/** `true` si esos ajustes traen `salidas_activas_bajo` (firmware con la capacidad `polaridad`). */
export function conPolaridad(a: Ajustes): a is Ajustes & { salidas_activas_bajo: IdActuador[] } {
  return a.salidas_activas_bajo !== undefined;
}

/** Los mismos ajustes sin `salidas_activas_bajo`, como los da un firmware sin la capacidad `polaridad`. */
export function sinPolaridad(a: Ajustes): Ajustes {
  const { salidas_activas_bajo: _sin, ...resto } = a;
  void _sin;
  return resto;
}

/**
 * Los valores de fábrica con los mismos campos opcionales que trae `visto` (lo que un
 * firmware dio en su `GET /api/ajustes`): sin `deposito_sensor`, sin `sonda_sustrato`, sin
 * `ventilador_potencia_pct`, sin `atomizadores_autoajuste`, sin la corrección del SHT45, sin
 * la de la sonda del sustrato, sin la del segundo sensor de clima, sin `sonda_sustrato_en` o sin `salidas_activas_bajo` si ese firmware no los conoce, y con
 * la ráfaga y el reposo de la caja si los trae (capacidad `rafagas_caja`).
 */
export function ajustesDeFabricaComo(visto: unknown): Ajustes {
  let base = AJUSTES_DE_FABRICA;
  if (!esObjeto(visto) || !("deposito_sensor" in visto)) base = sinSensorDeposito(base);
  if (!esObjeto(visto) || !("sonda_sustrato" in visto)) base = sinSondaSustrato(base);
  if (!esObjeto(visto) || !("ventilador_potencia_pct" in visto)) base = sinPotenciaVentilador(base);
  if (!esObjeto(visto) || !("atomizadores_autoajuste" in visto)) base = sinAutoajuste(base);
  if (esObjeto(visto) && "atomizadores_rafaga_s" in visto && "atomizadores_reposo_s" in visto) {
    base = { ...base, ...RAFAGA_CAJA_DE_FABRICA };
  }
  if (!esObjeto(visto) || !("correccion_humedad_pct" in visto) || !("correccion_temperatura_c" in visto)) {
    base = sinCorreccionSht45(base);
  }
  if (!esObjeto(visto) || !("correccion_sustrato_c" in visto)) base = sinCorreccionSustrato(base);
  if (!esObjeto(visto) || !("correccion_humedad_2_pct" in visto) || !("correccion_temperatura_2_c" in visto)) {
    base = sinCorreccionClima2(base);
  }
  if (!esObjeto(visto) || !("sonda_sustrato_en" in visto)) base = sinLugarSonda(base);
  if (!esObjeto(visto) || !("salidas_activas_bajo" in visto)) base = sinPolaridad(base);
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
      case "atomizadores_autoajuste":
        // Y con la capacidad `autoajuste_rafaga`.
        if (!conAutoajuste(actuales)) detalles.push({ campo, motivo: "campo desconocido" });
        else if (typeof valor !== "boolean") detalles.push({ campo, motivo: "debe ser true o false" });
        else resultado.atomizadores_autoajuste = valor;
        break;
      case "atomizadores_rafaga_s":
      case "atomizadores_reposo_s": {
        // Y con la capacidad `rafagas_caja`. La regla del reposo frente a la pausa de seguridad
        // de las consignas de día y de noche la aplica la estación, que las tiene a mano.
        if (!conRafagaCaja(actuales)) {
          detalles.push({ campo, motivo: "campo desconocido" });
          break;
        }
        const [min, max] =
          campo === "atomizadores_rafaga_s" ? [RAFAGA_MINIMA_S, RAFAGA_MAXIMA_S] : [REPOSO_MINIMO_S, REPOSO_MAXIMO_S];
        if (typeof valor !== "number" || !Number.isInteger(valor)) detalles.push({ campo, motivo: "debe ser un número entero" });
        else if (valor < min || valor > max) detalles.push({ campo, motivo: `debe estar entre ${min} y ${max}` });
        else resultado[campo] = valor;
        break;
      }
      case "correccion_humedad_pct":
      case "correccion_temperatura_c": {
        // Y con la capacidad `correccion_sht45`.
        if (!conCorreccionSht45(actuales)) {
          detalles.push({ campo, motivo: "campo desconocido" });
          break;
        }
        const r = validarCorreccion(valor, CAMPOS_CORRECCION[campo]);
        if ("motivo" in r) detalles.push({ campo, motivo: r.motivo });
        else resultado[campo] = r.valor;
        break;
      }
      case "correccion_sustrato_c": {
        // Y con la capacidad `correccion_sustrato`.
        if (!conCorreccionSustrato(actuales)) {
          detalles.push({ campo, motivo: "campo desconocido" });
          break;
        }
        const r = validarCorreccion(valor, CORRECCION_SUSTRATO_MAXIMA_C);
        if ("motivo" in r) detalles.push({ campo, motivo: r.motivo });
        else resultado.correccion_sustrato_c = r.valor;
        break;
      }
      case "correccion_humedad_2_pct":
      case "correccion_temperatura_2_c": {
        // Y con la capacidad `clima_2`.
        if (!conCorreccionClima2(actuales)) {
          detalles.push({ campo, motivo: "campo desconocido" });
          break;
        }
        const r = validarCorreccion(valor, CAMPOS_CORRECCION_2[campo]);
        if ("motivo" in r) detalles.push({ campo, motivo: r.motivo });
        else resultado[campo] = r.valor;
        break;
      }
      case "sonda_sustrato_en": {
        // Y con la capacidad `ph_ec`.
        const lugar = LUGARES_SONDA.find((l) => l === valor);
        if (actuales.sonda_sustrato_en === undefined) detalles.push({ campo, motivo: "campo desconocido" });
        else if (!lugar) detalles.push({ campo, motivo: "debe ser sustrato o deposito" });
        else resultado.sonda_sustrato_en = lugar;
        break;
      }
      case "salidas_activas_bajo": {
        // Y con la capacidad `polaridad`.
        const salidas = leerSalidasActivasBajo(valor);
        if (!conPolaridad(actuales)) detalles.push({ campo, motivo: "campo desconocido" });
        else if (salidas === null) detalles.push({ campo, motivo: MOTIVO_POLARIDAD_INVALIDA });
        else resultado.salidas_activas_bajo = salidas;
        break;
      }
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
