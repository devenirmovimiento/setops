// Mantenimiento de cada caja: cuándo se hizo por última vez cada tarea y cuánto se ha usado
// la caja desde entonces, para avisar cuando toca otra vez.
//
// - deposito: rellenar el agua. Horas de atomizador desde el último relleno; el umbral es
//   de cada caja (`estaciones.deposito_horas`, lo que aguanta su depósito) y sin él no hay
//   recordatorio.
// - filtro: cambiar el HEPA. Horas de ventilador desde el último cambio.
// - discos: cambiar los discos de los atomizadores. Horas de atomizador.
// - calibracion_co2: días desde la última calibración, contando también las
//   recalibraciones hechas desde el panel (eventos `calibracion_co2` de gravedad «info»).
// - limpieza: días desde la última limpieza.
//
// Las horas de uso salen de las fracciones de actividad que guarda el recolector: en
// `lecturas`, una fila por minuto; más atrás, si la retención ya las ha borrado, de los
// agregados de `lecturas_hora`. «Horas de atomizador» son las de cualquiera de ellos
// encendido (el más usado de cada minuto o de cada hora), también los añadidos con función
// `humedad`: van a la vez y gastan el mismo depósito. «Horas de ventilador», igual con los de
// renovación (el de siempre y los añadidos): el aire de todos pasa por el filtro. Una tarea
// que nunca se ha apuntado cuenta desde el alta de la estación.
//
// Lo que la caja declara no llevar (firmware 0.31.0, src/lib/piezas-caja.ts) no pide
// mantenimiento: sin atomizadores no hay depósito ni discos, sin ventilador no hay filtro y
// sin SCD40 no hay calibración del CO₂.
//
// Al pasar un umbral, el motor de alertas (src/lib/alertas.ts) da una alerta de regla
// `mantenimiento` con el tipo como clave; «Hecho hoy» la resuelve al momento. El aviso de lo
// vencido ofrece además «Crear tarea» (una por aviso, `crearTareaDeMantenimiento` en
// src/lib/tareas.ts); «Hecho hoy» la da por hecha, y hacer la tarea ofrece apuntar el
// mantenimiento.

import type { DatabaseSync } from "node:sqlite";
import { db as dbCompartida } from "./db";
import { anotarEvento } from "./eventos";
import type { PiezasCaja } from "./piezas-caja";
import { piezasDeEstacion } from "./piezas-estacion";
import { HORA_S, inicioHora, sqlFraccionAnadidas, sqlMinutosAnadidasHora, tieneSalidasAnadidas } from "./historico";

export type TipoMantenimiento = "deposito" | "filtro" | "discos" | "calibracion_co2" | "limpieza";

export type UnidadUso = "h_atomizador" | "h_ventilador" | "dias";

export interface DefinicionMantenimiento {
  tipo: TipoMantenimiento;
  /** Nombre de la tarea, para la fila del panel. */
  nombre: string;
  /** Lo que hay que hacer, en infinitivo y en minúscula, para avisos y alertas. */
  accion: string;
  unidad: UnidadUso;
}

/** Los tipos, en el orden en que se pintan. */
export const TIPOS_MANTENIMIENTO: readonly DefinicionMantenimiento[] = [
  { tipo: "deposito", nombre: "Depósito de agua", accion: "rellenar el depósito", unidad: "h_atomizador" },
  { tipo: "filtro", nombre: "Filtro HEPA", accion: "cambiar el filtro HEPA", unidad: "h_ventilador" },
  { tipo: "discos", nombre: "Discos de los atomizadores", accion: "cambiar los discos de los atomizadores", unidad: "h_atomizador" },
  { tipo: "calibracion_co2", nombre: "Calibración del CO₂", accion: "calibrar el sensor de CO₂", unidad: "dias" },
  { tipo: "limpieza", nombre: "Limpieza de la caja", accion: "limpiar la caja", unidad: "dias" },
];

