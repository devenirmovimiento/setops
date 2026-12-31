// Calendario: todo lo que tiene fecha, junto (`/calendario` y `GET /api/v1/calendario.ics`).
//
// Lo que sale, cada cosa de un tipo (`TipoCalendario`, que es por lo que se filtra):
// - fase: los cambios de fase programados (src/lib/programaciones.ts), con su hora, y como
//   tramo de fondo la fase en la que está (o estuvo, o estará) cada cultivo: de un cambio de
//   fase de receta al siguiente, o hasta que acaba su duración, el cierre o hoy; y los días que
//   una caja pasa poco a poco a un perfil (src/lib/aclimatacion.ts), del primer paso al último; y el
//   aviso de un cambio que saca a un compañero de caja de su límite crítico
//   (src/lib/companeros-caja.ts), de unos días antes al día del cambio;
// - tarea: las tareas con fecha (src/lib/tareas.ts), pendientes (las vencidas, destacadas) y
//   hechas, y las próximas repeticiones de las pendientes que se repiten, como previsión;
// - cosecha: las cosechas apuntadas en el diario y la próxima oleada estimada
//   (`proximasOleadas`, src/lib/tablero-rendimiento.ts), como previsión de varios días;
// - mantenimiento: cuándo tocará cada mantenimiento de cada caja (src/lib/mantenimiento.ts):
//   por días, la fecha exacta; por horas de uso, al ritmo de uso desde la última vez;
// - cultivo: el inicio y el cierre de cada cultivo.
//
// Los días son de la zona de la web (src/lib/zona-horaria.ts): cada evento guarda la
// medianoche local de su primer y su último día, que no siempre distan múltiplos de 24 h
// (cambio de hora). La semana empieza en lunes. Cada evento lleva un `uid` estable (el
// mismo en cada consulta), que el iCal usa para que un calendario suscrito no lo duplique.

import type { DatabaseSync } from "node:sqlite";
import { aclimatacionesEntre, haciaDonde } from "./aclimatacion";
import { buscarEstacion } from "./estaciones";
import { inicioDelPaso, pasoEn, pasosDe, planDeFase, textoPaso, textoPlan } from "./aclimatacion-pasos";
import { DIAS_AVISO_COMPANERO, avisosDeCompaneros, detalleAvisoCompanero, tituloAvisoCompanero } from "./companeros-caja";
import { db as dbCompartida } from "./db";
import { estadoMantenimientoEnCache, type EstadoMantenimiento } from "./mantenimiento";
import { etiquetaFase } from "./recetas";
import { enlaceAnotacion } from "./secciones-cultivo";
import { fichasRendimiento, proximasOleadas } from "./tablero-rendimiento";
import { fechaParaCampo, inicioDelDia, sumarDias, tareasDeMantenimiento, type TareaConNombres } from "./tareas";
import { TIPOS_TAREA, enlaceTarea } from "./tareas-formato";
import { instanteLocal, partesLocales } from "./zona-horaria";
import { leerFiltroZona, valorFiltroZona, type Zona } from "./zonas";
import { formatoFecha } from "./fechas";
import { textoMedida, type MedidaCosecha } from "./cosecha";
import { deTermino, nombreTanda, seCosecha, vocabulario, type TipoCultivo } from "./tipo-cultivo";

export type TipoCalendario = "fase" | "tarea" | "cosecha" | "mantenimiento" | "cultivo";

/** Los tipos, en el orden de la leyenda y de los filtros, con su nombre. */
export const TIPOS_CALENDARIO: Record<TipoCalendario, string> = {
  fase: "Cambios de fase",
  tarea: "Tareas",
  cosecha: "Cosechas",
  mantenimiento: "Mantenimiento",
  cultivo: "Inicio y cierre de cultivos",
};

/** Nombre de un solo evento de cada tipo, para lectores de pantalla y la agenda. */
export const NOMBRE_EVENTO: Record<TipoCalendario, string> = {
  fase: "Fase",
  tarea: "Tarea",
  cosecha: "Cosecha",
  mantenimiento: "Mantenimiento",
  cultivo: "Cultivo",
};

/** Qué es exactamente, dentro de su tipo. */
export type ClaseEvento =
  | "cambio_fase"
  | "tramo_fase"
  | "aclimatacion"
  | "companero"
  | "tarea"
  | "repeticion"
  | "cosecha"
  | "oleada"
  | "mantenimiento"
  | "inicio"
  | "cierre";

/** `vencida`: una tarea cuyo día ya pasó o un mantenimiento que ya toca; `prevision`: algo estimado. */
export type EstadoEvento = "normal" | "vencida" | "prevision" | "hecha";

export interface EventoCalendario {
  /** Estable entre consultas: `tarea-12`, `fase-5`, `repeticion-12-2`… */
  uid: string;
  tipo: TipoCalendario;
  clase: ClaseEvento;
  titulo: string;
  detalle: string;
  /** Medianoche local de su primer día. */
  dia_s: number;
  /** Medianoche local de su último día (incluido); el mismo que `dia_s` si es de un día. */
  hasta_dia_s: number;
  /** Instante exacto, si lo tiene (los cambios de fase); `null` si es de día entero. */
  hora_s: number | null;
  /** Su página en la web. */
  href: string;
  cultivo_id: number | null;
  estacion_id: number | null;
  estado: EstadoEvento;
  /** Id de la tarea, si es una tarea que se puede cambiar de día (pendiente). */
  tarea_movible: number | null;
}

