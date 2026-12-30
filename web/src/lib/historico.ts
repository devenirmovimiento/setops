// Histórico de lecturas: lo escribe el recolector (una fila por estación y minuto) y lo
// leen las gráficas del panel, agregado en cubos según el rango pedido. Cada hora cerrada
// se resume además en `lecturas_hora` (media, mínimo y máximo), que es lo que leen los
// rangos largos y lo que queda cuando la retención borra las filas por minuto antiguas.
//
// Las cuatro salidas de siempre guardan su actividad en columnas de `lecturas`
// (`<id>_on`); las añadidas (capacidad `salidas_extra`: atomizador_c, luz…), en la tabla
// estrecha `actividad_salidas` (una fila por salida y minuto, con el mismo `ts`) y su
// resumen por hora en `actividad_salidas_hora` (migración 39). Una estación sin salidas
// añadidas no escribe nada en ellas.

import type { DatabaseSync } from "node:sqlite";
import {
  IDS_ACTUADOR,
  esIdFijo,
  type Consignas,
  type EstadoEstacion,
  type FuncionSalida,
  type IdActuador,
  type FuncionConocida,
} from "./api-estacion/tipos";
import {
  COLUMNAS_ACTIVIDAD_ANADIDAS_HORA,
  COLUMNAS_ACTIVIDAD_HORA,
  contextoDe,
  sqlGruposAnadidas,
  sqlGruposLecturas,
} from "./actividad-sql";
import {
  CLAVES_MEDIDAS,
  CLAVES_REGULADAS,
  COLUMNAS_CONSIGNA,
  COLUMNAS_MEDIDAS,
  COLUMNAS_REGULADAS,
  REGISTRO_MAGNITUDES,
  columnaMaximo,
  columnasConsigna,
  limitesConsigna,
  medidasDe,
  type ColumnaConsigna,
  type ColumnaMaximo,
  type ColumnaMedida,
  type ColumnaRegulada,
} from "./magnitudes";
import { regula } from "./api-estacion/consignas";
import { db as dbCompartida } from "./db";
import { enSegundoPlano } from "./db/segundo-plano";
import { instanteLocal, partesLocales, zonaHoraria } from "./zona-horaria";

/**
 * Rangos del histórico. `horario`: se lee de `lecturas_hora` (cubos de varias horas) en
 * vez de las filas por minuto.
 */
export const RANGOS_HISTORICO = {
  "24h": { etiqueta: "24 h", segundos: 86_400, cubo_s: 60, horario: false },
  "7d": { etiqueta: "7 días", segundos: 7 * 86_400, cubo_s: 600, horario: false },
  "30d": { etiqueta: "30 días", segundos: 30 * 86_400, cubo_s: 1_800, horario: false },
  "90d": { etiqueta: "90 días", segundos: 90 * 86_400, cubo_s: 3 * 3_600, horario: true },
  "1a": { etiqueta: "1 año", segundos: 365 * 86_400, cubo_s: 24 * 3_600, horario: true },
} as const;

/** Segundos de una hora: el tamaño de los agregados de `lecturas_hora`. */
export const HORA_S = 3_600;

export type RangoHistorico = keyof typeof RANGOS_HISTORICO;

export function esRangoHistorico(v: unknown): v is RangoHistorico {
  return typeof v === "string" && Object.hasOwn(RANGOS_HISTORICO, v);
}

/** Magnitudes medidas con mínimo y máximo por cubo (`PuntoHistorico.<campo>_min` y `_max`). */
export type CampoExtremos = ColumnaMedida;

/**
 * Mínimo y máximo de las lecturas del cubo de las magnitudes medidas (`<campo>_min`,
 * `<campo>_max`). Solo cuando se piden (`leerHistoricoEntre(…, extremos)`): la banda
 * mín–máx del explorador de gráficas. Se calculan en la consulta, no en el navegador.
 */
type ExtremosPunto = Partial<Record<`${CampoExtremos}_${"min" | "max"}`, number | null>>;

/**
 * Un punto agregado del histórico. `t` en segundos Unix (inicio del cubo). Lleva cada magnitud
 * medida (`null` si la caja no la mide o su sensor no estaba bien) y la consigna que había, con
 * los nombres de columna del registro (src/lib/magnitudes.ts). Los máximos que ventilan
 * (capacidad `maximos_clima`), `null` o sin poner si no hay.
 */
export interface PuntoHistorico
  extends Record<ColumnaMedida | ColumnaConsigna, number | null>,
    Partial<Record<ColumnaMaximo, number | null>>,
    ExtremosPunto {
  t: number;
  /** Media de la fracción del minuto encendido de cada actuador (0–1), o `null` si no hay datos. */
  atomizador_a_on: number | null;
  atomizador_b_on: number | null;
  ventilador_on: number | null;
  calentador_on: number | null;
  /**
   * Lo mismo de cada salida añadida con algún dato en el cubo, por su id
   * (`actividad_salidas`). Falta si la estación no tiene salidas añadidas con dato.
   */
  salidas?: Record<string, number | null>;
  /**
   * Actividad del micelio (subida del CO₂ con el ventilador apagado, ppm/min; src/lib/micelio.ts).
   * No sale de las lecturas: solo la pone el explorador de gráficas cuando se pide
   * (`anadirMicelio`, src/lib/micelio-datos.ts). `null` o sin poner: sin dato.
   */
  micelio_ppm_min?: number | null;
  /**
   * La luz diaria (DLI) estimada del día del punto (src/lib/dli.ts), igual en todos los suyos. Como la
   * del micelio, solo si se pide (`anadirDli`, src/lib/dli-datos.ts). `null` o sin poner: sin dato.
   */
  dli_mol?: number | null;
}

/**
 * Fracción (0–1) de los sondeos de un minuto en que cada actuador estaba encendido.
 * `null` si el actuador no estaba instalado (o no venía) en ninguno de esos sondeos.
 */
export type ActividadActuadores = Record<IdActuador, number | null>;

/**
 * La actividad de un minuto con la carga del ventilador: la fracción encendido por la
 * potencia del PWM a la que giraba (0–1). Es lo que se guarda en `ventilador_carga` para
 * estimar su energía (src/lib/actividad.ts). Sin ella (`undefined`), se guarda `NULL`.
 */
export type ActividadDelMinuto = ActividadActuadores & {
  ventilador_carga?: number | null;
  /**
   * Las salidas añadidas instaladas que venían en algún sondeo del minuto, por su id: la
   * fracción encendida, su función y la carga (fracción por la potencia del PWM, `null` si
   * la placa no la dice). Falta si no hay ninguna.
   */
  extras?: Record<string, ActividadSalidaExtra>;
};

/** La actividad de un minuto de una salida añadida (una fila de `actividad_salidas`). */
export interface ActividadSalidaExtra {
  funcion: FuncionSalida | null;
  fraccion: number;
  carga: number | null;
}

