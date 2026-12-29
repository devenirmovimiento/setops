// El resumen del día y las cuentas atrás del panel de inicio (src/app/panel-inicio.tsx).
//
// - Resumen del día: las tareas que tocan hoy (y las vencidas), los cambios de fase de los
//   próximos días y lo que cada caja estuvo fuera de consigna en las últimas 24 h («caja2 estuvo
//   fría 3 h esta noche»). El panel lo enseña en una lista corta (`gruposResumenDia`); el resumen
//   de la mañana que se envía por los canales de aviso (src/lib/resumen-tareas.ts) usa los
//   textos de `componerResumenDia`.
// - Depósito: las horas de atomizador que le quedan (lo que aguanta, de Mantenimiento, menos
//   lo gastado desde el último relleno apuntado) y, al ritmo de los últimos días, cuántos
//   días son, del día que más gastó al que menos.
// - Próxima oleada: la de `proximasOleadas` (src/lib/tablero-rendimiento.ts), como cuenta
//   atrás en días con su margen.
//
// Regla: sin datos suficientes no se da un número, se dice por qué. Un depósito sin relleno
// apuntado no sabe desde cuándo gasta; un ritmo con menos de `MINIMO_DIAS_RITMO` días con
// dato no vale; una oleada con menos de `MINIMO_INTERVALOS_OLEADA` intervalos reales en que
// basarse no tiene margen.
//
// Las funciones `componer…` y `cuenta…` son puras (los tests las prueban sin base); las de
// `datos…` leen la base, siempre de todas las cajas a la vez. Lo caro va en caché, porque el panel
// se repinta cada pocos segundos: las fichas de rendimiento, un minuto; lo fuera de consigna, cinco;
// el ritmo del depósito, diez.

import type { DatabaseSync } from "node:sqlite";
import { db as dbCompartida } from "./db";
import { formatoFecha } from "./fechas";
import { estacionesConAnadidas, sqlFraccionAnadidas } from "./historico";
import { estadosMantenimientoEnCache } from "./mantenimiento";
import { fichasRendimiento, proximasOleadas, type EstimacionOleada } from "./tablero-rendimiento";
import { inicioDelDia, sumarDias } from "./tareas";
import { instanteLocal, partesLocales } from "./zona-horaria";

/** Minutos fuera de consigna en 24 h a partir de los cuales una caja sale en el resumen. */
export const MINIMO_FUERA_MIN = 60;
/** Días con los que se busca un cambio de fase para el resumen (hoy incluido). */
export const DIAS_FASES = 7;
/** Días hacia atrás con que se calcula el ritmo de gasto del depósito. */
export const DIAS_RITMO = 7;
/** Por debajo de estos días (de 24 h) con dato de los atomizadores, no hay ritmo. */
export const MINIMO_DIAS_RITMO = 2;
/** Un día cuenta para el ritmo si tiene al menos estas horas con dato. */
const MINIMO_HORAS_DIA = 12;
/** Por debajo de estos intervalos entre oleadas reales, la estimación no tiene margen. */
export const MINIMO_INTERVALOS_OLEADA = 2;

/** Cajas fuera de consigna que el resumen nombra una a una; con más, las que más tiempo y el resto contadas. */
export const MAXIMO_CAJAS_FUERA = 3;
/** Cambios de fase que el resumen nombra uno a uno; con más, los primeros y el resto contados. */
export const MAXIMO_FASES = 3;

const DIA_S = 86_400;

// ------------------------------------------------------------ resumen del día

export type VariableFuera = "temperatura" | "humedad" | "co2";
export type SentidoFuera = "bajo" | "alto";

/** Lo que una caja estuvo fuera de consigna, de una variable y en un sentido, en las últimas 24 h. */
export interface FueraDeConsigna {
  estacion_id: number;
  nombre: string;
  variable: VariableFuera;
  sentido: SentidoFuera;
  minutos: number;
  /** De esos, los de esta noche (de las 22:00 a las 8:00). */
  minutos_noche: number;
}

export interface DatosResumenDia {
  tareas: { hoy: number; vencidas: number };
  fases: { cultivo_id: number; cultivo: string; fase: string; cuando: number }[];
  alertas: number;
  fuera: FueraDeConsigna[];
}

/** Un trozo de la frase: su texto y adónde lleva. */
export interface ParteResumen {
  clave: string;
  texto: string;
  href: string;
}