export interface FiltroCalendario {
  /** Tipos que salen; vacío o sin él, todos. */
  tipos?: readonly TipoCalendario[];
  estacionId?: number;
  /** Solo lo de las cajas de esta zona; `0`, lo de las que no tienen zona (`?zona=`, src/lib/zonas.ts). */
  zonaId?: number;
  cultivoId?: number;
}

/** Cuántas repeticiones de una tarea se prevén como mucho, para que un rango largo no se llene. */
export const MAXIMO_REPETICIONES = 400;
/** Un mantenimiento por horas de uso no se estima más allá de esto (uso casi parado). */
const MAXIMO_DIAS_PREVISION = 3 * 366;

type EstadosMantenimiento = (estacionId: number) => EstadoMantenimiento[];

export interface OpcionesCalendario {
  zona: string;
  ahora_s: number;
  filtro?: FiltroCalendario;
  db?: DatabaseSync;
  /** Estado del mantenimiento de una caja; por defecto el de src/lib/mantenimiento.ts, con su caché. */
  mantenimiento?: EstadosMantenimiento;
}

// ------------------------------------------------------------ días

/** Lunes = 0 … domingo = 6, del día local de `t_s`. */
export function diaDeLaSemana(t_s: number, zona: string): number {
  const p = partesLocales(t_s, zona);
  return (new Date(Date.UTC(p.anio, p.mes - 1, p.dia)).getUTCDay() + 6) % 7;
}

/** Medianoche local del lunes de la semana de `t_s`. */
export function inicioDeSemana(t_s: number, zona: string): number {
  return sumarDias(t_s, -diaDeLaSemana(t_s, zona), zona);
}

/** Medianoche local del día 1 del mes de `t_s`, desplazado `meses` meses. */
export function inicioDeMes(t_s: number, zona: string, meses = 0): number {
  const p = partesLocales(t_s, zona);
  return instanteLocal(p.anio, p.mes + meses, 1, 0, zona);
}

/** Las medianoches locales de `desde_s` (incluido) a `hasta_s` (excluido), una por día. */
export function diasEntre(desde_s: number, hasta_s: number, zona: string): number[] {
  const dias: number[] = [];
  for (let d = inicioDelDia(desde_s, zona), i = 0; d < hasta_s && i < 1000; i++) {
    dias.push(d);
    d = sumarDias(d, 1, zona);
  }
  return dias;
}

/** `AAAA-MM-DD` → medianoche local de ese día, o `null` si no es una fecha válida. */
export function leerDia(texto: unknown, zona: string): number | null {
  if (typeof texto !== "string") return null;
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(texto.trim());
  if (!m) return null;
  const [anio, mes, dia] = [Number(m[1]), Number(m[2]), Number(m[3])];
  if (anio < 1970 || anio > 9999 || mes < 1 || mes > 12 || dia < 1) return null;
  if (dia > new Date(Date.UTC(anio, mes, 0)).getUTCDate()) return null;
  return instanteLocal(anio, mes, dia, 0, zona);
}

/** ¿Cae el evento en algún día de `[desde_s, hasta_s)`? */
export function caeEn(e: Pick<EventoCalendario, "dia_s" | "hasta_dia_s">, desde_s: number, hasta_s: number): boolean {
  return e.dia_s < hasta_s && e.hasta_dia_s >= desde_s;
}

/** Los eventos de un día (medianoche local `dia_s`): los que empiezan, acaban o lo cruzan. */
export function eventosDelDia<T extends Pick<EventoCalendario, "dia_s" | "hasta_dia_s">>(eventos: readonly T[], dia_s: number): T[] {
  return eventos.filter((e) => e.dia_s <= dia_s && e.hasta_dia_s >= dia_s);
}

// ------------------------------------------------------------ barras de fase (la página)

/** Un tramo de varios días dibujado como barra en una fila de días (una semana, o el periodo de la agenda). */
export interface Barra<T> {
  tramo: T;
  /** Índice (desde 0) del primer y del último día de la fila que ocupa. */
  desde: number;
  hasta: number;
  /** Carril (desde 0): las barras que se solapan van en carriles distintos. */
  carril: number;
  /** Si el tramo empezó antes de la fila o sigue después de ella. */
  sigueAntes: boolean;
  sigueDespues: boolean;
}

/**
 * Las barras de los tramos que caen en `dias` (medianoches locales seguidas), cada una en el
 * primer carril libre, en el orden en que vienen (por día de inicio). Para la vista de mes y
 * de semana se llama por cada semana: un tramo que cruza el domingo sigue en la fila siguiente.
 */
export function barrasDeFila<T extends Pick<EventoCalendario, "dia_s" | "hasta_dia_s">>(tramos: readonly T[], dias: readonly number[]): Barra<T>[] {
  if (dias.length === 0) return [];
  const primero = dias[0];
  const ultimo = dias[dias.length - 1];
  const ocupados: number[] = []; // último día ocupado de cada carril
  const barras: Barra<T>[] = [];
  for (const tramo of tramos) {
    if (tramo.hasta_dia_s < primero || tramo.dia_s > ultimo) continue;
    let desde = dias.findIndex((d) => d >= tramo.dia_s);
    let hasta = dias.findLastIndex((d) => d <= tramo.hasta_dia_s);
    if (desde < 0 || hasta < 0) continue;
    desde = Math.min(desde, hasta);
    hasta = Math.max(desde, hasta);
    let carril = ocupados.findIndex((fin) => fin < desde);
    if (carril < 0) carril = ocupados.length;
    ocupados[carril] = hasta;
    barras.push({ tramo, desde, hasta, carril, sigueAntes: tramo.dia_s < primero, sigueDespues: tramo.hasta_dia_s > ultimo });
  }
  return barras;
}