/** Muestras de los sondeos desde la última lectura guardada, para calcular la actividad. */
export interface MuestrasActividad {
  /** Sondeos en que el actuador venía y estaba instalado. */
  vistos: Record<IdActuador, number>;
  /** De esos, en cuántos estaba encendido. */
  encendidos: Record<IdActuador, number>;
  /**
   * Suma de la potencia del ventilador (0–1) en esos sondeos: `potencia_pct / 100` si estaba
   * encendido (1 si el firmware no la dice, que es todo o nada), 0 si apagado.
   */
  cargaVentilador: number;
  /**
   * Las salidas añadidas, por id: sondeos en que venía instalada, en cuántos encendida, su
   * función (la última vista) y la suma de su carga (`null` si la placa no da su potencia).
   * Falta mientras no se haya visto ninguna.
   */
  extras?: Record<string, { funcion: FuncionSalida | null; vistos: number; encendidos: number; carga: number | null }>;
}

export function muestrasVacias(): MuestrasActividad {
  const cero = () => Object.fromEntries(IDS_ACTUADOR.map((id) => [id, 0])) as Record<IdActuador, number>;
  return { vistos: cero(), encendidos: cero(), cargaVentilador: 0 };
}



/** Suma a las muestras el estado de los actuadores de un sondeo. */
export function anotarMuestra(muestras: MuestrasActividad, estado: EstadoEstacion): void {
  for (const id of IDS_ACTUADOR) {
    const a = estado.actuadores[id];
    if (!a?.instalado) continue;
    muestras.vistos[id] += 1;
    if (a.encendido) muestras.encendidos[id] += 1;
    if (id === "ventilador" && a.encendido) {
      const pct = typeof a.potencia_pct === "number" && Number.isFinite(a.potencia_pct) ? a.potencia_pct : 100;
      muestras.cargaVentilador += Math.min(100, Math.max(0, pct)) / 100;
    }
  }
  // Las añadidas: detrás de las de siempre, con su función.
  for (const [id, a] of Object.entries(estado.actuadores)) {
    if (esIdFijo(id) || !a?.instalado) continue;
    const m = ((muestras.extras ??= {})[id] ??= { funcion: null, vistos: 0, encendidos: 0, carga: null });
    if (a.funcion) m.funcion = a.funcion;
    m.vistos += 1;
    if (a.encendido) m.encendidos += 1;
    // La carga, solo de las que dicen su potencia (las de renovación): un sondeo sin ella la
    // deja sin carga en todo el minuto, y la energía se cuenta con el tiempo encendida.
    const conPotencia = typeof a.potencia_pct === "number" && Number.isFinite(a.potencia_pct);
    if (!conPotencia) m.carga = null;
    else if (m.carga !== null || m.vistos === 1) m.carga = (m.carga ?? 0) + (a.encendido ? Math.min(100, Math.max(0, a.potencia_pct!)) / 100 : 0);
  }
}

export function actividadDe(muestras: MuestrasActividad): ActividadDelMinuto {
  const actividad = Object.fromEntries(
    IDS_ACTUADOR.map((id) => [id, muestras.vistos[id] > 0 ? muestras.encendidos[id] / muestras.vistos[id] : null]),
  ) as ActividadActuadores;
  const vistos = muestras.vistos.ventilador;
  const minuto: ActividadDelMinuto = { ...actividad, ventilador_carga: vistos > 0 ? muestras.cargaVentilador / vistos : null };
  for (const [id, m] of Object.entries(muestras.extras ?? {})) {
    if (m.vistos <= 0) continue;
    (minuto.extras ??= {})[id] = {
      funcion: m.funcion,
      fraccion: m.encendidos / m.vistos,
      carga: m.carga === null ? null : m.carga / m.vistos,
    };
  }
  return minuto;
}

/**
 * Guarda en `actividad_salidas` la actividad de un minuto de las salidas añadidas (las de
 * siempre van en sus columnas de `lecturas`). Un minuto ya guardado de una salida no se toca.
 */
export function guardarActividadExtras(
  estacionId: number,
  ts_s: number,
  extras: Record<string, ActividadSalidaExtra> | undefined,
  db: DatabaseSync = dbCompartida(),
): number {
  const ids = Object.keys(extras ?? {});
  if (ids.length === 0) return 0;
  const poner = db.prepare(
    `INSERT INTO actividad_salidas (estacion_id, ts, salida, funcion, fraccion, carga) VALUES (?, ?, ?, ?, ?, ?)
     ON CONFLICT (estacion_id, salida, ts) DO NOTHING`,
  );
  let n = 0;
  for (const id of ids) {
    const e = extras![id];
    if (!(e.fraccion >= 0 && e.fraccion <= 1)) continue;
    const carga = e.carga !== null && e.carga >= 0 && e.carga <= 1 ? e.carga : null;
    n += Number(poner.run(estacionId, Math.floor(ts_s), id, e.funcion ?? null, e.fraccion, carga).changes);
  }
  return n;
}

export function guardarLectura(
  estacionId: number,
  estado: EstadoEstacion,
  consignas: Consignas | null,
  ts_s: number,
  actividad: ActividadDelMinuto | null = null,
  db: DatabaseSync = dbCompartida(),
): void {
  const scd40 = estado.sensores.scd40;
  const medidas = medidasDe(estado);
  const fila: Record<string, number | null> = {
    estacion_id: estacionId,
    ts: Math.floor(ts_s),
    fallos: estado.fallos.length,
    atomizador_a_on: actividad?.atomizador_a ?? null,
    atomizador_b_on: actividad?.atomizador_b ?? null,
    ventilador_on: actividad?.ventilador ?? null,
    calentador_on: actividad?.calentador ?? null,
    ventilador_carga: actividad?.ventilador_carga ?? null,
    // Con el SCD40 caído sus valores pueden ser viejos o nulos: solo se guardan si está ok.
    scd40_temperatura_c: scd40.ok ? scd40.temperatura_c : null,
    scd40_humedad_pct: scd40.ok ? scd40.humedad_pct : null,
    wifi_rssi_dbm: estado.wifi_rssi_dbm,
    uptime_s: Math.floor(estado.uptime_s),
  };
  for (const clave of CLAVES_MEDIDAS) fila[REGISTRO_MAGNITUDES[clave].columna] = medidas[clave];
  for (const clave of CLAVES_REGULADAS) {
    if (!consignas) continue;
    const limites = limitesConsigna(clave, consignas);
    // El máximo que ventila se guarda también con su lazo apagado: sigue actuando.
    const maximo = columnaMaximo(clave);
    if (maximo && limites.tipo === "banda") fila[maximo] = limites.maximo;
    // La consigna de un lazo apagado no se guarda: sin ella, las gráficas, el tiempo en consigna,
    // los patrones y las reglas tratan ese minuto como solo informativo.
    if (!regula(consignas, clave)) continue;
    const valores = limites.tipo === "banda" ? [limites.objetivo, limites.banda] : [limites.maximo];
    columnasConsigna(clave).forEach((columna, i) => (fila[columna] = valores[i]));
  }
  const columnas = Object.keys(fila);
  db.prepare(`INSERT INTO lecturas (${columnas.join(", ")}) VALUES (${columnas.map(() => "?").join(", ")})`).run(...Object.values(fila));
  guardarActividadExtras(estacionId, ts_s, actividad?.extras, db);
}

