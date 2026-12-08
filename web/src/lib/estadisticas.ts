// Estadísticas del clima de un intervalo del histórico y de las fases de un cultivo:
// media y extremos de humedad, temperatura y CO₂, tiempo dentro de consigna, VPD medio,
// cobertura, horas de cada actuador e incidencias (desconexiones, reinicios y fallos de
// sensor). Todo sale de consultas agregadas sobre `lecturas` (una fila por minuto): no se
// cargan las filas en memoria. Lo que la retención ya ha borrado se saca de
// `lecturas_hora`, que conserva medias y extremos pero no si cada minuto estaba en
// consigna.

import type { DatabaseSync } from "node:sqlite";
import { IDS_ACTUADOR, type IdActuador } from "./api-estacion/tipos";
import type { Anotacion, Cultivo } from "./cultivos";
import { db as dbCompartida } from "./db";
import { HORA_S, inicioHora, primeraLecturaGuardada } from "./historico";
import { partirTextoFase } from "./nombre-fase";

export const VARIABLES_CLIMA = ["humedad", "temperatura", "co2"] as const;
export type VariableClima = (typeof VARIABLES_CLIMA)[number];

/** Columna de `lecturas` (y prefijo en `lecturas_hora`) de cada variable. */
const COLUMNA: Record<VariableClima, string> = {
  humedad: "humedad_pct",
  temperatura: "temperatura_c",
  co2: "co2_ppm",
};

/**
 * Condición SQL de «en consigna» de cada variable, con la consigna guardada en la misma
 * lectura: humedad y temperatura dentro de objetivo ± banda (los bordes cuentan), CO₂ sin
 * pasar del máximo. Da NULL si falta la medida o la consigna: ese minuto no se evalúa.
 */
const EN_CONSIGNA: Record<VariableClima, string> = {
  humedad: "ABS(humedad_pct - hr_objetivo_pct) <= hr_banda_pct",
  temperatura: "ABS(temperatura_c - t_objetivo_c) <= t_banda_c",
  co2: "co2_ppm <= co2_maximo_ppm",
};

/**
 * VPD en kPa dentro de SQLite, con las mismas fórmulas que `vpd_kPa` (psicrometria.ts):
 * Tetens y humedad entre 0 y 100 %. NULL si falta un dato.
 */
export function sqlVpd(t: string, hr: string): string {
  return `CASE WHEN ${hr} BETWEEN 0 AND 100 THEN 0.61078 * exp(17.27 * ${t} / (${t} + 237.3)) * (1 - ${hr} / 100.0) END`;
}

export interface EstadisticaVariable {
  /** Media de los minutos con dato, o `null` si no hay ninguno. */
  media: number | null;
  minimo: number | null;
  maximo: number | null;
  /** Minutos con dato de esta variable. */
  minutos: number;
  /** Minutos con dato y con consigna guardada (los que se pueden evaluar). */
  minutos_evaluados: number;
  /**
   * Porcentaje de los minutos evaluados en que estaba en consigna. `null` si no hay
   * ninguno evaluable o si la retención ha borrado parte del intervalo (`recortado`).
   */
  en_consigna_pct: number | null;
}

export interface EstadisticaActuador {
  /** Horas encendido: suma de las fracciones por minuto, entre 60. `null` sin datos. */
  horas: number | null;
  /** Porcentaje del tiempo con dato de ese actuador en que estuvo encendido. */
  pct: number | null;
  /** Minutos con dato de ese actuador (instalado y con la columna rellena). */
  minutos: number;
}