/** Cuántos carriles hacen falta para unas barras. */
export function carrilesDe(barras: readonly Pick<Barra<unknown>, "carril">[]): number {
  return barras.reduce((n, b) => Math.max(n, b.carril + 1), 0);
}

// ------------------------------------------------------------ fuentes

interface FilaCultivo {
  id: number;
  nombre: string;
  /** Con él se nombra la tanda de sus cosechas («oleada», «corte»: src/lib/tipo-cultivo.ts). */
  tipo: TipoCultivo;
  estacion_id: number;
  inicio: number;
  fin: number | null;
}

interface FilaProgramacion {
  id: number;
  cultivo_id: number;
  perfil_nombre: string;
  cuando: number;
  estado: string;
  fase: string | null;
  fase_dias: number | null;
  vuelta: number | null;
  /** 1 si la fase se pasa fuera de la caja. */
  fuera?: number;
  /** Días en los que se aclimata y cada cuántas horas hay un paso; 0, de golpe. */
  aclimatar_dias?: number;
  aclimatar_cada_h?: number;
}

function cambiosDeFase(
  programaciones: FilaProgramacion[],
  cultivos: Map<number, FilaCultivo>,
  zona: string,
  ahora_s: number,
): EventoCalendario[] {
  const eventos: EventoCalendario[] = [];
  // La fase de receta anterior de cada cultivo: si se pasaba fuera, este cambio lo devuelve a la caja.
  const anteriorFuera = new Map<number, boolean>();
  for (const p of programaciones) {
    const c = cultivos.get(p.cultivo_id);
    if (!c) continue;
    const dia = inicioDelDia(p.cuando, zona);
    const fuera = p.fase !== null && Number(p.fuera ?? 0) === 1;
    const vuelve = p.fase !== null && !fuera && anteriorFuera.get(p.cultivo_id) === true;
    if (p.fase !== null) anteriorFuera.set(p.cultivo_id, fuera);
    const que = p.fase
      ? `Fase «${etiquetaFase(p.fase, p.vuelta)}»${fuera ? ", sacar de la caja" : vuelve ? ", volver a meter en la caja" : ""}`
      : `Perfil «${p.perfil_nombre}»`;
    const estado = p.estado === "pendiente" ? "programado" : p.estado === "fallida" ? "no se pudo aplicar" : "aplicado";
    eventos.push({
      uid: `fase-${p.id}`,
      tipo: "fase",
      clase: "cambio_fase",
      titulo: `${que}: ${c.nombre}`,
      detalle: fuera
        ? `Cambio de fase ${p.estado === "pendiente" ? "programado" : "hecho"}: la fase se pasa fuera de la caja y no se aplica ningún perfil.`
        : `Cambio de fase ${estado}${p.fase ? `, con el perfil «${p.perfil_nombre}»` : ""}.${vuelve ? " El cultivo vuelve a la caja." : ""}${planDeFase(p) ? ` El perfil se pone poco a poco: ${textoPlan(planDeFase(p)!)}.` : ""}`,
      dia_s: dia,
      hasta_dia_s: dia,
      hora_s: p.cuando,
      href: `/cultivos/${c.id}/fases`,
      cultivo_id: c.id,
      estacion_id: c.estacion_id,
      estado: p.estado === "pendiente" && p.cuando > ahora_s ? "prevision" : "normal",
      tarea_movible: null,
    });
  }
  // Tramos: cada fase de receta, de su cambio al siguiente (o su duración, el cierre u hoy).
  const porCultivo = new Map<number, FilaProgramacion[]>();
  for (const p of programaciones) {
    if (p.fase === null) continue;
    const lista = porCultivo.get(p.cultivo_id) ?? [];
    lista.push(p);
    porCultivo.set(p.cultivo_id, lista);
  }
  const hoy = inicioDelDia(ahora_s, zona);
  for (const [cultivoId, fases] of porCultivo) {
    const c = cultivos.get(cultivoId);
    if (!c) continue;
    fases.sort((a, b) => a.cuando - b.cuando || a.id - b.id);
    fases.forEach((p, i) => {
      const siguiente = fases[i + 1];
      const desde = inicioDelDia(p.cuando, zona);
      let hasta: number;
      if (siguiente) hasta = sumarDias(siguiente.cuando, -1, zona);
      else if (p.fase_dias !== null) hasta = sumarDias(p.cuando, p.fase_dias - 1, zona);
      else hasta = c.fin !== null ? c.fin : Math.max(hoy, desde);
      if (c.fin !== null) hasta = Math.min(hasta, c.fin);
      hasta = Math.max(inicioDelDia(hasta, zona), desde);
      if (c.fin !== null && p.cuando > c.fin) return;
      eventos.push({
        uid: `tramo-fase-${p.id}`,
        tipo: "fase",
        clase: "tramo_fase",
        titulo: `${etiquetaFase(p.fase!, p.vuelta)}${Number(p.fuera ?? 0) === 1 ? " (fuera de la caja)" : ""} · ${c.nombre}`,
        detalle: `${p.fase_dias !== null ? `Fase de ${p.fase_dias} ${p.fase_dias === 1 ? "día" : "días"}.` : "Fase sin duración fija."}${Number(p.fuera ?? 0) === 1 ? " Se pasa fuera de la caja." : ""}`,
        dia_s: desde,
        hasta_dia_s: hasta,
        hora_s: null,
        href: `/cultivos/${c.id}/fases`,
        cultivo_id: c.id,
        estacion_id: c.estacion_id,
        estado: desde > hoy ? "prevision" : "normal",
        tarea_movible: null,
      });
    });
  }
  return eventos;
}

