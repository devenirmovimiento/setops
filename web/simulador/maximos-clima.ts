// Los máximos de humedad y de temperatura que ventilan (firmware 0.33.0), como en el firmware:
// `VigilanteMaximo` de firmware/lib/setops_core/src/control.h. Es de la variable, no de una
// salida: quien la baja hoy es la extracción.

import { maximoDe, regula, type MagnitudConMaximo } from "../src/lib/api-estacion/consignas";
import type { Consignas, FalloSensor } from "../src/lib/api-estacion/tipos";
import { CODIGO_SIN_EFECTO, ORIGEN_HUMEDAD_MAXIMA, ORIGEN_TEMPERATURA_MAXIMA } from "../src/lib/api-estacion/tipos";

/** Lo que tiene que bajar la medida en los ciclos que se vigilan. */
export const BAJADA_MINIMA: Record<MagnitudConMaximo, number> = { humedad: 2, temperatura: 0.5 };

const ORIGEN: Record<MagnitudConMaximo, string> = { humedad: ORIGEN_HUMEDAD_MAXIMA, temperatura: ORIGEN_TEMPERATURA_MAXIMA };
const MENSAJE: Record<MagnitudConMaximo, string> = {
  humedad: "Ventilar no baja la humedad del máximo: puede que el aire de fuera no sea más seco. Se vuelve a intentar cada 30 min",
  temperatura: "Ventilar no baja la temperatura del máximo: puede que el aire de fuera no sea más fresco. Se vuelve a intentar cada 30 min",
};

/** Dónde se deja de ventilar: una banda por debajo del máximo, sin bajar del objetivo si se regula. */
function vuelta(c: Consignas, magnitud: MagnitudConMaximo, maximo: number): number {
  const [objetivo, banda] =
    magnitud === "humedad" ? [c.humedad.objetivo_pct, c.humedad.banda_pct] : [c.temperatura.objetivo_c, c.temperatura.banda_c];
  return regula(c, magnitud) ? Math.max(maximo - banda, objetivo) : maximo - banda;
}

export class VigilanteMaximo {
  /** La medida pasa de su máximo y aún no ha vuelto: lo que la sube no debe encender. */
  alta = false;
  private bajando = false;
  private tramoDesde_s = 0;
  private acumulado_s = 0;
  private ciclos = 0;
  private referencia: number | null = null;
  private bloqueoDesde_s: number | null = null;
  private sinEfectoDesde_s: number | null = null;

  constructor(
    readonly magnitud: MagnitudConMaximo,
    private readonly ciclosSinEfecto: number,
    private readonly bloqueo_s: number,
  ) {}

  private olvidar(): void {
    this.ciclos = 0;
    this.referencia = null;
    this.bloqueoDesde_s = null;
    this.sinEfectoDesde_s = null;
  }

  reiniciar(): void {
    this.alta = this.bajando = false;
    this.acumulado_s = 0;
    this.olvidar();
  }

  /** Al empezar el ciclo. `mide`: el SHT45 va bien y la caja no está parada. */
  decidir(c: Consignas, mide: boolean, valor: number, ahora_s: number): void {
    const maximo = maximoDe(c, this.magnitud);
    if (maximo === null) return this.reiniciar();
    if (this.bloqueoDesde_s !== null && ahora_s - this.bloqueoDesde_s >= this.bloqueo_s) {
      // Un ciclo de prueba, con referencia nueva: si no baja, otro bloqueo largo.
      this.bloqueoDesde_s = null;
      this.ciclos = this.ciclosSinEfecto - 1;
      this.referencia = null;
    }
    if (!mide) {
      this.alta = false;
      return;
    }
    if (valor > maximo) this.alta = true;
    else if (valor <= vuelta(c, this.magnitud, maximo)) this.alta = false;
    if (!this.alta) {
      this.acumulado_s = 0;
      this.bajando = false;
      if (this.bloqueoDesde_s === null) this.olvidar();
    }
  }

  /** Al terminarlo. `bajando`: algo la está bajando por decisión del lazo. Un ciclo son `ciclo_s` de ventilación. */
  anotar(bajando: boolean, valor: number, ahora_s: number, ciclo_s: number): void {
    if (this.bajando) this.acumulado_s += ahora_s - this.tramoDesde_s;
    this.tramoDesde_s = ahora_s;
    this.bajando = bajando && this.pide;
    if (this.bajando) this.referencia ??= valor;
    if (!this.pide || this.acumulado_s <= 0 || this.acumulado_s < ciclo_s) return;
    this.acumulado_s = 0;
    if (this.referencia !== null && this.referencia - valor >= BAJADA_MINIMA[this.magnitud]) {
      this.olvidar();
    } else if (++this.ciclos >= this.ciclosSinEfecto) {
      this.bloqueoDesde_s = ahora_s;
      this.sinEfectoDesde_s ??= ahora_s;
      this.bajando = false;
    }
  }

  /** Hay que bajarla y no se ha dejado de insistir. */
  get pide(): boolean {
    return this.alta && this.bloqueoDesde_s === null;
  }

  /** Hay que bajarla, pero se dejó de insistir. */
  get desistido(): boolean {
    return this.alta && this.bloqueoDesde_s !== null;
  }

  /** Se lleva al menos un ciclo entero ventilando sin que baje. */
  get noBasta(): boolean {
    return this.alta && (this.ciclos > 0 || this.bloqueoDesde_s !== null);
  }

  bloqueoRestante_s(ahora_s: number): number {
    return this.bloqueoDesde_s === null ? 0 : Math.max(0, this.bloqueo_s - (ahora_s - this.bloqueoDesde_s));
  }

  /** Su entrada en `fallos` de `/api/estado`, reintentos incluidos, o `null` si no la tiene. */
  fallo(): FalloSensor | null {
    if (this.sinEfectoDesde_s === null) return null;
    return { sensor: ORIGEN[this.magnitud], codigo: CODIGO_SIN_EFECTO, mensaje: MENSAJE[this.magnitud], desde_s: this.sinEfectoDesde_s };
  }
}