export function esTipoMantenimiento(valor: unknown): valor is TipoMantenimiento {
  return TIPOS_MANTENIMIENTO.some((t) => t.tipo === valor);
}

export function definicionDe(tipo: TipoMantenimiento): DefinicionMantenimiento {
  return TIPOS_MANTENIMIENTO.find((t) => t.tipo === tipo)!;
}

// ------------------------------------------------------------ umbrales

/** Umbrales comunes a todas las cajas (el del depósito es de cada una). `null` = sin recordatorio. */
export interface UmbralesMantenimiento {
  filtro_h: number | null;
  discos_h: number | null;
  calibracion_dias: number | null;
  limpieza_dias: number | null;
}

export const UMBRALES_POR_DEFECTO: UmbralesMantenimiento = {
  filtro_h: 500,
  discos_h: 3_000,
  calibracion_dias: 180,
  limpieza_dias: 30,
};

const VARIABLES: Record<keyof UmbralesMantenimiento, string> = {
  filtro_h: "SETOPS_MANTENIMIENTO_FILTRO_H",
  discos_h: "SETOPS_MANTENIMIENTO_DISCOS_H",
  calibracion_dias: "SETOPS_MANTENIMIENTO_CALIBRACION_DIAS",
  limpieza_dias: "SETOPS_MANTENIMIENTO_LIMPIEZA_DIAS",
};

/**
 * Umbrales desde las variables `SETOPS_MANTENIMIENTO_*`. Vacía = el de por defecto; `no`
 * quita ese recordatorio. Un valor que no vale deja el de por defecto y un aviso que nombra
 * la variable, no su valor.
 */
export function umbralesMantenimiento(env: Record<string, string | undefined> = process.env): {
  umbrales: UmbralesMantenimiento;
  avisos: string[];
} {
  const avisos: string[] = [];
  const umbrales = { ...UMBRALES_POR_DEFECTO };
  for (const clave of Object.keys(VARIABLES) as (keyof UmbralesMantenimiento)[]) {
    const nombre = VARIABLES[clave];
    const texto = env[nombre]?.trim();
    if (!texto) continue;
    if (/^(no|off|false)$/i.test(texto)) {
      umbrales[clave] = null;
      continue;
    }
    const valor = Number(texto.replace(",", "."));
    if (!Number.isFinite(valor) || valor <= 0) {
      avisos.push(`${nombre} no es un valor válido: se usa el de por defecto (${UMBRALES_POR_DEFECTO[clave]}).`);
      continue;
    }
    umbrales[clave] = valor;
  }
  return { umbrales, avisos };
}

/** Lo que aguanta el depósito de una caja, en horas de atomizador. `null` = sin definir. */
export function duracionDeposito(estacionId: number, db: DatabaseSync = dbCompartida()): number | null {
  const f = db.prepare("SELECT deposito_horas FROM estaciones WHERE id = ?").get(estacionId) as
    | { deposito_horas: number | null }
    | undefined;
  return f?.deposito_horas ?? null;
}

/** Valor máximo que se acepta para lo que aguanta el depósito. */
export const DEPOSITO_HORAS_MAXIMO = 10_000;

/**
 * Valida el campo «horas de atomizador que aguanta el depósito»: vacío = sin recordatorio.
 * Devuelve el número (o `null`) o el mensaje de error.
 */
export function validarDuracionDeposito(texto: string): { ok: true; horas: number | null } | { ok: false; mensaje: string } {
  const limpio = texto.trim();
  if (!limpio) return { ok: true, horas: null };
  const valor = Number(limpio.replace(",", "."));
  if (!Number.isFinite(valor) || valor <= 0 || valor > DEPOSITO_HORAS_MAXIMO) {
    return { ok: false, mensaje: `Tiene que ser un número de horas mayor que 0 y de ${DEPOSITO_HORAS_MAXIMO.toLocaleString("es-ES")} como mucho, o vacío para no avisar.` };
  }
  return { ok: true, horas: valor };
}

