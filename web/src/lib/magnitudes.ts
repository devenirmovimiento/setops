// El registro de magnitudes: todo lo que la web mide o calcula de una caja (humedad,
// temperatura, CO₂, VPD, punto de rocío, sustrato, micelio, luz, suelo, pH y EC del agua, luz diaria, lo del segundo sensor de clima), una entrada cada una. De aquí
// salen las listas del histórico, las gráficas, las tarjetas, las reglas, las alertas de
// consigna, los CSV, las métricas de Prometheus, /api/v1 y las entidades de Home Assistant: no
// se vuelven a escribir a mano en esos módulos (tests/magnitudes.test.ts). Cómo se añade una:
// web/README.md, «Cómo añadir una magnitud».
//
// Lo que de verdad es distinto en cada una (cómo se calcula el VPD, cómo se lee la sonda) se
// queda en su módulo, en un `Record` con la clave de la magnitud: TypeScript no deja olvidarla.
// La actividad de las salidas no es una magnitud: va en src/lib/explorador.ts.
//
// Sin React, sin Node y sin base de datos: vale en el servidor y en el navegador.

import { aguaMedida, humedad2Medida, humedadSueloMedida, luzMedida, temperatura2Medida, temperaturaSustrato, type CAPACIDADES, type Consignas, type EstadoEstacion } from "./api-estacion/tipos";
import { maximoDe } from "./api-estacion/consignas";
import type { NombreColor } from "./paleta";

/** La pieza que mide una magnitud y que una caja puede no llevar. */
export interface SensorMagnitud {
  /** Su grupo en `sensores` de `GET /api/estado`. */
  id: "scd40" | "sustrato" | "bh1750" | "suelo_1" | "suelo_2" | "ph" | "ec" | "clima_2";
  /** Cómo se dice que falta: «no lleva sensor de CO₂». */
  nombre: string;
  /**
   * La capacidad del firmware que lo anuncia: sin el sensor, su grupo no viene en el estado.
   * `null` si lo conocen todos: el grupo viene siempre, y `instalado: false` dice que no está.
   */
  capacidad: keyof typeof CAPACIDADES | null;
}

const SCD40: SensorMagnitud = { id: "scd40", nombre: "sensor de CO₂", capacidad: null };
const SONDA_SUSTRATO: SensorMagnitud = { id: "sustrato", nombre: "sonda del sustrato", capacidad: "sustrato" };
const SENSOR_LUZ: SensorMagnitud = { id: "bh1750", nombre: "sensor de luz", capacidad: "bh1750" };
const SONDA_SUELO_1: SensorMagnitud = { id: "suelo_1", nombre: "sonda de humedad del suelo", capacidad: "suelo" };
const SONDA_SUELO_2: SensorMagnitud = { id: "suelo_2", nombre: "segunda sonda de humedad del suelo", capacidad: "suelo" };
const SONDA_PH: SensorMagnitud = { id: "ph", nombre: "sonda de pH", capacidad: "ph_ec" };
const SONDA_EC: SensorMagnitud = { id: "ec", nombre: "sonda de conductividad", capacidad: "ph_ec" };

const SENSOR_CLIMA_2: SensorMagnitud = { id: "clima_2", nombre: "segundo sensor de temperatura y humedad", capacidad: "clima_2" };

/** La consigna de una magnitud, por sus columnas de `lecturas`. */
export type ConsignaMagnitud =
  /** `maximo`: el que ventila, aparte de la banda, si lo admite. */
  | { readonly tipo: "banda"; readonly objetivo: string; readonly banda: string; readonly maximo?: string }
  | { readonly tipo: "maximo"; readonly maximo: string }
  /** Solo informativa. */
  | { readonly tipo: "ninguna" };

