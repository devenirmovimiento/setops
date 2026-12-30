// Actividad del micelio estimada por el CO₂: lo que lee y escribe en la base. El cálculo
// está en src/lib/micelio.ts.
//
// - `ponerAlDiaMicelio` calcula y guarda en `micelio_hora` (migración 28) las horas cerradas
//   que faltan de una estación, desde la última guardada (que se rehace, por si un tramo
//   acabó de cerrarse después) hasta la hora en curso. La llama el recolector al cerrar cada
//   hora (`micelioAlCerrarHora`: en el momento si faltan pocas, por lotes si faltan muchas)
//   y, para todas las estaciones y hacia atrás con el histórico existente, el mantenimiento
//   del histórico (`rellenarMicelio`), siempre antes de que la retención borre las filas por
//   minuto.
// - Lo demás lee la serie: por cubos de horas o días (el explorador de gráficas), la de un
//   cultivo a lo largo de su vida (cada caja durante su estancia) y la tendencia de los
//   últimos días.

import type { DatabaseSync } from "node:sqlite";
import type { Cultivo } from "./cultivos";
import { db as dbCompartida } from "./db";
import { enSegundoPlano } from "./db/segundo-plano";
import { HORA_S, cuboLocal, inicioHora, type PuntoHistorico } from "./historico";
import {
  PARAMETROS_MICELIO,
  agruparMicelio,
  horasMicelio,
  tendenciaMicelio,
  tramosMicelio,
  type HoraMicelio,
  type LecturaMicelio,
  type PuntoMicelio,
  type ResultadoTendencia,
} from "./micelio";

const DIA_S = 86_400;
/** Lo que se lee de antes de cada lote: un tramo que acaba en él pudo empezar antes. */
const MARGEN_ANTES_S = PARAMETROS_MICELIO.descarte_s + PARAMETROS_MICELIO.ventana_max_s + 2 * HORA_S;
/** Lo que se lee de después: para saber si el tramo siguió apagado. */
const MARGEN_DESPUES_S = PARAMETROS_MICELIO.hueco_max_s + 60;
/** Horas que calcula cada lote del relleno. */
export const HORAS_POR_LOTE_MICELIO = 24;

function lecturasEntre(estacionId: number, desde_s: number, hasta_s: number, db: DatabaseSync): LecturaMicelio[] {
  return db
    .prepare(
      `SELECT ts, co2_ppm, ventilador_on FROM lecturas
        WHERE estacion_id = ? AND ts >= ? AND ts < ? ORDER BY ts`,
    )
    .all(estacionId, desde_s, hasta_s) as unknown as LecturaMicelio[];
}

/**
 * Calcula y guarda las horas de `[desde_s, hasta_s)` (redondeadas a horas, y nunca la hora
 * en curso de `ahora_s`) que tienen lecturas por minuto, pisando lo que hubiera. Una hora
 * con lecturas y sin tramos útiles se guarda con la pendiente a `NULL`, para no volver a
 * calcularla; una sin lecturas (la retención ya las borró, o no las hubo) no se toca.
 * Devuelve cuántas horas ha escrito.
 */
