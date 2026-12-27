// Lo que la placa cuenta de sus caídas de WiFi, de los fallos de cada sensor por tipo y de
// las veces que liberó el bus I²C (capacidad `diagnostico_red`, docs/api.md): campos opcionales
// de `GET /api/placa`. Sirve para saber, ante un hueco en el histórico, si la placa perdió la
// red o se colgó. Aquí solo se pasa a texto; lo pinta src/app/placas/piezas.tsx en dos filas
// («Caídas de la WiFi» y «Fallos de los sensores»), sin lo que vale cero.

import { duracion } from "../duracion";
import { TIPOS_FALLO_SENSOR, type FichaPlaca, type IdSensorPlaca, type RedPlaca, type TipoFalloSensor } from "./tipos";

const DESDE_EL_ARRANQUE = "desde el último arranque";

function veces(n: number): string {
  return n === 1 ? "1 vez" : `${n.toLocaleString("es-ES")} veces`;
}

/** La ficha trae las caídas de la WiFi (los cuatro campos van juntos). */
export function tieneCaidasRed(red: RedPlaca): red is RedPlaca & { caidas: number; sin_red_s: number; portales_sin_red: number } {
  return red.caidas !== undefined && red.sin_red_s !== undefined && red.portales_sin_red !== undefined;
}

/** La ficha trae algo de la capacidad `diagnostico_red`: sin nada, la página queda como antes. */
export function tieneDiagnosticoRed(ficha: FichaPlaca): boolean {
  return (
    tieneCaidasRed(ficha.red) ||
    ficha.i2c.recuperaciones !== undefined ||
    Object.values(ficha.sensores).some((s) => s.fallos_por_tipo !== undefined)
  );
}

/**
 * «ninguna desde el último arranque», «1 desde el último arranque; duró 41 s» o «3 desde el
 * último arranque; la última duró 1 min 30 s». Con la placa todavía sin WiFi, «…; la última
 * dura ya 2 min».
 */
export function textoCaidasRed(red: RedPlaca): string | null {
  if (!tieneCaidasRed(red)) return null;
  if (red.caidas === 0) return `ninguna ${DESDE_EL_ARRANQUE}`;
  const base = `${red.caidas.toLocaleString("es-ES")} ${DESDE_EL_ARRANQUE}`;
  if (red.ultima_caida_s === null || red.ultima_caida_s === undefined) return base;
  const cual = red.caidas === 1 ? "" : "la última ";
  return red.conectada
    ? `${base}; ${cual}duró ${duracion(red.ultima_caida_s)}`
    : `${base}; ${cual}dura ya ${duracion(red.ultima_caida_s)}`;
}

const NOMBRES_TIPO: Record<TipoFalloSensor, string> = {
  sin_respuesta: "sin respuesta",
  crc: "de CRC",
  fuera_de_rango: "fuera de rango",
  saturado: "por saturación",
};

/** «ninguno» o «12: 8 sin respuesta, 3 de CRC, 1 fuera de rango» (los tipos a cero no salen). */
export function textoFallosPorTipo(porTipo: Record<TipoFalloSensor, number>): string {
  const partes = TIPOS_FALLO_SENSOR.filter((t) => porTipo[t] > 0).map((t) => `${porTipo[t].toLocaleString("es-ES")} ${NOMBRES_TIPO[t]}`);
  if (partes.length === 0) return "ninguno";
  const total = TIPOS_FALLO_SENSOR.reduce((suma, t) => suma + porTipo[t], 0);
  return `${total.toLocaleString("es-ES")}: ${partes.join(", ")}`;
}

const NOMBRES_SENSOR: Record<IdSensorPlaca, string> = {
  sht45: "Fallos del SHT45",
  scd40: "Fallos del SCD40",
  deposito: "Fallos del flotador",
  sustrato: "Fallos de la sonda del sustrato",
  bh1750: "Fallos del sensor de luz",
  suelo_1: "Fallos de la sonda de humedad del suelo 1",
  suelo_2: "Fallos de la sonda de humedad del suelo 2",
  bandeja: "Fallos del flotador de la bandeja",
  ph: "Fallos de la sonda de pH",
  ec: "Fallos de la sonda de conductividad",
};

