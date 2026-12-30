// Informe semanal de cada estación: lo que pasó de lunes a domingo (en la zona de
// SETOPS_TZ) con el clima, los actuadores, las alertas, los reinicios y el cultivo en
// curso. Lo enseña la página /informes y, los lunes a las 08:00, el planificador de este
// archivo lo manda como texto por los canales de notificación (src/lib/canales-alerta.ts).
//
// El envío sale una sola vez por semana aunque haya dos procesos de la web sobre la misma
// base (despliegue rodante) o la web se reinicie: la última semana enviada se guarda en
// `ajustes_web` y se apunta con una sola sentencia condicional antes de enviar, bajo el
// cerrojo de src/lib/lider.ts. Si la web estaba apagada el lunes, lo manda al arrancar
// mientras no hayan pasado dos días desde las 08:00 del lunes. Lo que no sale por un canal
// tras tres intentos se reintenta en las vueltas siguientes, con espera creciente, dentro de
// esos mismos dos días; al acabarse, queda un suceso en la actividad
// (src/lib/envios-pendientes.ts).

import { randomUUID } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import { datosDePartida, hayConsumo, lineaSalida, textoAgua, textoCoste, textoEnergia } from "./actividad";
import { actividadEstacion } from "./actividad-datos";
import { nombreSalida } from "./api-estacion/tipos";
import { canalesDesdeEntorno, describirErrorCanal, type Canal, type Notificacion } from "./canales-alerta";
import { conCo2 } from "./co2-historico";
import { sumarUnidades, textoTotales, type MedidaCosecha, type TotalUnidad } from "./cosecha";
import { leerTipoCultivo, seCosecha } from "./tipo-cultivo";
import { diasTranscurridos } from "./cultivos";
import { db as dbCompartida } from "./db";
import { buscarEstacion, listarEstaciones } from "./estaciones";
import { apuntarPendientes, leerPendientes, reintentarPendientes, type EnvioSinEntregar } from "./envios-pendientes";
import { estadisticasIntervalo, type EstadisticasIntervalo, type EstadisticaVariable } from "./estadisticas";
import { salidasConDato } from "./api-estacion/salidas";
import { soltarLiderazgo, tomarLiderazgo } from "./lider";
import { instanteLocal, partesLocales, zonaHoraria } from "./zona-horaria";

// ------------------------------------------------------------ semanas

export interface Fecha {
  anio: number;
  mes: number;
  dia: number;
}

/** Una semana ISO 8601 (de lunes a domingo) en una zona horaria. */
export interface Semana {
  /** Año ISO de la semana (el del jueves): el 29-12-2025 es de la semana 2026-W01. */
  anio: number;
  /** Número de semana, de 1 a 52 o 53. */
  numero: number;
  /** `AAAA-Www`, p. ej. `2026-W48`. Ordenar estas claves como texto las ordena en el tiempo. */
  clave: string;
  lunes: Fecha;
  domingo: Fecha;
  /** Segundos Unix: la semana es `[desde_s, hasta_s)`, de la medianoche del lunes a la del lunes siguiente. */
  desde_s: number;
  hasta_s: number;
}

const DIA_MS = 86_400_000;

function fechaUtc(f: Fecha): Date {
  return new Date(Date.UTC(f.anio, f.mes - 1, f.dia));
}

function sumarDias(f: Fecha, dias: number): Fecha {
  const d = new Date(fechaUtc(f).getTime() + dias * DIA_MS);
  return { anio: d.getUTCFullYear(), mes: d.getUTCMonth() + 1, dia: d.getUTCDate() };
}

/** 0 el lunes … 6 el domingo. */
function diaSemana(f: Fecha): number {
  return (fechaUtc(f).getUTCDay() + 6) % 7;
}

/** Año y número de semana ISO de una fecha de calendario. */
function semanaIso(f: Fecha): { anio: number; numero: number } {
  const jueves = sumarDias(f, 3 - diaSemana(f));
  const enero1 = { anio: jueves.anio, mes: 1, dia: 1 };
  const diaDelAnio = Math.round((fechaUtc(jueves).getTime() - fechaUtc(enero1).getTime()) / DIA_MS);
  return { anio: jueves.anio, numero: Math.floor(diaDelAnio / 7) + 1 };
}

