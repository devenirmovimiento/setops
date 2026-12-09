// Comparar cajas en vivo (en Estaciones, /estaciones?cajas=…#comparar): qué cajas se ponen lado
// a lado y la última hora de cada magnitud de todas ellas en una misma gráfica. Sin React, sin
// Next y sin base de datos: lo usan la página y los tests. Las escalas comunes de los
// indicadores de franja están en src/lib/medida.ts (`escalaFranjaComun`).

import type { PuntoHistorico } from "./historico";
import type { Magnitud } from "./portada";

export const MINIMO_CAJAS = 2;
export const MAXIMO_CAJAS = 4;
/** Parámetro de la dirección con las cajas elegidas (`?cajas=1,3`, o repetido, que es lo que manda el formulario). */
export const PARAMETRO_CAJAS = "cajas";
/** Ancla y `id` de la sección (su clave en las vistas es `seccion:estaciones/comparar`). */
export const ANCLA_COMPARAR_CAJAS = "comparar";
/** La gráfica de la comparación: la última hora, minuto a minuto. */
export const PERIODO_COMPARAR_S = 3_600;
export const CUBO_COMPARAR_S = 60;

/** Enlace a la comparación de unas cajas (`/estaciones?cajas=1,2#comparar`). */
export function enlaceCompararCajas(ids: readonly number[]): string {
  return `/estaciones?${PARAMETRO_CAJAS}=${ids.join(",")}#${ANCLA_COMPARAR_CAJAS}`;
}

export interface EleccionCajas {
  /** Las cajas que se comparan, en el orden de la lista de estaciones. Vacía si hay menos de dos. */
  ids: number[];
  /** Si se pidió algo que no vale, qué y qué se hace en su lugar. */
  aviso: string | null;
  /** `true` si no se pidió nada y van las primeras. */
  porDefecto: boolean;
}

/**
 * Las cajas que se comparan, de las `disponibles` (sus ids, en el orden de la lista). Sin
 * `?cajas=`, las primeras cuatro: con pocas cajas, la comparación es la portada de Estaciones.
 * Lo que no es un número de una estación que exista se ignora; con menos de dos válidas se
 * vuelve a las primeras, y con más de cuatro se quedan las cuatro primeras elegidas. Con menos
 * de dos estaciones no hay nada que comparar.
 */
export function elegirCajas(v: string | string[] | undefined, disponibles: readonly number[]): EleccionCajas {
  const primeras = disponibles.slice(0, MAXIMO_CAJAS);
  if (disponibles.length < MINIMO_CAJAS) return { ids: [], aviso: null, porDefecto: true };
  const trozos = (Array.isArray(v) ? v : v === undefined ? [] : [v])
    .flatMap((s) => s.split(","))
    .map((s) => s.trim())
    .filter(Boolean);
  if (trozos.length === 0) return { ids: primeras, aviso: null, porDefecto: true };
  const pedidos = new Set(trozos.filter((s) => /^\d{1,9}$/.test(s)).map(Number));
  const validos = disponibles.filter((id) => pedidos.has(id));
  if (validos.length < MINIMO_CAJAS) {
    return {
      ids: primeras,
      aviso: `Para comparar hacen falta al menos ${MINIMO_CAJAS} cajas que existan: se comparan las primeras.`,
      porDefecto: true,
    };
  }
  if (validos.length > MAXIMO_CAJAS) {
    return {
      ids: validos.slice(0, MAXIMO_CAJAS),
      aviso: `Se pueden comparar como mucho ${MAXIMO_CAJAS} cajas a la vez: van las ${MAXIMO_CAJAS} primeras de las elegidas.`,
      porDefecto: false,
    };
  }
  return { ids: validos, aviso: null, porDefecto: false };
}

/** El campo del histórico de cada magnitud. */
export const CAMPO_MAGNITUD = {
  humedad: "humedad_pct",
  co2: "co2_ppm",
  temperatura: "temperatura_c",
} as const satisfies Record<Magnitud, keyof PuntoHistorico>;

/** Un punto de una caja en la gráfica: el minuto (su inicio, en s) y el valor. */
export interface PuntoCaja {
  t: number;
  v: number | null;
}

/**
 * La última hora de una magnitud de una caja: los puntos del histórico entre `desde_s` y
 * `hasta_s`, en orden, con su valor (o `null` si ese minuto no lo midió).
 */
export function serieUltimaHora(puntos: readonly PuntoHistorico[], magnitud: Magnitud, desde_s: number, hasta_s: number): PuntoCaja[] {
  const campo = CAMPO_MAGNITUD[magnitud];
  return puntos
    .filter((p) => p.t >= desde_s && p.t <= hasta_s)
    .map((p) => ({ t: p.t, v: typeof p[campo] === "number" && Number.isFinite(p[campo]) ? (p[campo] as number) : null }))
    .sort((a, b) => a.t - b.t);
}

/** Los minutos con algún valor en alguna de las series, en orden: las filas de la tabla y los puntos de la lectura. */
export function minutosConDato(series: readonly (readonly PuntoCaja[])[]): number[] {
  return [...new Set(series.flatMap((s) => s.filter((p) => p.v !== null).map((p) => p.t)))].sort((a, b) => a - b);
}
