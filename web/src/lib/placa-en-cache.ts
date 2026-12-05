// La ficha de la placa (GET /api/placa) para la sección «Placas», con caché en memoria como
// la de los ajustes (ajustes-en-cache.ts): la ficha cambia poco y la página se refresca cada
// 5 s en cada pestaña abierta, así que a la placa le llega como mucho una petición por
// minuto y estación. A diferencia de los ajustes, la última ficha buena se conserva aunque
// la estación deje de responder: es lo que la página enseña entonces, con su hora.

import { ErrorEstacion } from "@/lib/api-estacion/cliente";
import { CAPACIDADES, type FichaPlaca } from "@/lib/api-estacion/tipos";
import { avisoIncompatible, clienteDe, tieneCapacidad, type Estacion } from "@/lib/estaciones";
import { TIMEOUT_PETICION_MS, type Conexion } from "@/lib/recolector";

/** Lo que dura una lectura buena: la placa escanea su bus I²C como mucho una vez por minuto. */
export const VIGENCIA_PLACA_MS = 60_000;
/** Lo que dura un error: menos que el refresco de 5 s, así que el siguiente vuelve a preguntar. */
export const VIGENCIA_ERROR_PLACA_MS = 4_000;

/**
 * Por qué la ficha no es de ahora:
 * - `sin_capacidad`: el firmware no tiene `GET /api/placa` (anterior al 0.19.0).
 * - `incompatible`: la web no entiende la versión de su API y no le pregunta.
 * - `desconectada`: el recolector la da por desconectada y no se le pregunta.
 * - `error`: se le ha preguntado y no ha contestado bien (`error` dice qué).
 */
export type MotivoSinFicha = "sin_capacidad" | "incompatible" | "desconectada" | "error";

export interface PlacaLeida {
  /** La ficha: la de ahora o, si `motivo` no es null, la última buena que se guarda (o ninguna). */
  ficha: FichaPlaca | null;
  /** ms Unix a los que llegó `ficha`; null sin ficha. */
  leida: number | null;
  /** null si `ficha` es actual (leída hace menos de un minuto). */
  motivo: MotivoSinFicha | null;
  /** El error de la última lectura, con `motivo: "error"`. */
  error: string | null;
}

type Lector = (estacion: Estacion) => Promise<FichaPlaca>;

const leerDeLaEstacion: Lector = (estacion) => clienteDe(estacion, { timeoutMs: TIMEOUT_PETICION_MS }).placa();

interface Entrada {
  direccion: string;
  /** Hora (ms) a la que llegó la respuesta; null mientras se espera. */
  leido: number | null;
  vigencia: number;
  resultado: Promise<PlacaLeida>;
}

export class CachePlaca {
  private readonly entradas = new Map<number, Entrada>();
  /** La última ficha buena de cada estación, que sobrevive a los errores. */
  private readonly buenas = new Map<number, { ficha: FichaPlaca; leida: number }>();

  constructor(
    private readonly leer: Lector = leerDeLaEstacion,
    private readonly reloj: () => number = Date.now,
  ) {}

  /**
   * La ficha de la estación: la guardada si sigue vigente, o una lectura nueva. Dos
   * peticiones a la vez esperan a la misma lectura. Si la lectura falla, devuelve la última
   * buena con el error.
   */
  obtener(estacion: Estacion): Promise<PlacaLeida> {
    const ahora = this.reloj();
    const e = this.entradas.get(estacion.id);
    if (
      e &&
      e.direccion === estacion.direccion &&
      (e.leido === null || (ahora >= e.leido && ahora - e.leido < e.vigencia))
    ) {
      return e.resultado;
    }
    const entrada: Entrada = {
      direccion: estacion.direccion,
      leido: null,
      vigencia: VIGENCIA_PLACA_MS,
      resultado: Promise.resolve({ ficha: null, leida: null, motivo: null, error: null }),
    };
    entrada.resultado = this.leer(estacion).then(
      (ficha): PlacaLeida => {
        entrada.leido = this.reloj();
        this.buenas.set(estacion.id, { ficha, leida: entrada.leido });
        return { ficha, leida: entrada.leido, motivo: null, error: null };
      },
      (e: unknown): PlacaLeida => {
        entrada.leido = this.reloj();
        entrada.vigencia = VIGENCIA_ERROR_PLACA_MS;
        return { ...this.ultima(estacion.id), motivo: "error", error: e instanceof ErrorEstacion ? e.message : "error inesperado" };
      },
    );
    this.entradas.set(estacion.id, entrada);
    return entrada.resultado;
  }

  /** La última ficha buena que se guarda de la estación, sin preguntarle nada. */
  ultima(estacionId: number): Pick<PlacaLeida, "ficha" | "leida"> {
    const buena = this.buenas.get(estacionId);
    return buena ? { ficha: buena.ficha, leida: buena.leida } : { ficha: null, leida: null };
  }

  /** Olvida lo guardado de una estación (o de todas): la siguiente vez se vuelve a leer. */
  olvidar(estacionId?: number): void {
    if (estacionId === undefined) {
      this.entradas.clear();
      this.buenas.clear();
    } else {
      this.entradas.delete(estacionId);
      this.buenas.delete(estacionId);
    }
  }
}

const global_ = globalThis as unknown as { __setopsCachePlaca?: CachePlaca };

/** La caché del proceso, compartida entre peticiones y recargas en desarrollo. */
export function cachePlaca(): CachePlaca {
  global_.__setopsCachePlaca ??= new CachePlaca();
  return global_.__setopsCachePlaca;
}

/**
 * Lo que enseña «Placas» de una estación. No se le pregunta si su API es incompatible, si
 * su firmware no tiene la capacidad `placa` o si el recolector la da por desconectada: en
 * esos casos va la última ficha buena que se guarde (ninguna tras reiniciar la web) y el
 * motivo.
 */
export async function placaDeLaEstacion(estacion: Estacion, conexion: Conexion): Promise<PlacaLeida> {
  const cache = cachePlaca();
  if (avisoIncompatible(estacion)) return { ...cache.ultima(estacion.id), motivo: "incompatible", error: null };
  if (!tieneCapacidad(estacion, CAPACIDADES.placa)) return { ficha: null, leida: null, motivo: "sin_capacidad", error: null };
  if (conexion === "desconectada") return { ...cache.ultima(estacion.id), motivo: "desconectada", error: null };
  return cache.obtener(estacion);
}
