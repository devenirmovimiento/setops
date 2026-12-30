// Latido saliente: una petición GET cada pocos minutos a la dirección que pone la persona
// (`SETOPS_LATIDO_URL`: un monitor «push» de Uptime Kuma, healthchecks u otro), para que avise
// otro programa si es setops lo que se para. Sin la variable no hace nada.
//
// - Se engancha al final de cada vuelta del recolector y solo late el proceso que sondea: con el
//   recolector parado o colgado no hay latido, aunque la web siga respondiendo.
// - Tampoco late si alguna caja que responde no tiene una lectura reciente guardada. Una caja
//   apagada no lo para: de eso avisa la propia web, y tener el cerrojo del recolector
//   (src/lib/lider.ts) ya dice que la base se ha podido escribir en esa vuelta.
// - No manda datos de la instalación: ni cuerpo, ni parámetros, ni cabeceras propias.
// - La dirección es un secreto: aquí no se escribe nunca en el registro ni sale en el estado,
//   solo el nombre de la variable y el motivo del fallo (sin el texto del error de red).

import type { DatabaseSync } from "node:sqlite";
import { ErrorCanal, describirErrorCanal, leerUrl, separarCredenciales } from "./canales-alerta";
import { db as dbCompartida } from "./db";
import { modoDemo } from "./demo";
import { listarEstaciones } from "./estaciones";
import { conexionDe, type EstadoVivo } from "./recolector";

/** Cada cuánto se envía. */
export const PERIODO_LATIDO_MS = 2 * 60_000;
/** Tras un fallo se reintenta antes. */
export const REINTENTO_LATIDO_MS = 30_000;
/** Una caja que responde guarda una lectura por minuto: sin ninguna en este tiempo, no se guarda. */
export const MARGEN_GUARDADO_S = 3 * 60;
/** Sin acabar una vuelta en este tiempo, el recolector está parado (da una cada 10 s). */
export const SIN_VUELTAS_MS = 90_000;
const TIMEOUT_LATIDO_MS = 10_000;

export interface EstadoLatido {
  /** La variable tiene algo que no es una dirección http(s): no se envía nada. */
  invalida: boolean;
  /** Si este proceso es el que sondea, y por tanto el que late. */
  sondea: boolean;
  /** Por qué no se envía ahora aunque toque, o `null`. */
  detenido: string | null;
  /** ms Unix del último envío bueno. */
  ultimoOk: number | null;
  /** Intentos fallidos seguidos, desde cuándo (ms Unix) y el motivo del último. */
  fallos: number;
  fallandoDesde: number | null;
  error: string | null;
}

interface Destino {
  direccion: string;
  autorizacion: Record<string, string>;
}

function leerDestino(texto: string): Destino | null {
  try {
    const url = leerUrl(texto);
    return url ? separarCredenciales(url) : null;
  } catch {
    return null;
  }
}

export interface OpcionesLatido {
  url: string;
  fuente: { vivo(id: number): EstadoVivo | undefined };
  db?: () => DatabaseSync;
  /** Reloj en ms, para tests. */
  ahora?: () => number;
  fetch?: typeof fetch;
}

export class Latido {
  private readonly destino: Destino | null;
  private readonly fuente: OpcionesLatido["fuente"];
  private readonly db: () => DatabaseSync;
  private readonly ahora: () => number;
  private readonly fetch_: typeof fetch;
  private readonly creado: number;
  private sondea = false;
  private ultimaVuelta: number | null = null;
  private ultimoIntento: number | null = null;
  private motivo: string | null = null;
  private enCurso = false;
  private ultimoOk: number | null = null;
  private fallos = 0;
  private fallandoDesde: number | null = null;
  private error: string | null = null;

  constructor(o: OpcionesLatido) {
    this.destino = leerDestino(o.url);
    this.fuente = o.fuente;
    this.db = o.db ?? dbCompartida;
    this.ahora = o.ahora ?? Date.now;
    this.fetch_ = o.fetch ?? ((...a: Parameters<typeof fetch>) => globalThis.fetch(...a));
    this.creado = this.ahora();
    if (!this.destino) console.warn("[setops] SETOPS_LATIDO_URL no es una dirección http(s) válida: no se envía el latido.");
  }