/** Funciones por las que se suman o se comparan salidas en SQL (alertas, mantenimiento, reglas). */
export type FuncionAgregable = FuncionConocida;

/**
 * ¿Tiene la estación actividad guardada de alguna salida añadida de esa función? Sin ninguna,
 * las consultas por función se quedan en las columnas de las cuatro de siempre, como antes.
 */
export function tieneSalidasAnadidas(estacionId: number, funcion: FuncionAgregable, db: DatabaseSync = dbCompartida()): boolean {
  return (
    db
      .prepare(
        `SELECT 1 FROM actividad_salidas WHERE estacion_id = :e AND funcion = :f
         UNION ALL SELECT 1 FROM actividad_salidas_hora WHERE estacion_id = :e AND funcion = :f LIMIT 1`,
      )
      .get({ e: estacionId, f: funcion }) !== undefined
  );
}

/** Cuáles de esas estaciones tienen salidas añadidas de esa función (`tieneSalidasAnadidas`), con una sola consulta. */
export function estacionesConAnadidas(estacionIds: readonly number[], funcion: FuncionAgregable, db: DatabaseSync = dbCompartida()): Set<number> {
  if (estacionIds.length === 0) return new Set();
  const filas = db
    .prepare(
      `SELECT DISTINCT value AS id FROM json_each(:ids)
        WHERE EXISTS (SELECT 1 FROM actividad_salidas WHERE estacion_id = value AND funcion = :f)
           OR EXISTS (SELECT 1 FROM actividad_salidas_hora WHERE estacion_id = value AND funcion = :f)`,
    )
    .all({ ids: JSON.stringify(estacionIds), f: funcion }) as { id: number }[];
  return new Set(filas.map((f) => Number(f.id)));
}

/**
 * Subconsulta SQL con la fracción del minuto de las salidas añadidas de una función, para una
 * fila de `lecturas` (alias `tabla`): la mayor (`MAX`) o la suma (`SUM`) de las de ese minuto;
 * `NULL` si no hay ninguna. `funcion` sale de una lista cerrada, nunca de un texto de fuera.
 */
export function sqlFraccionAnadidas(funcion: FuncionAgregable, agregado: "MAX" | "SUM" = "MAX", tabla = "lecturas"): string {
  return `(SELECT ${agregado}(s.fraccion) FROM actividad_salidas s
            WHERE s.estacion_id = ${tabla}.estacion_id AND s.ts = ${tabla}.ts AND s.funcion = '${funcion}')`;
}

/** Lo mismo para una fila de `lecturas_hora`: minutos encendida (media × minutos con dato). */
export function sqlMinutosAnadidasHora(funcion: FuncionAgregable, agregado: "MAX" | "SUM" = "MAX", tabla = "lecturas_hora"): string {
  return `(SELECT ${agregado}(s.fraccion_media * s.fraccion_n) FROM actividad_salidas_hora s
            WHERE s.estacion_id = ${tabla}.estacion_id AND s.hora = ${tabla}.hora AND s.funcion = '${funcion}')`;
}

/** Marca de tiempo (s) de la última lectura guardada de una estación, o `null`. */
export function ultimaLecturaGuardada(estacionId: number, db: DatabaseSync = dbCompartida()): number | null {
  const fila = db.prepare("SELECT MAX(ts) AS ts FROM lecturas WHERE estacion_id = ?").get(estacionId) as {
    ts: number | null;
  };
  return fila.ts ?? null;
}

/** `ultimaLecturaGuardada` de varias estaciones con una sola consulta: por id; sin lecturas, no está en el mapa. */
export function ultimasLecturasGuardadas(estacionIds: readonly number[], db: DatabaseSync = dbCompartida()): Map<number, number> {
  if (estacionIds.length === 0) return new Map();
  // Una subconsulta por caja: cada una salta a su última fila por el índice (estacion_id, ts),
  // en vez de recorrer todas las suyas como haría un GROUP BY.
  const filas = db
    .prepare("SELECT value AS id, (SELECT MAX(ts) FROM lecturas WHERE estacion_id = value) AS ts FROM json_each(?)")
    .all(JSON.stringify(estacionIds)) as { id: number; ts: number | null }[];
  return new Map(filas.flatMap((f) => (f.ts === null ? [] : [[Number(f.id), Number(f.ts)] as const])));
}

/** Un minuto de las magnitudes que se regulan (`lecturasRecientes`). */
export type PuntoReciente = Pick<PuntoHistorico, "t" | ColumnaRegulada>;

/**
 * Las lecturas por minuto de varias cajas en `(desde_s, hasta_s]`, por id de caja y por orden de
 * fecha, con una sola consulta: para la flecha de tendencia de cada una. Todas están en el mapa.
 */
export function lecturasRecientes(
  estacionIds: readonly number[],
  desde_s: number,
  hasta_s: number,
  db: DatabaseSync = dbCompartida(),
): Map<number, PuntoReciente[]> {
  const porCaja = new Map<number, PuntoReciente[]>(estacionIds.map((id) => [id, []]));
  if (estacionIds.length === 0) return porCaja;
  const filas = db
    .prepare(
      `SELECT estacion_id, (ts / 60) * 60 AS t, ${COLUMNAS_REGULADAS.map((c) => `AVG(${c}) AS ${c}`).join(", ")}
         FROM lecturas
        WHERE estacion_id IN (SELECT value FROM json_each(:ids)) AND ts > :desde AND ts <= :hasta
        GROUP BY estacion_id, ts / 60
        ORDER BY estacion_id, t`,
    )
    .all({ ids: JSON.stringify(estacionIds), desde: Math.floor(desde_s), hasta: Math.floor(hasta_s) }) as unknown as (PuntoReciente & {
    estacion_id: number;
  })[];
  for (const f of filas) porCaja.get(Number(f.estacion_id))!.push(f);
  return porCaja;
}

/** Variables con media, mínimo y máximo en `lecturas_hora`. */
const VARIABLES_EXTREMOS = COLUMNAS_MEDIDAS;
/** Variables con solo la media: consignas en uso y fracciones de actividad. */
const VARIABLES_MEDIA = [
  ...COLUMNAS_CONSIGNA,
  "atomizador_a_on",
  "atomizador_b_on",
  "ventilador_on",
  "calentador_on",
] as const;
const VARIABLES = [...VARIABLES_EXTREMOS, ...VARIABLES_MEDIA] as const;
/**
 * Lo que se resume por hora (media, mínimo y máximo) sin ser una variable de las gráficas
 * del histórico: la señal WiFi, que lee la salud de la placa (src/lib/salud.ts).
 */
const VARIABLES_SOLO_HORA = ["wifi_rssi_dbm"] as const;
const EXTREMOS_HORA = [...VARIABLES_EXTREMOS, ...VARIABLES_SOLO_HORA] as const;
/**
 * Lo que se resume por hora con solo la media sin ser una variable de las gráficas: la
 * carga del ventilador, que lee la actividad de los actuadores (src/lib/actividad.ts).
 */