export function calcularMicelio(
  estacionId: number,
  desde_s: number,
  hasta_s: number,
  ahora_s: number = Date.now() / 1000,
  db: DatabaseSync = dbCompartida(),
): number {
  const desde = inicioHora(desde_s);
  const hasta = Math.min(Math.ceil(hasta_s / HORA_S) * HORA_S, inicioHora(ahora_s));
  if (hasta <= desde) return 0;
  const lecturas = lecturasEntre(estacionId, desde - MARGEN_ANTES_S, hasta + MARGEN_DESPUES_S, db);
  const conLecturas = new Set(
    lecturas.filter((l) => l.ts >= desde && l.ts < hasta).map((l) => inicioHora(l.ts)),
  );
  if (conLecturas.size === 0) return 0;
  const porHora = new Map(horasMicelio(tramosMicelio(lecturas)).map((h) => [h.hora, h]));
  const guardar = db.prepare(
    `INSERT INTO micelio_hora (estacion_id, hora, pendiente_ppm_min, tramos, descartados) VALUES (?, ?, ?, ?, ?)
     ON CONFLICT (estacion_id, hora) DO UPDATE SET
       pendiente_ppm_min = excluded.pendiente_ppm_min, tramos = excluded.tramos, descartados = excluded.descartados`,
  );
  let escritas = 0;
  enSegundoPlano(db, () => {
    for (const hora of [...conLecturas].sort((a, b) => a - b)) {
      const h = porHora.get(hora);
      guardar.run(estacionId, hora, h?.pendiente_ppm_min ?? null, h?.tramos ?? 0, h?.descartados ?? 0);
      escritas++;
    }
  });
  return escritas;
}

/** Desde dónde hay que calcular una estación: la última hora guardada, o su primera lectura. */
function pendienteDesde(estacionId: number, db: DatabaseSync): number | null {
  const { ultima } = db.prepare("SELECT MAX(hora) AS ultima FROM micelio_hora WHERE estacion_id = ?").get(estacionId) as {
    ultima: number | null;
  };
  if (ultima !== null) return Number(ultima);
  const { primera } = db.prepare("SELECT MIN(ts) AS primera FROM lecturas WHERE estacion_id = ?").get(estacionId) as {
    primera: number | null;
  };
  return primera === null ? null : inicioHora(Number(primera));
}

function lotes(desde: number, tope: number, horasPorLote: number): [number, number][] {
  const r: [number, number][] = [];
  for (let d = desde; d < tope; d += horasPorLote * HORA_S) r.push([d, Math.min(d + horasPorLote * HORA_S, tope)]);
  return r;
}

/**
 * Pone al día una estación: calcula las horas cerradas desde la última guardada (incluida)
 * hasta la hora en curso, por lotes. Es lo que hace el recolector al cerrar una hora.
 * Devuelve cuántas horas ha escrito.
 */
export function ponerAlDiaMicelio(
  estacionId: number,
  ahora_s: number = Date.now() / 1000,
  db: DatabaseSync = dbCompartida(),
  horasPorLote: number = HORAS_POR_LOTE_MICELIO,
): number {
  const desde = pendienteDesde(estacionId, db);
  if (desde === null) return 0;
  let escritas = 0;
  for (const [d, h] of lotes(desde, inicioHora(ahora_s), horasPorLote)) escritas += calcularMicelio(estacionId, d, h, ahora_s, db);
  return escritas;
}

/** Horas pendientes hasta las que el recolector calcula en el momento; con más, por lotes. */
export const HORAS_SINCRONAS_MICELIO = 48;

export interface OpcionesRellenoMicelio {
  db?: DatabaseSync;
  ahora?: () => number;
  pausa?: () => Promise<void>;
  horasPorLote?: number;
}

/** `ponerAlDiaMicelio` de una estación con una pausa entre lote y lote, para no bloquear el servidor. */
export async function ponerAlDiaMicelioPorLotes(estacionId: number, o: OpcionesRellenoMicelio = {}): Promise<number> {
  const db = o.db ?? dbCompartida();
  const ahora_s = (o.ahora ?? Date.now)() / 1000;
  const pausa = o.pausa ?? (() => new Promise<void>((r) => setImmediate(r)));
  const desde = pendienteDesde(estacionId, db);
  if (desde === null) return 0;
  let escritas = 0;
  for (const [d, h] of lotes(desde, inicioHora(ahora_s), o.horasPorLote ?? HORAS_POR_LOTE_MICELIO)) {
    escritas += calcularMicelio(estacionId, d, h, ahora_s, db);
    await pausa();
  }
  return escritas;
}

