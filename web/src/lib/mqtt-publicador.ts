// Publica las entidades de setops en Home Assistant por MQTT discovery (los mensajes salen de
// src/lib/mqtt-home-assistant.ts). Solo con `SETOPS_MQTT_URL`; sin ella no hace nada.
//
// - Solo publica el proceso que sondea las estaciones (el que tiene el cerrojo del recolector,
//   src/lib/lider.ts): tras cada vuelta del recolector, como mucho cada `INTERVALO_MINIMO_MS`.
//   Un proceso que deja de sondear cierra su conexión: sin decir nada si sondea otro (que ya dice
//   `online`), y con `offline` si no lo hace nadie (la base no se deja escribir).
// - Si el recolector no acaba ninguna vuelta en `SIN_VUELTAS_MS`, dice `offline` aunque la web y la
//   conexión sigan vivas, y `online` cuando vuelve. Si llega un `offline` que no es suyo (el LWT
//   tardío del proceso anterior), repite el `online`.
// - Al conectar: `online` retenido en `setops/disponible` (con `offline` como LWT), y se
//   suscribe a los temas de configuración de setops para ver qué hay retenido: así sabe qué
//   borrar aunque la web se haya reiniciado (una caja quitada mientras estaba parada).
// - La configuración se manda solo si cambia; el estado, si cambia algo más que la hora de
//   generarlo o cada `REFRESCO_ESTADO_MS`. Cuando Home Assistant arranca (`<prefijo>/status`
//   = `online`) se manda todo otra vez.
// - Si el broker no está o se cae, reintenta cada `REINTENTO_MS`. Nunca tumba la web: los
//   fallos se registran una vez y se ven en /sistema/integraciones.
//
// La web es local y sin nube: el broker es uno de la LAN que pone la persona (en la app de Home
// Assistant, el del add-on Mosquitto, que arrancar.mjs pide al Supervisor).

import { randomUUID } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import { connect, type IClientOptions, type MqttClient } from "mqtt";
import type { FuenteVivo } from "./api-v1";
import { db as dbCompartida } from "./db";
import { gruposDeEntidades } from "./home-assistant";
import { equiposDeEstaciones } from "./integraciones";
import {
  PREFIJO_POR_DEFECTO,
  TEMA_DISPONIBLE,
  datosDeGrupo,
  huellaEstado,
  mensajesEstado,
  planDiscovery,
  temasConfigPropios,
  type Mensaje,
} from "./mqtt-home-assistant";
import { VERSION_WEB } from "./novedades";
import { zonaHoraria } from "./zona-horaria";

/** Sin acabar una vuelta en este tiempo, el recolector está parado (da una cada 10 s). */
export const SIN_VUELTAS_MS = 90_000;
/** Cada cuánto se mira si el recolector sigue dando vueltas. */
const PERIODO_VIGILANCIA_MS = 15_000;
export const INTERVALO_MINIMO_MS = 5_000;
export const REFRESCO_ESTADO_MS = 5 * 60_000;
export const REINTENTO_MS = 15_000;
/** Lo que se espera tras suscribirse a recibir lo retenido antes de publicar. */
export const ESPERA_RETENIDOS_MS = 2_000;

export interface ConfigMqtt {
  url: string;
  usuario?: string;
  clave?: string;
  prefijo: string;
}

/** La configuración de MQTT de las variables, o `null` si no hay `SETOPS_MQTT_URL` (o no vale). */
export function configMqtt(entorno: Record<string, string | undefined> = process.env): ConfigMqtt | null {
  const url = entorno.SETOPS_MQTT_URL?.trim();
  if (!url) return null;
  if (!/^(mqtts?|tcp|ssl|wss?):\/\/[^/]/i.test(url)) {
    console.warn(`[setops] SETOPS_MQTT_URL no es una dirección mqtt:// (ni mqtts://, ws://, wss://): no se publica nada en MQTT.`);
    return null;
  }
  const prefijo = (entorno.SETOPS_MQTT_PREFIJO?.trim() || PREFIJO_POR_DEFECTO).replace(/^\/+|\/+$/g, "");
  return {
    url,
    ...(entorno.SETOPS_MQTT_USUARIO ? { usuario: entorno.SETOPS_MQTT_USUARIO } : {}),
    ...(entorno.SETOPS_MQTT_CLAVE ? { clave: entorno.SETOPS_MQTT_CLAVE } : {}),
    prefijo: prefijo || PREFIJO_POR_DEFECTO,
  };
}

