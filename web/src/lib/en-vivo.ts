// Actualización en vivo de las páginas: el servidor avisa por un flujo de eventos
// (`GET /api/eventos`, src/lib/en-vivo-servidor.ts) de que algo ha cambiado, y el
// indicador de refresco (src/app/componentes/auto-refresco.tsx) pide entonces la página
// con `router.refresh()`. Los mensajes dicen qué ha cambiado y de quién, nunca los datos:
// los datos siguen viniendo de los componentes de servidor.
//
// Este módulo no depende ni de Next ni del navegador, para poder probarlo: lo usan el
// servidor (qué se manda) y el cliente (qué se hace al recibirlo, la espera creciente al
// reintentar, el mínimo entre refrescos y la vuelta al refresco periódico).

import { intervaloMs } from "./refresco";

/** Qué ha cambiado. */
export type TipoCambio =
  /** El recolector tiene una lectura nueva de una estación (cada sondeo bueno). */
  | "lectura"
  /** Una estación pasa a conectada o a desconectada, o en su dirección responde otra. */
  | "conexion"
  /** Salta o se resuelve una alerta. */
  | "alerta"
  /** Una entrada nueva en el registro de una estación (consignas, pausa, reinicio…). */
  | "evento"
  /** Se crea, se hace, se pospone, se borra o se recupera una tarea. */
  | "tarea"
  /** Se apunta, se borra o se recupera una anotación del diario. */
  | "anotacion"
  /** Se programa, se aplica, falla o se cancela un cambio de fase. */
  | "fase";

export const TIPOS_CAMBIO: readonly TipoCambio[] = ["lectura", "conexion", "alerta", "evento", "tarea", "anotacion", "fase"];

/** Un aviso del servidor: qué ha cambiado y de qué estación o cultivo, si es de alguno. */
export interface MensajeCambio {
  tipo: TipoCambio;
  estacion?: number;
  cultivo?: number;
}

/**
 * De qué depende lo que se está viendo. Sin ámbito (la portada, las listas), cualquier
 * cambio cuenta. Con él, cuenta lo que es de una de esas estaciones o de uno de esos
 * cultivos, y lo que no es de nadie en concreto.
 */
export interface AmbitoVista {
  estaciones?: readonly number[];
  cultivos?: readonly number[];
}

/** Si un aviso afecta a lo que se está viendo. */
export function afecta(m: MensajeCambio, ambito: AmbitoVista | undefined): boolean {
  if (!ambito || (ambito.estaciones === undefined && ambito.cultivos === undefined)) return true;
  if (m.estacion === undefined && m.cultivo === undefined) return true;
  if (m.estacion !== undefined && ambito.estaciones?.includes(m.estacion)) return true;
  if (m.cultivo !== undefined && ambito.cultivos?.includes(m.cultivo)) return true;
  return false;
}

function idValido(v: unknown): v is number {
  return typeof v === "number" && Number.isSafeInteger(v) && v > 0;
}

/** Lee el `data` de un aviso; `null` si no es un aviso válido (se ignora). */
export function leerMensaje(data: string): MensajeCambio | null {
  let v: unknown;
  try {
    v = JSON.parse(data);
  } catch {
    return null;
  }
  if (typeof v !== "object" || v === null) return null;
  const o = v as Record<string, unknown>;
  if (!TIPOS_CAMBIO.includes(o.tipo as TipoCambio)) return null;
  const m: MensajeCambio = { tipo: o.tipo as TipoCambio };
  if (idValido(o.estacion)) m.estacion = o.estacion;
  if (idValido(o.cultivo)) m.cultivo = o.cultivo;
  return m;
}

/** El aviso tal y como va en el flujo (una línea `data:`). */
export function textoMensaje(m: MensajeCambio): string {
  const o: MensajeCambio = { tipo: m.tipo };
  if (m.estacion !== undefined) o.estacion = m.estacion;
  if (m.cultivo !== undefined) o.cultivo = m.cultivo;
  return JSON.stringify(o);
}

/** Cada cuánto manda el servidor un latido para que ni él ni un proxy cierren la conexión. */
export const LATIDO_MS = 15_000;

/**
 * Sin nada del servidor (ni el saludo, ni un latido, ni un aviso) durante este tiempo, el
 * flujo se da por cortado: un proxy que almacena la respuesta la deja abierta sin que
 * llegue nada. Algo más de dos latidos.
 */
export const SILENCIO_MAXIMO_MS = 2 * LATIDO_MS + 5_000;

/** Primera espera antes de reintentar abrir el flujo, y la más larga. */
export const REINTENTO_INICIAL_MS = 2_000;
export const REINTENTO_MAXIMO_MS = 60_000;

/** Espera antes del reintento número `intento` (desde 0): 2 s, 4 s, 8 s… hasta 1 min. */
export function esperaReintento(intento: number): number {
  const n = Math.max(0, Math.floor(intento));
  return Math.min(REINTENTO_MAXIMO_MS, REINTENTO_INICIAL_MS * 2 ** Math.min(n, 20));
}

/**
 * Cuánto falta para poder refrescar: 0 si ya han pasado `minimo_ms` desde el último
 * refresco. Así, una ráfaga de avisos (dos estaciones que contestan a la vez, una acción
 * que cambia varias cosas) da un solo refresco ahora y, como mucho, otro al cumplirse el
 * mínimo, en vez de uno por aviso.
 */
