// Lo que la sección «Histórico» de una caja calcula del periodo además de las gráficas: las
// marcas del diario y de las alertas, el tiempo en consigna (y el resto de estadísticas) y
// las salidas añadidas con actividad guardada. La página se refresca cada 5 s y nada de esto
// cambia de un refresco al siguiente, así que se guarda en una caché del proceso con el
// mismo cubo que las gráficas (`CacheHistorico`, src/lib/historico.ts): un minuto en 24 h,
// un día en un año.
//
// Las marcas sí pueden cambiar dentro de un cubo: una cosecha recién apuntada, una alerta que
// salta. Por eso cada entrada recuerda la generación del tablón de avisos
// (`generacionDiario`, src/lib/en-vivo-servidor.ts) con la que se calculó, y se recalcula en
// cuanto se avisa de una anotación, un cambio de fase, una alerta o un suceso de una caja.

import type { DatabaseSync } from "node:sqlite";
import { generacionDiario } from "./en-vivo-servidor";
import { estadisticasIntervalo, type EstadisticasIntervalo } from "./estadisticas";
import { RANGOS_HISTORICO, cuboLocal, salidasGuardadas, type RangoHistorico } from "./historico";
import { marcasHistorico, type MarcaHistorico } from "./marcas-historico";
import type { FuncionSalida } from "./api-estacion/tipos";
import { zonaHoraria } from "./zona-horaria";

export interface PeriodoHistorico {
  /** Las marcas verticales de las gráficas, con tope. */
  marcas: MarcaHistorico[];
  /** Cuántas marcas no se dibujan por el tope. */
  omitidas: number;
  /** Medias, extremos y tiempo en consigna del periodo. */
  estadisticas: EstadisticasIntervalo;
  /** Salidas añadidas con actividad guardada en el periodo. */
  salidas: { id: string; funcion: FuncionSalida | null }[];
}

/** Lo que pide «Histórico» de `[desde_s, hasta_s]`, sin caché. */
export function calcularPeriodoHistorico(
  estacionId: number,
  desde_s: number,
  hasta_s: number,
  db?: DatabaseSync,
): PeriodoHistorico {
  const { marcas, omitidas } = marcasHistorico(estacionId, desde_s, hasta_s, db);
  return {
    marcas,
    omitidas,
    estadisticas: estadisticasIntervalo(estacionId, desde_s, hasta_s, db),
    salidas: salidasGuardadas(estacionId, desde_s, hasta_s, db),
  };
}

/**
 * Guarda `calcularPeriodoHistorico` por estación, rango y zona. Caduca como la de las
 * gráficas (al empezar el cubo siguiente o al pasar `cubo_s` desde el cálculo) y, además,
 * cuando sube la generación del tablón de avisos.
 */
export class CachePeriodoHistorico {
  private readonly entradas = new Map<string, { cubo: number; calculado: number; generacion: number; valor: PeriodoHistorico }>();

  constructor(
    private readonly calcular: typeof calcularPeriodoHistorico = calcularPeriodoHistorico,
    private readonly generacion: () => number = generacionDiario,
  ) {}

  obtener(
    estacionId: number,
    rango: RangoHistorico,
    hasta_s: number,
    zona: string = zonaHoraria(),
    db?: DatabaseSync,
  ): PeriodoHistorico {
    const { cubo_s, horario, segundos } = RANGOS_HISTORICO[rango];
    const clave = `${estacionId}:${rango}:${zona}`;
    const cubo = horario ? cuboLocal(hasta_s, cubo_s, zona).inicio : Math.floor(hasta_s / cubo_s);
    const generacion = this.generacion();
    const e = this.entradas.get(clave);
    if (e && e.cubo === cubo && e.generacion === generacion && hasta_s - e.calculado < cubo_s && hasta_s >= e.calculado) {
      return e.valor;
    }
    const valor = this.calcular(estacionId, hasta_s - segundos, hasta_s, db);
    this.entradas.set(clave, { cubo, calculado: hasta_s, generacion, valor });
    // Fuera lo caducado, para que no crezca con estaciones que ya no se miran.
    for (const [k, v] of this.entradas) {
      const c = RANGOS_HISTORICO[k.split(":")[1] as RangoHistorico].cubo_s;
      if (hasta_s - v.calculado >= c) this.entradas.delete(k);
    }
    return valor;
  }

  /** Olvida lo guardado de una estación (o de todas). */
  olvidar(estacionId?: number): void {
    if (estacionId === undefined) this.entradas.clear();
    else for (const k of this.entradas.keys()) if (k.startsWith(`${estacionId}:`)) this.entradas.delete(k);
  }
}

const global_ = globalThis as unknown as { __setopsCachePeriodoHistorico?: CachePeriodoHistorico };

/** `calcularPeriodoHistorico` del periodo que acaba en `hasta_s`, con la caché del proceso. */
export function periodoHistoricoEnCache(
  estacionId: number,
  rango: RangoHistorico,
  hasta_s: number,
  zona: string = zonaHoraria(),
): PeriodoHistorico {
  global_.__setopsCachePeriodoHistorico ??= new CachePeriodoHistorico();
  return global_.__setopsCachePeriodoHistorico.obtener(estacionId, rango, hasta_s, zona);
}

/** Olvida lo guardado de una estación (o de todas): para cuando se rellenan lecturas del pasado. */
export function olvidarPeriodoHistoricoEnCache(estacionId?: number): void {
  global_.__setopsCachePeriodoHistorico?.olvidar(estacionId);
}
