// La placa de cada estación (/placas y la subsección «Placa y composición» de cada una,
// /estaciones/<id>/composicion): sus sensores y sus salidas. Aquí está lo que las páginas
// calculan, sin React: qué fila tiene cada sensor y cada salida, los avisos (sensor sin respuesta, señal floja, firmware atrasado) y los textos.
//
// Sale de tres sitios, y ninguno se pide de más a la placa: la fila de la estación (base de
// datos), el último estado del recolector (`/api/estado`, cada 10 s) y la ficha de la placa
// (`GET /api/placa`, con caché de un minuto: placa-en-cache.ts). Sin la ficha (firmware sin
// la capacidad `placa`, o estación que no responde) se enseña lo que dan los otros dos.

import { WIFI_DEBIL_DBM } from "@/lib/alertas";
import { esSondaAgua, nombreSondaAgua } from "@/lib/api-estacion/agua";
import { salidasDe } from "@/lib/api-estacion/salidas";
import { nombreModelo } from "@/lib/api-estacion/modelos-sensor";
import {
  CONEXIONES_SENSOR,
  IDS_SENSOR_PLACA,
  IDS_SENSOR_OPCIONAL,
  aguaMedida,
  nombreSondaSuelo,
  esFalloDeBus,
  nombreSalida,
  type Conmutador,
  type EstadoEstacion,
  type FichaPlaca,
  type IdSensorPlaca,
  type SensorPlaca,
} from "@/lib/api-estacion/tipos";
import type { TonoChip } from "@/app/componentes/tono";
import { composicionVista, ELEMENTO_I2C, type ComposicionVista } from "@/lib/composicion";
import type { Estacion } from "@/lib/estaciones";
import { contextoDe, explicarActuador, type TonoExplicacion } from "@/lib/explicacion";
import { actualizacionOfrecida, type FirmwareDisponible } from "@/lib/firmware-disponible";
import { REGISTRO_MAGNITUDES } from "@/lib/magnitudes";
import { placaDeLaEstacion, type MotivoSinFicha, type PlacaLeida } from "@/lib/placa-en-cache";
import { recolector, type Conexion, type EstadoVivo } from "@/lib/recolector";

/** Tono de una insignia (el de `Chip`, src/app/componentes/tono.ts). */
type Tono = Exclude<TonoChip, "info">;

/** Por debajo de esto la señal WiFi se da por floja y sale como aviso. */
export const WIFI_FLOJA_DBM = -70;

/**
 * La señal WiFi con palabras: «muy buena» hasta −60 dBm, «buena» hasta −70, «floja» hasta
 * el umbral de la alerta de WiFi débil (−80) y «muy floja» por debajo.
 */
export function calidadSenal(rssi_dbm: number): { texto: string; floja: boolean } {
  if (rssi_dbm >= -60) return { texto: "muy buena", floja: false };
  if (rssi_dbm >= WIFI_FLOJA_DBM) return { texto: "buena", floja: false };
  if (rssi_dbm >= WIFI_DEBIL_DBM) return { texto: "floja", floja: true };
  return { texto: "muy floja", floja: true };
}

/** «−58 dBm (muy buena)», o `null` sin dato. */
export function textoSenal(rssi_dbm: number | null | undefined): string | null {
  if (rssi_dbm === null || rssi_dbm === undefined) return null;
  return `${String(rssi_dbm).replace("-", "−")} dBm (${calidadSenal(rssi_dbm).texto})`;
}

/** Revisión del silicio como la da el ESP-IDF (`301`) en palabras: «v3.1». */
export function textoRevision(revision: number): string {
  return `v${Math.floor(revision / 100)}.${revision % 100}`;
}

/** Bytes en la unidad que mejor se lee: «2,8 GB», «4 MB», «182 kB», «512 B». */
export function textoBytes(bytes: number): string {
  const n = (v: number) => v.toLocaleString("es-ES", { maximumFractionDigits: 1 });
  if (bytes >= 1024 ** 3) return `${n(bytes / 1024 ** 3)} GB`;
  if (bytes >= 1024 * 1024) return `${n(bytes / (1024 * 1024))} MB`;
  if (bytes >= 1024) return `${n(bytes / 1024)} kB`;
  return `${bytes} B`;
}