export interface DefinicionMagnitud {
  /** El nombre entero, el de las gráficas. */
  titulo: string;
  /** En una o dos palabras, para las tarjetas y los ajustes rápidos. */
  corto: string;
  /** Vacía en el pH, que no la tiene. */
  unidad: string;
  decimales: number;
  /** Rango mínimo del eje Y de sus gráficas, para que el ruido no parezca una montaña. */
  minimoRango: number;
  /** Su color de la paleta (`--serie-*`), que da también la clase de tono; `null`, en tinta. */
  color: Extract<NombreColor, `serie-${string}`> | null;
  /**
   * Su columna en `lecturas`; en `lecturas_hora` son `<columna>_media`, `_min`, `_max` y `_n`.
   * `null` si no se guarda: se calcula de otras.
   */
  columna: string | null;
  consigna: ConsignaMagnitud;
  /** Lo que puede valer: los topes de las reglas. `null` en una estimación sin tope. */
  plausible: { minimo: number; maximo: number } | null;
  /** El sensor sin el que esa magnitud no sale en una caja; `null` si la tienen todas. */
  sensor: SensorMagnitud | null;
  /**
   * `columna`: su nombre en los CSV. `alFinal`: en el del histórico va detrás de todo lo que
   * había, para no mover las columnas de quien lo lee por posición (`true` en toda magnitud nueva).
   */
  csv: { columna: string; alFinal: boolean };
  /** Su sitio en /api/v1 (`<grupo>.<campo>` del detalle), con los decimales a que se redondea y si va en el resumen de la lista. */
  api: { grupo: "control" | "sustrato" | "luz" | "suelo_1" | "suelo_2" | "ph" | "ec" | "clima_2"; campo: string; decimales?: number; enResumen: boolean } | null;
  prometheus: { nombre: `setops_${string}`; ayuda: string } | null;
  /** Su entidad de Home Assistant (paquete REST y MQTT); su valor sale de `api`. `enTarjeta`: va en la tarjeta de ejemplo. */
  homeAssistant: { clave: string; nombre: string; clase: string; enTarjeta: boolean } | null;
  /** Su condición en las reglas; `margen` es lo que tiene que volver para rearmarse. */
  regla: { nombre: string; decimales: number; margen: number } | null;
  /** Su cifra en las tarjetas de las cajas: el sitio que ocupa y cómo va la minigráfica. */
  tarjeta: { orden: number; decimalesMini: number; minimoRangoMini: number } | null;
}

