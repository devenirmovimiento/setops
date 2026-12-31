// Especies propias: las que da de alta la persona, con la misma forma que las de serie
// (src/lib/especies.ts), en las tablas `especies` y `especie_fases`. Se crean desde cero, a
// partir de una copia (de serie o propia), al vuelo al empezar un cultivo o importando un
// archivo (src/lib/especies-archivo.ts), y se borran a la papelera (src/lib/papelera.ts).
//
// Cada receta guarda la clave de su especie (`recetas.especie`): `girgola` o `propia-<id>`.
// Mientras una especie está en la papelera sus recetas la conservan (se ven sin especie) y
// vuelven con ella; al borrarla del todo se quedan sin ninguna (disparador de la migración 55).
// Los cultivos guardan el nombre como texto: cambiarlo aquí no toca los que ya empezaron.

import type { DatabaseSync } from "node:sqlite";
import { db as dbCompartida } from "./db";
import {
  DIFICULTADES,
  ESPECIES,
  LONGITUD_ESPECIE,
  MAXIMO_FASES_ESPECIE,
  RANGOS_ESPECIE,
  buscarEspecie,
  normalizarEspecie,
  type Dificultad,
  type Especie,
  type FaseEspecie,
  type NotasEspecie,
  type Rango,
} from "./especies";
import {
  AGUANTE_MAXIMO_MIN,
  COLUMNAS_LIMITES,
  IDEALES_DE_LIMITES,
  LONGITUD_FUENTE,
  MAGNITUDES_CRITICAS,
  columnaCritico,
  idealesDe,
  limitesAColumnas,
  limitesDeColumnas,
  topesDe,
  topesDeIdeal,
  type Critico,
  type IdealDeLimites,
} from "./limites-especie";
import { definicion, sufijoUnidad } from "./magnitudes";
import { enTransaccion, listarPerfiles } from "./perfiles";
import { esTipoCultivo, leerTipoCultivo, nombreTipo, type TipoCultivo } from "./tipo-cultivo";

export class EspecieInvalida extends Error {
  /**
   * El campo que hay que corregir, si es uno de una fase: su posición en `fases` y el nombre del
   * campo, que es el de su columna (`t_crit_min`, `hr_max`…). El formulario pone ahí el mensaje.
   */
  readonly donde: { fase: number; campo: string } | null;
  constructor(mensaje: string, donde: { fase: number; campo: string } | null = null) {
    super(mensaje);
    this.name = "EspecieInvalida";
    this.donde = donde;
  }
}

export interface DatosEspecie {
  nombre: string;
  cientifico?: string;
  tipo: TipoCultivo;
  fases?: FaseEspecie[];
  notas?: Partial<NotasEspecie>;
}

interface FilaEspecie {
  id: number;
  nombre: string;
  cientifico: string;
  tipo: string;
  dificultad: string | null;
  co2_alto: string;
  luz: string;
  notas: string;
  agua_pocas_sales: number;
}

interface FilaFase {
  nombre: string;
  dias_min: number | null;
  dias_max: number | null;
  t_min: number | null;
  t_max: number | null;
  hr_min: number | null;
  hr_max: number | null;
  perfil: string | null;
  fuente: string;
  /** Las de los límites (`COLUMNAS_LIMITES`). */
  [columna: string]: unknown;
}

function claveDeEspecie(id: number): string {
  return `propia-${id}`;
}

/** Número de una especie propia por su clave (`propia-7` → 7), o `null`. */
export function idDeEspecie(clave: string): number | null {
  const m = /^propia-(\d{1,15})$/.exec(clave);
  return m ? Number(m[1]) : null;
}

const rango = (min: number | null, max: number | null): Rango | null => (min === null || max === null ? null : { min, max });