function numero(valor: number, decimales: number): string {
  return valor.toLocaleString("es-ES", { maximumFractionDigits: decimales, minimumFractionDigits: decimales });
}

const SENSORES: Record<IdSensorPlaca, { nombre: string; mide: string }> = {
  sht45: { nombre: "SHT45", mide: "temperatura y humedad" },
  scd40: { nombre: "SCD40", mide: "CO₂" },
  deposito: { nombre: "Nivel del depósito", mide: "flotador: hay agua o no" },
  sustrato: { nombre: "Sonda del sustrato", mide: "DS18B20: temperatura del sustrato" },
  bh1750: { nombre: "BH1750", mide: "luz" },
  clima_2: { nombre: "Segundo sensor de clima", mide: "temperatura y humedad, para contrastar" },
  suelo_1: { nombre: nombreSondaSuelo("suelo_1"), mide: "capacitiva: humedad de la tierra" },
  suelo_2: { nombre: nombreSondaSuelo("suelo_2"), mide: "capacitiva: humedad de la tierra" },
  bandeja: { nombre: "Bandeja del riego", mide: "flotador: seca o con agua" },
  ph: { nombre: nombreSondaAgua("ph"), mide: "pH del agua" },
  ec: { nombre: nombreSondaAgua("ec"), mide: "sales disueltas en el agua" },
};

export interface FilaSensor {
  id: IdSensorPlaca;
  /** En los dos del bus, su modelo si la placa lo dice (`modelos_sensor`): «SHT31», «SCD41». */
  nombre: string;
  /** Qué mide, en pocas palabras. */
  mide: string;
  /** La caja lo lleva (configurado). `null` si no se sabe (sin ficha ni estado). */
  instalado: boolean | null;
  /** La placa lo ve conectado, según su ficha. `null` si no se sabe o no hay ficha. */
  detectado: boolean | null;
  /** «I²C 0x44», «GPIO 32 (contacto)», «GPIO 4 (un hilo)»; `null` sin ficha. */
  conexion: string | null;
  serie: string | null;
  /** La última lectura en texto («21,4 °C · 91,2 %»), o `null` si no hay ninguna. */
  lectura: string | null;
  /** ms Unix de esa lectura. */
  lecturaMs: number | null;
  /** Fallos desde el arranque, de la ficha; `null` sin ficha. */
  fallos: number | null;
  /**
   * Si responde: `true` o `false` para los que dan lecturas e instalados, con datos en
   * vivo o con la ficha; `null` si no se puede decir (no instalado, sin datos, el flotador).
   */
  responde: boolean | null;
  /** La insignia de la fila. */
  estado: { texto: string; tono: Tono };
}

function textoConexion(s: SensorPlaca): string {
  if (s.conexion === CONEXIONES_SENSOR.i2c) return `I²C ${s.direccion ?? "?"}`;
  const pin = s.pin === undefined ? "GPIO ?" : `GPIO ${s.pin}`;
  if (s.conexion === CONEXIONES_SENSOR.digital) return `${pin} (contacto)`;
  if (s.conexion === CONEXIONES_SENSOR.un_hilo) return `${pin} (un hilo)`;
  if (s.conexion === CONEXIONES_SENSOR.analogica) return `${pin} (analógica)`;
  return `${pin} (${s.conexion})`;
}

