// Una especie completa en un solo archivo JSON, para compartir cómo se cultiva: la especie, sus
// recetas con sus tareas y los perfiles propios que usan (de día, de noche, luz, riego y agua). Por
// dentro son los mismos trozos que los archivos sueltos (especies-archivo.ts, recetas-archivo.ts y
// perfiles-archivo.ts), que siguen valiendo, y los leen y validan esos mismos módulos.
//
// Exportar (`paqueteDeEspecie`): `formato`, `version`, `fuentes` (lo que escriba quien comparte) y
// los tres trozos. Sin nada de la instalación: ni ids, ni fechas, ni cajas, ni cultivos, ni el
// consumo de insumos de las recetas, que es de su inventario. Un perfil predefinido va por su id;
// uno propio, por su nombre y con `perfil: null`. Lo que se comparte pasa antes por la misma
// revisión que lo que se importa (`respuestaEspecieCompleta`): si no se podría importar, se dice.
//
// Importar (`importarEspecieCompleta`): el archivo viene de fuera. Tamaño, JSON, formato y versión;
// después cada trozo pasa por la validación de siempre, y además: ningún texto con HTML ni
// caracteres de control, y ningún perfil que no sea predefinido o no venga en el archivo. Todo en
// una transacción: o entra entero o no entra nada. Cada pieza puede ser:
// - `nuevo`: se crea.
// - `igual`: ya está aquí, con ese nombre o como copia de una importación anterior; no se toca.
// - `choque`: aquí hay otra con ese nombre. `renombrar` (por defecto) la guarda como «… (copia)»;
//   `omitir` se queda con la de aquí, y lo demás del archivo pasa a usar esa.
// Nunca se sustituye nada de lo que ya hay.
//
// La vista previa (`revisarEspecieCompleta`) es la importación de verdad, deshecha al acabar: lo
// que enseña es lo que pasará.
//
// La versión cubre los tres trozos: si cambia la de alguno, sube también esta. El formato está
// descrito en `especies/esquema.json`, en la raíz del repositorio, con un ejemplo.

import type { DatabaseSync } from "node:sqlite";
import { db as dbCompartida } from "./db";
import type { Especie } from "./especies";
import {
  FORMATO_ARCHIVO_ESPECIES,
  VERSION_ARCHIVO_ESPECIES,
  archivoDeEspecies,
  contenidoEspecie,
  leerArchivoEspecies,
  type EspecieArchivo,
  type FaseEspecieArchivo,
} from "./especies-archivo";
import {
  EspecieInvalida,
  catalogoEspecies,
  especieConNombre,
  guardarEspecie,
  listarEspeciesPropias,
  nombreDeCopiaEspecie,
  validarEspecie,
} from "./especies-propias";
import { PERFILES_PREDEFINIDOS, PerfilInvalido, enTransaccion, listarPerfilesPropios } from "./perfiles";
import {
  FORMATO_ARCHIVO_PERFILES,
  VERSION_ARCHIVO_PERFILES,
  archivoDePerfiles,
  importarPerfiles,
  leerArchivoPerfiles,
  planDeImportacion,
  type PerfilArchivo,
} from "./perfiles-archivo";
import { RecetaInvalida, guardarReceta, listarRecetas, listarRecetasPropias, nombreDeCopia, validarReceta, type Receta, type TransicionReceta } from "./recetas";
import { FORMATO_ARCHIVO_RECETA, VERSION_ARCHIVO_RECETA, archivoDeReceta, leerArchivoReceta, slugDeArchivo, type FaseArchivo } from "./recetas-archivo";

/** Marca del formato. */
export const FORMATO_ESPECIE_COMPLETA = "setops-especie";
export const VERSION_ESPECIE_COMPLETA = 1;
export const TAMANO_MAXIMO_ESPECIE_COMPLETA = 512 * 1024;
/** Recetas y perfiles que caben en un archivo. */
export const MAXIMO_RECETAS_ESPECIE = 50;
export const MAXIMO_PERFILES_ESPECIE = 100;
export const LONGITUD_FUENTES = 1000;
export const RUTA_ESPECIE_COMPLETA = "/especies/especie.json";

export class PaqueteInvalido extends Error {
  constructor(mensaje: string) {
    super(mensaje);
    this.name = "PaqueteInvalido";
  }
}

export interface RecetaDePaquete {
  nombre: string;
  descripcion: string;
  fases: (Omit<FaseArchivo, "perfil" | "luz"> & { perfil: string | null })[];
  transiciones: TransicionReceta[];
}