/** Lunes de la semana ISO `numero` de `anio`: la semana 1 es la que contiene el 4 de enero. */
function lunesIso(anio: number, numero: number): Fecha {
  const enero4 = { anio, mes: 1, dia: 4 };
  return sumarDias(enero4, -diaSemana(enero4) + (numero - 1) * 7);
}

function claveSemana(anio: number, numero: number): string {
  return `${String(anio).padStart(4, "0")}-W${String(numero).padStart(2, "0")}`;
}

function semanaDesdeLunes(lunes: Fecha, zona: string): Semana {
  const { anio, numero } = semanaIso(lunes);
  const siguiente = sumarDias(lunes, 7);
  return {
    anio,
    numero,
    clave: claveSemana(anio, numero),
    lunes,
    domingo: sumarDias(lunes, 6),
    // Medianoche local: con el cambio de hora la semana dura 167 o 169 horas.
    desde_s: instanteLocal(lunes.anio, lunes.mes, lunes.dia, 0, zona),
    hasta_s: instanteLocal(siguiente.anio, siguiente.mes, siguiente.dia, 0, zona),
  };
}

/** Semana (en `zona`) que contiene el instante `t_s`. */
export function semanaDe(t_s: number, zona: string): Semana {
  const p = partesLocales(Math.floor(t_s), zona);
  const hoy = { anio: p.anio, mes: p.mes, dia: p.dia };
  return semanaDesdeLunes(sumarDias(hoy, -diaSemana(hoy)), zona);
}

/** `AAAA-Www` → la semana, o `null` si no tiene ese formato o ese año no tiene esa semana. */
export function leerSemana(texto: unknown, zona: string): Semana | null {
  const m = typeof texto === "string" ? /^(\d{4})-W(\d{2})$/.exec(texto.trim().toUpperCase()) : null;
  if (!m) return null;
  const anio = Number(m[1]);
  const numero = Number(m[2]);
  if (numero < 1 || numero > 53) return null;
  const lunes = lunesIso(anio, numero);
  // La semana 53 solo existe en algunos años: si no, su «lunes» cae en la 1 del siguiente.
  const real = semanaIso(lunes);
  if (real.anio !== anio || real.numero !== numero) return null;
  return semanaDesdeLunes(lunes, zona);
}

/** La semana `delta` semanas antes (negativo) o después (positivo). */
export function semanaRelativa(semana: Semana, delta: number, zona: string): Semana {
  return semanaDesdeLunes(sumarDias(semana.lunes, 7 * delta), zona);
}

/** La última semana terminada antes de `ahora_s`: la anterior a la que está en curso. */
export function ultimaSemanaCompleta(ahora_s: number, zona: string): Semana {
  return semanaRelativa(semanaDe(ahora_s, zona), -1, zona);
}

const MESES = [
  "enero",
  "febrero",
  "marzo",
  "abril",
  "mayo",
  "junio",
  "julio",
  "agosto",
  "septiembre",
  "octubre",
  "noviembre",
  "diciembre",
];

/** «del 23 al 29 de noviembre de 2026», «del 30 de noviembre al 6 de diciembre de 2026»… */
export function rangoSemana(s: Semana): string {
  const { lunes: a, domingo: b } = s;
  if (a.anio !== b.anio) return `del ${a.dia} de ${MESES[a.mes - 1]} de ${a.anio} al ${b.dia} de ${MESES[b.mes - 1]} de ${b.anio}`;
  if (a.mes !== b.mes) return `del ${a.dia} de ${MESES[a.mes - 1]} al ${b.dia} de ${MESES[b.mes - 1]} de ${b.anio}`;
  return `del ${a.dia} al ${b.dia} de ${MESES[b.mes - 1]} de ${b.anio}`;
}

// ------------------------------------------------------------ informe

export interface AlertaSemana {
  titulo: string;
  gravedad: "aviso" | "grave";
  /** Segundos Unix. */
  activada_en: number;
}