export interface EstadisticasIntervalo {
  estacion_id: number;
  /** Segundos Unix: el intervalo es `[desde_s, hasta_s)`. */
  desde_s: number;
  hasta_s: number;
  /** Minutos del intervalo. */
  minutos_totales: number;
  /** Minutos con una lectura guardada (con o sin sensores caídos). */
  minutos_con_dato: number;
  /** `minutos_con_dato / minutos_totales × 100`, como mucho 100; `null` si el intervalo está vacío. */
  cobertura_pct: number | null;
  /**
   * La retención ha borrado las filas por minuto de parte del intervalo: medias, extremos
   * y actuadores salen de los resúmenes por hora y el tiempo en consigna no está disponible.
   */
  recortado: boolean;
  humedad: EstadisticaVariable;
  temperatura: EstadisticaVariable;
  co2: EstadisticaVariable;
  /** VPD medio en kPa (media de los VPD de cada minuto), o `null`. */
  vpd_medio_kPa: number | null;
  /**
   * Las cuatro de siempre y, detrás, las salidas añadidas con algún dato en el intervalo
   * (`actividad_salidas`), por su id.
   */
  actuadores: Record<IdActuador, EstadisticaActuador> & Partial<Record<string, EstadisticaActuador>>;
  /** Eventos `desconexion` del intervalo. */
  desconexiones: number;
  /** Eventos `reinicio` del intervalo. */
  reinicios: number;
  /** Eventos `fallo_sensor_inicio` del intervalo. */
  fallos_sensor: number;
}

/** Sumas parciales de un tramo (por minuto o por hora), con los mismos nombres en los dos. */
type Parcial = Record<string, number | null>;

const SELECT_MINUTOS = `
  SELECT COUNT(*) AS filas,
         ${VARIABLES_CLIMA.map(
           (v) => `SUM(${COLUMNA[v]}) AS ${v}_suma, COUNT(${COLUMNA[v]}) AS ${v}_n,
         MIN(${COLUMNA[v]}) AS ${v}_min, MAX(${COLUMNA[v]}) AS ${v}_max,
         COUNT(${EN_CONSIGNA[v]}) AS ${v}_evaluados, SUM(${EN_CONSIGNA[v]}) AS ${v}_dentro`,
         ).join(",\n         ")},
         SUM(${sqlVpd("temperatura_c", "humedad_pct")}) AS vpd_suma,
         COUNT(${sqlVpd("temperatura_c", "humedad_pct")}) AS vpd_n,
         ${IDS_ACTUADOR.map((a) => `SUM(${a}_on) AS ${a}_suma, COUNT(${a}_on) AS ${a}_n`).join(",\n         ")}
    FROM lecturas
   WHERE estacion_id = :estacion AND ts >= :desde AND ts < :hasta`;

// En las horas resumidas, cada media pesa por sus minutos con dato: da lo mismo que
// promediar los minutos. El VPD es una aproximación (media de T y de HR de la hora), y
// pesa por los minutos de la hora que tenían los dos datos como mucho (el menor de los dos).
const SELECT_HORAS = `
  SELECT COALESCE(SUM(minutos), 0) AS filas,
         ${VARIABLES_CLIMA.map(
           (v) => `SUM(${COLUMNA[v]}_media * ${COLUMNA[v]}_n) AS ${v}_suma, COALESCE(SUM(${COLUMNA[v]}_n), 0) AS ${v}_n,
         MIN(${COLUMNA[v]}_min) AS ${v}_min, MAX(${COLUMNA[v]}_max) AS ${v}_max,
         0 AS ${v}_evaluados, NULL AS ${v}_dentro`,
         ).join(",\n         ")},
         SUM(${sqlVpd("temperatura_c_media", "humedad_pct_media")} * MIN(temperatura_c_n, humedad_pct_n)) AS vpd_suma,
         COALESCE(SUM(CASE WHEN ${sqlVpd("temperatura_c_media", "humedad_pct_media")} IS NOT NULL
                           THEN MIN(temperatura_c_n, humedad_pct_n) END), 0) AS vpd_n,
         ${IDS_ACTUADOR.map((a) => `SUM(${a}_on_media * ${a}_on_n) AS ${a}_suma, COALESCE(SUM(${a}_on_n), 0) AS ${a}_n`).join(",\n         ")},
         COUNT(*) AS horas
    FROM lecturas_hora
   WHERE estacion_id = :estacion AND hora >= :desde AND hora < :hasta`;

function suma(a: number | null | undefined, b: number | null | undefined): number | null {
  if (a == null && b == null) return null;
  return (a ?? 0) + (b ?? 0);
}