/**
 * Lo que hace el recolector al cerrar una hora: si faltan pocas horas
 * (`HORAS_SINCRONAS_MICELIO`), las calcula en el momento; si faltan más (la primera vez
 * tras actualizar, antes de que el mantenimiento rellene hacia atrás, o tras días sin la
 * estación), las deja calculándose por lotes en segundo plano. Devuelve cuántas horas ha
 * escrito en el momento.
 */
export function micelioAlCerrarHora(estacionId: number, ahora_s: number, db: DatabaseSync = dbCompartida()): number {
  const desde = pendienteDesde(estacionId, db);
  if (desde === null) return 0;
  if (inicioHora(ahora_s) - desde <= HORAS_SINCRONAS_MICELIO * HORA_S) return ponerAlDiaMicelio(estacionId, ahora_s, db);
  void ponerAlDiaMicelioPorLotes(estacionId, { db, ahora: () => ahora_s * 1000 }).catch((e: unknown) =>
    console.warn(`[setops] No se pudo calcular la actividad del micelio de la estación ${estacionId}: ${(e as Error).message}`),
  );
  return 0;
}

/**
 * `ponerAlDiaMicelioPorLotes` para todas las estaciones con lecturas: el relleno hacia atrás
 * del mantenimiento. Idempotente.
 */
export async function rellenarMicelio(o: OpcionesRellenoMicelio = {}): Promise<number> {
  const db = o.db ?? dbCompartida();
  const estaciones = db.prepare("SELECT DISTINCT estacion_id AS id FROM lecturas").all() as { id: number }[];
  let escritas = 0;
  for (const { id } of estaciones) escritas += await ponerAlDiaMicelioPorLotes(Number(id), { ...o, db });
  return escritas;
}

/** Las horas guardadas de una estación en `[desde_s, hasta_s)`, por orden. */
export function horasMicelioGuardadas(
  estacionId: number,
  desde_s: number,
  hasta_s: number,
  db: DatabaseSync = dbCompartida(),
): HoraMicelio[] {
  return (
    db
      .prepare(
        `SELECT hora, pendiente_ppm_min, tramos, descartados FROM micelio_hora
          WHERE estacion_id = ? AND hora >= ? AND hora < ? ORDER BY hora`,
      )
      .all(estacionId, inicioHora(desde_s), hasta_s) as unknown as HoraMicelio[]
  ).map((h) => ({ ...h, hora: Number(h.hora), tramos: Number(h.tramos), descartados: Number(h.descartados) }));
}

/**
 * Inicio del cubo de una hora: la propia hora si el cubo no pasa de una hora, o el cubo del
 * reloj de `zona` (días y divisores de 24 h desde la medianoche local) si es mayor.
 */
export function cuboMicelio(cubo_s: number, zona: string): (hora: number) => number {
  if (cubo_s <= HORA_S) return (hora) => hora;
  return (hora) => cuboLocal(hora, cubo_s, zona).inicio;
}

/** La serie de una estación en `[desde_s, hasta_s)`, en cubos de `cubo_s` (una hora o más). */
export function serieMicelio(
  estacionId: number,
  desde_s: number,
  hasta_s: number,
  cubo_s: number,
  zona: string,
  db: DatabaseSync = dbCompartida(),
): PuntoMicelio[] {
  return agruparMicelio(horasMicelioGuardadas(estacionId, desde_s, hasta_s, db), cuboMicelio(cubo_s, zona));
}

/**
 * Pone `micelio_ppm_min` en los puntos de una caja del explorador de gráficas. En cubos de
 * menos de una hora, cada punto lleva el valor de su hora (la serie es horaria); en cubos de
 * una hora o más, la mediana ponderada de las horas del cubo (del reloj de `zona` si es
 * `horario`).
 */
