// Lo que la actividad de las salidas (src/lib/actividad.ts) cuenta de cada minuto, sumado en
// SQL por grupos de minutos: por horas para guardarlo en `lecturas_hora` y
// `actividad_salidas_hora` (src/lib/historico.ts, al resumir cada hora) y por cuartos de hora
// para los bordes de un rango que aún no tienen la hora resumida (src/lib/actividad-datos.ts).
// Da lo mismo que recorrer los minutos uno a uno en `calcularActividad`:
// - Tiempo encendida: la suma de las fracciones; a plena potencia, la carga del PWM si se
//   guardó y si no la fracción (el ventilador y las añadidas que la dicen).
// - Encendidos: un minuto con la salida encendida cuyo minuto anterior (LAG) no la tenía, no
//   tenía dato o queda a más de `SEGUIDO_S`. La ventana empieza `SEGUIDO_S + 1` antes del
//   grupo (`:contexto`), para que el primer minuto mire el suyo.
// - Minutos en que su variable la pedía, y minutos con algún atomizador encendido (las
//   añadidas de humedad cuentan como atomizadores).
// Parámetros con nombre: :estacion, :contexto, :desde y :hasta (solo cuentan los minutos de
// `[:desde, :hasta)`).

import { SEGUIDO_S } from "./actividad";
import { IDS_ACTUADOR, type IdActuador } from "./api-estacion/tipos";

/** Columna de `lecturas` de cada una de las cuatro salidas de siempre. */
export const COLUMNA_ON: Record<IdActuador, string> = {
  atomizador_a: "atomizador_a_on",
  atomizador_b: "atomizador_b_on",
  ventilador: "ventilador_on",
  calentador: "calentador_on",
};

/** Si la variable de cada minuto pedía encender: humedad baja, CO₂ alto, temperatura baja. */
export const SQL_PIDE = `CASE WHEN humedad_pct < hr_objetivo_pct - hr_banda_pct THEN 1 ELSE 0 END AS pide_hr,
              CASE WHEN co2_ppm > co2_maximo_ppm THEN 1 ELSE 0 END AS pide_co2,
              CASE WHEN temperatura_c < t_objetivo_c - t_banda_c THEN 1 ELSE 0 END AS pide_t`;

/** El primer instante de la ventana que necesita un grupo que empieza en `desde_s`. */
export function contextoDe(desde_s: number): number {
  return desde_s - SEGUIDO_S - 1;
}

/**
 * Las cuatro salidas de siempre, por grupos de `grupo_s` segundos: `grupo` (ts / grupo_s),
 * `t` (su primer minuto), `minutos` y, de cada salida, `<id>_s` (minutos encendida),
 * `<id>_n` (minutos con dato) y `<id>_e` (encendidos); `ventilador_c` (minutos a plena
 * potencia), `pide_hr`, `pide_co2`, `pide_t` y `alguno` (minutos con algún atomizador).
 * Con `conAnadidas`, las añadidas de humedad cuentan en `alguno`.
 *
 * La única función de ventana es la que da el minuto anterior (son lo caro): su instante por
 * 16 y, en los bits bajos, cuáles de las cuatro salidas iban encendidas.
 */