/** Guarda lo que aguanta el depósito. Devuelve `false` si la estación ya no existe. */
export function guardarDuracionDeposito(estacionId: number, horas: number | null, db: DatabaseSync = dbCompartida()): boolean {
  return Number(db.prepare("UPDATE estaciones SET deposito_horas = ? WHERE id = ?").run(horas, estacionId).changes) > 0;
}

/** Umbral de un tipo en esta caja, en su unidad. `null` = sin recordatorio. */
export function umbralDe(tipo: TipoMantenimiento, umbrales: UmbralesMantenimiento, deposito_h: number | null): number | null {
  switch (tipo) {
    case "deposito":
      return deposito_h;
    case "filtro":
      return umbrales.filtro_h;
    case "discos":
      return umbrales.discos_h;
    case "calibracion_co2":
      return umbrales.calibracion_dias;
    case "limpieza":
      return umbrales.limpieza_dias;
  }
}

// ------------------------------------------------------------ uso

/**
 * Horas de actuador entre `desde_s` y `hasta_s` (segundos Unix). Suma las fracciones de
 * cada minuto de `lecturas`; lo que la retención ya ha borrado sale de `lecturas_hora`.
 * Las horas resumidas solo cuentan enteras: la hora en que cae `desde_s`, si ya no tiene
 * filas por minuto, no cuenta (como mucho una hora de menos).
 */
