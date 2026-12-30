// Reglas de la persona: «cuando pase esto, haz esto» (página /reglas). Los tipos, la
// validación y los textos están en reglas-formato.ts, que también usa el navegador.
//
// - Condición (una por regla): una medida por encima o por debajo de un valor, o fuera de
//   consigna, durante un tiempo; una salida encendida más de un tiempo o sin encenderse en un
//   periodo; un suceso (la caja deja de responder, se reinicia o se queda sin agua; el
//   cultivo entra en una fase; se anota una cosecha o una incidencia); un cultivo que lleva N
//   días en una fase; o N días después de empezar el cultivo o una fase.
// - Ámbito: una caja, un cultivo o todos. Las condiciones de caja con un cultivo de ámbito
//   miran la caja en la que está; las de cultivo con una caja, sus cultivos en curso.
// - Acciones (una o varias): crear una tarea (src/lib/tareas.ts), mandar un aviso por los
//   canales (src/lib/canales-alerta.ts) y anotar en el diario del cultivo. NINGUNA enciende,
//   apaga ni cambia consignas: el control vive en la placa (AGENTS.md). Este archivo no
//   importa el cliente de las estaciones a propósito, y un test lo comprueba.
//
// Comportamiento:
// - Las de medida y salida se disparan al cumplirse y no se repiten hasta que dejan de
//   cumplirse con un margen (la medida vuelve al lado bueno al menos `margen`; la salida
//   cambia de estado) y vuelven a cumplirse. Las demás, una vez por cada cosa que pasa: cada
//   suceso nuevo, cada entrada en una fase, cada fecha.
// - Además, un tiempo mínimo entre disparos (`espera_min`) para la misma caja o cultivo.
// - Solo cuenta lo que pasa desde `vigente_desde` (alta, edición o reanudación): una regla
//   nueva no se dispara por los sucesos ni las fechas de antes. Una medida que ya lleva el
//   tiempo pedido fuera sí la dispara: la condición se cumple ahora.
// - Las medidas y las salidas salen de las lecturas por minuto guardadas (tabla `lecturas`),
//   no del estado en vivo: así el ensayo contra el histórico usa exactamente la misma regla.
//   Hace falta un 80 % de los minutos con dato y una lectura de los últimos 3 min.
// - Las evalúa el recolector (src/lib/recolector.ts) como mucho una vez por minuto, solo en
//   el proceso que tiene el cerrojo de src/lib/lider.ts.
// - Cada disparo queda en `regla_disparos` con su valor y lo que hizo cada acción.
// - El aviso se prueba hasta tres veces por canal (30 s y 60 s después), solo por los que
//   fallan; su fila de `regla_disparos` dice cómo acabó. Si la web se para mientras sale, la
//   fila se queda en «Enviándose…» y una vuelta posterior (pasados diez minutos) la cierra
//   como fallida.

import type { DatabaseSync } from "node:sqlite";
import { canalesDesdeEntorno, describirErrorCanal, type Canal, type Notificacion } from "./canales-alerta";
import { textoMedida, type MedidaCosecha } from "./cosecha";
import { claveTexto, convertir, textoMedidaCultivo } from "./medidas-cultivo";
import { medidasDeCultivo } from "./medidas-cultivo-datos";
import { anotar, LONGITUD_MAXIMA } from "./cultivos";
import { db as dbCompartida } from "./db";
import { avisarCambio } from "./en-vivo-servidor";
import { sqlFraccionAnadidas } from "./historico";
import { COLUMNAS_CONSIGNA, COLUMNAS_MEDIDAS, REGISTRO_MAGNITUDES, type ColumnaConsigna, type ColumnaMaximo, type ColumnaMedida, sufijoUnidad } from "./magnitudes";
import { vpd_kPa } from "./psicrometria";
import {
  ACTUADORES_POR_FUNCION,
  ACTUADORES_REGLA,
  ESPERA_POR_DEFECTO_MIN,
  LIMITES_REGLA,
  MEDIDAS,
  MODOS_ACTUADOR,
  ReglaInvalida,
  condicionDeCaja,
  condicionDeNivel,
  describirCondicion,
  rellenarTexto,
  textoMinutos,
  validarAcciones,
  validarCondicion,
  type Accion,
  type Condicion,
  type TipoAccion,
} from "./reglas-formato";
import { LONGITUD_TAREA, crearTarea, sumarDias } from "./tareas";
import { zonaHoraria } from "./zona-horaria";

export * from "./reglas-formato";

/** Cada cuánto se evalúan las reglas, como mucho. */
export const PERIODO_REGLAS_MS = 60_000;
/** Fracción de los minutos de la ventana que tienen que traer dato. */
export const COBERTURA_REGLAS = 0.8;
/** La última lectura tiene que ser de hace menos de esto (s) para dar un veredicto. */
export const FRESCURA_S = 180;
/** Días hacia atrás del ensayo. */
export const DIAS_ENSAYO = 7;
/** Disparos que se guardan de cada regla; los más viejos se borran. */
export const DISPAROS_GUARDADOS = 500;
const TIMEOUT_CANAL_MS = 5_000;
/** Intentos por canal del aviso de un disparo y espera entre ellos (30 s, 60 s). */
export const INTENTOS_AVISO = 3;
const ESPERA_REINTENTO_AVISO_MS = 30_000;
/** Lo que pone el aviso mientras sale. */
export const AVISO_ENVIANDOSE = "Enviándose…";
/**
 * Un disparo que sigue en «Enviándose…» pasado este tiempo es de un proceso que murió a
 * medias (los tres intentos duran menos de dos minutos): se cierra como fallido.
 */
export const AVISO_COLGADO_S = 10 * 60;
const DIA_S = 86_400;

export interface Regla {
  id: number;
  nombre: string;
  activa: boolean;
  estacion_id: number | null;
  cultivo_id: number | null;
  condicion: Condicion;
  acciones: Accion[];
  espera_min: number;
  creada_en: number;
  actualizada_en: number;
  vigente_desde: number;
}

export interface ReglaConResumen extends Regla {
  /** «Todas las cajas y cultivos», «Caja: caja1», «Cultivo: Bloque A». */
  ambito: string;
  disparos: number;
  ultimo_disparo: number | null;
}

export interface ResultadoAccion {
  accion: TipoAccion;
  ok: boolean;
  detalle: string;
}

export interface Disparo {
  id: number;
  regla_id: number;
  ts: number;
  sujeto: string;
  estacion_id: number | null;
  cultivo_id: number | null;
  valor: string;
  resultados: ResultadoAccion[];
}

interface FilaRegla {
  id: number;
  nombre: string;
  activa: number;
  estacion_id: number | null;
  cultivo_id: number | null;
  condicion: string;
  acciones: string;
  espera_min: number;
  creada_en: number;
  actualizada_en: number;
  vigente_desde: number;
}

function deFila(f: FilaRegla): Regla {
  return {
    ...f,
    activa: f.activa === 1,
    condicion: JSON.parse(f.condicion) as Condicion,
    acciones: JSON.parse(f.acciones) as Accion[],
  };
}

// ------------------------------------------------------------ alta, edición y lectura

export interface DatosRegla {
  nombre: unknown;
  /** `todos`, `e:<id>` (una caja) o `c:<id>` (un cultivo). */
  ambito: unknown;
  condicion: unknown;
  acciones: unknown;
  espera_min?: unknown;
  activa?: boolean;
}

