// Mantenimiento de cada caja: cuándo se hizo por última vez cada tarea y cuánto se ha usado
// la caja desde entonces, para avisar cuando toca otra vez.
//
// - deposito: rellenar el agua. Horas de atomizador desde el último relleno; el umbral es
//   de cada caja (`estaciones.deposito_horas`, lo que aguanta su depósito) y sin él no hay
//   recordatorio.
// - limpieza_deposito: vaciar y limpiar el depósito de la niebla. Días desde la última vez, se
//   haya nebulizado o no: el agua quieta es justo lo que se quiere evitar. Es otra cosa que
//   rellenarlo (`deposito`) y que limpiar la caja (`limpieza`); ver `UMBRALES_POR_DEFECTO`.
// - filtro: cambiar el HEPA. Horas de ventilador desde el último cambio.
// - discos: cambiar los discos de los atomizadores. Horas de atomizador.
// - calibracion_co2: días desde la última calibración, contando también las
//   recalibraciones hechas desde el panel (eventos `calibracion_co2` de gravedad «info»).
// - calibracion_ph y calibracion_ec: días desde la última calibración de esa sonda del agua,
//   contando también las hechas desde el panel (eventos `calibracion_agua` del punto que la
//   empieza: el pH 7 borra los demás, y en la EC cuenta el patrón).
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
// mantenimiento: sin atomizadores no hay depósito (ni que rellenar ni que limpiar) ni discos, sin ventilador no hay filtro y
// sin SCD40 no hay calibración del CO₂. Y las sondas del agua, solo en las cajas que las llevan.
//
// Al pasar un umbral, el motor de alertas (src/lib/alertas.ts) da una alerta de regla
// `mantenimiento` con el tipo como clave; «Hecho hoy» la resuelve al momento. El aviso de lo
// vencido ofrece además «Crear tarea» (una por aviso, `crearTareaDeMantenimiento` en
// src/lib/tareas.ts); «Hecho hoy» la da por hecha, y hacer la tarea ofrece apuntar el
// mantenimiento.

import type { DatabaseSync } from "node:sqlite";
import type { IdSondaAgua, PuntoAgua } from "./api-estacion/agua";
import { db as dbCompartida } from "./db";
import { anotarEvento } from "./eventos";
import type { PiezasCaja } from "./piezas-caja";
import { piezasDeEstaciones } from "./piezas-estacion";
import { HORA_S, estacionesConAnadidas, inicioHora, sqlFraccionAnadidas, sqlMinutosAnadidasHora } from "./historico";

export type TipoMantenimiento = "deposito" | "limpieza_deposito" | "filtro" | "discos" | "calibracion_co2" | "calibracion_ph" | "calibracion_ec" | "contraste_humedad" | "limpieza";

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
  { tipo: "limpieza_deposito", nombre: "Limpieza del depósito", accion: "vaciar y limpiar el depósito", unidad: "dias" },
  { tipo: "filtro", nombre: "Filtro HEPA", accion: "cambiar el filtro HEPA", unidad: "h_ventilador" },
  { tipo: "discos", nombre: "Discos de los atomizadores", accion: "cambiar los discos de los atomizadores", unidad: "h_atomizador" },
  { tipo: "calibracion_co2", nombre: "Calibración del CO₂", accion: "calibrar el sensor de CO₂", unidad: "dias" },
  { tipo: "calibracion_ph", nombre: "Calibración del pH", accion: "calibrar la sonda de pH", unidad: "dias" },
  { tipo: "calibracion_ec", nombre: "Calibración de la conductividad", accion: "calibrar la sonda de conductividad", unidad: "dias" },
  // Para todas las cajas, lleven segundo sensor o no: un sensor de humedad no avisa cuando miente.
  { tipo: "contraste_humedad", nombre: "Contraste del sensor de humedad", accion: "contrastar el sensor de humedad con la prueba de la sal", unidad: "dias" },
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
  /** Las dos sondas del agua, pH y conductividad. */
  sondas_agua_dias: number | null;
  /** Contrastar el sensor de humedad (la prueba de la sal). */
  contraste_humedad_dias: number | null;
  limpieza_dias: number | null;
  /** Vaciar y limpiar el depósito de la niebla. */
  limpieza_deposito_dias: number | null;
}

