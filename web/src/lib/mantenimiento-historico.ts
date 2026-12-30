// Mantenimiento del histórico, en segundo plano dentro del servidor:
//
// - Relleno de `lecturas_hora` al arrancar: resume las horas cerradas que aún no lo
//   estaban (la base de antes de esta tabla, o lo que se guardó justo antes de apagar la
//   web). Va por lotes de un día con una pausa entre lote y lote, para no bloquear el
//   servidor aunque haya un año de lecturas.
// - Retención opcional (`SETOPS_RETENCION_DIAS`): una vez al día borra las filas por minuto
//   más antiguas que esos días, en tandas pequeñas y solo de horas ya resumidas. Igual la
//   actividad por minuto de las salidas añadidas (`actividad_salidas`), solo de las horas
//   resumidas en `actividad_salidas_hora`. Los agregados horarios no se borran nunca (salvo
//   con la estación).
// - Actividad del micelio (src/lib/micelio-datos.ts): en cada pasada, y antes de que la
//   retención borre nada, se calculan las horas de `micelio_hora` que falten (al principio,
//   todo el histórico hacia atrás), por lotes como el relleno.
// - Papelera (src/lib/papelera.ts): en esa misma pasada diaria se borra de verdad lo que
//   lleva en ella más de 30 días. No depende de `SETOPS_RETENCION_DIAS`.

import type { DatabaseSync } from "node:sqlite";
import { db as dbCompartida } from "./db";
import { enSegundoPlano } from "./db/segundo-plano";
import { HORA_S, agregarHoras, inicioHora } from "./historico";
import { rellenarMicelio } from "./micelio-datos";
import { purgarPapelera, type Purga } from "./papelera";

/** Horas que resume cada lote del relleno. */
export const HORAS_POR_LOTE = 24;
/** Filas por minuto que borra cada tanda de la retención. */
export const FILAS_POR_TANDA = 500;
/** Cada cuánto se aplica la retención. */
export const PERIODO_RETENCION_MS = 24 * 3_600_000;

export interface OpcionesMantenimiento {
  db?: DatabaseSync;
  /** Reloj en ms, para tests. */
  ahora?: () => number;
  /** Lo que se espera entre lote y lote (por defecto, ceder el turno al bucle de eventos). */
  pausa?: () => Promise<void>;
  horasPorLote?: number;
  filasPorTanda?: number;
}

const cederTurno = () => new Promise<void>((r) => setImmediate(r));

function opciones(o: OpcionesMantenimiento) {
  return {
    db: o.db ?? dbCompartida(),
    ahora: o.ahora ?? Date.now,
    pausa: o.pausa ?? cederTurno,
    horasPorLote: o.horasPorLote ?? HORAS_POR_LOTE,
    filasPorTanda: o.filasPorTanda ?? FILAS_POR_TANDA,
  };
}

/**
 * Días de `SETOPS_RETENCION_DIAS`: `null` si no está definida o está vacía (no se borra
 * nada). Un valor que no es un número entero de días mayor que cero es un error.
 */
export function leerRetencion(env: Record<string, string | undefined> = process.env): number | null {
  const texto = env.SETOPS_RETENCION_DIAS?.trim();
  if (!texto) return null;
  if (!/^\d+$/.test(texto) || Number(texto) < 1) {
    throw new Error(`SETOPS_RETENCION_DIAS no vale («${texto}»): pon un número entero de días, 1 o más.`);
  }
  return Number(texto);
}

function estacionesConLecturas(db: DatabaseSync, antesDe: number): { id: number; primera: number }[] {
  return db
    .prepare("SELECT estacion_id AS id, MIN(ts) AS primera FROM lecturas WHERE ts < ? GROUP BY estacion_id")
    .all(antesDe) as { id: number; primera: number }[];
}

/**
 * Resume en `lecturas_hora` todas las horas cerradas antes de `hasta_s` (por defecto, la
 * hora en curso) que tienen lecturas y aún no estaban, por lotes. Idempotente: lo que ya
 * está no se toca. Devuelve cuántas horas ha añadido.
 */
export async function rellenarAgregados(
  o: OpcionesMantenimiento = {},
  hasta_s?: number,
): Promise<number> {
  const { db, ahora, pausa, horasPorLote } = opciones(o);
  const ahora_s = ahora() / 1000;
  const tope = inicioHora(Math.min(hasta_s ?? ahora_s, ahora_s));
  let nuevas = 0;
  for (const { id, primera } of estacionesConLecturas(db, tope)) {
    for (let desde = inicioHora(primera); desde < tope; desde += horasPorLote * HORA_S) {
      nuevas += agregarHoras(id, desde, Math.min(desde + horasPorLote * HORA_S, tope), ahora_s, db);
      await pausa();
    }
  }
  return nuevas;
}

/**
 * Borra las filas por minuto de más de `dias` días (hasta el inicio de esa hora), en
 * tandas de `filasPorTanda`. Antes resume las horas que falten, y solo borra filas cuya
 * hora ya está en `lecturas_hora`. Devuelve cuántas filas ha borrado.
 */