export interface CultivoSemana {
  id: number;
  nombre: string;
  /** Día del cultivo al final de la semana (o al cerrarlo, o ahora): 0 el día que empezó. */
  dia: number;
  /** Se cerró dentro de la semana. */
  cerrado: boolean;
  /** Gramos cosechados en la semana (suma de las cosechas pesadas). */
  cosechado_g: number;
  /** Lo contado en la semana, por unidad (src/lib/cosecha.ts). */
  cosechado_por_unidad: TotalUnidad[];
  /** Anotaciones de cosecha de la semana, pesadas o no. */
  cosechas: number;
  /** Es de un tipo que no se cosecha (una planta de colección): de sus cosechas no se dice nada. */
  sin_cosecha?: boolean;
}

export interface InformeEstacion {
  estacion: { id: number; nombre: string; mac: string; direccion: string };
  semana: Semana;
  /** La semana aún no ha terminado: los datos llegan hasta `ahora`. */
  en_curso: boolean;
  estadisticas: EstadisticasIntervalo;
  /** Alertas que saltaron en la semana, por orden. */
  alertas: AlertaSemana[];
  /** El cultivo que estaba en marcha esa semana (el más reciente si hubo dos), o `null`. */
  cultivo: CultivoSemana | null;
  /** Actividad de las salidas de la semana (src/lib/actividad.ts), o `null` sin datos de ellas. */
  actividad: ActividadSemana | null;
}

/** Resumen de la actividad de las salidas en el informe. */
export interface ActividadSemana {
  /** «Ventilador: 3 h encendido, 40 encendidos, 2 % del tiempo», una por salida con dato. */
  lineas: string[];
  /** Lo que destacar (una salida que no paró en un día, o que no se encendió cuando debía). */
  senales: string[];
  /** Estimaciones, con su dato de partida; `null` sin potencia ni caudal puestos. */
  energia_kwh: number | null;
  agua_l: number | null;
  coste: number | null;
  partida: string | null;
}

interface OpcionesInforme {
  db?: DatabaseSync;
  zona?: string;
  /** Segundos Unix de ahora; por defecto, el reloj. */
  ahora_s?: number;
}

/**
 * Informe de una estación en una semana. `null` si la estación no existe. De una semana
 * en curso cuenta lo que va de ella; de una futura, nada.
 */
