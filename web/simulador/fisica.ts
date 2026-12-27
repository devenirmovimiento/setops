// Física del simulador que no es la «de juguete» de siempre: el clima de fuera (constante
// o con ciclo diario), el aire de la caja con humedad absoluta, lo que respira el micelio,
// lo que transpiran y respiran las plantas, lo que gasta un atomizador y el generador de ruido con semilla. Todo son funciones
// puras del reloj de la simulación y del estado: nada depende de la hora real.

import { FRIO_CONDENSA_S, FRIO_C_POR_S, FRIO_LADO_FRIO_C } from "./frio";
import { SECADO_CONSTANTE_S, SECADO_SUELO_PCT } from "./secado";
import { humedadAbsoluta_g_m3, vpd_kPa } from "../src/lib/psicrometria";

/** El aire de fuera de la caja. */
export interface Ambiente {
  temperatura_c: number;
  humedad_pct: number;
  co2_ppm: number;
}

export const TIPOS_AMBIENTE = ["constante", "ciclo"] as const;
export type TipoAmbiente = (typeof TIPOS_AMBIENTE)[number];

export const TIPOS_FISICA = ["juguete", "realista"] as const;
export type TipoFisica = (typeof TIPOS_FISICA)[number];

export const NIVELES_MICELIO = ["bajo", "medio", "alto"] as const;
export type NivelMicelio = (typeof NIVELES_MICELIO)[number];

/** El ambiente de siempre: una habitación fresca que no cambia. */
export const AMBIENTE_CONSTANTE: Ambiente = { temperatura_c: 17, humedad_pct: 55, co2_ppm: 450 };

/** Extremos del ciclo diario: lo más frío y húmedo a las 3:00, lo más cálido y seco a las 15:00. */
export const CICLO_DIARIO = {
  temperatura_min_c: 15,
  temperatura_max_c: 22,
  humedad_min_pct: 45,
  humedad_max_pct: 65,
  hora_mas_calida_h: 15,
};

const DIA_S = 86_400;

/**
 * El aire de fuera en el segundo `reloj_s` de la simulación (que empieza a medianoche).
 * Con `ciclo`, la temperatura sube y baja una vez al día y la humedad relativa va al revés.
 */
export function ambienteEn(tipo: TipoAmbiente, reloj_s: number): Ambiente {
  if (tipo === "constante") return AMBIENTE_CONSTANTE;
  const c = CICLO_DIARIO;
  // 1 a la hora más cálida, -1 doce horas después.
  const onda = Math.cos((2 * Math.PI * (reloj_s - c.hora_mas_calida_h * 3600)) / DIA_S);
  return {
    temperatura_c: (c.temperatura_max_c + c.temperatura_min_c) / 2 + ((c.temperatura_max_c - c.temperatura_min_c) / 2) * onda,
    humedad_pct: (c.humedad_max_pct + c.humedad_min_pct) / 2 - ((c.humedad_max_pct - c.humedad_min_pct) / 2) * onda,
    co2_ppm: AMBIENTE_CONSTANTE.co2_ppm,
  };
}

/**
 * CO₂ que produce el micelio, en ppm por segundo: de unos 6 a 30 ppm por minuto, lo que
 * sube una caja de unos 60 l con un bloque colonizado. Así, entre una renovación y otra
 * (o entre dos ventilaciones por CO₂ alto) la caja pasa varios minutos cerrada y deja
 * tramos que sirven para estimar la actividad del micelio (src/lib/micelio.ts).
 */
export const PRODUCCION_CO2_PPM_S: Record<NivelMicelio, number> = { bajo: 0.1, medio: 0.22, alto: 0.5 };

/** Lo que vive en la caja: micelio (lo de siempre) o plantas. */
export const TIPOS_CARGA = ["setas", "plantas"] as const;
export type TipoCarga = (typeof TIPOS_CARGA)[number];

