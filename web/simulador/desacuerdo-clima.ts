// Dos sensores de clima que no coinciden (capacidad `desacuerdo_clima`, firmware 0.50.0), como en el
// firmware: `DetectorDesacuerdo` y `PeticionSegundo` de firmware/lib/setops_core/src/desacuerdo.h.
// Solo quita encendidos a la niebla y al calor que pide el lazo: sin lectura del segundo (dentro de
// la caja) o del principal no hay comparación y todo es como siempre.

import type { ModeloClima } from "../src/lib/api-estacion/modelos-sensor";
import type { EstadoDesacuerdoClima } from "../src/lib/api-estacion/tipos";
import { umbralHumedadDe, umbralesContraste } from "../src/lib/contraste-clima";

/** Lo que tiene que durar la diferencia, seguida y hacia el mismo lado, para darla por sostenida. */
export const ESPERA_DESACUERDO_S = 600;
/** Y lo que tienen que llevar coincidiendo otra vez para dejar de estar en desacuerdo. */
export const ESPERA_VUELTA_S = 120;
/** Para volver a coincidir, la diferencia ha de bajar esto por debajo del umbral. */
export const HISTERESIS_DESACUERDO = { humedad_pct: 1, temperatura_c: 0.2 };

export interface Aire {
  temperatura_c: number;
  humedad_pct: number;
}

class Detector {
  enDesacuerdo = false;
  private lado = 0;
  private desde_s = 0;
  private coinciden = false;
  private coincidenDesde_s = 0;

  comparar(principal: number, segundo: number, umbral: number, histeresis: number, ahora_s: number): void {
    const d = segundo - principal;
    if (!this.enDesacuerdo) {
      const lado = d > umbral ? 1 : d < -umbral ? -1 : 0;
      if (lado !== this.lado) {
        this.lado = lado;
        this.desde_s = ahora_s;
      }
      if (this.lado !== 0 && ahora_s - this.desde_s >= ESPERA_DESACUERDO_S) {
        this.enDesacuerdo = true;
        this.coinciden = false;
      }
      return;
    }
    if (Math.abs(d) > umbral - histeresis) {
      this.coinciden = false;
      return;
    }
    if (!this.coinciden) {
      this.coinciden = true;
      this.coincidenDesde_s = ahora_s;
    }
    if (ahora_s - this.coincidenDesde_s >= ESPERA_VUELTA_S) this.olvidar();
  }

  olvidar(): void {
    this.enDesacuerdo = this.coinciden = false;
    this.lado = 0;
  }
}

/** Lo que pediría el segundo: pide por debajo del objetivo y deja de pedir en el punto de apagado. */
class Peticion {
  pide = false;

  mirar(valor: number, objetivo: number, apagado: number): void {
    if (valor >= apagado) this.pide = false;
    else if (valor < objetivo) this.pide = true;
  }
}

const r1 = (n: number) => Math.round(n * 10) / 10 + 0;

export class DesacuerdoClima {
  private readonly humedad = new Detector();
  private readonly temperatura = new Detector();
  private readonly pideHumedad = new Peticion();
  private readonly pideCalor = new Peticion();
  private hay = false;
  private segundo: Aire | null = null;
  private diferencia = { humedad_pct: 0, temperatura_c: 0 };
  private umbral = { humedad_pct: 0, temperatura_c: 0 };
  private frena = { humedad: false, temperatura: false };

  /** Al empezar cada ciclo del lazo: `null` es sin lectura válida (o sin sensor en la caja) de ese lado. */
  comparar(principal: Aire | null, segundo: Aire | null, modelos: { principal: ModeloClima; segundo: ModeloClima }, ahora_s: number): void {
    this.frena = { humedad: false, temperatura: false };
    if (!principal || !segundo) return this.olvidar();
    this.hay = true;
    this.segundo = segundo;
    const umbrales = umbralesContraste(modelos.principal, modelos.segundo);
    this.umbral = {
      humedad_pct: umbralHumedadDe(umbrales)({ principal: principal.humedad_pct, segundo: segundo.humedad_pct }),
      temperatura_c: umbrales.temperatura_c,
    };
    this.diferencia = {
      humedad_pct: segundo.humedad_pct - principal.humedad_pct,
      temperatura_c: segundo.temperatura_c - principal.temperatura_c,
    };
    this.humedad.comparar(principal.humedad_pct, segundo.humedad_pct, this.umbral.humedad_pct, HISTERESIS_DESACUERDO.humedad_pct, ahora_s);
    this.temperatura.comparar(principal.temperatura_c, segundo.temperatura_c, this.umbral.temperatura_c, HISTERESIS_DESACUERDO.temperatura_c, ahora_s);
  }

  olvidar(): void {
    this.hay = false;
    this.segundo = null;
    this.humedad.olvidar();
    this.temperatura.olvidar();
    this.olvidarPeticiones();
  }

  /** En pausa o fuera de servicio no se pide nada: al volver, el segundo decide desde «no pide». */
  olvidarPeticiones(): void {
    this.pideHumedad.pide = this.pideCalor.pide = false;
    this.frena = { humedad: false, temperatura: false };
  }

  /**
   * La niebla de este ciclo: `pide` es lo que pide el principal. Devuelve si se frena. Entre dos
   * ráfagas no se llama (la humedad no se mira, como con el principal).
   */
  frenarNiebla(pide: boolean, objetivo_pct: number, apagado_pct: number): boolean {
    if (!this.hay || !this.segundo) return false;
    this.pideHumedad.mirar(this.segundo.humedad_pct, objetivo_pct, apagado_pct);
    const frena = this.humedad.enDesacuerdo && pide && !this.pideHumedad.pide;
    this.frena.humedad = this.frena.humedad || frena;
    return frena;
  }

  /** Lo mismo con el calor. */
  frenarCalor(pide: boolean, objetivo_c: number, apagado_c: number): boolean {
    if (!this.hay || !this.segundo) return false;
    this.pideCalor.mirar(this.segundo.temperatura_c, objetivo_c, apagado_c);
    const frena = this.temperatura.enDesacuerdo && pide && !this.pideCalor.pide;
    this.frena.temperatura = this.frena.temperatura || frena;
    return frena;
  }

  get humedadEnDesacuerdo(): boolean {
    return this.humedad.enDesacuerdo;
  }

  get temperaturaEnDesacuerdo(): boolean {
    return this.temperatura.enDesacuerdo;
  }

  /** El grupo `desacuerdo_clima` de `/api/estado`. */
  json(): EstadoDesacuerdoClima {
    if (!this.hay) {
      return {
        ok: false,
        humedad: { en_desacuerdo: null, diferencia_pct: null, umbral_pct: null, frena: null },
        temperatura: { en_desacuerdo: null, diferencia_c: null, umbral_c: null, frena: null },
      };
    }
    return {
      ok: true,
      humedad: {
        en_desacuerdo: this.humedad.enDesacuerdo,
        diferencia_pct: r1(this.diferencia.humedad_pct),
        umbral_pct: r1(this.umbral.humedad_pct),
        frena: this.frena.humedad,
      },
      temperatura: {
        en_desacuerdo: this.temperatura.enDesacuerdo,
        diferencia_c: r1(this.diferencia.temperatura_c),
        umbral_c: r1(this.umbral.temperatura_c),
        frena: this.frena.temperatura,
      },
    };
  }
}
