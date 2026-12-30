// Qué lleva una estación, para lo que se calcula en el servidor sin tener su estado a mano
// (el histórico, la salud de los sensores, los informes): el último estado que el recolector
// tiene en memoria y, si no hay ninguno (la web acaba de arrancar y la caja no responde), la
// última composición que la web le vio. Sin ninguno de los dos, una caja con todo, como hasta
// el firmware 0.31.0. La regla está en src/lib/piezas-caja.ts.

import type { DatabaseSync } from "node:sqlite";
import { fotoVista, fotosVistas } from "./composicion";
import { db as dbCompartida } from "./db";
import type { EquipoClima } from "./encaje";
import { PIEZAS_COMPLETAS, funcionesMontadas, llevaLuz, piezasDeFoto, piezasDeLaCaja, type PiezasCaja } from "./piezas-caja";
import { recolector } from "./recolector";

/**
 * Las sondas del agua no salen en la composición: sin estado, las que medían en la última hora
 * guardada de la caja.
 */
function sondasAguaMedidas(estacionId: number, db: DatabaseSync): Pick<PiezasCaja, "ph" | "ec"> {
  const f = db
    .prepare("SELECT MAX(ph IS NOT NULL) AS ph, MAX(ec_us_cm IS NOT NULL) AS ec FROM (SELECT ph, ec_us_cm FROM lecturas WHERE estacion_id = ? ORDER BY ts DESC LIMIT 60)")
    .get(estacionId) as { ph: number | null; ec: number | null };
  return { ph: f.ph === 1, ec: f.ec === 1 };
}

/** Qué lleva la estación: por su estado en memoria y, si no lo hay, por su composición vista. */
export function piezasDeEstacion(estacionId: number, db: DatabaseSync = dbCompartida()): PiezasCaja {
  const estado = recolector().vivo(estacionId)?.estado;
  if (estado) return piezasDeLaCaja(estado);
  try {
    return { ...piezasDeFoto(fotoVista(estacionId, db)), ...sondasAguaMedidas(estacionId, db) };
  } catch {
    return { ...PIEZAS_COMPLETAS };
  }
}

/** Si la estación lleva salida de luz (`llevaLuz`); `null` si no se sabe. */
export function luzDeEstacion(estacionId: number, db: DatabaseSync = dbCompartida()): boolean | null {
  const estado = recolector().vivo(estacionId)?.estado;
  if (estado) return llevaLuz(estado);
  try {
    return llevaLuz(null, fotoVista(estacionId, db));
  } catch {
    return null;
  }
}

/** De esas estaciones, las que se sabe que llevan luz: lee la base solo por las que no tienen estado en memoria. */
export function estacionesConLuz(estacionIds: readonly number[], db: DatabaseSync = dbCompartida()): Set<number> {
  const r = recolector();
  const sinEstado = estacionIds.filter((id) => !r.vivo(id)?.estado);
  let fotos: ReturnType<typeof fotosVistas> = new Map();
  try {
    fotos = fotosVistas(sinEstado, db);
  } catch {
    // Sin poder leerlas, como si no se hubieran visto.
  }
  return new Set(estacionIds.filter((id) => llevaLuz(r.vivo(id)?.estado, fotos.get(id)) === true));
}

/** `piezasDeEstacion` de varias estaciones: lee la base solo por las que no tienen estado en memoria. */
export function piezasDeEstaciones(estacionIds: readonly number[], db: DatabaseSync = dbCompartida()): Map<number, PiezasCaja> {
  const r = recolector();
  const piezas = new Map<number, PiezasCaja>();
  const sinEstado: number[] = [];
  for (const id of estacionIds) {
    const estado = r.vivo(id)?.estado;
    if (estado) piezas.set(id, piezasDeLaCaja(estado));
    else sinEstado.push(id);
  }
  let fotos: ReturnType<typeof fotosVistas> = new Map();
  try {
    fotos = fotosVistas(sinEstado, db);
  } catch {
    // Sin poder leerlas, como si no se hubieran visto: una caja con todo.
  }
  for (const id of sinEstado) piezas.set(id, { ...piezasDeFoto(fotos.get(id) ?? null), ...sondasAguaMedidas(id, db) });
  return piezas;
}

/** Lo que lleva cada estación para mover el clima, también el frío y el secado, que no vienen de serie: una consulta como mucho. */
export function equiposDeClima(estacionIds: readonly number[], db: DatabaseSync = dbCompartida()): Map<number, EquipoClima> {
  const r = recolector();
  const sinEstado = estacionIds.filter((id) => !r.vivo(id)?.estado);
  let fotos: ReturnType<typeof fotosVistas> = new Map();
  try {
    fotos = fotosVistas(sinEstado, db);
  } catch {
    // Sin poder leerlas, no se sabe.
  }
  return new Map(
    estacionIds.map((id) => {
      const estado = r.vivo(id)?.estado;
      const foto = fotos.get(id);
      const montadas = funcionesMontadas(estado, foto);
      const lleva = (f: string) => montadas?.has(f) ?? null;
      const sensorCo2 = estado ? piezasDeLaCaja(estado).co2 : foto ? piezasDeFoto(foto).co2 : null;
      return [id, { calor: lleva("calor"), frio: lleva("frio"), humedad: lleva("humedad"), secado: lleva("secado"), extraccion: lleva("extraccion"), sensorCo2 }];
    }),
  );
}