/** Cómo crecen las plantas de una caja (`tamanoPlantas`). */
export interface CrecimientoPlantas {
  /** Días que llevan al empezar la simulación. */
  dias: number;
  /** Días en los que llegan a la mitad de su tamaño. */
  dias_mitad: number;
  /** Tamaño adulto: 1 es una caja llena de hoja. */
  masa: number;
}

/** Si no se dice otra cosa: una caja llena de hoja que ya va por la mitad de su crecimiento. */
export const CRECIMIENTO_POR_DEFECTO: CrecimientoPlantas = { dias: 25, dias_mitad: 25, masa: 1 };

/** Cuánta hoja hay a los `dias`: una curva en S, lenta al nacer y al hacerse adultas. */
export function tamanoPlantas(c: CrecimientoPlantas, dias: number = c.dias): number {
  return c.masa / (1 + Math.exp((-4 * (dias - c.dias_mitad)) / c.dias_mitad));
}

/** Las plantas en un paso: cuánta hoja (1, la caja llena) y cuánta luz les da (1, una luz al 100 %). */
export interface Plantas {
  tamano: number;
  luz: number;
}

// Órdenes de magnitud para una caja de unos 100 l, no medidas: sirven para ver la forma del día.
/** Agua que evapora el sustrato húmedo, en g/m³ por segundo y por kPa de VPD, haya o no hoja. */
const EVAPORACION_SUSTRATO = 0.004;
/** Lo que transpira la caja llena de hoja: a oscuras, con los estomas casi cerrados, y lo que añade la luz. */
const TRANSPIRACION_OSCURO = 0.003;
const TRANSPIRACION_LUZ = 0.015;
/** CO₂ que gasta la caja llena de hoja con toda la luz y CO₂ de sobra, en ppm por segundo. */
const FOTOSINTESIS_PPM_S = 0.6;
/** Por debajo de este CO₂ la hoja ya no gana nada (punto de compensación). */
const COMPENSACION_CO2_PPM = 60;
/** CO₂ por encima de la compensación con el que la fotosíntesis va a la mitad. */
const SEMISATURACION_CO2_PPM = 300;
/** CO₂ que respira la caja llena de hoja a 20 °C, de día y de noche; se dobla cada 10 °C. */
const RESPIRACION_PPM_S = 0.08;

/**
 * Lo que las plantas y su sustrato echan al aire por segundo: agua (g/m³) y CO₂ (ppm, negativo
 * cuando la fotosíntesis gasta más de lo que respiran). Transpiran según el VPD, así que más con
 * calor y nada con el aire saturado, y más con luz.
 */
export function flujosPlantas(aire: Aire, p: Plantas): { vapor_g_m3_s: number; co2_ppm_s: number } {
  const vpd = Math.max(0, vpd_kPa(aire.temperatura_c, aire.humedad_pct) ?? 0);
  const disponible = Math.max(0, aire.co2_ppm - COMPENSACION_CO2_PPM);
  const fotosintesis = (FOTOSINTESIS_PPM_S * p.luz * disponible) / (disponible + SEMISATURACION_CO2_PPM);
  const respiracion = RESPIRACION_PPM_S * 2 ** ((aire.temperatura_c - 20) / 10);
  return {
    vapor_g_m3_s: vpd * (EVAPORACION_SUSTRATO + p.tamano * (TRANSPIRACION_OSCURO + TRANSPIRACION_LUZ * p.luz)),
    co2_ppm_s: p.tamano * (respiracion - fotosintesis),
  };
}

/** Lo que escapa por las juntas con una cúpula encima, respecto a la caja sin ella. */
export const FUGA_CON_CUPULA = 0.1;

/** Agua que saca del depósito cada atomizador encendido: unos 250 ml por hora. */
export const CONSUMO_ATOMIZADOR_ML_S = 0.07;
/** Depósito con el que arranca la física realista si no se dice otro. */
export const DEPOSITO_REALISTA_ML = 2000;

