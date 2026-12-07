// Las salidas de una estación, en su orden: las cuatro de siempre (`IDS_ACTUADOR`) y, con la
// capacidad `salidas_extra`, las añadidas detrás (docs/api.md, «/api/composicion»). Lo que
// lista salidas para la persona (la prueba de salidas, el panel, la ficha de la placa, las
// integraciones) sale de aquí y no de `IDS_ACTUADOR`, que queda como «las de siempre».

import { funcionDe } from "./composicion";
import {
  IDS_ACTUADOR,
  esIdFijo,
  nombreSalida,
  type ComposicionEstacion,
  type EstadoEstacion,
  type FuncionSalida,
} from "./tipos";

export interface SalidaEstacion {
  id: string;
  /** Para la persona: «Atomizador A», «Atomizador C»… */
  nombre: string;
  /** Qué hace; `null` si la estación no lo dice y no es de las de siempre. */
  funcion: FuncionSalida | null;
  /** Una de las cuatro de siempre. */
  fija: boolean;
  /**
   * La caja la lleva: lo que diga el estado y, si no, la composición. Sin ninguno de los dos,
   * `true` (se supone montada).
   */
  instalada: boolean;
}

/**
 * Las salidas de una estación, en su orden: las cuatro de siempre primero (aunque el estado no
 * las traiga) y detrás las añadidas, en el orden de la composición y después las que solo
 * aparezcan en el estado. Lo que se sabe de cada una sale del estado (lo que hay en los pines
 * ahora) y, si falta, de la composición (lo guardado).
 */
export function salidasDe(
  estado: Pick<EstadoEstacion, "actuadores"> | null | undefined,
  composicion?: Pick<ComposicionEstacion, "salidas"> | null,
): SalidaEstacion[] {
  const ids: string[] = [...IDS_ACTUADOR];
  for (const id of Object.keys(composicion?.salidas ?? {})) if (!ids.includes(id)) ids.push(id);
  for (const id of Object.keys(estado?.actuadores ?? {})) if (!ids.includes(id)) ids.push(id);
  return ids.map((id) => {
    const a = estado?.actuadores[id];
    const c = composicion?.salidas[id];
    return {
      id,
      nombre: nombreSalida(id),
      funcion: funcionDe(id, a?.funcion ?? c?.funcion),
      fija: esIdFijo(id),
      instalada: a?.instalado ?? c?.instalada ?? true,
    };
  });
}

/** Solo las que la caja lleva. */
export function salidasInstaladas(
  estado: Pick<EstadoEstacion, "actuadores"> | null | undefined,
  composicion?: Pick<ComposicionEstacion, "salidas"> | null,
): SalidaEstacion[] {
  return salidasDe(estado, composicion).filter((s) => s.instalada);
}

/** Las añadidas (no las de siempre). */
export function salidasAnadidas(
  estado: Pick<EstadoEstacion, "actuadores"> | null | undefined,
  composicion?: Pick<ComposicionEstacion, "salidas"> | null,
): SalidaEstacion[] {
  return salidasDe(estado, composicion).filter((s) => !s.fija);
}

/**
 * Las salidas con algún minuto con dato en unas estadísticas (`EstadisticasIntervalo`): las de
 * siempre en su orden y detrás las añadidas.
 */
export function salidasConDato(e: { actuadores: Partial<Record<string, { minutos: number }>> }): string[] {
  const extras = Object.keys(e.actuadores).filter((id) => !esIdFijo(id));
  return [...IDS_ACTUADOR, ...extras].filter((id) => (e.actuadores[id]?.minutos ?? 0) > 0);
}
