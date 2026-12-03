// Estación simulada: imita el firmware (lazo de control y salvaguardas) con una física
// de juguete y sirve la API de docs/api.md. Sirve para desarrollar la web sin hardware.
// No es el firmware: si el comportamiento real cambia, el contrato manda (docs/api.md).

import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import http from "node:http";
import type { AddressInfo } from "node:net";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { AJUSTES_DE_FABRICA, combinarYValidarAjustes } from "../src/lib/api-estacion/ajustes";
import { CONSIGNAS_DE_FABRICA, combinarYValidar } from "../src/lib/api-estacion/consignas";
import {
  CAPACIDADES,
  CODIGO_SIN_EFECTO,
  REFERENCIA_CO2_MAXIMA_PPM,
  REFERENCIA_CO2_MINIMA_PPM,
  type Ajustes,
  type CalibracionCo2,
  type Consignas,
  type MotivoReinicio,
  type EstadoActuador,
  type EstadoEstacion,
  type FalloSensor,
  type IdActuador,
  type InfoEstacion,
  type SensorId,
} from "../src/lib/api-estacion/tipos";

export interface OpcionesSimulador {
  nombre: string;
  /**
   * Sin calentador, como la segunda caja. Es el valor de fábrica de
   * `calentador_instalado`: si hay ajustes guardados en `archivoAjustes`, mandan ellos.
   */
  conCalentador?: boolean;
  /** Sensores que fallan desde el arranque. */
  fallos?: SensorId[];
  /**
   * Depósito vacío desde el arranque: los atomizadores no suben la humedad y acaban en
   * `sin_efecto`, como en el firmware.
   */
  sinAgua?: boolean;
  /** Generador aleatorio, para tests deterministas. */
  aleatorio?: () => number;
  /**
   * Archivo JSON donde se guardan las consignas, como la NVS del ESP32: sobreviven a
   * reiniciar el simulador. Sin él, cada arranque empieza con los valores de fábrica.
   */
  archivoConsignas?: string;
  /** Igual que `archivoConsignas`, para los ajustes de la instalación (`/api/ajustes`). */
  archivoAjustes?: string;
}

/**
 * Versión que anuncia el simulador: la del firmware que imita, leída de
 * firmware/include/config.h (SETOPS_VERSION) con el sufijo «-sim». Si el simulador corre
 * fuera del repositorio y no encuentra ese archivo, «desconocida-sim».
 */
