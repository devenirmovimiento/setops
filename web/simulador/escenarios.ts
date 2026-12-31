// Escenarios de fallo del simulador: guiones deterministas que hacen pasar algo a la
// estación en momentos fijos del reloj de la simulación, siempre los mismos, para poder
// ver cómo responde la web (y repetirlo). Ninguno usa el azar ni la hora real.

import type { EstacionSimulada } from "./estacion-simulada";

export const ESCENARIOS = {
  "deposito-que-se-vacia": "depósito de 20 ml que se vacía en menos de una hora: atomizadores en «sin_efecto»",
  "wifi-inestable": "señal floja y, cada 10 min, tres ratos sin responder (15, 45 y 90 s)",
  reinicios: "cada 10 min se reinicia por «perro_guardian» y tarda 5 s en volver",
  "sensor-intermitente": "lecturas fallidas sueltas, nunca tres seguidas: no hay sensor caído",
  "puerta-abierta": "cada 20 min, puerta abierta 3 min: el clima se va al de fuera",
  "cable-scl-suelto": "cada 10 min, el cable SCL se suelta 2 min: no contesta ningún sensor y sale «bus_scl_sin_subida»",
  "riego-sin-agua": "riega por humedad con la bomba en seco: la tierra no se moja y a los dos riegos queda bloqueado",
  "sonda-fuera-de-la-maceta": "riega por humedad con la sonda al aire: se moja la tierra, pero la sonda no lo ve y a los dos riegos queda bloqueado",
  "deshumidificador-lleno": "fuera hay más humedad que la máxima: ventilar no basta, pasa a secar con el depósito lleno y acaba avisando de que no la baja",
  "exterior-caluroso": "fuera hay 32 °C, más que la máxima: ventilar no basta y pasa a enfriar con su aparato de frío, respetando los tiempos del compresor",
  "exterior-variable":
    "con el segundo sensor fuera de la caja y máximos de 96 % y 26 °C, el aire de fuera pasa cada 20 min de fresco y seco (18 °C, 50 %) a caluroso y húmedo (31 °C, 99 %): la caja solo ventila por sus máximos cuando ayuda y, si no, lo dice («exterior_no_ayuda»)",
  "sensor-deriva":
    "con un segundo sensor de clima dentro de la caja, que va leyendo cada vez más humedad que el principal (1 punto cada 2 min, hasta 10): a los diez minutos de no coincidir la caja pasa a «sensores en desacuerdo» y la niebla solo enciende si la piden los dos",
  "enriquecer-co2": "plantas con luz de 4:00 a 0:00 y un CO₂ mínimo de 900 ppm: la válvula de la botella da pulsos cuando baja",
  "botella-vacia": "lo mismo con la botella vacía: el CO₂ no sube y a los cinco pulsos la válvula queda bloqueada",
  "fuga-co2": "lo mismo, y a los 10 min la válvula deja de cerrar durante 5 min cada media hora: la caja pasa de 2000 ppm aunque ventile",
} as const;

export type NombreEscenario = keyof typeof ESCENARIOS;

export const NOMBRES_ESCENARIO = Object.keys(ESCENARIOS) as NombreEscenario[];

export function esEscenario(nombre: string): nombre is NombreEscenario {
  return Object.hasOwn(ESCENARIOS, nombre);
}

/** Los que necesitan una caja con riego: sin otra composición, llevan bomba y sonda de suelo. */
export function esEscenarioDeRiego(nombre: NombreEscenario | null): boolean {
  return nombre === "riego-sin-agua" || nombre === "sonda-fuera-de-la-maceta";
}

/** Los que necesitan una caja que enriquece con CO₂: sin otra composición, llevan luz y válvula. */
export function esEscenarioDeCo2(nombre: NombreEscenario | null): boolean {
  return nombre === "enriquecer-co2" || nombre === "botella-vacia" || nombre === "fuga-co2";
}

/** El del aire de fuera que cambia: sin otra composición, lleva el segundo sensor de clima fuera de la caja. */
export function esEscenarioDeExterior(nombre: NombreEscenario | null): boolean {
  return nombre === "exterior-variable";
}