export function anadirMicelio(
  puntos: PuntoHistorico[],
  estacionId: number,
  cubo_s: number,
  horario: boolean,
  zona: string,
  db: DatabaseSync = dbCompartida(),
): PuntoHistorico[] {
  if (puntos.length === 0) return puntos;
  const desde = puntos[0].t;
  const ultimo = puntos[puntos.length - 1].t;
  const finDe = (t: number) => (horario ? cuboLocal(t, cubo_s, zona).fin : t + cubo_s);
  const horas = horasMicelioGuardadas(estacionId, desde, Math.max(finDe(ultimo), ultimo + HORA_S), db);
  if (cubo_s < HORA_S) {
    const porHora = new Map(horas.map((h) => [h.hora, h.pendiente_ppm_min]));
    return puntos.map((p) => ({ ...p, micelio_ppm_min: porHora.get(inicioHora(p.t)) ?? null }));
  }
  return puntos.map((p) => {
    const fin = finDe(p.t);
    const dentro = horas.filter((h) => h.hora >= p.t && h.hora < fin);
    const [punto] = agruparMicelio(dentro, () => p.t);
    return { ...p, micelio_ppm_min: punto?.v ?? null };
  });
}

/** La serie de una caja durante una estancia del cultivo. */
export interface CajaMicelio {
  estacion_id: number;
  nombre: string;
  desde_s: number;
  hasta_s: number;
  puntos: PuntoMicelio[];
}

/** Otro cultivo que compartió caja con este mientras estaba en ella. */
export interface CompanieroMicelio {
  id: number;
  nombre: string;
  estacion_nombre: string;
}

export interface MicelioCultivo {
  /** Tamaño de los cubos: días, o tramos de 3 h en un cultivo de una semana o menos. */
  cubo_s: number;
  cajas: CajaMicelio[];
  /** Tramos útiles en toda su vida, y los que no contaron. */
  tramos: number;
  descartados: number;
  /** Los cultivos con los que compartió caja: entonces el CO₂ es de todos. */
  compartida: CompanieroMicelio[];
}

/** Días de vida hasta los que la serie de un cultivo va en tramos de 3 h. */
const DIAS_CUBO_CORTO = 7;

/**
 * La serie de un cultivo a lo largo de su vida: la de cada caja por la que pasó, durante su
 * estancia, y los cultivos con los que compartió caja (el CO₂ es de todos).
 */
export function micelioDeCultivo(
  cultivo: Pick<Cultivo, "id" | "inicio" | "fin">,
  ahora_s: number,
  zona: string,
  db: DatabaseSync = dbCompartida(),
): MicelioCultivo {
  const fin = cultivo.fin ?? ahora_s;
  const cubo_s = fin - cultivo.inicio <= DIAS_CUBO_CORTO * DIA_S ? 3 * HORA_S : DIA_S;
  const estancias = db
    .prepare(
      `SELECT s.estacion_id, s.desde, s.hasta, e.nombre FROM estancias s JOIN estaciones e ON e.id = s.estacion_id
        WHERE s.cultivo_id = ? ORDER BY s.desde, s.id`,
    )
    .all(cultivo.id) as { estacion_id: number; desde: number; hasta: number | null; nombre: string }[];
  const cajas: CajaMicelio[] = estancias.map((s) => {
    const desde_s = Number(s.desde);
    const hasta_s = s.hasta === null ? fin : Number(s.hasta);
    // Solo las horas que empiezan dentro de la estancia.
    const horas = horasMicelioGuardadas(Number(s.estacion_id), desde_s, hasta_s, db).filter((h) => h.hora >= desde_s);
    return {
      estacion_id: Number(s.estacion_id),
      nombre: s.nombre,
      desde_s,
      hasta_s,
      puntos: agruparMicelio(horas, cuboMicelio(cubo_s, zona)),
    };
  });
  const compartida = db
    .prepare(
      `SELECT DISTINCT c.id, c.nombre, e.nombre AS estacion_nombre
         FROM estancias s JOIN estancias o ON o.estacion_id = s.estacion_id AND o.cultivo_id <> s.cultivo_id
         JOIN cultivos c ON c.id = o.cultivo_id JOIN estaciones e ON e.id = s.estacion_id
        WHERE s.cultivo_id = :cultivo
          AND o.desde < COALESCE(s.hasta, :ahora) AND COALESCE(o.hasta, :ahora) > s.desde
        ORDER BY c.inicio, c.id`,
    )
    .all({ cultivo: cultivo.id, ahora: Math.floor(ahora_s) }) as unknown as CompanieroMicelio[];
  return {
    cubo_s,
    cajas,
    tramos: cajas.reduce((s, c) => s + c.puntos.reduce((n, p) => n + p.tramos, 0), 0),
    descartados: cajas.reduce((s, c) => s + c.puntos.reduce((n, p) => n + p.descartados, 0), 0),
    compartida: compartida.map((c) => ({ ...c, id: Number(c.id) })),
  };
}

