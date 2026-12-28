// Cuándo hace fotos sola la cámara de una estación: cada tantos minutos desde una hora, hasta
// otra o todo el día. Funciones puras, sin base ni Node: las usan el planificador
// (src/lib/capturas.ts), el formulario y los tests.

import { partesLocales } from "./zona-horaria";

/** Cada cuánto se puede capturar, en minutos. Todos dividen el día: las horas son las mismas a diario. */
export const PERIODOS_CAPTURA = [15, 30, 60, 120, 180, 240, 360, 480, 720, 1440] as const;

const DIA_MIN = 1440;

export interface HorarioCaptura {
  periodo_min: number;
  /** La primera del día, en minutos desde las 00:00. */
  desde_min: number;
  /** La hora a partir de la que ya no hace más, incluida; `null`, todo el día. Puede ser del día siguiente. */
  hasta_min: number | null;
}

export function esPeriodoCaptura(v: number): boolean {
  return (PERIODOS_CAPTURA as readonly number[]).includes(v);
}

export function textoPeriodo(min: number): string {
  if (min < 60) return `cada ${min} minutos`;
  if (min === 60) return "cada hora";
  if (min === DIA_MIN) return "una al día";
  return `cada ${min / 60} horas`;
}

/** «08:05» → 485; `null` si no es una hora. */
export function leerHora(texto: string): number | null {
  const m = /^(\d{1,2}):(\d{2})$/.exec(texto.trim());
  if (!m || Number(m[1]) > 23 || Number(m[2]) > 59) return null;
  return Number(m[1]) * 60 + Number(m[2]);
}

export function textoHora(min: number): string {
  return `${String(Math.floor(min / 60)).padStart(2, "0")}:${String(min % 60).padStart(2, "0")}`;
}

/** Si en ese minuto del día toca foto. */
export function tocaEnMinuto(h: HorarioCaptura, minuto: number): boolean {
  const pasado = (minuto - h.desde_min + DIA_MIN) % DIA_MIN;
  if (pasado % h.periodo_min !== 0) return false;
  return h.hasta_min === null || pasado <= (h.hasta_min - h.desde_min + DIA_MIN) % DIA_MIN;
}

/** Cuántas fotos hace al día. */
export function fotosAlDia(h: HorarioCaptura): number {
  const franja = h.hasta_min === null ? DIA_MIN - 1 : (h.hasta_min - h.desde_min + DIA_MIN) % DIA_MIN;
  return Math.floor(franja / h.periodo_min) + 1;
}

function tocaEn(h: HorarioCaptura, t_s: number, zona: string): boolean {
  const p = partesLocales(t_s, zona);
  return tocaEnMinuto(h, p.hora * 60 + p.minuto);
}

/**
 * El instante de la captura que toca ahora: el más reciente dentro de los últimos `margen_min`
 * minutos, o `null`. El margen deja reintentar si la cámara no contesta a la primera, sin
 * hacer a las diez la foto de las ocho.
 */
export function capturaPendiente(h: HorarioCaptura, ahora_s: number, zona: string, margen_min = 10): number | null {
  const minuto = Math.floor(ahora_s / 60) * 60;
  for (let i = 0; i < margen_min; i++) if (tocaEn(h, minuto - i * 60, zona)) return minuto - i * 60;
  return null;
}

/** El instante de la próxima captura. */
export function proximaCaptura(h: HorarioCaptura, ahora_s: number, zona: string): number | null {
  const minuto = Math.floor(ahora_s / 60) * 60;
  // Dos días: con el cambio de hora, una hora concreta puede faltar un día.
  for (let i = 1; i <= 2 * DIA_MIN; i++) if (tocaEn(h, minuto + i * 60, zona)) return minuto + i * 60;
  return null;
}