function extremo(fn: (...v: number[]) => number, a: number | null | undefined, b: number | null | undefined): number | null {
  const valores = [a, b].filter((v): v is number => v != null);
  return valores.length > 0 ? fn(...valores) : null;
}

/**
 * Estadísticas del clima de una estación en `[desde_s, hasta_s)`.
 *
 * Si la retención (`SETOPS_RETENCION_DIAS`) ya ha borrado las filas por minuto del
 * principio del intervalo, ese trozo se saca de `lecturas_hora`: cada hora resumida se
 * cuenta entera en el intervalo en el que empieza, o en el que contiene el inicio pedido
 * (así dos fases contiguas no la cuentan dos veces; a cambio, los bordes de ese trozo se
 * redondean a la hora), y el resultado va marcado como `recortado`, con el tiempo en
 * consigna a `null`.
 */
export function estadisticasIntervalo(
  estacionId: number,
  desde_s: number,
  hasta_s: number,
  db: DatabaseSync = dbCompartida(),
): EstadisticasIntervalo {
  return deSumas(sumasIntervalo(estacionId, desde_s, hasta_s, db));
}

/**
 * Las sumas de las que salen las estadísticas de un intervalo, antes de dividir: se pueden
 * juntar las de intervalos seguidos de la misma caja (`juntarSumas`) y dan lo mismo que las
 * del intervalo entero.
 */
interface SumasIntervalo {
  estacion_id: number;
  desde: number;
  hasta: number;
  minutos: Parcial;
  horas: Parcial | null;
  /** Las salidas añadidas, en el orden en que aparecen. */
  extras: Map<string, { suma: number; n: number }>;
  eventos: { desconexiones: number; reinicios: number; fallos_sensor: number };
}

function sumasIntervalo(estacionId: number, desde_s: number, hasta_s: number, db: DatabaseSync): SumasIntervalo {
  const desde = Math.floor(desde_s);
  const hasta = Math.max(desde, Math.floor(hasta_s));

  const minutos = db.prepare(SELECT_MINUTOS).get({ estacion: estacionId, desde, hasta }) as Parcial;

  // Horas anteriores a la primera fila por minuto que queda: solo existen resumidas.
  const primera = primeraLecturaGuardada(estacionId, db);
  const topeHoras = inicioHora(primera === null ? hasta : Math.min(hasta, primera));
  const desdeHoras = inicioHora(desde);
  const horas =
    topeHoras > desdeHoras
      ? (db.prepare(SELECT_HORAS).get({ estacion: estacionId, desde: desdeHoras, hasta: topeHoras }) as Parcial)
      : null;

  // Las salidas añadidas, de su tabla, con los mismos bordes que las demás.
  const extras = new Map<string, { suma: number; n: number }>();
  type SumaExtra = { salida: string; suma: number | null; n: number };
  const sumarExtras = (filas: SumaExtra[]) => {
    for (const f of filas) {
      const e = extras.get(f.salida) ?? { suma: 0, n: 0 };
      e.suma += Number(f.suma ?? 0);
      e.n += Number(f.n ?? 0);
      extras.set(f.salida, e);
    }
  };
  // Sus minutos son varios por cada fila de `lecturas`: en las horas enteras que ya están
  // resumidas (y con todos sus minutos, detrás de la primera fila por minuto que queda) se
  // suma su resumen por hora, que da lo mismo (media × minutos con dato), y los minutos solo
  // en los bordes. Como el histórico, se da por resumida toda hora anterior a la última que lo está.
  const minutosExtras = db.prepare(
    `SELECT salida, SUM(fraccion) AS suma, COUNT(fraccion) AS n FROM actividad_salidas
      WHERE estacion_id = ? AND ts >= ? AND ts < ? GROUP BY salida ORDER BY MIN(ts), salida`,
  );
  const horasExtras = db.prepare(
    `SELECT salida, SUM(fraccion_media * fraccion_n) AS suma, COALESCE(SUM(fraccion_n), 0) AS n FROM actividad_salidas_hora
      WHERE estacion_id = ? AND hora >= ? AND hora < ? GROUP BY salida ORDER BY MIN(hora), salida`,
  );
  const ultimaResumida = (
    db.prepare("SELECT MAX(hora) AS hora FROM actividad_salidas_hora WHERE estacion_id = ?").get(estacionId) as { hora: number | null }
  ).hora;
  const horasDesde = Math.ceil(Math.max(desde, primera ?? desde) / HORA_S) * HORA_S;
  const horasHasta =
    ultimaResumida === null ? horasDesde : Math.min(Math.floor(hasta / HORA_S) * HORA_S, Number(ultimaResumida) + HORA_S);
  if (horasHasta > horasDesde) {
    sumarExtras(minutosExtras.all(estacionId, desde, horasDesde) as SumaExtra[]);
    sumarExtras(horasExtras.all(estacionId, horasDesde, horasHasta) as SumaExtra[]);
    sumarExtras(minutosExtras.all(estacionId, horasHasta, hasta) as SumaExtra[]);
  } else {
    sumarExtras(minutosExtras.all(estacionId, desde, hasta) as SumaExtra[]);
  }
  if (horas) sumarExtras(horasExtras.all(estacionId, desdeHoras, topeHoras) as SumaExtra[]);

  const eventos = db
    .prepare(
      `SELECT COALESCE(SUM(tipo = 'desconexion'), 0) AS desconexiones,
              COALESCE(SUM(tipo = 'reinicio'), 0) AS reinicios,
              COALESCE(SUM(tipo = 'fallo_sensor_inicio'), 0) AS fallos_sensor
         FROM eventos
        WHERE estacion_id = ? AND ts >= ? AND ts < ?
          AND tipo IN ('desconexion', 'reinicio', 'fallo_sensor_inicio')`,
    )
    .get(estacionId, desde, hasta) as { desconexiones: number; reinicios: number; fallos_sensor: number };

  return { estacion_id: estacionId, desde, hasta, minutos, horas, extras, eventos };
}