/** La última lectura de un sensor en `/api/estado`: su texto, su edad y si es válida. */
function lecturaDe(
  id: IdSensorPlaca,
  estado: EstadoEstacion | null,
): { texto: string | null; edad_s: number | null; ok: boolean | null } {
  if (!estado) return { texto: null, edad_s: null, ok: null };
  const partes: string[] = [];
  if (id === "sht45") {
    const s = estado.sensores.sht45;
    if (s.temperatura_c !== null) partes.push(`${numero(s.temperatura_c, 1)} °C`);
    if (s.humedad_pct !== null) partes.push(`${numero(s.humedad_pct, 1)} %`);
    return { texto: partes.join(" · ") || null, edad_s: s.edad_s, ok: s.ok };
  }
  if (id === "scd40") {
    const s = estado.sensores.scd40;
    if (s.co2_ppm !== null) partes.push(`${numero(s.co2_ppm, 0)} ppm`);
    if (s.temperatura_c !== null) partes.push(`${numero(s.temperatura_c, 1)} °C`);
    if (s.humedad_pct !== null) partes.push(`${numero(s.humedad_pct, 1)} %`);
    return { texto: partes.join(" · ") || null, edad_s: s.edad_s, ok: s.ok };
  }
  if (id === "deposito") {
    const d = estado.sensores.deposito;
    if (!d || !d.instalado || d.ok === null) return { texto: null, edad_s: null, ok: null };
    // El flotador no tiene edad: su estado es el del momento de la respuesta.
    return { texto: d.ok ? "hay agua" : "sin agua", edad_s: 0, ok: d.ok };
  }
  if (id === "bh1750") {
    const l = estado.sensores.bh1750;
    if (!l) return { texto: null, edad_s: null, ok: null };
    return { texto: l.luz_lux === null ? null : `${numero(l.luz_lux, 0)} lx`, edad_s: l.edad_s, ok: l.ok };
  }
  if (id === "clima_2") {
    const c = estado.sensores.clima_2;
    if (!c) return { texto: null, edad_s: null, ok: null };
    if (c.temperatura_c !== null) partes.push(`${numero(c.temperatura_c, 1)} °C`);
    if (c.humedad_pct !== null) partes.push(`${numero(c.humedad_pct, 1)} %`);
    return { texto: partes.join(" · ") || null, edad_s: c.edad_s, ok: c.ok };
  }
  if (id === "bandeja") {
    const b = estado.sensores.bandeja;
    if (!b || b.ok === null) return { texto: null, edad_s: null, ok: null };
    return { texto: b.ok ? "seca" : "con agua", edad_s: 0, ok: b.ok };
  }
  if (esSondaAgua(id)) {
    const a = estado.sensores[id];
    if (!a) return { texto: null, edad_s: null, ok: null };
    const v = aguaMedida(estado, id);
    const { unidad, decimales } = REGISTRO_MAGNITUDES[id];
    const sin = a.puntos_calibracion === 0 ? ", sin calibrar" : "";
    return { texto: v === null ? null : `${id === "ph" ? "pH " : ""}${numero(v, decimales)}${unidad ? ` ${unidad}` : ""}${sin}`, edad_s: a.edad_s, ok: a.ok };
  }
  if (id !== "sustrato") {
    const h = estado.sensores[id];
    if (!h) return { texto: null, edad_s: null, ok: null };
    // Sin calibrar no hay porcentaje: se enseña lo que mide, que es lo que hay que calibrar.
    const mv = h.lectura_mv === null ? null : `${numero(h.lectura_mv, 0)} mV`;
    const texto = h.humedad_pct !== null ? `${numero(h.humedad_pct, 1)} %` : h.calibrada || mv === null ? mv : `${mv}, sin calibrar`;
    return { texto, edad_s: h.edad_s, ok: h.ok };
  }
  const s = estado.sensores.sustrato;
  if (!s) return { texto: null, edad_s: null, ok: null };
  return { texto: s.temperatura_c === null ? null : `${numero(s.temperatura_c, 1)} °C`, edad_s: s.edad_s, ok: s.ok };
}

/**
 * Una fila por sensor: siempre los cuatro de `IDS_SENSOR_PLACA` y, solo si están, el de luz y las sondas del agua (los
 * que la placa ha encontrado) y las sondas de suelo (las que lleva la composición). `enVivo` dice si `estado` es de ahora
 * (estación conectada): si no lo es, la lectura se enseña como la última conocida y no se dice si el
 * sensor responde. `fichaActual`, si la ficha es de ahora y vale lo que dice de `detectado`.
 */
