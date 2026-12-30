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


// --- El segundo sensor de temperatura y humedad (capacidad `clima_2`, firmware 0.48.0) ---------
// Opcional y solo informativo: contrasta al principal (sitio `caja`) o mide el aire de fuera
// (`exterior`). Va en el mismo bus, en una dirección que el principal no use nunca.

/** Los modelos que valen de segundo sensor: el SHT45 solo tiene la 0x44. */
export const MODELOS_CLIMA_2 = ["sht31", "bme280"] as const;
export type ModeloClima2 = (typeof MODELOS_CLIMA_2)[number];

export function esModeloClima2(v: unknown): v is ModeloClima2 {
  return typeof v === "string" && (MODELOS_CLIMA_2 as readonly string[]).includes(v);
}

/** Dónde está el segundo sensor. */
export const SITIOS_CLIMA = ["caja", "exterior"] as const;
export type SitioClima = (typeof SITIOS_CLIMA)[number];

export function esSitioClima(v: unknown): v is SitioClima {
  return typeof v === "string" && (SITIOS_CLIMA as readonly string[]).includes(v);
}

export const NOMBRES_SITIO_CLIMA: Record<SitioClima, string> = {
  caja: "En la caja",
  exterior: "Fuera de la caja",
};

/** Lo de fábrica mientras no se declara: sin él, un SHT31 en la caja. */
export const CLIMA_2_DE_FABRICA: { instalado: boolean; modelo: ModeloClima2; sitio: SitioClima } = {
  instalado: false,
  modelo: "sht31",
  sitio: "caja",
};

/** Motivos del firmware (`composicion.cpp`). */
export const MOTIVO_MODELO_CLIMA_2 = "debe ser sht31 o bme280";
export const MOTIVO_SITIO_CLIMA = "debe ser caja o exterior";
export const MOTIVO_CLIMA_2_SHT31 =
  "compartiría dirección I2C con el sensor principal: un SHT31 puede contestar en la 0x45, la del segundo. Pon de segundo un BME280";
export const MOTIVO_CLIMA_2_BME280 =
  "compartiría dirección I2C con el sensor principal: los dos BME280 contestan en la 0x76 o en la 0x77. Pon de segundo un SHT31 con ADDR a 3V3 (0x45)";

/**
 * Donde se busca el segundo: el SHT31, solo en la 0x45 (ADDR a 3V3; en la 0x44 está, o puede
 * estar, el principal); el BME280, en sus dos direcciones.
 */
export function direccionesClima2(modelo: ModeloClima2): readonly string[] {
  return modelo === "sht31" ? ["0x45"] : DIRECCIONES_CLIMA[modelo];
}

/** «0x45», «0x76 ni en 0x77»: como lo dice el firmware en «no responde en …». */
export function textoDireccionesClima2(modelo: ModeloClima2): string {
  return direccionesClima2(modelo).join(" ni en ");
}

/**
 * Si el segundo, de ese modelo, se buscaría en una dirección en la que puede contestar el
 * principal: dos SHT31 (el principal vale en la 0x44 y en la 0x45) o dos BME280.
 */
export function compartenDireccion(principal: ModeloClima, segundo: ModeloClima2): boolean {
  const suyas = direccionesClima2(segundo);
  return DIRECCIONES_CLIMA[principal].some((d) => suyas.includes(d));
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