/** «fría», «demasiado húmeda»…: cómo estuvo una caja fuera de consigna. */
export const ADJETIVO_FUERA: Record<`${VariableFuera}-${SentidoFuera}`, string> = {
  "temperatura-bajo": "fría",
  "temperatura-alto": "demasiado caliente",
  "humedad-bajo": "seca",
  "humedad-alto": "demasiado húmeda",
  "co2-bajo": "con poco CO₂",
  "co2-alto": "con el CO₂ alto",
};

/** «3 h», «1 h 30 min», redondeado a la media hora (como mucho, una hora entera). */
export function textoHoras(minutos: number): string {
  const medias = Math.max(1, Math.round(minutos / 30));
  const h = Math.floor(medias / 2);
  if (h === 0) return "30 min";
  return medias % 2 === 1 ? `${h} h 30 min` : `${h} h`;
}

/** «hoy», «mañana», «el jueves» (esta semana) o «el 17 dic». */
export function diaRelativo(t_s: number, ahora_s: number, zona: string): string {
  const dias = Math.round((inicioDelDia(t_s, zona) - inicioDelDia(ahora_s, zona)) / DIA_S);
  if (dias <= 0) return "hoy";
  if (dias === 1) return "mañana";
  if (dias < 7) return `el ${formatoFecha("diaSemanaLargo", zona).format(new Date(t_s * 1000))}`;
  return `el ${formatoFecha("corta", zona).format(new Date(t_s * 1000))}`;
}

const cuenta = (n: number, uno: string, varios: string) => (n === 1 ? `1 ${uno}` : `${n} ${varios}`);

/** «esta noche» si casi todo (dos tercios o más) fue de noche; si no, «en las últimas 24 h». */
const cuandoFuera = (f: FueraDeConsigna) => (f.minutos_noche * 3 >= f.minutos * 2 ? "esta noche" : "en las últimas 24 h");

/**
 * Lo que cuenta de cada caja fuera de consigna (`MINIMO_FUERA_MIN` o más), agrupado por caja
 * y con lo que más tiempo duró primero.
 */
export function fueraPorCaja(fuera: readonly FueraDeConsigna[]): Map<number, FueraDeConsigna[]> {
  const porCaja = new Map<number, FueraDeConsigna[]>();
  for (const f of fuera.filter((x) => x.minutos >= MINIMO_FUERA_MIN)) {
    porCaja.set(f.estacion_id, [...(porCaja.get(f.estacion_id) ?? []), f]);
  }
  for (const lista of porCaja.values()) lista.sort((a, b) => b.minutos - a.minutos);
  return porCaja;
}

/**
 * Los trozos del resumen, en orden: tareas, cambios de fase, cajas fuera de consigna y
 * alertas. Vacío si no hay nada que contar.
 */