interface ReglaValidada {
  nombre: string;
  estacion_id: number | null;
  cultivo_id: number | null;
  condicion: Condicion;
  acciones: Accion[];
  espera_min: number;
  activa: boolean;
}

/** Lee el ámbito del formulario; lanza si la caja o el cultivo no existen. */
export function leerAmbito(v: unknown, db: DatabaseSync = dbCompartida()): { estacion_id: number | null; cultivo_id: number | null } {
  if (v === "todos" || v === "" || v === undefined || v === null) return { estacion_id: null, cultivo_id: null };
  const m = typeof v === "string" ? /^([ec]):(\d+)$/.exec(v) : null;
  if (!m) throw new ReglaInvalida("Elige a qué caja o cultivo se aplica.");
  const id = Number(m[2]);
  if (m[1] === "e") {
    if (!db.prepare("SELECT 1 FROM estaciones WHERE id = ?").get(id)) throw new ReglaInvalida("Esa caja ya no existe.");
    return { estacion_id: id, cultivo_id: null };
  }
  if (!db.prepare("SELECT 1 FROM cultivos WHERE id = ?").get(id)) throw new ReglaInvalida("Ese cultivo ya no existe.");
  return { estacion_id: null, cultivo_id: id };
}

/** El valor de ámbito para el formulario. */
export function valorAmbito(r: Pick<Regla, "estacion_id" | "cultivo_id">): string {
  return r.estacion_id !== null ? `e:${r.estacion_id}` : r.cultivo_id !== null ? `c:${r.cultivo_id}` : "todos";
}

export function validarRegla(d: DatosRegla, db: DatabaseSync = dbCompartida()): ReglaValidada {
  const nombre = typeof d.nombre === "string" ? d.nombre.trim().replace(/\s+/g, " ") : "";
  if (!nombre) throw new ReglaInvalida("Ponle un nombre a la regla.");
  if (nombre.length > LIMITES_REGLA.nombre) throw new ReglaInvalida(`El nombre pasa de ${LIMITES_REGLA.nombre} caracteres.`);
  const condicion = validarCondicion(d.condicion);
  const acciones = validarAcciones(d.acciones);
  const { estacion_id, cultivo_id } = leerAmbito(d.ambito, db);
  const espera =
    d.espera_min === undefined || d.espera_min === null || d.espera_min === "" ? ESPERA_POR_DEFECTO_MIN : Number(d.espera_min);
  if (!Number.isInteger(espera) || espera < LIMITES_REGLA.espera.minimo || espera > LIMITES_REGLA.espera.maximo) {
    throw new ReglaInvalida(`El tiempo mínimo entre disparos tiene que ser de ${LIMITES_REGLA.espera.minimo} a ${LIMITES_REGLA.espera.maximo} minutos.`);
  }
  return { nombre, estacion_id, cultivo_id, condicion, acciones, espera_min: espera, activa: d.activa ?? true };
}

/**
 * Vuelve a empezar: olvida a quién disparó y desde dónde miraba los sucesos, y cuenta desde
 * `ahora_s`. Al dar de alta, editar o reanudar.
 */
function reiniciarEstado(id: number, ahora_s: number, db: DatabaseSync): void {
  db.prepare("DELETE FROM regla_estados WHERE regla_id = ?").run(id);
  db.prepare("UPDATE reglas SET vigente_desde = ? WHERE id = ?").run(ahora_s, id);
  const max = (tabla: "eventos" | "anotaciones") =>
    (db.prepare(`SELECT COALESCE(MAX(id), 0) AS m FROM ${tabla}`).get() as { m: number }).m;
  db.prepare("INSERT INTO regla_estados (regla_id, sujeto, armada, marca) VALUES (?, '*', 1, ?)").run(
    id,
    JSON.stringify({ eventos: max("eventos"), anotaciones: max("anotaciones") }),
  );
}

export function buscarRegla(id: number, db: DatabaseSync = dbCompartida()): Regla | null {
  const f = db.prepare("SELECT * FROM reglas WHERE id = ?").get(id) as FilaRegla | undefined;
  return f ? deFila(f) : null;
}

