// Contraste entre el sensor de clima principal y el segundo (`sensores.clima_2`, firmware 0.48.0):
// cuánto pueden separarse dos sensores sanos que miden el mismo aire, y por tanto a partir de
// cuánto se avisa de que uno de los dos miente. Lógica pura: la regla `clima_discrepa` de
// src/lib/alertas.ts la aplica a las lecturas guardadas, y la ayuda de la web enseña estas cifras.
//
// El umbral sale de la exactitud que da la hoja de datos de cada modelo, no de una cifra fija:
//
//   humedad:      exactitud del principal + exactitud del segundo
//                 + `DERIVA_HUMEDAD_ALTA_PCT` si los dos están por encima del 80 %
//   temperatura:  exactitud del principal + exactitud del segundo + `MARGEN_SITIO_C`
//
// Dos sensores dentro de su exactitud pueden llevarse, como mucho, la suma de las dos. Por encima
// del 80 % de humedad los sensores capacitivos (SHT45, SHT31) se desvían de forma reversible: la
// hoja de datos del SHT45 admite hasta +3 % tras 60 h seguidas ahí. Uno de los dos puede llevar
// semanas en la caja y el otro estar recién puesto, así que ese desvío se suma al umbral en la
// zona húmeda en vez de avisar de algo que la hoja de datos da por normal. En temperatura, dos
// sensores a pocos centímetros no están exactamente en el mismo aire: de ahí el margen.
//
// Solo se compara un segundo sensor que está **en la caja**: el de fuera mide otro aire.

import type { ModeloClima } from "./api-estacion/modelos-sensor";

/** Exactitud de la humedad de cada modelo (± puntos de %), de su hoja de datos, redondeada hacia arriba en su rango de trabajo. */
export const EXACTITUD_HUMEDAD_PCT: Record<ModeloClima, number> = { sht45: 2, sht31: 2.5, bme280: 3 };
/** Exactitud de la temperatura de cada modelo (± °C). */
export const EXACTITUD_TEMPERATURA_C: Record<ModeloClima, number> = { sht45: 0.2, sht31: 0.3, bme280: 1 };
/** Humedad (%) por encima de la que un sensor capacitivo se desvía con las horas. */
export const HUMEDAD_ALTA_PCT = 80;
/** Lo que admite la hoja de datos del SHT45 tras 60 h por encima de `HUMEDAD_ALTA_PCT` (puntos de %). */
export const DERIVA_HUMEDAD_ALTA_PCT = 3;
/** Lo que pueden llevarse dos sensores sanos por no estar en el mismo punto exacto (°C). */
export const MARGEN_SITIO_C = 0.5;
/** Parte de los minutos de la ventana que han de pasarse del umbral, y hacia el mismo lado, para avisar. */
export const PARTE_SOSTENIDA = 0.9;

export interface UmbralesContraste {
  /** Diferencia de humedad (puntos de %) por encima de la que discrepan, por debajo de `HUMEDAD_ALTA_PCT`. */
  humedad_pct: number;
  /** La misma, con los dos por encima de `HUMEDAD_ALTA_PCT`. */
  humedad_alta_pct: number;
  /** Diferencia de temperatura (°C) por encima de la que discrepan. */
  temperatura_c: number;
}

/** A partir de cuánto discrepan un principal y un segundo de esos modelos. */
export function umbralesContraste(principal: ModeloClima, segundo: ModeloClima): UmbralesContraste {
  const humedad = EXACTITUD_HUMEDAD_PCT[principal] + EXACTITUD_HUMEDAD_PCT[segundo];
  return {
    humedad_pct: humedad,
    humedad_alta_pct: humedad + DERIVA_HUMEDAD_ALTA_PCT,
    // Sin los decimales de sumar en coma flotante (0,2 + 0,3 + 0,5).
    temperatura_c: Math.round((EXACTITUD_TEMPERATURA_C[principal] + EXACTITUD_TEMPERATURA_C[segundo] + MARGEN_SITIO_C) * 10) / 10,
  };
}

/** Una pareja de lecturas del mismo minuto: lo del principal y lo del segundo. */
export interface ParContraste {
  principal: number | null;
  segundo: number | null;
}

export interface VeredictoContraste {
  /** `null`: faltan parejas en la ventana para decir nada. */
  discrepan: boolean | null;
  /** Media de (segundo − principal) en las parejas completas; `null` sin ninguna. */
  diferencia: number | null;
  /** Media del principal y del segundo en esas parejas. */
  principal: number | null;
  segundo: number | null;
  /** El umbral mayor que se ha aplicado (el de humedad alta, si alguna pareja lo estaba). */
  umbral: number | null;
}

/**
 * Si dos series discrepan de forma **sostenida**: casi todas las parejas de la ventana
 * (`PARTE_SOSTENIDA` de `esperadas`) se pasan del umbral y hacia el mismo lado. Un pico, por
 * grande que sea, no llega a esa parte; tampoco una diferencia que cambia de signo (ruido).
 * `umbralDe` da el umbral de cada pareja (el de la humedad depende de lo húmedo que esté).
 */
export function contrastar(pares: readonly ParContraste[], esperadas: number, umbralDe: (par: { principal: number; segundo: number }) => number): VeredictoContraste {
  let n = 0;
  let suma = 0;
  let sumaPrincipal = 0;
  let sumaSegundo = 0;
  let porEncima = 0;
  let porDebajo = 0;
  let umbral: number | null = null;
  for (const p of pares) {
    if (p.principal === null || p.segundo === null) continue;
    const u = umbralDe({ principal: p.principal, segundo: p.segundo });
    const d = p.segundo - p.principal;
    n += 1;
    suma += d;
    sumaPrincipal += p.principal;
    sumaSegundo += p.segundo;
    if (d > u) porEncima += 1;
    else if (d < -u) porDebajo += 1;
    if (umbral === null || u > umbral) umbral = u;
  }
  const necesarias = Math.max(1, Math.ceil(esperadas * PARTE_SOSTENIDA));
  const medias = n === 0 ? { diferencia: null, principal: null, segundo: null } : { diferencia: suma / n, principal: sumaPrincipal / n, segundo: sumaSegundo / n };
  if (n < necesarias) return { discrepan: null, ...medias, umbral };
  return { discrepan: porEncima >= necesarias || porDebajo >= necesarias, ...medias, umbral };
}

/** El umbral de humedad de una pareja: con los dos en la zona húmeda, se le suma la deriva. */
export function umbralHumedadDe(umbrales: UmbralesContraste): (par: { principal: number; segundo: number }) => number {
  return ({ principal, segundo }) => (Math.min(principal, segundo) > HUMEDAD_ALTA_PCT ? umbrales.humedad_alta_pct : umbrales.humedad_pct);
}