/** Los días que cada caja pasa poco a poco a un perfil: un evento del primer paso al último (o hasta donde se paró). */
function aclimataciones(desde_s: number, hasta_s: number, cultivos: Map<number, FilaCultivo>, zona: string, ahora_s: number, db: DatabaseSync): EventoCalendario[] {
  return aclimatacionesEntre(desde_s - 86_400, hasta_s + 86_400, db).flatMap((a): EventoCalendario[] => {
    // Una suelta (sin cultivo) es de la caja: lleva a su página.
    const c = a.cultivo_id === null ? null : cultivos.get(a.cultivo_id);
    const caja = a.cultivo_id === null ? buscarEstacion(a.estacion_id, db) : null;
    if (!c && !caja) return [];
    const hacia = haciaDonde(a);
    const plan = { dias: a.dias, cada_h: a.cada_h };
    const ultimo = inicioDelPaso(plan, a.inicio, pasosDe(plan));
    const como =
      a.estado === "activa"
        ? `Hoy, ${textoPaso(plan, a.saltada_en !== null ? pasosDe(plan) : pasoEn(plan, a.inicio, ahora_s))}.`
        : a.estado === "terminada"
          ? `Terminada${a.fin_motivo ? ` (${a.fin_motivo})` : ""}.`
          : `Parada en el ${textoPaso(plan, Math.max(1, a.paso))}${a.fin_motivo ? `: ${a.fin_motivo}` : ""}.`;
    return [
      {
        uid: `aclimatacion-${a.id}`,
        tipo: "fase",
        clase: "aclimatacion",
        titulo: `Aclimatación ${hacia}: ${(c ?? caja)!.nombre}`,
        detalle: `La caja pasa poco a poco ${a.origen_nombre ? `de «${a.origen_nombre}» ` : ""}${hacia}, ${textoPlan(plan)}. ${como}`,
        dia_s: inicioDelDia(a.inicio, zona),
        hasta_dia_s: inicioDelDia(a.fin ?? ultimo, zona),
        hora_s: null,
        href: c ? `/cultivos/${c.id}` : `/estaciones/${a.estacion_id}`,
        cultivo_id: c?.id ?? null,
        estacion_id: a.estacion_id,
        estado: "normal",
        tarea_movible: null,
      },
    ];
  });
}

/** Los cambios de fase que dejarán a un compañero de caja fuera de su límite crítico: de unos días antes al día del cambio. */
function avisosCompaneros(hasta_s: number, zona: string, ahora_s: number, db: DatabaseSync): EventoCalendario[] {
  // Un cambio de después del periodo puede avisarse dentro de él.
  return avisosDeCompaneros(ahora_s, hasta_s + (DIAS_AVISO_COMPANERO + 1) * 86_400, zona, db).map((a) => ({
    uid: `companero-${a.programacion}-${a.cultivo.id}`,
    tipo: "fase",
    clase: "companero",
    titulo: tituloAvisoCompanero(a),
    detalle: detalleAvisoCompanero(a, zona),
    dia_s: sumarDias(a.cuando, -DIAS_AVISO_COMPANERO, zona),
    hasta_dia_s: inicioDelDia(a.cuando, zona),
    hora_s: null,
    href: `/estaciones/${a.estacion.id}`,
    cultivo_id: a.cultivo.id,
    estacion_id: a.estacion.id,
    estado: "prevision",
    tarea_movible: null,
  }));
}

const SELECT_TAREAS = `
  SELECT t.*, c.nombre AS cultivo_nombre, e.nombre AS estacion_nombre
    FROM tareas t
    LEFT JOIN cultivos c ON c.id = t.cultivo_id
    LEFT JOIN estaciones e ON e.id = t.estacion_id`;

function eventoTarea(t: TareaConNombres, hoy: number): EventoCalendario {
  const hecha = t.hecha_en !== null;
  const vence = t.vence as number;
  const de = [t.cultivo_nombre, t.cultivo_nombre ? null : t.estacion_nombre].filter(Boolean).join("");
  return {
    uid: `tarea-${t.id}`,
    tipo: "tarea",
    clase: "tarea",
    titulo: t.titulo,
    detalle: [TIPOS_TAREA[t.tipo], de, hecha ? "Hecha." : vence < hoy ? "Vencida." : "", t.detalle].filter(Boolean).join(" · "),
    dia_s: vence,
    hasta_dia_s: vence,
    hora_s: null,
    href: hecha ? "/tareas#hechas" : enlaceTarea(t.id),
    cultivo_id: t.cultivo_id,
    estacion_id: t.estacion_id,
    estado: hecha ? "hecha" : vence < hoy ? "vencida" : "normal",
    tarea_movible: hecha ? null : t.id,
  };
}