export function crearRegla(d: DatosRegla, ahora_s: number, db: DatabaseSync = dbCompartida()): Regla {
  const v = validarRegla(d, db);
  const r = db
    .prepare(
      `INSERT INTO reglas (nombre, activa, estacion_id, cultivo_id, condicion, acciones, espera_min, creada_en, actualizada_en, vigente_desde)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(v.nombre, v.activa ? 1 : 0, v.estacion_id, v.cultivo_id, JSON.stringify(v.condicion), JSON.stringify(v.acciones), v.espera_min, ahora_s, ahora_s, ahora_s);
  const id = Number(r.lastInsertRowid);
  reiniciarEstado(id, ahora_s, db);
  return buscarRegla(id, db)!;
}

/** Guarda los cambios. La regla vuelve a empezar: lo de antes de editarla no la dispara. */
export function editarRegla(id: number, d: DatosRegla, ahora_s: number, db: DatabaseSync = dbCompartida()): Regla {
  const previa = buscarRegla(id, db);
  if (!previa) throw new ReglaInvalida("Esa regla ya no existe.");
  const v = validarRegla({ ...d, activa: d.activa ?? previa.activa }, db);
  db.prepare(
    `UPDATE reglas SET nombre = ?, activa = ?, estacion_id = ?, cultivo_id = ?, condicion = ?, acciones = ?, espera_min = ?, actualizada_en = ?
      WHERE id = ?`,
  ).run(v.nombre, v.activa ? 1 : 0, v.estacion_id, v.cultivo_id, JSON.stringify(v.condicion), JSON.stringify(v.acciones), v.espera_min, ahora_s, id);
  reiniciarEstado(id, ahora_s, db);
  return buscarRegla(id, db)!;
}

/** Pausa o reanuda. Al reanudar, lo que pasó mientras estaba en pausa no la dispara. */
export function activarRegla(id: number, activa: boolean, ahora_s: number, db: DatabaseSync = dbCompartida()): Regla | null {
  const previa = buscarRegla(id, db);
  if (!previa) return null;
  if (previa.activa === activa) return previa;
  db.prepare("UPDATE reglas SET activa = ?, actualizada_en = ? WHERE id = ?").run(activa ? 1 : 0, ahora_s, id);
  if (activa) reiniciarEstado(id, ahora_s, db);
  return buscarRegla(id, db);
}

/** Una copia en pausa (para no disparar dos veces lo mismo mientras se retoca). */
export function duplicarRegla(id: number, ahora_s: number, db: DatabaseSync = dbCompartida()): Regla | null {
  const r = buscarRegla(id, db);
  if (!r) return null;
  const nombre = `${r.nombre} (copia)`.slice(0, LIMITES_REGLA.nombre);
  return crearRegla(
    { nombre, ambito: valorAmbito(r), condicion: r.condicion, acciones: r.acciones, espera_min: r.espera_min, activa: false },
    ahora_s,
    db,
  );
}

/** Borra la regla con su registro. Devuelve la borrada, o `null` si no existía. */
export function borrarRegla(id: number, db: DatabaseSync = dbCompartida()): Regla | null {
  const r = buscarRegla(id, db);
  if (r) db.prepare("DELETE FROM reglas WHERE id = ?").run(id);
  return r;
}

function textoAmbito(r: Pick<Regla, "estacion_id" | "cultivo_id">, db: DatabaseSync): string {
  if (r.estacion_id !== null) {
    const e = db.prepare("SELECT nombre FROM estaciones WHERE id = ?").get(r.estacion_id) as { nombre: string } | undefined;
    return `Caja: ${e?.nombre ?? "?"}`;
  }
  if (r.cultivo_id !== null) {
    const c = db.prepare("SELECT nombre, fin FROM cultivos WHERE id = ?").get(r.cultivo_id) as { nombre: string; fin: number | null } | undefined;
    return `Cultivo: ${c?.nombre ?? "?"}${c?.fin !== null && c ? " (cerrado)" : ""}`;
  }
  return "Todas las cajas y cultivos";
}

export function listarReglas(db: DatabaseSync = dbCompartida()): ReglaConResumen[] {
  const filas = db
    .prepare(
      `SELECT r.*, (SELECT COUNT(*) FROM regla_disparos d WHERE d.regla_id = r.id) AS disparos,
              (SELECT MAX(ts) FROM regla_disparos d WHERE d.regla_id = r.id) AS ultimo_disparo
         FROM reglas r ORDER BY r.activa DESC, r.nombre COLLATE NOCASE, r.id`,
    )
    .all() as unknown as (FilaRegla & { disparos: number; ultimo_disparo: number | null })[];
  return filas.map((f) => {
    const r = deFila(f);
    return { ...r, ambito: textoAmbito(r, db), disparos: f.disparos, ultimo_disparo: f.ultimo_disparo };
  });
}

export function ambitoDe(r: Pick<Regla, "estacion_id" | "cultivo_id">, db: DatabaseSync = dbCompartida()): string {
  return textoAmbito(r, db);
}

/** Los últimos disparos de una regla, del más nuevo al más viejo. */
export function disparosDe(reglaId: number, limite = 50, db: DatabaseSync = dbCompartida()): Disparo[] {
  return (
    db.prepare("SELECT * FROM regla_disparos WHERE regla_id = ? ORDER BY ts DESC, id DESC LIMIT ?").all(reglaId, limite) as unknown as (Omit<
      Disparo,
      "resultados"
    > & { resultados: string })[]
  ).map((f) => ({ ...f, resultados: JSON.parse(f.resultados) as ResultadoAccion[] }));
}

// ------------------------------------------------------------ sujetos

/** A qué se aplica una regla en un momento: una caja (`e:<id>`) o un cultivo (`c:<id>`). */
export interface Sujeto {
  clave: string;
  /** La caja que se mira (la del cultivo, si el sujeto es un cultivo). */
  estacion_id: number | null;
  cultivo_id: number | null;
  caja: string | null;
  cultivo: string | null;
}

interface FilaCultivo {
  id: number;
  nombre: string;
  estacion_id: number;
  caja: string;
  inicio: number;
  fin: number | null;
}

const SELECT_CULTIVOS = `SELECT c.id, c.nombre, c.estacion_id, e.nombre AS caja, c.inicio, c.fin
                           FROM cultivos c JOIN estaciones e ON e.id = c.estacion_id`;

const deCultivo = (c: FilaCultivo): Sujeto => ({ clave: `c:${c.id}`, estacion_id: c.estacion_id, cultivo_id: c.id, caja: c.caja, cultivo: c.nombre });

/** Cajas o cultivos en curso a los que se aplica la regla ahora. */
export function sujetosDe(r: Pick<Regla, "estacion_id" | "cultivo_id" | "condicion">, db: DatabaseSync = dbCompartida()): Sujeto[] {
  if (r.cultivo_id !== null) {
    const c = db.prepare(`${SELECT_CULTIVOS} WHERE c.id = ? AND c.fin IS NULL`).get(r.cultivo_id) as FilaCultivo | undefined;
    return c ? [deCultivo(c)] : [];
  }
  if (condicionDeCaja(r.condicion)) {
    const cajas = (
      r.estacion_id !== null
        ? db.prepare("SELECT id, nombre FROM estaciones WHERE id = ?").all(r.estacion_id)
        : db.prepare("SELECT id, nombre FROM estaciones ORDER BY id").all()
    ) as { id: number; nombre: string }[];
    return cajas.map((e) => ({ clave: `e:${e.id}`, estacion_id: e.id, cultivo_id: null, caja: e.nombre, cultivo: null }));
  }
  const cultivos = (
    r.estacion_id !== null
      ? db.prepare(`${SELECT_CULTIVOS} WHERE c.fin IS NULL AND c.estacion_id = ? ORDER BY c.id`).all(r.estacion_id)
      : db.prepare(`${SELECT_CULTIVOS} WHERE c.fin IS NULL ORDER BY c.id`).all()
  ) as unknown as FilaCultivo[];
  return cultivos.map(deCultivo);
}

const nombreSujeto = (s: Sujeto) => (s.cultivo ? `${s.cultivo}${s.caja ? ` (${s.caja})` : ""}` : (s.caja ?? "?"));

// ------------------------------------------------------------ medidas y salidas

type FilaLectura = { ts: number; valor_on: number | null } & Record<ColumnaMedida | ColumnaConsigna | ColumnaMaximo, number | null>;

/** Lo que dice una lectura de la condición: si trae dato, si la cumple y si la despeja. */
interface Clasificada {
  ts: number;
  conValor: boolean;
  cumple: boolean;
  despeja: boolean;
  texto: string;
}

function fmt(v: number, decimales: number): string {
  return v.toLocaleString("es-ES", { maximumFractionDigits: decimales });
}

function clasificar(c: Extract<Condicion, { tipo: "medida" | "actuador" }>, f: FilaLectura): Clasificada {
  const nada = { ts: f.ts, conValor: false, cumple: false, despeja: false, texto: "" };
  if (c.tipo === "actuador") {
    const v = f.valor_on;
    if (v === null) return nada;
    const encendido = v >= 0.5;
    const texto = `${ACTUADORES_REGLA[c.actuador]} ${MODOS_ACTUADOR[c.modo]} ${textoMinutos(c.minutos)}`;
    return c.modo === "encendido"
      ? { ts: f.ts, conValor: true, cumple: encendido, despeja: !encendido, texto }
      : { ts: f.ts, conValor: true, cumple: v <= 0, despeja: v > 0, texto };
  }
  const m = MEDIDAS[c.medida];
  const { columna, consigna } = REGISTRO_MAGNITUDES[c.medida];
  // El VPD es la única que no tiene columna: se calcula de la temperatura y la humedad.
  const v = columna === null ? vpd_kPa(f.temperatura_c, f.humedad_pct) : f[columna];
  if (v === null || v === undefined) return nada;
  let texto = `${m.nombre} ${fmt(v, m.decimales)}${sufijoUnidad(m.unidad)}`;
  if (c.comparacion === "mayor") return { ts: f.ts, conValor: true, cumple: v > c.valor!, despeja: v <= c.valor! - c.margen, texto };
  if (c.comparacion === "menor") return { ts: f.ts, conValor: true, cumple: v < c.valor!, despeja: v >= c.valor! + c.margen, texto };
  // Por encima de su máximo: el que había en ese minuto; sin máximo, nada que decir.
  if (c.comparacion === "sobre_maximo") {
    const maximo = consigna.tipo === "ninguna" ? null : f[consigna.maximo];
    if (maximo === null) return nada;
    texto += ` (máximo ${fmt(maximo, 1)}${sufijoUnidad(m.unidad)})`;
    return { ts: f.ts, conValor: true, cumple: v > maximo, despeja: v <= maximo - c.margen, texto };
  }
  // Fuera de consigna: con la consigna de ese minuto.
  if (consigna.tipo === "ninguna") return nada;
  if (consigna.tipo === "maximo") {
    const maximo = f[consigna.maximo];
    if (maximo === null) return nada;
    texto += ` (máximo ${fmt(maximo, m.decimales)}${sufijoUnidad(m.unidad)})`;
    return { ts: f.ts, conValor: true, cumple: v > maximo, despeja: v <= maximo - c.margen, texto };
  }
  const objetivo = f[consigna.objetivo];
  const banda = f[consigna.banda];
  if (objetivo === null || banda === null) return nada;
  texto += ` (consigna ${fmt(objetivo, m.decimales)} ± ${fmt(banda, m.decimales)}${sufijoUnidad(m.unidad)})`;
  const distancia = Math.abs(v - objetivo);
  return { ts: f.ts, conValor: true, cumple: distancia > banda, despeja: distancia <= Math.max(0, banda - c.margen), texto };
}

/**
 * La fracción de un minuto de todas las salidas de una función: la mayor de las columnas de
 * siempre que la hacen y de las añadidas (`actividad_salidas`); `NULL` si ninguna tiene dato.
 */
function sqlPorFuncion(funcion: keyof typeof ACTUADORES_POR_FUNCION): string {
  const valores = [...ACTUADORES_POR_FUNCION[funcion].map((id) => `${id}_on`), sqlFraccionAnadidas(funcion)];
  // `COALESCE` pide dos argumentos como poco.
  const alguno = valores.length === 1 ? valores[0] : `COALESCE(${valores.join(", ")})`;
  return `CASE WHEN ${alguno} IS NULL THEN NULL
               ELSE MAX(${valores.map((v) => `COALESCE(${v}, 0)`).join(", ")}, 0) END`;
}

/** Lecturas por minuto de una caja en (desde, hasta], con lo que hace falta para la condición. */
function lecturas(c: Extract<Condicion, { tipo: "medida" | "actuador" }>, estacionId: number, desde: number, hasta: number, db: DatabaseSync): FilaLectura[] {
  // La columna de la salida sale de una lista cerrada, no del texto guardado tal cual. Por
  // función: la más encendida de ese minuto entre las de siempre que la hacen y las añadidas.
  const on =
    c.tipo !== "actuador" || !Object.hasOwn(ACTUADORES_REGLA, c.actuador)
      ? "NULL"
      : Object.hasOwn(ACTUADORES_POR_FUNCION, c.actuador)
        ? sqlPorFuncion(c.actuador as keyof typeof ACTUADORES_POR_FUNCION)
        : `${c.actuador}_on`;
  return db
    .prepare(
      `SELECT ts, ${[...COLUMNAS_MEDIDAS, ...COLUMNAS_CONSIGNA].join(", ")}, ${on} AS valor_on
         FROM lecturas WHERE estacion_id = ? AND ts > ? AND ts <= ? ORDER BY ts`,
    )
    .all(estacionId, desde, hasta) as unknown as FilaLectura[];
}

/**
 * Serie de lecturas clasificadas con sumas acumuladas, para saber en cualquier instante si
 * la condición se cumple (todas las lecturas con dato de la ventana la cumplen y hay
 * bastantes) o se despeja (la última lectura reciente vuelve al lado bueno con el margen).
 */
class Serie {
  private readonly ts: number[];
  private readonly conValor: number[] = [0];
  private readonly cumplen: number[] = [0];
  /** Índice de la última lectura con dato hasta cada posición (o -1). */
  private readonly ultimaConValor: number[] = [];

  constructor(
    private readonly filas: Clasificada[],
    private readonly ventana_s: number,
  ) {
    this.ts = filas.map((f) => f.ts);
    let ultima = -1;
    filas.forEach((f, i) => {
      this.conValor.push(this.conValor[i] + (f.conValor ? 1 : 0));
      this.cumplen.push(this.cumplen[i] + (f.conValor && f.cumple ? 1 : 0));
      if (f.conValor) ultima = i;
      this.ultimaConValor.push(ultima);
    });
  }

  /** Primer índice con ts > t. */
  private despues(t: number): number {
    let a = 0;
    let b = this.ts.length;
    while (a < b) {
      const m = (a + b) >> 1;
      if (this.ts[m] <= t) a = m + 1;
      else b = m;
    }
    return a;
  }

  en(t: number): { cumple: boolean; despeja: boolean; texto: string } {
    const fin = this.despues(t); // [ini, fin)
    const ini = this.despues(t - this.ventana_s);
    const ultima = fin > 0 ? this.ultimaConValor[fin - 1] : -1;
    if (ultima < 0 || this.ts[ultima] < t - FRESCURA_S) return { cumple: false, despeja: false, texto: "" };
    const f = this.filas[ultima];
    const conValor = this.conValor[fin] - this.conValor[ini];
    const cumplen = this.cumplen[fin] - this.cumplen[ini];
    const necesarias = Math.max(1, Math.ceil((this.ventana_s / 60) * COBERTURA_REGLAS));
    return { cumple: conValor >= necesarias && cumplen === conValor, despeja: f.despeja, texto: f.texto };
  }
}

// ------------------------------------------------------------ estado y paso

interface EstadoSujeto {
  armada: boolean;
  ultimo_disparo: number | null;
  marca: string | null;
}

const estadoNuevo = (): EstadoSujeto => ({ armada: true, ultimo_disparo: null, marca: null });

/** ¿Ha pasado el tiempo mínimo desde el último disparo? */
const fueraDeEspera = (e: EstadoSujeto, t: number, espera_s: number) => e.ultimo_disparo === null || t - e.ultimo_disparo >= espera_s;

/**
 * Un paso de una condición de nivel (medida, salida): se rearma al despejarse; armada, se
 * dispara si se cumple y ha pasado el tiempo mínimo. Devuelve si se dispara (y cambia `e`).
 */
export function pasoNivel(e: EstadoSujeto, cumple: boolean, despeja: boolean, t: number, espera_s: number): boolean {
  if (!e.armada && despeja) e.armada = true;
  if (e.armada && cumple && fueraDeEspera(e, t, espera_s)) {
    e.armada = false;
    e.ultimo_disparo = t;
    return true;
  }
  return false;
}

// ------------------------------------------------------------ sucesos, fases y fechas

/** Texto en minúsculas y sin tildes, para comparar fases. */
function plano(v: string): string {
  return v.normalize("NFD").replace(/\p{M}/gu, "").toLocaleLowerCase("es-ES");
}

const coincideFase = (texto: string, fase: string) => !fase || plano(texto).includes(plano(fase));

/** Algo que puede disparar una regla de suceso, fase o fecha. */
interface Ocurrencia {
  ts: number;
  sujeto: Sujeto;
  /** Lo identifica, para no dispararlo dos veces. */
  marca: string;
  valor: string;
  /** Dónde se cuenta el tiempo mínimo entre disparos, si no es en el sujeto entero. */
  claveEstado?: string;
}

const claveDe = (o: Ocurrencia) => o.claveEstado ?? o.sujeto.clave;

interface Cursor {
  eventos: number;
  anotaciones: number;
}

function leerCursor(marca: string | null): Cursor {
  try {
    const c = JSON.parse(marca ?? "") as Partial<Cursor>;
    return { eventos: Number(c.eventos) || 0, anotaciones: Number(c.anotaciones) || 0 };
  } catch {
    return { eventos: 0, anotaciones: 0 };
  }
}

/**
 * Sucesos de los sujetos: los eventos de caja con id > `cursor.eventos` o las anotaciones
 * con id > `cursor.anotaciones` (sin ensayo), o los de [desde, hasta] por su hora (ensayo).
 */
function sucesos(
  c: Extract<Condicion, { tipo: "suceso" }>,
  sujetos: Sujeto[],
  filtro: { cursor: Cursor } | { desde: number; hasta: number },
  db: DatabaseSync,
): Ocurrencia[] {
  const salida: Ocurrencia[] = [];
  const porCursor = "cursor" in filtro;
  if (condicionDeCaja(c)) {
    const tipo = c.suceso === "sin_agua" ? "fallo_sensor_inicio" : c.suceso;
    const extra = c.suceso === "sin_agua" ? "AND json_extract(datos, '$.codigo') = 'sin_agua'" : "";
    const consulta = db.prepare(
      porCursor
        ? `SELECT id, ts, mensaje FROM eventos WHERE estacion_id = ? AND tipo = ? ${extra} AND id > ? ORDER BY id`
        : `SELECT id, ts, mensaje FROM eventos WHERE estacion_id = ? AND tipo = ? ${extra} AND ts >= ? AND ts <= ? ORDER BY ts, id`,
    );
    for (const s of sujetos) {
      if (s.estacion_id === null) continue;
      const filas = (porCursor ? consulta.all(s.estacion_id, tipo, filtro.cursor.eventos) : consulta.all(s.estacion_id, tipo, filtro.desde, filtro.hasta)) as {
        id: number;
        ts: number;
        mensaje: string;
      }[];
      for (const f of filas) salida.push({ ts: f.ts, sujeto: s, marca: `ev:${f.id}`, valor: f.mensaje });
    }
  } else {
    const consulta = db.prepare(
      porCursor
        ? "SELECT id, ts, texto, peso_g, cantidad, unidad FROM anotaciones WHERE cultivo_id = ? AND tipo = ? AND borrada_en IS NULL AND id > ? ORDER BY id"
        : "SELECT id, ts, texto, peso_g, cantidad, unidad FROM anotaciones WHERE cultivo_id = ? AND tipo = ? AND borrada_en IS NULL AND ts >= ? AND ts <= ? ORDER BY ts, id",
    );
    for (const s of sujetos) {
      if (s.cultivo_id === null) continue;
      const filas = (porCursor ? consulta.all(s.cultivo_id, c.suceso, filtro.cursor.anotaciones) : consulta.all(s.cultivo_id, c.suceso, filtro.desde, filtro.hasta)) as unknown as (MedidaCosecha & {
        id: number;
        ts: number;
        texto: string;
      })[];
      for (const f of filas) {
        if (c.suceso === "fase" && !coincideFase(f.texto, c.fase)) continue;
        const valor =
          c.suceso === "cosecha" ? [textoMedida(f, (g) => `${fmt(g, 0)} g`), f.texto].filter(Boolean).join(", ") || "cosecha" : f.texto;
        // Con cursor, la hora es la del momento en que se ve (la anotación puede ir fechada atrás).
        salida.push({ ts: f.ts, sujeto: s, marca: `an:${f.id}`, valor });
      }
    }
  }
  return salida.sort((a, b) => a.ts - b.ts);
}

/**
 * Medidas del cultivo que cumplen la condición, con el mismo filtro que `sucesos`. Con cursor
 * solo cuenta la más reciente de cada ejemplar: apuntar hoy el peso del lunes no manda regar si
 * ya hay otro posterior. Cada ejemplar lleva su propio tiempo mínimo entre disparos.
 */
function medidasQueCumplen(
  c: Extract<Condicion, { tipo: "medida_cultivo" }>,
  sujetos: Sujeto[],
  filtro: { cursor: Cursor } | { desde: number; hasta: number },
  db: DatabaseSync,
): Ocurrencia[] {
  const salida: Ocurrencia[] = [];
  if ("cursor" in filtro) {
    const nueva = db.prepare("SELECT 1 FROM anotaciones WHERE id > ? AND tipo = 'medida' AND borrada_en IS NULL LIMIT 1").get(filtro.cursor.anotaciones);
    if (!nueva) return salida;
  }
  for (const s of sujetos) {
    if (s.cultivo_id === null) continue;
    const suyas = medidasDeCultivo(s.cultivo_id, db).filter(
      (m) => claveTexto(m.medida) === claveTexto(c.medida) && convertir(m.valor, m.unidad_medida, c.unidad) !== null,
    );
    const ultima = new Map(suyas.map((m) => [claveTexto(m.ejemplar ?? ""), m.id]));
    for (const m of suyas) {
      const ejemplar = claveTexto(m.ejemplar ?? "");
      if ("cursor" in filtro ? m.id <= filtro.cursor.anotaciones || ultima.get(ejemplar) !== m.id : m.ts < filtro.desde || m.ts > filtro.hasta) continue;
      const v = convertir(m.valor, m.unidad_medida, c.unidad)!;
      if (c.comparacion === "menor" ? v >= c.valor : v <= c.valor) continue;
      salida.push({ ts: m.ts, sujeto: s, marca: `an:${m.id}`, valor: textoMedidaCultivo(m) ?? "", claveEstado: ejemplar ? `${s.clave}#${ejemplar}` : s.clave });
    }
  }
  return salida.sort((a, b) => a.ts - b.ts);
}

