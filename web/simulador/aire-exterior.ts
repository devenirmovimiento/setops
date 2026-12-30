// No ventilar por un máximo cuando el aire de fuera no lo bajaría (capacidad `aire_exterior`, firmware
// 0.49.0), como en el firmware: `ComparadorExterior` y `humedad_absoluta_g_m3` de
// firmware/lib/setops_core/src/aire_exterior.h. Solo quita la extracción por un máximo; el CO₂ y la
// renovación no lo miran. Sin lectura de fuera o de dentro no hay comparación y todo es como siempre.

import type { EstadoAireExterior } from "../src/lib/api-estacion/tipos";
import { humedadAbsoluta_g_m3 } from "../src/lib/psicrometria";

/** Ventilar ayuda si el aire de fuera es al menos este margen más seco (g/m³) o más fresco (°C). */
export const MARGEN_EXTERIOR = { humedad_g_m3: 0.5, temperatura_c: 0.5 };
/** Y para volver a ventilar tiene que serlo este tanto más. */
export const HISTERESIS_EXTERIOR = { humedad_g_m3: 0.5, temperatura_c: 0.5 };

export interface Aire {
  temperatura_c: number;
  humedad_pct: number;
}

/** Si ventilar baja una medida, con histéresis; olvidado, ayuda (lo de siempre). */
class Comparador {
  noAyuda = false;

  comparar(dentro: number, fuera: number, margen: number, histeresis: number): void {
    if (fuera > dentro - margen) this.noAyuda = true;
    else if (fuera <= dentro - margen - histeresis) this.noAyuda = false;
  }
}

const r1 = (n: number) => Math.round(n * 10) / 10;

export class AireExterior {
  private readonly humedad = new Comparador();
  private readonly temperatura = new Comparador();
  private fuera_g_m3: number | null = null;
  private dentro_g_m3: number | null = null;

  /** Al empezar cada ciclo del lazo: `null` es sin lectura válida (o sin sensor) de ese lado. */
  comparar(dentro: Aire | null, fuera: Aire | null): void {
    const d = dentro ? humedadAbsoluta_g_m3(dentro.temperatura_c, Math.min(100, Math.max(0, dentro.humedad_pct))) : null;
    const f = fuera ? humedadAbsoluta_g_m3(fuera.temperatura_c, Math.min(100, Math.max(0, fuera.humedad_pct))) : null;
    if (!dentro || !fuera || d === null || f === null) return this.olvidar();
    this.dentro_g_m3 = d;
    this.fuera_g_m3 = f;
    this.humedad.comparar(d, f, MARGEN_EXTERIOR.humedad_g_m3, HISTERESIS_EXTERIOR.humedad_g_m3);
    this.temperatura.comparar(dentro.temperatura_c, fuera.temperatura_c, MARGEN_EXTERIOR.temperatura_c, HISTERESIS_EXTERIOR.temperatura_c);
  }

  olvidar(): void {
    this.humedad.noAyuda = this.temperatura.noAyuda = false;
    this.fuera_g_m3 = this.dentro_g_m3 = null;
  }

  /** Ventilar no bajaría la humedad de la caja. */
  get noSeca(): boolean {
    return this.humedad.noAyuda;
  }

  /** Ventilar no bajaría su temperatura. */
  get noEnfria(): boolean {
    return this.temperatura.noAyuda;
  }

  /** El grupo `aire_exterior` de `/api/estado`. */
  json(): EstadoAireExterior {
    if (this.fuera_g_m3 === null || this.dentro_g_m3 === null) {
      return { ok: false, humedad_absoluta_g_m3: null, interior_humedad_absoluta_g_m3: null, ventilar_seca: null, ventilar_enfria: null };
    }
    return {
      ok: true,
      humedad_absoluta_g_m3: r1(this.fuera_g_m3),
      interior_humedad_absoluta_g_m3: r1(this.dentro_g_m3),
      ventilar_seca: !this.noSeca,
      ventilar_enfria: !this.noEnfria,
    };
  }
}