/**
 * Próximas repeticiones previstas de una tarea pendiente que se repite: al hacerla, la
 * siguiente sale a `repetir_dias` días de ese día, así que se cuentan desde su fecha o, si
 * ya venció, desde hoy (lo antes que se puede hacer). Solo las que caen antes de `hasta_s`.
 */
export function repeticionesPrevistas(
  t: Pick<TareaConNombres, "id" | "vence" | "repetir_dias" | "hecha_en">,
  hasta_s: number,
  ahora_s: number,
  zona: string,
): { k: number; dia_s: number }[] {
  if (t.vence === null || t.repetir_dias === null || t.hecha_en !== null) return [];
  const base = Math.max(t.vence, inicioDelDia(ahora_s, zona));
  const res: { k: number; dia_s: number }[] = [];
  for (let k = 1; k <= MAXIMO_REPETICIONES; k++) {
    const dia = sumarDias(base, k * t.repetir_dias, zona);
    if (dia >= hasta_s) break;
    res.push({ k, dia_s: dia });
  }
  return res;
}

function tareas(desde_s: number, hasta_s: number, zona: string, ahora_s: number, db: DatabaseSync): EventoCalendario[] {
  const hoy = inicioDelDia(ahora_s, zona);
  const enRango = db
    .prepare(`${SELECT_TAREAS} WHERE t.borrada_en IS NULL AND t.vence IS NOT NULL AND t.vence >= ? AND t.vence < ? ORDER BY t.vence, t.id`)
    .all(desde_s, hasta_s) as unknown as TareaConNombres[];
  const eventos = enRango.map((t) => eventoTarea(t, hoy));
  const queSeRepiten = db
    .prepare(
      `${SELECT_TAREAS} WHERE t.borrada_en IS NULL AND t.hecha_en IS NULL AND t.repetir_dias IS NOT NULL AND t.vence IS NOT NULL AND t.vence < ? ORDER BY t.id`,
    )
    .all(hasta_s) as unknown as TareaConNombres[];
  for (const t of queSeRepiten) {
    for (const r of repeticionesPrevistas(t, hasta_s, ahora_s, zona)) {
      if (r.dia_s < desde_s) continue;
      eventos.push({
        ...eventoTarea(t, hoy),
        uid: `repeticion-${t.id}-${r.k}`,
        clase: "repeticion",
        detalle: `Se repite cada ${t.repetir_dias} ${t.repetir_dias === 1 ? "día" : "días"}: previsión si la anterior se hace a tiempo.`,
        dia_s: r.dia_s,
        hasta_dia_s: r.dia_s,
        estado: "prevision",
        tarea_movible: null,
      });
    }
  }
  return eventos;
}

function gramosTexto(g: number): string {
  return g >= 1000 ? `${(g / 1000).toLocaleString("es-ES", { maximumFractionDigits: 2 })} kg` : `${Math.round(g)} g`;
}

function cosechas(
  desde_s: number,
  hasta_s: number,
  cultivos: Map<number, FilaCultivo>,
  zona: string,
  ahora_s: number,
  db: DatabaseSync,
): EventoCalendario[] {
  const filas = db
    .prepare(
      `SELECT id, cultivo_id, ts, peso_g, cantidad, unidad, oleada FROM anotaciones
        WHERE tipo = 'cosecha' AND borrada_en IS NULL AND ts >= ? AND ts < ? ORDER BY ts, id`,
    )
    .all(desde_s, hasta_s) as unknown as (MedidaCosecha & { id: number; cultivo_id: number; ts: number; oleada: number | null })[];
  const eventos: EventoCalendario[] = [];
  for (const f of filas) {
    const c = cultivos.get(Number(f.cultivo_id));
    // Las de un cultivo que ya no se cosecha (pasó a ser de colección) se quedan en su diario.
    if (!c || !seCosecha(c.tipo)) continue;
    const dia = inicioDelDia(Number(f.ts), zona);
    const medida = textoMedida(f, gramosTexto);
    const cuanto = medida ? `, ${medida}` : "";
    eventos.push({
      uid: `cosecha-${f.id}`,
      tipo: "cosecha",
      clase: "cosecha",
      titulo: `Cosecha de ${c.nombre}${cuanto}`,
      detalle: `${nombreTanda(vocabulario(c.tipo).tanda, f.oleada === null ? null : Number(f.oleada))}.`,
      dia_s: dia,
      hasta_dia_s: dia,
      hora_s: null,
      href: enlaceAnotacion(c.id, f.id),
      cultivo_id: c.id,
      estacion_id: c.estacion_id,
      estado: "normal",
      tarea_movible: null,
    });
  }
  // La próxima oleada: solo si hay estimación y aún no ha pasado su rango.
  const fichas = fichasRendimiento(zona, ahora_s, db);
  for (const p of proximasOleadas(
    fichas.filter((f) => f.en_curso),
    fichas,
    zona,
    ahora_s,
  )) {
    if (!p.base || p.base.estado === "pasada") continue;
    const c = cultivos.get(p.id);
    if (!c) continue;
    const { tanda } = vocabulario(c.tipo);
    eventos.push({
      uid: `oleada-${p.id}-${p.ultima_oleada + 1}`,
      tipo: "cosecha",
      clase: "oleada",
      titulo: `${nombreTanda(tanda, p.ultima_oleada + 1)} de ${c.nombre} (${tanda.femenino ? "estimada" : "estimado"})`,
      detalle: `Entre ${p.base.minimo} y ${p.base.maximo} días después de la primera cosecha ${deTermino(tanda)} ${p.ultima_oleada}.`,
      dia_s: p.base.desde_s,
      hasta_dia_s: p.base.hasta_s,
      hora_s: null,
      href: `/cultivos/${c.id}/rendimiento`,
      cultivo_id: c.id,
      estacion_id: c.estacion_id,
      estado: "prevision",
      tarea_movible: null,
    });
  }
  return eventos;
}

