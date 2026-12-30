// Relleno de los huecos del histórico con el historial que guarda la estación
// (docs/api.md, «GET /api/historial»): una muestra por minuto de sus últimas 24 h, en RAM.
// Cuando la web vuelve a ver una estación (al arrancar o tras una desconexión), el
// recolector llama aquí y los minutos que la web no vio se recuperan en `lecturas` con
// `origen = 'placa'`.
//
// Solo vale dentro del mismo arranque de la placa: la estación no tiene hora real y sus
// muestras van fechadas con `uptime_s`. Una muestra con `uptime_s = u` ocurrió en
// `ahora − (uptime_actual − u)`. Un reinicio vacía el historial, así que de antes del
// reinicio no se recupera nada.

import type { DatabaseSync } from "node:sqlite";
import type { ClienteEstacion } from "./api-estacion/cliente";
import { CAPACIDAD_HISTORIAL, LIMITE_HISTORIAL } from "./api-estacion/historial";
import { esIdFijo, type FuncionSalida, type IdActuador, type MuestraHistorial } from "./api-estacion/tipos";
import { db as dbCompartida } from "./db";
import { enSegundoPlano } from "./db/segundo-plano";
import { duracion } from "./duracion";
import { anotarEvento } from "./eventos";
import { olvidarConsignaAnteriorEnCache } from "./consigna-anterior";
import { guardarActividadExtras, olvidarHistoricoEnCache, rehacerHoras } from "./historico";
import { olvidarPeriodoHistoricoEnCache } from "./periodo-historico";

/** Valor de `lecturas.origen` en las filas recuperadas del historial de la estación. */
export const ORIGEN_PLACA = "placa";
/** Hasta cuándo se mira hacia atrás: lo que guarda la estación. */
export const VENTANA_RELLENO_S = 86_400;
/** Desde cuándo vale el histórico (s Unix), si se ha restablecido (src/lib/restablecer.ts). */
const AJUSTE_HISTORICO_DESDE = "historico_desde";

/** Lo anterior a `ts_s` no se recupera del historial de ninguna caja. */
export function ponerHistoricoDesde(ts_s: number, db: DatabaseSync = dbCompartida()): void {
  db.prepare(
    `INSERT INTO ajustes_web (clave, valor, actualizado_en) VALUES (?, ?, ?)
     ON CONFLICT (clave) DO UPDATE SET valor = excluded.valor, actualizado_en = excluded.actualizado_en`,
  ).run(AJUSTE_HISTORICO_DESDE, String(ts_s), ts_s);
}

function historicoDesde(db: DatabaseSync): number {
  const f = db.prepare("SELECT valor FROM ajustes_web WHERE clave = ?").get(AJUSTE_HISTORICO_DESDE) as { valor: string } | undefined;
  return Number(f?.valor) || 0;
}

/** Segundos de un minuto: una fila de `lecturas` por estación y minuto. */
const MINUTO_S = 60;
/**
 * Margen al calcular desde qué `uptime_s` pedir: el arranque de la placa se estima con el
 * último sondeo y puede bailar unos segundos respecto al de la respuesta del historial.
 */
const MARGEN_S = 120;
/**
 * Dos rellenos del mismo arranque fechan la misma muestra con uno o dos segundos de
 * diferencia; una fila `placa` con el mismo `uptime_s` a menos de esto es la misma muestra.
 */
const TOLERANCIA_MISMA_MUESTRA_S = 300;
/** Páginas que se piden como mucho: las 24 h son seis de 240, más las que entren mientras. */
const PAGINAS_MAXIMAS = Math.ceil(CAPACIDAD_HISTORIAL / LIMITE_HISTORIAL) + 4;

export interface OpcionesRelleno {
  /** `uptime_s` del último `/api/estado` de la estación. */
  uptime_s: number;
  /** Segundos Unix en que se recibió ese estado. */
  visto_s: number;
  /**
   * Qué actuadores están instalados, del mismo estado. El historial manda `0` en los que
   * no lo están; con esto se guardan vacíos, como en las lecturas normales. Sin ello se
   * guarda la fracción tal cual. Vale también para las salidas añadidas (por su id): una
   * que no está instalada no se guarda.
   */
  instalados?: Partial<Record<string, boolean>> | null;
  /**
   * La función de cada salida añadida, del mismo estado: el historial solo trae su id. La
   * actividad de las añadidas se guarda con ella en `actividad_salidas`.
   */
  funciones?: Partial<Record<string, FuncionSalida | null>> | null;
  db?: DatabaseSync;
  /** Reloj en ms, para tests. */
  ahora?: () => number;
  /** Se consulta antes de cada página: si devuelve `false`, se deja (p. ej. empieza una OTA). */
  seguir?: () => boolean;
}

export interface ResultadoRelleno {
  /** Filas añadidas a `lecturas`: minutos recuperados. */
  minutos: number;
  /** Páginas de `/api/historial` pedidas. `0` si no faltaba ningún minuto. */
  paginas: number;
  /** Horas de `lecturas_hora` recalculadas. */
  horas: number;
  /** Segundos Unix de la primera y la última lectura recuperadas, o `null`. */
  desde_s: number | null;
  hasta_s: number | null;
}

