// Salud de una placa a lo largo del tiempo (bloque «Salud» de /estaciones/<id>/composicion): cómo han ido
// sus sensores, su señal WiFi y sus reinicios en los últimos 30 días, y si sus lecturas se
// separan de las de otra caja. La ficha de la placa dice cómo está ahora; esto, cómo ha ido.
//
// Todo sale de lo que la web ya guarda:
// - las filas por minuto de `lecturas` (qué sensor daba dato en cada una), para el
//   porcentaje de lecturas válidas y los huecos;
// - los eventos del recolector (`fallo_sensor_inicio` y `_fin`, `desconexion`,
//   `reconexion` y `reinicio`, este último del registro de arranques, src/lib/arranques.ts);
// - `lecturas_hora`, para la señal WiFi de cada hora (migración 26) y para comparar cajas.
//
// Las agregaciones son funciones puras (huecosDe, saludDeSensor, compararHoras) y aparte
// van las consultas que las alimentan, para probarlas con datos sintéticos.

import type { DatabaseSync } from "node:sqlite";
import { ORIGEN_BH1750, ORIGEN_BUS, ORIGEN_CLIMA_2, ORIGEN_SUSTRATO } from "./api-estacion/tipos";
import type { IdSondaAgua } from "./api-estacion/agua";
import type { IdSondaSuelo } from "./api-estacion/suelo";
import { textoMotivo } from "./arranques";
import { db as dbCompartida } from "./db";
import { listarEstaciones, type Estacion } from "./estaciones";
import type { MarcaGrafica, PuntoSerie } from "./grafica";
import { HORA_S, inicioHora } from "./historico";

/** Días que mira la salud. */
export const DIAS_SALUD = 30;
/** Un rato sin dato válido cuenta como hueco a partir de aquí (las lecturas son por minuto). */
export const HUECO_MINIMO_S = 5 * 60;
/** Cuántos huecos, de los más largos, se guardan por sensor. */
export const HUECOS_GUARDADOS = 3;

/** Una lectura guardada, vista desde un sensor: si traía dato suyo. */
export interface FilaSensor {
  /** Segundos Unix. */
  ts: number;
  valida: boolean;
}

/** Un rato sin ningún dato válido de un sensor. */
export interface Hueco {
  /** Último dato válido antes del hueco (o la primera lectura del periodo). Segundos Unix. */
  desde: number;
  /** Primer dato válido después (o el final del periodo, si sigue `abierto`). */
  hasta: number;
  duracion_s: number;
  /**
   * Lecturas guardadas dentro del hueco en las que el sensor no daba dato. 0 = no hubo
   * ninguna lectura de la caja en ese rato (apagada, sin red o la web parada).
   */
  sin_dato: number;
  /** El hueco llega hasta el final del periodo: el sensor sigue sin dar dato. */
  abierto: boolean;
}

/**
 * Los huecos de más de `minimo_s` entre los datos válidos de `filas` (ordenadas por `ts`),
 * del más largo al más corto. El periodo empieza en la primera fila (antes no se vigilaba)
 * y acaba en `hasta_s`. Sin filas no hay huecos: no se sabe nada.
 */
export function huecosDe(filas: readonly FilaSensor[], hasta_s: number, minimo_s: number = HUECO_MINIMO_S): Hueco[] {
  if (filas.length === 0) return [];
  const huecos: Hueco[] = [];
  let marca = filas[0].ts;
  let sinDato = 0;
  const cerrar = (hasta: number, abierto: boolean) => {
    if (hasta - marca > minimo_s) huecos.push({ desde: marca, hasta, duracion_s: hasta - marca, sin_dato: sinDato, abierto });
  };
  for (const f of filas) {
    if (!f.valida) {
      sinDato += 1;
      continue;
    }
    cerrar(f.ts, false);
    marca = f.ts;
    sinDato = 0;
  }
  cerrar(Math.floor(hasta_s), true);
  return huecos.sort((a, b) => b.duracion_s - a.duracion_s || a.desde - b.desde);
}

/** Sensores cuya salud se sigue: los dos que regulan y los opcionales: la sonda del sustrato, el de luz, las de suelo y las del agua. */
export type IdSensorSalud = "sht45" | "scd40" | typeof ORIGEN_SUSTRATO | typeof ORIGEN_BH1750 | typeof ORIGEN_CLIMA_2 | IdSondaSuelo | IdSondaAgua;