/** Lo de los últimos días de una caja, para «Cómo va». */
export interface ResumenMicelio extends ResultadoTendencia {
  /** Los últimos 7 días del reloj de la zona (el último, hoy), para la tendencia. */
  dias: PuntoMicelio[];
  /** Los mismos días en tramos de 6 h, para la minigráfica. */
  linea: PuntoMicelio[];
  desde_s: number;
  hasta_s: number;
}

/** Días que mira el resumen. */
export const DIAS_RESUMEN_MICELIO = 7;

/**
 * La tendencia de los últimos 7 días de una caja (desde la medianoche local de hace 6 días,
 * y nunca antes de `desde_min_s`: el inicio del cultivo), con su línea en tramos de 6 h.
 */
export function resumenMicelio(
  estacionId: number,
  ahora_s: number,
  zona: string,
  desde_min_s: number = -Infinity,
  db: DatabaseSync = dbCompartida(),
): ResumenMicelio {
  const hoy = cuboLocal(ahora_s, DIA_S, zona).inicio;
  const desde_s = Math.max(cuboLocal(hoy - (DIAS_RESUMEN_MICELIO - 1) * DIA_S + HORA_S * 12, DIA_S, zona).inicio, desde_min_s);
  const horas = horasMicelioGuardadas(estacionId, desde_s, ahora_s + 1, db).filter((h) => h.hora >= desde_s);
  // Un día sin horas calculadas cuenta como sin dato, en su sitio.
  const dias: PuntoMicelio[] = [];
  const porDia = new Map(agruparMicelio(horas, cuboMicelio(DIA_S, zona)).map((p) => [p.t, p]));
  for (let t = cuboLocal(desde_s, DIA_S, zona).inicio; t <= hoy; t = cuboLocal(t + DIA_S + HORA_S * 2, DIA_S, zona).inicio) {
    dias.push(porDia.get(t) ?? { t, v: null, tramos: 0, descartados: 0 });
  }
  return {
    ...tendenciaMicelio(dias),
    dias,
    linea: agruparMicelio(horas, cuboMicelio(6 * HORA_S, zona)),
    desde_s,
    hasta_s: ahora_s,
  };
}

/** Los puntos de la serie como puntos del histórico (todo lo demás sin dato), para `GraficaExplorador`. */
export function puntosParaGrafica(puntos: readonly PuntoMicelio[]): PuntoHistorico[] {
  return puntos.map((p) => ({
    t: p.t,
    temperatura_c: null,
    humedad_pct: null,
    co2_ppm: null,
    sustrato_c: null,
    luz_lux: null,
    suelo_1_pct: null,
    suelo_2_pct: null,
    ph: null,
    ec_us_cm: null, temperatura_2_c: null, humedad_2_pct: null,
    hr_objetivo_pct: null,
    hr_banda_pct: null,
    co2_maximo_ppm: null,
    t_objetivo_c: null,
    t_banda_c: null,
    hr_maxima_pct: null,
    t_maxima_c: null,
    atomizador_a_on: null,
    atomizador_b_on: null,
    ventilador_on: null,
    calentador_on: null,
    micelio_ppm_min: p.v,
  }));
}