export interface ArchivoEspecieCompleta {
  formato: typeof FORMATO_ESPECIE_COMPLETA;
  version: typeof VERSION_ESPECIE_COMPLETA;
  /** De dónde sale todo esto y lo que conviene saber, en las palabras de quien lo comparte. */
  fuentes: string;
  especie: EspecieArchivo;
  /** Los perfiles propios que usan la especie y sus recetas. */
  perfiles: PerfilArchivo[];
  /** Sus recetas, sin especie ni tipo: son los de esta. */
  recetas: RecetaDePaquete[];
}

const minusculas = (s: string) => s.toLocaleLowerCase("es");
const unaLinea = (s: string) => s.trim().replace(/\s+/g, " ");

// ------------------------------------------------------------------ exportar

/** Una especie propia con todo lo suyo, o `null` si no hay ninguna con esa clave. */
export function paqueteDeEspecie(clave: string, fuentes = "", db: DatabaseSync = dbCompartida()): ArchivoEspecieCompleta | null {
  const especie = listarEspeciesPropias(db).find((e) => e.clave === clave);
  if (!especie) return null;
  const suyas = listarRecetasPropias(db).filter((r) => r.especie === clave);
  const usados = new Set([...especie.fases, ...suyas.flatMap((r) => r.fases)].map((f) => f.perfil));
  const propios = listarPerfilesPropios(db).filter((p) => usados.has(p.id));
  const esPropio = new Set(propios.map((p) => p.id));
  const sinId = (id: string | null) => (id === null || esPropio.has(id) ? null : id);
  const [ficha] = archivoDeEspecies([especie], db).especies;
  return {
    formato: FORMATO_ESPECIE_COMPLETA,
    version: VERSION_ESPECIE_COMPLETA,
    fuentes: fuentes.replace(/\r\n?/g, "\n").trim(),
    especie: {
      ...ficha,
      // Un perfil sugerido que ya no existe no se lleva: era solo una sugerencia.
      fases: ficha.fases.map((f): FaseEspecieArchivo => (f.perfil_nombre === null ? { ...f, perfil: null } : { ...f, perfil: sinId(f.perfil) })),
    },
    perfiles: archivoDePerfiles(propios).perfiles,
    recetas: suyas.map((r) => {
      const a = archivoDeReceta(r, db);
      return {
        nombre: a.nombre,
        descripcion: a.descripcion,
        // El horario de luz no se repite en cada fase: ya va en su perfil.
        fases: a.fases.map((f) => {
          const fase: Omit<FaseArchivo, "luz"> & { luz?: unknown } = { ...f };
          delete fase.luz;
          return { ...fase, perfil: sinId(f.perfil) };
        }),
        transiciones: a.transiciones,
      };
    }),
  };
}

export const textoDePaquete = (paquete: ArchivoEspecieCompleta): string => `${JSON.stringify(paquete, null, 2)}\n`;

/** `setops-especie-hierbabuena.json`. */
export function nombreArchivoEspecieCompleta(nombre: string): string {
  const slug = slugDeArchivo(nombre);
  return `setops-especie${slug ? `-${slug}` : ""}.json`;
}

function errorJson(estado: number, error: string, mensaje: string): Response {
  return Response.json({ error, mensaje }, { status: estado, headers: { "Cache-Control": "no-store" } });
}

/** `GET /especies/especie.json?especie=<número>&fuentes=…`: el archivo como adjunto; 404 si no existe y 422 si algo suyo no se podría importar. */
export function respuestaEspecieCompleta(numero: string | null, fuentes: string, db: DatabaseSync = dbCompartida()): Response {
  const paquete = paqueteDeEspecie(`propia-${numero ?? ""}`, fuentes, db);
  if (!paquete) return errorJson(404, "no_encontrada", "Esa especie no existe o no es tuya: las de serie ya están en todas las webs.");
  const texto = textoDePaquete(paquete);
  try {
    revisarEspecieCompleta(texto, db);
  } catch (e) {
    if (e instanceof PaqueteInvalido) return errorJson(422, "no_se_puede_compartir", `Así no se podría importar. ${e.message}`);
    throw e;
  }
  return new Response(texto, {
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Content-Disposition": `attachment; filename="${nombreArchivoEspecieCompleta(paquete.especie.nombre)}"`,
      "Cache-Control": "no-store",
    },
  });
}