export function informeSemanal(estacionId: number, semana: Semana, opciones: OpcionesInforme = {}): InformeEstacion | null {
  const db = opciones.db ?? dbCompartida();
  const zona = opciones.zona ?? zonaHoraria();
  const ahora_s = Math.floor(opciones.ahora_s ?? Date.now() / 1000);
  const estacion = buscarEstacion(estacionId, db);
  if (!estacion) return null;

  const hasta = Math.max(semana.desde_s, Math.min(semana.hasta_s, ahora_s));
  const estadisticas = estadisticasIntervalo(estacionId, semana.desde_s, hasta, db);

  const alertas = (
    db
      .prepare(
        `SELECT titulo, gravedad, activada_en FROM alertas
          WHERE estacion_id = ? AND activada_en >= ? AND activada_en < ?
          ORDER BY activada_en, id`,
      )
      .all(estacionId, semana.desde_s, hasta) as unknown as AlertaSemana[]
  ).map((a) => ({ titulo: a.titulo, gravedad: a.gravedad, activada_en: Number(a.activada_en) }));

  let cultivo: CultivoSemana | null = null;
  const fila = db
    .prepare(
      // El que estuvo en la caja esa semana (por sus estancias: pudo llegar o irse de
      // traslado); si hubo varios, el que manda y, a igualdad, el más reciente.
      `SELECT c.id, c.nombre, c.inicio, c.fin, c.tipo FROM cultivos c
        WHERE EXISTS (SELECT 1 FROM estancias s
                       WHERE s.cultivo_id = c.id AND s.estacion_id = ?
                         AND s.desde < ? AND (s.hasta IS NULL OR s.hasta > ?))
        ORDER BY (c.estacion_id = ?) DESC, c.manda DESC, c.inicio DESC, c.id DESC LIMIT 1`,
    )
    .get(estacionId, hasta, semana.desde_s, estacionId) as { id: number; nombre: string; inicio: number; fin: number | null; tipo: string } | undefined;
  if (fila) {
    const sinCosecha = !seCosecha(leerTipoCultivo(fila.tipo));
    const cosechas = sinCosecha
      ? []
      : (db
          .prepare(
            `SELECT peso_g, cantidad, unidad FROM anotaciones
              WHERE cultivo_id = ? AND tipo = 'cosecha' AND borrada_en IS NULL AND ts >= ? AND ts < ?`,
          )
          .all(fila.id, semana.desde_s, hasta) as unknown as MedidaCosecha[]);
    const cerrado = fila.fin !== null && fila.fin < hasta;
    // Último instante de la semana en que el cultivo seguía: el cierre, ahora o el domingo.
    const final = Math.max(fila.inicio, Math.min(cerrado ? fila.fin! : hasta - 1, hasta - 1));
    cultivo = {
      id: Number(fila.id),
      nombre: fila.nombre,
      dia: diasTranscurridos(fila.inicio, final, zona),
      cerrado,
      cosechado_g: cosechas.reduce((s, c) => s + Number(c.peso_g ?? 0), 0),
      cosechado_por_unidad: sumarUnidades(cosechas),
      cosechas: cosechas.length,
      ...(sinCosecha ? { sin_cosecha: true } : {}),
    };
  }

  const a = actividadEstacion(estacionId, semana.desde_s, hasta, { db, zona });
  const actividad: ActividadSemana | null =
    a.salidas.length === 0
      ? null
      : {
          lineas: a.salidas.map((id) => lineaSalida(id, a.total.salidas[id]!)),
          senales: a.senales.map((x) => x.texto),
          energia_kwh: a.total.energia_kwh,
          agua_l: a.total.agua_l,
          coste: a.total.coste,
          partida: hayConsumo(a.consumo) ? datosDePartida(a.consumo, a.salidas, a.funciones) || null : null,
        };

  return {
    estacion: { id: estacion.id, nombre: estacion.nombre, mac: estacion.mac, direccion: estacion.direccion },
    semana,
    en_curso: ahora_s < semana.hasta_s,
    estadisticas,
    alertas,
    cultivo,
    actividad,
  };
}

/** Informes de todas las estaciones dadas de alta, por nombre. */
export function informesSemana(semana: Semana, opciones: OpcionesInforme = {}): InformeEstacion[] {
  const db = opciones.db ?? dbCompartida();
  return listarEstaciones(db)
    .map((e) => informeSemanal(e.id, semana, { ...opciones, db }))
    .filter((i): i is InformeEstacion => i !== null);
}

// ------------------------------------------------------------ texto

function numero(v: number | null, decimales: number): string {
  return v === null
    ? "—"
    : v.toLocaleString("es-ES", { minimumFractionDigits: decimales, maximumFractionDigits: decimales });
}

function lineaVariable(
  etiqueta: string,
  e: EstadisticaVariable,
  decimales: number,
  unidad: string,
  consigna: string,
  recortado: boolean,
): string {
  if (e.media === null) return `${etiqueta}: sin datos.`;
  let linea = `${etiqueta}: media ${numero(e.media, decimales)} ${unidad} (${numero(e.minimo, decimales)}–${numero(e.maximo, decimales)})`;
  if (!recortado && e.en_consigna_pct !== null) linea += `, ${consigna} el ${numero(e.en_consigna_pct, 0)} % del tiempo`;
  return `${linea}.`;
}

/** «1 reinicio», «3 alertas»… */
function cuenta(n: number, singular: string, plural: string): string {
  return `${n} ${n === 1 ? singular : plural}`;
}

/**
 * «Estimado: ≈ 0,52 kWh (unos 0,10), ≈ 3,60 L de agua (Ventilador a 3 W…; Atomizador A a 300 ml/h).»,
 * o `null` sin nada que estimar. Siempre dice que es una estimación y de dónde sale.
 */
