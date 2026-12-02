// Geometría de las gráficas del histórico: tramos continuos, escala del eje Y y marcas
// del eje X. Separado del componente para poder probarlo.

import { instanteLocal, partesLocales } from "./zona-horaria";

export interface PuntoSerie {
  t: number;
  v: number | null;
}

/**
 * Parte la serie en tramos continuos. Un valor nulo o un salto de más de `huecoMax_s`
 * entre dos puntos (estación caída, web apagada) corta la línea.
 */
export function tramos<P extends PuntoSerie>(puntos: P[], huecoMax_s: number): P[][] {
  const resultado: P[][] = [];
  let actual: P[] = [];
  let anterior: P | null = null;
  for (const p of puntos) {
    if (p.v === null) {
      if (actual.length) resultado.push(actual);
      actual = [];
      anterior = null;
      continue;
    }
    if (anterior && p.t - anterior.t > huecoMax_s) {
      resultado.push(actual);
      actual = [];
    }
    actual.push(p);
    anterior = p;
  }
  if (actual.length) resultado.push(actual);
  return resultado;
}

/** Paso «bonito» (1, 2, 2,5 o 5 × 10ⁿ) para unas `n` divisiones. */
function pasoBonito(rango: number, n: number): number {
  const bruto = rango / n;
  const base = 10 ** Math.floor(Math.log10(bruto));
  for (const m of [1, 2, 2.5, 5, 10]) if (m * base >= bruto) return m * base;
  return 10 * base;
}

/** Dominio y marcas del eje Y que abarcan todos los valores, con algo de margen. */
export function escalaY(valores: number[], minimoRango: number): { min: number; max: number; marcas: number[] } {
  if (valores.length === 0) return { min: 0, max: 1, marcas: [0, 1] };
  let min = Math.min(...valores);
  let max = Math.max(...valores);
  if (max - min < minimoRango) {
    const centro = (max + min) / 2;
    min = centro - minimoRango / 2;
    max = centro + minimoRango / 2;
  }
  const paso = pasoBonito(max - min, 4);
  min = Math.floor(min / paso) * paso;
  max = Math.ceil(max / paso) * paso;
  const marcas: number[] = [];
  for (let v = min; v <= max + paso / 2; v += paso) marcas.push(Number(v.toFixed(6)));
  return { min, max, marcas };
}

/**
 * Marcas del eje X en la hora de reloj de `zona`: cada 4 h (00, 04, 08…) en 24 h, cada
 * medianoche en 7 días y cada 5 medianoches en 30 días. Devuelve segundos Unix. No
 * depende de la zona del proceso, y los días de cambio de hora siguen el reloj local.
 */
export function marcasX(desde_s: number, hasta_s: number, zona: string): number[] {
  const duracion = hasta_s - desde_s;
  const marcas: number[] = [];
  if (duracion <= 2 * 86_400) {
    // Todas las zonas actuales desfasan UTC en múltiplos de 15 min: basta con mirar
    // cada cuarto de hora qué hora marca el reloj local.
    const CUARTO = 900;
    for (let t = Math.ceil(desde_s / CUARTO) * CUARTO; t <= hasta_s; t += CUARTO) {
      const p = partesLocales(t, zona);
      if (p.minuto === 0 && p.segundo === 0 && p.hora % 4 === 0) marcas.push(t);
    }
  } else {
    const cada = duracion <= 10 * 86_400 ? 1 : 5;
    const inicio = partesLocales(desde_s, zona);
    for (let n = 1; ; n += cada) {
      const t = instanteLocal(inicio.anio, inicio.mes, inicio.dia + n, 0, zona);
      if (t > hasta_s) break;
      marcas.push(t);
    }
  }
  return marcas;
}

/** Etiqueta del eje X en la hora de reloj de `zona`: «08:00» con hora, «3 dic» sin ella. */
export function etiquetaX(t: number, conHora: boolean, zona: string): string {
  const opciones: Intl.DateTimeFormatOptions = conHora
    ? { hour: "2-digit", minute: "2-digit", hourCycle: "h23" }
    : { day: "numeric", month: "short" };
  return new Intl.DateTimeFormat("es-ES", { ...opciones, timeZone: zona }).format(new Date(t * 1000));
}