export const NOMBRES_SENSOR_SALUD: Record<IdSensorSalud, string> = {
  sht45: "SHT45",
  scd40: "SCD40",
  sustrato: "Sonda del sustrato",
  bh1750: "Sensor de luz",
  clima_2: "Segundo sensor de clima",
  suelo_1: "Humedad del suelo 1",
  suelo_2: "Humedad del suelo 2",
  ph: "Sonda de pH",
  ec: "Sonda de conductividad",
};

export interface SaludSensor {
  id: IdSensorSalud;
  nombre: string;
  /** Lecturas guardadas en el periodo. */
  lecturas: number;
  /** De ellas, las que traían dato de este sensor. */
  validas: number;
  /** `null` sin lecturas. */
  validas_pct: number | null;
  /** Veces que el recolector vio empezar un fallo suyo, y veces que lo vio acabar. */
  fallos: number;
  recuperaciones: number;
  /** Todos los huecos de más de `HUECO_MINIMO_S`. */
  huecos_total: number;
  /** Los `HUECOS_GUARDADOS` más largos, del más largo al más corto. */
  huecos: Hueco[];
}

/** La salud de un sensor a partir de sus filas (ordenadas) y sus cuentas de eventos. */
export function saludDeSensor(
  id: IdSensorSalud,
  filas: readonly FilaSensor[],
  hasta_s: number,
  eventos: { fallos: number; recuperaciones: number } = { fallos: 0, recuperaciones: 0 },
): SaludSensor {
  const validas = filas.reduce((n, f) => n + (f.valida ? 1 : 0), 0);
  const huecos = huecosDe(filas, hasta_s);
  return {
    id,
    nombre: NOMBRES_SENSOR_SALUD[id],
    lecturas: filas.length,
    validas,
    validas_pct: filas.length === 0 ? null : (100 * validas) / filas.length,
    fallos: eventos.fallos,
    recuperaciones: eventos.recuperaciones,
    huecos_total: huecos.length,
    huecos: huecos.slice(0, HUECOS_GUARDADOS),
  };
}

/** Un arranque de la placa en el periodo. */
export interface ReinicioSalud {
  /** Segundos Unix. */
  t: number;
  /** Como lo cuenta el registro de arranques; `null` con un firmware que no da el motivo. */
  motivo: string | null;
  /** El motivo no es normal (perro guardián, caída de tensión, pánico…). */
  anormal: boolean;
  /** La hora es una estimación: la web no vio ese arranque en su momento. */
  aproximada: boolean;
}

export interface SaludWifi {
  /** Media de cada hora con dato, en dBm. */
  serie: PuntoSerie[];
  /** Media y peor valor del periodo; `null` sin datos. */
  media_dbm: number | null;
  minimo_dbm: number | null;
  /** La primera hora con señal guardada, en cualquier fecha; `null` si no hay ninguna. */
  datos_desde: number | null;
  /** Veces que la estación dejó de responder a la web. */
  desconexiones: number;
  /** Lo que sumaron esos ratos, según las reconexiones anotadas. */
  sin_respuesta_s: number;
}

/** Variables que se comparan entre dos cajas. */
export type VariableComparada = "humedad" | "temperatura" | "co2";

/**
 * Diferencia media que, sostenida, se señala como posible deriva. Son holgadas a propósito:
 * dos cajas distintas no miden lo mismo aunque sus sensores estén bien.
 */
export const UMBRAL_DERIVA: Record<VariableComparada, number> = { humedad: 3, temperatura: 1, co2: 200 };
/** Horas comparables que hacen falta para decir algo. */
export const HORAS_MINIMAS_DERIVA = 24;
/** Parte de esas horas en que la diferencia tiene que ir hacia el mismo lado. */
export const MISMO_SIGNO_DERIVA = 0.8;

/** Una hora de `lecturas_hora` con lo que hace falta para comparar. */
export interface HoraComparable {
  hora: number;
  humedad: number | null;
  hr_objetivo: number | null;
  hr_banda: number | null;
  temperatura: number | null;
  t_objetivo: number | null;
  t_banda: number | null;
  co2: number | null;
  co2_maximo: number | null;
}

export interface DiferenciaVariable {
  variable: VariableComparada;
  /** Horas en que las dos cajas estaban en consigna con el mismo objetivo. */
  horas: number;
  /** Media de (esta caja − la otra) en esas horas; `null` sin ninguna. */
  media: number | null;
  /** Parte (0–1) de las horas en que la diferencia va hacia el lado de la media. */
  mismo_signo: number | null;
  /** Diferencia sostenida: un indicio de deriva de un sensor, no un diagnóstico. */
  deriva: boolean;
}