export function textoConsumoSemana(a: ActividadSemana | null): string | null {
  if (!a || (a.energia_kwh === null && a.agua_l === null)) return null;
  const partes: string[] = [];
  if (a.energia_kwh !== null) {
    partes.push(`≈ ${textoEnergia(a.energia_kwh)}${a.coste !== null ? ` (unos ${textoCoste(a.coste)} de electricidad)` : ""}`);
  }
  if (a.agua_l !== null) partes.push(`≈ ${textoAgua(a.agua_l)} de agua`);
  return `Estimado: ${partes.join(", ")}${a.partida ? `, con ${a.partida}` : ""}.`;
}

/** Título y texto del informe de una estación, para los canales (texto sin formato). */
export function textoInforme(informe: InformeEstacion): { titulo: string; mensaje: string } {
  const { estacion, semana, estadisticas: e, alertas, cultivo } = informe;
  const titulo = `${estacion.nombre}: informe de la semana ${rangoSemana(semana)}`;
  const lineas: string[] = [];
  if (informe.en_curso) lineas.push("La semana aún no ha terminado: cuenta lo que va de ella.");

  if (e.minutos_con_dato === 0) {
    lineas.push("Sin lecturas guardadas esta semana: la web no recogió datos de esta estación.");
  } else {
    lineas.push(`Datos del ${numero(e.cobertura_pct, 0)} % del tiempo.`);
    lineas.push(lineaVariable("Humedad", e.humedad, 1, "%", "en consigna", e.recortado));
    lineas.push(lineaVariable("Temperatura", e.temperatura, 1, "°C", "en consigna", e.recortado));
    if (conCo2(e)) lineas.push(lineaVariable("CO₂", e.co2, 0, "ppm", "bajo el máximo", e.recortado));
    const actuadores = salidasConDato(e)
      .filter((id) => e.actuadores[id]?.horas != null)
      .map((id) => `${nombreSalida(id)} ${numero(e.actuadores[id]!.horas!, 1)} h`);
    if (actuadores.length > 0) lineas.push(`Horas encendido: ${actuadores.join(", ")}.`);
  }
  const consumo = textoConsumoSemana(informe.actividad);
  if (consumo) lineas.push(consumo);
  for (const senal of informe.actividad?.senales ?? []) lineas.push(`Destacado: ${senal}`);

  if (alertas.length === 0) {
    lineas.push("Alertas: ninguna.");
  } else {
    const titulos = [...new Set(alertas.map((a) => a.titulo))];
    const muestra = titulos.slice(0, 5).join("; ") + (titulos.length > 5 ? "…" : "");
    lineas.push(`Alertas: ${alertas.length} (${muestra}).`);
  }
  lineas.push(
    `Reinicios: ${e.reinicios}. Desconexiones: ${e.desconexiones}. Fallos de sensor: ${e.fallos_sensor}.`,
  );

  if (cultivo) {
    const cosecha =
      cultivo.cosechas === 0
        ? "sin cosechas esta semana"
        : `${cuenta(cultivo.cosechas, "cosecha", "cosechas")} esta semana${cultivo.cosechado_g > 0 || cultivo.cosechado_por_unidad.length > 0 ? `, ${textoTotales(cultivo.cosechado_g, cultivo.cosechado_por_unidad)}` : ""}`;
    lineas.push(
      `Cultivo «${cultivo.nombre}»: ${cultivo.cerrado ? `cerrado el día ${cultivo.dia}` : `día ${cultivo.dia}`}${cultivo.sin_cosecha ? "" : `, ${cosecha}`}.`,
    );
  } else {
    lineas.push("Sin cultivo en curso.");
  }
  return { titulo, mensaje: lineas.join("\n") };
}

/** La notificación `tipo: "informe"` de una estación. */
export function notificacionInforme(informe: InformeEstacion, ahora_ms: number): Notificacion {
  const { titulo, mensaje } = textoInforme(informe);
  return {
    tipo: "informe",
    gravedad: "aviso",
    titulo,
    mensaje,
    ts: new Date(ahora_ms).toISOString(),
    alerta: null,
    estacion: { ...informe.estacion },
    informe: {
      semana: informe.semana.clave,
      desde: new Date(informe.semana.desde_s * 1000).toISOString(),
      hasta: new Date(informe.semana.hasta_s * 1000).toISOString(),
      ruta: rutaInforme(informe.semana.clave),
    },
  };
}