/** Las magnitudes, en el orden en que salen en la web. Una nueva va al final. */
export const REGISTRO_MAGNITUDES = {
  humedad: {
    titulo: "Humedad relativa",
    corto: "Humedad",
    unidad: "%",
    decimales: 1,
    minimoRango: 10,
    color: "serie-hr",
    columna: "humedad_pct",
    consigna: { tipo: "banda", objetivo: "hr_objetivo_pct", banda: "hr_banda_pct", maximo: "hr_maxima_pct" },
    plausible: { minimo: 0, maximo: 100 },
    sensor: null,
    csv: { columna: "humedad_pct", alFinal: false },
    api: { grupo: "control", campo: "humedad_pct", enResumen: true },
    prometheus: { nombre: "setops_humedad_pct", ayuda: "Humedad relativa de control, en %." },
    homeAssistant: { clave: "humedad", nombre: "humedad", clase: "humidity", enTarjeta: true },
    regla: { nombre: "Humedad", decimales: 0, margen: 2 },
    tarjeta: { orden: 1, decimalesMini: 0, minimoRangoMini: 4 },
  },
  temperatura: {
    titulo: "Temperatura",
    corto: "Temperatura",
    unidad: "°C",
    decimales: 1,
    minimoRango: 4,
    color: "serie-temp",
    columna: "temperatura_c",
    consigna: { tipo: "banda", objetivo: "t_objetivo_c", banda: "t_banda_c", maximo: "t_maxima_c" },
    plausible: { minimo: -20, maximo: 60 },
    sensor: null,
    csv: { columna: "temperatura_c", alFinal: false },
    api: { grupo: "control", campo: "temperatura_c", enResumen: true },
    prometheus: { nombre: "setops_temperatura_c", ayuda: "Temperatura de control, en grados Celsius." },
    homeAssistant: { clave: "temperatura", nombre: "temperatura", clase: "temperature", enTarjeta: true },
    regla: { nombre: "Temperatura", decimales: 1, margen: 0.5 },
    tarjeta: { orden: 3, decimalesMini: 1, minimoRangoMini: 2 },
  },
  co2: {
    titulo: "CO₂",
    corto: "CO₂",
    unidad: "ppm",
    decimales: 0,
    minimoRango: 200,
    color: "serie-co2",
    columna: "co2_ppm",
    consigna: { tipo: "maximo", maximo: "co2_maximo_ppm" },
    plausible: { minimo: 0, maximo: 40000 },
    sensor: SCD40,
    csv: { columna: "co2_ppm", alFinal: false },
    api: { grupo: "control", campo: "co2_ppm", enResumen: true },
    prometheus: { nombre: "setops_co2_ppm", ayuda: "CO2 de control, en ppm." },
    homeAssistant: { clave: "co2", nombre: "CO2", clase: "carbon_dioxide", enTarjeta: true },
    regla: { nombre: "CO₂", decimales: 0, margen: 100 },
    tarjeta: { orden: 2, decimalesMini: 0, minimoRangoMini: 200 },
  },
  vpd: {
    titulo: "Déficit de presión de vapor",
    corto: "VPD",
    unidad: "kPa",
    decimales: 2,
    minimoRango: 0.2,
    color: "serie-vpd",
    columna: null,
    consigna: { tipo: "ninguna" },
    plausible: { minimo: 0, maximo: 10 },
    sensor: null,
    csv: { columna: "vpd_kpa", alFinal: true },
    api: { grupo: "control", campo: "vpd_kpa", decimales: 3, enResumen: true },
    prometheus: { nombre: "setops_vpd_kpa", ayuda: "Déficit de presión de vapor, en kPa." },
    homeAssistant: { clave: "vpd", nombre: "VPD", clase: "pressure", enTarjeta: true },
    regla: { nombre: "VPD", decimales: 2, margen: 0.05 },
    tarjeta: null,
  },
  rocio: {
    titulo: "Punto de rocío",
    corto: "Punto de rocío",
    unidad: "°C",
    decimales: 1,
    minimoRango: 4,
    color: null,
    columna: null,
    consigna: { tipo: "ninguna" },
    plausible: { minimo: -40, maximo: 60 },
    sensor: null,
    csv: { columna: "punto_rocio_c", alFinal: true },
    api: { grupo: "control", campo: "punto_rocio_c", decimales: 2, enResumen: false },
    prometheus: null,
    homeAssistant: { clave: "punto_rocio", nombre: "punto de rocío", clase: "temperature", enTarjeta: false },
    regla: null,
    tarjeta: null,
  },
  sustrato: {
    titulo: "Temperatura del sustrato",
    corto: "Sustrato",
    unidad: "°C",
    decimales: 1,
    minimoRango: 4,
    color: null,
    columna: "sustrato_c",
    consigna: { tipo: "ninguna" },
    plausible: { minimo: -20, maximo: 80 },
    sensor: SONDA_SUSTRATO,
    csv: { columna: "sustrato_c", alFinal: true },
    api: { grupo: "sustrato", campo: "temperatura_c", enResumen: false },
    prometheus: null,
    homeAssistant: { clave: "sustrato", nombre: "temperatura del sustrato", clase: "temperature", enTarjeta: true },
    regla: { nombre: "Temperatura del sustrato", decimales: 1, margen: 0.5 },
    tarjeta: null,
  },
  // Velocidad de subida del CO₂ con el ventilador apagado (src/lib/micelio.ts): sale de
  // `micelio_hora`, por horas, así que no es una lectura en vivo ni va en las integraciones.
  micelio: {
    titulo: "Actividad del micelio (subida del CO₂)",
    corto: "Micelio",
    unidad: "ppm/min",
    decimales: 1,
    minimoRango: 2,
    color: null,
    columna: null,
    consigna: { tipo: "ninguna" },
    plausible: null,
    sensor: SCD40,
    csv: { columna: "micelio_ppm_min", alFinal: true },
    api: null,
    prometheus: null,
    homeAssistant: null,
    regla: null,
    tarjeta: null,
  },
  // La que llega al sensor BH1750, en lux. Solo informa: ninguna salida la mira.
  luz: {
    titulo: "Luz medida",
    corto: "Luz",
    unidad: "lx",
    decimales: 0,
    minimoRango: 500,
    color: null,
    columna: "luz_lux",
    consigna: { tipo: "ninguna" },
    // El tope del BH1750 a su sensibilidad de fábrica: 65535 / 1,2.
    plausible: { minimo: 0, maximo: 54613 },
    sensor: SENSOR_LUZ,
    csv: { columna: "luz_lux", alFinal: true },
    api: { grupo: "luz", campo: "luz_lux", decimales: 0, enResumen: false },
    prometheus: { nombre: "setops_luz_lux", ayuda: "Luz medida por el BH1750, en lux." },
    homeAssistant: { clave: "iluminancia", nombre: "luz medida", clase: "illuminance", enTarjeta: true },
    regla: { nombre: "Luz medida", decimales: 0, margen: 50 },
    tarjeta: null,
  },
  // Las dos sondas capacitivas, en % de su calibración (0, al aire; 100, en agua). Solo informan.
  suelo_1: {
    titulo: "Humedad del suelo",
    corto: "Suelo",
    unidad: "%",
    decimales: 1,
    minimoRango: 10,
    color: null,
    columna: "suelo_1_pct",
    consigna: { tipo: "ninguna" },
    plausible: { minimo: 0, maximo: 100 },
    sensor: SONDA_SUELO_1,
    csv: { columna: "suelo_1_pct", alFinal: true },
    api: { grupo: "suelo_1", campo: "humedad_pct", enResumen: false },
    prometheus: { nombre: "setops_suelo_1_humedad_pct", ayuda: "Humedad del suelo de la sonda 1, en % de su calibración." },
    homeAssistant: { clave: "humedad_suelo", nombre: "humedad del suelo", clase: "moisture", enTarjeta: true },
    regla: { nombre: "Humedad del suelo", decimales: 0, margen: 2 },
    tarjeta: null,
  },
  suelo_2: {
    titulo: "Humedad del suelo 2",
    corto: "Suelo 2",
    unidad: "%",
    decimales: 1,
    minimoRango: 10,
    color: null,
    columna: "suelo_2_pct",
    consigna: { tipo: "ninguna" },
    plausible: { minimo: 0, maximo: 100 },
    sensor: SONDA_SUELO_2,
    csv: { columna: "suelo_2_pct", alFinal: true },
    api: { grupo: "suelo_2", campo: "humedad_pct", enResumen: false },
    prometheus: { nombre: "setops_suelo_2_humedad_pct", ayuda: "Humedad del suelo de la sonda 2, en % de su calibración." },
    homeAssistant: { clave: "humedad_suelo_2", nombre: "humedad del suelo 2", clase: "moisture", enTarjeta: true },
    regla: { nombre: "Humedad del suelo 2", decimales: 0, margen: 2 },
    tarjeta: null,
  },
  // El agua del depósito, en cultivo sin tierra. Solo informan: nada las corrige.
  ph: {
    titulo: "pH del agua",
    corto: "pH",
    unidad: "",
    decimales: 2,
    minimoRango: 1,
    color: null,
    columna: "ph",
    consigna: { tipo: "ninguna" },
    plausible: { minimo: 0, maximo: 14 },
    sensor: SONDA_PH,
    csv: { columna: "ph", alFinal: true },
    api: { grupo: "ph", campo: "ph", enResumen: false },
    prometheus: { nombre: "setops_ph", ayuda: "pH del agua." },
    homeAssistant: { clave: "ph", nombre: "pH del agua", clase: "ph", enTarjeta: true },
    regla: { nombre: "pH del agua", decimales: 1, margen: 0.1 },
    tarjeta: null,
  },
  ec: {
    titulo: "Conductividad del agua (EC)",
    corto: "EC",
    unidad: "µS/cm",
    decimales: 0,
    minimoRango: 200,
    color: null,
    columna: "ec_us_cm",
    consigna: { tipo: "ninguna" },
    // El tope de la placa EZO con una sonda K 10.
    plausible: { minimo: 0, maximo: 500000 },
    sensor: SONDA_EC,
    csv: { columna: "ec_us_cm", alFinal: true },
    api: { grupo: "ec", campo: "ec_us_cm", enResumen: false },
    prometheus: { nombre: "setops_ec_us_cm", ayuda: "Conductividad del agua a 25 °C, en µS/cm." },
    homeAssistant: { clave: "conductividad", nombre: "conductividad del agua", clase: "conductivity", enTarjeta: true },
    regla: { nombre: "Conductividad del agua", decimales: 0, margen: 50 },
    tarjeta: null,
  },
  // Luz diaria (src/lib/dli.ts): una estimación por días, del sensor de luz o del horario, así que
  // no es una lectura en vivo ni va en las integraciones. Sin sensor también la hay.
  dli: {
    titulo: "Luz diaria (DLI, estimada)",
    corto: "Luz diaria (DLI)",
    unidad: "mol·m⁻²·día⁻¹",
    decimales: 1,
    minimoRango: 4,
    color: null,
    columna: null,
    consigna: { tipo: "ninguna" },
    // Un día de verano a pleno sol ronda los 60.
    plausible: { minimo: 0, maximo: 100 },
    sensor: null,
    csv: { columna: "dli_mol_m2_dia", alFinal: true },
    api: null,
    prometheus: null,
    homeAssistant: null,
    regla: null,
    tarjeta: null,
  },
  // Lo que mide el segundo sensor de temperatura y humedad (`sensores.clima_2`), ya con su
  // corrección: dentro de la caja contrasta al principal; fuera, es el aire de la habitación. Solo
  // informa: la caja regula siempre con el principal.
  temperatura_2: {
    titulo: "Temperatura del segundo sensor",
    corto: "Temperatura 2",
    unidad: "°C",
    decimales: 1,
    minimoRango: 4,
    color: null,
    columna: "temperatura_2_c",
    consigna: { tipo: "ninguna" },
    // El rango de trabajo del BME280, el más estrecho de los dos modelos.
    plausible: { minimo: -40, maximo: 85 },
    sensor: SENSOR_CLIMA_2,
    csv: { columna: "temperatura_2_c", alFinal: true },
    api: { grupo: "clima_2", campo: "temperatura_c", enResumen: false },
    prometheus: { nombre: "setops_temperatura_2_c", ayuda: "Temperatura del segundo sensor de clima, en grados Celsius." },
    homeAssistant: { clave: "temperatura_2", nombre: "temperatura del segundo sensor", clase: "temperature", enTarjeta: false },
    regla: { nombre: "Temperatura del segundo sensor", decimales: 1, margen: 0.5 },
    tarjeta: null,
  },
  humedad_2: {
    titulo: "Humedad del segundo sensor",
    corto: "Humedad 2",
    unidad: "%",
    decimales: 1,
    minimoRango: 10,
    color: null,
    columna: "humedad_2_pct",
    consigna: { tipo: "ninguna" },
    plausible: { minimo: 0, maximo: 100 },
    sensor: SENSOR_CLIMA_2,
    csv: { columna: "humedad_2_pct", alFinal: true },
    api: { grupo: "clima_2", campo: "humedad_pct", enResumen: false },
    prometheus: { nombre: "setops_humedad_2_pct", ayuda: "Humedad relativa del segundo sensor de clima, en %." },
    homeAssistant: { clave: "humedad_2", nombre: "humedad del segundo sensor", clase: "humidity", enTarjeta: false },
    regla: { nombre: "Humedad del segundo sensor", decimales: 0, margen: 2 },
    tarjeta: null,
  },
} as const satisfies Record<string, DefinicionMagnitud>;