/** Junta dos sumas parciales de SQL: los extremos con mín./máx. y lo demás sumado (`null` + `null` = `null`). */
function juntarParcial(a: Parcial, b: Parcial): Parcial {
  const r: Parcial = { ...a };
  for (const [k, v] of Object.entries(b)) {
    r[k] = k.endsWith("_min") ? extremo(Math.min, r[k], v) : k.endsWith("_max") ? extremo(Math.max, r[k], v) : suma(r[k], v);
  }
  return r;
}

/**
 * Junta las sumas de intervalos seguidos de una misma caja, por orden: dan lo mismo que las
 * del intervalo que los abarca (las horas resumidas de la retención se reparten entre ellos
 * sin repetirse, ver `estadisticasIntervalo`).
 */
function juntarSumas(partes: SumasIntervalo[]): SumasIntervalo {
  const [primera, ...resto] = partes;
  const total: SumasIntervalo = {
    ...primera,
    minutos: { ...primera.minutos },
    horas: primera.horas && { ...primera.horas },
    extras: new Map([...primera.extras].map(([id, e]) => [id, { ...e }])),
    eventos: { ...primera.eventos },
  };
  for (const p of resto) {
    total.hasta = p.hasta;
    total.minutos = juntarParcial(total.minutos, p.minutos);
    total.horas = total.horas && p.horas ? juntarParcial(total.horas, p.horas) : (total.horas ?? (p.horas && { ...p.horas }));
    for (const [id, e] of p.extras) {
      const t = total.extras.get(id) ?? { suma: 0, n: 0 };
      t.suma += e.suma;
      t.n += e.n;
      total.extras.set(id, t);
    }
    total.eventos.desconexiones += Number(p.eventos.desconexiones);
    total.eventos.reinicios += Number(p.eventos.reinicios);
    total.eventos.fallos_sensor += Number(p.eventos.fallos_sensor);
  }
  return total;
}