/** La dirección del broker sin usuario ni contraseña, para enseñarla. */
export function urlSinCredenciales(url: string): string {
  try {
    const u = new URL(url);
    u.username = "";
    u.password = "";
    return u.toString().replace(/\/$/, "");
  } catch {
    return url.replace(/\/\/[^@/]*@/, "//");
  }
}

/** Lo que enseña /sistema/integraciones. */
export interface EstadoMqtt {
  broker: string;
  prefijo: string;
  conectado: boolean;
  /** Si este proceso es el que publica (el que sondea las estaciones). */
  publica: boolean;
  /** Entidades con su configuración publicada. */
  entidades: number;
  /** ms Unix de la última publicación. */
  ultimaPublicacion: number | null;
  ultimoError: string | null;
}

export type Conectar = (url: string, opciones: IClientOptions) => MqttClient;

export interface OpcionesPublicador {
  config: ConfigMqtt;
  fuente: FuenteVivo;
  db?: () => DatabaseSync;
  zona?: () => string;
  ahora?: () => number;
  conectar?: Conectar;
  version?: string;
  esperaRetenidosMs?: number;
  intervaloMinimoMs?: number;
  /** Si es otro proceso el que sondea cuando este deja de hacerlo. */
  otroSondea?: () => boolean;
}

export class PublicadorMqtt {
  private cliente: MqttClient | null = null;
  private conectado = false;
  private sincronizado = false;
  private sondea = false;
  private ultimaVuelta = 0;
  /** Lo último dicho en `setops/disponible`. */
  private disponible = true;
  private vigilancia: NodeJS.Timeout | null = null;
  /** Configuraciones de setops retenidas en el broker (tema → carga), según la suscripción. */
  private readonly retenidos = new Map<string, string>();
  /** Lo mandado desde que se conectó: configuración (tal cual) y estado (su huella y cuándo). */
  private readonly enviados = new Map<string, string>();
  private readonly estados = new Map<string, { huella: string; en: number }>();
  private ultima = 0;
  private entidades = 0;
  private ultimaPublicacion: number | null = null;
  private ultimoError: string | null = null;
  private espera: NodeJS.Timeout | null = null;
  private readonly o: Required<Omit<OpcionesPublicador, "config" | "fuente">> & Pick<OpcionesPublicador, "config" | "fuente">;

  constructor(opciones: OpcionesPublicador) {
    this.o = {
      db: dbCompartida,
      zona: zonaHoraria,
      ahora: Date.now,
      conectar: connect,
      version: VERSION_WEB,
      esperaRetenidosMs: ESPERA_RETENIDOS_MS,
      intervaloMinimoMs: INTERVALO_MINIMO_MS,
      otroSondea: () => true,
      ...opciones,
    };
  }

  estado(): EstadoMqtt {
    return {
      broker: urlSinCredenciales(this.o.config.url),
      prefijo: this.o.config.prefijo,
      conectado: this.conectado,
      publica: this.sondea,
      entidades: this.entidades,
      ultimaPublicacion: this.ultimaPublicacion,
      ultimoError: this.ultimoError,
    };
  }

  /** Lo llama el recolector al acabar cada vuelta (`alTerminarVuelta`). */
  trasVuelta(sondea: boolean): void {
    this.sondea = sondea;
    if (!sondea) {
      // Si publica otro proceso, se cierra sin LWT (él ya ha dicho `online`); si no, con `offline`.
      if (this.cliente) void this.cerrar(!this.o.otroSondea());
      return;
    }
    this.ultimaVuelta = this.o.ahora();
    this.decirDisponible(true);
    if (!this.cliente) this.abrir();
    else this.publicar();
  }