// ------------------------------------------------------------------ lectura

type Objeto = Record<string, unknown>;
const esObjeto = (v: unknown): v is Objeto => typeof v === "object" && v !== null && !Array.isArray(v);

interface Crudo {
  fuentes: string;
  especie: Objeto;
  perfiles: unknown[];
  recetas: Objeto[];
}

/** ¿Dice ser una especie completa? Para saber qué se ha subido; no valida nada más. */
export function esEspecieCompleta(texto: string): boolean {
  try {
    const v: unknown = JSON.parse(texto.replace(/^\uFEFF/, ""));
    return esObjeto(v) && v.formato === FORMATO_ESPECIE_COMPLETA;
  } catch {
    return false;
  }
}

function leerCrudo(texto: string): Crudo {
  if (Buffer.byteLength(texto, "utf8") > TAMANO_MAXIMO_ESPECIE_COMPLETA) {
    throw new PaqueteInvalido(`El archivo es demasiado grande: una especie completa ocupa como mucho ${TAMANO_MAXIMO_ESPECIE_COMPLETA / 1024} KB.`);
  }
  let v: unknown;
  try {
    v = JSON.parse(texto.replace(/^\uFEFF/, ""));
    // Un JSON con miles de niveles se lee, pero no se puede volver a escribir: fuera ya.
    JSON.stringify(v);
  } catch {
    throw new PaqueteInvalido("El archivo no es un JSON válido: ¿es el que da «Compartir» en una especie?");
  }
  if (!esObjeto(v) || v.formato !== FORMATO_ESPECIE_COMPLETA) {
    throw new PaqueteInvalido("El archivo no es una especie completa de SetOps: usa el que da «Compartir» en una especie.");
  }
  if (v.version !== VERSION_ESPECIE_COMPLETA) {
    throw new PaqueteInvalido(`El archivo es de otra versión del formato y esta web lee la ${VERSION_ESPECIE_COMPLETA}: actualiza la web o pide que lo compartan de nuevo.`);
  }
  if (!esObjeto(v.especie)) throw new PaqueteInvalido("El archivo no trae ninguna especie.");
  const fuentes = v.fuentes ?? "";
  if (typeof fuentes !== "string") throw new PaqueteInvalido("En el archivo, «fuentes» tiene que ser un texto.");
  if (fuentes.trim().length > LONGITUD_FUENTES) throw new PaqueteInvalido(`Las fuentes o notas no pueden pasar de ${LONGITUD_FUENTES} caracteres.`);
  const lista = (campo: "perfiles" | "recetas", maximo: number): unknown[] => {
    const l = v[campo] ?? [];
    if (!Array.isArray(l)) throw new PaqueteInvalido(`En el archivo, «${campo}» tiene que ser una lista.`);
    if (l.length > maximo) throw new PaqueteInvalido(`El archivo trae demasiados elementos en «${campo}» (como mucho ${maximo}).`);
    return l;
  };
  const recetas = lista("recetas", MAXIMO_RECETAS_ESPECIE).map((r, i) => {
    if (!esObjeto(r)) throw new PaqueteInvalido(`En el archivo, la receta ${i + 1} no vale.`);
    return r;
  });
  return { fuentes: fuentes.trim(), especie: v.especie, perfiles: lista("perfiles", MAXIMO_PERFILES_ESPECIE), recetas };
}

/** Una etiqueta de HTML, un comentario o un `<!`. «< 5 °C» y «<5 °C» sí valen. */
const HTML = /<[a-z!/?]/i;
/** Los de control (menos el salto de línea y el tabulador) y los que cambian el sentido del texto. */
const CONTROL = /[^\P{Cc}\n\r\t]|[\u202A-\u202E\u2066-\u2069]/u;

/** Ningún texto de lo ya leído (que solo tiene los campos conocidos) lleva HTML ni caracteres de control. */
function soloTexto(v: unknown, donde: string): void {
  if (typeof v === "string") {
    if (HTML.test(v)) throw new PaqueteInvalido(`Hay HTML en ${donde} («${v.slice(Math.max(0, v.search(HTML)), v.search(HTML) + 30)}»): solo se admite texto.`);
    if (CONTROL.test(v)) throw new PaqueteInvalido(`Hay caracteres que no se ven en ${donde}: solo se admite texto.`);
  } else if (typeof v === "object" && v !== null) {
    for (const x of Object.values(v)) soloTexto(x, donde);
  }
}