/** Ruta de la página del informe de una semana. */
export function rutaInforme(clave?: string): string {
  return clave ? `/informes?semana=${clave}` : "/informes";
}

// ------------------------------------------------------------ envío

/** Clave de `ajustes_web` con la última semana enviada (`AAAA-Www`). */
export const AJUSTE_ULTIMA_SEMANA = "informe_semanal_ultima";
/** Recurso del cerrojo (tabla `lider`) mientras se envía. */
export const RECURSO_INFORME = "informe_semanal";
/**
 * Clave de `ajustes_web` con los envíos de la semana que aún no han salido, por canal y
 * estación (src/lib/envios-pendientes.ts). Se reintentan mientras dura `MARGEN_ENVIO_S`.
 */
export const AJUSTE_INFORME_PENDIENTE = "informe_semanal_pendiente";
/** Hora local del lunes a la que sale el informe. */
export const HORA_ENVIO = 8;
/** Pasado este tiempo desde el lunes a las 08:00 sin enviarlo, ya no se manda. */
export const MARGEN_ENVIO_S = 2 * 86_400;
/** Cada cuánto mira el planificador si toca enviar. */
export const PERIODO_INFORME_MS = 60_000;
/** Intentos por canal y espera entre ellos. */
const INTENTOS = 3;
const ESPERA_REINTENTO_MS = 30_000;
const TIMEOUT_CANAL_MS = 10_000;

/** Valor de `ajustes_web` o `null`. */
export function leerAjusteWeb(clave: string, db: DatabaseSync = dbCompartida()): string | null {
  const f = db.prepare("SELECT valor FROM ajustes_web WHERE clave = ?").get(clave) as { valor: string } | undefined;
  return f?.valor ?? null;
}

/**
 * Semana cuyo informe toca enviar en `ahora_s`, o `null`: la anterior, desde el lunes a las
 * 08:00 y durante los dos días siguientes.
 */
export function semanaPorEnviar(ahora_s: number, zona: string): Semana | null {
  const actual = semanaDe(ahora_s, zona);
  const { anio, mes, dia } = actual.lunes;
  const envio = instanteLocal(anio, mes, dia, HORA_ENVIO, zona);
  if (ahora_s < envio || ahora_s > envio + MARGEN_ENVIO_S) return null;
  return semanaRelativa(actual, -1, zona);
}

/**
 * Apunta `semana` como enviada si no lo estaba ya ni una posterior. Una sola sentencia:
 * de dos procesos que lo intentan a la vez, solo uno ve `true`.
 */
export function reclamarSemana(clave: string, ahora_s: number, db: DatabaseSync): boolean {
  const r = db
    .prepare(
      `INSERT INTO ajustes_web (clave, valor, actualizado_en) VALUES (?, ?, ?)
       ON CONFLICT (clave) DO UPDATE SET valor = excluded.valor, actualizado_en = excluded.actualizado_en
       WHERE ajustes_web.valor < excluded.valor`,
    )
    .run(AJUSTE_ULTIMA_SEMANA, clave, Math.floor(ahora_s));
  return Number(r.changes) > 0;
}

export type ResultadoVuelta =
  | { estado: "apagado" | "sin_canales" | "fuera_de_plazo" }
  | { estado: "reintentado"; semana: string; entregados: EnvioSinEntregar[]; quedan: EnvioSinEntregar[] }
  | { estado: "abandonado"; semana: string; envios: EnvioSinEntregar[] }
  | { estado: "ya_enviado" | "otro_proceso"; semana: string }
  | { estado: "enviado"; semana: string; estaciones: number; fallos: { canal: string; estacion: string; error: string }[] };

export interface OpcionesPlanificadorInforme {
  db?: DatabaseSync;
  /** Reloj en ms, para tests. */
  ahora?: () => number;
  env?: Record<string, string | undefined>;
  /** Canales; por defecto, los del entorno. */
  canales?: Canal[];
  fetch?: typeof fetch;
  zona?: string;
  instancia?: string;
  /** Espera entre reintentos, sustituible en los tests. */
  esperar?: (ms: number) => Promise<void>;
}