export function horasDeActuador(
  estacionId: number,
  actuador: "atomizador" | "ventilador",
  desde_s: number,
  hasta_s: number,
  db: DatabaseSync = dbCompartida(),
): number {
  if (hasta_s <= desde_s) return 0;
  // Por función: cualquier atomizador (humedad) o cualquier ventilador de renovación, también
  // los añadidos, el más usado de cada minuto o de cada hora. Sin añadidos de esa función, solo
  // las columnas de los de siempre.
  const funcion = actuador === "atomizador" ? "humedad" : "extraccion";
  const conAnadidas = tieneSalidasAnadidas(estacionId, funcion, db);
  const anadidaMinuto = conAnadidas ? `, COALESCE(${sqlFraccionAnadidas(funcion)}, 0)` : "";
  const anadidaHora = conAnadidas ? `, COALESCE(${sqlMinutosAnadidasHora(funcion)}, 0)` : "";
  const minuto =
    actuador === "atomizador"
      ? `MAX(COALESCE(atomizador_a_on, 0), COALESCE(atomizador_b_on, 0)${anadidaMinuto})`
      : conAnadidas
        ? `MAX(COALESCE(ventilador_on, 0)${anadidaMinuto})`
        : "COALESCE(ventilador_on, 0)";
  const hora =
    actuador === "atomizador"
      ? `MAX(COALESCE(atomizador_a_on_media * atomizador_a_on_n, 0), COALESCE(atomizador_b_on_media * atomizador_b_on_n, 0)${anadidaHora})`
      : conAnadidas
        ? `MAX(COALESCE(ventilador_on_media * ventilador_on_n, 0)${anadidaHora})`
        : "COALESCE(ventilador_on_media * ventilador_on_n, 0)";
  const sumaEntre = db.prepare(`SELECT COALESCE(SUM(${minuto}), 0) AS m FROM lecturas WHERE estacion_id = ? AND ts >= ? AND ts < ?`);
  // Lo mismo de una hora entera ya resumida con su actividad (migración 42): sus minutos con
  // algún atomizador, o los del ventilador. No con ventiladores de renovación añadidos: el
  // mayor de cada minuto no se guarda por hora.
  const deHoraResumida =
    actuador === "atomizador" ? "atomizador_alguno_min" : conAnadidas ? null : "COALESCE(ventilador_on_media * ventilador_on_n, 0)";
  const sumaMinutos = (desde: number) => {
    const fin = Math.floor(hasta_s) + 1;
    if (deHoraResumida === null) return (sumaEntre.get(estacionId, desde, fin) as { m: number }).m;
    // Las horas enteras resumidas, de su resumen; lo demás (los bordes y lo que aún no se ha
    // resumido), de sus minutos.
    const horas = db
      .prepare(
        `SELECT hora, ${deHoraResumida} AS m FROM lecturas_hora
          WHERE estacion_id = ? AND hora >= ? AND hora + ${HORA_S} <= ? AND atomizador_a_encendidos IS NOT NULL ORDER BY hora`,
      )
      .all(estacionId, desde, fin) as { hora: number; m: number | null }[];
    let total = 0;
    let cursor = desde;
    for (const h of horas) {
      const hora = Number(h.hora);
      if (hora > cursor) total += (sumaEntre.get(estacionId, cursor, hora) as { m: number }).m;
      total += Number(h.m ?? 0);
      cursor = hora + HORA_S;
    }
    if (fin > cursor) total += (sumaEntre.get(estacionId, cursor, fin) as { m: number }).m;
    return total;
  };

  // La retención borra desde lo más antiguo: desde la primera fila por minuto que queda,
  // las lecturas están enteras.
  const { primera } = db.prepare("SELECT MIN(ts) AS primera FROM lecturas WHERE estacion_id = ?").get(estacionId) as {
    primera: number | null;
  };
  if (primera !== null && desde_s >= primera) return sumaMinutos(desde_s) / 60;

  // Antes de `corte`, de las horas resumidas; desde `corte`, de las filas por minuto. Si la
  // hora de la primera fila ya está resumida, cuenta entera por su resumen.
  let corte = primera === null ? Infinity : inicioHora(primera);
  if (
    primera !== null &&
    db.prepare("SELECT 1 FROM lecturas_hora WHERE estacion_id = ? AND hora = ?").get(estacionId, corte) !== undefined
  ) {
    corte += HORA_S;
  }
  const { m: deHoras } = db
    .prepare(
      `SELECT COALESCE(SUM(${hora}), 0) AS m FROM lecturas_hora
        WHERE estacion_id = ? AND hora >= ? AND hora < ? AND hora + ${HORA_S} <= ?`,
    )
    .get(estacionId, desde_s, Number.isFinite(corte) ? corte : Number.MAX_SAFE_INTEGER, hasta_s + 1) as { m: number };
  const deMinutos = Number.isFinite(corte) ? sumaMinutos(Math.max(desde_s, corte)) : 0;
  return (deHoras + deMinutos) / 60;
}

export interface Mantenimiento {
  id: number;
  estacion_id: number;
  tipo: TipoMantenimiento;
  /** Segundos Unix. */
  fecha: number;
  nota: string;
}

export interface EstadoMantenimiento extends DefinicionMantenimiento {
  /** El último apuntado (o la última recalibración del CO₂ desde el panel). `null` si nunca. */
  ultimo: { fecha: number; nota: string; origen: "mantenimiento" | "calibracion" } | null;
  /** Desde cuándo se cuenta el uso: el último, o el alta de la estación si nunca se hizo. */
  desde: number;
  /** Uso desde entonces, en horas o días según `unidad`. */
  uso: number;
  /** Umbral en la misma unidad. `null` = sin recordatorio. */
  umbral: number | null;
  /** Lo que falta para el umbral (negativo si ya se ha pasado). `null` sin umbral. */
  falta: number | null;
  vencido: boolean;
}

export interface OpcionesMantenimiento {
  db?: DatabaseSync;
  /** ms Unix. */
  ahora?: number;
  umbrales?: UmbralesMantenimiento;
  /** Lo que lleva la caja; por defecto, lo que la web sabe de ella (`piezasDeEstacion`). */
  piezas?: PiezasCaja;
}

