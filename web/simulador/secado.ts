// El deshumidificador de la estación simulada (capacidad `secado`): a quién le toca bajar la humedad
// y por qué está apagado, como `repartir_humedad` y `decidir_secado` de
// firmware/lib/setops_core/src/control.cpp, y la caja con la que arranca su escenario.

import type { ParamSecado } from "../src/lib/api-estacion/tipos";

/** Hasta dónde seca y lo que tarda (constante de tiempo), en las dos físicas. */
export const SECADO_SUELO_PCT = 35;
export const SECADO_CONSTANTE_S = 600;
/** Lo que calienta la caja mientras está encendido, en °C por segundo. */
export const SECADO_C_POR_S = 0.003;

export const COMPOSICION_DE_SECADO = [{ id: "deshumidificador", funcion: "secado", pin: 16 }];
/** Tiempos cortos para que el escenario del depósito lleno acabe avisando en menos de una hora. */
export const SECADO_DE_ESCENARIO: ParamSecado = { orden: "ventilar_primero", max_s: 600, pausa_s: 180 };

export interface EntradasReparto {
  orden: ParamSecado["orden"];
  /** La humedad pasa de su máximo y aún no ha vuelto, con el SHT45 bien. */
  alta: boolean;
  /** Hay algún ventilador de extracción que el lazo pueda usar. */
  hayExtraccion: boolean;
  /** Se lleva al menos un ciclo entero ventilando sin que baje. */
  noBasta: boolean;
  /** El deshumidificador puede encender: ni se dejó de insistir ni hace demasiado calor. */
  puede: boolean;
  /** Se sabe que el aire de fuera no la bajaría (capacidad `aire_exterior`): se seca directamente. */
  fueraNoAyuda?: boolean;
}

/** Quién baja la humedad: ventilar, secar o los dos. */
export function repartirHumedad(e: EntradasReparto): { ventila: boolean; seca: boolean } {
  if (e.orden === "solo_secar") return { ventila: false, seca: e.alta };
  if (e.orden === "a_la_vez") return { ventila: true, seca: e.alta };
  const seca = e.alta && (!e.hayExtraccion || e.noBasta || e.fueraNoAyuda === true);
  return { ventila: !seca || !e.puede, seca };
}

/** Por qué está apagado, por orden de prioridad. */
export function motivoSecadoApagado(e: {
  parada: string | null;
  pide: boolean;
  caliente: boolean;
  sinEfecto: boolean;
  bloqueado: boolean;
  atomizando: boolean;
  enPrueba: boolean;
  hayMaxima: boolean;
  sht: boolean;
  alta: boolean;
}): string {
  if (e.parada !== null) return e.parada;
  if (e.pide && e.caliente) return "sobretemperatura";
  if (e.sinEfecto) return "sin_efecto";
  if (e.bloqueado) return "tiempo_maximo";
  if (e.pide && e.atomizando) return "niebla";
  if (e.pide) return "reposo";
  if (e.enPrueba) return "prueba";
  if (!e.hayMaxima) return "sin_regular";
  if (!e.sht) return "fallo_sensor";
  return e.alta ? "ventilando" : "en_consigna";
}