export const UMBRALES_POR_DEFECTO: UmbralesMantenimiento = {
  filtro_h: 500,
  discos_h: 3_000,
  calibracion_dias: 180,
  // El fabricante de las EZO dice que basta una vez al año; una sonda de pH siempre en agua con
  // sales deriva antes. Los 60 días son criterio nuestro.
  sondas_agua_dias: 60,
  // Por encima del 80 % un sensor capacitivo se desvía (hasta +3 % tras 60 h, hoja de datos del
  // SHT45): cada 6 meses, como dice docs/problemas.md («Mantenimiento periódico»).
  contraste_humedad_dias: 180,
  limpieza_dias: 30,
  // La niebla ultrasónica echa al aire lo que haya en el agua. Para un humidificador doméstico la
  // EPA pide vaciarlo a diario y limpiarlo cada tres días, y los CDC, vaciarlo y limpiarlo a diario
  // ([G4] y [G5] de docs/especies-delicadas.md). Aquí va el plazo de limpieza de la EPA: el más
  // largo que tiene una fuente detrás. Un aviso diario se acabaría callando, y uno más largo no lo
  // respalda ninguna de las dos. No es un plazo que garantice nada: quien quiera el de los CDC pone 1.
  limpieza_deposito_dias: 3,
};

const VARIABLES: Record<keyof UmbralesMantenimiento, string> = {
  filtro_h: "SETOPS_MANTENIMIENTO_FILTRO_H",
  discos_h: "SETOPS_MANTENIMIENTO_DISCOS_H",
  calibracion_dias: "SETOPS_MANTENIMIENTO_CALIBRACION_DIAS",
  sondas_agua_dias: "SETOPS_MANTENIMIENTO_SONDAS_AGUA_DIAS",
  contraste_humedad_dias: "SETOPS_MANTENIMIENTO_CONTRASTE_HUMEDAD_DIAS",
  limpieza_dias: "SETOPS_MANTENIMIENTO_LIMPIEZA_DIAS",
  limpieza_deposito_dias: "SETOPS_MANTENIMIENTO_LIMPIEZA_DEPOSITO_DIAS",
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

/** Las estaciones con lo que aguanta su depósito puesto (`duracionDeposito`), con una sola consulta. */
export function estacionesConDeposito(db: DatabaseSync = dbCompartida()): Set<number> {
  const filas = db.prepare("SELECT id FROM estaciones WHERE deposito_horas IS NOT NULL").all() as { id: number }[];
  return new Set(filas.map((f) => Number(f.id)));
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
    case "limpieza_deposito":
      return umbrales.limpieza_deposito_dias;
    case "filtro":
      return umbrales.filtro_h;
    case "discos":
      return umbrales.discos_h;
    case "calibracion_co2":
      return umbrales.calibracion_dias;
    case "calibracion_ph":
    case "calibracion_ec":
      return umbrales.sondas_agua_dias;
    case "contraste_humedad":
      return umbrales.contraste_humedad_dias;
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
  return horasDeActuadores([{ estacion_id: estacionId, actuador, desde_s }], hasta_s, db)[0];
}

/** Un tramo de uso que sumar: de qué caja, de qué actuador y desde cuándo. */
export interface TramoDeUso {
  estacion_id: number;
  actuador: "atomizador" | "ventilador";
  desde_s: number;
}

/**
 * `horasDeActuador` de varios tramos, todos hasta `hasta_s`, en el mismo orden. Las consultas
 * son las mismas sean de dos cajas o de cincuenta: cada una lleva todos los tramos (en JSON).
 */
export function horasDeActuadores(tramos: readonly TramoDeUso[], hasta_s: number, db: DatabaseSync = dbCompartida()): number[] {
  const minutos = tramos.map(() => 0);
  const vivos = tramos.map((t, i) => ({ ...t, i })).filter((t) => hasta_s > t.desde_s);
  if (vivos.length === 0) return minutos;
  const fin = Math.floor(hasta_s) + 1;
  const ids = JSON.stringify([...new Set(vivos.map((t) => t.estacion_id))]);
  // La retención borra desde lo más antiguo: desde la primera fila por minuto que queda, las
  // lecturas están enteras. Y si la hora de esa primera fila ya está resumida.
  const primeras = new Map(
    (
      db
        .prepare(
          `SELECT id, primera, EXISTS (SELECT 1 FROM lecturas_hora WHERE estacion_id = id AND hora = (primera / ${HORA_S}) * ${HORA_S}) AS resumida
             FROM (SELECT value AS id, (SELECT MIN(ts) FROM lecturas WHERE estacion_id = value) AS primera FROM json_each(?))`,
        )
        .all(ids) as { id: number; primera: number | null; resumida: number }[]
    ).map((f) => [Number(f.id), { primera: f.primera === null ? null : Number(f.primera), resumida: Number(f.resumida) === 1 }]),
  );
  const sumar = (filas: unknown[]) => {
    for (const f of filas as { i: number; m: number | null }[]) minutos[Number(f.i)] += Number(f.m ?? 0);
  };

  for (const actuador of ["atomizador", "ventilador"] as const) {
    const suyos = vivos.filter((t) => t.actuador === actuador);
    if (suyos.length === 0) continue;
    // Por función: cualquier atomizador (humedad) o cualquier ventilador de renovación, también
    // los añadidos, el más usado de cada minuto o de cada hora. Sin añadidos de esa función en
    // ninguna de las cajas, solo las columnas de los de siempre.
    const funcion = actuador === "atomizador" ? "humedad" : "extraccion";
    const conAnadidas = estacionesConAnadidas(suyos.map((t) => t.estacion_id), funcion, db);
    const anadidaMinuto = conAnadidas.size > 0 ? `, COALESCE(${sqlFraccionAnadidas(funcion, "MAX", "l")}, 0)` : "";
    const anadidaHora = conAnadidas.size > 0 ? `, COALESCE(${sqlMinutosAnadidasHora(funcion, "MAX", "h")}, 0)` : "";
    const minuto =
      actuador === "atomizador"
        ? `MAX(COALESCE(l.atomizador_a_on, 0), COALESCE(l.atomizador_b_on, 0)${anadidaMinuto})`
        : `MAX(COALESCE(l.ventilador_on, 0), 0${anadidaMinuto})`;
    const hora =
      actuador === "atomizador"
        ? `MAX(COALESCE(h.atomizador_a_on_media * h.atomizador_a_on_n, 0), COALESCE(h.atomizador_b_on_media * h.atomizador_b_on_n, 0)${anadidaHora})`
        : `MAX(COALESCE(h.ventilador_on_media * h.ventilador_on_n, 0), 0${anadidaHora})`;
    // Lo mismo de una hora entera ya resumida con su actividad (migración 42): sus minutos con
    // algún atomizador, o los del ventilador.
    const horaResumida = actuador === "atomizador" ? "h.atomizador_alguno_min" : "h.ventilador_on_media * h.ventilador_on_n";

    // Antes de `corte`, de las horas resumidas; desde `corte`, de las filas por minuto. Si la
    // hora de la primera fila ya está resumida, cuenta entera por su resumen.
    const antiguos: [i: number, estacion: number, desde: number, corte: number][] = [];
    const recientes: { i: number; estacion: number; desde: number }[] = [];
    for (const t of suyos) {
      const { primera, resumida } = primeras.get(t.estacion_id)!;
      if (primera !== null && t.desde_s >= primera) {
        recientes.push({ i: t.i, estacion: t.estacion_id, desde: t.desde_s });
        continue;
      }
      const corte = primera === null ? Number.MAX_SAFE_INTEGER : inicioHora(primera) + (resumida ? HORA_S : 0);
      antiguos.push([t.i, t.estacion_id, t.desde_s, corte]);
      if (primera !== null) recientes.push({ i: t.i, estacion: t.estacion_id, desde: Math.max(t.desde_s, corte) });
    }
    if (antiguos.length > 0) {
      sumar(
        db
          .prepare(
            `SELECT t.value ->> 0 AS i, SUM(${hora}) AS m
               FROM json_each(:tramos) t CROSS JOIN lecturas_hora h
              WHERE h.estacion_id = t.value ->> 1 AND h.hora >= t.value ->> 2 AND h.hora < t.value ->> 3 AND h.hora + ${HORA_S} <= :hasta
              GROUP BY t.key`,
          )
          .all({ tramos: JSON.stringify(antiguos), hasta: hasta_s + 1 }),
      );
    }

    // Las horas enteras resumidas, de su resumen; lo demás (los bordes y lo que aún no se ha
    // resumido), de sus minutos. No con ventiladores de renovación añadidos: el mayor de cada
    // minuto no se guarda por hora.
    const huecos: [i: number, estacion: number, desde: number, hasta: number][] = [];
    const porHoras = recientes.filter((t) => actuador === "atomizador" || !conAnadidas.has(t.estacion));
    const cursor = new Map(recientes.map((t) => [t.i, t.desde]));
    const estacionDe = new Map(recientes.map((t) => [t.i, t.estacion]));
    if (porHoras.length > 0) {
      const resumidas = db
        .prepare(
          `SELECT i, SUM(m) AS m, MAX(hora) + ${HORA_S} AS hasta,
                  json_group_array(json_array(previa, hora)) FILTER (WHERE hora > previa) AS huecos
             FROM (SELECT t.value ->> 0 AS i, h.hora, ${horaResumida} AS m,
                          LAG(h.hora + ${HORA_S}, 1, t.value ->> 2) OVER (PARTITION BY t.key ORDER BY h.hora) AS previa
                     FROM json_each(:tramos) t CROSS JOIN lecturas_hora h
                    WHERE h.estacion_id = t.value ->> 1 AND h.hora >= t.value ->> 2 AND h.hora + ${HORA_S} <= :fin
                      AND h.atomizador_a_encendidos IS NOT NULL)
            GROUP BY i`,
        )
        .all({ tramos: JSON.stringify(porHoras.map((t) => [t.i, t.estacion, t.desde])), fin }) as {
        i: number;
        m: number | null;
        hasta: number;
        huecos: string;
      }[];
      sumar(resumidas);
      for (const r of resumidas) {
        const i = Number(r.i);
        for (const [desde, hasta] of JSON.parse(r.huecos) as [number, number][]) huecos.push([i, estacionDe.get(i)!, desde, hasta]);
        cursor.set(i, Number(r.hasta));
      }
    }
    for (const [i, desde] of cursor) if (fin > desde) huecos.push([i, estacionDe.get(i)!, desde, fin]);
    if (huecos.length > 0) {
      sumar(
        db
          .prepare(
            `SELECT t.value ->> 0 AS i, SUM(${minuto}) AS m
               FROM json_each(:tramos) t CROSS JOIN lecturas l
              WHERE l.estacion_id = t.value ->> 1 AND l.ts >= t.value ->> 2 AND l.ts < t.value ->> 3
              GROUP BY t.key`,
          )
          .all({ tramos: JSON.stringify(huecos) }),
      );
    }
  }
  return minutos.map((m) => m / 60);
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
  /** El último apuntado (o la última calibración del CO₂ o de una sonda del agua desde el panel). `null` si nunca. */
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
  limpieza_deposito: "atomizadores",
  filtro: "ventilador",
  discos: "atomizadores",
  calibracion_co2: "co2",
  calibracion_ph: "ph",
  calibracion_ec: "ec",
  contraste_humedad: null,
  limpieza: null,
};

/** Cuándo se calibró por última vez una sonda del agua desde el panel (`anotarCalibracionAgua`). */
const sqlCalibradaAgua = (sonda: IdSondaAgua, punto: PuntoAgua) =>
  `(SELECT MAX(ts) FROM eventos WHERE estacion_id = e.id AND tipo = 'calibracion_agua' AND datos ->> 'sonda' = '${sonda}' AND datos ->> 'punto' = '${punto}')`;

/**
 * Estado de cada tipo de mantenimiento de una estación, en el orden de
 * `TIPOS_MANTENIMIENTO` y sin los de piezas que la caja no lleva. Vacío si la estación no existe.
 */
export function estadoMantenimiento(estacionId: number, opciones: OpcionesMantenimiento = {}): EstadoMantenimiento[] {
  return estadosMantenimiento([estacionId], paraVarias(estacionId, opciones)).get(estacionId)!;
}

/** Lo de `OpcionesMantenimiento` para varias cajas a la vez. */
export interface OpcionesMantenimientos extends Omit<OpcionesMantenimiento, "piezas"> {
  /** Lo que lleva cada caja, por id; por defecto, lo que la web sabe de ellas (`piezasDeEstaciones`). */
  piezas?: ReadonlyMap<number, PiezasCaja>;
  /** Solo estos tipos (por defecto, todos): sumar las horas de los que no se miran no es gratis. */
  tipos?: readonly TipoMantenimiento[];
}

function paraVarias(estacionId: number, { piezas, ...resto }: OpcionesMantenimiento): OpcionesMantenimientos {
  return { ...resto, ...(piezas ? { piezas: new Map([[estacionId, piezas]]) } : {}) };
}

/**
 * `estadoMantenimiento` de varias estaciones, por id, con las mismas consultas sean dos o
 * cincuenta. Todas están en el mapa.
 */
export function estadosMantenimiento(estacionIds: readonly number[], opciones: OpcionesMantenimientos = {}): Map<number, EstadoMantenimiento[]> {
  const estados = new Map<number, EstadoMantenimiento[]>(estacionIds.map((id) => [id, []]));
  if (estacionIds.length === 0) return estados;
  const db = opciones.db ?? dbCompartida();
  const ahora_s = Math.floor((opciones.ahora ?? Date.now()) / 1000);
  const umbrales = opciones.umbrales ?? umbralesMantenimiento().umbrales;
  const ids = JSON.stringify(estacionIds);
  // El alta, el depósito y la última recalibración hecha desde el panel (cuenta como calibración).
  const cajas = db
    .prepare(
      `SELECT id, creada_en, deposito_horas,
              (SELECT MAX(ts) FROM eventos WHERE estacion_id = e.id AND tipo = 'calibracion_co2' AND gravedad = 'info') AS calibrada,
              ${sqlCalibradaAgua("ph", "medio")} AS calibrada_ph,
              ${sqlCalibradaAgua("ec", "patron")} AS calibrada_ec
         FROM estaciones e WHERE id IN (SELECT value FROM json_each(?))`,
    )
    .all(ids) as { id: number; creada_en: string; deposito_horas: number | null; calibrada: number | null; calibrada_ph: number | null; calibrada_ec: number | null }[];
  // El último mantenimiento de cada tipo de cada caja.
  const ultimos = new Map(
    (
      db
        .prepare(
          `SELECT m.* FROM mantenimientos m
            WHERE m.estacion_id IN (SELECT value FROM json_each(?)) AND m.id = (
              SELECT id FROM mantenimientos WHERE estacion_id = m.estacion_id AND tipo = m.tipo ORDER BY fecha DESC, id DESC LIMIT 1
            )`,
        )
        .all(ids) as unknown as Mantenimiento[]
    ).map((m) => [`${m.estacion_id}:${m.tipo}`, m]),
  );
  const piezas = opciones.piezas ?? piezasDeEstaciones(estacionIds, db);

  const pendientes = cajas.flatMap((caja) => {
    const id = Number(caja.id);
    const ms = Date.parse(caja.creada_en);
    const alta = Number.isFinite(ms) ? Math.floor(ms / 1000) : 0;
    return TIPOS_MANTENIMIENTO.filter(({ tipo }) => {
      const pieza = PIEZA_DE[tipo];
      return (!opciones.tipos || opciones.tipos.includes(tipo)) && (pieza === null || piezas.get(id)![pieza]);
    }).map((def) => {
      const m = ultimos.get(`${id}:${def.tipo}`);
      let ultimo: EstadoMantenimiento["ultimo"] = m ? { fecha: m.fecha, nota: m.nota, origen: "mantenimiento" } : null;
      const calibrada =
        def.tipo === "calibracion_co2" ? caja.calibrada : def.tipo === "calibracion_ph" ? caja.calibrada_ph : def.tipo === "calibracion_ec" ? caja.calibrada_ec : null;
      if (calibrada !== null && (!ultimo || calibrada > ultimo.fecha)) {
        ultimo = { fecha: calibrada, nota: "", origen: "calibracion" };
      }
      return { id, def, ultimo, desde: ultimo?.fecha ?? alta, umbral: umbralDe(def.tipo, umbrales, caja.deposito_horas) };
    });
  });
  const conHoras = pendientes.filter((p) => p.def.unidad !== "dias");
  const horas = horasDeActuadores(
    conHoras.map((p) => ({ estacion_id: p.id, actuador: p.def.unidad === "h_atomizador" ? "atomizador" : "ventilador", desde_s: p.desde })),
    ahora_s,
    db,
  );
  const horasDe = new Map(conHoras.map((p, i) => [p, horas[i]]));
  for (const p of pendientes) {
    const { id, def, ultimo, desde, umbral } = p;
    const uso = horasDe.get(p) ?? Math.max(0, ahora_s - desde) / 86_400;
    const falta = umbral === null ? null : umbral - uso;
    estados.get(id)!.push({ ...def, ultimo, desde, uso, umbral, falta, vencido: falta !== null && falta <= 0 });
  }
  return estados;
}

/** Cuánto vale el estado calculado para el panel, que se refresca cada 5 s. */
export const CACHE_MANTENIMIENTO_MS = 60_000;

// Por base de datos: los tests abren varias y repiten ids de estación. Dentro, por estación y tipos.
type CacheMantenimiento = WeakMap<DatabaseSync, Map<string, { en: number; clave: string; estado: EstadoMantenimiento[] }>>;
const global_ = globalThis as unknown as { __setopsCacheMantenimiento?: CacheMantenimiento };

/**
 * `estadoMantenimiento` con caché de un minuto por estación, para el panel: sumar las horas
 * desde el último cambio puede recorrer meses de lecturas. Un mantenimiento apuntado, un
 * depósito cambiado, una recalibración o un cambio en lo que lleva la caja la invalidan al momento.
 */
export function estadoMantenimientoEnCache(estacionId: number, opciones: OpcionesMantenimiento = {}): EstadoMantenimiento[] {
  return estadosMantenimientoEnCache([estacionId], paraVarias(estacionId, opciones)).get(estacionId)!;
}

/** `estadoMantenimientoEnCache` de varias estaciones, por id: las que hayan caducado se calculan juntas. */
export function estadosMantenimientoEnCache(
  estacionIds: readonly number[],
  opciones: OpcionesMantenimientos = {},
): Map<number, EstadoMantenimiento[]> {
  if (estacionIds.length === 0) return new Map();
  const db = opciones.db ?? dbCompartida();
  const ahora = opciones.ahora ?? Date.now();
  const piezas = opciones.piezas ?? piezasDeEstaciones(estacionIds, db);
  const tipos = opciones.tipos?.join() ?? "";
  const versiones = new Map(
    (
      db
        .prepare(
          `SELECT value AS id,
                  (SELECT COALESCE(MAX(id), 0) FROM mantenimientos WHERE estacion_id = value) AS m,
                  (SELECT COALESCE(MAX(id), 0) FROM eventos WHERE estacion_id = value AND tipo = 'calibracion_co2') AS c,
                  (SELECT COALESCE(MAX(id), 0) FROM eventos WHERE estacion_id = value AND tipo = 'calibracion_agua') AS a,
                  (SELECT deposito_horas FROM estaciones WHERE id = value) AS d
             FROM json_each(?)`,
        )
        .all(JSON.stringify(estacionIds)) as { id: number; m: number; c: number; a: number; d: number | null }[]
    ).map((f) => [Number(f.id), `${f.m}|${f.c}|${f.a}|${f.d}`]),
  );
  const claveDe = (id: number) => `${versiones.get(id)}|${JSON.stringify(opciones.umbrales ?? null)}|${JSON.stringify(piezas.get(id))}`;
  const caches = (global_.__setopsCacheMantenimiento ??= new WeakMap());
  let cache = caches.get(db);
  if (!cache) caches.set(db, (cache = new Map()));
  const estados = new Map<number, EstadoMantenimiento[]>();
  const caducadas: number[] = [];
  for (const id of estacionIds) {
    const guardado = cache.get(`${id}:${tipos}`);
    if (guardado && guardado.clave === claveDe(id) && ahora >= guardado.en && ahora - guardado.en < CACHE_MANTENIMIENTO_MS) {
      estados.set(id, guardado.estado);
    } else caducadas.push(id);
  }
  for (const [id, estado] of estadosMantenimiento(caducadas, { ...opciones, db, ahora, piezas })) {
    cache.set(`${id}:${tipos}`, { en: ahora, clave: claveDe(id), estado });
    estados.set(id, estado);
  }
  return estados;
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

/** La nota del relleno que se apunta junto con la limpieza del depósito. */
export const NOTA_RELLENO_CON_LIMPIEZA = "Con la limpieza del depósito.";

/**
 * Si al apuntar este mantenimiento se ofrece apuntar también el relleno: quien vacía y limpia el
 * depósito casi siempre lo rellena, y así no tiene que apuntar dos cosas. Solo con el
 * recordatorio del relleno puesto en la caja (`deposito_h`); sin él no hay nada que reiniciar.
 */
export function ofreceRelleno(tipo: TipoMantenimiento, deposito_h: number | null): boolean {
  return tipo === "limpieza_deposito" && deposito_h !== null;
}

/** Si al hacer esta tarea se ofrece apuntar también el relleno: es la de limpiar el depósito de una caja que lleva su cuenta. */
export function tareaOfreceRelleno(
  tarea: { estacion_id: number | null; mantenimiento: TipoMantenimiento | null },
  db?: DatabaseSync,
): boolean {
  // Solo se mira la base por las de ese tipo.
  if (tarea.mantenimiento !== "limpieza_deposito" || tarea.estacion_id === null) return false;
  return ofreceRelleno(tarea.mantenimiento, duracionDeposito(tarea.estacion_id, db));
}

/**
 * `registrarMantenimiento` y, si se pide (`conRelleno`) y toca ofrecerlo (`ofreceRelleno`), también
 * el relleno del depósito, con su nota. `relleno` dice si se apuntó. `null` si la estación no existe.
 */
export function registrarConRelleno(
  estacionId: number,
  tipo: TipoMantenimiento,
  nota: string,
  conRelleno: boolean,
  opciones: { db?: DatabaseSync; ahora?: number } = {},
): { id: number; relleno: boolean } | null {
  const id = registrarMantenimiento(estacionId, tipo, nota, opciones);
  if (id === null) return null;
  const relleno =
    conRelleno &&
    ofreceRelleno(tipo, duracionDeposito(estacionId, opciones.db ?? dbCompartida())) &&
    registrarMantenimiento(estacionId, "deposito", NOTA_RELLENO_CON_LIMPIEZA, opciones) !== null;
  return { id, relleno };
}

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