/**
 * Primer minuto (índice `ts / 60`) sin fila de la estación entre `desdeMinuto` y
 * `hastaMinuto` (sin incluir), o `null` si están todos.
 */
function primerMinutoSinFila(
  db: DatabaseSync,
  estacionId: number,
  desdeMinuto: number,
  hastaMinuto: number,
): number | null {
  if (hastaMinuto <= desdeMinuto) return null;
  const ocupados = new Set(
    (
      db
        .prepare(
          `SELECT DISTINCT ts / ${MINUTO_S} AS minuto FROM lecturas
            WHERE estacion_id = ? AND ts >= ? AND ts < ?`,
        )
        .all(estacionId, desdeMinuto * MINUTO_S, hastaMinuto * MINUTO_S) as { minuto: number }[]
    ).map((f) => Number(f.minuto)),
  );
  for (let m = desdeMinuto; m < hastaMinuto; m++) if (!ocupados.has(m)) return m;
  return null;
}

/**
 * Pide a la estación su historial y añade a `lecturas` los minutos que falten, como mucho
 * de las últimas 24 h y siempre de minutos ya cerrados (el que está en curso lo guarda el
 * recolector).
 *
 * - Nunca sobrescribe ni duplica: un minuto con fila (la que sea) se deja como está, así
 *   que repetirlo no cambia nada.
 * - Las filas nuevas llevan `origen = 'placa'`, el `uptime_s` de la muestra y las
 *   consignas vacías (no se sabe cuáles había), igual que los datos secundarios.
 * - Va por páginas de 240 muestras, cada una en su transacción; entre página y página
 *   espera a la estación, así que el sondeo sigue su curso.
 * - Al acabar (también si falla a medias) recalcula `lecturas_hora` de las horas tocadas,
 *   vacía la caché del histórico de la estación y anota el evento `historial_recuperado`
 *   si ha recuperado algo.
 *
 * Lanza el error de la estación o de la base si algo falla; lo ya guardado se queda.
 */