export function esperaParaRefrescar(e: { ultimo_ms: number; ahora_ms: number; minimo_ms: number }): number {
  return Math.max(0, e.ultimo_ms + e.minimo_ms - e.ahora_ms);
}

/**
 * El mínimo entre refrescos según qué ha cambiado: las lecturas pueden agruparse más
 * (`segundosDeLecturas`, src/lib/refresco.ts); todo lo demás va al ritmo de la página.
 */
export function minimoEntreRefrescos(tipo: TipoCambio, segundos: number, segundosLecturas = segundos): number {
  return intervaloMs(tipo === "lectura" ? Math.max(segundos, segundosLecturas) : segundos);
}

/** En qué modo está la actualización: por avisos del servidor o pidiendo la página cada pocos segundos. */
export type ModoActualizacion = "vivo" | "periodico";

/** Lo mínimo de `EventSource` que hace falta (en los tests, una imitación). */
export interface FuenteEventos {
  addEventListener(tipo: string, oyente: (e: { data?: string }) => void): void;
  close(): void;
}

export interface DependenciasFlujo {
  /** Abre el flujo (en el navegador, `new EventSource(url)`). Puede lanzar. */
  abrir: () => FuenteEventos;
  /** `setTimeout` que devuelve cómo cancelarlo. */
  programar: (fn: () => void, ms: number) => () => void;
  /** Un aviso que ha llegado. */
  alCambio: (m: MensajeCambio) => void;
  /** El modo ha cambiado. */
  alModo: (modo: ModoActualizacion) => void;
  silencioMaximo_ms?: number;
}

/**
 * El flujo de avisos con su vuelta atrás. Empieza en modo periódico y pasa a «en vivo» al
 * recibir el saludo del servidor (no al abrir: un proxy que almacena la respuesta la abre
 * y no deja pasar nada). Si el flujo falla, se cierra o se queda callado más de
 * `SILENCIO_MAXIMO_MS`, vuelve al modo periódico y reintenta con espera creciente; en
 * cuanto un reintento recibe el saludo, vuelve a «en vivo». `EventSource` reintenta por su
 * cuenta, sin espera creciente: por eso, ante un error, se cierra y se reintenta aquí.
 */
export class FlujoEnVivo {
  private fuente: FuenteEventos | null = null;
  private intentos = 0;
  private modo: ModoActualizacion = "periodico";
  private cancelarReintento: (() => void) | null = null;
  private cancelarVigilancia: (() => void) | null = null;
  private cerrado = false;
  private readonly silencioMaximo_ms: number;

  constructor(private readonly d: DependenciasFlujo) {
    this.silencioMaximo_ms = d.silencioMaximo_ms ?? SILENCIO_MAXIMO_MS;
  }

  get modoActual(): ModoActualizacion {
    return this.modo;
  }

  /** Reintentos fallidos seguidos desde el último saludo. */
  get reintentos(): number {
    return this.intentos;
  }

  abrir(): void {
    if (this.cerrado || this.fuente) return;
    let fuente: FuenteEventos;
    try {
      fuente = this.d.abrir();
    } catch {
      this.fallo();
      return;
    }
    this.fuente = fuente;
    // Cada oyente comprueba que su fuente sigue siendo la actual: una vieja ya cerrada no cuenta.
    const actual = () => this.fuente === fuente && !this.cerrado;
    fuente.addEventListener("hola", () => {
      if (!actual()) return;
      this.intentos = 0;
      this.vigilar();
      this.ponerModo("vivo");
    });
    fuente.addEventListener("latido", () => {
      if (actual()) this.vigilar();
    });
    fuente.addEventListener("message", (e) => {
      if (!actual()) return;
      this.vigilar();
      const m = typeof e.data === "string" ? leerMensaje(e.data) : null;
      if (m) this.d.alCambio(m);
    });
    fuente.addEventListener("error", () => {
      if (actual()) this.fallo();
    });
    // También sin saludo: si no llega nada, se da por cortado.
    this.vigilar();
  }

  /** Cierra el flujo y no vuelve a abrirlo (al salir de la página, al pausar, con la pestaña oculta). */
  cerrar(): void {
    this.cerrado = true;
    this.soltarFuente();
    this.cancelarReintento?.();
    this.cancelarReintento = null;
  }

  private soltarFuente(): void {
    this.cancelarVigilancia?.();
    this.cancelarVigilancia = null;
    const f = this.fuente;
    this.fuente = null;
    try {
      f?.close();
    } catch {
      // Ya estaba cerrada.
    }
  }

  private vigilar(): void {
    this.cancelarVigilancia?.();
    this.cancelarVigilancia = this.d.programar(() => this.fallo(), this.silencioMaximo_ms);
  }

  private fallo(): void {
    if (this.cerrado) return;
    this.soltarFuente();
    this.ponerModo("periodico");
    if (this.cancelarReintento) return;
    const espera = esperaReintento(this.intentos);
    this.intentos += 1;
    this.cancelarReintento = this.d.programar(() => {
      this.cancelarReintento = null;
      this.abrir();
    }, espera);
  }

  private ponerModo(modo: ModoActualizacion): void {
    if (modo === this.modo) return;
    this.modo = modo;
    this.d.alModo(modo);
  }
}
