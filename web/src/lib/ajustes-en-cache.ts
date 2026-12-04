// Ajustes de la instalación (GET /api/ajustes) para el panel de una estación, con caché en
// memoria. El recolector no los sondea y el panel se refresca cada 5 s en cada pestaña
// abierta: sin caché, cada refresco sería una petición más a la placa, que la atiende en el
// mismo loop() que el lazo de control (docs/api.md). Con ella, como mucho una por minuto y
// estación, la tengan abierta las pestañas que la tengan.

import { ErrorEstacion } from "@/lib/api-estacion/cliente";
import { CAPACIDADES, type Ajustes } from "@/lib/api-estacion/tipos";
import { avisoIncompatible, clienteDe, tieneCapacidad, type Estacion } from "@/lib/estaciones";
import { TIMEOUT_PETICION_MS, type Conexion } from "@/lib/recolector";

/** Lo que dura una lectura buena: un ajuste cambiado en el portal de la placa tarda eso en verse. */
export const VIGENCIA_AJUSTES_MS = 60_000;
/**
 * Lo que dura un error: menos que el refresco de 5 s del panel, así que el siguiente
 * refresco ya vuelve a preguntar. Mientras, las pestañas que refrescan a la vez lo comparten.
 */
export const VIGENCIA_ERROR_AJUSTES_MS = 4_000;

export interface AjustesLeidos {
  ajustes: Ajustes | null;
  /** Por qué no hay ajustes (no responde, tiempo agotado…), o null. */
  error: string | null;
}

type Lector = (estacion: Estacion) => Promise<Ajustes>;

const leerDeLaEstacion: Lector = (estacion) => clienteDe(estacion, { timeoutMs: TIMEOUT_PETICION_MS }).ajustes();

interface Entrada {
  direccion: string;
  /** Hora (ms) a la que llegó la respuesta; null mientras se espera. */
  leido: number | null;
  vigencia: number;
  resultado: Promise<AjustesLeidos>;
}

export class CacheAjustes {
  private readonly entradas = new Map<number, Entrada>();

  constructor(
    private readonly leer: Lector = leerDeLaEstacion,
    private readonly reloj: () => number = Date.now,
  ) {}

  /**
   * Los ajustes de la estación: los guardados si siguen vigentes, o una lectura nueva. Dos
   * peticiones a la vez esperan a la misma lectura. Si la estación cambia de dirección, se
   * vuelve a leer.
   */
  obtener(estacion: Estacion): Promise<AjustesLeidos> {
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
      vigencia: VIGENCIA_AJUSTES_MS,
      resultado: Promise.resolve({ ajustes: null, error: null }),
    };
    entrada.resultado = this.leer(estacion).then(
      (ajustes): AjustesLeidos => {
        entrada.leido = this.reloj();
        return { ajustes, error: null };
      },
      (e: unknown): AjustesLeidos => {
        entrada.leido = this.reloj();
        entrada.vigencia = VIGENCIA_ERROR_AJUSTES_MS;
        return { ajustes: null, error: e instanceof ErrorEstacion ? e.message : "error inesperado" };
      },
    );
    this.entradas.set(estacion.id, entrada);
    return entrada.resultado;
  }

  /** Olvida lo guardado de una estación (o de todas): la siguiente vez se vuelve a leer. */
  olvidar(estacionId?: number): void {
    if (estacionId === undefined) this.entradas.clear();
    else this.entradas.delete(estacionId);
  }
}

const global_ = globalThis as unknown as { __setopsCacheAjustes?: CacheAjustes };

/** La caché del proceso, compartida entre peticiones y recargas en desarrollo. */
export function cacheAjustes(): CacheAjustes {
  global_.__setopsCacheAjustes ??= new CacheAjustes();
  return global_.__setopsCacheAjustes;
}

/**
 * Lo que enseña el panel en «Instalación»: nada si el firmware no admite ajustes o la API
 * es incompatible, «no responde» si el recolector la da por desconectada (sin preguntarle)
 * y, si no, los ajustes de la caché.
 */
export async function ajustesDelPanel(estacion: Estacion, conexion: Conexion): Promise<AjustesLeidos> {
  if (conexion === "desconectada") return { ajustes: null, error: "no responde" };
  if (avisoIncompatible(estacion) || !tieneCapacidad(estacion, CAPACIDADES.ajustes)) {
    return { ajustes: null, error: null };
  }
  return cacheAjustes().obtener(estacion);
}