/** Un perfil o una especie de aquí, para enlazarlo. */
export interface DeAqui {
  id: string;
  nombre: string;
}

/**
 * Las fases con cada perfil dicho como es aquí. Solo vale uno predefinido o uno que venga en el
 * archivo. Lo que no sea una lista de fases lo rechaza después quien las lee.
 */
function conPerfilesDeAqui(fases: unknown, donde: string, deAqui: ReadonlyMap<string, DeAqui>, obligatorio: boolean): unknown {
  if (!Array.isArray(fases)) return fases;
  return fases.map((f: unknown, i) => {
    if (!esObjeto(f)) return f;
    const cual = `la fase ${i + 1} de ${donde}`;
    if (typeof f.perfil === "string" && f.perfil.startsWith("predefinido:")) {
      if (PERFILES_PREDEFINIDOS.some((p) => p.id === f.perfil)) return f;
      throw new PaqueteInvalido(`${cual[0].toUpperCase()}${cual.slice(1)} usa un perfil predefinido que esta web no tiene («${f.perfil.slice(0, 60)}»): actualízala.`);
    }
    const nombre = typeof f.perfil_nombre === "string" ? unaLinea(f.perfil_nombre) : "";
    if (!nombre) {
      if (!obligatorio && (f.perfil === null || f.perfil === undefined)) return { ...f, perfil: null, perfil_nombre: null };
      throw new PaqueteInvalido(`A ${cual} le falta su perfil.`);
    }
    const suyo = deAqui.get(minusculas(nombre));
    if (!suyo) throw new PaqueteInvalido(`${cual[0].toUpperCase()}${cual.slice(1)} usa el perfil «${nombre.slice(0, 80)}», que no viene en el archivo.`);
    return { ...f, perfil: suyo.id, perfil_nombre: suyo.nombre };
  });
}

// ------------------------------------------------------------------ importar

export type SituacionPieza = "nuevo" | "igual" | "choque";
export type DecisionPieza = "renombrar" | "omitir";

/** Qué hacer con lo que choca, por su posición en el archivo; sin decirlo, `renombrar`. */
export interface Decisiones {
  especie?: DecisionPieza;
  perfiles?: readonly (DecisionPieza | undefined)[];
  recetas?: readonly (DecisionPieza | undefined)[];
}

export interface Pieza {
  /** Su nombre en el archivo. */
  nombre: string;
  situacion: SituacionPieza;
  /** `igual` y `choque`: lo que ya hay aquí. */
  existente: DeAqui | null;
  /** Lo que queda aquí: lo creado, o lo que ya había. */
  final: DeAqui;
  creada: boolean;
  /** `choque`: si se puede quedar uno con lo de aquí (no, con una especie de otro tipo). */
  omitible: boolean;
}

export interface EspecieImportada {
  fuentes: string;
  /** `datos`: lo que trae, ya leído y validado. */
  especie: Pieza & { datos: Especie };
  perfiles: (Pieza & { datos: PerfilArchivo })[];
  recetas: (Pieza & { datos: Pick<Receta, "descripcion" | "fases" | "transiciones"> })[];
}

/** La que ya está aquí igual como copia de una importación anterior: «… (copia)», «… (copia 2)»… */
function copiaIgual<T extends { nombre: string }>(
  nombre: string,
  suyas: readonly T[],
  nombrar: (nombre: string, ocupados: string[]) => string,
  igual: (x: T) => boolean,
): T | null {
  const vistas: string[] = [];
  for (;;) {
    const siguiente = minusculas(nombrar(nombre, vistas));
    const x = suyas.find((s) => minusculas(s.nombre) === siguiente);
    if (!x) return null;
    if (igual(x)) return x;
    vistas.push(x.nombre);
  }
}

