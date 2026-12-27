// Los modelos de sensor que admite la caja en los dos huecos del bus I²C (capacidad
// `modelos_sensor`, firmware 0.38.0). El hueco conserva su id de siempre en la API, el historial y
// los avisos (`sht45`, `scd40`); el modelo que hay en él va aparte. El de temperatura y humedad se
// declara en la composición, porque el SHT31 y el SHT45 comparten dirección; el de CO₂ se
// identifica solo. Copia de `lib/setops_core/src/clima.{h,cpp}` del firmware.

/** Los modelos del sensor de temperatura y humedad, el de fábrica primero. */
export const MODELOS_CLIMA = ["sht45", "sht31", "bme280"] as const;
export type ModeloClima = (typeof MODELOS_CLIMA)[number];
export const MODELO_CLIMA_DE_FABRICA: ModeloClima = "sht45";

export function esModeloClima(v: unknown): v is ModeloClima {
  return typeof v === "string" && (MODELOS_CLIMA as readonly string[]).includes(v);
}

/** Motivo del firmware para un modelo que no es ninguno de los conocidos. */
export const MOTIVO_MODELO_CLIMA = "debe ser sht45, sht31 o bme280";

/** Las direcciones I²C en las que puede estar cada uno; la primera, la de sus placas habituales. */
export const DIRECCIONES_CLIMA: Record<ModeloClima, readonly string[]> = {
  sht45: ["0x44"],
  sht31: ["0x44", "0x45"],
  bme280: ["0x76", "0x77"],
};

/** «0x44», «0x76 o 0x77». */
export function textoDireccionesClima(modelo: ModeloClima): string {
  return DIRECCIONES_CLIMA[modelo].join(" o ");
}


/**
 * El nombre de un modelo para la persona («SHT31»). Sin modelo (un firmware anterior, o el de
 * CO₂ sin identificar) es el del hueco; uno que esta web no conoce, su id en mayúsculas.
 */
export function nombreModelo(modelo: string | null | undefined, hueco: "sht45" | "scd40"): string {
  return (modelo || hueco).toUpperCase();
}

/**
 * Lo que hay que saber del BME280 antes de elegirlo para una caja de setas. Según su hoja de
 * datos (BST-BME280-DS001): ±3 % de HR, dado entre el 20 y el 80 %, y sin condensación.
 */
export const AVISO_BME280 =
  "No recomendado para setas: su error de humedad (±3 %) solo está dado entre el 20 y el 80 %, y una caja de setas trabaja por encima. Sirve para plantas o para una caja seca.";