/** Las estadísticas de unas sumas. */
function deSumas({ estacion_id, desde, hasta, minutos, horas, extras, eventos }: SumasIntervalo): EstadisticasIntervalo {
  const recortado = Number(horas?.horas ?? 0) > 0;
  const n = (clave: string) => Number(minutos[clave] ?? 0) + Number(horas?.[clave] ?? 0);
  const variable = (v: VariableClima): EstadisticaVariable => {
    const total = suma(minutos[`${v}_suma`], horas?.[`${v}_suma`]);
    const con = n(`${v}_n`);
    const evaluados = Number(minutos[`${v}_evaluados`] ?? 0);
    return {
      media: total !== null && con > 0 ? total / con : null,
      minimo: extremo(Math.min, minutos[`${v}_min`], horas?.[`${v}_min`]),
      maximo: extremo(Math.max, minutos[`${v}_max`], horas?.[`${v}_max`]),
      minutos: con,
      minutos_evaluados: evaluados,
      en_consigna_pct:
        recortado || evaluados === 0 ? null : (Number(minutos[`${v}_dentro`] ?? 0) / evaluados) * 100,
    };
  };
  const actuador = (a: IdActuador): EstadisticaActuador => {
    const total = suma(minutos[`${a}_suma`], horas?.[`${a}_suma`]);
    const con = n(`${a}_n`);
    return con > 0 && total !== null
      ? { horas: total / 60, pct: (total / con) * 100, minutos: con }
      : { horas: null, pct: null, minutos: 0 };
  };

  const minutos_totales = (hasta - desde) / 60;
  const minutos_con_dato = n("filas");
  const vpdSuma = suma(minutos.vpd_suma, horas?.vpd_suma);
  const vpdN = n("vpd_n");
  return {
    estacion_id,
    desde_s: desde,
    hasta_s: hasta,
    minutos_totales,
    minutos_con_dato,
    cobertura_pct: minutos_totales > 0 ? Math.min(100, (minutos_con_dato / minutos_totales) * 100) : null,
    recortado,
    humedad: variable("humedad"),
    temperatura: variable("temperatura"),
    co2: variable("co2"),
    vpd_medio_kPa: vpdSuma !== null && vpdN > 0 ? vpdSuma / vpdN : null,
    actuadores: {
      ...(Object.fromEntries(IDS_ACTUADOR.map((a) => [a, actuador(a)])) as Record<IdActuador, EstadisticaActuador>),
      ...Object.fromEntries(
        [...extras]
          .filter(([, e]) => e.n > 0)
          .map(([id, e]): [string, EstadisticaActuador] => [id, { horas: e.suma / 60, pct: (e.suma / e.n) * 100, minutos: e.n }]),
      ),
    },
    desconexiones: Number(eventos.desconexiones),
    reinicios: Number(eventos.reinicios),
    fallos_sensor: Number(eventos.fallos_sensor),
  };
}

/** Nombre de la primera fase cuando ninguna anotación de fase la nombra. */
/** Un trozo del intervalo de un cultivo, en la caja en la que estaba entonces. */
export interface TramoCultivo {
  estacion_id: number;
  desde_s: number;
  hasta_s: number;
}

type CultivoConCaja = Pick<Cultivo, "estacion_id"> & { id?: number };

/**
 * Parte `[desde_s, hasta_s)` según las estancias del cultivo (src/lib/cultivos.ts): un tramo
 * por cada caja en la que estuvo dentro del intervalo, por orden. Un cultivo que no se ha
 * trasladado da un solo tramo, en su caja. Sin `id` (o sin estancias que toquen el
 * intervalo) se toma la caja en la que está.
 */
export function tramosCultivo(
  cultivo: CultivoConCaja,
  desde_s: number,
  hasta_s: number,
  db: DatabaseSync = dbCompartida(),
): TramoCultivo[] {
  const entero = [{ estacion_id: cultivo.estacion_id, desde_s, hasta_s }];
  if (cultivo.id === undefined) return entero;
  const estancias = db
    .prepare("SELECT estacion_id, desde, hasta FROM estancias WHERE cultivo_id = ? ORDER BY desde, id")
    .all(cultivo.id) as { estacion_id: number; desde: number; hasta: number | null }[];
  const tramos: TramoCultivo[] = [];
  for (const e of estancias) {
    const d = Math.max(desde_s, Number(e.desde));
    const h = e.hasta === null ? hasta_s : Math.min(hasta_s, Number(e.hasta));
    if (h > d) tramos.push({ estacion_id: Number(e.estacion_id), desde_s: d, hasta_s: h });
  }
  return tramos.length > 0 ? tramos : entero;
}