/** `SETOPS_INFORME_SEMANAL=no` lo apaga; cualquier otro valor (o ninguno) lo deja encendido. */
export function informeActivado(env: Record<string, string | undefined> = process.env): boolean {
  return env.SETOPS_INFORME_SEMANAL?.trim().toLowerCase() !== "no";
}

export class PlanificadorInforme {
  private readonly db: () => DatabaseSync;
  private readonly ahora: () => number;
  private readonly env: Record<string, string | undefined>;
  private readonly canales: Canal[];
  private readonly fetch_: typeof fetch;
  private readonly zona: () => string;
  readonly instancia: string;
  private readonly esperar: (ms: number) => Promise<void>;
  private temporizador: NodeJS.Timeout | null = null;
  private enCurso: Promise<ResultadoVuelta> | null = null;

  constructor(opciones: OpcionesPlanificadorInforme = {}) {
    this.db = opciones.db ? () => opciones.db! : dbCompartida;
    this.ahora = opciones.ahora ?? Date.now;
    this.env = opciones.env ?? process.env;
    this.canales = opciones.canales ?? canalesDesdeEntorno(this.env).canales;
    this.fetch_ = opciones.fetch ?? ((...a: Parameters<typeof fetch>) => globalThis.fetch(...a));
    this.zona = opciones.zona ? () => opciones.zona! : zonaHoraria;
    this.instancia = opciones.instancia ?? randomUUID();
    this.esperar = opciones.esperar ?? ((ms) => new Promise((r) => setTimeout(r, ms)));
  }

  /** Una vuelta: si toca y nadie lo ha hecho ya, envía el informe de la semana anterior. */
  vuelta(): Promise<ResultadoVuelta> {
    this.enCurso ??= this.hacerVuelta().finally(() => {
      this.enCurso = null;
    });
    return this.enCurso;
  }

  private async hacerVuelta(): Promise<ResultadoVuelta> {
    if (!informeActivado(this.env)) return { estado: "apagado" };
    if (this.canales.length === 0) return { estado: "sin_canales" };
    const ahora = this.ahora();
    const ahora_s = Math.floor(ahora / 1000);
    const zona = this.zona();
    const semana = semanaPorEnviar(ahora_s, zona);
    const db = this.db();
    const reintento = await this.reintentar(semana, ahora, zona, db);
    if (reintento) return reintento;
    if (!semana) return { estado: "fuera_de_plazo" };
    const ultima = leerAjusteWeb(AJUSTE_ULTIMA_SEMANA, db);
    if (ultima !== null && ultima >= semana.clave) return { estado: "ya_enviado", semana: semana.clave };

    // El cerrojo evita que dos procesos preparen el informe a la vez; la reclamación, que
    // uno lo repita después de que el otro lo haya soltado.
    if (!tomarLiderazgo(db, RECURSO_INFORME, this.instancia, ahora)) return { estado: "otro_proceso", semana: semana.clave };
    try {
      if (!reclamarSemana(semana.clave, ahora_s, db)) return { estado: "ya_enviado", semana: semana.clave };
      const informes = informesSemana(semana, { db, zona, ahora_s });
      const sinEntregar: EnvioSinEntregar[] = [];
      for (const informe of informes) {
        const n = notificacionInforme(informe, ahora);
        await Promise.all(
          this.canales.map(async (canal) => {
            const error = await this.enviar(canal, n);
            if (error) sinEntregar.push({ canal: canal.nombre, estacion_id: informe.estacion.id, estacion: informe.estacion.nombre, error });
          }),
        );
      }
      // Lo que no ha salido se reintenta en las vueltas siguientes, mientras dure el plazo.
      if (sinEntregar.length > 0) apuntarPendientes(AJUSTE_INFORME_PENDIENTE, semana.clave, sinEntregar, Math.floor(this.ahora() / 1000), db);
      const fallos = sinEntregar.map((e) => ({ canal: e.canal, estacion: e.estacion ?? "", error: e.error }));
      console.info(
        `[setops] Informe semanal ${semana.clave}: ${informes.length} estaciones por ${this.canales.map((c) => c.nombre).join(", ")}` +
          (fallos.length > 0 ? `, ${fallos.length} envíos fallidos.` : "."),
      );
      return { estado: "enviado", semana: semana.clave, estaciones: informes.length, fallos };
    } finally {
      try {
        soltarLiderazgo(db, RECURSO_INFORME, this.instancia);
      } catch {
        // Caduca solo.
      }
    }
  }