/** Anotaciones de fase de un cultivo, por orden. */
function fasesDe(cultivoId: number, db: DatabaseSync): { id: number; ts: number; texto: string }[] {
  return db
    .prepare("SELECT id, ts, texto FROM anotaciones WHERE cultivo_id = ? AND tipo = 'fase' AND borrada_en IS NULL ORDER BY ts, id")
    .all(cultivoId) as { id: number; ts: number; texto: string }[];
}

/**
 * Fechas que tocan a los sujetos (días en una fase, N días después del inicio del cultivo o
 * de una fase), con la hora a la que tocan. Solo las de `desde` a `hasta`.
 */
function fechas(c: Extract<Condicion, { tipo: "dias_en_fase" | "fecha" }>, sujetos: Sujeto[], desde: number, hasta: number, db: DatabaseSync): Ocurrencia[] {
  const salida: Ocurrencia[] = [];
  for (const s of sujetos) {
    if (s.cultivo_id === null) continue;
    const cultivo = db.prepare("SELECT inicio, fin FROM cultivos WHERE id = ?").get(s.cultivo_id) as { inicio: number; fin: number | null } | undefined;
    if (!cultivo) continue;
    const enCurso = (t: number) => cultivo.inicio <= t && (cultivo.fin === null || cultivo.fin >= t);
    const toca = (t: number) => t >= desde && t <= hasta && enCurso(t);
    if (c.tipo === "fecha" && c.desde === "cultivo") {
      const t = cultivo.inicio + c.dias * DIA_S;
      if (toca(t)) salida.push({ ts: t, sujeto: s, marca: `cu:${s.cultivo_id}`, valor: `día ${c.dias} del cultivo` });
      continue;
    }
    const fases = fasesDe(s.cultivo_id, db);
    fases.forEach((f, i) => {
      if (!coincideFase(f.texto, c.fase)) return;
      const t = f.ts + c.dias * DIA_S;
      // Días en una fase: sigue en ella cuando se cumplen.
      if (c.tipo === "dias_en_fase" && i + 1 < fases.length && fases[i + 1].ts <= t) return;
      if (toca(t)) salida.push({ ts: t, sujeto: s, marca: `an:${f.id}`, valor: `${c.dias === 1 ? "1 día" : `${c.dias} días`} desde «${f.texto}»` });
    });
  }
  return salida.sort((a, b) => a.ts - b.ts);
}