const MEDIAS_HORA = [...VARIABLES_MEDIA, "ventilador_carga"] as const;

/** Columnas de `lecturas_hora` salvo `estacion_id` y `hora`, en el orden del SELECT de abajo. */
const COLUMNAS_HORA = [
  "minutos",
  "fallos_max",
  ...EXTREMOS_HORA.flatMap((v) => [`${v}_media`, `${v}_min`, `${v}_max`, `${v}_n`]),
  ...MEDIAS_HORA.flatMap((v) => [`${v}_media`, `${v}_n`]),
];

/**
 * SELECT que resume por hora las filas por minuto de una estación en `[:desde, :hasta)`,
 * con las columnas de `lecturas_hora`. AVG, MIN y MAX no cuentan los nulos; `_n` dice
 * cuántas filas tenían dato.
 */
const SELECT_AGREGADO_HORARIO = `
  SELECT estacion_id, (ts / ${HORA_S}) * ${HORA_S} AS hora,
         COUNT(*) AS minutos, MAX(fallos) AS fallos_max,
         ${EXTREMOS_HORA.map((v) => `AVG(${v}) AS ${v}_media, MIN(${v}) AS ${v}_min, MAX(${v}) AS ${v}_max, COUNT(${v}) AS ${v}_n`).join(",\n         ")},
         ${MEDIAS_HORA.map((v) => `AVG(${v}) AS ${v}_media, COUNT(${v}) AS ${v}_n`).join(",\n         ")}
    FROM lecturas
   WHERE estacion_id = :estacion AND ts >= :desde AND ts < :hasta
   GROUP BY ts / ${HORA_S}`;

/**
 * Lo mismo para las salidas añadidas: resume por hora y salida las filas de
 * `actividad_salidas` en `[:desde, :hasta)`, con las columnas de `actividad_salidas_hora`.
 */
const SELECT_AGREGADO_EXTRAS = `
  SELECT estacion_id, (ts / ${HORA_S}) * ${HORA_S} AS hora, salida, MAX(funcion) AS funcion,
         AVG(fraccion) AS fraccion_media, COUNT(fraccion) AS fraccion_n,
         AVG(carga) AS carga_media, COUNT(carga) AS carga_n
    FROM actividad_salidas
   WHERE estacion_id = :estacion AND ts >= :desde AND ts < :hasta
   GROUP BY ts / ${HORA_S}, salida`;
const COLUMNAS_EXTRAS_HORA = ["funcion", "fraccion_media", "fraccion_n", "carga_media", "carga_n"];

/** Una fila de `lecturas_hora`. */
export type AgregadoHora = { estacion_id: number; hora: number; minutos: number; fallos_max: number | null } & Record<
  string,
  number | null
>;

/** Inicio (s) de la hora UTC que contiene `ts_s`. */
export function inicioHora(ts_s: number): number {
  return Math.floor(ts_s / HORA_S) * HORA_S;
}

/**
 * Calcula y guarda en `lecturas_hora` las horas con lecturas de `[desde_s, hasta_s)` que
 * aún no estaban. `hasta_s` se recorta al inicio de la hora en curso de `ahora_s`: una hora
 * solo se resume cuando está cerrada. Nunca sobrescribe una hora ya guardada, así que es
 * idempotente y no la estropea aunque la retención haya borrado ya sus filas por minuto.
 * Devuelve cuántas horas ha añadido.
 */
export function agregarHoras(
  estacionId: number,
  desde_s: number,
  hasta_s: number,
  ahora_s: number = Date.now() / 1000,
  db: DatabaseSync = dbCompartida(),
): number {
  const desde = inicioHora(desde_s);
  const hasta = Math.min(Math.ceil(hasta_s / HORA_S) * HORA_S, inicioHora(ahora_s));
  if (hasta <= desde) return 0;
  // Sale de las lecturas: si un corte de luz lo pierde, el mantenimiento lo vuelve a resumir.
  return enSegundoPlano(db, () => {
    const r = db
      .prepare(
        `INSERT INTO lecturas_hora (estacion_id, hora, ${COLUMNAS_HORA.join(", ")})
         ${SELECT_AGREGADO_HORARIO}
         ON CONFLICT (estacion_id, hora) DO NOTHING`,
      )
      .run({ estacion: estacionId, desde, hasta });
    db.prepare(
      `INSERT INTO actividad_salidas_hora (estacion_id, hora, salida, ${COLUMNAS_EXTRAS_HORA.join(", ")})
       ${SELECT_AGREGADO_EXTRAS}
       ON CONFLICT (estacion_id, hora, salida) DO NOTHING`,
    ).run({ estacion: estacionId, desde, hasta });
    resumirActividadHoras(estacionId, desde, hasta, db, true);
    return Number(r.changes);
  });
}

/**
 * Pone en las horas resumidas de `[desde_s, hasta_s)` (horas en punto) lo que la actividad
 * de las salidas cuenta minuto a minuto (src/lib/actividad-sql.ts): encendidos, minutos en
 * que se pedía cada salida, minutos a plena potencia y con algún atomizador. Solo en las
 * horas cuyo resumen cuenta los mismos minutos que quedan (las que la retención ha empezado a
 * borrar se quedan sin ello); con `soloSinCalcular`, solo en las que aún no lo tenían.
 */
export function resumirActividadHoras(
  estacionId: number,
  desde_s: number,
  hasta_s: number,
  db: DatabaseSync = dbCompartida(),
  soloSinCalcular = false,
): void {
  const parametros = { estacion: estacionId, contexto: contextoDe(desde_s), desde: desde_s, hasta: hasta_s };
  const conAnadidas =
    db.prepare("SELECT 1 FROM actividad_salidas WHERE estacion_id = ? AND ts >= ? AND ts < ? LIMIT 1").get(estacionId, desde_s, hasta_s) !==
    undefined;
  db.prepare(
    `UPDATE lecturas_hora SET ${COLUMNAS_ACTIVIDAD_HORA.map(([c, g]) => `${c} = g.${g}`).join(", ")}
       FROM (${sqlGruposLecturas(HORA_S, conAnadidas)}) g
      WHERE lecturas_hora.estacion_id = :estacion AND lecturas_hora.hora = g.grupo * ${HORA_S}
        AND lecturas_hora.minutos = g.minutos${soloSinCalcular ? " AND lecturas_hora.atomizador_a_encendidos IS NULL" : ""}`,
  ).run(parametros);
  if (!conAnadidas) return;
  db.prepare(
    `UPDATE actividad_salidas_hora SET ${COLUMNAS_ACTIVIDAD_ANADIDAS_HORA.map(([c, g]) => `${c} = g.${g}`).join(", ")}
       FROM (${sqlGruposAnadidas(HORA_S)}) g
      WHERE actividad_salidas_hora.estacion_id = :estacion AND actividad_salidas_hora.hora = g.grupo * ${HORA_S}
        AND actividad_salidas_hora.salida = g.salida AND actividad_salidas_hora.fraccion_n = g.n${
          soloSinCalcular ? " AND actividad_salidas_hora.encendidos IS NULL" : ""
        }`,
  ).run(parametros);
}