/**
 * Generador de ruido reproducible (mulberry32): con la misma semilla da siempre la misma
 * serie de números entre 0 y 1.
 */
export function aleatorioConSemilla(semilla: number): () => number {
  let a = semilla >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4_294_967_296;
  };
}

/** El aire de dentro de la caja. */
export interface Aire {
  temperatura_c: number;
  humedad_pct: number;
  co2_ppm: number;
}

/** Lo que actúa sobre el aire de la caja durante un paso. */
export interface Entradas {
  /** Atomizadores nebulizando de verdad (encendidos y con agua): 0, 1 o 2. */
  atomizando: number;
  ventilador: boolean;
  /**
   * Potencia a la que gira el ventilador encendido, de 0 a 1 (ajuste
   * `ventilador_potencia_pct`). El aire que mueve escala con ella. Sin decir nada, 1.
   */
  potenciaVentilador?: number;
  calentador: boolean;
  /** Lo que calientan las luces encendidas, en °C por segundo (0 si no se dice). */
  calorLuces_c_s?: number;
  /** Un deshumidificador que saca agua del aire. */
  secando?: boolean;
  /** Lo que calienta la caja el deshumidificador, seque o no, en °C por segundo. */
  calorSecado_c_s?: number;
  /** Un aparato de frío que enfría: baja la temperatura y el agua condensa en su lado frío. */
  enfriando?: boolean;
  puertaAbierta: boolean;
  /** Lo que produce el micelio; con `plantas`, 0. */
  produccionCo2_ppm_s: number;
  /** Las plantas de la caja; sin ellas, el CO₂ no baja del de fuera. */
  plantas?: Plantas;
  /** Fracción de la fuga de siempre por las juntas (1 si no se dice). */
  fuga?: number;
  ambiente: Ambiente;
}

// Renovaciones de aire por segundo. Una caja de unos 100 l con un ventilador de 10 m³/h
// cambia su aire cada medio minuto; cerrada pierde una renovación cada cuarto de hora.
export const FUGA_POR_S = 0.001;
const VENTILADOR_POR_S = 0.03;
/**
 * Lo que la física de juguete acerca la humedad a la de fuera por segundo. Es una caja bien
 * cerrada: con las ráfagas de fábrica (30 s cada 90) y el autoajuste llega a la consigna. Con
 * el doble o más, lo que pierde en cada reposo iguala a lo que sube la ráfaga calculada, la
 * humedad se queda rozando el objetivo y la niebla suma hasta el tiempo máximo.
 */
export const FUGA_JUGUETE_POR_S = 0.0004;
/**
 * Lo que tarda la niebla en evaporarse y llegar al SHT45 (constante de tiempo), en las dos
 * físicas. Con los dos atomizadores seguidos, la humedad de la de juguete sube aún unos 6 puntos al
 * apagarlos, como en la caja real (5–7, firmware/lib/setops_core/src/autoajuste.h).
 */
export const RETARDO_NIEBLA_S = 10;
/** Lo que añade una puerta abierta, a las renovaciones (física realista) o al tirón hacia fuera (de juguete). */
export const PUERTA_POR_S = 0.05;
// La temperatura va más despacio que el aire: paredes, sustrato y agua guardan calor.
const PAREDES_POR_S = 0.002;
const VENTILADOR_CALOR_POR_S = 0.004;
/** Lo que una puerta abierta acerca la temperatura a la de fuera, por segundo. */
export const PUERTA_CALOR_POR_S = 0.01;
const CALENTADOR_C_POR_S = 0.02;
/** Vapor que aporta cada atomizador al aire, en g/m³ por segundo (el resto de la niebla cae). */
const APORTE_ATOMIZADOR_G_M3_S = 0.06;
/** Por encima de esto el vapor condensa en las paredes. */
const HUMEDAD_MAXIMA_PCT = 99.5;