/** Lo que mide cada variable en una hora, su objetivo y si estaba en consigna. */
const LECTORES: Record<
  VariableComparada,
  (h: HoraComparable) => { valor: number | null; objetivo: number | null; enConsigna: boolean }
> = {
  humedad: (h) => ({
    valor: h.humedad,
    objetivo: h.hr_objetivo,
    enConsigna:
      h.humedad !== null && h.hr_objetivo !== null && h.hr_banda !== null && Math.abs(h.humedad - h.hr_objetivo) <= h.hr_banda,
  }),
  temperatura: (h) => ({
    valor: h.temperatura,
    objetivo: h.t_objetivo,
    enConsigna:
      h.temperatura !== null && h.t_objetivo !== null && h.t_banda !== null && Math.abs(h.temperatura - h.t_objetivo) <= h.t_banda,
  }),
  co2: (h) => ({
    valor: h.co2,
    objetivo: h.co2_maximo,
    enConsigna: h.co2 !== null && h.co2_maximo !== null && h.co2 <= h.co2_maximo,
  }),
};

/** Dos consignas son la misma si no se distinguen con un decimal. */
const MISMO_OBJETIVO = 0.05;

/**
 * Diferencia media de cada variable entre dos cajas (`propias` − `otras`), solo en las
 * horas en que las dos estaban en consigna con el mismo objetivo: con la misma «en
 * consigna» que las estadísticas (objetivo ± banda; el CO₂, sin pasar del máximo). Se marca
 * `deriva` si hay bastantes horas, la media pasa del umbral y casi todas van hacia el mismo
 * lado.
 */
export function compararHoras(propias: readonly HoraComparable[], otras: readonly HoraComparable[]): DiferenciaVariable[] {
  const porHora = new Map(otras.map((h) => [h.hora, h]));
  return (Object.keys(LECTORES) as VariableComparada[]).map((variable) => {
    const leer = LECTORES[variable];
    const diferencias: number[] = [];
    for (const propia of propias) {
      const otra = porHora.get(propia.hora);
      if (!otra) continue;
      const a = leer(propia);
      const b = leer(otra);
      if (!a.enConsigna || !b.enConsigna) continue;
      if (Math.abs(a.objetivo! - b.objetivo!) > MISMO_OBJETIVO) continue;
      diferencias.push(a.valor! - b.valor!);
    }
    const horas = diferencias.length;
    if (horas === 0) return { variable, horas, media: null, mismo_signo: null, deriva: false };
    const media = diferencias.reduce((s, d) => s + d, 0) / horas;
    const mismo_signo = diferencias.filter((d) => (media >= 0 ? d > 0 : d < 0)).length / horas;
    const deriva =
      horas >= HORAS_MINIMAS_DERIVA && Math.abs(media) >= UMBRAL_DERIVA[variable] && mismo_signo >= MISMO_SIGNO_DERIVA;
    return { variable, horas, media, mismo_signo, deriva };
  });
}

export interface ComparacionCajas {
  otra: Pick<Estacion, "id" | "nombre">;
  variables: DiferenciaVariable[];
}

export interface SaludPlaca {
  /** El periodo, en segundos Unix. */
  desde: number;
  hasta: number;
  /** La primera lectura guardada dentro del periodo; `null` si no hay ninguna. */
  primera_lectura: number | null;
  sensores: SaludSensor[];
  /** Diagnósticos del bus I²C (ningún sensor contesta): veces que empezó y que se recuperó. */
  bus: { fallos: number; recuperaciones: number };
  wifi: SaludWifi;
  /** Del más antiguo al más nuevo. */
  reinicios: ReinicioSalud[];
  /** Una por cada otra estación. Vacía si solo hay una. */
  comparaciones: ComparacionCajas[];
}