function deFila(f: FilaEspecie, db: DatabaseSync): Especie {
  const fases = db
    .prepare("SELECT * FROM especie_fases WHERE especie_id = ? ORDER BY orden")
    .all(f.id) as unknown as FilaFase[];
  return {
    clave: claveDeEspecie(f.id),
    propia: true,
    nombre: f.nombre,
    cientifico: f.cientifico,
    tipo: leerTipoCultivo(f.tipo),
    receta: null,
    fases: fases.map((x) => ({
      nombre: x.nombre,
      dias: rango(x.dias_min, x.dias_max),
      temperatura: rango(x.t_min, x.t_max),
      humedad: rango(x.hr_min, x.hr_max),
      perfil: x.perfil,
      ...limitesDeColumnas(x, x.fuente),
    })),
    notas: {
      dificultad: DIFICULTADES.find((d) => d === f.dificultad) ?? null,
      ...(f.co2_alto ? { co2Alto: f.co2_alto } : {}),
      ...(f.luz ? { luz: f.luz } : {}),
      ...(f.notas ? { otras: f.notas } : {}),
      ...(Number(f.agua_pocas_sales) === 1 ? { aguaPocasSales: true } : {}),
    },
  };
}

export function listarEspeciesPropias(db: DatabaseSync = dbCompartida()): Especie[] {
  const filas = db.prepare("SELECT * FROM especies WHERE borrada_en IS NULL ORDER BY nombre COLLATE NOCASE, id").all();
  return (filas as unknown as FilaEspecie[]).map((f) => deFila(f, db));
}

/** Las de serie y luego las propias. */
export function catalogoEspecies(db: DatabaseSync = dbCompartida()): Especie[] {
  return [...ESPECIES, ...listarEspeciesPropias(db)];
}

const unaLinea = (v: string | undefined) => (v ?? "").trim().replace(/\s+/g, " ");

function texto(v: string | undefined, maximo: number, que: string): string {
  const limpio = (v ?? "").trim();
  if (limpio.length > maximo) throw new EspecieInvalida(`${que}: como mucho ${maximo} caracteres.`);
  return limpio;
}

type Limites = { min: number; max: number; entero?: boolean; nombre: string };

/** `columna`: el prefijo de sus dos campos (`t` → `t_min` y `t_max`). */
function validarRango(r: Rango | null | undefined, limites: Limites, fase: string, i: number, columna: string): Rango | null {
  if (r === null || r === undefined) return null;
  const { min, max, nombre, entero } = limites;
  const vale = (v: number) => (entero ? Number.isInteger(v) : Number.isFinite(v)) && v >= min && v <= max;
  for (const extremo of ["min", "max"] as const) {
    if (!vale(r[extremo])) {
      throw new EspecieInvalida(`${nombre} de la fase «${fase}»: pon números${entero ? " enteros" : ""} de ${min} a ${max}.`, {
        fase: i,
        campo: `${columna}_${extremo}`,
      });
    }
  }
  if (r.min > r.max) throw new EspecieInvalida(`${nombre} de la fase «${fase}»: el mínimo pasa del máximo.`, { fase: i, campo: `${columna}_max` });
  return { min: r.min, max: r.max };
}

const ARTICULO = { temperatura: "la temperatura", humedad: "la humedad", vpd: "el VPD", co2: "el CO₂", ph: "el pH del agua", ec: "la conductividad del agua" } as const;
const NOMBRE_IDEAL: Record<IdealDeLimites["campo"], string> = {
  temperatura_noche: "La temperatura de noche",
  vpd: "El VPD ideal",
  co2: "El CO₂ ideal",
  dli: "La luz diaria (DLI)",
  horas_luz: "Las horas de luz",
  ph: "El pH ideal del agua",
  ec: "La conductividad ideal del agua",
};
const numero = (v: number) => String(v).replace(".", ",");

/**
 * Los límites críticos de una fase ya limpia de lo demás: cada uno dentro de lo que su magnitud
 * puede valer, el mínimo por debajo del máximo y ninguno dentro del rango ideal (crítico mínimo ≤
 * ideal ≤ crítico máximo; en la temperatura, también con el ideal de noche).
 */