export function componerResumenDia(d: DatosResumenDia, ahora_s: number, zona: string): ParteResumen[] {
  const partes: ParteResumen[] = [];
  if (d.tareas.hoy > 0 || d.tareas.vencidas > 0) {
    const hoy = d.tareas.hoy > 0 ? cuenta(d.tareas.hoy, "tarea", "tareas") : "";
    const vencidas = d.tareas.vencidas > 0 ? cuenta(d.tareas.vencidas, "vencida", "vencidas") : "";
    partes.push({
      clave: "tareas",
      texto: hoy && vencidas ? `${hoy} y ${vencidas}` : hoy || (d.tareas.vencidas === 1 ? "1 tarea vencida" : `${d.tareas.vencidas} tareas vencidas`),
      href: "/tareas",
    });
  }
  // Con muchos cultivos, los primeros cambios de fase (vienen por fecha) y los demás contados.
  const fases = d.fases.length > MAXIMO_FASES ? d.fases.slice(0, MAXIMO_FASES - 1) : d.fases;
  for (const f of fases) {
    partes.push({
      clave: `fase-${f.cultivo_id}-${f.cuando}`,
      texto: `${f.cultivo} pasa a ${f.fase} ${diaRelativo(f.cuando, ahora_s, zona)}`,
      href: `/cultivos/${f.cultivo_id}`,
    });
  }
  if (fases.length < d.fases.length) {
    partes.push({ clave: "fases-mas", texto: `otros ${d.fases.length - fases.length} cambios de fase esta semana`, href: "/calendario" });
  }
  // Con muchas cajas, una frase por caja es un párrafo de 40 líneas: se nombran las que más
  // tiempo estuvieron fuera y las demás se cuentan, con un enlace a «Estaciones».
  const fuera = [...fueraPorCaja(d.fuera)];
  const nombradas =
    fuera.length > MAXIMO_CAJAS_FUERA
      ? [...fuera].sort((a, b) => b[1][0].minutos - a[1][0].minutos).slice(0, MAXIMO_CAJAS_FUERA - 1)
      : fuera;
  for (const [id, lista] of nombradas) {
    const trozos = lista
      .slice(0, 2)
      .map((f) => `${ADJETIVO_FUERA[`${f.variable}-${f.sentido}`]} ${textoHoras(f.minutos)} ${cuandoFuera(f)}`);
    partes.push({ clave: `fuera-${id}`, texto: `${lista[0].nombre} estuvo ${trozos.join(" y ")}`, href: `/estaciones/${id}/historico` });
  }
  if (nombradas.length < fuera.length) {
    const mas = fuera.length - nombradas.length;
    partes.push({ clave: "fuera-mas", texto: `otras ${mas} cajas estuvieron fuera de consigna`, href: "/estaciones" });
  }
  if (d.alertas > 0) {
    partes.push({ clave: "alertas", texto: cuenta(d.alertas, "alerta activa", "alertas activas"), href: "#que-toca" });
  }
  return partes;
}

/** Líneas que ocupan como mucho los asuntos del resumen en el panel, entre los dos grupos. */
export const MAXIMO_LINEAS_RESUMEN = 5;
/** De esas, las de «Qué hacer» cuando los dos grupos tienen más de lo que cabe. */
const LINEAS_QUE_HACER = 3;

/** Un trozo de texto de una línea; con `cifra`, lo importante (va en negrita). */
export type TrozoResumen = string | { cifra: string };

/** Una línea de la lista: un solo enlace y, detrás, lo que se dice de ello. */
export interface AsuntoResumen {
  clave: string;
  tipo: "tareas" | "fase" | "caja";
  href: string;
  enlace: TrozoResumen[];
  resto: TrozoResumen[];
  /** En la línea que cuenta los asuntos que no caben («y 3 cajas más»), cuántos son. */
  fuera?: number;
}

export interface GrupoResumen {
  grupo: "hacer" | "cajas";
  rotulo: string;
  asuntos: AsuntoResumen[];
}

/** Los primeros `lineas - 1` asuntos y, en la última línea, cuántos quedan; si caben todos, todos. */
function recortar(asuntos: AsuntoResumen[], lineas: number, resto: Pick<AsuntoResumen, "clave" | "tipo" | "href"> & { texto: string }): AsuntoResumen[] {
  if (asuntos.length <= lineas) return asuntos;
  const { texto, ...comun } = resto;
  const fuera = asuntos.length - (lineas - 1);
  return [...asuntos.slice(0, lineas - 1), { ...comun, enlace: ["y ", { cifra: String(fuera) }, ` ${texto}`], resto: [], fuera }];
}

/**
 * El resumen del día del panel, en dos grupos: «Qué hacer» (tareas y cambios de fase) y «Cómo han
 * ido las cajas» (las que estuvieron fuera de consigna, primero la que más tiempo). Entre los dos,
 * `MAXIMO_LINEAS_RESUMEN` líneas como mucho, contando la que dice cuántos asuntos quedan fuera; las
 * que un grupo no usa, las aprovecha el otro. Un grupo sin nada no sale. Las alertas no van aquí:
 * las cuenta la línea de debajo y están en «Qué toca ahora».
 */