/** La pieza de la que es cada tipo; la limpieza es de cualquier caja. */
const PIEZA_DE: Record<TipoMantenimiento, keyof PiezasCaja | null> = {
  deposito: "atomizadores",
  filtro: "ventilador",
  discos: "atomizadores",
  calibracion_co2: "co2",
  limpieza: null,
};

function altaDe(estacionId: number, db: DatabaseSync): number | null {
  const f = db.prepare("SELECT creada_en FROM estaciones WHERE id = ?").get(estacionId) as
    | { creada_en: string }
    | undefined;
  if (!f) return null;
  const ms = Date.parse(f.creada_en);
  return Number.isFinite(ms) ? Math.floor(ms / 1000) : 0;
}

/** Último mantenimiento de cada tipo de una estación. */
function ultimosDe(estacionId: number, db: DatabaseSync): Map<TipoMantenimiento, Mantenimiento> {
  const filas = db
    .prepare(
      `SELECT m.* FROM mantenimientos m
        WHERE m.estacion_id = ? AND m.id = (
          SELECT id FROM mantenimientos WHERE estacion_id = m.estacion_id AND tipo = m.tipo ORDER BY fecha DESC, id DESC LIMIT 1
        )`,
    )
    .all(estacionId) as unknown as Mantenimiento[];
  return new Map(filas.map((f) => [f.tipo, f]));
}

/**
 * Estado de cada tipo de mantenimiento de una estación, en el orden de
 * `TIPOS_MANTENIMIENTO` y sin los de piezas que la caja no lleva. Vacío si la estación no existe.
 */
export function estadoMantenimiento(estacionId: number, opciones: OpcionesMantenimiento = {}): EstadoMantenimiento[] {
  const db = opciones.db ?? dbCompartida();
  const ahora_s = Math.floor((opciones.ahora ?? Date.now()) / 1000);
  const umbrales = opciones.umbrales ?? umbralesMantenimiento().umbrales;
  const alta = altaDe(estacionId, db);
  if (alta === null) return [];
  const deposito = duracionDeposito(estacionId, db);
  const ultimos = ultimosDe(estacionId, db);
  // Recalibraciones hechas desde el panel: cuentan como calibración.
  const calibrada = db
    .prepare("SELECT MAX(ts) AS ts FROM eventos WHERE estacion_id = ? AND tipo = 'calibracion_co2' AND gravedad = 'info'")
    .get(estacionId) as { ts: number | null };

  const piezas = opciones.piezas ?? piezasDeEstacion(estacionId, db);
  const suyos = TIPOS_MANTENIMIENTO.filter(({ tipo }) => {
    const pieza = PIEZA_DE[tipo];
    return pieza === null || piezas[pieza];
  });

  return suyos.map((def) => {
    const m = ultimos.get(def.tipo);
    let ultimo: EstadoMantenimiento["ultimo"] = m ? { fecha: m.fecha, nota: m.nota, origen: "mantenimiento" } : null;
    if (def.tipo === "calibracion_co2" && calibrada.ts !== null && (!ultimo || calibrada.ts > ultimo.fecha)) {
      ultimo = { fecha: calibrada.ts, nota: "", origen: "calibracion" };
    }
    const desde = ultimo?.fecha ?? alta;
    const uso =
      def.unidad === "dias"
        ? Math.max(0, ahora_s - desde) / 86_400
        : horasDeActuador(estacionId, def.unidad === "h_atomizador" ? "atomizador" : "ventilador", desde, ahora_s, db);
    const umbral = umbralDe(def.tipo, umbrales, deposito);
    const falta = umbral === null ? null : umbral - uso;
    return { ...def, ultimo, desde, uso, umbral, falta, vencido: falta !== null && falta <= 0 };
  });
}

/** Cuánto vale el estado calculado para el panel, que se refresca cada 5 s. */
export const CACHE_MANTENIMIENTO_MS = 60_000;

