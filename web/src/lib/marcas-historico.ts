// Marcas verticales de las gráficas del «Histórico» de una caja: los cambios de fase, las
// cosechas y las incidencias del diario de los cultivos que estaban en ella, y las alertas
// que saltaron en el periodo. Con tope, como en el explorador de gráficas.

import type { DatabaseSync } from "node:sqlite";
import { marcasCultivo, recortarTexto } from "./cultivos";
import { db as dbCompartida } from "./db";
import { MARCAS_MAXIMAS, acotarMarcas } from "./explorador";
import type { MarcaGrafica } from "./grafica";

/** Una marca del Histórico: las de la gráfica salvo los reinicios de la placa. */
export type MarcaHistorico = MarcaGrafica & { tipo: Exclude<MarcaGrafica["tipo"], "reinicio"> };

/** Letras que como mucho lleva el título de una alerta en su marca. */
const LETRAS_ALERTA = 160;

/**
 * Las marcas del periodo `[desde_s, hasta_s]` (incluidos) de la caja, ordenadas por tiempo:
 * fases, cosechas e incidencias del diario (solo de los cultivos que estaban en la caja en
 * ese momento, sin las de la papelera) y alertas activadas en él. Si pasan de `maximo`, se
 * quedan las más importantes (`acotarMarcas`) y `omitidas` dice cuántas no se dibujan.
 */
export function marcasHistorico(
  estacionId: number,
  desde_s: number,
  hasta_s: number,
  db: DatabaseSync = dbCompartida(),
  maximo = MARCAS_MAXIMAS,
): { marcas: MarcaHistorico[]; omitidas: number } {
  const diario = marcasCultivo(estacionId, desde_s, hasta_s, db, ["fase", "cosecha", "incidencia"]);
  const alertas = (
    db
      .prepare(
        "SELECT titulo, gravedad, activada_en FROM alertas WHERE estacion_id = ? AND activada_en BETWEEN ? AND ? ORDER BY activada_en, id",
      )
      .all(estacionId, desde_s, hasta_s) as { titulo: string; gravedad: string; activada_en: number }[]
  ).map(
    (a): MarcaHistorico => ({
      t: Number(a.activada_en),
      tipo: "alerta",
      etiqueta: recortarTexto(`Alerta${a.gravedad === "grave" ? " grave" : ""}: ${a.titulo}`, LETRAS_ALERTA),
    }),
  );
  return acotarMarcas<MarcaHistorico>([...diario, ...alertas], maximo);
}