  /** Lo mira el temporizador: con el recolector parado, las entidades pasan a no disponibles. */
  vigilar(): void {
    if (this.sondea && this.o.ahora() - this.ultimaVuelta > SIN_VUELTAS_MS) this.decirDisponible(false);
  }

  private decirDisponible(disponible: boolean): void {
    if (this.disponible === disponible) return;
    this.disponible = disponible;
    if (this.conectado) this.publicarDisponible();
  }

  private publicarDisponible(): void {
    this.cliente?.publish(TEMA_DISPONIBLE, this.disponible ? "online" : "offline", { qos: 1, retain: true });
  }

  private fallo(texto: string): void {
    if (this.ultimoError !== texto) console.warn(`[setops] MQTT: ${texto}`);
    this.ultimoError = texto;
  }

  private abrir(): void {
    const { config, conectar } = this.o;
    const prefijo = config.prefijo;
    let cliente: MqttClient;
    try {
      cliente = conectar(config.url, {
        clientId: `setops-${randomUUID().slice(0, 8)}`,
        username: config.usuario,
        password: config.clave,
        protocolVersion: 4,
        clean: true,
        connectTimeout: 10_000,
        reconnectPeriod: REINTENTO_MS,
        will: { topic: TEMA_DISPONIBLE, payload: Buffer.from("offline"), qos: 1, retain: true },
      });
    } catch (e) {
      this.fallo(`no se puede conectar con ${urlSinCredenciales(config.url)}: ${(e as Error).message}`);
      return;
    }
    this.cliente = cliente;
    this.vigilancia = setInterval(() => this.vigilar(), PERIODO_VIGILANCIA_MS);
    this.vigilancia.unref?.();
    cliente.on("connect", () => {
      this.conectado = true;
      this.sincronizado = false;
      this.retenidos.clear();
      this.enviados.clear();
      this.estados.clear();
      if (this.ultimoError) console.info(`[setops] MQTT: conectado de nuevo con ${urlSinCredenciales(config.url)}.`);
      else console.info(`[setops] MQTT: conectado con ${urlSinCredenciales(config.url)} (prefijo ${prefijo}).`);
      this.ultimoError = null;
      this.publicarDisponible();
      cliente.subscribe([...temasConfigPropios(prefijo), `${prefijo}/status`, TEMA_DISPONIBLE], { qos: 0 }, (e) => {
        if (e) return this.fallo(`no se puede suscribir: ${e.message}`);
        if (this.espera) clearTimeout(this.espera);
        this.espera = setTimeout(() => {
          this.espera = null;
          if (this.cliente !== cliente || !this.conectado) return;
          this.sincronizado = true;
          this.publicar(true);
        }, this.o.esperaRetenidosMs);
        this.espera.unref?.();
      });
    });
    cliente.on("message", (tema, carga) => {
      const texto = carga.toString("utf8");
      if (tema === `${prefijo}/status`) {
        // Home Assistant acaba de arrancar: se manda todo otra vez.
        if (texto === "online") {
          this.enviados.clear();
          this.estados.clear();
          this.publicar(true);
        }
        return;
      }
      if (tema === TEMA_DISPONIBLE) {
        if (texto === "offline" && this.cliente === cliente && this.sondea && this.disponible) this.publicarDisponible();
        return;
      }
      if (texto) this.retenidos.set(tema, texto);
      else this.retenidos.delete(tema);
    });
    cliente.on("close", () => {
      this.conectado = false;
      this.sincronizado = false;
    });
    cliente.on("error", (e) => this.fallo(`${urlSinCredenciales(config.url)}: ${e.message}`));
  }