// ------------------------------------------------------------ claves y columnas

type Registro = typeof REGISTRO_MAGNITUDES;
export type ClaveMagnitud = keyof Registro;
/** Las claves cuya entrada cumple `P`. */
type ClavesCon<P> = { [K in ClaveMagnitud]: Registro[K] extends P ? K : never }[ClaveMagnitud];

/** Las que tienen consigna y se regulan. */
export type ClaveRegulada = ClavesCon<{ consigna: { tipo: "banda" | "maximo" } }>;
/** Las que se guardan en su columna de `lecturas`. */
export type ClaveMedida = ClavesCon<{ columna: string }>;
/** Las que se calculan de otras. */
export type ClaveCalculada = ClavesCon<{ columna: null }>;
/** Las que tienen valor en vivo en /api/v1. */
export type ClaveEnVivo = ClavesCon<{ api: object }>;
export type ClaveConRegla = ClavesCon<{ regla: object }>;

export type ColumnaMedida = Registro[ClaveMedida]["columna"];
export type ColumnaRegulada = Registro[ClaveRegulada]["columna"];
type ColumnasDe<C> = C extends { objetivo: infer O extends string; banda: infer B extends string } ? O | B : C extends { maximo: infer M extends string } ? M : never;
export type ColumnaConsigna = ColumnasDe<Registro[ClaveRegulada]["consigna"]>;
/** Las del máximo que ventila de las que van por banda (humedad y temperatura). */
export type ColumnaMaximo = Extract<Registro[ClaveRegulada]["consigna"], { tipo: "banda"; maximo: string }>["maximo"];

