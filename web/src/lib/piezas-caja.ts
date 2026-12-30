// Qué lleva una caja, para las vistas: desde el firmware 0.31.0 (capacidad `piezas_ausentes`)
// una caja puede declararse sin atomizadores, sin ventilador, sin calentador o sin sensor de
// CO₂ (un propagador de esquejes, una bandeja de brotes). Lo dice su `GET /api/estado`
// (`actuadores.<id>.instalado` y `sensores.scd40.instalado`): de ahí sale, sin mirar las
// capacidades ni la composición, qué partes de la interfaz tienen sentido para esa caja.
//
// Sin React ni base de datos: vale en el servidor y en el navegador.

import { salidasDe } from "./api-estacion/salidas";
import type { EstadoEstacion, FuncionSalida } from "./api-estacion/tipos";
import { llevaMagnitud, type ClaveMagnitud } from "./magnitudes";

/** Lo que una caja lleva de cada cosa que regula el clima. */
export interface PiezasCaja {
  /** Algo que nebuliza: un atomizador de siempre o una salida añadida de `humedad`, instalado. */
  atomizadores: boolean;
  /** Algo que renueva el aire: el ventilador de siempre o una salida añadida de `extraccion`. */
  ventilador: boolean;
  /** Algo que calienta: el calentador de siempre o una salida añadida de `calor`. */
  calentador: boolean;
  /** El sensor de CO₂ (SCD40). */
  co2: boolean;
  /** Las sondas del agua, de pH y de conductividad: al revés que lo demás, no vienen de serie. */
  ph: boolean;
  ec: boolean;
}

/** Una caja con todo lo de serie: lo que se supone mientras no se sabe otra cosa. */
export const PIEZAS_COMPLETAS: PiezasCaja = { atomizadores: true, ventilador: true, calentador: true, co2: true, ph: false, ec: false };

/** Lo mínimo del estado que mira `piezasDeLaCaja`; tolera que falte cualquier parte. */
export type EstadoConPiezas = {
  actuadores?: Partial<Record<string, Pick<EstadoEstacion["actuadores"][string], "instalado" | "funcion">>> | null;
  sensores?: { scd40?: { instalado?: boolean } | null; ph?: object | null; ec?: object | null } | null;
};

/**
 * Qué lleva la caja según su último `GET /api/estado`.
 *
 * - `atomizadores`, `ventilador` y `calentador` cuentan las cuatro salidas de siempre **y las
 *   añadidas de la misma función** (`humedad`, `extraccion` y `calor`): una caja sin
 *   atomizadores de siempre pero con un atomizador añadido instalado sí tiene niebla.
 * - `co2` es `false` solo si el estado dice `sensores.scd40.instalado: false`. Un SCD40 que
 *   falla sigue instalado: eso es un fallo, no una caja sin sensor.
 * - `ph` y `ec`, las sondas del agua que la placa ha encontrado; sin saberlo, `false`.
 * - Sin estado (`null`, la caja no ha respondido nunca) o con campos que faltan (un firmware
 *   anterior no manda `sensores.scd40.instalado`; un actuador que no viene), **todo lo de serie, `true`**,
 *   como hasta ahora: solo se oculta lo que la caja ha dicho que no lleva.
 */
export function piezasDeLaCaja(estado: EstadoConPiezas | null | undefined): PiezasCaja {
  if (!estado) return { ...PIEZAS_COMPLETAS };
  const salidas = salidasDe(estado.actuadores ? { actuadores: estado.actuadores as EstadoEstacion["actuadores"] } : null);
  const hay = (funcion: FuncionSalida) => salidas.some((s) => s.funcion === funcion && s.instalada);
  return {
    atomizadores: hay("humedad"),
    ventilador: hay("extraccion"),
    calentador: hay("calor"),
    co2: estado.sensores?.scd40?.instalado !== false,
    ph: Boolean(estado.sensores?.ph),
    ec: Boolean(estado.sensores?.ec),
  };
}

/** Lo mínimo de una foto de composición (`Foto`, src/lib/composicion.ts) que mira `piezasDeFoto`. */
export type FotoConPiezas = Record<string, Record<string, string | number | boolean | null> | undefined>;

/**
 * Qué lleva la caja según la última composición que la web le vio (`fotoVista`,
 * src/lib/composicion.ts): lo que se usa cuando no hay estado en memoria (la web acaba de
 * arrancar y la caja no responde). Mismas reglas que `piezasDeLaCaja`: cuentan las salidas
 * añadidas de la misma función, y sin foto (o con una que no dice nada de una pieza), `true`.
 */
export function piezasDeFoto(foto: FotoConPiezas | null | undefined): PiezasCaja {
  if (!foto) return { ...PIEZAS_COMPLETAS };
  return piezasDeLaCaja({ actuadores: actuadoresDeFoto(foto), sensores: { scd40: { instalado: foto.scd40?.instalado !== false } } });
}

/** Las salidas de una foto, con la forma en la que las dice el estado. */
function actuadoresDeFoto(foto: FotoConPiezas): NonNullable<EstadoConPiezas["actuadores"]> {
  const actuadores: NonNullable<EstadoConPiezas["actuadores"]> = {};
  for (const [id, f] of Object.entries(foto)) {
    if (!f || typeof f.instalada !== "boolean") continue;
    actuadores[id] = { instalado: f.instalada, ...(typeof f.funcion === "string" ? { funcion: f.funcion as FuncionSalida } : {}) };
  }
  return actuadores;
}

/**
 * Si la caja lleva alguna salida de luz montada, por su estado o, sin él, por su última foto.
 * No está en `PiezasCaja` porque la regla es la contraria: la luz no viene de serie, así que lo
 * que no se ve no está. `null`: no se sabe nada de la caja.
 */
export function llevaLuz(estado: EstadoConPiezas | null | undefined, foto?: FotoConPiezas | null): boolean | null {
  return funcionesMontadas(estado, foto)?.has("luz") ?? null;
}

/** Las funciones de las salidas que la caja lleva montadas, por su estado o, sin él, por su última foto; `null` si no se sabe nada. */
export function funcionesMontadas(estado: EstadoConPiezas | null | undefined, foto?: FotoConPiezas | null): Set<FuncionSalida> | null {
  const actuadores = estado?.actuadores ?? (foto ? actuadoresDeFoto(foto) : null);
  if (!actuadores || Object.keys(actuadores).length === 0) return null;
  const salidas = salidasDe({ actuadores: actuadores as EstadoEstacion["actuadores"] });
  return new Set(salidas.flatMap((s) => (s.instalada && s.funcion !== null ? [s.funcion] : [])));
}

/** Si la caja lleva sensor de CO₂ según su estado: el atajo de `piezasDeLaCaja(estado).co2`. */
export function llevaCo2(estado: EstadoConPiezas | null | undefined): boolean {
  return estado?.sensores?.scd40?.instalado !== false;
}

/**
 * Las medidas que tienen sentido en una caja: todas, menos las de un sensor que no lleva (el
 * CO₂ sin SCD40). Para las tarjetas, el inicio y la pared (`MEDIDAS_TARJETA`).
 */
export function medidasDeLaCaja<M extends { magnitud: ClaveMagnitud }>(medidas: readonly M[], estado: EstadoConPiezas | null | undefined): M[] {
  return medidas.filter((m) => llevaMagnitud(estado, m.magnitud));
}
