// Cultivos (lotes, bloques de micelio) y su diario. Un cultivo va de su inicio a su cierre.
// Una caja admite varios en curso a la vez, hasta sus `plazas`, y como comparten el aire
// solo uno «manda»: sus cambios de fase programados aplican su perfil a la caja
// (src/lib/programaciones.ts); los de los demás solo se anotan.
//
// Un cultivo se puede trasladar a otra caja (`moverCultivo`). La tabla `estancias` guarda
// en qué caja ha estado y cuándo, y de ella sale su clima: las lecturas de cada caja
// durante su estancia. `cultivos.estacion_id` es la caja en la que está ahora (o estaba al
// cerrarse).
//
// Un cultivo en curso puede estar un tiempo fuera de su caja (`fuera_desde`): una fase de su
// receta que se pasa fuera, como el reposo de una carnívora en una ventana fría
// (`sacarDeLaCaja`, `volverALaCaja`; las llama el planificador al llegar a la fase). Sigue en
// curso y vuelve a la misma caja, pero mientras está fuera no tiene estancia abierta (el clima
// de la caja no es el suyo), no manda en ella ni se le aplica ningún perfil, y lo que vigile el
// clima de un cultivo (alertas, límites de su especie) tiene que saltárselo: `fuera_desde IS
// NULL`. Conserva su plaza: va a volver.
//
// El diario son anotaciones: notas, cambios de fase, cosechas (con su peso, lo contado o las dos
// cosas: src/lib/cosecha.ts), incidencias y medidas de la planta o el bloque
// (src/lib/medidas-cultivo.ts).
// Las de fase y cosecha se dibujan como marcas en las gráficas del panel de la caja en la
// que estaba el cultivo en ese momento. Un cultivo se borra con la caja en la que está; al
// quitar una caja por la que solo pasó, pierde las lecturas de esa estancia.

import type { DatabaseSync } from "node:sqlite";
import { notaDeHecho } from "./hechos-planta";
import { db as dbCompartida } from "./db";
import { partirTextoFase } from "./nombre-fase";
import { encolarAlCerrar, olvidarCapturasDe } from "./capturas-cultivo";
import { avisarCambio, avisarCultivo } from "./en-vivo-servidor";
import { EtiquetaInvalida, leerEtiquetas } from "./diario-filtro";
import { instanteLocal, partesLocales, zonaHoraria } from "./zona-horaria";
import { esMotivoCierre, type DatosCierre, type MotivoCierre } from "./cierre-cultivo";
import { MedidaInvalida, normalizarEjemplar, normalizarMedida, normalizarUnidad, normalizarValor, type CamposMedida } from "./medidas-cultivo";
import { medidaYaEscrita } from "./medidas-cultivo-datos";
import { esUnidadCosecha, sumarUnidades, textoMedida, type MedidaCosecha, type TotalUnidad, type UnidadCosecha } from "./cosecha";
import { NOMBRES_TIPO, TIPO_POR_DEFECTO, VOCABULARIO, aplicaModulo, conArticulo, deTermino, erroresTanda, esTipoCultivo, mayuscula, seCosecha, type RelacionVocabulario, type TipoCultivo } from "./tipo-cultivo";

export { gramos } from "./cosecha";
export { esMotivoCierre, type DatosCierre, type MotivoCierre } from "./cierre-cultivo";

export type TipoAnotacion = "nota" | "fase" | "cosecha" | "incidencia" | "medida";

export const TIPOS_ANOTACION: Record<TipoAnotacion, string> = {
  nota: "Nota",
  fase: "Cambio de fase",
  cosecha: "Cosecha",
  incidencia: "Incidencia",
  medida: "Medida",
};

export function esTipoAnotacion(v: unknown): v is TipoAnotacion {
  return typeof v === "string" && Object.hasOwn(TIPOS_ANOTACION, v);
}

export interface Cultivo {
  id: number;
  estacion_id: number;
  nombre: string;
  /** Qué clase de cultivo es (src/lib/tipo-cultivo.ts): decide su vocabulario y sus módulos. */
  tipo: TipoCultivo;
  especie: string;
  sustrato: string;
  /** Peso del sustrato en gramos, o `null` si no se anotó. */
  sustrato_g: number | null;
  /** Segundos Unix. */
  inicio: number;
  /** Segundos Unix del cierre; `null` mientras está en curso. */
  fin: number | null;
  notas: string;
  /** Nombre de la receta con la que se empezó (src/lib/recetas.ts), o `null` sin receta. */
  receta: string | null;
  /** 1 si es el cultivo que manda en las consignas de su caja; 0 si no (o si está cerrado y no mandaba). */
  manda: number;
  /** Segundos Unix desde los que está fuera de su caja (una fase de reposo fuera); `null` si está dentro. */
  fuera_desde: number | null;
  /** Cultivo del que procede (src/lib/genealogia.ts), o `null`. */
  origen_cultivo_id: number | null;
  /** Cómo procede de él: inoculado con él, división, semilla…; `null` sin cultivo de origen. */
  origen_relacion: RelacionOrigen | null;
  /** Lote externo del que procede: proveedor, referencia y fecha (segundos Unix). Vacíos sin lote. */
  lote_proveedor: string;
  lote_referencia: string;
  lote_fecha: number | null;
  /** Por qué se cerró (`MOTIVOS_CIERRE`); `null` en curso o si se cerró sin decirlo. */
  cierre_motivo: MotivoCierre | null;
  /** Valoración escrita al cerrarlo: «qué haría distinto». Vacía si no se escribió. */
  cierre_valoracion: string;
  /**
   * Foto de portada elegida (migración 46), o `null`: la más reciente. Para pintarla, mejor
   * `portadaDeCultivo` (src/lib/fotos.ts), que no cuenta la que está en la papelera.
   */
  foto_portada: number | null;
  /** Cuántas plantas o bandejas son (migración 57), o `null` si no se anotó. */
  ejemplares: number | null;
  /** Gramos de semilla por bandeja (migración 58), solo en brotes; `null` si no se anotó. */
  semilla_g: number | null;
}

/** Cómo procede un cultivo de otro de la web. */
export type RelacionOrigen = RelacionVocabulario;

export function esRelacionOrigen(v: unknown): v is RelacionOrigen {
  return typeof v === "string" && Object.hasOwn(VOCABULARIO[TIPO_POR_DEFECTO].relaciones, v);
}

/**
 * De dónde viene un cultivo: de otro cultivo de la web o de un lote externo descrito a mano
 * (al menos el proveedor o la referencia). `null`: no se sabe o no se dice.
 */
export type OrigenCultivo =
  | { tipo: "cultivo"; cultivo_id: number; relacion: RelacionOrigen }
  /** `relacion`: qué era lo comprado (semilla, esqueje, plantón). En setas no se dice: es inóculo. */
  | { tipo: "lote"; proveedor: string; referencia: string; fecha: number | null; relacion?: RelacionOrigen | null };

/** Tiempo que un cultivo ha pasado en una caja. */
export interface Estancia {
  id: number;
  cultivo_id: number;
  estacion_id: number;
  /** Segundos Unix. */
  desde: number;
  /** Segundos Unix; `null` si sigue en esa caja. */
  hasta: number | null;
}

export interface EstanciaConNombre extends Estancia {
  estacion_nombre: string;
}

/** Plazas que tiene una caja recién dada de alta, y los límites al cambiarlas. */
export const PLAZAS = { defecto: 2, minimo: 1, maximo: 8 } as const;

export interface CultivoConTotales extends Cultivo {
  /** Nombre de la estación, para las listas. */
  estacion_nombre: string;
  /** Gramos cosechados (suma de las cosechas pesadas). */
  cosechado_g: number;
  /** Lo contado en las cosechas, por unidad y sin mezclarlas (vacío si no se contó nada). */
  cosechado_por_unidad: TotalUnidad[];
  /** Número de anotaciones de cosecha, pesadas o no. */
  cosechas: number;
  /** Eficiencia biológica en % (cosechado / sustrato × 100), o `null` sin peso de sustrato. */
  eficiencia_pct: number | null;
}

/** Con `CamposMedida`, rellenos solo en las de tipo «medida». */
export interface Anotacion extends CamposMedida {
  id: number;
  cultivo_id: number;
  /** Segundos Unix. */
  ts: number;
  tipo: TipoAnotacion;
  texto: string;
  /** Gramos cosechados (solo en cosechas), o `null`. */
  peso_g: number | null;
  /** Lo contado (solo en cosechas), con su unidad; los dos o ninguno. */
  cantidad: number | null;
  unidad: UnidadCosecha | null;
  /** Número de cosecha: oleada, corte o tanda, según el tipo. `null` en las antiguas y en lo que no es cosecha. */
  oleada: number | null;
  /** Segundos Unix en que se borró (está en la papelera, src/lib/papelera.ts); `null` si no. */
  borrada_en: number | null;
}

export interface DatosCultivo {
  nombre: string;
  /** Sin él (`undefined`), el alta lo crea como seta y la edición no lo toca. */
  tipo?: TipoCultivo;
  especie?: string;
  sustrato?: string;
  sustrato_g?: number | null;
  /** Cuántas plantas o bandejas son. Sin él (`undefined`), la edición no lo toca; `null` lo quita. */
  ejemplares?: number | null;
  /** Gramos de semilla por bandeja, solo en brotes. Como `ejemplares`: `undefined` no lo toca. */
  semilla_g?: number | null;
  /** Segundos Unix. */
  inicio: number;
  notas?: string;
  /** De dónde viene. Sin él (`undefined`) el alta no lo apunta y la edición no lo toca; `null` lo quita. */
  origen?: OrigenCultivo | null;
}

/** Con `CamposMedida`, solo en las de tipo «medida»: qué se mide y cuánto; la unidad vacía es la habitual. */
export interface NuevaAnotacion extends CamposMedida {
  tipo: TipoAnotacion;
  texto?: string;
  peso_g?: number | null;
  /** Solo en cosechas: lo contado, con su unidad. Una cosecha lleva peso, cantidad o las dos cosas. */
  cantidad?: number | null;
  unidad?: UnidadCosecha | null;
  /** Solo en cosechas: número de oleada. Sin él, la última apuntada (1 si es la primera). */
  oleada?: number | null;
  /** Segundos Unix; por defecto, ahora. */
  ts?: number;
  /** Etiquetas libres («primordios», «riego»); se normalizan al guardarlas (src/lib/diario-filtro.ts). */
  etiquetas?: string[];
}

/** Una anotación con sus etiquetas, ya normalizadas y por orden alfabético. */
export interface AnotacionConEtiquetas extends Anotacion {
  etiquetas: string[];
}

export class CultivoInvalido extends Error {
  constructor(mensaje: string) {
    super(mensaje);
    this.name = "CultivoInvalido";
  }
}

export const LONGITUD_MAXIMA = {
  nombre: 80,
  especie: 80,
  sustrato: 120,
  notas: 2000,
  texto: 2000,
  proveedor: 80,
  referencia: 80,
  valoracion: 2000,
} as const;