function perfilesDelArchivo(crudos: unknown[], decisiones: Decisiones, db: DatabaseSync): EspecieImportada["perfiles"] {
  if (crudos.length === 0) return [];
  const archivo = (perfiles: unknown[]) => JSON.stringify({ formato: FORMATO_ARCHIVO_PERFILES, version: VERSION_ARCHIVO_PERFILES, perfiles });
  const leidos = leerArchivoPerfiles(archivo(crudos));
  leidos.forEach((p) => soloTexto(p, `el perfil «${p.nombre}»`));
  const plan = planDeImportacion(leidos, db).map((p, i) => {
    const choca = p.situacion === "choque" || p.situacion === "predefinido";
    const predefinido = PERFILES_PREDEFINIDOS.find((x) => minusculas(x.nombre) === minusculas(p.perfil.nombre));
    const existente = p.existente ?? (choca && predefinido ? { id: predefinido.id, nombre: predefinido.nombre } : null);
    return { ...p, existente, choca, omitido: choca && decisiones.perfiles?.[i] === "omitir" };
  });
  const aGuardar = plan.filter((p) => !p.omitido);
  const hechos = aGuardar.length === 0 ? [] : importarPerfiles(archivo(aGuardar.map((p) => p.perfil)), {}, db);
  return plan.map((p) => {
    const hecho = p.omitido ? null : hechos[aGuardar.indexOf(p)];
    return {
      nombre: p.perfil.nombre,
      situacion: p.choca ? "choque" : (p.situacion as "nuevo" | "igual"),
      existente: p.existente,
      final: hecho?.perfil ?? p.existente!,
      creada: hecho !== null && hecho.hecho !== "omitido",
      omitible: true,
      datos: p.perfil,
    };
  });
}

function especieDelArchivo(cruda: Objeto, deAqui: ReadonlyMap<string, DeAqui>, decision: DecisionPieza | undefined, db: DatabaseSync): EspecieImportada["especie"] {
  const especie = { ...cruda, fases: conPerfilesDeAqui(cruda.fases, "la especie", deAqui, false) };
  const [leida] = leerArchivoEspecies(JSON.stringify({ formato: FORMATO_ARCHIVO_ESPECIES, version: VERSION_ARCHIVO_ESPECIES, especies: [especie] }), db);
  const limpia = validarEspecie(leida.datos, db);
  soloTexto(limpia, `la especie «${limpia.nombre}»`);
  const datos: Especie = { ...limpia, clave: "", propia: true, receta: null };
  const pieza = (situacion: SituacionPieza, existente: Especie | null, final: Especie, omitible = true) => ({
    nombre: limpia.nombre,
    situacion,
    existente: existente && { id: existente.clave, nombre: existente.nombre },
    final: { id: final.clave, nombre: final.nombre },
    creada: final !== existente,
    omitible,
    datos,
  });
  const tocaya = especieConNombre(limpia.nombre, db);
  if (!tocaya) return pieza("nuevo", null, guardarEspecie(limpia, null, db));
  const esIgual = (e: Especie) => contenidoEspecie(e) === contenidoEspecie(limpia);
  const igual = tocaya.propia && esIgual(tocaya) ? tocaya : copiaIgual(limpia.nombre, listarEspeciesPropias(db), nombreDeCopiaEspecie, esIgual);
  if (igual) return pieza("igual", igual, igual);
  const omitible = tocaya.tipo === limpia.tipo;
  if (decision === "omitir") {
    if (!omitible) throw new PaqueteInvalido(`Tu «${tocaya.nombre}» es de otro tipo de cultivo: las recetas del archivo no le valen. Guárdala con otro nombre.`);
    return pieza("choque", tocaya, tocaya);
  }
  const nombre = nombreDeCopiaEspecie(
    limpia.nombre,
    catalogoEspecies(db).map((e) => e.nombre),
  );
  return pieza("choque", tocaya, guardarEspecie({ ...limpia, nombre }, null, db), omitible);
}

/** Lo que cuenta para decir que dos recetas son la misma, sin el nombre. */
function contenidoReceta(r: Pick<Receta, "descripcion" | "fases" | "transiciones"> & { tipo?: string; especie?: string | null }): string {
  return JSON.stringify([
    r.descripcion,
    r.tipo,
    r.especie,
    r.fases.map((f) => [
      f.nombre,
      f.clase,
      f.perfil,
      f.dias,
      f.fuera === true,
      f.aclimatar_dias ?? 0,
      f.aclimatar_cada_h ?? 0,
      (f.tareas ?? []).map((t) => [t.titulo, t.tipo, t.dia, t.repetir_dias]),
    ]),
    r.transiciones.map((t) => [t.desde, t.a, t.condicion, t.hito && [t.hito.tipo, t.hito.marca], t.max_vueltas, t.nombre, t.fecha ? [t.fecha.dia, t.fecha.mes] : null]),
  ]);
}

