// Lógica del refresco automático de las páginas (src/app/componentes/auto-refresco.tsx),
// aparte para poder probarla sin navegador.

import { formatearMs } from "./fechas";

/** Intervalos seguidos sin datos nuevos a partir de los cuales se avisa. */
export const INTERVALOS_SIN_RESPUESTA = 3;

export type EstadoRefresco = "activo" | "pausado" | "sin-respuesta";

export interface EntradaEspera {
  /** Cada cuántos segundos se pide la página. */
  segundos: number;
  /**
   * Hora del navegador (ms) desde la que se esperan datos nuevos: cuando llegaron los
   * últimos, o cuando se reanudó o se volvió a la pestaña. Se mide con el reloj del
   * navegador para no depender de que el del servidor vaya en hora con él.
   */
  esperandoDesde_ms: number;
  /** Hora actual del navegador (ms). */
  ahora_ms: number;
}

/** Si han pasado más de `INTERVALOS_SIN_RESPUESTA` intervalos sin datos nuevos. */
export function sinRespuesta(e: EntradaEspera): boolean {
  return e.ahora_ms - e.esperandoDesde_ms > INTERVALOS_SIN_RESPUESTA * intervaloMs(e.segundos);
}

/** El intervalo real entre peticiones: docs/api.md pide no bajar de 5 s. */
export function intervaloMs(segundos: number): number {
  return Math.max(5, segundos) * 1000;
}

export interface EntradaRefresco {
  segundos: number;
  pausado: boolean;
  /** Resultado de `sinRespuesta` para los datos que se ven. */
  sinRespuesta: boolean;
  /** Hora (ms) de los datos que se ven: la de la instantánea del servidor. */
  datos_ms: number;
  /** Zona en la que se escribe la hora (la de SETOPS_TZ, la misma que el resto de la página). */
  zona: string;
  /**
   * «vivo» si la página se pide al llegar un aviso del servidor (src/lib/en-vivo.ts);
   * «periodico» (o sin dar) si se pide cada `segundos`.
   */
  modo?: "vivo" | "periodico";
  /** Cada cuántos segundos entran las lecturas nuevas, si se agrupan (`segundosDeLecturas`). */
  segundosLecturas?: number;
}

/** Con más cajas que estas a la vista, las lecturas nuevas se agrupan. */
export const CAJAS_LECTURAS_AGRUPADAS = 8;
/** Cada cuántos segundos entran entonces. */
export const SEGUNDOS_LECTURAS_AGRUPADAS = 30;

/**
 * Cada cuántos segundos se vuelve a pedir una página con todas las cajas solo porque hay
 * lecturas nuevas. Con muchas siempre las hay de alguna, y cada petición regenera la página
 * entera: se juntan. Lo demás (una alerta, una caja que se cae, una tarea) sigue entrando a
 * los `segundos` de siempre (src/lib/en-vivo.ts, `minimoEntreRefrescos`).
 */
export function segundosDeLecturas(cajas: number, segundos: number): number {
  return cajas > CAJAS_LECTURAS_AGRUPADAS ? Math.max(segundos, SEGUNDOS_LECTURAS_AGRUPADAS) : segundos;
}

export interface SalidaRefresco {
  estado: EstadoRefresco;
  texto: string;
}

/** «14:05:09» en la zona dada. */
export function horaDe(ms: number, zona: string): string {
  return formatearMs(ms, "horaSegundos", zona);
}

/**
 * Qué dice el indicador de refresco, siempre con la hora de los datos del servidor y no
 * la del navegador: en pausa, de qué hora son los datos que se ven; sin respuesta, desde
 * cuándo no llegan; y si no, que está al día y en qué modo: «En vivo» (se pide la página
 * cuando el servidor avisa de algo nuevo) o «cada 5 s» (la vuelta atrás, sin avisos).
 */
export function estadoRefresco(e: EntradaRefresco): SalidaRefresco {
  const hora = horaDe(e.datos_ms, e.zona);
  if (e.pausado) return { estado: "pausado", texto: `Actualización en pausa · datos de las ${hora}` };
  if (e.sinRespuesta) return { estado: "sin-respuesta", texto: `Sin respuesta de la web desde las ${hora}` };
  const lecturas = e.segundosLecturas ?? e.segundos;
  if (e.modo === "vivo") {
    const agrupadas = lecturas > e.segundos ? ` (lecturas cada ${lecturas} s)` : "";
    return { estado: "activo", texto: `En vivo${agrupadas} · datos de las ${hora}` };
  }
  return { estado: "activo", texto: `Se actualiza cada ${lecturas} s · datos de las ${hora}` };
}