function datosDe(json: string | null): Record<string, unknown> {
  if (json === null) return {};
  try {
    const v: unknown = JSON.parse(json);
    return v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

const MOTIVOS_NORMALES = new Set(["encendido", "reinicio_pedido"]);

interface FilaEvento {
  ts: number;
  tipo: string;
  datos: string | null;
}

/** Las horas cerradas de una estación en `[desde, hasta)`, con lo que compara `compararHoras`. */
export function leerHorasComparables(
  estacionId: number,
  desde_s: number,
  hasta_s: number,
  db: DatabaseSync = dbCompartida(),
): HoraComparable[] {
  return db
    .prepare(
      `SELECT hora, humedad_pct_media AS humedad, hr_objetivo_pct_media AS hr_objetivo, hr_banda_pct_media AS hr_banda,
              temperatura_c_media AS temperatura, t_objetivo_c_media AS t_objetivo, t_banda_c_media AS t_banda,
              co2_ppm_media AS co2, co2_maximo_ppm_media AS co2_maximo
         FROM lecturas_hora WHERE estacion_id = ? AND hora >= ? AND hora < ? ORDER BY hora`,
    )
    .all(estacionId, desde_s, hasta_s) as unknown as HoraComparable[];
}

/**
 * La señal WiFi de cada hora de `[desde, hasta]`: las horas resumidas salen de
 * `lecturas_hora` y las que aún no lo están (la que está en curso), de las filas por minuto.
 */
export function leerSerieWifi(
  estacionId: number,
  desde_s: number,
  hasta_s: number,
  db: DatabaseSync = dbCompartida(),
): { t: number; v: number; minimo: number; n: number }[] {
  const { ultima } = db.prepare("SELECT MAX(hora) AS ultima FROM lecturas_hora WHERE estacion_id = ?").get(estacionId) as {
    ultima: number | null;
  };
  const desde = inicioHora(desde_s);
  const abiertas = Math.max(desde, ultima === null ? -Infinity : ultima + HORA_S);
  return db
    .prepare(
      `SELECT hora AS t, wifi_rssi_dbm_media AS v, wifi_rssi_dbm_min AS minimo, wifi_rssi_dbm_n AS n
         FROM lecturas_hora
        WHERE estacion_id = :estacion AND hora >= :desde AND hora < :abiertas AND wifi_rssi_dbm_n > 0
       UNION ALL
       SELECT (ts / ${HORA_S}) * ${HORA_S} AS t, AVG(wifi_rssi_dbm) AS v, MIN(wifi_rssi_dbm) AS minimo, COUNT(wifi_rssi_dbm) AS n
         FROM lecturas
        WHERE estacion_id = :estacion AND ts >= :abiertas AND ts <= :hasta AND wifi_rssi_dbm IS NOT NULL
        GROUP BY ts / ${HORA_S}
        ORDER BY t`,
    )
    .all({ estacion: estacionId, desde, abiertas, hasta: Math.floor(hasta_s) }) as unknown as {
    t: number;
    v: number;
    minimo: number;
    n: number;
  }[];
}

/** La primera hora con señal WiFi guardada de una estación, en cualquier fecha. */
function primeraSenal(estacionId: number, db: DatabaseSync): number | null {
  const { t } = db
    .prepare(
      `SELECT MIN(t) AS t FROM (
         SELECT MIN(hora) AS t FROM lecturas_hora WHERE estacion_id = :estacion AND wifi_rssi_dbm_n > 0
         UNION ALL
         SELECT (MIN(ts) / ${HORA_S}) * ${HORA_S} FROM lecturas WHERE estacion_id = :estacion AND wifi_rssi_dbm IS NOT NULL)`,
    )
    .get({ estacion: estacionId }) as { t: number | null };
  return t ?? null;
}

export interface OpcionesSalud {
  /** Segundos Unix; por defecto, ahora. */
  ahora_s?: number;
  db?: DatabaseSync;
  /**
   * Si la caja lleva ahora la sonda del sustrato. Con ella, un rato sin dato hasta ahora
   * es un hueco abierto; sin ella (o sin saberlo), su periodo acaba en su último dato.
   */
  sustratoInstalado?: boolean | null;
  /** Lo mismo del sensor de luz. */
  luzInstalado?: boolean | null;
  /** Y del segundo sensor de temperatura y humedad. */
  clima2Instalado?: boolean | null;
  /** Y de las sondas de humedad del suelo: las que lleva la caja. */
  sueloInstaladas?: readonly IdSondaSuelo[];
  /** Y de las del agua: las que ha encontrado la placa. */
  aguaInstaladas?: readonly IdSondaAgua[];
  /**
   * `false` si la caja declara que no lleva SCD40: si tiene datos de cuando lo llevaba, su
   * periodo acaba en el último; si no, no sale.
   */
  scd40Instalado?: boolean | null;
  /** Las estaciones entre las que comparar; por defecto, todas las dadas de alta. */
  estaciones?: readonly Pick<Estacion, "id" | "nombre">[];
}

/** La salud de la placa de una estación en los últimos `DIAS_SALUD` días. */
export function leerSalud(estacionId: number, opciones: OpcionesSalud = {}): SaludPlaca {
  const db = opciones.db ?? dbCompartida();
  const hasta = Math.floor(opciones.ahora_s ?? Date.now() / 1000);
  const desde = hasta - DIAS_SALUD * 86_400;

  const eventos = db
    .prepare(
      `SELECT ts, tipo, datos FROM eventos
        WHERE estacion_id = ? AND ts > ? AND ts <= ?
          AND tipo IN ('fallo_sensor_inicio', 'fallo_sensor_fin', 'desconexion', 'reconexion', 'reinicio')
        ORDER BY ts, id`,
    )
    .all(estacionId, desde, hasta) as unknown as FilaEvento[];
  const cuentas = new Map<string, { fallos: number; recuperaciones: number }>();
  const cuenta = (sensor: string) => {
    let c = cuentas.get(sensor);
    if (!c) cuentas.set(sensor, (c = { fallos: 0, recuperaciones: 0 }));
    return c;
  };
  const reinicios: ReinicioSalud[] = [];
  let desconexiones = 0;
  let sin_respuesta_s = 0;
  for (const e of eventos) {
    const datos = datosDe(e.datos);
    if (e.tipo === "fallo_sensor_inicio" || e.tipo === "fallo_sensor_fin") {
      if (typeof datos.sensor !== "string") continue;
      if (e.tipo === "fallo_sensor_inicio") cuenta(datos.sensor).fallos += 1;
      else cuenta(datos.sensor).recuperaciones += 1;
    } else if (e.tipo === "desconexion") {
      desconexiones += 1;
    } else if (e.tipo === "reconexion") {
      if (typeof datos.sin_respuesta_s === "number" && datos.sin_respuesta_s > 0) sin_respuesta_s += datos.sin_respuesta_s;
    } else {
      const motivo = typeof datos.motivo === "string" ? datos.motivo : null;
      reinicios.push({
        t: e.ts,
        motivo: motivo === null ? null : textoMotivo(motivo),
        anormal: motivo === null || !MOTIVOS_NORMALES.has(motivo),
        aproximada: datos.hora_aproximada === true,
      });
    }
  }

  const filas = db
    .prepare(
      `SELECT ts, humedad_pct IS NOT NULL OR temperatura_c IS NOT NULL AS sht45, co2_ppm IS NOT NULL AS scd40,
              sustrato_c IS NOT NULL AS sustrato, luz_lux IS NOT NULL AS bh1750,
              humedad_2_pct IS NOT NULL OR temperatura_2_c IS NOT NULL AS clima_2,
              suelo_1_pct IS NOT NULL AS suelo_1, suelo_2_pct IS NOT NULL AS suelo_2,
              ph IS NOT NULL AS ph, ec_us_cm IS NOT NULL AS ec
         FROM lecturas WHERE estacion_id = ? AND ts > ? AND ts <= ? ORDER BY ts`,
    )
    .all(estacionId, desde, hasta) as unknown as { ts: number; sht45: number; scd40: number; sustrato: number; bh1750: number; clima_2: number; suelo_1: number; suelo_2: number; ph: number; ec: number }[];
  const filasDe = (campo: "sht45" | "scd40" | "sustrato"): FilaSensor[] => filas.map((f) => ({ ts: f.ts, valida: f[campo] === 1 }));
  const sensores: SaludSensor[] = [
    saludDeSensor("sht45", filasDe("sht45"), hasta, cuentas.get("sht45")),
  ];
  const sinScd40 = opciones.scd40Instalado === false;
  const ultimaCo2 = sinScd40 ? filas.findLastIndex((f) => f.scd40 === 1) : filas.length - 1;
  if (!sinScd40) sensores.push(saludDeSensor("scd40", filasDe("scd40"), hasta, cuentas.get("scd40")));
  else if (ultimaCo2 >= 0) {
    sensores.push(saludDeSensor("scd40", filasDe("scd40").slice(0, ultimaCo2 + 1), filas[ultimaCo2].ts, cuentas.get("scd40")));
  }
  // La sonda del sustrato, el sensor de luz, las de suelo y las del agua son opcionales: solo cuentan desde su primer dato
  // y, si la caja ya no los lleva (o no se sabe), hasta el último. Sin ningún dato en el
  // periodo, no salen.
  for (const [id, instalado] of [
    [ORIGEN_SUSTRATO, opciones.sustratoInstalado],
    [ORIGEN_BH1750, opciones.luzInstalado],
    [ORIGEN_CLIMA_2, opciones.clima2Instalado],
    ["suelo_1", opciones.sueloInstaladas?.includes("suelo_1")],
    ["suelo_2", opciones.sueloInstaladas?.includes("suelo_2")],
    ["ph", opciones.aguaInstaladas?.includes("ph")],
    ["ec", opciones.aguaInstaladas?.includes("ec")],
  ] as const) {
    const primera = filas.findIndex((f) => f[id] === 1);
    if (primera < 0) continue;
    const loLleva = instalado === true;
    const ultima = loLleva ? filas.length - 1 : filas.findLastIndex((f) => f[id] === 1);
    const suyas = filas.slice(primera, ultima + 1).map((f) => ({ ts: f.ts, valida: f[id] === 1 }));
    sensores.push(saludDeSensor(id, suyas, loLleva ? hasta : filas[ultima].ts, cuentas.get(id)));
  }

  const horasWifi = leerSerieWifi(estacionId, desde, hasta, db);
  const muestras = horasWifi.reduce((n, h) => n + h.n, 0);
  const wifi: SaludWifi = {
    serie: horasWifi.map((h) => ({ t: h.t, v: h.v })),
    media_dbm: muestras === 0 ? null : horasWifi.reduce((s, h) => s + h.v * h.n, 0) / muestras,
    minimo_dbm: horasWifi.length === 0 ? null : Math.min(...horasWifi.map((h) => h.minimo)),
    datos_desde: primeraSenal(estacionId, db),
    desconexiones,
    sin_respuesta_s,
  };

  const otras = (opciones.estaciones ?? listarEstaciones(db)).filter((e) => e.id !== estacionId);
  const propias = otras.length > 0 ? leerHorasComparables(estacionId, desde, hasta, db) : [];
  const comparaciones = otras.map((otra) => ({
    otra: { id: otra.id, nombre: otra.nombre },
    variables: compararHoras(propias, leerHorasComparables(otra.id, desde, hasta, db)).filter(
      (v) => !(sinScd40 && v.variable === "co2" && v.horas === 0),
    ),
  }));

  return {
    desde,
    hasta,
    primera_lectura: filas[0]?.ts ?? null,
    sensores,
    bus: cuentas.get(ORIGEN_BUS) ?? { fallos: 0, recuperaciones: 0 },
    wifi,
    reinicios,
    comparaciones,
  };
}

/** Lo que vale una salud ya calculada: las lecturas se guardan una vez por minuto. */
export const VIGENCIA_SALUD_MS = 60_000;

const cache = new WeakMap<DatabaseSync, Map<string, { caduca: number; salud: SaludPlaca }>>();

/**
 * `leerSalud` con memoria de un minuto por estación: la ficha se refresca cada 5 s y
 * recorrer 30 días de lecturas por minuto en cada refresco no aporta nada.
 */
export function saludDeLaPlaca(estacionId: number, opciones: Omit<OpcionesSalud, "ahora_s" | "estaciones"> = {}): SaludPlaca {
  const db = opciones.db ?? dbCompartida();
  let porEstacion = cache.get(db);
  if (!porEstacion) cache.set(db, (porEstacion = new Map()));
  const clave = `${estacionId}:${String(opciones.sustratoInstalado ?? null)}:${String(opciones.luzInstalado ?? null)}:${String(opciones.clima2Instalado ?? null)}:${[...(opciones.sueloInstaladas ?? []), ...(opciones.aguaInstaladas ?? [])].join("+")}:${String(opciones.scd40Instalado ?? null)}`;
  const ahora = Date.now();
  const guardada = porEstacion.get(clave);
  if (guardada && guardada.caduca > ahora) return guardada.salud;
  const salud = leerSalud(estacionId, { ...opciones, db });
  porEstacion.set(clave, { caduca: ahora + VIGENCIA_SALUD_MS, salud });
  return salud;
}

/** Los reinicios como marcas verticales de la gráfica de la señal. */
export function marcasReinicios(reinicios: readonly ReinicioSalud[]): MarcaGrafica[] {
  return reinicios.map((r) => ({
    t: r.t,
    tipo: "reinicio",
    etiqueta: `Reinicio${r.motivo ? `: ${r.motivo}` : ""}${r.aproximada ? " (hora aproximada)" : ""}`,
  }));
}
