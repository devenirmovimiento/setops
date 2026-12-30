// El tiempo dentro y fuera de un rango (src/lib/tiempo-en-rango.ts) de lo que ha medido una caja en
// un periodo, sin saber de cultivos. Con las lecturas por minuto y, donde la retención ya las ha
// borrado, con los resúmenes por hora (`aproximado`), igual que src/lib/estadisticas.ts.
//
// Un periodo se mide por semanas, y las que acabaron hace más de dos días se recuerdan en memoria:
// ya no cambian (el historial de la placa solo rellena las últimas 24 h) y así un cultivo de un año
// no recorre medio millón de lecturas cada vez que se mira.

import type { DatabaseSync } from "node:sqlite";
import { db as dbCompartida } from "./db";
import { sqlVpd } from "./estadisticas";
import { HORA_S, inicioHora, primeraLecturaGuardada } from "./historico";
import type { MagnitudLimite } from "./limites-especie";
import { REGISTRO_MAGNITUDES } from "./magnitudes";
import {
  episodiosFuera,
  juntarTiempos,
  tiempoEnRango,
  unirEpisodios,
  type EpisodioFuera,
  type LimitesRango,
  type MuestraEnTiempo,
  type TiempoEnRango,
} from "./tiempo-en-rango";

const MINUTO_S = 60;
const SEMANA_S = 7 * 86_400;
/** Lo que acabó hace más de esto ya no cambia. */
const ASENTADO_S = 2 * 86_400;
/** Trozos que se recuerdan como mucho. */
const MAXIMO_RECORDADO = 20_000;

/** Lo que vale una magnitud en una fila de `lecturas`. El VPD se redondea para agrupar los minutos iguales. */
function sqlValor(m: MagnitudLimite): string {
  return m === "vpd" ? `ROUND(${sqlVpd("temperatura_c", "humedad_pct")}, 3)` : REGISTRO_MAGNITUDES[m].columna;
}

/** Lo mismo en una de `lecturas_hora`. Del VPD solo hay la media, sacada de las de temperatura y humedad. */
function sqlHora(m: MagnitudLimite): string {
  if (m === "vpd") {
    const vpd = sqlVpd("temperatura_c_media", "humedad_pct_media");
    return `${vpd} AS valor, ${vpd} AS min, ${vpd} AS max, MIN(temperatura_c_n, humedad_pct_n) AS n`;
  }
  const c = REGISTRO_MAGNITUDES[m].columna;
  return `${c}_media AS valor, ${c}_min AS min, ${c}_max AS max, ${c}_n AS n`;
}

/** Las horas resumidas del trozo de `[desde, hasta)` del que ya no quedan lecturas por minuto. */
function muestrasPorHora(estacionId: number, m: MagnitudLimite, desde: number, hasta: number, db: DatabaseSync): MuestraEnTiempo[] {
  const primera = primeraLecturaGuardada(estacionId, db);
  const tope = primera === null ? hasta : Math.min(hasta, inicioHora(primera));
  if (tope <= desde) return [];
  const filas = db
    .prepare(`SELECT hora, ${sqlHora(m)} FROM lecturas_hora WHERE estacion_id = ? AND hora >= ? AND hora < ? ORDER BY hora`)
    .all(estacionId, inicioHora(desde), tope) as { hora: number; valor: number | null; min: number; max: number; n: number }[];
  return filas.flatMap((f) => {
    if (f.valor === null || f.n <= 0) return [];
    const [a, b] = [Math.max(desde, f.hora), Math.min(tope, f.hora + HORA_S)];
    // En los bordes, la parte de la hora que cae en el periodo.
    const dura_s = (Math.min(HORA_S, f.n * MINUTO_S) * (b - a)) / HORA_S;
    return [{ desde_s: a, hasta_s: b, valor: f.valor, min: f.min, max: f.max, dura_s }];
  });
}

const recordado = new WeakMap<DatabaseSync, Map<string, unknown>>();