export async function aplicarRetencion(dias: number, o: OpcionesMantenimiento = {}): Promise<number> {
  const { db, ahora, pausa, filasPorTanda } = opciones(o);
  const corte = inicioHora(ahora() / 1000 - dias * 86_400);
  await rellenarAgregados(o, corte);
  // La actividad del micelio sale de las filas por minuto: se calcula antes de borrarlas.
  await rellenarMicelio({ db, ahora, pausa });
  const borrar = db.prepare(
    `DELETE FROM lecturas WHERE id IN (
       SELECT l.id FROM lecturas l
        WHERE l.estacion_id = :estacion AND l.ts < :corte
          AND EXISTS (SELECT 1 FROM lecturas_hora h
                       WHERE h.estacion_id = l.estacion_id AND h.hora = (l.ts / ${HORA_S}) * ${HORA_S})
        ORDER BY l.ts
        LIMIT :tanda)`,
  );
  let borradas = 0;
  for (const { id } of estacionesConLecturas(db, corte)) {
    for (;;) {
      const n = Number(enSegundoPlano(db, () => borrar.run({ estacion: id, corte, tanda: filasPorTanda })).changes);
      borradas += n;
      if (n < filasPorTanda) break;
      await pausa();
    }
  }
  // La actividad de las salidas añadidas: lo mismo, con su resumen. No cuenta en `borradas`
  // (son las mismas lecturas, en otra tabla).
  const borrarExtras = db.prepare(
    `DELETE FROM actividad_salidas WHERE rowid IN (
       SELECT a.rowid FROM actividad_salidas a
        WHERE a.estacion_id = :estacion AND a.ts < :corte
          AND EXISTS (SELECT 1 FROM actividad_salidas_hora h
                       WHERE h.estacion_id = a.estacion_id AND h.salida = a.salida
                         AND h.hora = (a.ts / ${HORA_S}) * ${HORA_S})
        ORDER BY a.ts
        LIMIT :tanda)`,
  );
  const conExtras = db
    .prepare("SELECT DISTINCT estacion_id AS id FROM actividad_salidas WHERE ts < ?")
    .all(corte) as { id: number }[];
  for (const { id } of conExtras) {
    for (;;) {
      const n = Number(enSegundoPlano(db, () => borrarExtras.run({ estacion: id, corte, tanda: filasPorTanda })).changes);
      if (n < filasPorTanda) break;
      await pausa();
    }
  }
  return borradas;
}

/**
 * Una pasada de mantenimiento: la purga de la papelera, el relleno de los agregados y de la
 * actividad del micelio, si hay retención, el borrado y, al final, `PRAGMA optimize`.
 * Devuelve lo que ha hecho, para el registro.
 */
export async function mantenerHistorico(
  dias: number | null,
  o: OpcionesMantenimiento = {},
): Promise<{ horas: number; borradas: number; papelera: Purga; micelio: number }> {
  // Lo primero y aparte: es rápida y no tiene que esperar al relleno ni caer con él.
  const { db, ahora } = opciones(o);
  const papelera = purgarPapelera(Math.floor(ahora() / 1000), db);
  const horas = await rellenarAgregados(o);
  const micelio = await rellenarMicelio({ db, ahora, pausa: opciones(o).pausa });
  const borradas = dias === null ? 0 : await aplicarRetencion(dias, o);
  // Al terminar, que SQLite ponga al día las estadísticas de los índices que lo necesiten
  // (las tablas crecen cada minuto y el planificador elige con ellas). Es barato: solo
  // analiza lo que ha cambiado lo bastante desde la última vez.
  db.exec("PRAGMA optimize;");
  return { horas, borradas, papelera, micelio };
}

const global_ = globalThis as unknown as { __setopsMantenimiento?: NodeJS.Timeout };

/**
 * Arranca el mantenimiento: una pasada nada más arrancar (sin esperarla) y otra cada día.
 * Un `SETOPS_RETENCION_DIAS` que no vale se avisa y no se borra nada.
 */
export function iniciarMantenimientoHistorico(): void {
  if (global_.__setopsMantenimiento) return;
  let dias: number | null = null;
  try {
    dias = leerRetencion();
  } catch (e) {
    console.warn(`[setops] ${(e as Error).message} No se borra nada del histórico.`);
  }
  const pasada = () =>
    void mantenerHistorico(dias)
      .then(({ horas, borradas, papelera }) => {
        if (horas > 0 || borradas > 0) {
          console.log(`[setops] Histórico: ${horas} horas resumidas, ${borradas} lecturas por minuto borradas.`);
        }
        const purgado = papelera.tareas + papelera.anotaciones + papelera.fases + papelera.especies;
        if (purgado > 0) {
          console.log(
            `[setops] Papelera: borrado del todo lo de hace más de 30 días (${papelera.tareas} tareas, ${papelera.anotaciones} anotaciones con ${papelera.fotos} fotos, ${papelera.fases} cambios de fase y ${papelera.especies} especies).`,
          );
        }
      })
      .catch((e: unknown) => console.warn(`[setops] Fallo en el mantenimiento del histórico: ${(e as Error).message}`));
  setTimeout(pasada, 0).unref();
  global_.__setopsMantenimiento = setInterval(pasada, PERIODO_RETENCION_MS);
  global_.__setopsMantenimiento.unref();
}
