// El aparato de frío de la estación simulada (capacidad `frio`): a quién le toca bajar la temperatura
// y por qué está apagado, como `repartir_temperatura` y `decidir_frio` de
// firmware/lib/setops_core/src/control.cpp, y la caja con la que arranca su escenario.

import type { ParamFrio } from "../src/lib/api-estacion/tipos";
import { repartirHumedad, type EntradasReparto } from "./secado";

/** Lo que enfría la caja mientras está encendido, en °C por segundo, en las dos físicas. */
export const FRIO_C_POR_S = 0.03;
/** Lo que está su lado frío por debajo del aire: el vapor que pasa de esa saturación condensa ahí (física realista). */
export const FRIO_LADO_FRIO_C = 8;
export const FRIO_CONDENSA_S = 1200;

export const COMPOSICION_DE_FRIO = [{ id: "frio", funcion: "frio", pin: 16 }];
/** Fuera del escenario `exterior-caluroso`, y la máxima que se le pone si las consignas no la traen. */
export const EXTERIOR_CALUROSO = { temperatura_c: 32, humedad_pct: 45 };
export const MAXIMA_CALUROSO_C = 26;

/** Quién baja la temperatura: ventilar, enfriar o los dos. El mismo reparto que el de la humedad. */
export function repartirTemperatura(e: Omit<EntradasReparto, "orden"> & { orden: ParamFrio["orden"] }): { ventila: boolean; enfria: boolean } {
  const { ventila, seca } = repartirHumedad({ ...e, orden: e.orden === "solo_enfriar" ? "solo_secar" : e.orden });
  return { ventila, enfria: seca };
}

/** Por qué está apagado, por orden de prioridad. */
export function motivoFrioApagado(e: {
  parada: string | null;
  pide: boolean;
  helada: boolean;
  sinEfecto: boolean;
  bloqueado: boolean;
  calentando: boolean;
  enPrueba: boolean;
  hayMaxima: boolean;
  sht: boolean;
  alta: boolean;
}): string {
  if (e.parada !== null) return e.parada;
  if (e.pide && e.helada) return "temperatura_minima";
  if (e.sinEfecto) return "sin_efecto";
  if (e.bloqueado) return "tiempo_maximo";
  if (e.pide && e.calentando) return "calentando";
  if (e.pide) return "reposo";
  if (e.enPrueba) return "prueba";
  if (!e.hayMaxima) return "sin_regular";
  if (!e.sht) return "fallo_sensor";
  return e.alta ? "ventilando" : "en_consigna";
}