function limpio(v: string | undefined, campo: keyof typeof LONGITUD_MAXIMA, etiqueta: string): string {
  const s = (v ?? "").trim();
  const texto = campo === "notas" || campo === "texto" || campo === "valoracion" ? s : s.replace(/\s+/g, " ");
  if (texto.length > LONGITUD_MAXIMA[campo]) {
    throw new CultivoInvalido(`${etiqueta} no puede pasar de ${LONGITUD_MAXIMA[campo]} caracteres.`);
  }
  return texto;
}

function peso(v: number | null | undefined, etiqueta: string): number | null {
  if (v === null || v === undefined) return null;
  if (!Number.isFinite(v) || v <= 0) throw new CultivoInvalido(`${etiqueta} tiene que ser un número de gramos mayor que 0.`);
  if (v > 10_000_000) throw new CultivoInvalido(`${etiqueta} es demasiado grande.`);
  return Math.round(v * 10) / 10;
}

const SIN_MEDIDA = { medida: null, valor: null, unidad_medida: null, ejemplar: null };

/** Los campos de una medida del cultivo, ya limpios; en los demás tipos, vacíos. */
function medidaDelCultivo(tipo: TipoAnotacion, a: CamposMedida, db: DatabaseSync): Required<CamposMedida> {
  if (tipo !== "medida") {
    if (a.medida || (a.valor !== null && a.valor !== undefined)) throw new CultivoInvalido("Lo medido solo se apunta en las medidas.");
    return SIN_MEDIDA;
  }
  try {
    const medida = medidaYaEscrita(normalizarMedida(a.medida), db);
    return {
      medida,
      valor: normalizarValor(medida, a.valor),
      unidad_medida: normalizarUnidad(medida, a.unidad_medida),
      ejemplar: normalizarEjemplar(a.ejemplar),
    };
  } catch (e) {
    if (e instanceof MedidaInvalida) throw new CultivoInvalido(e.message);
    throw e;
  }
}

/** Lo contado en una cosecha: cantidad y unidad van juntas. */
function contado(cantidad: number | null | undefined, unidad: UnidadCosecha | null | undefined): Pick<MedidaCosecha, "cantidad" | "unidad"> {
  if (cantidad === null || cantidad === undefined) return { cantidad: null, unidad: null };
  const redondeada = Math.round(cantidad * 100) / 100;
  if (!Number.isFinite(cantidad) || redondeada <= 0) throw new CultivoInvalido("La cantidad cosechada tiene que ser un número mayor que 0.");
  if (cantidad > 1_000_000) throw new CultivoInvalido("La cantidad cosechada es demasiado grande.");
  if (!esUnidadCosecha(unidad)) throw new CultivoInvalido("Di en qué se cuenta la cosecha: unidades, manojos o bandejas.");
  return { cantidad: redondeada, unidad };
}

const SIN_MEDIR = "Pon cuánto se ha cosechado: el peso, la cantidad o las dos cosas.";

function validarEjemplares(v: number | null | undefined): number | null | undefined {
  if (v === null || v === undefined) return v;
  if (!Number.isInteger(v) || v < 1 || v > 1_000_000) {
    throw new CultivoInvalido("El número de plantas o bandejas tiene que ser un número entero desde 1.");
  }
  return v;
}

function instante(v: number, etiqueta: string): number {
  if (!Number.isFinite(v)) throw new CultivoInvalido(`Falta ${etiqueta} o no es una fecha válida.`);
  return Math.floor(v);
}

function validarCultivo(d: DatosCultivo, tipoActual: TipoCultivo = TIPO_POR_DEFECTO) {
  const nombre = limpio(d.nombre, "nombre", "El nombre");
  if (!nombre) throw new CultivoInvalido("Pon un nombre al cultivo.");
  if (d.tipo !== undefined && !esTipoCultivo(d.tipo)) throw new CultivoInvalido("Ese tipo de cultivo no existe.");
  const { sustrato } = VOCABULARIO[d.tipo ?? tipoActual];
  return {
    nombre,
    tipo: d.tipo,
    especie: limpio(d.especie, "especie", "La especie"),
    sustrato: limpio(d.sustrato, "sustrato", mayuscula(conArticulo(sustrato))),
    sustrato_g: peso(d.sustrato_g, `El peso ${deTermino(sustrato)}`),
    // Las setas no se cuentan por plantas ni bandejas: al pasar a un tipo así, el número se quita.
    ejemplares: d.tipo !== undefined && !VOCABULARIO[d.tipo].ejemplar ? null : validarEjemplares(d.ejemplares),
    semilla_g:
      d.tipo !== undefined && !VOCABULARIO[d.tipo].pideSemilla
        ? null
        : d.semilla_g === undefined
          ? undefined
          : peso(d.semilla_g, "La semilla por bandeja"),
    inicio: instante(d.inicio, "el inicio"),
    notas: limpio(d.notas, "notas", "Las notas"),
    origen: validarOrigen(d.origen),
  };
}

/** Columnas del origen tal como se guardan. */
interface ColumnasOrigen {
  origen_cultivo_id: number | null;
  origen_relacion: RelacionOrigen | null;
  lote_proveedor: string;
  lote_referencia: string;
  lote_fecha: number | null;
}

const SIN_ORIGEN: ColumnasOrigen = {
  origen_cultivo_id: null,
  origen_relacion: null,
  lote_proveedor: "",
  lote_referencia: "",
  lote_fecha: null,
};

/** Valida el origen y lo pasa a columnas; `undefined` se queda en `undefined` (no tocar). */
function validarOrigen(o: OrigenCultivo | null | undefined): ColumnasOrigen | undefined {
  if (o === undefined) return undefined;
  if (o === null) return SIN_ORIGEN;
  if (o.tipo === "cultivo") {
    if (!Number.isInteger(o.cultivo_id) || o.cultivo_id <= 0) throw new CultivoInvalido("Elige el cultivo de origen.");
    if (!esRelacionOrigen(o.relacion)) throw new CultivoInvalido("Di cómo viene de ese cultivo: inoculado con él, división, semilla, esqueje o trasplante.");
    return { ...SIN_ORIGEN, origen_cultivo_id: o.cultivo_id, origen_relacion: o.relacion };
  }
  if (o.tipo === "lote") {
    const proveedor = limpio(o.proveedor, "proveedor", "El proveedor");
    const referencia = limpio(o.referencia, "referencia", "La referencia");
    if (!proveedor && !referencia) throw new CultivoInvalido("Del lote externo, pon al menos el proveedor o la referencia.");
    const fecha = o.fecha === null ? null : instante(o.fecha, "la fecha del lote");
    const relacion = o.relacion ?? null;
    if (relacion !== null && !esRelacionOrigen(relacion)) throw new CultivoInvalido("Di qué es lo que viene de fuera: semilla, esqueje, trasplante o división.");
    return { ...SIN_ORIGEN, origen_relacion: relacion, lote_proveedor: proveedor, lote_referencia: referencia, lote_fecha: fecha };
  }
  throw new CultivoInvalido("Origen desconocido.");
}

/**
 * Falla si el cultivo de origen no existe o si apuntarlo haría un ciclo: un cultivo no
 * puede venir de sí mismo ni de uno que sale de él (`id` es el que se edita; `null` en el alta).
 */
function comprobarOrigen(id: number | null, origen: ColumnasOrigen, db: DatabaseSync): void {
  const padre = origen.origen_cultivo_id;
  if (padre === null) return;
  if (!buscarCultivo(padre, db)) throw new CultivoInvalido("El cultivo de origen no existe.");
  if (id === null) return;
  if (padre === id) throw new CultivoInvalido("Un cultivo no puede venir de sí mismo.");
  if (descendientesDe(id, db).has(padre)) {
    throw new CultivoInvalido("Ese cultivo sale de este: apuntarlo como origen haría un ciclo.");
  }
}

/** Ids de todos los cultivos que salen de uno (hijos, nietos…), sin él. */
export function descendientesDe(id: number, db: DatabaseSync = dbCompartida()): Set<number> {
  const filas = db
    .prepare(
      `WITH RECURSIVE d(id) AS (
         SELECT id FROM cultivos WHERE origen_cultivo_id = ?
         UNION
         SELECT c.id FROM cultivos c JOIN d ON c.origen_cultivo_id = d.id
       )
       SELECT id FROM d`,
    )
    .all(id) as { id: number }[];
  const ids = new Set(filas.map((f) => Number(f.id)));
  ids.delete(id);
  return ids;
}

/** Todo o nada, también dentro de una transacción ya abierta (p. ej. la de `crearCultivoConReceta`). */
function atomico<T>(db: DatabaseSync, fn: () => T): T {
  db.exec("SAVEPOINT cultivos");
  try {
    const r = fn();
    db.exec("RELEASE cultivos");
    return r;
  } catch (e) {
    db.exec("ROLLBACK TO cultivos");
    db.exec("RELEASE cultivos");
    throw e;
  }
}

/** Plazas de una caja y cuántas tiene ocupadas por cultivos en curso; `null` si la caja no existe. */
export function plazasDe(estacionId: number, db: DatabaseSync = dbCompartida()): { plazas: number; ocupadas: number } | null {
  const f = db
    .prepare(
      `SELECT e.plazas, (SELECT COUNT(*) FROM cultivos c WHERE c.estacion_id = e.id AND c.fin IS NULL) AS ocupadas
         FROM estaciones e WHERE e.id = ?`,
    )
    .get(estacionId) as { plazas: number; ocupadas: number } | undefined;
  return f ? { plazas: Number(f.plazas), ocupadas: Number(f.ocupadas) } : null;
}

/** Cambia las plazas de una caja. No pueden quedar por debajo de los cultivos que tiene en curso. */
export function cambiarPlazas(estacionId: number, plazas: number, db: DatabaseSync = dbCompartida()): number {
  const actual = plazasDe(estacionId, db);
  if (!actual) throw new CultivoInvalido("Esa estación no existe.");
  if (!Number.isInteger(plazas) || plazas < PLAZAS.minimo || plazas > PLAZAS.maximo) {
    throw new CultivoInvalido(`Las plazas tienen que ser un número entero de ${PLAZAS.minimo} a ${PLAZAS.maximo}.`);
  }
  if (plazas < actual.ocupadas) {
    throw new CultivoInvalido(
      `La caja tiene ${actual.ocupadas} cultivos en curso: cierra o traslada alguno antes de dejarla en ${plazas} ${plazas === 1 ? "plaza" : "plazas"}.`,
    );
  }
  db.prepare("UPDATE estaciones SET plazas = ? WHERE id = ?").run(plazas, estacionId);
  return plazas;
}