function validarCriticos(f: FaseEspecie, i: number): FaseEspecie["criticos"] {
  const criticos: NonNullable<FaseEspecie["criticos"]> = {};
  for (const m of MAGNITUDES_CRITICAS) {
    const c = f.criticos?.[m];
    if (!c || (c.min === null && c.max === null && c.aguante_min === null)) continue;
    const topes = topesDe(m);
    const u = sufijoUnidad(definicion(m).unidad);
    const mal = (parte: keyof Critico, mensaje: string) =>
      new EspecieInvalida(`El límite crítico de ${ARTICULO[m].slice(3)} de la fase «${f.nombre}»: ${mensaje}`, { fase: i, campo: columnaCritico(m, parte) });
    for (const parte of ["min", "max"] as const) {
      const v = c[parte];
      if (v !== null && !(Number.isFinite(v) && v >= topes.min && v <= topes.max)) {
        throw mal(parte, `pon un número de ${topes.min} a ${topes.max}.`);
      }
    }
    if (c.min !== null && c.max !== null && c.min >= c.max) throw mal("max", "el mínimo tiene que quedar por debajo del máximo.");
    for (const { rango: ideal, tramo } of idealesDe(f, m)) {
      const cual = `rango ideal${tramo ? ` de ${tramo === "dia" ? "día" : "noche"}` : ""} (${numero(ideal.min)}-${numero(ideal.max)}${u})`;
      if (c.min !== null && c.min > ideal.min) throw mal("min", `el mínimo (${numero(c.min)}${u}) queda dentro del ${cual}; tiene que ser ${numero(ideal.min)} o menos.`);
      if (c.max !== null && c.max < ideal.max) throw mal("max", `el máximo (${numero(c.max)}${u}) queda dentro del ${cual}; tiene que ser ${numero(ideal.max)} o más.`);
    }
    if (c.aguante_min !== null) {
      if (!(Number.isInteger(c.aguante_min) && c.aguante_min >= 1 && c.aguante_min <= AGUANTE_MAXIMO_MIN)) {
        throw mal("aguante_min", `los minutos que aguanta van de 1 a ${AGUANTE_MAXIMO_MIN}, sin decimales.`);
      }
      if (c.min === null && c.max === null) throw mal("aguante_min", "pon el mínimo o el máximo, o quita los minutos que aguanta.");
    }
    criticos[m] = { min: c.min, max: c.max, aguante_min: c.aguante_min };
  }
  return Object.keys(criticos).length > 0 ? criticos : undefined;
}