/**
 * Vuelve a calcular en `lecturas_hora` las horas dadas (cualquier instante de cada una
 * vale) a partir de las filas por minuto que hay ahora, pisando el resumen anterior o
 * creándolo si no existía. Es lo contrario de `agregarHoras`, que nunca toca una hora ya
 * resumida: solo lo usa el relleno con el historial de la placa
 * (src/lib/relleno-historial.ts), que añade minutos a horas que ya estaban cerradas.
 * Las horas sin cerrar se dejan para `agregarHoras`, y una hora cuyo resumen cuenta más
 * minutos que los que quedan (la retención ya borró sus filas) no se toca.
 * Devuelve cuántas horas ha escrito.
 */
export function rehacerHoras(
  estacionId: number,
  horas_s: Iterable<number>,
  ahora_s: number = Date.now() / 1000,
  db: DatabaseSync = dbCompartida(),
): number {
  const abierta = inicioHora(ahora_s);
  const horas = [...new Set([...horas_s].map(inicioHora))].filter((h) => h < abierta).sort((a, b) => a - b);
  if (horas.length === 0) return 0;
  const rehacer = db.prepare(
    `INSERT INTO lecturas_hora (estacion_id, hora, ${COLUMNAS_HORA.join(", ")})
     ${SELECT_AGREGADO_HORARIO}
     ON CONFLICT (estacion_id, hora) DO UPDATE SET
       ${COLUMNAS_HORA.map((c) => `${c} = excluded.${c}`).join(",\n       ")}
     WHERE excluded.minutos >= lecturas_hora.minutos`,
  );
  const rehacerExtras = db.prepare(
    `INSERT INTO actividad_salidas_hora (estacion_id, hora, salida, ${COLUMNAS_EXTRAS_HORA.join(", ")})
     ${SELECT_AGREGADO_EXTRAS}
     ON CONFLICT (estacion_id, hora, salida) DO UPDATE SET
       ${COLUMNAS_EXTRAS_HORA.map((c) => `${c} = excluded.${c}`).join(",\n       ")}
     WHERE excluded.fraccion_n >= actividad_salidas_hora.fraccion_n`,
  );
  let escritas = 0;
  enSegundoPlano(db, () => {
    for (const hora of horas) {
      escritas += Number(rehacer.run({ estacion: estacionId, desde: hora, hasta: hora + HORA_S }).changes);
      rehacerExtras.run({ estacion: estacionId, desde: hora, hasta: hora + HORA_S });
      // Y la actividad, también la de la hora siguiente: su primer minuto mira el último de esta.
      resumirActividadHoras(estacionId, hora, Math.min(hora + 2 * HORA_S, abierta), db);
    }
  });
  return escritas;
}

/** Las horas de `lecturas_hora` de una estación en `[desde_s, hasta_s)`, por orden. */
export function leerAgregadosHora(
  estacionId: number,
  desde_s: number,
  hasta_s: number,
  db: DatabaseSync = dbCompartida(),
): AgregadoHora[] {
  return db
    .prepare("SELECT * FROM lecturas_hora WHERE estacion_id = ? AND hora >= ? AND hora < ? ORDER BY hora")
    .all(estacionId, desde_s, hasta_s) as unknown as AgregadoHora[];
}

/**
 * Histórico de una estación en el rango pedido, hasta `ahora_s`, promediado en cubos
 * (1 min en 24 h, 10 min en 7 días, 30 min en 30 días, 3 h en 90 días y un día en un año).
 * Los huecos (estación caída o web apagada) no tienen punto: la gráfica corta la línea
 * ahí. La actividad de los actuadores es la media de las fracciones del cubo (las filas
 * sin dato no cuentan).
 *
 * Los rangos de hasta 30 días leen las filas por minuto; los de 90 días y un año, las
 * horas de `lecturas_hora` (ponderadas por sus filas con dato, así que da lo mismo que
 * promediar los minutos) más las horas que aún no se han resumido, calculadas al vuelo.
 * Sus cubos son días y tramos de 3 h del reloj de `zona` (desde la medianoche local): un
 * día de cambio de hora, de 23 o 25 h, es un solo punto.
 */
export function leerHistorico(
  estacionId: number,
  rango: RangoHistorico,
  ahora_s: number = Date.now() / 1000,
  db: DatabaseSync = dbCompartida(),
  zona: string = zonaHoraria(),
): PuntoHistorico[] {
  const { segundos, cubo_s, horario } = RANGOS_HISTORICO[rango];
  const hasta = Math.floor(ahora_s);
  return leerHistoricoEntre(estacionId, hasta - segundos, hasta, cubo_s, horario, db, zona);
}

/**
 * Histórico de una estación en `(desde_s, hasta_s]`, promediado en cubos de `cubo_s`
 * segundos: lo que hay debajo de `leerHistorico`, para un tramo cualquiera (el explorador
 * de gráficas, src/lib/explorador-datos.ts). Con `horario` lee `lecturas_hora` y agrupa en
 * cubos del reloj de `zona` (`cubo_s` de una hora a un día, divisor de 24 h); sin él, las
 * filas por minuto en cubos alineados con el tiempo Unix.
 *
 * Con `extremos`, cada punto lleva además el mínimo y el máximo del cubo de las magnitudes
 * medidas (`humedad_pct_min`…): en las filas por minuto, MIN y MAX en la misma consulta; en
 * las horas, el menor de los mínimos y el mayor de los máximos de `lecturas_hora`.
 */
export function leerHistoricoEntre(
  estacionId: number,
  desde_s: number,
  hasta_s: number,
  cubo_s: number,
  horario: boolean,
  db: DatabaseSync = dbCompartida(),
  zona: string = zonaHoraria(),
  extremos = false,
): PuntoHistorico[] {
  const desde = Math.floor(desde_s);
  const hasta = Math.floor(hasta_s);
  if (horario) return leerHistoricoHorario(estacionId, desde, hasta, cubo_s, zona, db, extremos);
  return leerMinutosDe([estacionId], desde, hasta, cubo_s, db, extremos).get(estacionId)!;
}