/** Falla si la caja no existe o no le queda sitio para otro cultivo. */
function exigirPlaza(estacionId: number, db: DatabaseSync): void {
  const p = plazasDe(estacionId, db);
  if (!p) throw new CultivoInvalido("Esa estación no existe.");
  if (p.ocupadas >= p.plazas) {
    throw new CultivoInvalido(
      p.plazas === 1
        ? "La estación ya tiene un cultivo en curso y solo tiene una plaza. Ciérralo, trasládalo o dale más plazas a la caja."
        : `La estación ya tiene sus ${p.plazas} plazas ocupadas. Cierra o traslada un cultivo, o dale más plazas a la caja.`,
    );
  }
}

/**
 * Si en la caja no manda ningún cultivo en curso, pasa a mandar el más antiguo de los que tiene
 * dentro: uno que está fuera de la caja no manda.
 */
function heredarMando(estacionId: number, db: DatabaseSync): void {
  if (db.prepare("SELECT 1 FROM cultivos WHERE estacion_id = ? AND fin IS NULL AND manda = 1").get(estacionId)) return;
  db.prepare(
    `UPDATE cultivos SET manda = 1
      WHERE id = (SELECT id FROM cultivos WHERE estacion_id = ? AND fin IS NULL AND fuera_desde IS NULL ORDER BY inicio, id LIMIT 1)`,
  ).run(estacionId);
}

/** Lo que pasa en la caja cuando un cultivo sale de ella a una fase de fuera. */
export interface SalidaDeLaCaja {
  cultivo: Cultivo;
  /** El cultivo que pasa a mandar en la caja porque este mandaba, o `null`. */
  heredero: Cultivo | null;
  /** No queda dentro ningún otro cultivo en curso: la caja sigue con las consignas que tenía. */
  cajaVacia: boolean;
}

/**
 * Un cultivo en curso sale de su caja (su receta entra en una fase de fuera): se cierra su
 * estancia, deja de mandar y, si mandaba y quedan otros dentro, hereda el más antiguo. No
 * habla con la estación ni cambia nada en ella. `null` si no existe, está cerrado o ya estaba fuera.
 */
export function sacarDeLaCaja(id: number, cuando_s: number, db: DatabaseSync = dbCompartida()): SalidaDeLaCaja | null {
  const actual = buscarCultivo(id, db);
  if (!actual || actual.fin !== null || actual.fuera_desde !== null) return null;
  // Nunca antes de su llegada a la caja.
  const abierta = estanciasDe(id, db).at(-1);
  const cuando = Math.max(Math.floor(cuando_s), abierta?.desde ?? actual.inicio);
  const salida = atomico(db, () => {
    const mandaba = actual.manda === 1;
    db.prepare("UPDATE cultivos SET fuera_desde = ?, manda = 0 WHERE id = ?").run(cuando, id);
    // Los mandos de su estancia se apuntan antes de cerrarla: deja de mandar al salir.
    apuntarMandos(actual.estacion_id, cuando, db);
    db.prepare("UPDATE estancias SET hasta = ? WHERE cultivo_id = ? AND hasta IS NULL").run(cuando, id);
    heredarMando(actual.estacion_id, db);
    apuntarMandos(actual.estacion_id, cuando, db);
    const dentro = db
      .prepare("SELECT * FROM cultivos WHERE estacion_id = ? AND fin IS NULL AND fuera_desde IS NULL ORDER BY manda DESC, inicio, id")
      .all(actual.estacion_id) as unknown as Cultivo[];
    return {
      cultivo: buscarCultivo(id, db)!,
      heredero: mandaba ? (dentro.find((c) => c.manda === 1) ?? null) : null,
      cajaVacia: dentro.length === 0,
    };
  });
  avisarCambio({ tipo: "evento", estacion: actual.estacion_id, cultivo: id });
  return salida;
}

/**
 * Un cultivo que estaba fuera vuelve a su caja (su receta sale de la fase de fuera): se abre
 * otra estancia en ella y, si dentro no manda nadie, manda él. `null` si no estaba fuera.
 */
export function volverALaCaja(id: number, cuando_s: number, db: DatabaseSync = dbCompartida()): Cultivo | null {
  const actual = buscarCultivo(id, db);
  if (!actual || actual.fin !== null || actual.fuera_desde === null) return null;
  const cuando = Math.max(Math.floor(cuando_s), actual.fuera_desde);
  const dentro = atomico(db, () => {
    db.prepare("UPDATE cultivos SET fuera_desde = NULL WHERE id = ?").run(id);
    db.prepare("INSERT INTO estancias (cultivo_id, estacion_id, desde) VALUES (?, ?, ?)").run(id, actual.estacion_id, cuando);
    heredarMando(actual.estacion_id, db);
    apuntarMandos(actual.estacion_id, cuando, db);
    return buscarCultivo(id, db)!;
  });
  avisarCambio({ tipo: "evento", estacion: actual.estacion_id, cultivo: id });
  return dentro;
}

/**
 * Apunta en `mandos` (si mandaba en cada estancia) lo que vale ahora `manda` en los cultivos
 * en curso de una caja, a partir de `ts`, en los que haya cambiado. Se llama después de todo
 * lo que puede cambiar quién manda en ella. Nunca antes de su llegada ni de lo ya apuntado.
 */
function apuntarMandos(estacionId: number, ts: number, db: DatabaseSync): void {
  const filas = db
    .prepare(
      `SELECT s.id AS estancia_id, s.desde, c.manda,
              (SELECT m.manda FROM mandos m WHERE m.estancia_id = s.id ORDER BY m.desde DESC, m.id DESC LIMIT 1) AS antes,
              (SELECT MAX(m.desde) FROM mandos m WHERE m.estancia_id = s.id) AS ultimo
         FROM cultivos c JOIN estancias s ON s.cultivo_id = c.id AND s.hasta IS NULL
        WHERE c.estacion_id = ? AND c.fin IS NULL`,
    )
    .all(estacionId) as { estancia_id: number; desde: number; manda: number; antes: number | null; ultimo: number | null }[];
  const apuntar = db.prepare("INSERT INTO mandos (estancia_id, desde, manda) VALUES (?, ?, ?)");
  for (const f of filas) {
    if (f.antes !== null && Number(f.antes) === Number(f.manda)) continue;
    apuntar.run(f.estancia_id, Math.max(ts, Number(f.desde), Number(f.ultimo ?? f.desde)), f.manda);
  }
}

/** Tramos de una estancia en los que se sabe si el cultivo mandaba, por orden. */
export interface Mando {
  estancia_id: number;
  /** Segundos Unix. */
  desde: number;
  manda: number;
}

/** Lo apuntado en `mandos` de las estancias de un cultivo, por orden. */
export function mandosDe(cultivoId: number, db: DatabaseSync = dbCompartida()): Mando[] {
  return db
    .prepare(
      `SELECT m.estancia_id, m.desde, m.manda FROM mandos m JOIN estancias s ON s.id = m.estancia_id
        WHERE s.cultivo_id = ? ORDER BY m.estancia_id, m.desde, m.id`,
    )
    .all(cultivoId) as unknown as Mando[];
}

/**
 * Empieza un cultivo en una estación. Falla si la estación no existe o no le quedan plazas.
 * Si es el único en curso de la caja, manda en sus consignas.
 */