/** Valida y limpia los datos de una especie. Lanza `EspecieInvalida` con un mensaje para la persona. */
export function validarEspecie(
  datos: DatosEspecie,
  db: DatabaseSync = dbCompartida(),
): Required<Omit<DatosEspecie, "notas">> & { notas: NotasEspecie } {
  const nombre = texto(unaLinea(datos.nombre), LONGITUD_ESPECIE.nombre, "El nombre de la especie");
  if (!nombre) throw new EspecieInvalida("Pon un nombre a la especie.");
  const cientifico = texto(unaLinea(datos.cientifico), LONGITUD_ESPECIE.cientifico, "El nombre científico");
  if (!esTipoCultivo(datos.tipo)) throw new EspecieInvalida("Ese tipo de cultivo no existe.");
  const n = datos.notas ?? {};
  const dificultad: Dificultad | null = n.dificultad ?? null;
  if (dificultad !== null && !DIFICULTADES.includes(dificultad)) {
    throw new EspecieInvalida(`La dificultad tiene que ser una de: ${DIFICULTADES.join(", ")}.`);
  }
  const co2Alto = texto(n.co2Alto, LONGITUD_ESPECIE.nota, "La nota del CO₂ alto");
  const luz = texto(n.luz, LONGITUD_ESPECIE.nota, "La nota de la luz");
  const otras = texto(n.otras, LONGITUD_ESPECIE.nota, "Las notas");
  const aguaPocasSales = n.aguaPocasSales === true;
  const crudas = datos.fases ?? [];
  if (crudas.length > MAXIMO_FASES_ESPECIE) throw new EspecieInvalida(`Una especie tiene como mucho ${MAXIMO_FASES_ESPECIE} fases.`);
  const perfiles = new Set(listarPerfiles(db).map((p) => p.id));
  const fases = crudas.map((f, i): FaseEspecie => {
    if (unaLinea(f.nombre).length > LONGITUD_ESPECIE.fase) {
      throw new EspecieInvalida(`El nombre de la fase ${i + 1}: como mucho ${LONGITUD_ESPECIE.fase} caracteres.`, { fase: i, campo: "nombre" });
    }
    const suyo = unaLinea(f.nombre);
    if (!suyo) throw new EspecieInvalida(`Pon un nombre a la fase ${i + 1}.`, { fase: i, campo: "nombre" });
    if (f.perfil !== null && !perfiles.has(f.perfil)) {
      throw new EspecieInvalida(`El perfil de la fase ${i + 1} («${suyo}») no existe: elige uno de la lista.`, { fase: i, campo: "perfil" });
    }
    const fuente = unaLinea(f.fuente);
    if (fuente.length > LONGITUD_FUENTE) {
      throw new EspecieInvalida(`La fuente de la fase «${suyo}»: como mucho ${LONGITUD_FUENTE} caracteres.`, { fase: i, campo: "fuente" });
    }
    const limpia: FaseEspecie = {
      nombre: suyo,
      dias: validarRango(f.dias, RANGOS_ESPECIE.dias, suyo, i, "dias"),
      temperatura: validarRango(f.temperatura, RANGOS_ESPECIE.temperatura, suyo, i, "t"),
      humedad: validarRango(f.humedad, RANGOS_ESPECIE.humedad, suyo, i, "hr"),
      perfil: f.perfil,
    };
    for (const ideal of IDEALES_DE_LIMITES) {
      const { min, max } = topesDeIdeal(ideal);
      const r = validarRango(f[ideal.campo], { min, max, nombre: NOMBRE_IDEAL[ideal.campo] }, suyo, i, ideal.columna);
      if (r) limpia[ideal.campo] = r;
    }
    const criticos = validarCriticos({ ...limpia, criticos: f.criticos }, i);
    return { ...limpia, ...(criticos ? { criticos } : {}), ...(fuente ? { fuente } : {}) };
  });
  return {
    nombre,
    cientifico,
    tipo: datos.tipo,
    fases,
    notas: { dificultad, ...(co2Alto ? { co2Alto } : {}), ...(luz ? { luz } : {}), ...(otras ? { otras } : {}), ...(aguaPocasSales ? { aguaPocasSales } : {}) },
  };
}

/**
 * La especie que ya ocupa un nombre: una propia que se llama igual, o una de serie que se llama
 * igual o tiene ese nombre científico (que es lo que guardan los cultivos de las de serie).
 */
export function especieConNombre(nombre: string, db: DatabaseSync = dbCompartida()): Especie | null {
  const t = normalizarEspecie(nombre);
  return buscarEspecie(nombre, ESPECIES) ?? listarEspeciesPropias(db).find((e) => normalizarEspecie(e.nombre) === t) ?? null;
}

/**
 * Guarda una especie propia: con `id`, cambia esa; sin él, crea una. El nombre no se repite, ni
 * con las de serie. El tipo no se cambia mientras tenga recetas, que son de ese tipo.
 */