/** Gramos de agua por m³ de aire saturado a esa temperatura. */
export function saturacion_g_m3(temperatura_c: number): number {
  return humedadAbsoluta_g_m3(temperatura_c, 100) ?? 0;
}

/**
 * Fracción del caudal máximo que mueve el ventilador: 0 apagado y, encendido, su potencia
 * (de 0 a 1; 1 si no se dice). Es una aproximación lineal: vale para ver el efecto del
 * ajuste, no para dimensionar una caja.
 */
export function caudalVentilador(encendido: boolean, potencia = 1): number {
  if (!encendido) return 0;
  return Math.min(1, Math.max(0, potencia));
}

/**
 * Un paso de `dt` segundos de la física realista. El aire guarda gramos de agua, no un
 * porcentaje: calentar no añade ni quita agua, así que baja la humedad relativa; ventilar
 * (o abrir la puerta) mezcla el aire con el de fuera y acerca a él la temperatura, el agua
 * y el CO₂; lo que pasa de la saturación, condensa.
 */
export function pasoRealista(aire: Aire, e: Entradas, dt: number): Aire {
  const caudal = caudalVentilador(e.ventilador, e.potenciaVentilador);
  const renovaciones = FUGA_POR_S * (e.fuga ?? 1) + caudal * VENTILADOR_POR_S + (e.puertaAbierta ? PUERTA_POR_S : 0);
  const mezcla = 1 - Math.exp(-renovaciones * dt);
  const flujos = e.plantas ? flujosPlantas(aire, e.plantas) : null;
  const vaporFuera = (saturacion_g_m3(e.ambiente.temperatura_c) * e.ambiente.humedad_pct) / 100;
  let vapor = (saturacion_g_m3(aire.temperatura_c) * aire.humedad_pct) / 100;
  vapor += (vaporFuera - vapor) * mezcla + e.atomizando * APORTE_ATOMIZADOR_G_M3_S * dt;
  if (flujos) vapor += flujos.vapor_g_m3_s * dt;
  if (e.secando) {
    const suelo = (saturacion_g_m3(aire.temperatura_c) * SECADO_SUELO_PCT) / 100;
    vapor -= Math.max(0, vapor - suelo) * (1 - Math.exp(-dt / SECADO_CONSTANTE_S));
  }

  if (e.enfriando) {
    const suelo = saturacion_g_m3(aire.temperatura_c - FRIO_LADO_FRIO_C);
    vapor -= Math.max(0, vapor - suelo) * (1 - Math.exp(-dt / FRIO_CONDENSA_S));
  }

  const produccion = e.produccionCo2_ppm_s + (flujos?.co2_ppm_s ?? 0);
  const co2 = aire.co2_ppm + (e.ambiente.co2_ppm - aire.co2_ppm) * mezcla + produccion * dt;

  const calor =
    PAREDES_POR_S + caudal * VENTILADOR_CALOR_POR_S + (e.puertaAbierta ? PUERTA_CALOR_POR_S : 0);
  const temperatura =
    aire.temperatura_c +
    (e.ambiente.temperatura_c - aire.temperatura_c) * (1 - Math.exp(-calor * dt)) +
    ((e.calentador ? CALENTADOR_C_POR_S : 0) + (e.calorLuces_c_s ?? 0) + (e.calorSecado_c_s ?? 0) - (e.enfriando ? FRIO_C_POR_S : 0)) * dt;

  const saturacion = saturacion_g_m3(temperatura);
  const humedad = saturacion > 0 ? (100 * Math.max(0, vapor)) / saturacion : 0;
  return {
    temperatura_c: temperatura,
    humedad_pct: Math.min(HUMEDAD_MAXIMA_PCT, humedad),
    // Solo las plantas gastan CO₂: el micelio nunca lo deja por debajo del de fuera.
    co2_ppm: Math.max(flujos ? 0 : e.ambiente.co2_ppm, co2),
  };
}