// ------------------------------------------------------------ ensayo

export interface DisparoEnsayo {
  ts: number;
  sujeto: string;
  valor: string;
}

export interface ResultadoEnsayo {
  desde: number;
  hasta: number;
  disparos: DisparoEnsayo[];
  /** Cajas o cultivos que se han mirado. */
  sujetos: number;
  /** Medidas y salidas: ninguna lectura guardada en el periodo. */
  sinDatos: boolean;
}

/**
 * ¿Se habría disparado en los últimos `dias` días? Evalúa la regla contra el histórico, con
 * los cultivos y cajas de ahora, sin ejecutar ninguna acción ni tocar la base de datos.
 */
export function ensayarRegla(
  r: Pick<Regla, "estacion_id" | "cultivo_id" | "condicion" | "espera_min">,
  ahora_s: number,
  db: DatabaseSync = dbCompartida(),
  dias = DIAS_ENSAYO,
): ResultadoEnsayo {
  const desde = ahora_s - dias * DIA_S;
  const sujetos = sujetosDe(r, db);
  const espera_s = r.espera_min * 60;
  const disparos: DisparoEnsayo[] = [];
  let conDatos = false;
  const c = r.condicion;
  if (c.tipo === "medida" || c.tipo === "actuador") {
    const ventana_s = c.minutos * 60;
    for (const s of sujetos) {
      if (s.estacion_id === null) continue;
      const filas = lecturas(c, s.estacion_id, desde - ventana_s, ahora_s, db).map((f) => clasificar(c, f));
      if (filas.length > 0) conDatos = true;
      const serie = new Serie(filas, ventana_s);
      const estado = estadoNuevo();
      for (const f of filas) {
        if (f.ts < desde) continue;
        const v = serie.en(f.ts);
        if (pasoNivel(estado, v.cumple, v.despeja, f.ts, espera_s)) disparos.push({ ts: f.ts, sujeto: nombreSujeto(s), valor: v.texto });
      }
    }
  } else {
    const periodo = { desde, hasta: ahora_s };
    const ocurrencias =
      c.tipo === "suceso" ? sucesos(c, sujetos, periodo, db) : c.tipo === "medida_cultivo" ? medidasQueCumplen(c, sujetos, periodo, db) : fechas(c, sujetos, desde, ahora_s, db);
    const estados = new Map<string, EstadoSujeto>();
    for (const o of ocurrencias) {
      const e = estados.get(claveDe(o)) ?? estadoNuevo();
      estados.set(claveDe(o), e);
      if (!fueraDeEspera(e, o.ts, espera_s)) continue;
      e.ultimo_disparo = o.ts;
      disparos.push({ ts: o.ts, sujeto: nombreSujeto(o.sujeto), valor: o.valor });
    }
    conDatos = true;
  }
  disparos.sort((a, b) => a.ts - b.ts);
  return { desde, hasta: ahora_s, disparos, sujetos: sujetos.length, sinDatos: condicionDeNivel(c) && !conDatos };
}