export function gruposResumenDia(d: Pick<DatosResumenDia, "tareas" | "fases" | "fuera">, ahora_s: number, zona: string): GrupoResumen[] {
  const hacer: AsuntoResumen[] = [];
  const { hoy, vencidas } = d.tareas;
  if (hoy > 0 || vencidas > 0) {
    const deHoy: TrozoResumen[] = hoy > 0 ? [{ cifra: String(hoy) }, hoy === 1 ? " tarea para hoy" : " tareas para hoy"] : [];
    const deAntes: TrozoResumen[] = vencidas > 0 ? [{ cifra: String(vencidas) }, `${hoy > 0 ? "" : vencidas === 1 ? " tarea" : " tareas"}${vencidas === 1 ? " vencida" : " vencidas"}`] : [];
    hacer.push({ clave: "tareas", tipo: "tareas", href: "/tareas", enlace: [...deHoy, ...(hoy > 0 && vencidas > 0 ? [" y "] : []), ...deAntes], resto: [] });
  }
  for (const f of d.fases) {
    hacer.push({
      clave: `fase-${f.cultivo_id}-${f.cuando}`,
      tipo: "fase",
      href: `/cultivos/${f.cultivo_id}`,
      enlace: [f.cultivo],
      resto: [` pasa a ${f.fase} `, { cifra: diaRelativo(f.cuando, ahora_s, zona) }],
    });
  }
  const cajas = [...fueraPorCaja(d.fuera)]
    .sort((a, b) => b[1][0].minutos - a[1][0].minutos)
    .map(
      ([id, lista]): AsuntoResumen => ({
        clave: `fuera-${id}`,
        tipo: "caja",
        href: `/estaciones/${id}/historico`,
        enlace: [lista[0].nombre],
        resto: lista
          .slice(0, 2)
          .flatMap((f, i): TrozoResumen[] => [`${i === 0 ? " estuvo" : " y"} ${ADJETIVO_FUERA[`${f.variable}-${f.sentido}`]} `, { cifra: textoHoras(f.minutos) }, ` ${cuandoFuera(f)}`]),
      }),
    );
  const paraCajas = Math.min(cajas.length, Math.max(MAXIMO_LINEAS_RESUMEN - LINEAS_QUE_HACER, MAXIMO_LINEAS_RESUMEN - hacer.length));
  const grupos: GrupoResumen[] = [
    {
      grupo: "hacer",
      rotulo: "Qué hacer",
      asuntos: recortar(hacer, MAXIMO_LINEAS_RESUMEN - paraCajas, { clave: "fases-mas", tipo: "fase", href: "/calendario", texto: "cambios de fase más" }),
    },
    {
      grupo: "cajas",
      rotulo: "Cómo han ido las cajas",
      asuntos: recortar(cajas, paraCajas, { clave: "fuera-mas", tipo: "caja", href: "/estaciones", texto: "cajas más fuera de consigna" }),
    },
  ];
  return grupos.filter((g) => g.asuntos.length > 0);
}

/** Inicio y fin de «esta noche»: de las 22:00 de ayer a las 8:00 de hoy (o hasta ahora). */
export function ventanaNoche(ahora_s: number, zona: string): { desde_s: number; hasta_s: number } {
  const p = partesLocales(ahora_s, zona);
  // Antes de las 22:00, la noche es la de ayer a hoy; desde las 22:00, la que empieza hoy.
  const base = p.hora >= 22 ? 0 : -1;
  const desde_s = instanteLocal(p.anio, p.mes, p.dia + base, 22, zona);
  return { desde_s, hasta_s: Math.min(ahora_s, instanteLocal(p.anio, p.mes, p.dia + base + 1, 8, zona)) };
}

const CONDICION: Record<`${VariableFuera}-${SentidoFuera}`, string | null> = {
  "temperatura-bajo": "temperatura_c < t_objetivo_c - t_banda_c",
  "temperatura-alto": "temperatura_c > t_objetivo_c + t_banda_c",
  "humedad-bajo": "humedad_pct < hr_objetivo_pct - hr_banda_pct",
  "humedad-alto": "humedad_pct > hr_objetivo_pct + hr_banda_pct",
  // El CO₂ solo tiene máximo.
  "co2-bajo": null,
  "co2-alto": "co2_ppm > co2_maximo_ppm",
};

/**
 * Los minutos de cada caja fuera de consigna en las últimas 24 h, con la consigna guardada
 * en cada lectura (como el tiempo en consigna de src/lib/estadisticas.ts). Solo las
 * combinaciones con algún minuto fuera. Con una sola consulta para todas las cajas; recorre un día
 * de lecturas por minuto de cada una, así que el panel usa `fueraDeConsignaEnCache`.
 */