  /**
   * Los envíos de la semana que no salieron: los reintenta si toca, o los abandona con un
   * suceso si ya no es su plazo. `null` si no había nada que hacer con ellos en esta vuelta.
   */
  private async reintentar(semana: Semana | null, ahora: number, zona: string, db: DatabaseSync): Promise<ResultadoVuelta | null> {
    const leidos = leerPendientes(AJUSTE_INFORME_PENDIENTE, db);
    if (!leidos) return null;
    if (leidos.valor && semana?.clave === leidos.valor.periodo && Math.floor(ahora / 1000) < leidos.valor.siguiente_s) return null;
    if (!tomarLiderazgo(db, RECURSO_INFORME, this.instancia, ahora)) return null;
    try {
      let informes: InformeEstacion[] | null = null;
      const r = await reintentarPendientes({
        clave: AJUSTE_INFORME_PENDIENTE,
        db,
        ahora_s: Math.floor(ahora / 1000),
        periodoVigente: semana?.clave ?? null,
        canales: this.canales,
        componer: (e) => {
          informes ??= informesSemana(semana!, { db, zona, ahora_s: Math.floor(ahora / 1000) });
          const informe = informes.find((i) => i.estacion.id === e.estacion_id);
          return informe ? notificacionInforme(informe, ahora) : null;
        },
        enviar: (canal, n) => this.enviar(canal, n, 1),
        queEs: (periodo) => `el informe semanal ${periodo}`,
      });
      if (r.estado === "reintentado") {
        console.info(
          `[setops] Informe semanal ${r.periodo}: reintento con ${r.entregados.length} entregados` +
            (r.quedan.length > 0 ? ` y ${r.quedan.length} aún sin entregar.` : "."),
        );
        return { estado: "reintentado", semana: r.periodo, entregados: r.entregados, quedan: r.quedan };
      }
      if (r.estado === "abandonado") return { estado: "abandonado", semana: r.periodo, envios: r.envios };
      return null;
    } finally {
      try {
        soltarLiderazgo(db, RECURSO_INFORME, this.instancia);
      } catch {
        // Caduca solo.
      }
    }
  }

  /** Envía con reintentos. Devuelve el motivo del último fallo, o `null` si salió. */
  private async enviar(canal: Canal, n: Notificacion, intentos = INTENTOS): Promise<string | null> {
    let error = "";
    for (let intento = 1; intento <= intentos; intento++) {
      try {
        await canal.enviar(n, { fetch: this.fetch_, timeoutMs: TIMEOUT_CANAL_MS });
        return null;
      } catch (e) {
        error = describirErrorCanal(e, TIMEOUT_CANAL_MS);
        console.error(
          `[setops] Informe semanal: no se ha podido enviar el de «${n.estacion?.nombre}» por ${canal.nombre} (intento ${intento} de ${intentos}): ${error}.`,
        );
        if (intento < intentos) await this.esperar(ESPERA_REINTENTO_MS * intento);
      }
    }
    return error;
  }

  iniciar(periodoMs = PERIODO_INFORME_MS): void {
    if (this.temporizador) return;
    const tic = () =>
      void this.vuelta().catch((e: unknown) =>
        console.warn(`[setops] Fallo en el planificador del informe semanal: ${(e as Error).message}`),
      );
    tic();
    this.temporizador = setInterval(tic, periodoMs);
    this.temporizador.unref();
  }

  parar(): void {
    if (this.temporizador) clearInterval(this.temporizador);
    this.temporizador = null;
  }
}

const global_ = globalThis as unknown as { __setopsInforme?: PlanificadorInforme };

/**
 * Arranca el planificador del informe semanal. No hace nada con
 * `SETOPS_INFORME_SEMANAL=no` ni sin canales de notificación configurados.
 */
export function iniciarInformeSemanal(): void {
  if (!informeActivado()) return;
  global_.__setopsInforme ??= new PlanificadorInforme();
  global_.__setopsInforme.iniciar();
}