export function filasSensores(
  ficha: FichaPlaca | null,
  vivo: Pick<EstadoVivo, "estado" | "ultimaRespuesta">,
  enVivo: boolean,
  fichaActual = ficha !== null,
): FilaSensor[] {
  const estado = vivo.estado;
  const ids: IdSensorPlaca[] = [
    ...IDS_SENSOR_PLACA,
    ...IDS_SENSOR_OPCIONAL.filter((id) => ficha?.sensores[id] !== undefined || estado?.sensores[id] !== undefined),
  ];
  return ids.map((id): FilaSensor => {
    const deFicha = ficha?.sensores[id] ?? null;
    const lectura = lecturaDe(id, estado);
    // Sin ficha: el SHT45 va siempre y el SCD40, salvo que el estado diga que no; los
    // opcionales, lo que diga el estado.
    const instalado =
      deFicha?.instalado ??
      (id === "sht45"
        ? true
        : id === "scd40"
          ? estado?.sensores.scd40.instalado !== false
        : estado === null
          ? null
          : id === "deposito"
            ? (estado.sensores.deposito?.instalado ?? false)
            : estado.sensores[id] !== undefined);
    const detectado = deFicha?.detectado ?? null;
    const lecturaMs =
      lectura.texto !== null && lectura.edad_s !== null && vivo.ultimaRespuesta !== null
        ? vivo.ultimaRespuesta - lectura.edad_s * 1000
        : null;

    let responde: boolean | null = null;
    let insignia: FilaSensor["estado"];
    if (instalado === false) {
      insignia = { texto: "no instalado", tono: "neutro" };
    } else if (id === "deposito") {
      // Un flotador es un contacto: no se distingue de un cable suelto.
      insignia =
        enVivo && lectura.ok !== null
          ? lectura.ok
            ? { texto: "hay agua", tono: "exito" }
            : { texto: "sin agua", tono: "aviso" }
          : { texto: "sin datos", tono: "neutro" };
    } else if (enVivo && lectura.ok !== null) {
      responde = lectura.ok;
      insignia = lectura.ok ? { texto: "responde", tono: "exito" } : { texto: "sin respuesta", tono: "peligro" };
    } else if (fichaActual && detectado !== null) {
      responde = detectado;
      insignia = detectado ? { texto: "detectado", tono: "exito" } : { texto: "no detectado", tono: "peligro" };
    } else {
      insignia = { texto: "sin datos", tono: "neutro" };
    }

    return {
      id,
      ...SENSORES[id],
      ...(id === "sht45" || id === "scd40" ? { nombre: nombreModelo(deFicha?.modelo, id) } : {}),
      ...(id === "sht45" && deFicha?.modelo === "bme280" ? { mide: "temperatura, humedad y presión" } : {}),
      instalado,
      detectado,
      conexion: deFicha ? textoConexion(deFicha) : null,
      serie: deFicha?.serie ?? null,
      // La presión solo está en la ficha: se enseña con la lectura en vivo, no con una vieja.
      lectura:
        lectura.texto !== null && enVivo && fichaActual && typeof deFicha?.presion_hpa === "number"
          ? `${lectura.texto} · ${numero(deFicha.presion_hpa, 0)} hPa`
          : lectura.texto,
      lecturaMs,
      fallos: deFicha?.fallos ?? null,
      responde,
      estado: insignia,
    };
  });
}

/**
 * Las direcciones del bus I²C que contestaron en el último escaneo y no son de ninguno de
 * los sensores de la estación (esté o no instalado): otro aparato colgado del bus.
 */
export function direccionesDesconocidas(ficha: FichaPlaca): string[] {
  const conocidas = new Set(
    Object.values(ficha.sensores)
      .map((s) => s.direccion?.toLowerCase())
      .filter((d): d is string => d !== undefined),
  );
  return ficha.i2c.escaneo.direcciones.filter((d) => !conocidas.has(d.toLowerCase()));
}