/** Las métricas de Prometheus que son una magnitud. */
export type MetricaMagnitud = Extract<Registro[ClaveMagnitud]["prometheus"], object>["nombre"];
type ApiDe = Extract<Registro[ClaveMagnitud]["api"], object>;
/** Los campos de `control` en /api/v1, y los que van también en el resumen de la lista. */
export type CampoControl = Extract<ApiDe, { grupo: "control" }>["campo"];
export type CampoResumen = Extract<ApiDe, { enResumen: true }>["campo"];

/** La entrada de una magnitud, sin los literales de la suya. */
export function definicion(clave: ClaveMagnitud): DefinicionMagnitud {
  return REGISTRO_MAGNITUDES[clave];
}

export const CLAVES_MAGNITUD = Object.keys(REGISTRO_MAGNITUDES) as ClaveMagnitud[];

/**
 * Las mismas con la temperatura delante: así van desde el principio en las columnas de la base,
 * en el CSV, en /api/v1 y en Home Assistant.
 */
export const CLAVES_INTEGRACION: readonly ClaveMagnitud[] = ["temperatura", ...CLAVES_MAGNITUD.filter((c) => c !== "temperatura")];

const esRegulada = (c: ClaveMagnitud): c is ClaveRegulada => definicion(c).consigna.tipo !== "ninguna";
const esMedida = (c: ClaveMagnitud): c is ClaveMedida => definicion(c).columna !== null;

