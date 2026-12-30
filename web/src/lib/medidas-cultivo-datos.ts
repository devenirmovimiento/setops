// Las medidas del cultivo que hay en la base (tipo «medida» de `anotaciones`, sin las de la
// papelera). Lo que no toca la base, en src/lib/medidas-cultivo.ts.

import type { DatabaseSync } from "node:sqlite";
import { db as dbCompartida } from "./db";
import { claveSerie, claveTexto, esClaveMedida, seriesDeMedidas, type MedidaApuntada, type SerieMedida } from "./medidas-cultivo";

const COLUMNAS = "id, ts, medida, valor, unidad_medida, ejemplar";
const VIVAS = "tipo = 'medida' AND borrada_en IS NULL";

/** Las medidas de un cultivo, de la más antigua a la más reciente. */
export function medidasDeCultivo(cultivoId: number, db: DatabaseSync = dbCompartida()): MedidaApuntada[] {
  const filas = db.prepare(`SELECT ${COLUMNAS} FROM anotaciones WHERE cultivo_id = ? AND ${VIVAS} ORDER BY ts, id`).all(cultivoId) as unknown as MedidaApuntada[];
  // Objetos corrientes: los de SQLite no tienen prototipo y React no los pasa a los formularios.
  return filas.map((f) => ({ ...f }));
}

/** Las series de un cultivo, listas para dibujar. */
export function seriesDeCultivo(cultivoId: number, db: DatabaseSync = dbCompartida()): SerieMedida[] {
  return seriesDeMedidas(medidasDeCultivo(cultivoId, db));
}

export function tieneMedidas(cultivoId: number, db: DatabaseSync = dbCompartida()): boolean {
  return db.prepare(`SELECT 1 FROM anotaciones WHERE cultivo_id = ? AND ${VIVAS} LIMIT 1`).get(cultivoId) !== undefined;
}

/**
 * La última de cada cosa que se mide en un cultivo (medida y ejemplar), la más reciente primero:
 * de ahí salen lo ya puesto en el formulario y sus atajos.
 */
export function ultimasMedidas(cultivoId: number, db: DatabaseSync = dbCompartida()): MedidaApuntada[] {
  const vistas = new Set<string>();
  return medidasDeCultivo(cultivoId, db)
    .reverse()
    .filter((m) => {
      const k = `${claveTexto(m.medida)}|${claveTexto(m.ejemplar ?? "")}`;
      return vistas.has(k) ? false : (vistas.add(k), true);
    });
}

/** Los nombres propios ya usados en cualquier cultivo, por orden alfabético, para proponerlos. */
export function medidasPropias(db: DatabaseSync = dbCompartida()): string[] {
  const filas = db.prepare(`SELECT DISTINCT medida FROM anotaciones WHERE ${VIVAS}`).all() as { medida: string }[];
  return filas.map((f) => f.medida).filter((m) => !esClaveMedida(m)).sort((a, b) => a.localeCompare(b, "es"));
}

/** Un nombre propio, con la grafía con la que ya se guardó («Tallo» si se escribe «tallo»). */
export function medidaYaEscrita(medida: string, db: DatabaseSync = dbCompartida()): string {
  if (esClaveMedida(medida)) return medida;
  return medidasPropias(db).find((m) => claveTexto(m) === claveTexto(medida)) ?? medida;
}

/**
 * Otros cultivos de la misma especie con alguna de esas medidas, los más recientes primero: con
 * quién compararlo (src/lib/comparar.ts).
 */
export function mismaEspecieConMedidas(
  cultivo: { id: number; especie: string },
  claves: readonly string[],
  limite: number,
  db: DatabaseSync = dbCompartida(),
): number[] {
  const especie = claveTexto(cultivo.especie);
  if (!especie) return [];
  const filas = db
    .prepare(
      `SELECT DISTINCT c.id, c.especie, a.medida, a.unidad_medida, c.inicio FROM cultivos c JOIN anotaciones a ON a.cultivo_id = c.id
        WHERE c.id <> ? AND a.tipo = 'medida' AND a.borrada_en IS NULL ORDER BY c.inicio DESC, c.id DESC`,
    )
    .all(cultivo.id) as { id: number; especie: string; medida: string; unidad_medida: string | null }[];
  const ids = filas.filter((f) => claveTexto(f.especie) === especie && claves.includes(claveSerie(f.medida, f.unidad_medida))).map((f) => Number(f.id));
  return [...new Set(ids)].slice(0, limite);
}