export function fueraDeConsigna(
  estaciones: readonly { id: number; nombre: string }[],
  ahora_s: number,
  zona: string,
  db: DatabaseSync = dbCompartida(),
): FueraDeConsigna[] {
  const noche = ventanaNoche(ahora_s, zona);
  const claves = (Object.keys(CONDICION) as (keyof typeof CONDICION)[]).filter((k) => CONDICION[k] !== null);
  const consulta = db.prepare(
    `SELECT estacion_id, ${claves
      .map(
        (k, i) =>
          `COALESCE(SUM(CASE WHEN ${CONDICION[k]} THEN 1 ELSE 0 END), 0) AS t${i},
           COALESCE(SUM(CASE WHEN ts >= :noche_desde AND ts < :noche_hasta AND ${CONDICION[k]} THEN 1 ELSE 0 END), 0) AS n${i}`,
      )
      .join(",\n")}
       FROM lecturas WHERE estacion_id IN (SELECT value FROM json_each(:ids)) AND ts >= :desde AND ts < :hasta
      GROUP BY estacion_id`,
  );
  const filas = consulta.all({
    ids: JSON.stringify(estaciones.map((e) => e.id)),
    desde: ahora_s - DIA_S,
    hasta: ahora_s + 1,
    noche_desde: noche.desde_s,
    noche_hasta: noche.hasta_s,
  }) as Record<string, number>[];
  const porCaja = new Map(filas.map((f) => [Number(f.estacion_id), f]));
  return estaciones.flatMap((e) => {
    const f = porCaja.get(e.id);
    if (!f) return [];
    return claves.flatMap((k, i): FueraDeConsigna[] => {
      const minutos = Number(f[`t${i}`]);
      if (minutos === 0) return [];
      const [variable, sentido] = k.split("-") as [VariableFuera, SentidoFuera];
      return [{ estacion_id: e.id, nombre: e.nombre, variable, sentido, minutos, minutos_noche: Number(f[`n${i}`]) }];
    });
  });
}

/**
 * `fueraDeConsigna` con caché de cinco minutos: con 50 cajas son unas 72 000 filas, y el resumen
 * redondea a la media hora. `lecturas_hora` no vale para esto: guarda la media de la hora, no
 * cuántos de sus minutos estuvieron fuera de la banda.
 */
export function fueraDeConsignaEnCache(
  estaciones: readonly { id: number; nombre: string }[],
  ahora_s: number,
  zona: string,
  db: DatabaseSync = dbCompartida(),
): FueraDeConsigna[] {
  const clave = `${zona}|${estaciones.map((e) => e.id).join()}`;
  const nombres = new Map(estaciones.map((e) => [e.id, e.nombre]));
  return enCache((global_.__setopsCacheFuera ??= new WeakMap()), db, "fuera", clave, ahora_s * 1000, () => fueraDeConsigna(estaciones, ahora_s, zona, db), CACHE_FUERA_MS)
    .map((f) => ({ ...f, nombre: nombres.get(f.estacion_id) ?? f.nombre }));
}

/** Lo que necesita el resumen del día, leído de la base. `alertas`, las activas que ya tiene el panel. */
export function datosResumenDia(
  estaciones: readonly { id: number; nombre: string }[],
  fases: readonly { cultivo_id: number; cultivo: string; fase: string; cuando: number }[],
  alertas: number,
  ahora_s: number,
  zona: string,
  db: DatabaseSync = dbCompartida(),
): DatosResumenDia {
  const hoy = inicioDelDia(ahora_s, zona);
  const t = db
    .prepare(
      `SELECT COALESCE(SUM(vence = ?), 0) AS hoy, COALESCE(SUM(vence < ?), 0) AS vencidas
         FROM tareas WHERE hecha_en IS NULL AND borrada_en IS NULL AND vence IS NOT NULL`,
    )
    .get(hoy, hoy) as { hoy: number; vencidas: number };
  const hasta = sumarDias(ahora_s, DIAS_FASES, zona);
  return {
    tareas: { hoy: Number(t.hoy), vencidas: Number(t.vencidas) },
    fases: fases.filter((f) => f.cuando < hasta),
    alertas,
    fuera: fueraDeConsignaEnCache(estaciones, ahora_s, zona, db),
  };
}

// ------------------------------------------------------------ depósito