/** El del sensor que deriva: sin otra composición, lleva el segundo sensor de clima dentro de la caja. */
export function esEscenarioDeDeriva(nombre: NombreEscenario | null): boolean {
  return nombre === "sensor-deriva";
}

/**
 * Escenarios de conjunto: no le pasan algo a cada estación, sino que deciden cuáles se
 * levantan y cómo está cada una. Con uno de estos, `--estaciones` y las opciones por
 * estación no cuentan.
 */
export const ESCENARIOS_DE_CONJUNTO = {
  "muchas-cajas":
    "30 cajas con nombre propio en los puertos 8101 a 8130, unas con un sensor caído, sin agua o la puerta abierta, una caída (no se levanta), una en pausa y una fuera de servicio (simulador/muchas-cajas.ts)",
} as const;

/** Depósito con el que arranca `deposito-que-se-vacia` si no se dice otro volumen. */
export const DEPOSITO_ESCENARIO_ML = 20;

/** Tramos `[desde, hasta)` en segundos dentro de un ciclo que se repite cada `periodo_s`. */
interface Guion {
  periodo_s: number;
  tramos: readonly (readonly [number, number])[];
}

/** `wifi-inestable`: cuándo no responde. */
export const WIFI_SIN_RESPUESTA: Guion = { periodo_s: 600, tramos: [[120, 135], [300, 345], [480, 570]] };
/** `wifi-inestable`: señal que anuncia, en vez de los -60 dBm de siempre. */
export const WIFI_RSSI_DEBIL_DBM = -84;
/** `reinicios`: cada cuánto se reinicia y cuánto tarda en volver a responder. */
export const REINICIO_CADA_S = 600;
export const REINICIO_ARRANQUE_S = 5;
/** `sensor-intermitente`: cuándo falla cada lectura. El SHT45 lee cada segundo y el SCD40 cada 5. */
export const LECTURAS_PERDIDAS_SHT45: Guion = { periodo_s: 60, tramos: [[20, 22]] };
export const LECTURAS_PERDIDAS_SCD40: Guion = { periodo_s: 120, tramos: [[61, 71]] };
/** `puerta-abierta`: cuándo está abierta. */
export const PUERTA_ABIERTA: Guion = { periodo_s: 1200, tramos: [[600, 780]] };

/** `cable-scl-suelto`: cuándo está suelto el cable. */
export const CABLE_SCL_SUELTO: Guion = { periodo_s: 600, tramos: [[60, 180]] };

/** `exterior-variable`: cuándo fuera hace calor y humedad, los dos aires y los máximos que se ponen si las consignas no los traen. */
export const EXTERIOR_CALUROSO_Y_HUMEDO: Guion = { periodo_s: 2400, tramos: [[300, 1500]] };
export const AIRE_FRESCO_Y_SECO = { temperatura_c: 18, humedad_pct: 50 };
export const AIRE_CALUROSO_Y_HUMEDO = { temperatura_c: 31, humedad_pct: 99 };
export const MAXIMOS_DE_EXTERIOR = { humedad_pct: 96, temperatura_c: 26 };

/** `sensor-deriva`: cada cuánto lee el segundo sensor un punto más de humedad que el principal, y hasta cuántos. */
export const DERIVA_CADA_S = 120;
export const DERIVA_MAXIMA_PCT = 10;

/** `fuga-co2`: cuándo no cierra la válvula. */
export const FUGA_CO2: Guion = { periodo_s: 1800, tramos: [[600, 900]] };

function enTramo(guion: Guion, reloj_s: number): boolean {
  const fase = reloj_s % guion.periodo_s;
  return guion.tramos.some(([desde, hasta]) => fase >= desde && fase < hasta);
}

/**
 * Aplica el guion del escenario de la estación al segundo `reloj_s` al que acaba de
 * llegar tras avanzar `dt`. Lo llama `paso()` antes de la física y del lazo de control.
 */