export function guardarEspecie(datos: DatosEspecie, id: number | null = null, db: DatabaseSync = dbCompartida()): Especie {
  const e = validarEspecie(datos, db);
  return enTransaccion(db, () => {
    const previa = id === null ? null : db.prepare("SELECT nombre, tipo FROM especies WHERE id = ? AND borrada_en IS NULL").get(id);
    if (previa === undefined) throw new EspecieInvalida("Esa especie ya no existe.");
    // Una propia que ya se llamaba como una de serie que llegó después conserva su nombre.
    const mismoNombre = previa !== null && normalizarEspecie(String(previa.nombre)) === normalizarEspecie(e.nombre);
    const otra = mismoNombre ? null : especieConNombre(e.nombre, db);
    if (otra && !otra.propia) throw new EspecieInvalida(`«${e.nombre}» es una especie de serie («${otra.nombre}»); elige otro nombre.`);
    if (otra && (id === null || otra.clave !== claveDeEspecie(id))) {
      throw new EspecieInvalida(`Ya hay una especie que se llama «${otra.nombre}».`);
    }
    if (id !== null && previa !== null && previa.tipo !== e.tipo) {
      const n = Number((db.prepare("SELECT COUNT(*) AS n FROM recetas WHERE especie = ?").get(claveDeEspecie(id)) as { n: number }).n);
      if (n > 0) {
        const suyas = `${n === 1 ? "tiene una receta" : `tiene ${n} recetas`} de tipo ${nombreTipo(leerTipoCultivo(previa.tipo)).toLowerCase()}`;
        throw new EspecieInvalida(`No se puede cambiar el tipo: ${suyas}. Quítales antes la especie.`);
      }
    }
    const valores = [e.nombre, e.cientifico, e.tipo, e.notas.dificultad, e.notas.co2Alto ?? "", e.notas.luz ?? "", e.notas.otras ?? "", e.notas.aguaPocasSales ? 1 : 0];
    let suyo: number;
    if (id === null) {
      const alta = db.prepare("INSERT INTO especies (nombre, cientifico, tipo, dificultad, co2_alto, luz, notas, agua_pocas_sales) VALUES (?, ?, ?, ?, ?, ?, ?, ?)");
      suyo = Number(alta.run(...valores).lastInsertRowid);
    } else {
      suyo = id;
      db.prepare("UPDATE especies SET nombre = ?, cientifico = ?, tipo = ?, dificultad = ?, co2_alto = ?, luz = ?, notas = ?, agua_pocas_sales = ? WHERE id = ?").run(...valores, id);
      db.prepare("DELETE FROM especie_fases WHERE especie_id = ?").run(id);
    }
    const insertar = db.prepare(
      `INSERT INTO especie_fases (especie_id, orden, nombre, dias_min, dias_max, t_min, t_max, hr_min, hr_max, perfil, fuente, ${COLUMNAS_LIMITES.join(", ")})
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ${COLUMNAS_LIMITES.map(() => "?").join(", ")})`,
    );
    e.fases.forEach((f, i) => {
      const extremos = [f.dias, f.temperatura, f.humedad].flatMap((r) => [r?.min ?? null, r?.max ?? null]);
      const limites = limitesAColumnas(f);
      insertar.run(suyo, i, f.nombre, ...extremos, f.perfil, f.fuente ?? "", ...COLUMNAS_LIMITES.map((c) => limites[c]));
    });
    return deFila(db.prepare("SELECT * FROM especies WHERE id = ?").get(suyo) as unknown as FilaEspecie, db);
  });
}

/** Nombre libre para una copia: «Gírgola (copia)», «Gírgola (copia 2)»… sin pasar del largo máximo. */
export function nombreDeCopiaEspecie(nombre: string, ocupados: readonly string[]): string {
  const cogidos = new Set(ocupados.map(normalizarEspecie));
  for (let n = 1; ; n++) {
    const sufijo = n === 1 ? " (copia)" : ` (copia ${n})`;
    const candidato = `${nombre.slice(0, LONGITUD_ESPECIE.nombre - sufijo.length).trimEnd()}${sufijo}`;
    if (!cogidos.has(normalizarEspecie(candidato))) return candidato;
  }
}

/** Duplica una especie (de serie o propia) como propia. Sus recetas se quedan con la original. */
export function duplicarEspecie(clave: string, db: DatabaseSync = dbCompartida()): Especie {
  const catalogo = catalogoEspecies(db);
  const origen = catalogo.find((e) => e.clave === clave);
  if (!origen) throw new EspecieInvalida("Esa especie ya no existe.");
  const nombre = nombreDeCopiaEspecie(
    origen.nombre,
    catalogo.map((e) => e.nombre),
  );
  return guardarEspecie({ ...origen, nombre }, null, db);
}

/** Manda una especie propia a la papelera. `false` si no existe o ya estaba en ella. */
export function eliminarEspecie(id: number, db: DatabaseSync = dbCompartida(), ahora_s: number = Math.floor(Date.now() / 1000)): boolean {
  return Number(db.prepare("UPDATE especies SET borrada_en = ? WHERE id = ? AND borrada_en IS NULL").run(ahora_s, id).changes) > 0;
}