// Por base de datos: los tests abren varias y repiten ids de estación.
type CacheMantenimiento = WeakMap<DatabaseSync, Map<number, { en: number; clave: string; estado: EstadoMantenimiento[] }>>;
const global_ = globalThis as unknown as { __setopsCacheMantenimiento?: CacheMantenimiento };

/**
 * `estadoMantenimiento` con caché de un minuto por estación, para el panel: sumar las horas
 * desde el último cambio puede recorrer meses de lecturas. Un mantenimiento apuntado, un
 * depósito cambiado, una recalibración o un cambio en lo que lleva la caja la invalidan al momento.
 */
export function estadoMantenimientoEnCache(estacionId: number, opciones: OpcionesMantenimiento = {}): EstadoMantenimiento[] {
  const db = opciones.db ?? dbCompartida();
  const ahora = opciones.ahora ?? Date.now();
  const piezas = opciones.piezas ?? piezasDeEstacion(estacionId, db);
  const f = db
    .prepare(
      `SELECT (SELECT COALESCE(MAX(id), 0) FROM mantenimientos WHERE estacion_id = ?) AS m,
              (SELECT COALESCE(MAX(id), 0) FROM eventos WHERE estacion_id = ? AND tipo = 'calibracion_co2') AS c,
              (SELECT deposito_horas FROM estaciones WHERE id = ?) AS d`,
    )
    .get(estacionId, estacionId, estacionId) as { m: number; c: number; d: number | null };
  const clave = `${f.m}|${f.c}|${f.d}|${JSON.stringify(opciones.umbrales ?? null)}|${JSON.stringify(piezas)}`;
  const caches = (global_.__setopsCacheMantenimiento ??= new WeakMap());
  let cache = caches.get(db);
  if (!cache) caches.set(db, (cache = new Map()));
  const guardado = cache.get(estacionId);
  if (guardado && guardado.clave === clave && ahora >= guardado.en && ahora - guardado.en < CACHE_MANTENIMIENTO_MS) {
    return guardado.estado;
  }
  const estado = estadoMantenimiento(estacionId, { ...opciones, db, ahora, piezas });
  cache.set(estacionId, { en: ahora, clave, estado });
  return estado;
}

/** Unidad de un uso para los textos. */
export function textoUso(valor: number, unidad: UnidadUso): string {
  const n = (v: number, d: number) => v.toLocaleString("es-ES", { maximumFractionDigits: d });
  if (unidad === "dias") {
    const d = Math.floor(valor);
    return `${n(d, 0)} ${d === 1 ? "día" : "días"}`;
  }
  const h = valor < 10 ? n(valor, 1) : n(Math.round(valor), 0);
  return `${h} h de ${unidad === "h_atomizador" ? "atomizador" : "ventilador"}`;
}

/** «a las 500 h de ventilador», «a los 30 días». */
export function textoUmbral(umbral: number, unidad: UnidadUso): string {
  return `${unidad === "dias" ? "a los" : "a las"} ${textoUso(umbral, unidad)}`;
}

/**
 * Lo vencido que pide atención: todo lo vencido menos lo que tiene su alerta pospuesta
 * (`pospuestos`, tipo → hasta cuándo; `mantenimientosPospuestos` en src/lib/alertas.ts). Es lo
 * que sale como aviso en «Ahora» y lo que cuenta la marca de la pestaña «Mantenimiento».
 */
export function vencidosSinPosponer(
  estado: EstadoMantenimiento[],
  pospuestos: Partial<Record<TipoMantenimiento, number>>,
): EstadoMantenimiento[] {
  return estado.filter((e) => e.vencido && pospuestos[e.tipo] === undefined);
}