export function crearCultivo(estacionId: number, datos: DatosCultivo, db: DatabaseSync = dbCompartida()): Cultivo {
  const d = validarCultivo(datos);
  const o = d.origen ?? SIN_ORIGEN;
  const nuevo = atomico(db, () => {
    exigirPlaza(estacionId, db);
    comprobarOrigen(null, o, db);
    const r = db
      .prepare(
        `INSERT INTO cultivos (estacion_id, nombre, tipo, especie, sustrato, sustrato_g, inicio, notas,
                               origen_cultivo_id, origen_relacion, lote_proveedor, lote_referencia, lote_fecha, ejemplares, semilla_g)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        estacionId,
        d.nombre,
        d.tipo ?? TIPO_POR_DEFECTO,
        d.especie,
        d.sustrato,
        d.sustrato_g,
        d.inicio,
        d.notas,
        o.origen_cultivo_id,
        o.origen_relacion,
        o.lote_proveedor,
        o.lote_referencia,
        o.lote_fecha,
        d.ejemplares ?? null,
        d.semilla_g ?? null,
      );
    const id = Number(r.lastInsertRowid);
    db.prepare("INSERT INTO estancias (cultivo_id, estacion_id, desde) VALUES (?, ?, ?)").run(id, estacionId, d.inicio);
    heredarMando(estacionId, db);
    apuntarMandos(estacionId, d.inicio, db);
    return buscarCultivo(id, db)!;
  });
  // Un cultivo nuevo es una entrada de la actividad (/actividad): que la vean las pestañas abiertas.
  avisarCambio({ tipo: "evento", estacion: estacionId, cultivo: nuevo.id });
  return nuevo;
}

/** Lo que se dice al dividir una planta: cómo se llama la que sale, en qué caja va y cuándo. */
export interface DatosDivision {
  nombre: string;
  estacionId: number;
  /** Segundos Unix: el inicio de la planta nueva y la fecha de la nota en el diario de la madre. */
  cuando: number;
  notas?: string;
}

/**
 * Divide una planta en curso: crea otro cultivo del mismo tipo, especie y sustrato, que sale de
 * ella por división (así queda en su genealogía, src/lib/genealogia.ts), y lo apunta en el diario
 * de la madre como una nota con la etiqueta «división» (src/lib/hechos-planta.ts). La planta nueva
 * empieza sin receta, en la caja que se diga, que tiene que tener una plaza libre. Todo o nada.
 */
export function dividirCultivo(madreId: number, datos: DatosDivision, db: DatabaseSync = dbCompartida()): { madre: Cultivo; hija: Cultivo; anotacion: Anotacion } {
  const madre = buscarCultivo(madreId, db);
  if (!madre) throw new CultivoInvalido("Ese cultivo no existe.");
  if (madre.fin !== null) throw new CultivoInvalido("El cultivo está cerrado: ya no se puede dividir.");
  const cuando = instante(datos.cuando, "la fecha de la división");
  if (cuando < madre.inicio) throw new CultivoInvalido("La división no puede ser anterior al inicio del cultivo.");
  return atomico(db, () => {
    const hija = crearCultivo(
      datos.estacionId,
      {
        nombre: datos.nombre,
        tipo: madre.tipo,
        especie: madre.especie,
        sustrato: madre.sustrato,
        inicio: cuando,
        notas: datos.notas,
        origen: { tipo: "cultivo", cultivo_id: madre.id, relacion: "division" },
      },
      db,
    );
    const anotacion = anotar(madre.id, { ...notaDeHecho("division", `División: sale «${hija.nombre}»`), ts: cuando }, db);
    return { madre, hija, anotacion };
  });
}

/** Cambia los datos de un cultivo (no su estación ni su cierre). */
export function editarCultivo(id: number, datos: DatosCultivo, db: DatabaseSync = dbCompartida()): Cultivo {
  const actual = buscarCultivo(id, db);
  if (!actual) throw new CultivoInvalido("Ese cultivo no existe.");
  const d = validarCultivo(datos, actual.tipo);
  if (actual.fin !== null && d.inicio > actual.fin) {
    throw new CultivoInvalido("El inicio no puede ser posterior al cierre.");
  }
  // El inicio del cultivo es el de su primera estancia.
  const primera = estanciasDe(id, db)[0];
  if (primera && primera.hasta !== null && d.inicio > primera.hasta) {
    throw new CultivoInvalido("El inicio no puede ser posterior a su primer traslado.");
  }
  if (d.origen !== undefined) comprobarOrigen(id, d.origen, db);
  return atomico(db, () => {
    db.prepare(
      `UPDATE cultivos SET nombre = ?, especie = ?, sustrato = ?, sustrato_g = ?, inicio = ?, notas = ? WHERE id = ?`,
    ).run(d.nombre, d.especie, d.sustrato, d.sustrato_g, d.inicio, d.notas, id);
    // El tipo se corrige desde la ficha; lo apuntado (cosechas, fases) no cambia con él.
    if (d.tipo !== undefined) db.prepare("UPDATE cultivos SET tipo = ? WHERE id = ?").run(d.tipo, id);
    if (d.ejemplares !== undefined) db.prepare("UPDATE cultivos SET ejemplares = ? WHERE id = ?").run(d.ejemplares, id);
    if (d.semilla_g !== undefined) db.prepare("UPDATE cultivos SET semilla_g = ? WHERE id = ?").run(d.semilla_g, id);
    if (d.origen !== undefined) {
      const o = d.origen;
      db.prepare(
        `UPDATE cultivos SET origen_cultivo_id = ?, origen_relacion = ?, lote_proveedor = ?, lote_referencia = ?, lote_fecha = ?
          WHERE id = ?`,
      ).run(o.origen_cultivo_id, o.origen_relacion, o.lote_proveedor, o.lote_referencia, o.lote_fecha, id);
    }
    if (primera) {
      db.prepare("UPDATE estancias SET desde = ? WHERE id = ?").run(d.inicio, primera.id);
      // Lo apuntado desde su llegada (o antes del nuevo inicio) pasa a valer desde el inicio.
      db.prepare("UPDATE mandos SET desde = ? WHERE estancia_id = ? AND (desde = ? OR desde < ?)").run(
        d.inicio,
        primera.id,
        primera.desde,
        d.inicio,
      );
    }
    return buscarCultivo(id, db)!;
  });
}

/**
 * Cierra un cultivo en curso. El cierre no puede ser anterior al inicio. Con `cierre`, guarda
 * además por qué se cierra y la valoración («qué haría distinto»), que salen en su informe.
 */
export function cerrarCultivo(
  id: number,
  fin_s: number = Math.floor(Date.now() / 1000),
  db: DatabaseSync = dbCompartida(),
  cierre: DatosCierre = {},
): Cultivo {
  const actual = buscarCultivo(id, db);
  if (!actual) throw new CultivoInvalido("Ese cultivo no existe.");
  if (actual.fin !== null) throw new CultivoInvalido("Ese cultivo ya está cerrado.");
  const fin = instante(fin_s, "el cierre");
  if (fin < actual.inicio) throw new CultivoInvalido("El cierre no puede ser anterior al inicio.");
  const abierta = estanciasDe(id, db).at(-1);
  if (abierta && fin < abierta.desde) {
    throw new CultivoInvalido("El cierre no puede ser anterior a su llegada a la caja en la que está.");
  }
  const c = validarCierre(cierre);
  const cerrado = atomico(db, () => {
    // Cerrado ya no está «fuera»: sus estancias dicen cuándo estuvo en la caja.
    db.prepare("UPDATE cultivos SET fin = ?, cierre_motivo = ?, cierre_valoracion = ?, fuera_desde = NULL WHERE id = ?").run(
      fin,
      c.motivo,
      c.valoracion,
      id,
    );
    db.prepare("UPDATE estancias SET hasta = ? WHERE cultivo_id = ? AND hasta IS NULL").run(fin, id);
    // Si mandaba y quedan otros en la caja, manda el más antiguo.
    heredarMando(actual.estacion_id, db);
    apuntarMandos(actual.estacion_id, fin, db);
    // Con fotos de la cámara de su caja, su timelapse se arma solo al cerrarlo.
    encolarAlCerrar(id, db);
    return buscarCultivo(id, db)!;
  });
  avisarCambio({ tipo: "evento", estacion: actual.estacion_id, cultivo: id });
  return cerrado;
}

function validarCierre(cierre: DatosCierre): { motivo: MotivoCierre | null; valoracion: string } {
  const motivo = cierre.motivo ?? null;
  if (motivo !== null && !esMotivoCierre(motivo)) throw new CultivoInvalido("Elige por qué se cierra el cultivo.");
  return { motivo, valoracion: limpio(cierre.valoracion, "valoracion", "La valoración") };
}

/**
 * Cambia el motivo y la valoración del cierre de un cultivo ya cerrado (p. ej. uno cerrado
 * antes de que se preguntaran, o para completarla después de pensarlo).
 */
export function valorarCierre(id: number, cierre: DatosCierre, db: DatabaseSync = dbCompartida()): Cultivo {
  const actual = buscarCultivo(id, db);
  if (!actual) throw new CultivoInvalido("Ese cultivo no existe.");
  if (actual.fin === null) throw new CultivoInvalido("El cultivo sigue en curso: la valoración se escribe al cerrarlo.");
  const c = validarCierre(cierre);
  db.prepare("UPDATE cultivos SET cierre_motivo = ?, cierre_valoracion = ? WHERE id = ?").run(c.motivo, c.valoracion, id);
  return buscarCultivo(id, db)!;
}

/**
 * Borra un cultivo con todo lo suyo (diario, fotos, cambios de fase programados y
 * estancias, por ON DELETE CASCADE). Las lecturas son de la caja y no se tocan. Si mandaba
 * en su caja, hereda el más antiguo de los que quedan. Los cultivos que salían de él no
 * pierden el linaje: pasan a colgar del origen que tenía él (`soltarDescendencia`).
 * Devuelve el cultivo borrado, o `null` si no existía.
 */
export function eliminarCultivo(
  id: number,
  db: DatabaseSync = dbCompartida(),
  ahora_s: number = Math.floor(Date.now() / 1000),
): Cultivo | null {
  const actual = buscarCultivo(id, db);
  if (!actual) return null;
  return atomico(db, () => {
    soltarDescendencia(actual, db);
    olvidarCapturasDe(id, db);
    db.prepare("DELETE FROM cultivos WHERE id = ?").run(id);
    heredarMando(actual.estacion_id, db);
    apuntarMandos(actual.estacion_id, ahora_s, db);
    return actual;
  });
}

/**
 * Antes de borrar un cultivo: sus hijos heredan su origen (el cultivo o el lote del que
 * venía él; ninguno si no lo decía) y lo apuntan en su diario, para que el borrado no corte
 * el linaje ni pase sin dejar rastro. La relación de cada hijo (inóculo, división, semilla…) se queda.
 */
export function soltarDescendencia(padre: Cultivo, db: DatabaseSync = dbCompartida(), ahora_s = Math.floor(Date.now() / 1000)): number {
  const hijos = db.prepare("SELECT id FROM cultivos WHERE origen_cultivo_id = ?").all(padre.id) as { id: number }[];
  if (hijos.length === 0) return 0;
  const abuelo = padre.origen_cultivo_id === null ? null : buscarCultivo(padre.origen_cultivo_id, db);
  const conLote = abuelo === null && (padre.lote_proveedor !== "" || padre.lote_referencia !== "");
  const ahora = abuelo
    ? `ahora cuelga de «${abuelo.nombre}», de donde venía aquel`
    : conLote
      ? `ahora cuelga del lote del que venía aquel (${[padre.lote_proveedor, padre.lote_referencia].filter(Boolean).join(", ")})`
      : "aquel no decía su origen, así que este tampoco";
  for (const h of hijos) {
    if (abuelo) {
      db.prepare("UPDATE cultivos SET origen_cultivo_id = ? WHERE id = ?").run(abuelo.id, h.id);
    } else {
      db.prepare(
        `UPDATE cultivos SET origen_cultivo_id = NULL, origen_relacion = NULL, lote_proveedor = ?, lote_referencia = ?, lote_fecha = ?
          WHERE id = ?`,
      ).run(conLote ? padre.lote_proveedor : "", conLote ? padre.lote_referencia : "", conLote ? padre.lote_fecha : null, h.id);
    }
    db.prepare("INSERT INTO anotaciones (cultivo_id, ts, tipo, texto) VALUES (?, ?, 'nota', ?)").run(
      h.id,
      ahora_s,
      `Se borró su cultivo de origen, «${padre.nombre}»: ${ahora}.`,
    );
  }
  return hijos.length;
}

/**
 * Antes de quitar una caja (que borra sus cultivos): los cultivos de otras cajas que salían
 * de alguno de ellos pasan a colgar del antepasado más cercano que no se borra. Se sueltan
 * de los más hondos a los de arriba, para que cada hijo suba hasta salir de los borrados.
 */
export function soltarDescendenciaDeEstacion(estacionId: number, db: DatabaseSync = dbCompartida()): void {
  const borrados = db.prepare("SELECT * FROM cultivos WHERE estacion_id = ?").all(estacionId) as unknown as Cultivo[];
  const hondura = (c: Cultivo) => {
    let n = 0;
    const vistos = new Set<number>([c.id]);
    for (let p = c.origen_cultivo_id; p !== null && !vistos.has(p); n++) {
      vistos.add(p);
      p = buscarCultivo(p, db)?.origen_cultivo_id ?? null;
    }
    return n;
  };
  for (const c of borrados.sort((x, y) => hondura(y) - hondura(x))) soltarDescendencia(buscarCultivo(c.id, db)!, db);
}

/** Estancias de un cultivo, de la primera a la última. */
export function estanciasDe(cultivoId: number, db: DatabaseSync = dbCompartida()): EstanciaConNombre[] {
  return db
    .prepare(
      `SELECT s.*, e.nombre AS estacion_nombre FROM estancias s JOIN estaciones e ON e.id = s.estacion_id
        WHERE s.cultivo_id = ? ORDER BY s.desde, s.id`,
    )
    .all(cultivoId) as unknown as EstanciaConNombre[];
}

/** Holgura para trasladar «ahora mismo» con la hora de un formulario (sin segundos). */
const HOLGURA_FUTURO_S = 120;

export interface Traslado {
  cultivo: Cultivo;
  origen: { id: number; nombre: string };
  destino: { id: number; nombre: string };
  /** Segundos Unix del traslado. */
  cuando: number;
  /** El cultivo que pasa a mandar en la caja de origen porque este mandaba, o `null`. */
  heredero: Cultivo | null;
}

/**
 * Traslada un cultivo en curso a otra caja (p. ej. porque la suya se ha averiado). Cierra
 * su estancia, abre otra en el destino y lo apunta en su diario; las lecturas de la caja
 * de origen siguen contando para su clima hasta ese momento. En el destino manda solo si
 * la caja estaba vacía; en el origen, si mandaba, hereda el más antiguo de los que quedan.
 */
export function moverCultivo(
  id: number,
  destinoId: number,
  cuando_s: number = Math.floor(Date.now() / 1000),
  db: DatabaseSync = dbCompartida(),
  ahora_s: number = Math.floor(Date.now() / 1000),
): Traslado {
  const actual = buscarCultivo(id, db);
  if (!actual) throw new CultivoInvalido("Ese cultivo no existe.");
  if (actual.fin !== null) throw new CultivoInvalido("Ese cultivo ya está cerrado: no se puede trasladar.");
  const cuando = instante(cuando_s, "la fecha del traslado");
  const nombreDe = (estacionId: number) =>
    (db.prepare("SELECT nombre FROM estaciones WHERE id = ?").get(estacionId) as { nombre: string } | undefined)?.nombre;
  const destinoNombre = nombreDe(destinoId);
  if (destinoNombre === undefined) throw new CultivoInvalido("Esa estación no existe.");
  if (destinoId === actual.estacion_id) throw new CultivoInvalido("El cultivo ya está en esa estación.");
  if (actual.fuera_desde !== null) {
    throw new CultivoInvalido("El cultivo está fuera de la caja, en una fase de su receta que se pasa fuera: trasládalo cuando vuelva, o pásalo antes a una fase de dentro.");
  }
  if (cuando > ahora_s + HOLGURA_FUTURO_S) throw new CultivoInvalido("El traslado no puede ser en el futuro.");
  const abierta = estanciasDe(id, db).at(-1);
  if (abierta && cuando < abierta.desde) {
    throw new CultivoInvalido("El traslado no puede ser anterior a su llegada a la caja en la que está.");
  }
  const origen = { id: actual.estacion_id, nombre: nombreDe(actual.estacion_id) ?? "" };
  return atomico(db, () => {
    exigirPlaza(destinoId, db);
    const mandaba = actual.manda === 1;
    db.prepare("UPDATE estancias SET hasta = ? WHERE cultivo_id = ? AND hasta IS NULL").run(cuando, id);
    db.prepare("INSERT INTO estancias (cultivo_id, estacion_id, desde) VALUES (?, ?, ?)").run(id, destinoId, cuando);
    db.prepare("UPDATE cultivos SET estacion_id = ?, manda = 0 WHERE id = ?").run(destinoId, id);
    heredarMando(origen.id, db);
    heredarMando(destinoId, db);
    apuntarMandos(origen.id, cuando, db);
    apuntarMandos(destinoId, cuando, db);
    db.prepare("INSERT INTO anotaciones (cultivo_id, ts, tipo, texto) VALUES (?, ?, 'nota', ?)").run(
      id,
      cuando,
      `Trasladado de «${origen.nombre}» a «${destinoNombre}».`,
    );
    const heredero = mandaba
      ? ((db.prepare("SELECT * FROM cultivos WHERE estacion_id = ? AND fin IS NULL AND manda = 1").get(origen.id) ?? null) as Cultivo | null)
      : null;
    return { cultivo: buscarCultivo(id, db)!, origen, destino: { id: destinoId, nombre: destinoNombre }, cuando, heredero };
  });
}

/** Hace que un cultivo en curso sea el que manda en las consignas de su caja, en vez del que mandaba. */
export function hacerMandar(
  id: number,
  db: DatabaseSync = dbCompartida(),
  ahora_s: number = Math.floor(Date.now() / 1000),
): Cultivo {
  const actual = buscarCultivo(id, db);
  if (!actual) throw new CultivoInvalido("Ese cultivo no existe.");
  if (actual.fin !== null) throw new CultivoInvalido("Ese cultivo ya está cerrado.");
  if (actual.fuera_desde !== null) throw new CultivoInvalido("Ese cultivo está fuera de la caja: no puede mandar en sus consignas hasta que vuelva.");
  return atomico(db, () => {
    db.prepare("UPDATE cultivos SET manda = 0 WHERE estacion_id = ? AND fin IS NULL AND id <> ?").run(actual.estacion_id, id);
    db.prepare("UPDATE cultivos SET manda = 1 WHERE id = ?").run(id);
    apuntarMandos(actual.estacion_id, ahora_s, db);
    return buscarCultivo(id, db)!;
  });
}

export function buscarCultivo(id: number, db: DatabaseSync = dbCompartida()): Cultivo | null {
  return (db.prepare("SELECT * FROM cultivos WHERE id = ?").get(id) ?? null) as Cultivo | null;
}

const SELECT_CON_TOTALES = `
  SELECT c.*, e.nombre AS estacion_nombre,
         COALESCE((SELECT SUM(peso_g) FROM anotaciones a WHERE a.cultivo_id = c.id AND a.tipo = 'cosecha' AND a.borrada_en IS NULL), 0) AS cosechado_g,
         (SELECT COUNT(*) FROM anotaciones a WHERE a.cultivo_id = c.id AND a.tipo = 'cosecha' AND a.borrada_en IS NULL) AS cosechas,
         (SELECT json_group_array(json_object('cantidad', a.cantidad, 'unidad', a.unidad)) FROM anotaciones a
           WHERE a.cultivo_id = c.id AND a.tipo = 'cosecha' AND a.borrada_en IS NULL AND a.cantidad IS NOT NULL) AS contado
    FROM cultivos c JOIN estaciones e ON e.id = c.estacion_id`;

/** Una fila de `SELECT_CON_TOTALES`: lo contado llega en JSON, cosecha a cosecha. */
type FilaConTotales = Omit<CultivoConTotales, "eficiencia_pct" | "cosechado_por_unidad"> & { contado: string };

function conEficiencia({ contado, ...f }: FilaConTotales): CultivoConTotales {
  // Una planta de colección no se cosecha: si se le apuntó alguna cuando era de otro tipo, sigue en
  // su diario, pero no cuenta.
  if (!seCosecha(f.tipo)) return { ...f, cosechas: 0, cosechado_g: 0, cosechado_por_unidad: [], eficiencia_pct: null };
  return {
    ...f,
    cosechas: Number(f.cosechas),
    cosechado_por_unidad: sumarUnidades(JSON.parse(contado) as Pick<MedidaCosecha, "cantidad" | "unidad">[]),
    eficiencia_pct: eficienciaDe(f.tipo, f.cosechado_g, f.sustrato_g),
  };
}

/** La eficiencia biológica de un cultivo, o `null` si a su tipo no le aplica (no es de setas) o no tiene peso de sustrato. */
export function eficienciaDe(tipo: TipoCultivo, cosechado_g: number, sustrato_g: number | null): number | null {
  return aplicaModulo(tipo, "eficiencia") ? eficiencia(cosechado_g, sustrato_g) : null;
}

/** Eficiencia biológica en %: gramos cosechados por cada 100 g de sustrato. `null` sin peso de sustrato. */
export function eficiencia(cosechado_g: number, sustrato_g: number | null): number | null {
  return sustrato_g && sustrato_g > 0 ? (cosechado_g / sustrato_g) * 100 : null;
}

/** Cultivo con su total cosechado y su eficiencia. */
export function cultivoConTotales(id: number, db: DatabaseSync = dbCompartida()): CultivoConTotales | null {
  const f = db.prepare(`${SELECT_CON_TOTALES} WHERE c.id = ?`).get(id);
  return f ? conEficiencia(f as unknown as FilaConTotales) : null;
}

/** Cultivos, los en curso primero y luego del más reciente al más antiguo. */
export function listarCultivos(
  filtro: { estacionId?: number } = {},
  db: DatabaseSync = dbCompartida(),
): CultivoConTotales[] {
  const donde = filtro.estacionId === undefined ? "" : "WHERE c.estacion_id = ?";
  const params = filtro.estacionId === undefined ? [] : [filtro.estacionId];
  const filas = db
    .prepare(`${SELECT_CON_TOTALES} ${donde} ORDER BY (c.fin IS NULL) DESC, c.inicio DESC, c.id DESC`)
    .all(...params) as unknown as FilaConTotales[];
  return filas.map(conEficiencia);
}

/**
 * Los cultivos en curso de todas las cajas, solo con lo que pide la barra lateral (en el
 * orden de `listarCultivos`): se lee en cada página y en cada refresco de 5 s, así que sin
 * los totales de cosecha ni el nombre de la estación.
 */
export function cultivosEnCursoBarra(db: DatabaseSync = dbCompartida()): { id: number; nombre: string; especie: string }[] {
  return db
    .prepare("SELECT id, nombre, especie FROM cultivos WHERE fin IS NULL ORDER BY inicio DESC, id DESC")
    .all() as unknown as { id: number; nombre: string; especie: string }[];
}

/**
 * Si hay algún cultivo que no sea de setas (en curso o cerrado). Mientras no lo haya, la web
 * no enseña el tipo junto a cada cultivo: con solo setas se ve como siempre.
 */
export function hayVariosTipos(db: DatabaseSync = dbCompartida()): boolean {
  return db.prepare("SELECT 1 FROM cultivos WHERE tipo <> ? LIMIT 1").get(TIPO_POR_DEFECTO) !== undefined;
}

/** Cultivos en curso de una estación, con sus totales: primero el que manda y luego por antigüedad. */
export function cultivosEnCurso(estacionId: number, db: DatabaseSync = dbCompartida()): CultivoConTotales[] {
  const filas = db
    .prepare(`${SELECT_CON_TOTALES} WHERE c.estacion_id = ? AND c.fin IS NULL ORDER BY c.manda DESC, c.inicio, c.id`)
    .all(estacionId) as unknown as FilaConTotales[];
  return filas.map(conEficiencia);
}

/**
 * `cultivosEnCurso` de todas las cajas con una sola consulta, para las páginas que las enseñan
 * todas: por id de caja, en el mismo orden. Una caja sin cultivos no está en el mapa.
 */
export function cultivosEnCursoPorCaja(db: DatabaseSync = dbCompartida()): Map<number, CultivoConTotales[]> {
  const filas = db
    .prepare(`${SELECT_CON_TOTALES} WHERE c.fin IS NULL ORDER BY c.estacion_id, c.manda DESC, c.inicio, c.id`)
    .all() as unknown as FilaConTotales[];
  const porCaja = new Map<number, CultivoConTotales[]>();
  for (const f of filas) {
    const lista = porCaja.get(f.estacion_id);
    if (lista) lista.push(conEficiencia(f));
    else porCaja.set(f.estacion_id, [conEficiencia(f)]);
  }
  return porCaja;
}

/** El cultivo en curso que manda en una estación (el único, si solo hay uno), con sus totales, o `null`. */
export function cultivoEnCurso(estacionId: number, db: DatabaseSync = dbCompartida()): CultivoConTotales | null {
  return cultivosEnCurso(estacionId, db)[0] ?? null;
}

/** Cuántos cultivos (en curso y cerrados) se borrarían con la estación. */
export function contarCultivos(estacionId: number, db: DatabaseSync = dbCompartida()): number {
  return Number((db.prepare("SELECT COUNT(*) AS n FROM cultivos WHERE estacion_id = ?").get(estacionId) as { n: number }).n);
}

/**
 * Cuántos cultivos de otras cajas pasaron por esta: no se borran con ella, pero pierden las
 * lecturas (y con ellas el clima) del tiempo que estuvieron aquí.
 */
export function contarCultivosDePaso(estacionId: number, db: DatabaseSync = dbCompartida()): number {
  return Number(
    (
      db
        .prepare(
          `SELECT COUNT(DISTINCT s.cultivo_id) AS n FROM estancias s JOIN cultivos c ON c.id = s.cultivo_id
            WHERE s.estacion_id = ? AND c.estacion_id <> ?`,
        )
        .get(estacionId, estacionId) as { n: number }
    ).n,
  );
}

/**
 * Apunta una anotación en el diario de un cultivo, con sus etiquetas. El peso y la cantidad solo
 * valen en las cosechas, y una cosecha lleva al menos una de las dos cosas.
 */
export function anotar(cultivoId: number, a: NuevaAnotacion, db: DatabaseSync = dbCompartida()): Anotacion {
  if (!esTipoAnotacion(a.tipo)) throw new CultivoInvalido("Tipo de anotación desconocido.");
  const texto = limpio(a.texto, "texto", "El texto");
  let etiquetas: string[];
  try {
    etiquetas = leerEtiquetas((a.etiquetas ?? []).join(",")).sort((x, y) => x.localeCompare(y, "es"));
  } catch (e) {
    if (e instanceof EtiquetaInvalida) throw new CultivoInvalido(e.message);
    throw e;
  }
  const peso_g = peso(a.peso_g, "El peso cosechado");
  if (peso_g !== null && a.tipo !== "cosecha") throw new CultivoInvalido("El peso solo se apunta en las cosechas.");
  if (!texto && a.tipo !== "cosecha" && a.tipo !== "medida") throw new CultivoInvalido("Escribe algo en la anotación.");
  if (a.tipo === "fase" && !texto) throw new CultivoInvalido("Escribe a qué fase pasa.");
  const medida = contado(a.cantidad, a.unidad);
  if (medida.cantidad !== null && a.tipo !== "cosecha") throw new CultivoInvalido("La cantidad solo se apunta en las cosechas.");
  if (a.tipo === "cosecha" && peso_g === null && medida.cantidad === null) throw new CultivoInvalido(SIN_MEDIR);
  const ts = a.ts === undefined ? Math.floor(Date.now() / 1000) : instante(a.ts, "la fecha");
  const cultivo = buscarCultivo(cultivoId, db);
  if (!cultivo) throw new CultivoInvalido("Ese cultivo no existe.");
  // Una planta de colección no se cosecha (src/lib/tipo-cultivo.ts): su formulario no lo ofrece.
  if (a.tipo === "cosecha" && !seCosecha(cultivo.tipo)) {
    throw new CultivoInvalido(`En un cultivo de tipo ${NOMBRES_TIPO[cultivo.tipo].nombre.toLowerCase()} no se apuntan cosechas.`);
  }
  const oleada = oleadaDeAnotacion(cultivoId, a, db);
  const m = medidaDelCultivo(a.tipo, a, db);
  const r = db
    .prepare(
      `INSERT INTO anotaciones (cultivo_id, ts, tipo, texto, peso_g, oleada, cantidad, unidad, medida, valor, unidad_medida, ejemplar)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(cultivoId, ts, a.tipo, texto, peso_g, oleada, medida.cantidad, medida.unidad, m.medida!, m.valor!, m.unidad_medida!, m.ejemplar!);
  const id = Number(r.lastInsertRowid);
  const etiquetar = db.prepare("INSERT INTO anotacion_etiquetas (anotacion_id, etiqueta) VALUES (?, ?)");
  for (const e of etiquetas) etiquetar.run(id, e);
  avisarCultivo("anotacion", cultivoId, db);
  return db.prepare("SELECT * FROM anotaciones WHERE id = ?").get(id) as unknown as Anotacion;
}

/** Lo que se cambia al editar una anotación (en una medida, también qué se mide y cuánto): ni su tipo ni sus fotos (las nuevas, `editarAnotacionConFotos`). */
export interface EdicionAnotacion extends CamposMedida {
  texto?: string;
  /** Solo en cosechas. Sin él (o `null`), sin peso. */
  peso_g?: number | null;
  /** Solo en cosechas: lo contado, con su unidad. Sin ella (o `null`), sin cantidad. */
  cantidad?: number | null;
  unidad?: UnidadCosecha | null;
  /** Solo en cosechas. Sin él, la que tenía. */
  oleada?: number | null;
  /** Segundos Unix. Sin él, la que tenía. En un cambio de fase no se cambia. */
  ts?: number;
  /** Sustituyen a las que tenía; sin ellas, se quitan. */
  etiquetas?: string[];
}

/**
 * Corrige una anotación del diario sin borrarla: su texto, su fecha y hora, su peso, su
 * cantidad y su oleada (estos, solo en las cosechas) y sus etiquetas, con las validaciones de
 * `anotar` (una cosecha antigua sin medir se puede quedar así). El tipo, las fotos y el id (el ancla `#anotacion-<id>`) se quedan. En un cambio
 * de fase solo cambian el texto y las etiquetas: su fecha ordena las fases. Devuelve la
 * anotación con sus etiquetas, o `null` si no existe o está en la papelera.
 *
 * `enLaTransaccion` corre dentro de la misma transacción que el cambio, antes de confirmarlo:
 * si falla, no cambia nada (así se añaden fotos, src/lib/fotos.ts, `editarAnotacionConFotos`).
 */
export function editarAnotacion(
  id: number,
  d: EdicionAnotacion,
  db: DatabaseSync = dbCompartida(),
  enLaTransaccion?: (id: number) => void,
): AnotacionConEtiquetas | null {
  const a = db.prepare("SELECT * FROM anotaciones WHERE id = ? AND borrada_en IS NULL").get(id) as unknown as
    | Anotacion
    | undefined;
  if (!a) return null;
  const texto = limpio(d.texto, "texto", "El texto");
  let etiquetas: string[];
  try {
    etiquetas = leerEtiquetas((d.etiquetas ?? []).join(",")).sort((x, y) => x.localeCompare(y, "es"));
  } catch (e) {
    if (e instanceof EtiquetaInvalida) throw new CultivoInvalido(e.message);
    throw e;
  }
  const peso_g = peso(d.peso_g, "El peso cosechado");
  if (peso_g !== null && a.tipo !== "cosecha") throw new CultivoInvalido("El peso solo se apunta en las cosechas.");
  if (!texto && a.tipo !== "cosecha" && a.tipo !== "medida") throw new CultivoInvalido("Escribe algo en la anotación.");
  if (a.tipo === "fase" && !texto) throw new CultivoInvalido("Escribe a qué fase pasa.");
  const medida = contado(d.cantidad, d.unidad);
  if (medida.cantidad !== null && a.tipo !== "cosecha") throw new CultivoInvalido("La cantidad solo se apunta en las cosechas.");
  const estabaMedida = a.peso_g !== null || a.cantidad !== null;
  if (a.tipo === "cosecha" && estabaMedida && peso_g === null && medida.cantidad === null) throw new CultivoInvalido(SIN_MEDIR);
  const ts = d.ts === undefined ? a.ts : instante(d.ts, "la fecha");
  if (a.tipo === "fase" && ts !== a.ts) {
    throw new CultivoInvalido("En un cambio de fase solo se cambian el texto y las etiquetas: su fecha ordena las fases.");
  }
  let oleada = a.oleada;
  const errores = erroresDeTanda(a.cultivo_id, db);
  if (d.oleada !== undefined && d.oleada !== null) {
    if (a.tipo !== "cosecha") throw new CultivoInvalido(errores.soloCosechas);
    if (!Number.isInteger(d.oleada) || d.oleada < 1) throw new CultivoInvalido(errores.noEntera);
    // Sin contar esta cosecha: si era la única de la última oleada, puede seguir en ella.
    const f = db
      .prepare(
        `SELECT MAX(oleada) AS n FROM anotaciones
          WHERE cultivo_id = ? AND tipo = 'cosecha' AND borrada_en IS NULL AND id <> ?`,
      )
      .get(a.cultivo_id, id) as { n: number | null };
    const siguiente = (f.n === null ? 0 : Number(f.n)) + 1;
    if (d.oleada > siguiente) {
      throw new CultivoInvalido(errores.saltada(siguiente));
    }
    oleada = d.oleada;
  }
  const m = medidaDelCultivo(a.tipo, d, db);
  db.exec("BEGIN");
  try {
    db.prepare(
      `UPDATE anotaciones SET texto = ?, ts = ?, peso_g = ?, oleada = ?, cantidad = ?, unidad = ?,
              medida = ?, valor = ?, unidad_medida = ?, ejemplar = ? WHERE id = ?`,
    ).run(
      texto,
      ts,
      peso_g,
      oleada,
      medida.cantidad,
      medida.unidad,
      m.medida!,
      m.valor!,
      m.unidad_medida!,
      m.ejemplar!,
      id,
    );
    db.prepare("DELETE FROM anotacion_etiquetas WHERE anotacion_id = ?").run(id);
    const etiquetar = db.prepare("INSERT INTO anotacion_etiquetas (anotacion_id, etiqueta) VALUES (?, ?)");
    for (const e of etiquetas) etiquetar.run(id, e);
    enLaTransaccion?.(id);
    db.exec("COMMIT");
  } catch (e) {
    db.exec("ROLLBACK");
    throw e;
  }
  avisarCultivo("anotacion", a.cultivo_id, db);
  const nueva = db.prepare("SELECT * FROM anotaciones WHERE id = ?").get(id) as unknown as Anotacion;
  return { ...nueva, etiquetas };
}

/** Número de la última oleada con alguna cosecha en el cultivo, o `null` si no hay ninguna con oleada. */
export function ultimaOleada(cultivoId: number, db: DatabaseSync = dbCompartida()): number | null {
  const f = db
    .prepare("SELECT MAX(oleada) AS n FROM anotaciones WHERE cultivo_id = ? AND tipo = 'cosecha' AND borrada_en IS NULL")
    .get(cultivoId) as { n: number | null };
  return f.n === null ? null : Number(f.n);
}

/** Los errores de la tanda de una cosecha, con las palabras del tipo del cultivo («oleada», «corte»). */
function erroresDeTanda(cultivoId: number, db: DatabaseSync = dbCompartida()): ReturnType<typeof erroresTanda> {
  return erroresTanda(VOCABULARIO[buscarCultivo(cultivoId, db)?.tipo ?? TIPO_POR_DEFECTO].tanda);
}

/**
 * Oleada que se guarda con una anotación: `null` si no es una cosecha; en una cosecha, la
 * pedida (de 1 a la siguiente de la última, sin saltarse números) o, sin pedir, la última.
 */
function oleadaDeAnotacion(cultivoId: number, a: NuevaAnotacion, db: DatabaseSync): number | null {
  const pedida = a.oleada ?? null;
  const errores = erroresDeTanda(cultivoId, db);
  if (a.tipo !== "cosecha") {
    if (pedida !== null) throw new CultivoInvalido(errores.soloCosechas);
    return null;
  }
  const ultima = ultimaOleada(cultivoId, db);
  if (pedida === null) return ultima ?? 1;
  if (!Number.isInteger(pedida) || pedida < 1) throw new CultivoInvalido(errores.noEntera);
  const siguiente = (ultima ?? 0) + 1;
  if (pedida > siguiente) {
    throw new CultivoInvalido(errores.saltada(siguiente));
  }
  return pedida;
}

/** Lo cosechado en una oleada (o en las cosechas «sin oleada», con `oleada: null`). */
export interface OleadaRendimiento {
  /** Número de oleada, o `null` para las cosechas antiguas sin oleada. */
  oleada: number | null;
  /** Anotaciones de cosecha, pesadas o no. */
  cosechas: number;
  /** Suma de las cosechas pesadas. */
  gramos: number;
  /** Suma de lo contado, por unidad. */
  por_unidad: TotalUnidad[];
  /** Eficiencia biológica de esta oleada en %, o `null` sin peso de sustrato. */
  eficiencia_pct: number | null;
  /** Segundos Unix de su primera y su última cosecha. */
  primera: number;
  ultima: number;
  /** Días de calendario desde la primera cosecha de la oleada anterior a la de esta; `null` en la primera y en «sin oleada». */
  dias_desde_anterior: number | null;
}

export interface Rendimiento {
  /** El tipo del cultivo: con él se nombra cada tanda («oleada», «corte») y se sabe si lleva eficiencia. */
  tipo: TipoCultivo;
  /** Por número de oleada; las cosechas «sin oleada», si las hay, al final. */
  oleadas: OleadaRendimiento[];
  cosechas: number;
  total_g: number;
  /** Lo contado en todas las cosechas, por unidad: nunca se suman unidades distintas ni con los gramos. */
  por_unidad: TotalUnidad[];
  eficiencia_pct: number | null;
  /** La oleada más alta apuntada, o `null`. */
  ultima_oleada: number | null;
  /** Segundos Unix de la primera cosecha, o `null` sin cosechas. */
  primera_cosecha: number | null;
  /** Días de calendario del inicio a la primera cosecha (0 el mismo día). */
  dias_hasta_primera: number | null;
  /** El último cambio de fase anotado antes de la primera cosecha (su texto), o `null`. */
  fase_previa: string | null;
  /** Días de ese cambio de fase a la primera cosecha. */
  dias_desde_fase: number | null;
  /** Media de `dias_desde_anterior` de las oleadas numeradas, o `null` con menos de dos. */
  dias_entre_oleadas: number | null;
  /** Días de cultivo: del inicio al cierre (o a ahora), como mínimo 1. */
  dias_cultivo: number;
  /** Gramos cosechados por día de cultivo, o `null` sin cosechas pesadas. */
  gramos_por_dia: number | null;
  /** Plantas o bandejas entre las que repartir lo cosechado; `null` sin anotar o en un tipo que no las cuenta (setas). */
  ejemplares: number | null;
}

/**
 * Rendimiento de un cultivo: gramos y eficiencia por oleada, días hasta la primera cosecha
 * (desde el inicio y desde el último cambio de fase), días entre oleadas y gramos por día
 * de cultivo. Los días son de calendario en `zona`. `null` si el cultivo no existe.
 */
export function rendimiento(
  cultivoId: number,
  zona: string = zonaHoraria(),
  db: DatabaseSync = dbCompartida(),
  ahora_s: number = Math.floor(Date.now() / 1000),
): Rendimiento | null {
  const cultivo = buscarCultivo(cultivoId, db);
  if (!cultivo) return null;
  const filas = db
    .prepare(
      `SELECT ts, tipo, texto, peso_g, oleada, cantidad, unidad FROM anotaciones
        WHERE cultivo_id = ? AND tipo IN ('fase', 'cosecha') AND borrada_en IS NULL ORDER BY ts, id`,
    )
    .all(cultivoId) as unknown as AnotacionRendimiento[];
  return calcularRendimiento(cultivo, filas, zona, ahora_s);
}

/** Lo que `rendimiento` mira de una anotación. */
type AnotacionRendimiento = Pick<Anotacion, "ts" | "tipo" | "texto" | "peso_g" | "oleada" | "cantidad" | "unidad">;

/** `rendimiento` de varios cultivos ya leídos, con una sola consulta: por id de cultivo. */
export function rendimientos(
  cultivos: readonly Cultivo[],
  zona: string = zonaHoraria(),
  db: DatabaseSync = dbCompartida(),
  ahora_s: number = Math.floor(Date.now() / 1000),
): Map<number, Rendimiento> {
  const porCultivo = new Map<number, AnotacionRendimiento[]>(cultivos.map((c) => [c.id, []]));
  const filas = db
    .prepare(
      `SELECT cultivo_id, ts, tipo, texto, peso_g, oleada, cantidad, unidad FROM anotaciones
        WHERE tipo IN ('fase', 'cosecha') AND borrada_en IS NULL ORDER BY cultivo_id, ts, id`,
    )
    .all() as unknown as (AnotacionRendimiento & { cultivo_id: number })[];
  for (const f of filas) porCultivo.get(f.cultivo_id)?.push(f);
  return new Map(cultivos.map((c) => [c.id, calcularRendimiento(c, porCultivo.get(c.id)!, zona, ahora_s)]));
}

/** El rendimiento de un cultivo con sus cosechas y cambios de fase, por orden de fecha. */
function calcularRendimiento(cultivo: Cultivo, filas: readonly AnotacionRendimiento[], zona: string, ahora_s: number): Rendimiento {
  // En un tipo que no se cosecha (una planta de colección), ninguna cuenta: ver `conEficiencia`.
  const cosechas = seCosecha(cultivo.tipo) ? filas.filter((f) => f.tipo === "cosecha") : [];
  const grupos = new Map<number | null, OleadaRendimiento>();
  for (const c of cosechas) {
    const clave = c.oleada === null ? null : Number(c.oleada);
    const g = grupos.get(clave) ?? {
      oleada: clave,
      cosechas: 0,
      gramos: 0,
      por_unidad: [],
      eficiencia_pct: null,
      primera: c.ts,
      ultima: c.ts,
      dias_desde_anterior: null,
    };
    g.cosechas += 1;
    g.gramos += c.peso_g ?? 0;
    g.ultima = c.ts;
    grupos.set(clave, g);
  }
  const oleadas = [...grupos.values()].sort((a, b) =>
    a.oleada === null ? 1 : b.oleada === null ? -1 : a.oleada - b.oleada,
  );
  const intervalos: number[] = [];
  let anterior: OleadaRendimiento | null = null;
  for (const o of oleadas) {
    o.gramos = Math.round(o.gramos * 10) / 10;
    o.por_unidad = sumarUnidades(cosechas.filter((c) => (c.oleada === null ? null : Number(c.oleada)) === o.oleada));
    o.eficiencia_pct = eficienciaDe(cultivo.tipo, o.gramos, cultivo.sustrato_g);
    if (o.oleada === null) continue;
    if (anterior) {
      o.dias_desde_anterior = diasTranscurridos(anterior.primera, o.primera, zona);
      intervalos.push(o.dias_desde_anterior);
    }
    anterior = o;
  }
  const total_g = Math.round(cosechas.reduce((s, c) => s + (c.peso_g ?? 0), 0) * 10) / 10;
  const primera = cosechas[0]?.ts ?? null;
  const fase = primera === null ? undefined : filas.filter((f) => f.tipo === "fase" && f.ts <= primera).at(-1);
  const dias_cultivo = Math.max(1, diasTranscurridos(cultivo.inicio, cultivo.fin ?? ahora_s, zona));
  const numeradas = oleadas.filter((o) => o.oleada !== null);
  return {
    tipo: cultivo.tipo,
    oleadas,
    cosechas: cosechas.length,
    total_g,
    por_unidad: sumarUnidades(cosechas),
    eficiencia_pct: eficienciaDe(cultivo.tipo, total_g, cultivo.sustrato_g),
    ultima_oleada: numeradas.length ? numeradas[numeradas.length - 1].oleada : null,
    primera_cosecha: primera,
    dias_hasta_primera: primera === null ? null : diasTranscurridos(cultivo.inicio, primera, zona),
    fase_previa: fase ? partirTextoFase(fase.texto).nombre : null,
    dias_desde_fase: fase && primera !== null ? diasTranscurridos(fase.ts, primera, zona) : null,
    dias_entre_oleadas: intervalos.length ? intervalos.reduce((s, d) => s + d, 0) / intervalos.length : null,
    dias_cultivo,
    gramos_por_dia: total_g > 0 ? total_g / dias_cultivo : null,
    ejemplares: VOCABULARIO[cultivo.tipo].ejemplar ? cultivo.ejemplares : null,
  };
}

/**
 * Borra una anotación: la manda, con sus fotos, a la papelera (src/lib/papelera.ts), de
 * donde se recupera durante 30 días. Devuelve el cultivo al que pertenece, o `null` si no
 * existía o ya estaba borrada.
 */
export function eliminarAnotacion(
  id: number,
  db: DatabaseSync = dbCompartida(),
  ahora_s: number = Math.floor(Date.now() / 1000),
): number | null {
  const f = db.prepare("SELECT cultivo_id FROM anotaciones WHERE id = ? AND borrada_en IS NULL").get(id) as
    | { cultivo_id: number }
    | undefined;
  if (!f) return null;
  db.prepare("UPDATE anotaciones SET borrada_en = ? WHERE id = ?").run(ahora_s, id);
  avisarCultivo("anotacion", f.cultivo_id, db);
  return f.cultivo_id;
}

/** Diario de un cultivo, del más reciente al más antiguo. */
export function listarAnotaciones(cultivoId: number, db: DatabaseSync = dbCompartida()): Anotacion[] {
  return db
    .prepare("SELECT * FROM anotaciones WHERE cultivo_id = ? AND borrada_en IS NULL ORDER BY ts DESC, id DESC")
    .all(cultivoId) as unknown as Anotacion[];
}

/** Anotaciones que pinta cada página del diario de un cultivo. */
export const ANOTACIONES_POR_PAGINA = 50;

/**
 * Cursor del diario por páginas: la última anotación de la página anterior. La siguiente
 * empieza en la que va justo detrás (más antigua, o del mismo segundo y con id menor).
 */
export interface CursorAnotacion {
  ts: number;
  id: number;
}

/** El cursor como va en la URL (`?antes=1767225600_42`). */
export function textoCursorAnotacion(c: CursorAnotacion): string {
  return `${c.ts}_${c.id}`;
}

/** Lee el cursor de la URL; `null` si no hay o no vale. */
export function leerCursorAnotacion(v: unknown): CursorAnotacion | null {
  if (typeof v !== "string") return null;
  const m = /^(\d{1,12})_(\d{1,12})$/.exec(v);
  return m ? { ts: Number(m[1]), id: Number(m[2]) } : null;
}

/** Condición SQL «va detrás del cursor» sobre la tabla `a`, con sus tres valores. */
export function detrasDelCursor(c: CursorAnotacion): { sql: string; valores: number[] } {
  return { sql: "(a.ts < ? OR (a.ts = ? AND a.id < ?))", valores: [c.ts, c.ts, c.id] };
}

/** Una página del diario de un cultivo y el cursor de la siguiente (`null` si no hay más). */
export interface PaginaAnotaciones {
  anotaciones: Anotacion[];
  siguiente: CursorAnotacion | null;
}

/**
 * Una página del diario de un cultivo, del más reciente al más antiguo: las `limite`
 * primeras detrás de `antes` (o las más recientes, sin cursor). Las de la papelera no salen.
 * Para el informe, el rendimiento y el CSV, que las quieren todas, `listarAnotaciones`.
 */
export function paginaAnotaciones(
  cultivoId: number,
  { limite = ANOTACIONES_POR_PAGINA, antes = null }: { limite?: number; antes?: CursorAnotacion | null } = {},
  db: DatabaseSync = dbCompartida(),
): PaginaAnotaciones {
  const n = Math.max(1, Math.floor(limite));
  const cursor = antes ? detrasDelCursor(antes) : null;
  const filas = db
    .prepare(
      `SELECT a.* FROM anotaciones a
        WHERE a.cultivo_id = ? AND a.borrada_en IS NULL${cursor ? ` AND ${cursor.sql}` : ""}
        ORDER BY a.ts DESC, a.id DESC LIMIT ?`,
    )
    .all(cultivoId, ...(cursor?.valores ?? []), n + 1) as unknown as Anotacion[];
  const anotaciones = filas.slice(0, n);
  const ultima = anotaciones.at(-1);
  return { anotaciones, siguiente: filas.length > n && ultima ? { ts: ultima.ts, id: ultima.id } : null };
}

/** Cuántas anotaciones tiene el diario de un cultivo (sin las de la papelera). */
export function contarAnotaciones(cultivoId: number, db: DatabaseSync = dbCompartida()): number {
  const f = db
    .prepare("SELECT COUNT(*) AS n FROM anotaciones WHERE cultivo_id = ? AND borrada_en IS NULL")
    .get(cultivoId) as { n: number };
  return Number(f.n);
}

/** Una anotación de un cultivo, o `undefined` si no es suya, no existe o está en la papelera. */
export function anotacionDeCultivo(cultivoId: number, id: number, db: DatabaseSync = dbCompartida()): Anotacion | undefined {
  return db
    .prepare("SELECT * FROM anotaciones WHERE id = ? AND cultivo_id = ? AND borrada_en IS NULL")
    .get(id, cultivoId) as unknown as Anotacion | undefined;
}

/**
 * El cursor de la página del diario que contiene la anotación `id`: `null` si está en la
 * primera, y `undefined` si no es de este cultivo o está en la papelera. Para que un enlace a
 * una anotación antigua (`?anotacion=<id>`, desde /buscar o el calendario) abra su página.
 */
export function cursorDeAnotacion(
  cultivoId: number,
  id: number,
  limite: number = ANOTACIONES_POR_PAGINA,
  db: DatabaseSync = dbCompartida(),
): CursorAnotacion | null | undefined {
  const a = anotacionDeCultivo(cultivoId, id, db);
  if (!a) return undefined;
  const n = Math.max(1, Math.floor(limite));
  const delante = Number(
    (
      db
        .prepare(
          `SELECT COUNT(*) AS n FROM anotaciones
            WHERE cultivo_id = ? AND borrada_en IS NULL AND (ts > ? OR (ts = ? AND id > ?))`,
        )
        .get(cultivoId, a.ts, a.ts, a.id) as { n: number }
    ).n,
  );
  const pagina = Math.floor(delante / n);
  if (pagina === 0) return null;
  // La última de la página anterior a la suya.
  const previa = db
    .prepare(
      `SELECT ts, id FROM anotaciones WHERE cultivo_id = ? AND borrada_en IS NULL
        ORDER BY ts DESC, id DESC LIMIT 1 OFFSET ?`,
    )
    .get(cultivoId, pagina * n - 1) as { ts: number; id: number } | undefined;
  return previa ? { ts: previa.ts, id: previa.id } : null;
}

/** Tipos del diario que pueden salir como marca vertical de una gráfica. */
export type TipoMarcaCultivo = "fase" | "cosecha" | "incidencia";

/** Marca vertical de una gráfica: un cambio de fase, una cosecha o una incidencia. */
export interface MarcaCultivo {
  /** Segundos Unix. */
  t: number;
  tipo: TipoMarcaCultivo;
  /** Texto corto para el título y el resumen: «Fase: fructificación», «Cosecha: 350 g». */
  etiqueta: string;
}

/** Letras que como mucho lleva el texto de una incidencia en su marca. */
const LETRAS_MARCA = 160;

/**
 * Fases y cosechas (o los `tipos` del diario que se pidan), entre `desde_s` y `hasta_s`
 * (incluidos) y por orden, de los cultivos que estaban en la estación en el momento de cada
 * una (un cultivo trasladado deja aquí las de su estancia y se lleva las demás). Las de la
 * papelera no cuentan.
 */
export function marcasCultivo(
  estacionId: number,
  desde_s: number,
  hasta_s: number,
  db: DatabaseSync = dbCompartida(),
  tipos: readonly TipoMarcaCultivo[] = ["fase", "cosecha"],
): MarcaCultivo[] {
  if (tipos.length === 0) return [];
  const filas = db
    .prepare(
      `SELECT a.ts, a.tipo, a.texto, a.peso_g, a.cantidad, a.unidad, c.nombre AS cultivo
         FROM anotaciones a JOIN cultivos c ON c.id = a.cultivo_id
        WHERE a.tipo IN (${tipos.map(() => "?").join(", ")}) AND a.borrada_en IS NULL AND a.ts BETWEEN ? AND ?
          AND EXISTS (SELECT 1 FROM estancias s
                       WHERE s.cultivo_id = c.id AND s.estacion_id = ?
                         AND a.ts >= s.desde AND (s.hasta IS NULL OR a.ts < s.hasta OR (a.ts = s.hasta AND c.fin = s.hasta)))
        ORDER BY a.ts, a.id`,
    )
    .all(...tipos, desde_s, hasta_s, estacionId) as unknown as (MedidaCosecha & {
    ts: number;
    tipo: TipoMarcaCultivo;
    texto: string;
  })[];
  const medida = (f: MedidaCosecha) => {
    const t = textoMedida(f);
    return t ? `: ${t}` : "";
  };
  return filas.map((f) => ({
    t: f.ts,
    tipo: f.tipo,
    etiqueta:
      f.tipo === "fase"
        ? `Fase: ${f.texto}`
        : f.tipo === "incidencia"
          ? recortarTexto(`Incidencia: ${f.texto}`, LETRAS_MARCA)
          : `Cosecha${medida(f)}${f.texto ? ` (${f.texto})` : ""}`,
  }));
}

/** Un texto en una línea y, si pasa de `maximo` letras, cortado con «…». */
export function recortarTexto(texto: string, maximo: number): string {
  const limpio = texto.replace(/\s+/g, " ").trim();
  return limpio.length > maximo ? `${limpio.slice(0, maximo - 1).trimEnd()}…` : limpio;
}


/** Días de calendario (en `zona`) desde el inicio hasta `hasta_s`: 0 el mismo día. */
export function diasTranscurridos(inicio_s: number, hasta_s: number, zona: string): number {
  const a = partesLocales(inicio_s, zona);
  const b = partesLocales(hasta_s, zona);
  return Math.round((Date.UTC(b.anio, b.mes - 1, b.dia) - Date.UTC(a.anio, a.mes - 1, a.dia)) / 86_400_000);
}

/** `AAAA-MM-DD` de un formulario → medianoche de ese día en `zona`. `NaN` si no es una fecha. */
export function leerFecha(v: unknown, zona: string): number {
  const m = typeof v === "string" ? /^(\d{4})-(\d{2})-(\d{2})$/.exec(v.trim()) : null;
  if (!m) return NaN;
  const [anio, mes, dia] = [Number(m[1]), Number(m[2]), Number(m[3])];
  if (mes < 1 || mes > 12 || dia < 1 || dia > 31) return NaN;
  return instanteLocal(anio, mes, dia, 0, zona);
}

/** `AAAA-MM-DDTHH:MM` (input datetime-local) → segundos Unix en `zona`. `NaN` si no vale. */
export function leerFechaHora(v: unknown, zona: string): number {
  const m = typeof v === "string" ? /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/.exec(v.trim()) : null;
  if (!m) return NaN;
  const [anio, mes, dia, hora, minuto] = m.slice(1).map(Number);
  if (mes < 1 || mes > 12 || dia < 1 || dia > 31 || hora > 23 || minuto > 59) return NaN;
  return instanteLocal(anio, mes, dia, hora, zona) + minuto * 60;
}

/** Segundos Unix → `AAAA-MM-DD` en `zona`, para rellenar un input date. */
export function fechaFormulario(t_s: number, zona: string): string {
  const p = partesLocales(t_s, zona);
  return `${p.anio}-${String(p.mes).padStart(2, "0")}-${String(p.dia).padStart(2, "0")}`;
}

/** Segundos Unix → `AAAA-MM-DDTHH:MM` en `zona`, para rellenar un input datetime-local. */
export function fechaHoraFormulario(t_s: number, zona: string): string {
  const p = partesLocales(t_s, zona);
  return `${fechaFormulario(t_s, zona)}T${String(p.hora).padStart(2, "0")}:${String(p.minuto).padStart(2, "0")}`;
}

/** Gramos (o la cantidad de una cosecha) de un campo de formulario: vacío = `null`; acepta coma decimal. `NaN` si no es un número. */
export function leerGramos(v: unknown): number | null {
  const s = typeof v === "string" ? v.trim().replace(",", ".") : "";
  if (!s) return null;
  return /^\d+(\.\d+)?$/.test(s) ? Number(s) : NaN;
}

/** Segundos Unix de ahora (las páginas lo piden aquí: el render no llama a `Date.now`). */
export function ahoraSegundos(): number {
  return Math.floor(Date.now() / 1000);
}