/**
 * Junta las estadísticas de varios tramos seguidos (las cajas por las que pasó un cultivo)
 * en unas solas: las medias pesan por sus minutos con dato, y el tiempo en consigna, por
 * sus minutos evaluados. `estacion_id` es el del último tramo.
 */
export function combinarEstadisticas(partes: EstadisticasIntervalo[]): EstadisticasIntervalo {
  if (partes.length === 1) return partes[0];
  const recortado = partes.some((p) => p.recortado);
  const total = (f: (p: EstadisticasIntervalo) => number) => partes.reduce((s, p) => s + f(p), 0);
  const ponderada = (valor: (p: EstadisticasIntervalo) => number | null, peso: (p: EstadisticasIntervalo) => number) => {
    let suma = 0;
    let n = 0;
    for (const p of partes) {
      const v = valor(p);
      const w = peso(p);
      if (v !== null && w > 0) {
        suma += v * w;
        n += w;
      }
    }
    return n > 0 ? suma / n : null;
  };
  const variable = (v: VariableClima): EstadisticaVariable => ({
    media: ponderada((p) => p[v].media, (p) => p[v].minutos),
    minimo: partes.reduce<number | null>((m, p) => extremo(Math.min, m, p[v].minimo), null),
    maximo: partes.reduce<number | null>((m, p) => extremo(Math.max, m, p[v].maximo), null),
    minutos: total((p) => p[v].minutos),
    minutos_evaluados: total((p) => p[v].minutos_evaluados),
    en_consigna_pct: recortado ? null : ponderada((p) => p[v].en_consigna_pct, (p) => p[v].minutos_evaluados),
  });
  const actuador = (a: string): EstadisticaActuador => {
    const minutos = total((p) => p.actuadores[a]?.minutos ?? 0);
    if (minutos === 0) return { horas: null, pct: null, minutos: 0 };
    const horas = total((p) => p.actuadores[a]?.horas ?? 0);
    return { horas, pct: ((horas * 60) / minutos) * 100, minutos };
  };
  const extrasCombinadas = [...new Set(partes.flatMap((p) => Object.keys(p.actuadores)))].filter(
    (id) => !(IDS_ACTUADOR as readonly string[]).includes(id),
  );
  const minutos_totales = total((p) => p.minutos_totales);
  const minutos_con_dato = total((p) => p.minutos_con_dato);
  return {
    estacion_id: partes[partes.length - 1].estacion_id,
    desde_s: partes[0].desde_s,
    hasta_s: partes[partes.length - 1].hasta_s,
    minutos_totales,
    minutos_con_dato,
    cobertura_pct: minutos_totales > 0 ? Math.min(100, (minutos_con_dato / minutos_totales) * 100) : null,
    recortado,
    humedad: variable("humedad"),
    temperatura: variable("temperatura"),
    co2: variable("co2"),
    // El VPD de un minuto pide temperatura y humedad: pesa por el menor de los dos.
    vpd_medio_kPa: ponderada((p) => p.vpd_medio_kPa, (p) => Math.min(p.humedad.minutos, p.temperatura.minutos)),
    actuadores: Object.fromEntries([...IDS_ACTUADOR, ...extrasCombinadas].map((a) => [a, actuador(a)])) as EstadisticasIntervalo["actuadores"],
    desconexiones: total((p) => p.desconexiones),
    reinicios: total((p) => p.reinicios),
    fallos_sensor: total((p) => p.fallos_sensor),
  };
}

/**
 * Estadísticas del clima que vivió un cultivo en `[desde_s, hasta_s)`: las de cada caja
 * durante su estancia, juntas. Para un cultivo que no se ha trasladado es lo mismo que
 * `estadisticasIntervalo` de su caja.
 */