export function aplicarEscenario(e: EstacionSimulada, dt: number): void {
  const reloj_s = e.reloj_s;
  switch (e.escenario) {
    case "wifi-inestable": {
      const sinRed = enTramo(WIFI_SIN_RESPUESTA, reloj_s);
      if (sinRed !== e.sinRed) e.anotar(sinRed ? "WiFi: deja de responder" : "WiFi: vuelve a responder");
      e.sinRed = sinRed;
      e.rssiBase_dbm = WIFI_RSSI_DEBIL_DBM;
      break;
    }
    case "reinicios": {
      // Se reinicia al cruzar cada múltiplo del periodo, aunque el paso sea de varios segundos.
      if (Math.floor(reloj_s / REINICIO_CADA_S) > Math.floor((reloj_s - dt) / REINICIO_CADA_S)) {
        e.reiniciar("perro_guardian");
        e.anotar("reinicio por el perro guardián");
      }
      e.sinRed = reloj_s >= REINICIO_CADA_S && reloj_s % REINICIO_CADA_S < REINICIO_ARRANQUE_S;
      break;
    }
    case "sensor-intermitente":
      e.lecturaFallida.sht45 = enTramo(LECTURAS_PERDIDAS_SHT45, reloj_s);
      e.lecturaFallida.scd40 = enTramo(LECTURAS_PERDIDAS_SCD40, reloj_s);
      break;
    case "puerta-abierta": {
      const abierta = enTramo(PUERTA_ABIERTA, reloj_s);
      if (abierta !== e.puertaAbierta) e.anotar(abierta ? "puerta abierta" : "puerta cerrada");
      e.puertaAbierta = abierta;
      break;
    }
    case "cable-scl-suelto": {
      const suelto = enTramo(CABLE_SCL_SUELTO, reloj_s);
      if (suelto !== (e.codigoBus !== null)) e.anotar(suelto ? "cable SCL suelto" : "cable SCL conectado de nuevo");
      e.fallarBus(suelto ? "bus_scl_sin_subida" : null);
      break;
    }
    case "riego-sin-agua":
      e.riegoSinAgua = true;
      break;
    case "sonda-fuera-de-la-maceta":
      e.suelo.poner("aire");
      break;
    case "deshumidificador-lleno":
      e.secadorLleno = true;
      break;
    case "botella-vacia":
      e.botellaVacia = true;
      break;
    case "exterior-variable": {
      const caluroso = enTramo(EXTERIOR_CALUROSO_Y_HUMEDO, reloj_s);
      const aire = caluroso ? AIRE_CALUROSO_Y_HUMEDO : AIRE_FRESCO_Y_SECO;
      if (e.exterior.temperatura_c !== aire.temperatura_c) {
        e.anotar(caluroso ? "fuera pasa a hacer calor y humedad (31 °C, 99 %)" : "fuera vuelve a estar fresco y seco (18 °C, 50 %)");
      }
      e.exterior = { ...aire };
      break;
    }
    case "sensor-deriva": {
      const deriva = Math.min(DERIVA_MAXIMA_PCT, Math.floor(reloj_s / DERIVA_CADA_S));
      if (deriva === DERIVA_MAXIMA_PCT && Math.floor((reloj_s - dt) / DERIVA_CADA_S) < DERIVA_MAXIMA_PCT) {
        e.anotar(`el segundo sensor de clima ya lee ${DERIVA_MAXIMA_PCT} puntos de humedad más que el principal`);
      }
      e.desviarClima2({ humedad_pct: deriva });
      break;
    }
    case "fuga-co2": {
      const fuga = enTramo(FUGA_CO2, reloj_s);
      if (fuga !== e.fugaCo2) e.anotar(fuga ? "la válvula de CO₂ no cierra" : "la válvula de CO₂ vuelve a cerrar");
      e.fugaCo2 = fuga;
      break;
    }
    // `deposito-que-se-vacia`, `exterior-caluroso` y `enriquecer-co2` no necesitan guion: van montados desde el arranque.
    default:
      break;
  }
}