/** Título y mensaje de la alerta (y del aviso del panel) de un mantenimiento vencido. */
export function textosVencido(e: EstadoMantenimiento): { titulo: string; mensaje: string } {
  const desde = e.ultimo ? "desde la última vez" : "desde el alta de la estación (nunca se ha apuntado)";
  return {
    titulo: `toca ${e.accion}`,
    mensaje: `${e.nombre}: ${textoUso(e.uso, e.unidad)} ${desde}; el recordatorio es ${textoUmbral(e.umbral!, e.unidad)}`,
  };
}

// ------------------------------------------------------------ registrar

/**
 * Apunta un mantenimiento hecho ahora: la fila, un evento en el registro de la estación y,
 * si había una alerta activa de ese tipo, la da por resuelta (con su aviso de resolución
 * por los canales). Si había una tarea pendiente de ese aviso, la marca hecha. Devuelve el
 * id, o `null` si la estación ya no existe.
 */
export function registrarMantenimiento(
  estacionId: number,
  tipo: TipoMantenimiento,
  nota: string,
  opciones: { db?: DatabaseSync; ahora?: number } = {},
): number | null {
  const db = opciones.db ?? dbCompartida();
  const ahora_s = Math.floor((opciones.ahora ?? Date.now()) / 1000);
  const limpia = nota.trim().slice(0, NOTA_MAXIMA);
  const def = definicionDe(tipo);
  db.exec("BEGIN IMMEDIATE");
  try {
    const r = db
      .prepare("INSERT INTO mantenimientos (estacion_id, tipo, fecha, nota) SELECT id, ?, ?, ? FROM estaciones WHERE id = ?")
      .run(tipo, ahora_s, limpia, estacionId);
    if (Number(r.changes) === 0) {
      db.exec("ROLLBACK");
      return null;
    }
    const id = Number(r.lastInsertRowid);
    anotarEvento(
      estacionId,
      {
        tipo: "mantenimiento",
        gravedad: "info",
        mensaje: `Mantenimiento: ${def.accion}${limpia ? ` (${limpia})` : ""}`,
        datos: { tipo, nota: limpia },
      },
      ahora_s,
      db,
    );
    db.prepare(
      `UPDATE alertas SET estado = 'resuelta', resuelta_en = ?, aviso_pendiente = 'resuelta', aviso_desde = ?, canales_hechos = NULL
        WHERE estacion_id = ? AND regla = 'mantenimiento' AND clave = ? AND estado = 'activa'`,
    ).run(ahora_s, ahora_s, estacionId, tipo);
    // La tarea de ese aviso (src/lib/tareas.ts), si se había creado, queda hecha con él.
    db.prepare(
      "UPDATE tareas SET hecha_en = ? WHERE estacion_id = ? AND mantenimiento = ? AND hecha_en IS NULL AND borrada_en IS NULL",
    ).run(ahora_s, estacionId, tipo);
    db.exec("COMMIT");
    return id;
  } catch (e) {
    try {
      db.exec("ROLLBACK");
    } catch {
      /* ya no había transacción */
    }
    throw e;
  }
}

/** Longitud máxima de la nota de un mantenimiento. */
export const NOTA_MAXIMA = 200;

/** Últimos mantenimientos apuntados de una estación, del más nuevo al más viejo. */
export function listarMantenimientos(estacionId: number, limite = 10, db: DatabaseSync = dbCompartida()): Mantenimiento[] {
  return db
    .prepare("SELECT * FROM mantenimientos WHERE estacion_id = ? ORDER BY fecha DESC, id DESC LIMIT ?")
    .all(estacionId, limite) as unknown as Mantenimiento[];
}

/** Id del último mantenimiento apuntado de una estación (0 si ninguno), para invalidar cachés. */
export function ultimoIdMantenimiento(estacionId: number, db: DatabaseSync = dbCompartida()): number {
  const f = db.prepare("SELECT COALESCE(MAX(id), 0) AS id FROM mantenimientos WHERE estacion_id = ?").get(estacionId) as {
    id: number;
  };
  return f.id;
}