export const CLAVES_REGULADAS: readonly ClaveRegulada[] = CLAVES_MAGNITUD.filter(esRegulada);
export const CLAVES_MEDIDAS: readonly ClaveMedida[] = CLAVES_INTEGRACION.filter(esMedida);

export function esClaveMagnitud(v: string): v is ClaveMagnitud {
  return Object.hasOwn(REGISTRO_MAGNITUDES, v);
}

export function esClaveRegulada(v: string): v is ClaveRegulada {
  return (CLAVES_REGULADAS as readonly string[]).includes(v);
}

/** Las reguladas en el orden de las tarjetas, que es también el de sus consignas en la base. */
const CLAVES_TARJETA: readonly ClaveRegulada[] = [...CLAVES_REGULADAS].sort(
  (a, b) => REGISTRO_MAGNITUDES[a].tarjeta.orden - REGISTRO_MAGNITUDES[b].tarjeta.orden,
);

/**
 * Las columnas de la consigna de una magnitud: ninguna, el máximo o el objetivo y la banda. El
 * máximo que ventila va aparte (`columnaMaximo`): se guarda también con el lazo apagado.
 */
export function columnasConsigna(clave: ClaveMagnitud): ColumnaConsigna[] {
  const c = definicion(clave).consigna;
  return (c.tipo === "banda" ? [c.objetivo, c.banda] : c.tipo === "maximo" ? [c.maximo] : []) as ColumnaConsigna[];
}

