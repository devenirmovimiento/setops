// El tiempo en consigna del periodo anterior, para comparar el de «Histórico» con él: «▲ 3
// puntos más que las 24 h anteriores» (el texto, en `diferenciaConsigna` de src/lib/medida.ts).
// El periodo anterior es pasado y no cambia en cada refresco de 5 s: se guarda en una caché
// del proceso por cubo del rango (un minuto en 24 h, media hora en 30 días).

import type { DatabaseSync } from "node:sqlite";
import { estadisticasIntervalo, VARIABLES_CLIMA, type VariableClima } from "./estadisticas";
import { RANGOS_HISTORICO, type RangoHistorico } from "./historico";

/** Porcentaje del tiempo en consigna de cada magnitud; `null` sin datos o recortado por la retención. */
export type ConsignaPeriodo = Record<VariableClima, number | null>;

/** Cómo se llama el periodo anterior de cada rango, detrás de «que». */
export const NOMBRE_PERIODO_ANTERIOR: Record<RangoHistorico, string> = {
  "24h": "las 24 h anteriores",
  "7d": "los 7 días anteriores",
  "30d": "los 30 días anteriores",
  "90d": "los 90 días anteriores",
  "1a": "el año anterior",
};

/** El tiempo en consigna de `[desde_s, hasta_s)`, a `null` donde falta o lo recorta la retención. */
export function consignaPeriodo(estacionId: number, desde_s: number, hasta_s: number, db?: DatabaseSync): ConsignaPeriodo {
  const e = estadisticasIntervalo(estacionId, desde_s, hasta_s, db);
  return Object.fromEntries(VARIABLES_CLIMA.map((v) => [v, e.recortado ? null : e[v].en_consigna_pct])) as ConsignaPeriodo;
}

/**
 * Guarda el tiempo en consigna del periodo anterior de cada estación y duración. El periodo
 * termina al inicio del cubo en que empieza el de ahora: dentro del mismo cubo es el mismo
 * intervalo y no se vuelve a consultar.
 */
export class CacheConsignaAnterior {
  private readonly entradas = new Map<string, { fin: number; valor: ConsignaPeriodo }>();

  constructor(private readonly calcular: typeof consignaPeriodo = consignaPeriodo) {}

  obtener(estacionId: number, rango: RangoHistorico, desde_s: number, db?: DatabaseSync): ConsignaPeriodo {
    const { segundos, cubo_s } = RANGOS_HISTORICO[rango];
    const fin = Math.floor(desde_s / cubo_s) * cubo_s;
    const clave = `${estacionId}:${rango}`;
    const e = this.entradas.get(clave);
    if (e && e.fin === fin) return e.valor;
    const valor = this.calcular(estacionId, fin - segundos, fin, db);
    this.entradas.set(clave, { fin, valor });
    return valor;
  }

  /** Olvida lo guardado de una estación (o de todas). */
  olvidar(estacionId?: number): void {
    if (estacionId === undefined) this.entradas.clear();
    else for (const k of this.entradas.keys()) if (k.startsWith(`${estacionId}:`)) this.entradas.delete(k);
  }
}

const global_ = globalThis as unknown as { __setopsCacheConsignaAnterior?: CacheConsignaAnterior };

/** El tiempo en consigna del periodo anterior al de «Histórico», con la caché del proceso. */
export function consignaAnteriorEnCache(estacionId: number, rango: RangoHistorico, desde_s: number): ConsignaPeriodo {
  global_.__setopsCacheConsignaAnterior ??= new CacheConsignaAnterior();
  return global_.__setopsCacheConsignaAnterior.obtener(estacionId, rango, desde_s);
}

/** Olvida lo guardado de una estación (o de todas): para cuando se rellenan lecturas del pasado. */
export function olvidarConsignaAnteriorEnCache(estacionId?: number): void {
  global_.__setopsCacheConsignaAnterior?.olvidar(estacionId);
}