export interface FilaSalida {
  id: string;
  nombre: string;
  /** GPIO; `null` si ni la ficha ni el estado lo dicen. */
  pin: number | null;
  /** Se activa a nivel bajo. `null` si no se sabe. */
  activoBajo: boolean | null;
  /** Qué la conmuta; solo lo dice la ficha de un firmware con la capacidad `composicion`. */
  conmutador: Conmutador | null;
  /** Qué hace (`humedad`, `extraccion`…), del estado o de la ficha; `null` si no se sabe. */
  funcion: string | null;
  /** Se regula por PWM; solo lo dice la ficha. */
  pwm: boolean | null;
  /** Canal LEDC del PWM; `null` sin PWM o sin ficha. */
  canal: number | null;
  instalada: boolean | null;
  /** Del último estado: encendida o no, o `null` sin estado. */
  encendida: boolean | null;
  /** Solo el ventilador encendido: su potencia. */
  potencia_pct: number | null;
  /** El motivo tal cual (`en_consigna`…), para los tests y el `data-motivo`. */
  motivo: string | null;
  /** La frase de qué hace y por qué (`explicarActuador`). */
  frase: string | null;
  tono: TonoExplicacion | null;
}

/**
 * Una fila por actuador: los cuatro de siempre y los que traiga de más el estado. El pin y
 * la polaridad salen de la ficha o, sin ella, de `actuadores.<id>.salida` del estado
 * (capacidad `prueba`); el PWM solo lo dice la ficha.
 */
export function filasSalidas(ficha: FichaPlaca | null, vivo: Pick<EstadoVivo, "estado" | "consignas" | "funciones">): FilaSalida[] {
  const estado = vivo.estado;
  // Las de siempre, las añadidas de la ficha y las que traiga de más el estado.
  const conFicha = ficha
    ? { salidas: Object.fromEntries(Object.entries(ficha.salidas).map(([id, s]) => [id, { ...s, instalada: s.instalado }])) }
    : null;
  const salidas = salidasDe(estado, conFicha as Parameters<typeof salidasDe>[1]);
  return salidas.map(({ id, funcion }): FilaSalida => {
    const deFicha = ficha?.salidas[id];
    const a = estado?.actuadores[id];
    const explicacion =
      estado && a
        ? explicarActuador(id, a, contextoDe(estado, vivo.consignas, vivo.funciones))
        : null;
    return {
      id,
      nombre: nombreSalida(id),
      pin: deFicha?.pin ?? a?.salida?.pin ?? null,
      activoBajo: deFicha?.activo_bajo ?? a?.salida?.activo_bajo ?? null,
      conmutador: deFicha?.conmutador ?? null,
      funcion,
      pwm: deFicha?.pwm ?? null,
      canal: deFicha?.canal ?? null,
      instalada: deFicha?.instalado ?? a?.instalado ?? null,
      encendida: a ? a.encendido : null,
      potencia_pct: a?.encendido && a.potencia_pct !== undefined ? a.potencia_pct : null,
      motivo: a?.motivo ?? null,
      frase: explicacion?.frase ?? null,
      tono: explicacion?.tono ?? null,
    };
  });
}

/**
 * Cuando la placa no contesta y la web no tiene ni su ficha ni su estado (la web recién
 * reiniciada, o una caché que ya no está), las filas salen de la última composición que la
 * web vio en ella (`composicion_vista`, src/lib/composicion.ts): las salidas de siempre y las
 * añadidas con su función, conmutador, polaridad, pines y si están instaladas, y los pines de
 * los sensores. Sin estado ni motivos: no son de ahora. Lo de las filas que ya se sabe (del
 * alta de la estación) no se pisa.
 */