/** Las lecturas por minuto de varias estaciones, promediadas por cubos, con una consulta por tabla. Todas están en el mapa. */
function leerMinutosDe(
  estacionIds: readonly number[],
  desde: number,
  hasta: number,
  cubo_s: number,
  db: DatabaseSync,
  extremos = false,
): Map<number, PuntoHistorico[]> {
  const columnasExtremos = extremos
    ? VARIABLES_EXTREMOS.map((v) => `,\n              MIN(${v}) AS ${v}_min, MAX(${v}) AS ${v}_max`).join("")
    : "";
  const ids = JSON.stringify(estacionIds);
  const filas = db
    .prepare(
      `SELECT estacion_id, (ts / CAST(:cubo AS INTEGER)) * CAST(:cubo AS INTEGER) AS t,
              ${VARIABLES.map((v) => `AVG(${v}) AS ${v}`).join(",\n              ")}${columnasExtremos}
         FROM lecturas
        WHERE estacion_id IN (SELECT value FROM json_each(:ids)) AND ts > :desde AND ts <= :hasta
        GROUP BY estacion_id, ts / CAST(:cubo AS INTEGER)
        ORDER BY estacion_id, t`,
    )
    .all({ cubo: cubo_s, ids, desde, hasta }) as unknown as (PuntoHistorico & { estacion_id?: number })[];
  const porCaja = new Map<number, PuntoHistorico[]>(estacionIds.map((id) => [id, []]));
  for (const { estacion_id, ...punto } of filas) porCaja.get(Number(estacion_id))!.push(punto);
  // Las salidas añadidas, en los mismos cubos (solo donde hay punto de las lecturas).
  const extras = db
    .prepare(
      `SELECT estacion_id, (ts / CAST(:cubo AS INTEGER)) * CAST(:cubo AS INTEGER) AS t, salida, AVG(fraccion) AS f
         FROM actividad_salidas
        WHERE estacion_id IN (SELECT value FROM json_each(:ids)) AND ts > :desde AND ts <= :hasta
        GROUP BY estacion_id, ts / CAST(:cubo AS INTEGER), salida`,
    )
    .all({ cubo: cubo_s, ids, desde, hasta }) as { estacion_id: number; t: number; salida: string; f: number | null }[];
  if (extras.length > 0) {
    const porT = new Map([...porCaja].flatMap(([id, puntos]) => puntos.map((p) => [`${id}:${p.t}`, p] as const)));
    for (const e of extras) {
      const p = porT.get(`${e.estacion_id}:${e.t}`);
      if (p) (p.salidas ??= {})[e.salida] = e.f;
    }
  }
  return porCaja;
}

/**
 * Cubo local de `cubo_s` segundos (un día o un divisor de 24 h) que contiene `t_s` en el
 * reloj de `zona`: `[inicio, fin)` en segundos Unix. Los cubos empiezan a medianoche
 * local, así que un día con cambio de hora dura 23 o 25 h.
 */
export function cuboLocal(t_s: number, cubo_s: number, zona: string): { inicio: number; fin: number } {
  const horas = Math.max(1, Math.round(cubo_s / HORA_S));
  const p = partesLocales(t_s, zona);
  const hora = Math.floor(p.hora / horas) * horas;
  const inicio = instanteLocal(p.anio, p.mes, p.dia, hora, zona);
  let fin = instanteLocal(p.anio, p.mes, p.dia, hora + horas, zona);
  // Si el inicio cae en una hora que no existe (salto de primavera), `instanteLocal` da la
  // de después; el cubo sigue siendo el que contiene `t_s`.
  if (fin <= t_s) fin = t_s + 1;
  return { inicio: Math.min(inicio, Math.floor(t_s)), fin };
}

function leerHistoricoHorario(
  estacionId: number,
  desde: number,
  hasta: number,
  cubo_s: number,
  zona: string,
  db: DatabaseSync,
  extremos = false,
): PuntoHistorico[] {
  // Las horas posteriores a la última resumida (la que está en curso y las que el
  // recolector aún no ha cerrado) se calculan de las filas por minuto.
  const { ultima } = db
    .prepare("SELECT MAX(hora) AS ultima FROM lecturas_hora WHERE estacion_id = ?")
    .get(estacionId) as { ultima: number | null };
  const abiertas = Math.max(inicioHora(desde), ultima === null ? -Infinity : ultima + HORA_S);
  const horas = db
    .prepare(
      `SELECT hora, ${COLUMNAS_HORA.join(", ")}
         FROM lecturas_hora
        WHERE estacion_id = :estacion AND hora >= :desdeHora AND hora < :abiertas AND hora <= :hasta
       UNION ALL
       SELECT hora, ${COLUMNAS_HORA.join(", ")} FROM (${SELECT_AGREGADO_HORARIO.replace(":desde", ":abiertas").replace(":hasta", ":hastaMas")})
       ORDER BY hora`,
    )
    .all({
      estacion: estacionId,
      desdeHora: inicioHora(desde),
      abiertas,
      hasta,
      hastaMas: hasta + 1,
    }) as unknown as AgregadoHora[];

  // Las salidas añadidas, por hora: las resumidas y, desde `abiertas`, de las filas por minuto.
  const extrasPorHora = new Map<number, { salida: string; media: number | null; n: number }[]>();
  const extras = db
    .prepare(
      `SELECT hora, salida, fraccion_media AS media, fraccion_n AS n
         FROM actividad_salidas_hora
        WHERE estacion_id = :estacion AND hora >= :desdeHora AND hora < :abiertas AND hora <= :hasta
       UNION ALL
       SELECT (ts / ${HORA_S}) * ${HORA_S} AS hora, salida, AVG(fraccion) AS media, COUNT(fraccion) AS n
         FROM actividad_salidas
        WHERE estacion_id = :estacion AND ts >= :abiertas AND ts < :hastaMas
        GROUP BY ts / ${HORA_S}, salida`,
    )
    .all({
      estacion: estacionId,
      desdeHora: inicioHora(desde),
      abiertas,
      hasta,
      hastaMas: hasta + 1,
    }) as { hora: number; salida: string; media: number | null; n: number }[];
  for (const e of extras) {
    const lista = extrasPorHora.get(Number(e.hora)) ?? [];
    lista.push({ salida: e.salida, media: e.media, n: Number(e.n) });
    extrasPorHora.set(Number(e.hora), lista);
  }

  // Se agrupan aquí y no en SQL porque los cubos siguen el reloj de la zona. Las horas
  // vienen ordenadas: la zona solo se consulta al cambiar de cubo.
  const puntos: PuntoHistorico[] = [];
  let cubo: { inicio: number; fin: number } | null = null;
  let suma: Record<string, number> = {};
  let n: Record<string, number> = {};
  let sumaExtra: Record<string, number> = {};
  let nExtra: Record<string, number> = {};
  let minimo: Record<string, number | null> = {};
  let maximo: Record<string, number | null> = {};
  const cerrar = () => {
    if (!cubo) return;
    const p = { t: cubo.inicio } as Record<string, unknown>;
    for (const v of VARIABLES) p[v] = n[v] > 0 ? suma[v] / n[v] : null;
    if (extremos) {
      for (const v of VARIABLES_EXTREMOS) {
        p[`${v}_min`] = minimo[v] ?? null;
        p[`${v}_max`] = maximo[v] ?? null;
      }
    }
    const ids = Object.keys(nExtra);
    if (ids.length > 0) p.salidas = Object.fromEntries(ids.map((id) => [id, nExtra[id] > 0 ? sumaExtra[id] / nExtra[id] : null]));
    puntos.push(p as unknown as PuntoHistorico);
  };
  for (const h of horas) {
    if (!cubo || h.hora >= cubo.fin || h.hora < cubo.inicio) {
      cerrar();
      cubo = cuboLocal(h.hora, cubo_s, zona);
      suma = {};
      n = {};
      sumaExtra = {};
      nExtra = {};
      minimo = {};
      maximo = {};
      for (const v of VARIABLES) {
        suma[v] = 0;
        n[v] = 0;
      }
    }
    for (const v of VARIABLES) {
      const media = h[`${v}_media`];
      const cuantas = h[`${v}_n`];
      if (media === null || !cuantas) continue;
      suma[v] += media * cuantas;
      n[v] += cuantas;
    }
    if (extremos) {
      for (const v of VARIABLES_EXTREMOS) {
        const bajo = h[`${v}_min`];
        const alto = h[`${v}_max`];
        if (bajo !== null && bajo !== undefined) minimo[v] = Math.min(minimo[v] ?? bajo, bajo);
        if (alto !== null && alto !== undefined) maximo[v] = Math.max(maximo[v] ?? alto, alto);
      }
    }
    for (const e of extrasPorHora.get(Number(h.hora)) ?? []) {
      sumaExtra[e.salida] ??= 0;
      nExtra[e.salida] ??= 0;
      if (e.media === null || !e.n) continue;
      sumaExtra[e.salida] += e.media * e.n;
      nExtra[e.salida] += e.n;
    }
  }
  cerrar();
  return puntos;
}

