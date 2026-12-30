// Cálculos del panel de inicio (`/`), que es el de los cultivos en marcha: la línea de
// resumen y los próximos pasos. Separado de la página para poder probarlo.

import type { DatabaseSync } from "node:sqlite";
import { db as dbCompartida } from "./db";
import { etiquetaFase } from "./recetas";

function cuenta(n: number, singular: string, plural: string): string {
  return `${n} ${n === 1 ? singular : plural}`;
}

/** «3 cultivos en marcha en 2 cajas · 1 alerta activa · 1 plaza libre». */
export function resumenPanel(r: { cultivos: number; cajas: number; alertas: number; plazasLibres: number }): string {
  const partes = [
    r.cultivos === 0
      ? "Ningún cultivo en marcha"
      : `${cuenta(r.cultivos, "cultivo en marcha", "cultivos en marcha")} en ${cuenta(r.cajas, "caja", "cajas")}`,
    r.alertas === 0 ? "sin alertas activas" : cuenta(r.alertas, "alerta activa", "alertas activas"),
    r.plazasLibres === 0 ? "sin plazas libres" : cuenta(r.plazasLibres, "plaza libre", "plazas libres"),
  ];
  return partes.join(" · ");
}

/** Un cambio de fase pendiente de un cultivo en curso. */
export interface ProximoPaso {
  programacion: number;
  cultivo_id: number;
  cultivo: string;
  estacion_id: number;
  estacion: string;
  /**
   * Nombre de la fase a la que pasa, con la vuelta si no es la primera («Fructificación, 2.ª
   * vuelta»); si la programación no es de una receta, el del perfil.
   */
  fase: string;
  /** Segundos Unix. */
  cuando: number;
  /** El cultivo manda en su caja: el cambio aplicará su perfil. Si no, solo se anota. */
  aplica: boolean;
  /** La fase se pasa fuera de la caja: el cambio saca el cultivo y no toca las consignas. */
  fuera: boolean;
}

/** Los próximos cambios de fase programados de los cultivos en curso, del más cercano al más lejano. */
export function proximosPasos(limite = 6, db: DatabaseSync = dbCompartida()): ProximoPaso[] {
  // `aplica`: uno que está fuera de la caja vuelve con este cambio, y mandará si dentro no manda nadie.
  return (
    db
      .prepare(
        `SELECT p.id AS programacion, c.id AS cultivo_id, c.nombre AS cultivo, e.id AS estacion_id, e.nombre AS estacion,
                COALESCE(NULLIF(p.fase, ''), p.perfil_nombre) AS fase, p.vuelta, p.cuando,
                (c.manda = 1 OR (c.fuera_desde IS NOT NULL AND NOT EXISTS
                  (SELECT 1 FROM cultivos o WHERE o.estacion_id = c.estacion_id AND o.fin IS NULL AND o.manda = 1))) AS aplica,
                (p.fase IS NOT NULL AND p.fuera = 1) AS fuera
           FROM programaciones p
           JOIN cultivos c ON c.id = p.cultivo_id
           JOIN estaciones e ON e.id = c.estacion_id
          WHERE p.estado = 'pendiente' AND c.fin IS NULL
          ORDER BY p.cuando, p.id LIMIT ?`,
      )
      .all(limite) as unknown as (Omit<ProximoPaso, "aplica" | "fuera"> & { aplica: number; fuera: number; vuelta: number | null })[]
  ).map(({ vuelta, ...f }) => ({ ...f, fase: etiquetaFase(f.fase, vuelta), aplica: Number(f.aplica) === 1, fuera: Number(f.fuera) === 1 }));
}

/** Progreso de una fase con duración, de 0 a 100; `null` si no tiene fin. */
export function progresoFase(dia: number, de: number | null): number | null {
  if (de === null || de <= 0) return null;
  return Math.max(0, Math.min(100, Math.round((dia / de) * 100)));
}