/** El ritmo de gasto del depósito: horas de atomizador al día, de los últimos días con dato. */
export interface RitmoDeposito {
  /** Días (de 24 h, contando hacia atrás desde ahora) con dato suficiente. */
  dias: number;
  /** Media de todo el tramo con dato, en horas de atomizador al día. */
  tipico: number;
  /** El día que menos y el que más gastó, en horas al día. */
  minimo: number;
  maximo: number;
}

export type CuentaDeposito =
  /** Sin capacidad puesta en Mantenimiento: no se sabe cuánto aguanta. */
  | { tipo: "sin-capacidad" }
  /** Nunca se ha apuntado un relleno: no se sabe desde cuándo gasta. */
  | { tipo: "sin-relleno"; capacidad_h: number }
  /** Ya ha gastado lo que aguanta. */
  | { tipo: "agotado"; capacidad_h: number; gastado_h: number }
  | {
      tipo: "estimacion";
      capacidad_h: number;
      quedan_h: number;
      /** En días, al ritmo típico, y su margen (del día que más gastó al que menos). `null` sin ritmo fiable. */
      dias: { tipico: number; desde: number; hasta: number | null } | null;
      /** Por qué no hay días, si no los hay. */
      sin_dias: "pocos-datos" | "sin-gasto" | null;
    };

/** La cuenta atrás del depósito, a partir de su mantenimiento y de su ritmo. */
export function cuentaDeposito(
  deposito: { capacidad_h: number | null; ultimo_relleno: number | null; gastado_h: number },
  ritmo: RitmoDeposito | null,
): CuentaDeposito {
  if (deposito.capacidad_h === null) return { tipo: "sin-capacidad" };
  const capacidad_h = deposito.capacidad_h;
  if (deposito.ultimo_relleno === null) return { tipo: "sin-relleno", capacidad_h };
  const quedan_h = capacidad_h - deposito.gastado_h;
  if (quedan_h <= 0) return { tipo: "agotado", capacidad_h, gastado_h: deposito.gastado_h };
  if (ritmo === null || ritmo.dias < MINIMO_DIAS_RITMO) return { tipo: "estimacion", capacidad_h, quedan_h, dias: null, sin_dias: "pocos-datos" };
  if (ritmo.tipico <= 0) return { tipo: "estimacion", capacidad_h, quedan_h, dias: null, sin_dias: "sin-gasto" };
  return {
    tipo: "estimacion",
    capacidad_h,
    quedan_h,
    dias: {
      tipico: quedan_h / ritmo.tipico,
      desde: quedan_h / ritmo.maximo,
      // El día que menos gastó no gastó nada: no hay tope.
      hasta: ritmo.minimo > 0 ? quedan_h / ritmo.minimo : null,
    },
    sin_dias: null,
  };
}

/**
 * El ritmo de gasto de los atomizadores en los últimos `DIAS_RITMO` días: cada tramo de 24 h
 * hacia atrás desde ahora cuenta si tiene al menos `MINIMO_HORAS_DIA` horas con dato, y su
 * gasto se escala a 24 h. Lo mismo que «horas de atomizador» de Mantenimiento: el más usado
 * de cada minuto, también los añadidos con función `humedad`. `null` sin ningún día con dato.
 */
export function ritmoDeposito(estacionId: number, ahora_s: number, db: DatabaseSync = dbCompartida()): RitmoDeposito | null {
  return ritmosDeposito([estacionId], ahora_s, db).get(estacionId)!;
}

/** `ritmoDeposito` de varias cajas, por id, con una sola consulta. Todas están en el mapa. */
export function ritmosDeposito(estacionIds: readonly number[], ahora_s: number, db: DatabaseSync = dbCompartida()): Map<number, RitmoDeposito | null> {
  if (estacionIds.length === 0) return new Map();
  const conAnadidas = estacionesConAnadidas(estacionIds, "humedad", db).size > 0;
  const anadida = conAnadidas ? `, COALESCE(${sqlFraccionAnadidas("humedad")}, 0)` : "";
  const filas = db
    .prepare(
      `SELECT estacion_id, CAST((:hasta - ts) / ${DIA_S} AS INTEGER) AS dia,
              SUM(MAX(COALESCE(atomizador_a_on, 0), COALESCE(atomizador_b_on, 0)${anadida})) AS gasto,
              COUNT(*) AS minutos
         FROM lecturas
        WHERE estacion_id IN (SELECT value FROM json_each(:ids)) AND ts > :desde AND ts <= :hasta
          AND (atomizador_a_on IS NOT NULL OR atomizador_b_on IS NOT NULL)
        GROUP BY estacion_id, dia`,
    )
    .all({ ids: JSON.stringify(estacionIds), desde: ahora_s - DIAS_RITMO * DIA_S, hasta: ahora_s }) as unknown as (DiaDeGasto & { estacion_id: number })[];
  return new Map(estacionIds.map((id) => [id, ritmoDeDias(filas.filter((f) => Number(f.estacion_id) === id))]));
}