/**
 * Las salidas añadidas con actividad guardada de una estación en `[desde_s, hasta_s)`, por
 * su id, con la última función con que se guardaron (`null` si no se sabía). En el orden
 * en que aparecieron por primera vez.
 */
export function salidasGuardadas(
  estacionId: number,
  desde_s: number,
  hasta_s: number,
  db: DatabaseSync = dbCompartida(),
): { id: string; funcion: FuncionSalida | null }[] {
  const desde = Math.floor(desde_s);
  const hasta = Math.floor(hasta_s);
  // Una caja con salidas añadidas guarda varias filas por minuto: en vez de recorrerlas, se
  // salta de una salida a la siguiente por la clave (estacion_id, salida, ts) y de cada una
  // se busca su primera fila del periodo y la última con función.
  const salidas = new Set(
    (
      db
        .prepare(
          `WITH RECURSIVE s(salida) AS (
             SELECT MIN(salida) FROM actividad_salidas WHERE estacion_id = :estacion
             UNION ALL
             SELECT (SELECT MIN(salida) FROM actividad_salidas WHERE estacion_id = :estacion AND salida > s.salida)
               FROM s WHERE s.salida IS NOT NULL
           )
           SELECT salida FROM s WHERE salida IS NOT NULL`,
        )
        .all({ estacion: estacionId }) as { salida: string }[]
    ).map((f) => f.salida),
  );
  const horas = new Map(
    (
      db
        .prepare(
          `SELECT salida, MIN(hora) AS primera FROM actividad_salidas_hora
            WHERE estacion_id = ? AND hora + ${HORA_S} > ? AND hora < ? GROUP BY salida`,
        )
        .all(estacionId, desde, hasta) as { salida: string; primera: number }[]
    ).map((f) => [f.salida, Number(f.primera)]),
  );
  for (const salida of horas.keys()) salidas.add(salida);
  const primeraMinuto = db.prepare(
    "SELECT MIN(ts) AS ts FROM actividad_salidas WHERE estacion_id = ? AND salida = ? AND ts >= ? AND ts < ?",
  );
  const ultimaFuncionMinuto = db.prepare(
    `SELECT funcion, ts FROM actividad_salidas
      WHERE estacion_id = ? AND salida = ? AND ts >= ? AND ts < ? AND funcion IS NOT NULL ORDER BY ts DESC LIMIT 1`,
  );
  const ultimaFuncionHora = db.prepare(
    `SELECT funcion, hora AS ts FROM actividad_salidas_hora
      WHERE estacion_id = ? AND salida = ? AND hora + ${HORA_S} > ? AND hora < ? AND funcion IS NOT NULL ORDER BY hora DESC LIMIT 1`,
  );
  const encontradas: { id: string; funcion: FuncionSalida | null; primera: number }[] = [];
  for (const salida of salidas) {
    const enMinutos = (primeraMinuto.get(estacionId, salida, desde, hasta) as { ts: number | null }).ts;
    const enHoras = horas.get(salida);
    const primera = Math.min(enMinutos === null ? Infinity : Number(enMinutos), enHoras ?? Infinity);
    if (!Number.isFinite(primera)) continue;
    // La última función que se supo, de las filas por minuto o de las horas (a igual instante, cualquiera).
    const candidatas = [
      ultimaFuncionMinuto.get(estacionId, salida, desde, hasta),
      ultimaFuncionHora.get(estacionId, salida, desde, hasta),
    ].filter((f): f is { funcion: string; ts: number } => f !== undefined);
    candidatas.sort((x, y) => Number(y.ts) - Number(x.ts));
    encontradas.push({ id: salida, funcion: (candidatas[0]?.funcion as FuncionSalida | undefined) ?? null, primera });
  }
  encontradas.sort((x, y) => x.primera - y.primera || (x.id < y.id ? -1 : x.id > y.id ? 1 : 0));
  return encontradas.map(({ id, funcion }) => ({ id, funcion }));
}

/** Primera lectura por minuto (s) que queda de una estación, o `null`. */
export function primeraLecturaGuardada(estacionId: number, db: DatabaseSync = dbCompartida()): number | null {
  const fila = db.prepare("SELECT MIN(ts) AS ts FROM lecturas WHERE estacion_id = ?").get(estacionId) as {
    ts: number | null;
  };
  return fila.ts ?? null;
}

/** Lo que hay guardado del histórico de una estación (lo que se pierde al quitarla). */
export interface ResumenHistorico {
  /** Lecturas por minuto que quedan en `lecturas`. */
  lecturas: number;
  /** Horas resumidas en `lecturas_hora`. */
  horas: number;
  /**
   * Marca de tiempo (s) del dato más antiguo, por minuto o resumido por hora: con la
   * retención las filas por minuto antiguas ya no están, pero su resumen sí. `null` si no hay nada.
   */
  primera: number | null;
  /** Marca de tiempo (s) de la última lectura por minuto (o de la última hora resumida), o `null`. */
  ultima: number | null;
  /** Fotos de los diarios de sus cultivos (tabla `fotos`), que se borran con ella. */
  fotos: number;
}