export async function rellenarConHistorial(
  estacionId: number,
  cliente: Pick<ClienteEstacion, "historial">,
  opciones: OpcionesRelleno,
): Promise<ResultadoRelleno> {
  const db = opciones.db ?? dbCompartida();
  const ahora_s = () => Math.floor((opciones.ahora ?? Date.now)() / 1000);
  const resultado: ResultadoRelleno = { minutos: 0, paginas: 0, horas: 0, desde_s: null, hasta_s: null };

  // ¿Falta algún minuto que la estación pueda tener? Si no, no se le pide nada.
  const inicio_s = ahora_s();
  const arranqueEstimado_s = Math.floor(opciones.visto_s) - Math.floor(opciones.uptime_s);
  // La primera muestra de la placa es la del minuto que acaba a los 60 s de arrancar.
  const primerMinuto = Math.max(
    Math.floor(Math.max(inicio_s - VENTANA_RELLENO_S, arranqueEstimado_s + MINUTO_S) / MINUTO_S),
    Math.ceil(historicoDesde(db) / MINUTO_S),
  );
  const falta = primerMinutoSinFila(db, estacionId, primerMinuto, Math.floor(inicio_s / MINUTO_S));
  if (falta === null) return resultado;

  const insertar = db.prepare(
    `INSERT INTO lecturas (estacion_id, ts, temperatura_c, humedad_pct, co2_ppm, temperatura_2_c, humedad_2_pct,
                           atomizador_a_on, atomizador_b_on, ventilador_on, calentador_on, uptime_s, origen)
     SELECT :estacion, :ts, :temperatura_c, :humedad_pct, :co2_ppm, :temperatura_2_c, :humedad_2_pct,
            :atomizador_a, :atomizador_b, :ventilador, :calentador, :uptime_s, '${ORIGEN_PLACA}'
      WHERE EXISTS (SELECT 1 FROM estaciones WHERE id = :estacion)
        AND NOT EXISTS (SELECT 1 FROM lecturas
                         WHERE estacion_id = :estacion AND ts >= :minuto AND ts < :minuto + ${MINUTO_S})
        AND NOT EXISTS (SELECT 1 FROM lecturas
                         WHERE estacion_id = :estacion AND origen = '${ORIGEN_PLACA}' AND uptime_s = :uptime_s
                           AND ts BETWEEN :ts - ${TOLERANCIA_MISMA_MUESTRA_S} AND :ts + ${TOLERANCIA_MISMA_MUESTRA_S})`,
  );
  const fraccion = (m: MuestraHistorial, id: IdActuador): number | null =>
    opciones.instalados && opciones.instalados[id] === false ? null : m.actuadores[id];

  const horas = new Set<number>();
  let desde_s = Math.max(0, falta * MINUTO_S - arranqueEstimado_s - MARGEN_S);
  let uptimeAnterior = Math.floor(opciones.uptime_s);
  /** Segundos Unix del arranque de la placa, fijado con la primera página para todo el relleno. */
  let arranque_s: number | null = null;
  try {
    while (resultado.paginas < PAGINAS_MAXIMAS) {
      if (opciones.seguir && !opciones.seguir()) break;
      const pagina = await cliente.historial({ desde_s, limite: LIMITE_HISTORIAL });
      resultado.paginas += 1;
      const recibida_s = ahora_s();
      if (pagina.uptime_s < uptimeAnterior) {
        // Se ha reiniciado desde el último sondeo: el historial es otro y empieza de cero.
        // Si pasa con el relleno ya empezado, las fechas calculadas no valen para lo nuevo.
        if (arranque_s !== null) throw new Error("la estación se ha reiniciado durante el relleno");
        uptimeAnterior = 0;
        desde_s = 0;
        continue;
      }
      uptimeAnterior = pagina.uptime_s;
      const desdeArranque_s = (arranque_s ??= recibida_s - pagina.uptime_s);

      const minutoEnCurso = Math.floor(recibida_s / MINUTO_S);
      // Se lee en cada página: se ha podido restablecer con el relleno en marcha.
      const limiteAntiguo_s = Math.max(recibida_s - VENTANA_RELLENO_S, historicoDesde(db));
      enSegundoPlano(db, () => {
        for (const m of pagina.muestras) {
          const ts = desdeArranque_s + m.uptime_s;
          const minuto = Math.floor(ts / MINUTO_S);
          if (ts < limiteAntiguo_s || minuto >= minutoEnCurso) continue;
          const r = insertar.run({
            estacion: estacionId,
            ts,
            minuto: minuto * MINUTO_S,
            temperatura_c: m.temperatura_c,
            humedad_pct: m.humedad_pct,
            co2_ppm: m.co2_ppm,
            // Lo del segundo sensor de clima, si la placa lo lleva (capacidad `clima_2`).
            temperatura_2_c: m.clima_2?.temperatura_c ?? null,
            humedad_2_pct: m.clima_2?.humedad_pct ?? null,
            atomizador_a: fraccion(m, "atomizador_a"),
            atomizador_b: fraccion(m, "atomizador_b"),
            ventilador: fraccion(m, "ventilador"),
            calentador: fraccion(m, "calentador"),
            uptime_s: m.uptime_s,
          });
          if (Number(r.changes) === 0) continue;
          // Las salidas añadidas, con el mismo ts que su fila de `lecturas`.
          const extras = Object.entries(m.extras ?? {}).filter(([id]) => !esIdFijo(id) && opciones.instalados?.[id] !== false);
          if (extras.length > 0) {
            guardarActividadExtras(
              estacionId,
              ts,
              Object.fromEntries(extras.map(([id, f]) => [id, { funcion: opciones.funciones?.[id] ?? null, fraccion: f, carga: null }])),
              db,
            );
          }
          resultado.minutos += 1;
          resultado.desde_s = Math.min(resultado.desde_s ?? ts, ts);
          resultado.hasta_s = Math.max(resultado.hasta_s ?? ts, ts);
          horas.add(Math.floor(ts / 3_600) * 3_600);
        }
      });
      // Las gráficas enseñan lo recuperado según va entrando.
      if (resultado.minutos > 0) {
        olvidarHistoricoEnCache(estacionId);
        olvidarPeriodoHistoricoEnCache(estacionId);
      }
      if (pagina.siguiente_s === null) break;
      desde_s = pagina.siguiente_s;
    }
  } finally {
    if (resultado.minutos > 0) {
      try {
        resultado.horas = rehacerHoras(estacionId, horas, ahora_s(), db);
        olvidarHistoricoEnCache(estacionId);
        olvidarPeriodoHistoricoEnCache(estacionId);
        olvidarConsignaAnteriorEnCache(estacionId);
        anotarEvento(
          estacionId,
          {
            tipo: "historial_recuperado",
            gravedad: "info",
            mensaje: `Recuperados ${duracion(resultado.minutos * MINUTO_S)} de lecturas del historial de la estación (la web no las había visto)`,
            datos: { minutos: resultado.minutos, desde_s: resultado.desde_s, hasta_s: resultado.hasta_s },
          },
          ahora_s(),
          db,
        );
      } catch (e) {
        console.error(`[setops] No se ha podido cerrar el relleno del histórico: ${(e as Error).message}`);
      }
    }
  }
  return resultado;
}

/**
 * Los actuadores instalados según un estado, para `OpcionesRelleno.instalados`: los de
 * siempre y los añadidos que traiga.
 */
export function instaladosDe(actuadores: Partial<Record<string, { instalado: boolean }>>): Partial<Record<string, boolean>> {
  return Object.fromEntries(
    Object.entries(actuadores)
      .filter((e): e is [string, { instalado: boolean }] => e[1] !== undefined)
      .map(([id, a]) => [id, a.instalado]),
  );
}

/** La función de cada salida añadida de un estado, para `OpcionesRelleno.funciones`. */
export function funcionesDe(actuadores: Partial<Record<string, { funcion?: FuncionSalida }>>): Record<string, FuncionSalida | null> {
  return Object.fromEntries(
    Object.entries(actuadores)
      .filter(([id, a]) => a !== undefined && !esIdFijo(id))
      .map(([id, a]) => [id, a!.funcion ?? null]),
  );
}