// ------------------------------------------------------------ motor

export interface OpcionesMotorReglas {
  db?: DatabaseSync;
  /** Reloj en ms, para tests. */
  ahora?: () => number;
  canales?: Canal[];
  fetch?: typeof fetch;
  zona?: string;
  timeoutMs?: number;
  /** Espera entre reintentos del aviso, sustituible en los tests. */
  esperar?: (ms: number) => Promise<void>;
}

/** Un disparo con avisos aún por mandar. */
interface AvisoPendiente {
  disparoId: number;
  notificacion: Notificacion;
}

export interface ResultadoVueltaReglas {
  evaluadas: number;
  disparos: number[];
}

export class MotorReglas {
  private readonly db: () => DatabaseSync;
  private readonly ahora: () => number;
  private readonly canales: Canal[];
  private readonly fetch_: typeof fetch;
  private readonly zona: () => string;
  private readonly timeoutMs: number;
  private readonly esperar: (ms: number) => Promise<void>;
  private ultimaVuelta: number | null = null;

  constructor(opciones: OpcionesMotorReglas = {}) {
    this.db = opciones.db ? () => opciones.db! : dbCompartida;
    this.ahora = opciones.ahora ?? Date.now;
    this.canales = opciones.canales ?? canalesDesdeEntorno().canales;
    this.fetch_ = opciones.fetch ?? ((...a: Parameters<typeof fetch>) => globalThis.fetch(...a));
    this.zona = opciones.zona ? () => opciones.zona! : zonaHoraria;
    this.timeoutMs = opciones.timeoutMs ?? TIMEOUT_CANAL_MS;
    this.esperar = opciones.esperar ?? ((ms) => new Promise((r) => setTimeout(r, ms)));
  }

  /**
   * Evalúa las reglas activas si ha pasado `PERIODO_REGLAS_MS` desde la última vez (o si
   * `forzar`). La evaluación es síncrona, así que dos vueltas no se pisan; la promesa se
   * cumple cuando han salido (o se han dado por fallidos) los avisos de esta vuelta, pero
   * un canal caído que se reintenta no frena la evaluación de la vuelta siguiente. No lanza:
   * los fallos se registran.
   */
  async vuelta(ahora: number = this.ahora(), forzar = false): Promise<ResultadoVueltaReglas> {
    if (!forzar && this.ultimaVuelta !== null && ahora >= this.ultimaVuelta && ahora - this.ultimaVuelta < PERIODO_REGLAS_MS) {
      return { evaluadas: 0, disparos: [] };
    }
    this.ultimaVuelta = ahora;
    const ahora_s = Math.floor(ahora / 1000);
    const db = this.db();
    cerrarAvisosColgados(ahora_s, db);
    const { resultado, avisos } = this.evaluar(ahora_s, db);
    await Promise.all(avisos.map((a) => this.mandar(a, db)));
    return resultado;
  }

  private evaluar(ahora_s: number, db: DatabaseSync): { resultado: ResultadoVueltaReglas; avisos: AvisoPendiente[] } {
    const reglas = (db.prepare("SELECT * FROM reglas WHERE activa = 1 ORDER BY id").all() as unknown as FilaRegla[]).map(deFila);
    const resultado: ResultadoVueltaReglas = { evaluadas: 0, disparos: [] };
    const avisos: AvisoPendiente[] = [];
    for (const r of reglas) {
      try {
        avisos.push(...this.evaluarRegla(r, ahora_s, db, resultado.disparos));
        resultado.evaluadas++;
      } catch (e) {
        console.error(`[setops] Reglas: no se ha podido evaluar «${r.nombre}»: ${(e as Error).message}`);
      }
    }
    return { resultado, avisos };
  }

