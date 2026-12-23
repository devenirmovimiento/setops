// Autoajuste de la ráfaga de niebla (capacidad `autoajuste_rafaga`, ajuste
// `atomizadores_autoajuste`). Solo del simulador: copia de `AutoajusteRafaga` del firmware
// (firmware/lib/setops_core/src/autoajuste.h y .cpp), con sus mismas constantes. Si cambia
// allí, cambia aquí. Contrato: docs/api.md, «Autoajuste de la ráfaga».

/** Puntos de HR por segundo de niebla que se suponen antes de medir: alto, primera ráfaga corta. */
export const GANANCIA_INICIAL_PCT_S = 1;
export const GANANCIA_MINIMA_PCT_S = 0.05;
export const GANANCIA_MAXIMA_PCT_S = 5;
/** Una medida no mueve la ganancia más que esto en un ciclo. */
const CAMBIO_MAXIMO_POR_CICLO = 2;
const PESO_MEDIDA = 0.5;
/** Se apunta algo por debajo del objetivo: lo que falte lo pone la ráfaga siguiente. */
const FRACCION_DEL_CAMINO = 0.8;
export const RAFAGA_AUTO_MINIMA_S = 2;
/** Reposo tras la ráfaga si el de la caja es 0. */
export const REPOSO_AUTO_S = 60;
const NIEBLA_MINIMA_PARA_APRENDER_S = 2;

const acotar = (v: number, min: number, max: number) => Math.min(max, Math.max(min, v));

export class AutoajusteRafaga {
  ganancia_pct_s = GANANCIA_INICIAL_PCT_S;
  /** Ráfagas medidas desde el arranque. */
  ciclos = 0;
  /** Lo que dura la última ráfaga calculada (0 si aún ninguna). */
  rafaga_s = 0;
  private abierto = false;
  private inicio_pct = 0;
  private maximo_pct = 0;
  private niebla_s = 0;
  private ultimo_s = 0;
  private finNiebla_s = 0;

  /** Empieza una ráfaga con esa humedad y devuelve cuánto debe durar. */
  empezar(humedad: number, objetivo: number, maximo_s: number, ahora_s: number): number {
    const segundos = Math.round((Math.max(0, objetivo - humedad) * FRACCION_DEL_CAMINO) / this.ganancia_pct_s);
    this.rafaga_s = acotar(segundos, Math.min(RAFAGA_AUTO_MINIMA_S, maximo_s), maximo_s);
    this.abierto = true;
    this.inicio_pct = this.maximo_pct = humedad;
    this.niebla_s = 0;
    this.ultimo_s = this.finNiebla_s = ahora_s;
    return this.rafaga_s;
  }

  /**
   * En cada ciclo del lazo, antes de decidir: `atomizando` es lo que hicieron los
   * atomizadores desde la llamada anterior. Tras `reposo_s` sin niebla, mide y aprende.
   */
  observar(humedad: number, atomizando: boolean, ahora_s: number, reposo_s: number): void {
    if (!this.abierto) return;
    const paso = ahora_s - this.ultimo_s;
    this.ultimo_s = ahora_s;
    this.maximo_pct = Math.max(this.maximo_pct, humedad);
    if (atomizando) {
      this.niebla_s += paso;
      this.finNiebla_s = ahora_s;
      return;
    }
    if (this.niebla_s === 0 || ahora_s - this.finNiebla_s < reposo_s) return;

    this.abierto = false;
    if (this.niebla_s < NIEBLA_MINIMA_PARA_APRENDER_S) return;
    const g = this.ganancia_pct_s;
    const medida = (this.maximo_pct - this.inicio_pct) / this.niebla_s;
    const nueva =
      this.ciclos === 0
        ? medida
        : (1 - PESO_MEDIDA) * g + PESO_MEDIDA * acotar(medida, g / CAMBIO_MAXIMO_POR_CICLO, g * CAMBIO_MAXIMO_POR_CICLO);
    this.ganancia_pct_s = acotar(nueva, GANANCIA_MINIMA_PCT_S, GANANCIA_MAXIMA_PCT_S);
    this.ciclos++;
  }

  /**
   * Algo ajeno a la ráfaga (pausa, SHT45 caído, modo manual, prueba, un ventilador de
   * extracción en marcha): el ciclo no cuenta.
   */
  cancelar(): void {
    this.abierto = false;
  }
}