export function sqlGruposLecturas(grupo_s: number, conAnadidas: boolean): string {
  const bits = IDS_ACTUADOR.map((id, i) => `(CASE WHEN l.${COLUMNA_ON[id]} > 0 THEN ${1 << i} ELSE 0 END)`).join(" + ");
  const columnas = IDS_ACTUADOR.map(
    (id, i) => `SUM(${id}) AS ${id}_s, COUNT(${id}) AS ${id}_n,
           SUM(CASE WHEN ${id} > 0 AND NOT (ant IS NOT NULL AND ts - ant / 16 <= ${SEGUIDO_S} AND (ant % 16) & ${1 << i}) THEN 1 ELSE 0 END) AS ${id}_e`,
  ).join(",\n           ");
  return `
    WITH m AS (
      SELECT l.ts, ${IDS_ACTUADOR.map((id) => `l.${COLUMNA_ON[id]} AS ${id}`).join(", ")}, l.ventilador_carga,
             ${SQL_PIDE},
             LAG(l.ts * 16 + ${bits}) OVER (ORDER BY l.ts) AS ant,
             MAX(COALESCE(l.atomizador_a_on, 0), COALESCE(l.atomizador_b_on, 0)${conAnadidas ? ", COALESCE(h.fraccion, 0)" : ""}) AS alguno
        FROM lecturas l
        ${
          conAnadidas
            ? `LEFT JOIN (SELECT ts, MAX(fraccion) AS fraccion FROM actividad_salidas
                         WHERE estacion_id = :estacion AND ts >= :desde AND ts < :hasta AND funcion = 'humedad'
                         GROUP BY ts) h ON h.ts = l.ts`
            : ""
        }
       WHERE l.estacion_id = :estacion AND l.ts >= :contexto AND l.ts < :hasta
    )
    SELECT ts / ${grupo_s} AS grupo, MIN(ts) AS t, COUNT(*) AS minutos,
           ${columnas},
           SUM(CASE WHEN ventilador IS NOT NULL THEN COALESCE(ventilador_carga, ventilador) END) AS ventilador_c,
           SUM(pide_hr) AS pide_hr, SUM(pide_co2) AS pide_co2, SUM(pide_t) AS pide_t, SUM(alguno) AS alguno
      FROM m
     WHERE ts >= :desde
     GROUP BY ts / ${grupo_s}
     ORDER BY grupo`;
}

/**
 * Las salidas añadidas (`actividad_salidas`), por grupo y salida, de los minutos que tienen su
 * fila de `lecturas`: `grupo`, `salida`, `s` (minutos encendida), `n` (minutos con dato),
 * `e` (encendidos), `carga` (minutos a plena potencia) y `pide` (minutos en que la variable de
 * su función la pedía).
 */
export function sqlGruposAnadidas(grupo_s: number): string {
  return `
    WITH m AS (
      SELECT ts, ${SQL_PIDE}, LAG(ts) OVER (ORDER BY ts) AS ant
        FROM lecturas WHERE estacion_id = :estacion AND ts >= :contexto AND ts < :hasta
    )
    SELECT m.ts / ${grupo_s} AS grupo, e.salida, SUM(e.fraccion) AS s, COUNT(*) AS n,
           SUM(CASE WHEN e.fraccion > 0 AND NOT (m.ant IS NOT NULL AND m.ts - m.ant <= ${SEGUIDO_S} AND COALESCE(a.fraccion, 0) > 0) THEN 1 ELSE 0 END) AS e,
           SUM(COALESCE(e.carga, e.fraccion)) AS carga,
           SUM(CASE e.funcion WHEN 'humedad' THEN m.pide_hr WHEN 'extraccion' THEN m.pide_co2 WHEN 'calor' THEN m.pide_t ELSE 0 END) AS pide
      FROM m
      JOIN actividad_salidas e ON e.estacion_id = :estacion AND e.ts = m.ts
      LEFT JOIN actividad_salidas a ON a.estacion_id = e.estacion_id AND a.salida = e.salida AND a.ts = m.ant
     WHERE m.ts >= :desde
     GROUP BY grupo, e.salida`;
}

/** Columnas de actividad de `lecturas_hora` (migración 42) y la del grupo de la que salen. */
export const COLUMNAS_ACTIVIDAD_HORA: [columna: string, grupo: string][] = [
  ...IDS_ACTUADOR.map((id): [string, string] => [`${id}_encendidos`, `${id}_e`]),
  ["pide_hr_min", "pide_hr"],
  ["pide_co2_min", "pide_co2"],
  ["pide_t_min", "pide_t"],
  ["atomizador_alguno_min", "alguno"],
  ["ventilador_plena_min", "ventilador_c"],
];

/** Lo mismo de `actividad_salidas_hora`. */
export const COLUMNAS_ACTIVIDAD_ANADIDAS_HORA: [columna: string, grupo: string][] = [
  ["encendidos", "e"],
  ["pide_min", "pide"],
  ["plena_min", "carga"],
];