  /** Evalúa una regla, dispara lo que toque y devuelve los avisos por mandar. */
  private evaluarRegla(r: Regla, ahora_s: number, db: DatabaseSync, disparos: number[]): AvisoPendiente[] {
    const condicion = validarCondicion(r.condicion);
    const sujetos = sujetosDe(r, db);
    const estados = new Map(
      (db.prepare("SELECT sujeto, armada, ultimo_disparo, marca FROM regla_estados WHERE regla_id = ?").all(r.id) as {
        sujeto: string;
        armada: number;
        ultimo_disparo: number | null;
        marca: string | null;
      }[]).map((f) => [f.sujeto, { armada: f.armada === 1, ultimo_disparo: f.ultimo_disparo, marca: f.marca }]),
    );
    const guardar = db.prepare(
      `INSERT INTO regla_estados (regla_id, sujeto, armada, ultimo_disparo, marca) VALUES (?, ?, ?, ?, ?)
       ON CONFLICT (regla_id, sujeto) DO UPDATE SET armada = excluded.armada, ultimo_disparo = excluded.ultimo_disparo, marca = excluded.marca`,
    );
    const persistir = (clave: string, e: EstadoSujeto) => guardar.run(r.id, clave, e.armada ? 1 : 0, e.ultimo_disparo, e.marca);
    const espera_s = r.espera_min * 60;
    const avisos: AvisoPendiente[] = [];
    const disparar = (s: Sujeto, valor: string) => {
      const d = this.ejecutar(r, s, valor, ahora_s, db);
      disparos.push(d.disparoId);
      if (d.aviso) avisos.push(d.aviso);
    };

    if (condicion.tipo === "medida" || condicion.tipo === "actuador") {
      const ventana_s = condicion.minutos * 60;
      for (const s of sujetos) {
        if (s.estacion_id === null) continue;
        const filas = lecturas(condicion, s.estacion_id, ahora_s - ventana_s, ahora_s, db).map((f) => clasificar(condicion, f));
        const v = new Serie(filas, ventana_s).en(ahora_s);
        const e = estados.get(s.clave) ?? estadoNuevo();
        const antes = JSON.stringify(e);
        const dispara = pasoNivel(e, v.cumple, v.despeja, ahora_s, espera_s);
        // El estado se guarda antes de las acciones: si algo falla a medias, no se repite.
        if (JSON.stringify(e) !== antes || !estados.has(s.clave)) persistir(s.clave, e);
        if (dispara) disparar(s, v.texto);
      }
      return avisos;
    }

    if (condicion.tipo === "suceso" || condicion.tipo === "medida_cultivo") {
      const global = estados.get("*") ?? estadoNuevo();
      const cursor = leerCursor(global.marca);
      const max = (tabla: "eventos" | "anotaciones") => (db.prepare(`SELECT COALESCE(MAX(id), 0) AS m FROM ${tabla}`).get() as { m: number }).m;
      const nuevo: Cursor = { eventos: max("eventos"), anotaciones: max("anotaciones") };
      const vistas = condicion.tipo === "suceso" ? sucesos(condicion, sujetos, { cursor }, db) : medidasQueCumplen(condicion, sujetos, { cursor }, db);
      const ocurrencias = vistas.filter((o) => {
        const id = Number(o.marca.split(":")[1]);
        return o.marca.startsWith("ev:") ? id <= nuevo.eventos : id <= nuevo.anotaciones;
      });
      const marca = JSON.stringify(nuevo);
      // Se mira cada minuto y casi nunca hay nada nuevo: solo se escribe si el cursor avanza.
      if (marca !== global.marca) {
        global.marca = marca;
        persistir("*", global);
      }
      for (const o of ocurrencias) {
        const e = estados.get(claveDe(o)) ?? estadoNuevo();
        estados.set(claveDe(o), e);
        if (!fueraDeEspera(e, ahora_s, espera_s)) continue;
        e.ultimo_disparo = ahora_s;
        e.marca = o.marca;
        persistir(claveDe(o), e);
        disparar(o.sujeto, o.valor);
      }
      return avisos;
    }

    // Fechas y días en una fase: lo que toca entre `vigente_desde` y ahora y no se ha disparado ya.
    for (const o of fechas(condicion, sujetos, r.vigente_desde, ahora_s, db)) {
      const e = estados.get(o.sujeto.clave) ?? estadoNuevo();
      estados.set(o.sujeto.clave, e);
      const hechas = new Set((e.marca ?? "").split(",").filter(Boolean));
      if (hechas.has(o.marca) || !fueraDeEspera(e, ahora_s, espera_s)) continue;
      hechas.add(o.marca);
      // Las marcas de un cultivo: sus fases y su inicio, pocas. Se guardan las últimas 50.
      e.marca = [...hechas].slice(-50).join(",");
      e.ultimo_disparo = ahora_s;
      persistir(o.sujeto.clave, e);
      disparar(o.sujeto, o.valor);
    }
    return avisos;
  }

  /** Ejecuta las acciones de un disparo y lo apunta. El aviso se manda después. */
  private ejecutar(r: Regla, s: Sujeto, valor: string, ahora_s: number, db: DatabaseSync): { disparoId: number; aviso: AvisoPendiente | null } {
    const zona = this.zona();
    const huecos = { caja: s.caja, cultivo: s.cultivo, valor, regla: r.nombre };
    const resultados: ResultadoAccion[] = [];
    let notificacion: Notificacion | null = null;
    for (const a of r.acciones) {
      try {
        if (a.tipo === "tarea") {
          const titulo = rellenarTexto(a.titulo, huecos).slice(0, LONGITUD_TAREA.titulo) || r.nombre.slice(0, LONGITUD_TAREA.titulo);
          const t = crearTarea(
            {
              tipo: a.tipo_tarea,
              titulo,
              detalle: `Creada por la regla «${r.nombre}»${valor ? `: ${valor}` : ""}.`.slice(0, LONGITUD_TAREA.detalle),
              cultivo_id: s.cultivo_id,
              estacion_id: s.cultivo_id === null ? s.estacion_id : null,
              vence: a.plazo_dias === null ? null : sumarDias(ahora_s, a.plazo_dias, zona),
            },
            zona,
            ahora_s,
            db,
          );
          resultados.push({ accion: "tarea", ok: true, detalle: `Tarea «${t.titulo}» (#${t.id})` });
        } else if (a.tipo === "anotar") {
          const texto = rellenarTexto(a.texto, huecos).slice(0, LONGITUD_MAXIMA.texto) || r.nombre;
          const cultivos =
            s.cultivo_id !== null
              ? [{ id: s.cultivo_id, nombre: s.cultivo ?? "" }]
              : (db.prepare("SELECT id, nombre FROM cultivos WHERE estacion_id = ? AND fin IS NULL ORDER BY id").all(s.estacion_id) as {
                  id: number;
                  nombre: string;
                }[]);
          if (cultivos.length === 0) {
            resultados.push({ accion: "anotar", ok: false, detalle: "La caja no tiene ningún cultivo en curso: no hay diario en el que anotar." });
            continue;
          }
          for (const c of cultivos) anotar(c.id, { tipo: "nota", texto, ts: ahora_s, etiquetas: ["regla"] }, db);
          resultados.push({ accion: "anotar", ok: true, detalle: `Anotado en el diario de ${cultivos.map((c) => `«${c.nombre}»`).join(", ")}` });
        } else {
          const mensaje = rellenarTexto(a.texto || `${describirCondicion(r.condicion)}${valor ? `: ${valor}` : ""}`, huecos);
          const estacion = s.estacion_id === null ? undefined : (db.prepare("SELECT id, nombre, mac, direccion FROM estaciones WHERE id = ?").get(s.estacion_id) as Notificacion["estacion"] | undefined);
          notificacion = {
            tipo: "regla",
            gravedad: "aviso",
            titulo: `${s.cultivo ?? s.caja ?? "Setops"}: ${r.nombre}`,
            mensaje,
            ts: new Date(ahora_s * 1000).toISOString(),
            alerta: null,
            estacion: estacion ?? null,
            regla: { id: r.id, nombre: r.nombre, ruta: `/reglas/${r.id}` },
          };
          resultados.push({ accion: "aviso", ok: false, detalle: AVISO_ENVIANDOSE });
        }
      } catch (e) {
        resultados.push({ accion: a.tipo, ok: false, detalle: (e as Error).message });
      }
    }
    const fila = db
      .prepare("INSERT INTO regla_disparos (regla_id, ts, sujeto, estacion_id, cultivo_id, valor, resultados) VALUES (?, ?, ?, ?, ?, ?, ?)")
      .run(r.id, ahora_s, nombreSujeto(s), s.estacion_id, s.cultivo_id, valor, JSON.stringify(resultados));
    const disparoId = Number(fila.lastInsertRowid);
    // El disparo es una entrada de la actividad (/actividad).
    avisarCambio({ tipo: "evento", ...(s.estacion_id !== null ? { estacion: s.estacion_id } : {}), ...(s.cultivo_id !== null ? { cultivo: s.cultivo_id } : {}) });
    db.prepare(
      `DELETE FROM regla_disparos WHERE regla_id = ? AND id NOT IN (
         SELECT id FROM regla_disparos WHERE regla_id = ? ORDER BY ts DESC, id DESC LIMIT ?)`,
    ).run(r.id, r.id, DISPAROS_GUARDADOS);
    console.info(`[setops] Regla «${r.nombre}» disparada para ${nombreSujeto(s)}${valor ? ` (${valor})` : ""}.`);
    return { disparoId, aviso: notificacion ? { disparoId, notificacion } : null };
  }