function recetasDelArchivo(
  crudas: Objeto[],
  especie: Pick<Especie, "clave" | "nombre" | "tipo">,
  deAqui: ReadonlyMap<string, DeAqui>,
  decisiones: Decisiones,
  db: DatabaseSync,
): EspecieImportada["recetas"] {
  const nombres = crudas.map((r) => (typeof r.nombre === "string" ? unaLinea(r.nombre) : ""));
  return crudas.map((cruda, i) => {
    const donde = nombres[i] ? `la receta «${nombres[i].slice(0, 80)}»` : `la receta ${i + 1}`;
    if (nombres.findIndex((n) => minusculas(n) === minusculas(nombres[i])) !== i) {
      throw new PaqueteInvalido(`En el archivo hay dos recetas que se llaman «${nombres[i].slice(0, 80)}»: cada una necesita su nombre.`);
    }
    const fases = conPerfilesDeAqui(cruda.fases, donde, deAqui, true);
    try {
      const texto = JSON.stringify({ ...cruda, formato: FORMATO_ARCHIVO_RECETA, version: VERSION_ARCHIVO_RECETA, tipo: especie.tipo, especie: null, insumos: [], fases });
      const datos = { ...validarReceta(leerArchivoReceta(texto, db).datos, db, especie.tipo), tipo: especie.tipo, especie: especie.clave };
      soloTexto(datos, donde);
      const pieza = (situacion: SituacionPieza, existente: Receta | null, final: Receta) => ({
        nombre: datos.nombre,
        situacion,
        existente: existente && { id: existente.id, nombre: existente.nombre },
        final: { id: final.id, nombre: final.nombre },
        creada: final !== existente,
        omitible: true,
        datos: { descripcion: datos.descripcion, fases: datos.fases, transiciones: datos.transiciones },
      });
      const todas = listarRecetas(db);
      const tocaya = todas.find((r) => minusculas(r.nombre) === minusculas(datos.nombre));
      if (!tocaya) return pieza("nuevo", null, guardarReceta(datos, null, db));
      const esIgual = (r: Receta) => r.propia && contenidoReceta(r) === contenidoReceta(datos);
      const igual = esIgual(tocaya) ? tocaya : copiaIgual(datos.nombre, todas, nombreDeCopia, esIgual);
      if (igual) return pieza("igual", igual, igual);
      if (decisiones.recetas?.[i] === "omitir") return pieza("choque", tocaya, tocaya);
      const nombre = nombreDeCopia(datos.nombre, [...todas.map((r) => r.nombre), ...nombres]);
      return pieza("choque", tocaya, guardarReceta({ ...datos, nombre }, null, db));
    } catch (e) {
      if (e instanceof RecetaInvalida) throw new PaqueteInvalido(`En ${donde}: ${e.message}`);
      throw e;
    }
  });
}

/** Lee, valida y guarda, dentro de la transacción de quien llama. */
function meter(texto: string, decisiones: Decisiones, db: DatabaseSync): EspecieImportada {
  const crudo = leerCrudo(texto);
  soloTexto(crudo.fuentes, "las fuentes");
  try {
    const perfiles = perfilesDelArchivo(crudo.perfiles, decisiones, db);
    const deAqui = new Map(perfiles.map((p) => [minusculas(p.nombre), p.final]));
    const especie = especieDelArchivo(crudo.especie, deAqui, decisiones.especie, db);
    const suya = { clave: especie.final.id, nombre: especie.final.nombre, tipo: especie.datos.tipo };
    return { fuentes: crudo.fuentes, especie, perfiles, recetas: recetasDelArchivo(crudo.recetas, suya, deAqui, decisiones, db) };
  } catch (e) {
    if (e instanceof PerfilInvalido || e instanceof EspecieInvalida) throw new PaqueteInvalido(e.message);
    throw e;
  }
}

/** Importa una especie completa (ver el comentario del módulo): entera o nada. Lanza `PaqueteInvalido` con un mensaje para la persona. */
export function importarEspecieCompleta(texto: string, decisiones: Decisiones = {}, db: DatabaseSync = dbCompartida()): EspecieImportada {
  return enTransaccion(db, () => meter(texto, decisiones, db));
}

/** Qué pasaría al importarla ahora, sin guardar nada: la importa y lo deshace. */
export function revisarEspecieCompleta(texto: string, db: DatabaseSync = dbCompartida()): EspecieImportada {
  db.exec("BEGIN IMMEDIATE");
  try {
    return meter(texto, {}, db);
  } finally {
    db.exec("ROLLBACK");
  }
}