/** Cuántas lecturas tiene guardadas una estación y de cuándo son la primera y la última. */
export function resumenHistorico(estacionId: number, db: DatabaseSync = dbCompartida()): ResumenHistorico {
  const minuto = db
    .prepare("SELECT COUNT(*) AS n, MIN(ts) AS primera, MAX(ts) AS ultima FROM lecturas WHERE estacion_id = ?")
    .get(estacionId) as { n: number; primera: number | null; ultima: number | null };
  const hora = db
    .prepare("SELECT COUNT(*) AS n, MIN(hora) AS primera, MAX(hora) AS ultima FROM lecturas_hora WHERE estacion_id = ?")
    .get(estacionId) as { n: number; primera: number | null; ultima: number | null };
  // Una hora resumida empieza en punto: solo cuenta si es anterior a la hora de la primera
  // fila por minuto (si no, es la misma hora y la fila dice el minuto exacto).
  const primera =
    minuto.primera === null || (hora.primera !== null && hora.primera < inicioHora(minuto.primera))
      ? hora.primera
      : minuto.primera;
  const ultima =
    minuto.ultima === null || (hora.ultima !== null && hora.ultima > minuto.ultima) ? hora.ultima : minuto.ultima;
  const fotos = db
    .prepare(
      `SELECT COUNT(*) AS n FROM fotos f
         JOIN anotaciones a ON a.id = f.anotacion_id
         JOIN cultivos c ON c.id = a.cultivo_id
        WHERE c.estacion_id = ?`,
    )
    .get(estacionId) as { n: number };
  return { lecturas: Number(minuto.n), horas: Number(hora.n), primera, ultima, fotos: Number(fotos.n) };
}

/**
 * ¿Faltan filas por minuto en `[desde_s, hasta_s)` porque la retención las ha borrado?
 * Sí si hay horas resumidas en ese tramo anteriores a la de la primera lectura que queda. La
 * hora de esa lectura no cuenta: la retención borra horas enteras, así que si empieza antes que
 * la lectura es porque la caja empezó a medir a media hora, no porque falte nada.
 */
export function rangoRecortado(
  estacionId: number,
  desde_s: number,
  hasta_s: number,
  db: DatabaseSync = dbCompartida(),
): boolean {
  const primera = primeraLecturaGuardada(estacionId, db) ?? Infinity;
  const tope = Math.min(hasta_s, inicioHora(primera));
  if (desde_s >= tope) return false;
  return (
    db
      .prepare("SELECT 1 FROM lecturas_hora WHERE estacion_id = ? AND hora + ? > ? AND hora < ? LIMIT 1")
      .get(estacionId, HORA_S, desde_s, tope) !== undefined
  );
}

/**
 * Caché en memoria de `leerHistorico` para la página del panel, que se refresca cada 5 s:
 * cada estación, rango y zona se recalcula como mucho una vez por cubo (un minuto en 24 h,
 * un día en un año). Caduca al empezar el cubo siguiente (en 90 días y 1 año, el del reloj
 * de la zona) o al pasar `cubo_s` desde el cálculo.
 */
export class CacheHistorico {
  private readonly entradas = new Map<string, { cubo: number; calculado: number; puntos: PuntoHistorico[] }>();

  constructor(private readonly leer: typeof leerHistorico = leerHistorico) {}

  obtener(
    estacionId: number,
    rango: RangoHistorico,
    ahora_s: number = Date.now() / 1000,
    db?: DatabaseSync,
    zona: string = zonaHoraria(),
  ): PuntoHistorico[] {
    const guardados = this.vigente(estacionId, rango, ahora_s, zona);
    if (guardados) return guardados;
    const puntos = this.leer(estacionId, rango, ahora_s, db, zona);
    this.guardar(estacionId, rango, ahora_s, zona, puntos);
    return puntos;
  }

  /** Las últimas 24 h de varias estaciones: las que falten o hayan caducado se leen juntas, con una sola consulta. */
  obtener24h(
    estacionIds: readonly number[],
    ahora_s: number = Date.now() / 1000,
    db: DatabaseSync = dbCompartida(),
    zona: string = zonaHoraria(),
  ): Map<number, PuntoHistorico[]> {
    const faltan = estacionIds.filter((id) => !this.vigente(id, "24h", ahora_s, zona));
    if (faltan.length > 0) {
      const { segundos, cubo_s } = RANGOS_HISTORICO["24h"];
      const hasta = Math.floor(ahora_s);
      for (const [id, puntos] of leerMinutosDe(faltan, hasta - segundos, hasta, cubo_s, db)) this.guardar(id, "24h", ahora_s, zona, puntos);
    }
    return new Map(estacionIds.map((id) => [id, this.vigente(id, "24h", ahora_s, zona)!]));
  }

  private cubo(rango: RangoHistorico, ahora_s: number, zona: string): number {
    const { cubo_s, horario } = RANGOS_HISTORICO[rango];
    return horario ? cuboLocal(ahora_s, cubo_s, zona).inicio : Math.floor(ahora_s / cubo_s);
  }

  private vigente(estacionId: number, rango: RangoHistorico, ahora_s: number, zona: string): PuntoHistorico[] | null {
    const e = this.entradas.get(`${estacionId}:${rango}:${zona}`);
    if (!e || e.cubo !== this.cubo(rango, ahora_s, zona)) return null;
    return ahora_s - e.calculado < RANGOS_HISTORICO[rango].cubo_s && ahora_s >= e.calculado ? e.puntos : null;
  }

  private guardar(estacionId: number, rango: RangoHistorico, ahora_s: number, zona: string, puntos: PuntoHistorico[]): void {
    this.entradas.set(`${estacionId}:${rango}:${zona}`, { cubo: this.cubo(rango, ahora_s, zona), calculado: ahora_s, puntos });
    // Fuera lo caducado, para que no crezca con estaciones que ya no se miran.
    for (const [k, v] of this.entradas) {
      const c = RANGOS_HISTORICO[k.split(":")[1] as RangoHistorico].cubo_s;
      if (ahora_s - v.calculado >= c) this.entradas.delete(k);
    }
  }

  /** Olvida lo guardado de una estación (o de todas). */
  olvidar(estacionId?: number): void {
    if (estacionId === undefined) this.entradas.clear();
    else for (const k of this.entradas.keys()) if (k.startsWith(`${estacionId}:`)) this.entradas.delete(k);
  }
}

const global_ = globalThis as unknown as { __setopsCacheHistorico?: CacheHistorico };

/**
 * Olvida lo que la caché del proceso tenía de una estación: sus gráficas se recalculan
 * en la siguiente lectura. Para cuando cambian lecturas del pasado (el relleno con el
 * historial de la placa), que la caducidad por cubo no ve.
 */
export function olvidarHistoricoEnCache(estacionId?: number): void {
  global_.__setopsCacheHistorico?.olvidar(estacionId);
}

/** `leerHistorico` con la caché del proceso; es lo que usa el panel. */
export function historicoEnCache(
  estacionId: number,
  rango: RangoHistorico,
  ahora_s?: number,
  zona: string = zonaHoraria(),
): PuntoHistorico[] {
  global_.__setopsCacheHistorico ??= new CacheHistorico();
  return global_.__setopsCacheHistorico.obtener(estacionId, rango, ahora_s, undefined, zona);
}

/** Las últimas 24 h de varias estaciones con esa misma caché y, como mucho, una consulta por tabla. */
export function historicos24hEnCache(estacionIds: readonly number[], ahora_s?: number, zona: string = zonaHoraria()): Map<number, PuntoHistorico[]> {
  global_.__setopsCacheHistorico ??= new CacheHistorico();
  return global_.__setopsCacheHistorico.obtener24h(estacionIds, ahora_s, undefined, zona);
}