export function estadisticasCultivo(
  cultivo: CultivoConCaja,
  desde_s: number,
  hasta_s: number,
  db: DatabaseSync = dbCompartida(),
): EstadisticasIntervalo {
  return combinarEstadisticas(
    tramosCultivo(cultivo, Math.floor(desde_s), Math.max(Math.floor(desde_s), Math.floor(hasta_s)), db).map((t) =>
      estadisticasIntervalo(t.estacion_id, t.desde_s, t.hasta_s, db),
    ),
  );
}

export const FASE_INICIAL = "Inicio";

export interface FaseCultivo {
  /** Nombre corto (src/lib/nombre-fase.ts): «Fructificación», sin el perfil ni el porqué. */
  nombre: string;
  /** El resto del texto de la anotación que la abre, si lo hay; el diario lo guarda entero. */
  nota?: string | null;
  /** Segundos Unix: la fase es `[desde_s, hasta_s)`. */
  desde_s: number;
  hasta_s: number;
}

/**
 * Fases de un cultivo: los intervalos entre anotaciones de tipo `fase` consecutivas, desde
 * el inicio hasta el cierre (o `ahora_s` si sigue en curso). La primera se llama «Inicio»;
 * las demás, con el nombre corto del texto de la anotación que las abre (`partirTextoFase`).
 * Una anotación de fase fechada en el inicio o antes da nombre a la primera; las posteriores
 * al cierre no cuentan. Sin duración (cultivo que aún no ha empezado) no hay fases.
 */
export function fasesCultivo(
  cultivo: Pick<Cultivo, "inicio" | "fin">,
  anotaciones: Pick<Anotacion, "id" | "ts" | "tipo" | "texto">[],
  ahora_s: number,
): FaseCultivo[] {
  const fin = cultivo.fin ?? Math.floor(ahora_s);
  if (fin <= cultivo.inicio) return [];
  const cambios = anotaciones
    .filter((a) => a.tipo === "fase" && a.ts < fin)
    .sort((a, b) => a.ts - b.ts || a.id - b.id);
  const fases: FaseCultivo[] = [{ nombre: FASE_INICIAL, desde_s: cultivo.inicio, hasta_s: fin }];
  for (const c of cambios) {
    const actual = fases[fases.length - 1];
    const { nombre, nota } = partirTextoFase(c.texto);
    if (c.ts <= actual.desde_s) {
      // Empieza a la vez que la anterior (o antes del inicio): la sustituye.
      actual.nombre = nombre;
      if (nota) actual.nota = nota;
      else delete actual.nota;
    } else {
      actual.hasta_s = c.ts;
      fases.push({ nombre, ...(nota ? { nota } : {}), desde_s: c.ts, hasta_s: fin });
    }
  }
  return fases;
}

export interface FilaClima {
  fase: FaseCultivo;
  estadisticas: EstadisticasIntervalo;
}

export interface ClimaCultivo {
  /** Una fila por fase, por orden. Vacío si el cultivo aún no ha empezado. */
  fases: FilaClima[];
  /** Todo el cultivo, del inicio al cierre o a ahora; `null` si aún no ha empezado. */
  total: EstadisticasIntervalo | null;
}

/**
 * Estadísticas del clima de cada fase de un cultivo y del cultivo entero. Con el `id` del
 * cultivo se siguen sus traslados: cada trozo sale de la caja en la que estaba.
 */