/**
 * Cuándo tocará un mantenimiento: por días, el día exacto; por horas de uso, al ritmo medio
 * de uso desde la última vez (hace falta al menos un día de uso para estimarlo). Si ya
 * toca, hoy. `null` sin recordatorio, sin uso o demasiado lejos.
 */
export function diaPrevistoMantenimiento(
  e: Pick<EstadoMantenimiento, "umbral" | "falta" | "vencido" | "desde" | "uso" | "unidad">,
  ahora_s: number,
  zona: string,
): { dia_s: number; estimado: boolean } | null {
  if (e.umbral === null || e.falta === null) return null;
  const hoy = inicioDelDia(ahora_s, zona);
  if (e.vencido) return { dia_s: hoy, estimado: false };
  if (e.unidad === "dias") {
    // Días de calendario (un día con cambio de hora no adelanta la fecha), a la misma hora.
    const enteros = Math.floor(e.umbral);
    const cuando = sumarDias(e.desde, enteros, zona) + (e.desde - inicioDelDia(e.desde, zona)) + (e.umbral - enteros) * 86_400;
    return { dia_s: Math.max(hoy, inicioDelDia(cuando, zona)), estimado: false };
  }
  const dias = (ahora_s - e.desde) / 86_400;
  if (dias < 1 || e.uso <= 0) return null;
  const faltan = e.falta / (e.uso / dias);
  if (!Number.isFinite(faltan) || faltan > MAXIMO_DIAS_PREVISION) return null;
  return { dia_s: inicioDelDia(ahora_s + faltan * 86_400, zona), estimado: true };
}

function mantenimientos(
  estados: EstadosMantenimiento,
  zona: string,
  ahora_s: number,
  db: DatabaseSync,
): EventoCalendario[] {
  const estaciones = db.prepare("SELECT id, nombre FROM estaciones ORDER BY id").all() as { id: number; nombre: string }[];
  const eventos: EventoCalendario[] = [];
  for (const est of estaciones) {
    const id = Number(est.id);
    const conTarea = tareasDeMantenimiento(id, db);
    for (const e of estados(id)) {
      // Si ya tiene su tarea pendiente, la tarea lo dice en el calendario.
      if (conTarea[e.tipo] !== undefined) continue;
      const previsto = diaPrevistoMantenimiento(e, ahora_s, zona);
      if (!previsto) continue;
      eventos.push({
        uid: `mantenimiento-${id}-${e.tipo}`,
        tipo: "mantenimiento",
        clase: "mantenimiento",
        titulo: `${e.nombre}: ${est.nombre}`,
        detalle: e.vencido
          ? `Ya toca ${e.accion}.`
          : previsto.estimado
            ? `Toca ${e.accion}; estimado al ritmo de uso desde la última vez.`
            : `Toca ${e.accion}.`,
        dia_s: previsto.dia_s,
        hasta_dia_s: previsto.dia_s,
        hora_s: null,
        href: `/estaciones/${id}/mantenimiento`,
        cultivo_id: null,
        estacion_id: id,
        estado: e.vencido ? "vencida" : "prevision",
        tarea_movible: null,
      });
    }
  }
  return eventos;
}

function iniciosYCierres(cultivos: Map<number, FilaCultivo>, zona: string): EventoCalendario[] {
  const eventos: EventoCalendario[] = [];
  for (const c of cultivos.values()) {
    const base = { tipo: "cultivo" as const, hora_s: null, href: `/cultivos/${c.id}`, cultivo_id: c.id, estacion_id: c.estacion_id, estado: "normal" as const, tarea_movible: null };
    const inicio = inicioDelDia(c.inicio, zona);
    eventos.push({ ...base, uid: `inicio-${c.id}`, clase: "inicio", titulo: `Empieza ${c.nombre}`, detalle: "Inicio del cultivo.", dia_s: inicio, hasta_dia_s: inicio });
    if (c.fin !== null) {
      const fin = inicioDelDia(c.fin, zona);
      eventos.push({ ...base, uid: `cierre-${c.id}`, clase: "cierre", titulo: `Se cierra ${c.nombre}`, detalle: "Cierre del cultivo.", dia_s: fin, hasta_dia_s: fin });
    }
  }
  return eventos;
}

// ------------------------------------------------------------ todo junto

const ORDEN_CLASE: Record<ClaseEvento, number> = {
  tramo_fase: 0,
  aclimatacion: 0.5,
  companero: 0.7,
  inicio: 1,
  cambio_fase: 2,
  mantenimiento: 3,
  tarea: 4,
  repeticion: 5,
  cosecha: 6,
  oleada: 7,
  cierre: 8,
};