/** La columna del máximo que ventila de una magnitud que va por banda, o `null` si no lo admite. */
export function columnaMaximo(clave: ClaveMagnitud): ColumnaMaximo | null {
  const c = definicion(clave).consigna;
  return c.tipo === "banda" ? ((c.maximo ?? null) as ColumnaMaximo | null) : null;
}

const COLUMNAS_MAXIMO: readonly ColumnaMaximo[] = CLAVES_TARJETA.flatMap((c) => columnaMaximo(c) ?? []);

/** Las columnas de `lecturas` con lo medido y con la consigna que había (los máximos que ventilan, detrás). */
export const COLUMNAS_MEDIDAS: readonly ColumnaMedida[] = CLAVES_MEDIDAS.map((c) => REGISTRO_MAGNITUDES[c].columna);
export const COLUMNAS_REGULADAS: readonly ColumnaRegulada[] = CLAVES_REGULADAS.map((c) => REGISTRO_MAGNITUDES[c].columna);
export const COLUMNAS_CONSIGNA: readonly (ColumnaConsigna | ColumnaMaximo)[] = [...CLAVES_TARJETA.flatMap(columnasConsigna), ...COLUMNAS_MAXIMO];

/** Las medidas que van al final del CSV, con su consigna. El sustrato, la primera, es anterior a los máximos. */
const [CSV_SUSTRATO, ...CSV_POSTERIORES] = CLAVES_MEDIDAS.filter((c) => REGISTRO_MAGNITUDES[c].csv.alFinal).map((c) => [REGISTRO_MAGNITUDES[c].columna, ...columnasConsigna(c)]);

/**
 * Las columnas de magnitudes del CSV del histórico: `primeras`, las que tuvo desde el principio
 * (lo medido y luego sus consignas), y `ultimas`, las que se han ido añadiendo detrás de todo.
 */
export const COLUMNAS_CSV_MAGNITUDES: { primeras: readonly string[]; ultimas: readonly string[] } = {
  primeras: [
    ...CLAVES_MEDIDAS.filter((c) => !REGISTRO_MAGNITUDES[c].csv.alFinal).map((c) => REGISTRO_MAGNITUDES[c].columna),
    ...CLAVES_TARJETA.filter((c) => !REGISTRO_MAGNITUDES[c].csv.alFinal).flatMap(columnasConsigna),
  ],
  ultimas: [...CSV_SUSTRATO, ...COLUMNAS_MAXIMO, ...CSV_POSTERIORES.flat()],
};

// ------------------------------------------------------------ dibujo

type Tono<Color> = Color extends `serie-${infer T}` ? T : undefined;

/** La clase de tono de una magnitud (`hr`, `co2`, `temp`, `vpd`: su color sin `serie-`), o `undefined` si va en tinta. */
export function tonoDe<C extends ClaveMagnitud>(clave: C): Tono<Registro[C]["color"]> {
  return definicion(clave).color?.replace(/^serie-/, "") as Tono<Registro[C]["color"]>;
}

/** La unidad detrás de una cifra, con su espacio; nada en el pH, que no tiene. */
export function sufijoUnidad(unidad: string): string {
  return unidad ? ` ${unidad}` : "";
}