export interface FilaFallosSensor {
  id: IdSensorPlaca;
  termino: string;
  texto: string;
}

/** Una fila por cada sensor montado que trae su desglose, en el orden de la ficha. */
export function filasFallosPorTipo(ficha: FichaPlaca): FilaFallosSensor[] {
  const filas: FilaFallosSensor[] = [];
  for (const id of Object.keys(NOMBRES_SENSOR) as IdSensorPlaca[]) {
    const sensor = ficha.sensores[id];
    if (!sensor?.instalado || !sensor.fallos_por_tipo) continue;
    filas.push({ id, termino: NOMBRES_SENSOR[id], texto: textoFallosPorTipo(sensor.fallos_por_tipo) });
  }
  return filas;
}

const NOMBRES_CORTOS: Record<IdSensorPlaca, string> = {
  sht45: "SHT45",
  scd40: "SCD40",
  deposito: "flotador",
  sustrato: "sonda del sustrato",
  bh1750: "sensor de luz",
  suelo_1: "sonda de humedad del suelo 1",
  suelo_2: "sonda de humedad del suelo 2",
  bandeja: "flotador de la bandeja",
  ph: "sonda de pH",
  ec: "sonda de conductividad",
};

/**
 * Las caídas en una línea: «2 desde el último arranque; la última
 * duró 41 s · 1 min 35 s sin WiFi en total · red de configuración abierta 1 vez». Lo que vale
 * cero no se dice.
 */
export function resumenCaidasRed(red: RedPlaca): string | null {
  if (!tieneCaidasRed(red)) return null;
  const partes = [textoCaidasRed(red)!];
  // Con caídas, el total; sin ninguna, solo si la placa tardó en conectar más de un momento.
  if (red.caidas > 0 || red.sin_red_s >= 60) partes.push(`${duracion(red.sin_red_s)} sin WiFi en total`);
  if (red.portales_sin_red > 0) partes.push(`red de configuración abierta ${veces(red.portales_sin_red)}`);
  return partes.join(" · ");
}

/**
 * Los fallos de los sensores en una línea: «ninguno desde el último arranque» o «SHT45: 12 (8
 * sin respuesta, 3 de CRC, 1 fuera de rango) · bus I²C liberado 2 veces». Solo los sensores
 * que han fallado; `null` si la ficha no trae ni el desglose ni las recuperaciones.
 */
export function resumenFallosSensores(ficha: FichaPlaca): string | null {
  const filas = filasFallosPorTipo(ficha);
  const recuperaciones = ficha.i2c.recuperaciones;
  if (filas.length === 0 && recuperaciones === undefined) return null;
  const partes = filas
    .filter((f) => f.texto !== "ninguno")
    .map((f) => `${NOMBRES_CORTOS[f.id]}: ${f.texto.replace(/^([^:]+): (.*)$/, "$1 ($2)")}`);
  if (recuperaciones !== undefined && recuperaciones > 0) partes.push(`bus I²C liberado ${veces(recuperaciones)}`);
  return partes.length === 0 ? `ninguno ${DESDE_EL_ARRANQUE}` : partes.join(" · ");
}

/** Qué revisar con cada tipo de fallo. */
export const PISTAS_FALLO: Record<TipoFalloSensor, string> = {
  sin_respuesta: "«Sin respuesta» suele ser un cable suelto o un sensor al que no le llega la alimentación.",
  crc: "«CRC» es que la lectura llegó dañada: ruido eléctrico o un cable demasiado largo.",
  fuera_de_rango: "«Fuera de rango» es una lectura imposible: si se repite, el sensor está dañado.",
  saturado: "«Saturación» es el sensor de temperatura y humedad mojado por condensación: al SHT45 lo seca la placa con su calentador interno; un SHT31 o un BME280 se secan solos.",
};

/** Las pistas de los tipos de fallo que algún sensor ha tenido, en el orden de `TIPOS_FALLO_SENSOR`. */
export function pistasDeFallos(ficha: FichaPlaca): string[] {
  const vistos = TIPOS_FALLO_SENSOR.filter((t) =>
    Object.values(ficha.sensores).some((s) => s.instalado && (s.fallos_por_tipo?.[t] ?? 0) > 0),
  );
  return vistos.map((t) => PISTAS_FALLO[t]);
}