interface DiaDeGasto {
  gasto: number;
  minutos: number;
}

function ritmoDeDias(filas: readonly DiaDeGasto[]): RitmoDeposito | null {
  const dias = filas.filter((f) => Number(f.minutos) >= MINIMO_HORAS_DIA * 60);
  if (dias.length === 0) return null;
  const alDia = dias.map((f) => (Number(f.gasto) / Number(f.minutos)) * 24);
  const gasto = dias.reduce((s, f) => s + Number(f.gasto), 0);
  const minutos = dias.reduce((s, f) => s + Number(f.minutos), 0);
  return { dias: dias.length, tipico: (gasto / minutos) * 24, minimo: Math.min(...alDia), maximo: Math.max(...alDia) };
}

// Por base de datos: los tests abren varias y repiten ids.
type Cache<T> = WeakMap<DatabaseSync, Map<string, { en: number; version: string; valor: T }>>;
const global_ = globalThis as unknown as {
  __setopsCacheRitmo?: Cache<Map<number, RitmoDeposito | null>>;
  __setopsCacheFuera?: Cache<FueraDeConsigna[]>;
  __setopsCacheOleadas?: Cache<Map<number, EstimacionOleada>>;
};
const CACHE_MS = 60_000;
const CACHE_FUERA_MS = 5 * 60_000;
/** El ritmo es la media de una semana: diez minutos más o menos no lo mueven. */
const CACHE_RITMO_MS = 10 * 60_000;

/** Lo de `clave`, si se calculó hace menos de `duracion_ms` (un minuto) y con la misma `version` de los datos. */
function enCache<T>(caches: Cache<T>, db: DatabaseSync, clave: string, version: string, ahora_ms: number, calcular: () => T, duracion_ms = CACHE_MS): T {
  let cache = caches.get(db);
  if (!cache) caches.set(db, (cache = new Map()));
  const g = cache.get(clave);
  if (g && g.version === version && ahora_ms >= g.en && ahora_ms - g.en < duracion_ms) return g.valor;
  const valor = calcular();
  cache.set(clave, { en: ahora_ms, version, valor });
  return valor;
}

/** La cuenta atrás del depósito de una caja, con su ritmo en caché. */
export function datosDeposito(estacionId: number, ahora_s: number, db: DatabaseSync = dbCompartida()): CuentaDeposito {
  return datosDepositos([estacionId], ahora_s, db).get(estacionId)!;
}

/** `datosDeposito` de varias cajas, por id, con las mismas consultas sean dos o cincuenta. Todas están en el mapa. */
export function datosDepositos(estacionIds: readonly number[], ahora_s: number, db: DatabaseSync = dbCompartida()): Map<number, CuentaDeposito> {
  const estados = estadosMantenimientoEnCache(estacionIds, { db, ahora: ahora_s * 1000, tipos: ["deposito"] });
  const conCuenta = estacionIds.filter((id) => {
    const m = estados.get(id)![0];
    return m && m.umbral !== null && m.ultimo !== null;
  });
  const ritmos = enCache(
    (global_.__setopsCacheRitmo ??= new WeakMap()),
    db,
    // Una entrada por grupo de cajas: el panel pregunta por todas y la ficha de una, solo por ella.
    conCuenta.length === 1 ? String(conCuenta[0]) : "varias",
    conCuenta.join(),
    ahora_s * 1000,
    () => ritmosDeposito(conCuenta, ahora_s, db),
    CACHE_RITMO_MS,
  );
  return new Map(
    estacionIds.map((id): [number, CuentaDeposito] => {
      const m = estados.get(id)![0];
      if (!m || m.umbral === null) return [id, { tipo: "sin-capacidad" }];
      if (m.ultimo === null) return [id, { tipo: "sin-relleno", capacidad_h: m.umbral }];
      return [id, cuentaDeposito({ capacidad_h: m.umbral, ultimo_relleno: m.ultimo.fecha, gastado_h: m.uso }, ritmos.get(id) ?? null)];
    }),
  );
}