/** Lo que pide `Grafica` (src/app/componentes/grafica.tsx) de una magnitud. */
export function propsGrafica<C extends ClaveMagnitud>(clave: C) {
  const { titulo, unidad, decimales, minimoRango, consigna }: Registro[C] = REGISTRO_MAGNITUDES[clave];
  return { titulo, unidad, decimales, minimoRango, consigna, tono: tonoDe(clave) ?? "" };
}

/** Las cifras de la tarjeta de una caja, en su orden: las magnitudes que tienen consigna. */
export const MEDIDAS_TARJETA = CLAVES_TARJETA.map((magnitud) => {
  const { corto, columna, unidad, decimales, tarjeta } = REGISTRO_MAGNITUDES[magnitud];
  return {
    magnitud,
    titulo: corto,
    campo: columna,
    unidad,
    decimales,
    decimalesMini: tarjeta.decimalesMini,
    minimoRango: tarjeta.minimoRangoMini,
    tono: tonoDe(magnitud),
  };
});
export type MedidaTarjeta = (typeof MEDIDAS_TARJETA)[number];

// ------------------------------------------------------------ valores de una caja

/** Lo que mide ahora una caja, por magnitud; `null` si no la mide o su sensor no está bien. */
export function medidasDe(estado: Pick<EstadoEstacion, "control" | "sensores">): Record<ClaveMedida, number | null> {
  return {
    temperatura: estado.control.temperatura_c,
    humedad: estado.control.humedad_pct,
    co2: estado.control.co2_ppm,
    // Solo si la sonda está bien: nunca su último valor.
    sustrato: temperaturaSustrato(estado),
    luz: luzMedida(estado),
    suelo_1: humedadSueloMedida(estado, "suelo_1"),
    suelo_2: humedadSueloMedida(estado, "suelo_2"),
    ph: aguaMedida(estado, "ph"),
    ec: aguaMedida(estado, "ec"),
    temperatura_2: temperatura2Medida(estado),
    humedad_2: humedad2Medida(estado),
  };
}

/** La consigna de una magnitud con sus números; en la banda, `maximo` es el que ventila (`null` si no hay). */
export type LimitesConsigna = { tipo: "banda"; objetivo: number; banda: number; maximo: number | null } | { tipo: "maximo"; maximo: number };

const LIMITES: Record<ClaveRegulada, (c: Consignas) => LimitesConsigna> = {
  humedad: (c) => ({ tipo: "banda", objetivo: c.humedad.objetivo_pct, banda: c.humedad.banda_pct, maximo: maximoDe(c, "humedad") }),
  temperatura: (c) => ({ tipo: "banda", objetivo: c.temperatura.objetivo_c, banda: c.temperatura.banda_c, maximo: maximoDe(c, "temperatura") }),
  co2: (c) => ({ tipo: "maximo", maximo: c.co2.maximo_ppm }),
};

export function limitesConsigna(clave: ClaveRegulada, consignas: Consignas): LimitesConsigna {
  return LIMITES[clave](consignas);
}

/** Lo mínimo del estado que mira `llevaMagnitud`; tolera que falte cualquier parte. */
export type EstadoConSensores = { sensores?: Partial<Record<SensorMagnitud["id"], { instalado?: boolean; ok?: boolean | null } | null>> | null };

/**
 * ¿Tiene sentido esa magnitud en la caja? No, si la caja ha dicho que no lleva su sensor
 * (`instalado: false`) o si es uno opcional y su grupo no viene en el estado (el firmware no
 * anuncia la capacidad, o la sonda está sin activar). Un sensor que falla sigue estando. Sin
 * estado leído (`null`), sí: solo se oculta lo que se sabe que no está.
 */
export function llevaMagnitud(estado: EstadoConSensores | null | undefined, clave: ClaveMagnitud): boolean {
  const { sensor } = definicion(clave);
  if (!sensor || !estado) return true;
  const grupo = estado.sensores?.[sensor.id];
  if (!grupo) return sensor.capacidad === null;
  return grupo.instalado !== false;
}