  /** Publica lo que haya cambiado. Sin conexión, sin sincronizar o sin sondear, nada. */
  publicar(forzar = false): void {
    const cliente = this.cliente;
    if (!cliente || !this.conectado || !this.sincronizado || !this.sondea) return;
    const ahora = this.o.ahora();
    if (!forzar && ahora - this.ultima < this.o.intervaloMinimoMs) return;
    this.ultima = ahora;
    try {
      const db = this.o.db();
      const zona = this.o.zona();
      const equipos = equiposDeEstaciones(this.o.fuente, db);
      const grupos = gruposDeEntidades(equipos);
      const plan = planDiscovery(equipos, grupos, this.retenidos, { prefijo: this.o.config.prefijo, version: this.o.version });
      const mandar = (m: Mensaje) => cliente.publish(m.tema, m.carga, { qos: 1, retain: true });

      for (const m of plan.publicar) {
        if (this.retenidos.get(m.tema) === m.carga || this.enviados.get(m.tema) === m.carga) continue;
        mandar(m);
        this.enviados.set(m.tema, m.carga);
      }
      for (const tema of plan.borrar) {
        if (this.enviados.get(tema) === "") continue;
        mandar({ tema, carga: "" });
        this.enviados.set(tema, "");
        this.estados.delete(tema);
      }
      for (const m of mensajesEstado(grupos, (g) => datosDeGrupo(g, this.o.fuente, ahora, db, zona))) {
        const huella = huellaEstado(m.carga);
        const antes = this.estados.get(m.tema);
        if (antes && antes.huella === huella && ahora - antes.en < REFRESCO_ESTADO_MS) continue;
        mandar(m);
        this.enviados.delete(m.tema);
        this.estados.set(m.tema, { huella, en: ahora });
      }
      this.entidades = grupos.reduce((n, g) => n + g.entidades.length, 0);
      this.ultimaPublicacion = ahora;
    } catch (e) {
      this.fallo(`no se han podido publicar las entidades: ${(e as Error).message}`);
    }
  }

  private cerrar(conLwt: boolean): Promise<void> {
    const cliente = this.cliente;
    this.cliente = null;
    this.conectado = false;
    this.sincronizado = false;
    if (this.espera) clearTimeout(this.espera);
    this.espera = null;
    if (this.vigilancia) clearInterval(this.vigilancia);
    this.vigilancia = null;
    if (!cliente) return Promise.resolve();
    return new Promise((resolver) => {
      if (conLwt && cliente.connected) {
        cliente.publish(TEMA_DISPONIBLE, "offline", { qos: 1, retain: true }, () => cliente.end(false, {}, () => resolver()));
        // Sin conexión no se espera a lo que quedó sin confirmar: no llegaría nunca.
      } else cliente.end(!cliente.connected, {}, () => resolver());
    });
  }

  /** Cierra la conexión diciendo `offline` (al parar). */
  parar(): Promise<void> {
    this.sondea = false;
    return this.cerrar(true);
  }
}

const global_ = globalThis as unknown as { __setopsMqtt?: PublicadorMqtt | null };

/** El publicador del proceso, o `null` si MQTT no está configurado. */
export function publicadorMqtt(): PublicadorMqtt | null {
  return global_.__setopsMqtt ?? null;
}

/**
 * Arranca el publicador si hay `SETOPS_MQTT_URL`: se engancha al final de cada vuelta del
 * recolector. Sin la variable, nada.
 */
export function iniciarMqttHomeAssistant(
  recolector: { alTerminarVuelta(oyente: (sondea: boolean) => void): unknown; otroSondea(): boolean } & FuenteVivo,
): void {
  if (global_.__setopsMqtt !== undefined) return;
  const config = configMqtt();
  global_.__setopsMqtt = null;
  if (!config) return;
  const publicador = new PublicadorMqtt({ config, fuente: recolector, otroSondea: () => recolector.otroSondea() });
  global_.__setopsMqtt = publicador;
  recolector.alTerminarVuelta((sondea) => publicador.trasVuelta(sondea));
  console.info(`[setops] MQTT: las entidades de Home Assistant se publicarán en ${urlSinCredenciales(config.url)} (prefijo ${config.prefijo}).`);
}