/**
 * Los eventos que caen en algún día de `[desde_s, hasta_s)` (medianoches locales), con los
 * filtros, ordenados por día, por clase y por hora. Cada fuente solo se consulta si su tipo
 * está pedido: el mantenimiento y la oleada estimada son lo más caro.
 */
export function eventosCalendario(desde_s: number, hasta_s: number, opciones: OpcionesCalendario): EventoCalendario[] {
  const db = opciones.db ?? dbCompartida();
  const { zona, ahora_s } = opciones;
  const filtro = opciones.filtro ?? {};
  const tipos = new Set<TipoCalendario>(
    filtro.tipos && filtro.tipos.length > 0 ? filtro.tipos : (Object.keys(TIPOS_CALENDARIO) as TipoCalendario[]),
  );
  const cultivos = new Map(
    (db.prepare("SELECT id, nombre, tipo, estacion_id, inicio, fin FROM cultivos").all() as unknown as FilaCultivo[]).map((c) => [
      Number(c.id),
      c,
    ]),
  );
  const eventos: EventoCalendario[] = [];
  if (tipos.has("fase")) {
    const programaciones = db
      .prepare(
        `SELECT id, cultivo_id, perfil_nombre, cuando, estado, fase, fase_dias, vuelta, fuera, aclimatar_dias, aclimatar_cada_h FROM programaciones
          WHERE borrada_en IS NULL AND estado <> 'cancelada' ORDER BY cuando, id`,
      )
      .all() as unknown as FilaProgramacion[];
    eventos.push(...cambiosDeFase(programaciones, cultivos, zona, ahora_s));
    eventos.push(...aclimataciones(desde_s, hasta_s, cultivos, zona, ahora_s, db));
    eventos.push(...avisosCompaneros(hasta_s, zona, ahora_s, db));
  }
  if (tipos.has("tarea")) eventos.push(...tareas(desde_s, hasta_s, zona, ahora_s, db));
  if (tipos.has("cosecha")) eventos.push(...cosechas(desde_s, hasta_s, cultivos, zona, ahora_s, db));
  if (tipos.has("mantenimiento") && filtro.cultivoId === undefined) {
    const estados = opciones.mantenimiento ?? ((id: number) => estadoMantenimientoEnCache(id, { db, ahora: ahora_s * 1000 }));
    eventos.push(...mantenimientos(estados, zona, ahora_s, db));
  }
  if (tipos.has("cultivo")) eventos.push(...iniciosYCierres(cultivos, zona));
  const deLaZona =
    filtro.zonaId === undefined
      ? null
      : new Set(
          (db.prepare("SELECT id FROM estaciones WHERE zona_id IS ?").all(filtro.zonaId === 0 ? null : filtro.zonaId) as { id: number }[]).map((e) =>
            Number(e.id),
          ),
        );
  return eventos
    .filter((e) => caeEn(e, desde_s, hasta_s))
    .filter((e) => filtro.estacionId === undefined || e.estacion_id === filtro.estacionId)
    .filter((e) => deLaZona === null || (e.estacion_id !== null && deLaZona.has(e.estacion_id)))
    .filter((e) => filtro.cultivoId === undefined || e.cultivo_id === filtro.cultivoId)
    .sort(
      (a, b) =>
        a.dia_s - b.dia_s ||
        ORDEN_CLASE[a.clase] - ORDEN_CLASE[b.clase] ||
        (a.hora_s ?? 0) - (b.hora_s ?? 0) ||
        a.uid.localeCompare(b.uid),
    );
}

// ------------------------------------------------------------ la petición de la página

export type ModoCalendario = "mes" | "semana" | "agenda";

export const MODOS_CALENDARIO: Record<ModoCalendario, string> = { mes: "Mes", semana: "Semana", agenda: "Agenda" };

type Parametros = Record<string, string | string[] | undefined>;

const uno = (v: string | string[] | undefined): string | undefined => (Array.isArray(v) ? v[0] : v);

function entero(v: string | string[] | undefined): number | undefined {
  const t = uno(v);
  return t !== undefined && /^[1-9]\d{0,9}$/.test(t) ? Number(t) : undefined;
}

export interface PeticionCalendario {
  modo: ModoCalendario;
  /** Medianoche local del día pedido (hoy si no se pide). */
  fecha_s: number;
  /** Si la fecha vino en la URL. */
  fechaPedida: boolean;
  filtro: Required<Pick<FiltroCalendario, "tipos">> & Pick<FiltroCalendario, "estacionId" | "zonaId" | "cultivoId">;
}

/**
 * Lee la URL de `/calendario` (y del iCal): `ver` (mes, semana o agenda), `fecha`
 * (`AAAA-MM-DD`), `tipo` (repetible, o separado por comas), `caja`, `zona` y `cultivo`. Lo que no
 * vale se ignora.
 */
export function leerPeticionCalendario(parametros: Parametros, zona: string, ahora_s: number, zonas: readonly Zona[] = []): PeticionCalendario {
  const ver = uno(parametros.ver);
  const modo: ModoCalendario = ver === "semana" || ver === "agenda" ? ver : "mes";
  const pedida = leerDia(uno(parametros.fecha), zona);
  const deZona = valorFiltroZona(leerFiltroZona(parametros.zona, zonas));
  const tiposCrudos = [parametros.tipo].flat().filter((v): v is string => typeof v === "string").flatMap((v) => v.split(","));
  const tipos = (Object.keys(TIPOS_CALENDARIO) as TipoCalendario[]).filter((t) => tiposCrudos.includes(t));
  return {
    modo,
    fecha_s: pedida ?? inicioDelDia(ahora_s, zona),
    fechaPedida: pedida !== null,
    filtro: { tipos, estacionId: entero(parametros.caja), zonaId: deZona === null ? undefined : Number(deZona), cultivoId: entero(parametros.cultivo) },
  };
}