export function climaCultivo(
  cultivo: Pick<Cultivo, "estacion_id" | "inicio" | "fin"> & { id?: number },
  anotaciones: Pick<Anotacion, "id" | "ts" | "tipo" | "texto">[],
  ahora_s: number,
  db: DatabaseSync = dbCompartida(),
): ClimaCultivo {
  const fases = fasesCultivo(cultivo, anotaciones, ahora_s);
  if (fases.length === 0) return { fases: [], total: null };
  // Cada fase, en las cajas por las que pasó; el total, juntando las sumas de sus trozos en
  // cada caja en vez de volver a recorrer los minutos de todo el cultivo.
  const porFase = fases.map((fase) =>
    tramosCultivo(cultivo, Math.floor(fase.desde_s), Math.max(Math.floor(fase.desde_s), Math.floor(fase.hasta_s)), db).map((t) =>
      sumasIntervalo(t.estacion_id, t.desde_s, t.hasta_s, db),
    ),
  );
  const inicio = Math.floor(cultivo.inicio);
  const tramosTotal = tramosCultivo(cultivo, inicio, Math.max(inicio, Math.floor(fases[fases.length - 1].hasta_s)), db);
  const trozos = porFase.flat();
  const total = tramosTotal.map((t) => {
    const dentro = trozos.filter((p) => p.estacion_id === t.estacion_id && p.desde >= t.desde_s && p.hasta <= t.hasta_s && p.hasta > p.desde);
    // Si las fases no lo cubren justo (no debería pasar), se recorre como antes.
    const cubre =
      dentro.length > 0 &&
      dentro[0].desde === t.desde_s &&
      dentro[dentro.length - 1].hasta === t.hasta_s &&
      dentro.every((p, i) => i === 0 || p.desde === dentro[i - 1].hasta);
    return deSumas(cubre ? { ...juntarSumas(dentro), desde: t.desde_s, hasta: t.hasta_s } : sumasIntervalo(t.estacion_id, t.desde_s, t.hasta_s, db));
  });
  return {
    fases: fases.map((fase, i) => ({ fase, estadisticas: combinarEstadisticas(porFase[i].map(deSumas)) })),
    total: combinarEstadisticas(total),
  };
}

/**
 * Caché en memoria de `climaCultivo` para la página de cada cultivo: se recalcula como
 * mucho una vez por cultivo y minuto (el histórico gana una lectura por minuto), o antes si
 * cambian sus fechas o sus fases, para que una anotación de fase recién hecha salga ya.
 */
export class CacheClima {
  private readonly entradas = new Map<number, { minuto: number; firma: string; clima: ClimaCultivo }>();

  constructor(private readonly calcular: typeof climaCultivo = climaCultivo) {}

  obtener(
    cultivo: Pick<Cultivo, "id" | "estacion_id" | "inicio" | "fin">,
    anotaciones: Pick<Anotacion, "id" | "ts" | "tipo" | "texto">[],
    ahora_s: number = Date.now() / 1000,
    db?: DatabaseSync,
  ): ClimaCultivo {
    const minuto = Math.floor(ahora_s / 60);
    // El cultivo en curso llega hasta el inicio del minuto: dentro de él, las fases no cambian.
    const fases = fasesCultivo(cultivo, anotaciones, minuto * 60);
    const firma = JSON.stringify([cultivo.estacion_id, fases]);
    const e = this.entradas.get(cultivo.id);
    if (e && e.minuto === minuto && e.firma === firma) return e.clima;
    const clima = this.calcular(cultivo, anotaciones, minuto * 60, db);
    // Fuera lo caducado, para que no crezca con cultivos que ya no se miran.
    for (const [k, v] of this.entradas) if (v.minuto !== minuto) this.entradas.delete(k);
    this.entradas.set(cultivo.id, { minuto, firma, clima });
    return clima;
  }

  /** Olvida lo guardado de un cultivo (o de todos). */
  olvidar(cultivoId?: number): void {
    if (cultivoId === undefined) this.entradas.clear();
    else this.entradas.delete(cultivoId);
  }
}

const global_ = globalThis as unknown as { __setopsCacheClima?: CacheClima };

/** `climaCultivo` con la caché del proceso; es lo que usa la página del cultivo. */
export function climaCultivoEnCache(
  cultivo: Pick<Cultivo, "id" | "estacion_id" | "inicio" | "fin">,
  anotaciones: Pick<Anotacion, "id" | "ts" | "tipo" | "texto">[],
  ahora_s?: number,
): ClimaCultivo {
  global_.__setopsCacheClima ??= new CacheClima();
  return global_.__setopsCacheClima.obtener(cultivo, anotaciones, ahora_s);
}