  /**
   * Manda el aviso de un disparo por todos los canales, con hasta `INTENTOS_AVISO` intentos
   * por canal (solo se repite el que ha fallado), y apunta cómo ha ido.
   */
  private async mandar({ disparoId, notificacion }: AvisoPendiente, db: DatabaseSync): Promise<void> {
    let resultado: ResultadoAccion;
    if (this.canales.length === 0) {
      resultado = { accion: "aviso", ok: false, detalle: "No hay ningún canal de aviso configurado (SETOPS_NTFY_URL, SETOPS_WEBHOOK_URL o Telegram)." };
    } else {
      const bien: string[] = [];
      let pendientes = this.canales;
      let errores = new Map<string, string>();
      for (let intento = 1; intento <= INTENTOS_AVISO && pendientes.length > 0; intento++) {
        if (intento > 1) await this.esperar(ESPERA_REINTENTO_AVISO_MS * (intento - 1));
        const ahoraErrores = new Map<string, string>();
        await Promise.all(
          pendientes.map(async (canal) => {
            try {
              await canal.enviar(notificacion, { fetch: this.fetch_, timeoutMs: this.timeoutMs });
              bien.push(canal.nombre);
            } catch (e) {
              ahoraErrores.set(canal.nombre, describirErrorCanal(e, this.timeoutMs));
            }
          }),
        );
        errores = ahoraErrores;
        pendientes = pendientes.filter((c) => errores.has(c.nombre));
        if (pendientes.length > 0) {
          console.warn(
            `[setops] Reglas: aviso de «${notificacion.regla?.nombre}» sin entregar por ${pendientes.map((c) => c.nombre).join(", ")} ` +
              `(intento ${intento} de ${INTENTOS_AVISO}).`,
          );
        }
      }
      // En el orden de los canales, no en el de quién contestó antes.
      const orden = this.canales.map((c) => c.nombre);
      bien.sort((a, b) => orden.indexOf(a) - orden.indexOf(b));
      const fallos = pendientes.map((c) => `${c.nombre}: ${errores.get(c.nombre)}`);
      resultado = {
        accion: "aviso",
        ok: fallos.length === 0,
        detalle: [bien.length > 0 ? `Enviado por ${bien.join(", ")}` : "", fallos.length > 0 ? `Falló ${fallos.join("; ")}` : ""].filter(Boolean).join(". "),
      };
      if (fallos.length > 0) {
        console.error(`[setops] Reglas: aviso de «${notificacion.regla?.nombre}» sin entregar tras ${INTENTOS_AVISO} intentos: ${fallos.join("; ")}.`);
      }
    }
    try {
      const fila = db.prepare("SELECT resultados FROM regla_disparos WHERE id = ?").get(disparoId) as { resultados: string } | undefined;
      if (!fila) return;
      const resultados = (JSON.parse(fila.resultados) as ResultadoAccion[]).map((x) => (x.accion === "aviso" ? resultado : x));
      db.prepare("UPDATE regla_disparos SET resultados = ? WHERE id = ?").run(JSON.stringify(resultados), disparoId);
    } catch (e) {
      console.error(`[setops] Reglas: no se ha podido apuntar el resultado del aviso: ${(e as Error).message}`);
    }
  }
}

/**
 * Cierra como fallidos los avisos que siguen en «Enviándose…» desde hace más de
 * `AVISO_COLGADO_S`: el proceso que los mandaba murió a medias (un reinicio, un despliegue)
 * y nadie va a apuntar cómo acabaron. Devuelve cuántos disparos ha cerrado.
 */
export function cerrarAvisosColgados(ahora_s: number, db: DatabaseSync = dbCompartida()): number {
  try {
    const filas = db
      .prepare("SELECT id, resultados FROM regla_disparos WHERE ts < ? AND resultados LIKE ?")
      .all(ahora_s - AVISO_COLGADO_S, `%${AVISO_ENVIANDOSE}%`) as { id: number; resultados: string }[];
    const cambiar = db.prepare("UPDATE regla_disparos SET resultados = ? WHERE id = ? AND resultados = ?");
    let cerrados = 0;
    for (const f of filas) {
      const resultados = JSON.parse(f.resultados) as ResultadoAccion[];
      if (!resultados.some((x) => x.accion === "aviso" && x.detalle === AVISO_ENVIANDOSE)) continue;
      const nuevos = resultados.map((x) =>
        x.accion === "aviso" && x.detalle === AVISO_ENVIANDOSE
          ? { accion: "aviso", ok: false, detalle: "Sin confirmar: la web se paró mientras lo enviaba." }
          : x,
      );
      cerrados += Number(cambiar.run(JSON.stringify(nuevos), f.id, f.resultados).changes);
    }
    if (cerrados > 0) console.warn(`[setops] Reglas: ${cerrados} avisos se habían quedado enviándose al pararse la web; se dan por fallidos.`);
    return cerrados;
  } catch (e) {
    console.error(`[setops] Reglas: no se han podido cerrar los avisos colgados: ${(e as Error).message}`);
    return 0;
  }
}

const global_ = globalThis as unknown as { __setopsReglas?: MotorReglas };

/** Motor compartido del proceso; lo usa el recolector en cada vuelta. */
export function motorReglas(): MotorReglas {
  global_.__setopsReglas ??= new MotorReglas();
  return global_.__setopsReglas;
}

