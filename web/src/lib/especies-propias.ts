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
import { enTransaccion, listarPerfiles } from "./perfiles";
import { esTipoCultivo, leerTipoCultivo, nombreTipo, type TipoCultivo } from "./tipo-cultivo";

export class EspecieInvalida extends Error {
  constructor(mensaje: string) {
    super(mensaje);
    this.name = "EspecieInvalida";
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
    .prepare("SELECT nombre, dias_min, dias_max, t_min, t_max, hr_min, hr_max, perfil FROM especie_fases WHERE especie_id = ? ORDER BY orden")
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
    })),
    notas: {
      dificultad: DIFICULTADES.find((d) => d === f.dificultad) ?? null,
      ...(f.co2_alto ? { co2Alto: f.co2_alto } : {}),
      ...(f.luz ? { luz: f.luz } : {}),
      ...(f.notas ? { otras: f.notas } : {}),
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

function validarRango(r: Rango | null, magnitud: keyof typeof RANGOS_ESPECIE, fase: string): Rango | null {
  if (r === null) return null;
  const { min, max, nombre, entero } = RANGOS_ESPECIE[magnitud];
  const vale = (v: number) => (entero ? Number.isInteger(v) : Number.isFinite(v)) && v >= min && v <= max;
  if (!vale(r.min) || !vale(r.max)) {
    throw new EspecieInvalida(`${nombre} de la fase «${fase}»: pon números${entero ? " enteros" : ""} de ${min} a ${max}.`);
  }
  if (r.min > r.max) throw new EspecieInvalida(`${nombre} de la fase «${fase}»: el mínimo pasa del máximo.`);
  return { min: r.min, max: r.max };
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
  const crudas = datos.fases ?? [];
  if (crudas.length > MAXIMO_FASES_ESPECIE) throw new EspecieInvalida(`Una especie tiene como mucho ${MAXIMO_FASES_ESPECIE} fases.`);
  const perfiles = new Set(listarPerfiles(db).map((p) => p.id));
  const fases = crudas.map((f, i): FaseEspecie => {
    const suyo = texto(unaLinea(f.nombre), LONGITUD_ESPECIE.fase, `El nombre de la fase ${i + 1}`);
    if (!suyo) throw new EspecieInvalida(`Pon un nombre a la fase ${i + 1}.`);
    if (f.perfil !== null && !perfiles.has(f.perfil)) {
      throw new EspecieInvalida(`El perfil de la fase ${i + 1} («${suyo}») no existe: elige uno de la lista.`);
    }
    return {
      nombre: suyo,
      dias: validarRango(f.dias, "dias", suyo),
      temperatura: validarRango(f.temperatura, "temperatura", suyo),
      humedad: validarRango(f.humedad, "humedad", suyo),
      perfil: f.perfil,
    };
  });
  return {
    nombre,
    cientifico,
    tipo: datos.tipo,
    fases,
    notas: { dificultad, ...(co2Alto ? { co2Alto } : {}), ...(luz ? { luz } : {}), ...(otras ? { otras } : {}) },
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
    const valores = [e.nombre, e.cientifico, e.tipo, e.notas.dificultad, e.notas.co2Alto ?? "", e.notas.luz ?? "", e.notas.otras ?? ""];
    let suyo: number;
    if (id === null) {
      const alta = db.prepare("INSERT INTO especies (nombre, cientifico, tipo, dificultad, co2_alto, luz, notas) VALUES (?, ?, ?, ?, ?, ?, ?)");
      suyo = Number(alta.run(...valores).lastInsertRowid);
    } else {
      suyo = id;
      db.prepare("UPDATE especies SET nombre = ?, cientifico = ?, tipo = ?, dificultad = ?, co2_alto = ?, luz = ?, notas = ? WHERE id = ?").run(...valores, id);
      db.prepare("DELETE FROM especie_fases WHERE especie_id = ?").run(id);
    }
    const insertar = db.prepare(
      `INSERT INTO especie_fases (especie_id, orden, nombre, dias_min, dias_max, t_min, t_max, hr_min, hr_max, perfil)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    );
    e.fases.forEach((f, i) => {
      const extremos = [f.dias, f.temperatura, f.humedad].flatMap((r) => [r?.min ?? null, r?.max ?? null]);
      insertar.run(suyo, i, f.nombre, ...extremos, f.perfil);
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