/** Los parámetros de la URL de una petición (sin los que valen lo de por defecto). */
export function parametrosCalendario(
  p: Pick<PeticionCalendario, "modo" | "filtro"> & { fecha_s: number | null },
  zona: string,
): Record<string, string | string[] | undefined> {
  return {
    ver: p.modo === "mes" ? undefined : p.modo,
    fecha: p.fecha_s === null ? undefined : fechaParaCampo(p.fecha_s, zona),
    tipo: p.filtro.tipos.length > 0 ? [...p.filtro.tipos] : undefined,
    caja: p.filtro.estacionId === undefined ? undefined : String(p.filtro.estacionId),
    zona: p.filtro.zonaId === undefined ? undefined : String(p.filtro.zonaId),
    cultivo: p.filtro.cultivoId === undefined ? undefined : String(p.filtro.cultivoId),
  };
}

/** Los días que se ven: para el mes, de su lunes al domingo de su última semana; para la semana, sus siete; para la agenda, el mes. */
export function periodoCalendario(modo: ModoCalendario, fecha_s: number, zona: string): { desde_s: number; hasta_s: number } {
  if (modo === "semana") {
    const lunes = inicioDeSemana(fecha_s, zona);
    return { desde_s: lunes, hasta_s: sumarDias(lunes, 7, zona) };
  }
  const primero = inicioDeMes(fecha_s, zona);
  const siguiente = inicioDeMes(fecha_s, zona, 1);
  if (modo === "agenda") return { desde_s: primero, hasta_s: siguiente };
  const desde = inicioDeSemana(primero, zona);
  const ultimo = sumarDias(siguiente, -1, zona);
  return { desde_s: desde, hasta_s: sumarDias(inicioDeSemana(ultimo, zona), 7, zona) };
}

/**
 * ¿Es el periodo en curso? La semana, si tiene hoy; el mes y la agenda, si son los del mes de
 * hoy (el mes de enero enseña también los últimos días de diciembre, y no por eso está en curso).
 */
export function periodoEnCurso(modo: ModoCalendario, fecha_s: number, ahora_s: number, zona: string): boolean {
  return modo === "semana"
    ? inicioDeSemana(fecha_s, zona) === inicioDeSemana(ahora_s, zona)
    : inicioDeMes(fecha_s, zona) === inicioDeMes(ahora_s, zona);
}

/**
 * El resumen de los días pasados plegados: «29 días anteriores · 24 hechas, 4 vencidas».
 * `conTareas` es falso si el filtro deja fuera las tareas: entonces solo cuenta los días.
 */
export function textoDiasAnteriores(dias: number, eventos: readonly Pick<EventoCalendario, "estado">[], conTareas = true): string {
  const texto = dias === 1 ? "1 día anterior" : `${dias} días anteriores`;
  if (!conTareas) return texto;
  const hechas = eventos.filter((e) => e.estado === "hecha").length;
  const vencidas = eventos.filter((e) => e.estado === "vencida").length;
  if (hechas + vencidas === 0) return `${texto} · sin tareas`;
  const partes = [
    hechas > 0 ? `${hechas} ${hechas === 1 ? "hecha" : "hechas"}` : null,
    vencidas > 0 ? `${vencidas} ${vencidas === 1 ? "vencida" : "vencidas"}` : "ninguna vencida",
  ];
  return `${texto} · ${partes.filter(Boolean).join(", ")}`;
}

/** La fecha de antes o de después: un mes en el mes y la agenda, una semana en la semana. */
export function fechaVecina(modo: ModoCalendario, fecha_s: number, sentido: -1 | 1, zona: string): number {
  return modo === "semana" ? sumarDias(fecha_s, 7 * sentido, zona) : inicioDeMes(fecha_s, zona, sentido);
}


/** «diciembre de 2026», «semana del 30 nov al 6 dic de 2026». */
export function tituloPeriodo(modo: ModoCalendario, fecha_s: number, zona: string): string {
  if (modo === "semana") {
    const lunes = inicioDeSemana(fecha_s, zona);
    const domingo = sumarDias(lunes, 6, zona);
    const corto = formatoFecha("corta", zona);
    return `Semana del ${corto.format(new Date(lunes * 1000))} al ${corto.format(new Date(domingo * 1000))} de ${partesLocales(domingo, zona).anio}`;
  }
  return formatoFecha("mes", zona).format(new Date(fecha_s * 1000));
}

/** «domingo, 6 de diciembre». */
export function textoDia(dia_s: number, zona: string): string {
  return formatoFecha("diaLargo", zona).format(new Date(dia_s * 1000));
}

/** «10:30» en la zona de la web. */
export function textoHora(t_s: number, zona: string): string {
  return formatoFecha("hora", zona).format(new Date(t_s * 1000));
}

export const DIAS_SEMANA = ["lunes", "martes", "miércoles", "jueves", "viernes", "sábado", "domingo"] as const;