export function conComposicionVista(
  salidas: readonly FilaSalida[],
  sensores: readonly FilaSensor[],
  foto: ComposicionVista["foto"],
): { salidas: FilaSalida[]; sensores: FilaSensor[] } {
  const deFoto = Object.entries(foto).filter(([, f]) => typeof f.funcion === "string");
  const vistas = new Map(deFoto);
  const numero = (v: unknown) => (typeof v === "number" ? v : null);
  const booleano = (v: unknown) => (typeof v === "boolean" ? v : null);
  const conVista = (fila: FilaSalida): FilaSalida => {
    const f = vistas.get(fila.id);
    if (!f) return fila;
    return {
      ...fila,
      pin: fila.pin ?? numero(f.pin),
      activoBajo: fila.activoBajo ?? booleano(f.activo_bajo),
      conmutador: fila.conmutador ?? (typeof f.conmutador === "string" ? (f.conmutador as Conmutador) : null),
      funcion: fila.funcion ?? (f.funcion as string),
      instalada: fila.instalada ?? booleano(f.instalada),
      encendida: null,
      potencia_pct: null,
      motivo: null,
      frase: null,
      tono: null,
    };
  };
  const vacia = (id: string): FilaSalida => ({
    id,
    nombre: nombreSalida(id),
    pin: null,
    activoBajo: null,
    conmutador: null,
    funcion: null,
    pwm: null,
    canal: null,
    instalada: null,
    encendida: null,
    potencia_pct: null,
    motivo: null,
    frase: null,
    tono: null,
  });
  const filas = [
    ...salidas.map(conVista),
    ...deFoto.filter(([id]) => !salidas.some((s) => s.id === id)).map(([id]) => conVista(vacia(id))),
  ];
  const bus = foto[ELEMENTO_I2C];
  const pinBus =
    bus && typeof bus.sda === "number" && typeof bus.scl === "number" ? `I²C (GPIO ${bus.sda} y ${bus.scl})` : null;
  const conexionVista = (id: IdSensorPlaca): string | null => {
    if (id === "sht45" || id === "scd40" || id === "bh1750" || id === "clima_2" || esSondaAgua(id)) return pinBus;
    const pin = numero(foto[id]?.pin);
    if (pin === null) return null;
    return `GPIO ${pin} (${id === "deposito" ? "contacto" : id === "sustrato" ? "un hilo" : "analógica"})`;
  };
  return {
    salidas: filas,
    sensores: sensores.map((s): FilaSensor =>
      s.id === "scd40" && foto.scd40?.instalado === false
        ? { ...s, instalado: false, responde: null, estado: { texto: "no instalado", tono: "neutro" } }
        : {
            ...s,
            // El modelo declarado, el último que se vio en la composición.
            ...(s.id === "sht45" && typeof foto.sht45?.modelo === "string" ? { nombre: nombreModelo(foto.sht45.modelo, "sht45") } : {}),
            conexion: s.conexion ?? conexionVista(s.id),
          },
    ),
  };
}

/** Por qué no hay ficha de ahora, en una frase para la persona; `null` si la hay. */
export function textoSinFicha(motivo: MotivoSinFicha | null, error: string | null, estacion: Pick<Estacion, "version_firmware">): string | null {
  switch (motivo) {
    case null:
      return null;
    case "sin_capacidad":
      return `Su firmware (${estacion.version_firmware ?? "versión desconocida"}) no tiene la ficha de la placa, que llega con el 0.19.0: faltan el modelo del chip, la red, el bus I²C, los números de serie y los fallos de cada sensor, el PWM y los pines ocupados. Actualiza el firmware para verlos.`;
    case "incompatible":
      return "La web no entiende la versión de la API de esta estación y no le pide la ficha de la placa.";
    case "desconectada":
      return "La estación no responde, así que no se le puede pedir la ficha de la placa.";
    case "error":
      return `No se ha podido leer la ficha de la placa${error ? ` (${error})` : ""}; se vuelve a intentar en el siguiente refresco.`;
  }
}

export interface AvisoPlaca {
  /** Estable de un refresco a otro: `sensor:scd40`, `senal`, `firmware`… */
  clave: string;
  mensaje: string;
  grave?: boolean;
}

/** Todo lo que «Placas» sabe de una estación en este momento. */
export interface DatosPlaca {
  estacion: Estacion;
  conexion: Conexion;
  vivo: EstadoVivo;
  /** ms Unix de la instantánea. */
  ahora: number;
  placa: PlacaLeida;
  /** El estado del recolector es de ahora (la estación está conectada). */
  enVivo: boolean;
  sensores: FilaSensor[];
  salidas: FilaSalida[];
  /**
   * ms Unix de la última composición vista, si las filas salen de ella porque la placa no
   * contesta (`conComposicionVista`); `null` si son de la ficha o del estado.
   */
  composicionVista: number | null;
  /** Señal WiFi: la del último estado en vivo o, si no, la de la ficha actual. */
  rssi_dbm: number | null;
  /** El firmware al que se puede actualizar, si el suyo está atrasado. */
  actualizacion: FirmwareDisponible | null;
  avisos: AvisoPlaca[];
}

