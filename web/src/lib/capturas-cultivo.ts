// Las fotos automáticas de la cámara de una caja (tabla `capturas`) vistas desde un cultivo: son
// suyas las de cada caja mientras estuvo en ella (sus `estancias`). Solo la base, sin archivos
// ni red: lo usan las páginas, el planificador (src/lib/capturas.ts), los timelapses y
// src/lib/cultivos.ts, al cerrar o borrar un cultivo.

import type { DatabaseSync } from "node:sqlite";
import { db as dbCompartida } from "./db";
import { ALTO_POR_DEFECTO, FPS_POR_DEFECTO, MIN_FOTOS_TIMELAPSE } from "./timelapse-opciones";

export interface Captura {
  id: number;
  estacion_id: number;
  ts: number;
  ancho: number;
  alto: number;
  bytes: number;
}

const DEL_CULTIVO = `EXISTS (SELECT 1 FROM estancias s WHERE s.cultivo_id = ? AND s.estacion_id = c.estacion_id
  AND c.ts >= s.desde AND (s.hasta IS NULL OR c.ts <= s.hasta))`;

/** Todas las del cultivo, de la más antigua a la más reciente. */
export function capturasDeCultivo(cultivoId: number, db: DatabaseSync = dbCompartida()): Captura[] {
  return db.prepare(`SELECT c.* FROM capturas c WHERE ${DEL_CULTIVO} ORDER BY c.ts, c.id`).all(cultivoId) as unknown as Captura[];
}

export interface ResumenCapturas {
  fotos: number;
  bytes: number;
  primera: number | null;
  ultima: number | null;
}

export function resumenDeCultivo(cultivoId: number, db: DatabaseSync = dbCompartida()): ResumenCapturas {
  return db
    .prepare(
      `SELECT COUNT(*) AS fotos, COALESCE(SUM(c.bytes), 0) AS bytes, MIN(c.ts) AS primera, MAX(c.ts) AS ultima FROM capturas c WHERE ${DEL_CULTIVO}`,
    )
    .get(cultivoId) as unknown as ResumenCapturas;
}

export function resumenDeEstacion(estacionId: number, db: DatabaseSync = dbCompartida()): ResumenCapturas {
  return db
    .prepare(
      `SELECT COUNT(*) AS fotos, COALESCE(SUM(bytes), 0) AS bytes, MIN(ts) AS primera, MAX(ts) AS ultima FROM capturas WHERE estacion_id = ?`,
    )
    .get(estacionId) as unknown as ResumenCapturas;
}

export function buscarCaptura(id: number, db: DatabaseSync = dbCompartida()): Captura | null {
  return (db.prepare("SELECT * FROM capturas WHERE id = ?").get(id) as unknown as Captura | undefined) ?? null;
}

/**
 * Antes de borrar un cultivo: se olvidan sus fotos, salvo las que sean también de otro que
 * compartía la caja. Los archivos los borra después la limpieza de src/lib/capturas.ts.
 */
export function olvidarCapturasDe(cultivoId: number, db: DatabaseSync = dbCompartida()): number {
  const r = db
    .prepare(
      `DELETE FROM capturas AS c WHERE ${DEL_CULTIVO}
         AND NOT EXISTS (SELECT 1 FROM estancias o WHERE o.cultivo_id <> ? AND o.estacion_id = c.estacion_id
                          AND c.ts >= o.desde AND (o.hasta IS NULL OR c.ts <= o.hasta))`,
    )
    .run(cultivoId, cultivoId);
  return Number(r.changes);
}

/** Pide el timelapse de un cultivo; lo arma el planificador. Devuelve su id. */
export function encolarTimelapse(
  cultivoId: number,
  o: { fps: number; alto: number },
  db: DatabaseSync = dbCompartida(),
  ahora_s: number = Math.floor(Date.now() / 1000),
): number {
  return Number(
    db.prepare("INSERT INTO timelapses (cultivo_id, creado_en, fps, alto) VALUES (?, ?, ?, ?)").run(cultivoId, ahora_s, o.fps, o.alto)
      .lastInsertRowid,
  );
}

/** Al cerrar un cultivo con fotos bastantes, su timelapse entero, con lo de fábrica. */
export function encolarAlCerrar(cultivoId: number, db: DatabaseSync = dbCompartida()): number | null {
  if (resumenDeCultivo(cultivoId, db).fotos < MIN_FOTOS_TIMELAPSE) return null;
  return encolarTimelapse(cultivoId, { fps: FPS_POR_DEFECTO, alto: ALTO_POR_DEFECTO }, db);
}