/** Parte el periodo por semanas y mide cada una, recordando las asentadas. */
function porSemanas<T>(clave: string, desde: number, hasta: number, ahora_s: number, db: DatabaseSync, medir: (d: number, h: number) => T): T[] {
  let memoria = recordado.get(db);
  if (!memoria) recordado.set(db, (memoria = new Map()));
  const partes: T[] = [];
  for (let d = desde; d < hasta; ) {
    const h = Math.min(hasta, (Math.floor(d / SEMANA_S) + 1) * SEMANA_S);
    const suya = `${clave}|${d}|${h}`;
    let parte = memoria.get(suya) as T | undefined;
    if (parte === undefined) {
      parte = medir(d, h);
      if (h <= ahora_s - ASENTADO_S) {
        if (memoria.size >= MAXIMO_RECORDADO) memoria.clear();
        memoria.set(suya, parte);
      }
    }
    partes.push(parte);
    d = h;
  }
  return partes;
}

/** Olvida lo recordado: al restablecer el histórico (src/lib/restablecer.ts). */
export function olvidarTiempoEnRango(db: DatabaseSync = dbCompartida()): void {
  recordado.delete(db);
}

/** Cuánto estuvo una caja dentro, fuera y sin datos de unos límites en `[desde_s, hasta_s)`; `null` si el periodo está vacío. */
export function medirRango(
  estacionId: number,
  magnitud: MagnitudLimite,
  limites: LimitesRango,
  desde_s: number,
  hasta_s: number,
  ahora_s: number,
  db: DatabaseSync = dbCompartida(),
): TiempoEnRango | null {
  const clave = `t|${estacionId}|${magnitud}|${limites.min}|${limites.max}`;
  return juntarTiempos(
    porSemanas(clave, Math.floor(desde_s), Math.floor(hasta_s), ahora_s, db, (desde, hasta) => {
      // Los minutos con el mismo valor, juntos: para sumar da igual el orden.
      const minutos = db
        .prepare(
          `SELECT valor, COUNT(*) * ${MINUTO_S} AS dura_s FROM (SELECT ${sqlValor(magnitud)} AS valor FROM lecturas WHERE estacion_id = ? AND ts >= ? AND ts < ?)
            WHERE valor IS NOT NULL GROUP BY valor`,
        )
        .all(estacionId, desde, hasta) as unknown as { valor: number; dura_s: number }[];
      return tiempoEnRango([...minutos, ...muestrasPorHora(estacionId, magnitud, desde, hasta, db)], limites, hasta - desde);
    }),
  );
}

/** Los episodios de una caja fuera de unos límites en `[desde_s, hasta_s)`, por orden. */
export function episodiosDeRango(
  estacionId: number,
  magnitud: MagnitudLimite,
  limites: LimitesRango,
  desde_s: number,
  hasta_s: number,
  ahora_s: number,
  db: DatabaseSync = dbCompartida(),
): EpisodioFuera[] {
  const clave = `e|${estacionId}|${magnitud}|${limites.min}|${limites.max}`;
  const partes = porSemanas(clave, Math.floor(desde_s), Math.floor(hasta_s), ahora_s, db, (desde, hasta) => {
    const filas = db
      .prepare(
        `SELECT ts, valor FROM (SELECT ts, ${sqlValor(magnitud)} AS valor FROM lecturas WHERE estacion_id = :e AND ts >= :desde AND ts < :hasta)
          WHERE valor < :min OR valor > :max ORDER BY ts`,
      )
      .all({ e: estacionId, desde, hasta, min: limites.min, max: limites.max }) as { ts: number; valor: number }[];
    const minutos = filas.map((f): MuestraEnTiempo => {
      const minuto = Math.floor(f.ts / MINUTO_S) * MINUTO_S;
      return { desde_s: Math.max(desde, minuto), hasta_s: Math.min(hasta, minuto + MINUTO_S), valor: f.valor, dura_s: MINUTO_S };
    });
    return episodiosFuera([...muestrasPorHora(estacionId, magnitud, desde, hasta, db), ...minutos], limites);
  });
  return unirEpisodios(partes.flat());
}