/**
 * Los avisos de una placa: no responde, bus I²C averiado, sensor sin respuesta, señal WiFi
 * floja y firmware atrasado. Con la estación caída solo sale el primero (y el firmware): lo
 * demás sería de datos viejos.
 */
export function avisosPlaca(d: Omit<DatosPlaca, "avisos">): AvisoPlaca[] {
  const avisos: AvisoPlaca[] = [];
  if (d.conexion === "desconectada") {
    avisos.push({ clave: "desconectada", grave: true, mensaje: "No responde: se enseña lo último que la web sabe de ella." });
  } else {
    for (const f of d.enVivo ? (d.vivo.estado?.fallos ?? []) : []) {
      if (esFalloDeBus(f)) avisos.push({ clave: `bus:${f.codigo}`, grave: true, mensaje: `Bus I²C: ${f.mensaje}` });
    }
    for (const s of d.sensores) {
      if (s.responde === false) {
        avisos.push({ clave: `sensor:${s.id}`, grave: true, mensaje: `${s.nombre} (${s.mide}): sin respuesta` });
      }
    }
    if (d.rssi_dbm !== null && calidadSenal(d.rssi_dbm).floja) {
      avisos.push({ clave: "senal", mensaje: `Señal WiFi ${calidadSenal(d.rssi_dbm).texto}: ${textoSenal(d.rssi_dbm)}` });
    }
  }
  if (d.actualizacion) {
    avisos.push({
      clave: "firmware",
      mensaje: `Firmware atrasado: tiene el ${d.estacion.version_firmware ?? "?"} y hay el ${d.actualizacion.version}`,
    });
  }
  return avisos;
}

/** Junta los datos ya leídos de una estación: filas, señal y avisos. Sin entrada ni salida. */
export function componerPlaca(
  estacion: Estacion,
  instantanea: { vivo: EstadoVivo; conexion: Conexion; ahora: number },
  placa: PlacaLeida,
  actualizacion: FirmwareDisponible | null,
  vista: ComposicionVista | null = null,
): DatosPlaca {
  const { vivo, conexion, ahora } = instantanea;
  const enVivo = conexion === "conectada" && vivo.estado !== null;
  const fichaActual = placa.ficha !== null && placa.motivo === null;
  const sensores = filasSensores(placa.ficha, vivo, enVivo, fichaActual);
  const salidas = filasSalidas(placa.ficha, vivo);
  // Sin ficha ni estado, y con la placa sin contestar: lo último que la web vio.
  const usarVista = vista !== null && conexion !== "conectada" && placa.ficha === null && vivo.estado === null;
  const filas = usarVista ? conComposicionVista(salidas, sensores, vista.foto) : { salidas, sensores };
  const base = {
    estacion,
    conexion,
    vivo,
    ahora,
    placa,
    enVivo,
    sensores: filas.sensores,
    salidas: filas.salidas,
    composicionVista: usarVista ? vista.ts * 1000 : null,
    rssi_dbm: enVivo ? (vivo.estado?.wifi_rssi_dbm ?? null) : fichaActual ? (placa.ficha?.red.rssi_dbm ?? null) : null,
    actualizacion,
  };
  return { ...base, avisos: avisosPlaca(base) };
}

/** Lee lo de una estación: su instantánea del recolector y su ficha (de la caché si vale). */
export async function leerPlaca(estacion: Estacion): Promise<DatosPlaca> {
  const instantanea = await recolector().instantanea(estacion);
  const placa = await placaDeLaEstacion(estacion, instantanea.conexion);
  return componerPlaca(estacion, instantanea, placa, actualizacionOfrecida(estacion), composicionVista(estacion.id));
}