  estado(): EstadoLatido {
    const parado = this.ahora() - (this.ultimaVuelta ?? this.creado) > SIN_VUELTAS_MS;
    return {
      invalida: this.destino === null,
      sondea: this.sondea,
      detenido: parado ? "el recolector está parado" : this.motivo,
      ultimoOk: this.ultimoOk,
      fallos: this.fallos,
      fallandoDesde: this.fallandoDesde,
      error: this.error,
    };
  }

  /** Lo llama el recolector al acabar cada vuelta (`alTerminarVuelta`). No espera al envío. */
  async trasVuelta(sondea: boolean): Promise<void> {
    const ahora = this.ahora();
    this.sondea = sondea;
    this.ultimaVuelta = ahora;
    if (!sondea || !this.destino || this.enCurso) return;
    const espera = this.fallos > 0 ? REINTENTO_LATIDO_MS : PERIODO_LATIDO_MS;
    // Con el reloj atrasado de golpe (hora puesta por la red), no se espera a que alcance al de antes.
    if (this.ultimoIntento !== null && ahora >= this.ultimoIntento && ahora - this.ultimoIntento < espera) return;
    this.motivo = this.porQueNo(ahora);
    if (this.motivo !== null) return;
    this.ultimoIntento = ahora;
    this.enCurso = true;
    try {
      await this.enviar(this.destino);
    } finally {
      this.enCurso = false;
    }
  }

  /** Por qué no se puede decir que setops funciona, o `null` si las lecturas se guardan. */
  private porQueNo(ahora: number): string | null {
    try {
      const db = this.db();
      const ultima = db.prepare("SELECT MAX(ts) AS ts FROM lecturas WHERE estacion_id = ?");
      for (const e of listarEstaciones(db)) {
        if (conexionDe(this.fuente.vivo(e.id), ahora) !== "conectada") continue;
        const { ts } = ultima.get(e.id) as { ts: number | null };
        if (ts === null || Math.abs(ahora / 1000 - ts) > MARGEN_GUARDADO_S) return `no se guardan las lecturas de «${e.nombre}»`;
      }
      return null;
    } catch {
      return "la base de datos no responde";
    }
  }

  private async enviar({ direccion, autorizacion }: Destino): Promise<void> {
    try {
      const r = await this.fetch_(direccion, { headers: autorizacion, cache: "no-store", signal: AbortSignal.timeout(TIMEOUT_LATIDO_MS) });
      await r.body?.cancel().catch(() => {});
      if (!r.ok) throw new ErrorCanal(`respondió HTTP ${r.status}`);
      if (this.fallos > 0) console.info(`[setops] Latido: vuelve a salir tras ${this.fallos} ${this.fallos === 1 ? "intento fallido" : "intentos fallidos"}.`);
      this.ultimoOk = this.ahora();
      this.fallos = 0;
      this.fallandoDesde = null;
      this.error = null;
    } catch (e) {
      this.error = describirErrorCanal(e, TIMEOUT_LATIDO_MS);
      this.fallos++;
      this.fallandoDesde ??= this.ahora();
      // Solo el primero de cada racha: los reintentos se ven en Sistema.
      if (this.fallos === 1) console.warn(`[setops] Latido: no se ha podido enviar: ${this.error}. Se reintenta cada ${REINTENTO_LATIDO_MS / 1000} s.`);
    }
  }
}

const global_ = globalThis as unknown as { __setopsLatido?: Latido | null };

/** El latido del proceso, o `null` si no está configurado. */
export function latido(): Latido | null {
  return global_.__setopsLatido ?? null;
}

/** Arranca el latido si hay `SETOPS_LATIDO_URL` (nunca en modo demo). */
export function iniciarLatido(
  recolector: { alTerminarVuelta(oyente: (sondea: boolean) => void): unknown } & OpcionesLatido["fuente"],
  env: Record<string, string | undefined> = process.env,
): void {
  if (global_.__setopsLatido !== undefined) return;
  global_.__setopsLatido = null;
  const url = env.SETOPS_LATIDO_URL?.trim();
  if (!url || modoDemo(env)) return;
  const l = new Latido({ url, fuente: recolector });
  global_.__setopsLatido = l;
  recolector.alTerminarVuelta((sondea) => void l.trasVuelta(sondea));
}