// ------------------------------------------------------------ próxima oleada

export type CuentaOleada =
  /** En fructificación, pero aún sin ninguna oleada cosechada. */
  | { tipo: "sin-cosechas" }
  /** Hay oleadas, pero menos de `MINIMO_INTERVALOS_OLEADA` intervalos en que basarse. */
  | { tipo: "pocos-datos"; siguiente: number; intervalos: number }
  | {
      tipo: "estimacion";
      siguiente: number;
      /** Días desde hoy hasta el principio y el final del rango (negativos si ya han pasado). */
      desde_dias: number;
      hasta_dias: number;
      tipico_dias: number;
      estado: "por-venir" | "en-rango" | "pasada";
      intervalos: number;
      desde_s: number;
      hasta_s: number;
    };

/** La cuenta atrás de la próxima oleada de un cultivo a partir de su estimación (o de no tenerla). */
export function cuentaOleada(e: EstimacionOleada | null): CuentaOleada {
  if (e === null) return { tipo: "sin-cosechas" };
  const siguiente = e.ultima_oleada + 1;
  const intervalos = e.base ? e.base.propios.length + e.base.ajenos.length : 0;
  if (!e.base || intervalos < MINIMO_INTERVALOS_OLEADA) return { tipo: "pocos-datos", siguiente, intervalos };
  return {
    tipo: "estimacion",
    siguiente,
    desde_dias: e.base.minimo - e.dias_desde_ultima,
    hasta_dias: e.base.maximo - e.dias_desde_ultima,
    tipico_dias: Math.round(e.base.tipico - e.dias_desde_ultima),
    estado: e.base.estado,
    intervalos,
    desde_s: e.base.desde_s,
    hasta_s: e.base.hasta_s,
  };
}

/** «en 3–6 días (lo típico, 4)», «puede llegar ya: hasta en 2 días», «se retrasa 3 días». */
export function textoCuentaOleada(c: Extract<CuentaOleada, { tipo: "estimacion" }>): string {
  const dias = (n: number) => (n === 1 ? "1 día" : `${n} días`);
  if (c.estado === "pasada") return `se retrasa: su rango acabó hace ${dias(-c.hasta_dias)}`;
  if (c.estado === "en-rango") return c.hasta_dias === 0 ? "puede llegar ya: hoy es el último día de su rango" : `puede llegar ya, como mucho en ${dias(c.hasta_dias)}`;
  const tipico = c.tipico_dias > c.desde_dias && c.tipico_dias < c.hasta_dias ? ` (lo típico, ${c.tipico_dias})` : "";
  return c.desde_dias === c.hasta_dias ? `en ${dias(c.desde_dias)}` : `en ${c.desde_dias}–${dias(c.hasta_dias)}${tipico}`;
}

/**
 * Las estimaciones de la próxima oleada de los cultivos en curso, por id de cultivo. Con
 * caché de un minuto que se invalida al apuntar algo en un diario o al crear o cerrar un cultivo.
 */
export function oleadasEnCurso(zona: string, ahora_s: number, db: DatabaseSync = dbCompartida()): Map<number, EstimacionOleada> {
  const f = db
    .prepare(
      `SELECT (SELECT COALESCE(MAX(id), 0) FROM anotaciones) AS a,
              (SELECT COALESCE(SUM(borrada_en IS NULL), 0) FROM anotaciones WHERE tipo = 'cosecha') AS c,
              (SELECT COALESCE(MAX(id), 0) FROM cultivos) AS u,
              (SELECT COUNT(*) FROM cultivos WHERE fin IS NULL) AS e`,
    )
    .get() as Record<string, number>;
  const version = `${f.a}|${f.c}|${f.u}|${f.e}|${inicioDelDia(ahora_s, zona)}`;
  return enCache((global_.__setopsCacheOleadas ??= new WeakMap()), db, zona, version, ahora_s * 1000, () => {
    const fichas = fichasRendimiento(zona, ahora_s, db);
    return new Map(proximasOleadas(fichas.filter((x) => x.en_curso), fichas, zona, ahora_s).map((e) => [e.id, e]));
  });
}