export function versionFirmwareSimulada(
  configH = path.join(path.dirname(fileURLToPath(import.meta.url)), "../../firmware/include/config.h"),
): string {
  try {
    const m = readFileSync(configH, "utf8").match(/^\s*#define\s+SETOPS_VERSION\s+"([^"]+)"/m);
    if (m) return `${m[1]}-sim`;
  } catch {
    // sin el firmware al lado: no se inventa una versión
  }
  return "desconocida-sim";
}

const VERSION_FIRMWARE = versionFirmwareSimulada();
/** Como el firmware: el SCD40 tiene que llevar este tiempo midiendo sin fallos para calibrarlo. */
export const SCD40_ESTABLE_TRAS_S = 180;
// Actuador sin efecto, con los mismos umbrales que el firmware
// (firmware/lib/setops_core/src/control.h).
export const CICLOS_SIN_EFECTO = 3;
export const BLOQUEO_SIN_EFECTO_S = 1800;
const SUBIDA_MINIMA_HUMEDAD_PCT = 2;
const SUBIDA_MINIMA_TEMPERATURA_C = 0.5;
const MENSAJES_SIN_EFECTO: Partial<Record<IdActuador, string>> = {
  atomizador_a: "El atomizador A no sube la humedad: revisa el agua del depósito",
  atomizador_b: "El atomizador B no sube la humedad: revisa el agua del depósito",
  calentador: "El calentador no sube la temperatura",
};
const AMBIENTE = { temperatura_c: 17, humedad_pct: 55, co2_ppm: 450 };

/** MAC estable derivada del nombre, con el bit de «administrada localmente». */
export function macDeNombre(nombre: string): string {
  const h = createHash("sha256").update(`setops-sim-${nombre}`).digest();
  const bytes = [0x02, h[0], h[1], h[2], h[3], h[4]];
  return bytes.map((b) => b.toString(16).padStart(2, "0").toUpperCase()).join(":");
}

interface Actuador {
  instalado: boolean;
  encendido: boolean;
  motivo: string;
  encendido_s: number;
  bloqueo_restante_s: number;
  /** Ciclos seguidos al máximo sin que su variable suba lo mínimo. */
  ciclosSinEfecto: number;
  /** Valor de la variable al empezar el primero de esos ciclos. */
  referencia: number | null;
  /** El bloqueo en curso es el largo de `sin_efecto`, no la pausa normal. */
  bloqueoLargo: boolean;
  /** `uptime_s` del primer bloqueo largo; `null` si tiene efecto. */
  sinEfectoDesde_s: number | null;
}

/** La variable que tiene que mover un actuador y cuánto, para saber si tiene efecto. */
interface Efecto {
  valor: number;
  subidaMinima: number;
}

function actuador(instalado = true): Actuador {
  return {
    instalado,
    encendido: false,
    motivo: instalado ? "en_consigna" : "no_instalado",
    encendido_s: 0,
    bloqueo_restante_s: 0,
    ciclosSinEfecto: 0,
    referencia: null,
    bloqueoLargo: false,
    sinEfectoDesde_s: null,
  };
}

function conEfecto(a: Actuador): void {
  a.ciclosSinEfecto = 0;
  a.referencia = null;
  a.sinEfectoDesde_s = null;
}

export class EstacionSimulada {
  /** Se puede cambiar en marcha, como al renombrar la estación desde su portal. */
  nombre: string;
  readonly mac: string;
  /** Versión del firmware que anuncia; se cambia en los tests para simular una actualización. */
  version = VERSION_FIRMWARE;
  /** Versión del contrato que anuncia en `/api/info`. */
  api = 1;
  consignas: Consignas;
  ajustes: Ajustes;
  uptime_s = 0;
  /** Motivo del último reinicio que anuncia en `diagnostico`; se cambia en los tests. */
  motivoReinicio: MotivoReinicio = "encendido";

  // Estado físico de la caja.
  temperatura_c = 19;
  humedad_pct = 82;
  co2_ppm = 950;

  readonly actuadores: Record<IdActuador, Actuador>;
  private readonly fallos = new Map<SensorId, number>();
  private ultimaLectura: Record<SensorId, number> = { sht45: 0, scd40: 0 };
  /** Error de medida del SCD40 (lo que da de más). La recalibración lo corrige; se cambia en los tests. */
  desviacionCo2_ppm = 0;
  /** Depósito vacío: los atomizadores se encienden pero no nebulizan. Se cambia en marcha. */
  sinAgua: boolean;
  /** Para los tests: el sensor contesta que no a la recalibración. */
  rechazarCalibracion = false;
  /** `uptime_s` desde el que el SCD40 mide sin fallos ni paradas. */
  private scd40EstableDesde_s = 0;
  /** Tras recalibrar, el SCD40 no tiene lectura hasta su siguiente medida. */
  private scd40SinLectura = false;
  private renovacionDesde_s = 0;
  private enRenovacion = false;
  private ventiladorPorCo2 = false;
  private readonly aleatorio: () => number;
  private readonly archivoConsignas: string | null;
  private readonly archivoAjustes: string | null;

  constructor(opciones: OpcionesSimulador) {
    this.nombre = opciones.nombre;
    this.mac = macDeNombre(opciones.nombre);
    this.aleatorio = opciones.aleatorio ?? Math.random;
    this.sinAgua = opciones.sinAgua ?? false;
    this.archivoConsignas = opciones.archivoConsignas ?? null;
    this.archivoAjustes = opciones.archivoAjustes ?? null;
    this.consignas = this.leerConsignasGuardadas();
    this.ajustes = this.leerAjustesGuardados({
      ...AJUSTES_DE_FABRICA,
      calentador_instalado: opciones.conCalentador ?? true,
    });
    this.actuadores = {
      atomizador_a: actuador(),
      atomizador_b: actuador(),
      ventilador: actuador(),
      calentador: actuador(this.ajustes.calentador_instalado),
    };
    for (const s of opciones.fallos ?? []) this.fallos.set(s, 0);
  }

  /** Lo guardado en el archivo, o los valores de fábrica si no hay nada válido. */
  private leerConsignasGuardadas(): Consignas {
    const archivo = this.archivoConsignas;
    if (!archivo || !existsSync(archivo)) return structuredClone(CONSIGNAS_DE_FABRICA);
    try {
      const r = combinarYValidar(CONSIGNAS_DE_FABRICA, JSON.parse(readFileSync(archivo, "utf8")));
      if (r.ok) return r.consignas;
      console.warn(`[simulador] ${archivo} no tiene consignas válidas; se usan las de fábrica`);
    } catch (e) {
      console.warn(`[simulador] No se puede leer ${archivo} (${(e as Error).message}); se usan las de fábrica`);
    }
    return structuredClone(CONSIGNAS_DE_FABRICA);
  }

  /** Los ajustes guardados en el archivo sobre `fabrica`, o `fabrica` si no hay nada válido. */
  private leerAjustesGuardados(fabrica: Ajustes): Ajustes {
    const archivo = this.archivoAjustes;
    if (!archivo || !existsSync(archivo)) return fabrica;
    try {
      const r = combinarYValidarAjustes(fabrica, JSON.parse(readFileSync(archivo, "utf8")));
      if (r.ok) return r.ajustes;
      console.warn(`[simulador] ${archivo} no tiene ajustes válidos; se usan los de fábrica`);
    } catch (e) {
      console.warn(`[simulador] No se puede leer ${archivo} (${(e as Error).message}); se usan los de fábrica`);
    }
    return fabrica;
  }

  /** Aplica consignas ya validadas y las guarda (como el firmware en NVS). */
  aplicarConsignas(consignas: Consignas): void {
    if (this.archivoConsignas) guardarJson(this.archivoConsignas, consignas);
    this.consignas = consignas;
  }

  /**
   * Aplica ajustes ya validados y los guarda. Como el firmware: quitar el calentador lo
   * apaga (en el firmware, en el siguiente ciclo del lazo) y ponerlo lo deja decidir.
   */
  aplicarAjustes(ajustes: Ajustes): void {
    if (this.archivoAjustes) guardarJson(this.archivoAjustes, ajustes);
    this.ajustes = ajustes;
    const calentador = this.actuadores.calentador;
    if (calentador.instalado !== ajustes.calentador_instalado) {
      Object.assign(calentador, actuador(ajustes.calentador_instalado));
    }
  }

  /** `true` si el SCD40 lleva `SCD40_ESTABLE_TRAS_S` midiendo sin fallos: se puede recalibrar. */
  scd40Preparado(): boolean {
    return this.sensorOk("scd40") && this.uptime_s - this.scd40EstableDesde_s >= SCD40_ESTABLE_TRAS_S;
  }

  /**
   * Recalibración forzada, como `POST /api/calibracion/co2` en el firmware: la medida pasa a
   * coincidir con la referencia y el sensor se queda sin lectura hasta la siguiente (el
   * ventilador, mientras, solo renueva). Devuelve `null` si el sensor la rechaza.
   */
  calibrarCo2(referencia_ppm: number): CalibracionCo2 | null {
    // Aceptada o no, la medida se ha parado: la lectura anterior ya no vale.
    this.scd40SinLectura = true;
    this.scd40EstableDesde_s = this.uptime_s;
    if (this.rechazarCalibracion) return null;
    const correccion_ppm = Math.round(referencia_ppm - (this.co2_ppm + this.desviacionCo2_ppm));
    this.desviacionCo2_ppm += correccion_ppm;
    return { referencia_ppm, correccion_ppm };
  }

  info(): InfoEstacion {
    return {
      nombre: this.nombre,
      mac: this.mac,
      version: this.version,
      api: this.api,
      hardware: "simulador",
      auth: "ninguna",
      // El simulador no implementa POST /api/ota, así que no anuncia "ota".
      capacidades: [CAPACIDADES.consignas, CAPACIDADES.diagnostico, CAPACIDADES.ajustes, CAPACIDADES.calibracion_co2],
    };
  }

  sensorOk(s: SensorId): boolean {
    if (s === "scd40" && this.scd40SinLectura) return false;
    return !this.fallos.has(s) && this.uptime_s - this.ultimaLectura[s] <= 30;
  }

  /** Hace fallar (o recuperarse) un sensor. */
  fallar(s: SensorId, falla: boolean): void {
    if (falla && !this.fallos.has(s)) this.fallos.set(s, this.uptime_s);
    if (!falla) this.fallos.delete(s);
    // Un fallo vuelve a empezar la cuenta de los 3 minutos estables.
    if (s === "scd40") this.scd40EstableDesde_s = this.uptime_s;
  }

  private ruido(amplitud: number): number {
    return (this.aleatorio() * 2 - 1) * amplitud;
  }

  /**
   * Enciende o apaga respetando el tiempo máximo y la pausa de seguridad. Con `efecto`
   * (atomizadores y calentador con el sensor bien) vigila además que el actuador sirva
   * de algo: tras `CICLOS_SIN_EFECTO` ciclos al máximo sin la subida mínima, bloqueo
   * largo con motivo `sin_efecto` y luego un ciclo de reintento.
   */
  private mandar(a: Actuador, quiere: boolean, motivoOn: string, motivoOff: string, maximo_s: number, dt: number, efecto?: Efecto) {
    if (!a.instalado) return;
    if (a.bloqueo_restante_s > 0) {
      a.bloqueo_restante_s = Math.max(0, a.bloqueo_restante_s - dt);
      a.encendido = false;
      a.encendido_s = 0;
      a.motivo = a.bloqueoLargo ? "sin_efecto" : "tiempo_maximo";
      if (a.bloqueo_restante_s > 0) return;
      if (a.bloqueoLargo) {
        a.bloqueoLargo = false;
        a.ciclosSinEfecto = CICLOS_SIN_EFECTO - 1;
        a.referencia = null;
      }
    }
    if (quiere) {
      a.encendido_s = a.encendido ? a.encendido_s + dt : 0;
      a.encendido = true;
      a.motivo = motivoOn;
      if (efecto && a.referencia === null) a.referencia = efecto.valor;
      if (a.encendido_s >= maximo_s) {
        a.encendido = false;
        a.encendido_s = 0;
        a.motivo = "tiempo_maximo";
        a.bloqueo_restante_s = this.consignas.tiempos_maximos.pausa_s;
        if (!efecto) return;
        if (efecto.valor - (a.referencia ?? efecto.valor) >= efecto.subidaMinima) {
          conEfecto(a);
        } else if (++a.ciclosSinEfecto >= CICLOS_SIN_EFECTO) {
          a.bloqueoLargo = true;
          a.motivo = "sin_efecto";
          a.bloqueo_restante_s = Math.max(BLOQUEO_SIN_EFECTO_S, a.bloqueo_restante_s);
          a.sinEfectoDesde_s ??= this.uptime_s;
        }
      }
    } else {
      a.encendido = false;
      a.encendido_s = 0;
      a.motivo = motivoOff;
      // La variable llegó a consigna: tuvo efecto.
      if (efecto) conEfecto(a);
    }
  }

  /** Avanza `dt` segundos: física y lazo de control. */
  paso(dt = 1): void {
    this.uptime_s += dt;
    const c = this.consignas;
    const { atomizador_a, atomizador_b, ventilador, calentador } = this.actuadores;

    // Física de juguete.
    const atomizando = this.sinAgua ? 0 : Number(atomizador_a.encendido) + Number(atomizador_b.encendido);
    const aire = ventilador.encendido ? 1 : 0;
    this.humedad_pct += dt * (0.35 * atomizando - 0.25 * aire - 0.01 * (this.humedad_pct - AMBIENTE.humedad_pct));
    // El ventilador mete aire de fuera: no puede secar la caja por debajo del ambiente.
    this.humedad_pct = Math.min(99.5, Math.max(AMBIENTE.humedad_pct, this.humedad_pct));
    this.temperatura_c += dt * ((calentador.encendido ? 0.02 : 0) - 0.002 * (this.temperatura_c - AMBIENTE.temperatura_c));
    this.co2_ppm += dt * (1.2 - aire * 0.03 * (this.co2_ppm - AMBIENTE.co2_ppm));
    this.co2_ppm = Math.max(AMBIENTE.co2_ppm, this.co2_ppm);

    if (!this.fallos.has("sht45")) this.ultimaLectura.sht45 = this.uptime_s;
    if (!this.fallos.has("scd40") && this.uptime_s % 5 === 0) {
      this.ultimaLectura.scd40 = this.uptime_s;
      this.scd40SinLectura = false;
    }

    const sht = this.sensorOk("sht45");
    const scd = this.sensorOk("scd40");

    // Humedad: histéresis sobre el SHT45. Sin SHT45, apagados.
    for (const a of [atomizador_a, atomizador_b]) {
      if (!sht) {
        this.mandar(a, false, "", "fallo_sensor", c.tiempos_maximos.atomizadores_s, dt);
        continue;
      }
      const bajo = this.humedad_pct < c.humedad.objetivo_pct - c.humedad.banda_pct;
      const alto = this.humedad_pct >= c.humedad.objetivo_pct + c.humedad.banda_pct;
      const quiere = bajo || (a.encendido && !alto);
      this.mandar(a, quiere, "bajo_consigna", "en_consigna", c.tiempos_maximos.atomizadores_s, dt, {
        valor: this.humedad_pct,
        subidaMinima: SUBIDA_MINIMA_HUMEDAD_PCT,
      });
    }

    // Temperatura: histéresis sobre el SHT45, sin respaldo del SCD40.
    if (!sht) {
      this.mandar(calentador, false, "", "fallo_sensor", c.tiempos_maximos.calentador_s, dt);
    } else {
      const bajo = this.temperatura_c < c.temperatura.objetivo_c - c.temperatura.banda_c;
      const alto = this.temperatura_c >= c.temperatura.objetivo_c + c.temperatura.banda_c;
      const quiere = bajo || (calentador.encendido && !alto);
      this.mandar(calentador, quiere, "bajo_consigna", "en_consigna", c.tiempos_maximos.calentador_s, dt, {
        valor: this.temperatura_c,
        subidaMinima: SUBIDA_MINIMA_TEMPERATURA_C,
      });
    }

    // CO₂ y renovación. Sin SCD40, solo el ciclo de renovación.
    if (scd) {
      if (this.co2_ppm > c.co2.maximo_ppm) this.ventiladorPorCo2 = true;
      else if (this.co2_ppm < c.co2.maximo_ppm - 100) this.ventiladorPorCo2 = false;
    } else {
      this.ventiladorPorCo2 = false;
    }
    const enCiclo = this.uptime_s - this.renovacionDesde_s;
    if (enCiclo >= c.renovacion.periodo_s) this.renovacionDesde_s = this.uptime_s;
    this.enRenovacion = this.uptime_s - this.renovacionDesde_s < c.renovacion.duracion_s;
    this.mandar(
      ventilador,
      this.ventiladorPorCo2 || this.enRenovacion,
      this.ventiladorPorCo2 ? "co2_alto" : "renovacion",
      "en_consigna",
      c.tiempos_maximos.ventilador_s,
      dt,
    );
  }

  estado(): EstadoEstacion {
    const sht = this.sensorOk("sht45");
    const scd = this.sensorOk("scd40");
    const r1 = (n: number) => Math.round(n * 10) / 10;
    const sinLectura = (s: SensorId) =>
      (this.ultimaLectura[s] === 0 && this.fallos.has(s)) || (s === "scd40" && this.scd40SinLectura);
    const edad = (s: SensorId) => (sinLectura(s) ? null : this.uptime_s - this.ultimaLectura[s]);
    const tSht = r1(this.temperatura_c + this.ruido(0.05));
    const hSht = r1(this.humedad_pct + this.ruido(0.2));
    const co2 = Math.round(this.co2_ppm + this.desviacionCo2_ppm + this.ruido(5));

    const fallos: FalloSensor[] = [...this.fallos.entries()].map(([sensor, desde_s]) => ({
      sensor,
      codigo: "sin_respuesta",
      mensaje: sensor === "sht45" ? "El SHT45 no responde en 0x44" : "El SCD40 no responde en 0x62",
      desde_s,
    }));

    const actuadores = {} as Record<IdActuador, EstadoActuador>;
    for (const [id, a] of Object.entries(this.actuadores) as [IdActuador, Actuador][]) {
      if (a.instalado && a.sinEfectoDesde_s !== null) {
        fallos.push({
          sensor: id,
          codigo: CODIGO_SIN_EFECTO,
          mensaje: MENSAJES_SIN_EFECTO[id] ?? "No tiene efecto",
          desde_s: a.sinEfectoDesde_s,
        });
      }
      actuadores[id] = {
        instalado: a.instalado,
        encendido: a.encendido,
        ...(id === "ventilador" ? { potencia_pct: a.encendido ? 100 : 0 } : {}),
        motivo: a.motivo,
        encendido_s: a.encendido_s,
        bloqueo_restante_s: a.bloqueo_restante_s,
      };
    }

    return {
      nombre: this.nombre,
      mac: this.mac,
      version: this.version,
      uptime_s: this.uptime_s,
      wifi_rssi_dbm: Math.round(-60 + this.ruido(4)),
      sensores: {
        sht45: { ok: sht, temperatura_c: sht ? tSht : null, humedad_pct: sht ? hSht : null, edad_s: edad("sht45") },
        scd40: {
          ok: scd,
          co2_ppm: scd ? co2 : null,
          temperatura_c: scd ? r1(this.temperatura_c + 0.5) : null,
          humedad_pct: scd ? r1(Math.min(this.humedad_pct - 2.5, 90)) : null,
          edad_s: edad("scd40"),
          // El simulador aplica los ajustes al momento.
          configurado: true,
        },
      },
      control: {
        temperatura_c: sht ? tSht : null,
        humedad_pct: sht ? hSht : null,
        co2_ppm: scd ? co2 : null,
      },
      actuadores,
      fallos,
      diagnostico: {
        motivo_reinicio: this.motivoReinicio,
        // Sin tirar de this.aleatorio, para no mover la secuencia de los tests.
        memoria_libre_bytes: 182_000 - (this.uptime_s % 60) * 16,
        memoria_minima_bytes: 151_208,
        // Como el firmware: un ciclo cada 250 ms, alguno algo más largo.
        ciclo_maximo_ms: this.uptime_s > 0 ? 250 + (this.uptime_s % 13) : null,
      },
    };
  }
}

/** Escritura atómica, como la NVS: un corte a medias no deja un archivo roto. */
function guardarJson(archivo: string, datos: unknown): void {
  mkdirSync(path.dirname(archivo), { recursive: true });
  const temporal = `${archivo}.tmp`;
  writeFileSync(temporal, `${JSON.stringify(datos, null, 2)}\n`);
  renameSync(temporal, archivo);
}

// ---------------------------------------------------------------- HTTP

function enviar(res: http.ServerResponse, codigo: number, cuerpo: unknown, cabeceras: Record<string, string> = {}) {
  const texto = JSON.stringify(cuerpo);
  res.writeHead(codigo, {
    "Content-Type": "application/json; charset=utf-8",
    "Content-Length": Buffer.byteLength(texto),
    ...cabeceras,
  });
  res.end(texto);
}

function error(
  res: http.ServerResponse,
  http_: number,
  codigo: string,
  mensaje: string,
  detalles: { campo: string; motivo: string }[] = [],
  cabeceras: Record<string, string> = {},
) {
  enviar(res, http_, { error: { codigo, mensaje, detalles } }, cabeceras);
}

const LIMITE_CUERPO = 2048;

export function manejador(estacion: EstacionSimulada): http.RequestListener {
  return (req, res) => {
    const ruta = (req.url ?? "/").split("?")[0];
    const metodo = req.method ?? "GET";
    const rutas: Record<string, string[]> = {
      "/api/info": ["GET"],
      "/api/estado": ["GET"],
      "/api/consignas": ["GET", "PUT"],
      "/api/ajustes": ["GET", "PUT"],
      "/api/calibracion/co2": ["POST"],
    };
    const permitidos = rutas[ruta];
    if (!permitidos) return error(res, 404, "no_encontrado", `No existe ${ruta}`);
    if (!permitidos.includes(metodo)) {
      return error(res, 405, "metodo_no_permitido", `Esta ruta solo admite ${permitidos.join(" y ")}`, [], {
        Allow: permitidos.join(", "),
      });
    }

    if (metodo === "GET") {
      if (ruta === "/api/info") return enviar(res, 200, estacion.info());
      if (ruta === "/api/estado") return enviar(res, 200, estacion.estado());
      if (ruta === "/api/ajustes") return enviar(res, 200, estacion.ajustes);
      return enviar(res, 200, estacion.consignas);
    }

    // PUT /api/consignas, PUT /api/ajustes y POST /api/calibracion/co2
    if (!(req.headers["content-type"] ?? "").toLowerCase().startsWith("application/json")) {
      return error(res, 415, "tipo_no_soportado", "El cuerpo debe ser application/json");
    }
    const trozos: Buffer[] = [];
    let tamano = 0;
    let demasiado = false;
    req.on("data", (t: Buffer) => {
      tamano += t.length;
      if (tamano > LIMITE_CUERPO) demasiado = true;
      else trozos.push(t);
    });
    req.on("end", () => {
      if (demasiado) return error(res, 413, "cuerpo_demasiado_grande", "El cuerpo pasa de 2 KiB");
      let cuerpo: unknown;
      try {
        cuerpo = JSON.parse(Buffer.concat(trozos).toString("utf8"));
      } catch {
        return error(res, 400, "json_invalido", "El cuerpo no es JSON");
      }
      if (typeof cuerpo !== "object" || cuerpo === null || Array.isArray(cuerpo)) {
        return error(res, 400, "json_invalido", "El cuerpo debe ser un objeto JSON");
      }
      if (ruta === "/api/calibracion/co2") {
        const detalles: { campo: string; motivo: string }[] = [];
        const { referencia_ppm, ...resto } = cuerpo as Record<string, unknown>;
        for (const campo of Object.keys(resto)) detalles.push({ campo, motivo: "campo desconocido" });
        if (!("referencia_ppm" in cuerpo)) {
          detalles.push({ campo: "referencia_ppm", motivo: "falta" });
        } else if (typeof referencia_ppm !== "number" || !Number.isInteger(referencia_ppm)) {
          detalles.push({ campo: "referencia_ppm", motivo: "debe ser un número entero" });
        } else if (referencia_ppm < REFERENCIA_CO2_MINIMA_PPM || referencia_ppm > REFERENCIA_CO2_MAXIMA_PPM) {
          detalles.push({
            campo: "referencia_ppm",
            motivo: `debe estar entre ${REFERENCIA_CO2_MINIMA_PPM} y ${REFERENCIA_CO2_MAXIMA_PPM}`,
          });
        }
        if (detalles.length > 0) {
          return error(res, 422, "calibracion_invalida", "La referencia no vale; no se ha calibrado nada", detalles);
        }
        if (!estacion.scd40Preparado()) {
          return error(
            res,
            409,
            "no_preparado",
            "El SCD40 tiene que llevar al menos 3 minutos midiendo sin fallos; no se ha calibrado nada",
          );
        }
        const hecha = estacion.calibrarCo2(referencia_ppm as number);
        if (!hecha) {
          return error(res, 500, "calibracion_rechazada", "El SCD40 ha rechazado la recalibración; sigue con la que tenía");
        }
        return enviar(res, 200, hecha);
      }
      if (ruta === "/api/ajustes") {
        const r = combinarYValidarAjustes(estacion.ajustes, cuerpo);
        if (!r.ok) {
          return error(res, 422, "ajuste_invalido", "Hay ajustes que no valen; no se ha cambiado nada", r.detalles);
        }
        try {
          estacion.aplicarAjustes(r.ajustes);
        } catch (e) {
          return error(res, 500, "error_interno", `No se pudieron guardar los ajustes: ${(e as Error).message}`);
        }
        return enviar(res, 200, estacion.ajustes);
      }
      const r = combinarYValidar(estacion.consignas, cuerpo);
      if (!r.ok) {
        return error(res, 422, "consigna_invalida", "Hay consignas fuera de rango; no se ha cambiado nada", r.detalles);
      }
      try {
        estacion.aplicarConsignas(r.consignas);
      } catch (e) {
        return error(res, 500, "error_interno", `No se pudieron guardar las consignas: ${(e as Error).message}`);
      }
      enviar(res, 200, estacion.consignas);
    });
  };
}

export interface SimuladorEnMarcha {
  estacion: EstacionSimulada;
  servidor: http.Server;
  puerto: number;
  parar: () => Promise<void>;
}

/** Arranca una estación simulada en `puerto` (0 = uno libre). El reloj avanza cada segundo. */
export async function arrancarSimulador(
  opciones: OpcionesSimulador & { puerto?: number; host?: string; reloj?: boolean },
): Promise<SimuladorEnMarcha> {
  const estacion = new EstacionSimulada(opciones);
  // Arranca con un rato de historia para que haya lecturas y actuadores en marcha.
  for (let i = 0; i < 120; i++) estacion.paso(1);
  const servidor = http.createServer(manejador(estacion));
  await new Promise<void>((ok, ko) => {
    servidor.once("error", ko);
    servidor.listen(opciones.puerto ?? 0, opciones.host ?? "0.0.0.0", () => ok());
  });
  const reloj = opciones.reloj === false ? null : setInterval(() => estacion.paso(1), 1000);
  return {
    estacion,
    servidor,
    puerto: (servidor.address() as AddressInfo).port,
    parar: () =>
      new Promise((ok) => {
        if (reloj) clearInterval(reloj);
        servidor.close(() => ok());
        servidor.closeAllConnections();
      }),
  };
}
