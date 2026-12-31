// Una receta como archivo JSON, para sacarla de una instalación y traerla a otra.
//
// Exportar (`archivoDeReceta`): lo mismo que `DatosReceta` (nombre, descripción, tipo, fases con sus
// tareas y transiciones), más el nombre de su especie, el nombre de cada perfil y el
// consumo habitual de insumos por nombre y unidad, no por id (los ids no valen en otra base).
// Lo descarga `GET /recetas/<id>/receta.json` (src/app/recetas/[id]/receta.json/route.ts).
//
// Importar (`importarReceta`): el archivo viene de fuera, así que no se da nada por bueno.
// Primero se mira el tamaño (`TAMANO_MAXIMO_ARCHIVO_RECETA`), luego que sea JSON, de este
// formato y de esta versión; después se copian solo los campos conocidos, con su tipo, y la
// receta pasa por la misma validación que una escrita a mano (`guardarReceta` →
// `validarReceta` y `validarTransiciones`). Si algo falla, no se guarda nada. Se guarda
// siempre como propia; si el nombre ya está cogido, como «… (copia)» (`nombreDeCopia`).
//
// Los perfiles predefinidos se reconocen por su id; los propios, por su nombre (un perfil
// propio de otra instalación tiene otro id): si no hay ninguno que se llame igual, la
// receta no se importa, se dice cuál falta y se remite a importar antes el paquete de perfiles
// (src/lib/perfiles-archivo.ts). Los insumos se enlazan por nombre (sin
// distinguir mayúsculas) y unidad con los del inventario en uso; los que no están quedan sin
// enlazar y se dice cuáles. La especie se enlaza por su nombre con las de serie y las propias
// de aquí; si no está (o es de otro tipo), la receta entra sin especie y se dice.

import type { DatabaseSync } from "node:sqlite";
import { db as dbCompartida } from "./db";
import { CLASES_FASE, deducirClaseAntigua, esClaseFase, type ClaseFase } from "./clase-fase";
import { LONGITUD_ESPECIE, buscarEspecie, especieDeReceta } from "./especies";
import { catalogoEspecies } from "./especies-propias";
import { guardarConsumoDeReceta } from "./inventario";
import { mismoHorario, textoHorarioLuz, validarHorarioLuz, type HorarioLuz } from "./horario-luz";
import { LONGITUD_INSUMO } from "./inventario-formato";
import { listarPerfiles, listarPerfilesPropios } from "./perfiles";
import { TIPOS_CULTIVO, TIPO_POR_DEFECTO, esTipoCultivo, type TipoCultivo } from "./tipo-cultivo";
import {
  MAXIMO_FASES,
  MAXIMO_SALIDAS,
  MAXIMO_TAREAS_FASE,
  RecetaInvalida,
  buscarReceta,
  guardarReceta,
  listarRecetas,
  nombreDeCopia,
  type DatosReceta,
  type PlantillaTarea,
  type Receta,
  type TransicionReceta,
} from "./recetas";

/**
 * A la receta del archivo le falta aquí un perfil propio: se arregla importando antes el
 * paquete de perfiles (src/lib/perfiles-archivo.ts), y el formulario lo enlaza.
 */
export class FaltaPerfilDeReceta extends RecetaInvalida {
  constructor(mensaje: string) {
    super(mensaje);
    this.name = "FaltaPerfilDeReceta";
  }
}

/** Marca del formato, para no confundirlo con otro JSON. */
export const FORMATO_ARCHIVO_RECETA = "setops-receta";
/**
 * Versión del formato con la que se exporta. La 2 añadió `tipo` (src/lib/tipo-cultivo.ts) y la
 * 3, la `clase` de cada fase (src/lib/clase-fase.ts); la 4, el horario de luz de su perfil
 * (`luz`), que sirve para avisar si el de aquí es otro, no para cambiarlo; la 5, las salidas
 * por fecha (`condicion: "fecha"` con su `fecha`, día y mes) y las fases que se pasan fuera de
 * la caja (`fuera`), y la aclimatación de una fase (`aclimatar_dias` y `aclimatar_cada_h`, src/lib/aclimatacion.ts). Las anteriores se
 * siguen leyendo: la 1 entra como receta de setas, y la clase de las fases de la 1 y la 2 se deduce por su nombre
 * (`deducirClaseAntigua`). Un archivo de otra versión no se importa.
 */
export const VERSION_ARCHIVO_RECETA = 5;
/** Versiones del formato que esta web sabe leer. */
export const VERSIONES_LEIDAS_RECETA: readonly number[] = [1, 2, 3, 4, 5];
/** Tamaño máximo del archivo: una receta con todo lleno no llega a 20 KB. */
export const TAMANO_MAXIMO_ARCHIVO_RECETA = 64 * 1024;
/** Insumos de consumo habitual que se leen de un archivo, como mucho. */
export const MAXIMO_INSUMOS_ARCHIVO = 50;
const LONGITUD_UNIDAD = 20;

export interface InsumoArchivo {
  nombre: string;
  unidad: string;
  cantidad: number;
}

export interface FaseArchivo {
  nombre: string;
  /** Clase de la fase (desde la versión 3). */
  clase: ClaseFase;
  /** Id del perfil en la instalación de origen. */
  perfil: string;
  /** Su nombre: con él se busca un perfil propio en la de destino. */
  perfil_nombre: string;
  /** El horario de luz de su perfil (desde la versión 4), o `null` si no toca la luz. */
  luz: HorarioLuz | null;
  dias: number | null;
  tareas: PlantillaTarea[];
  /** Si la fase se pasa fuera de la caja (desde la versión 5). */
  fuera: boolean;
  /** Días en los que se aclimata al entrar en la fase y cada cuántas horas hay un paso (desde la versión 5); sin ellos, de golpe. */
  aclimatar_dias?: number;
  aclimatar_cada_h?: number;
}

export interface ArchivoReceta {
  formato: typeof FORMATO_ARCHIVO_RECETA;
  version: typeof VERSION_ARCHIVO_RECETA;
  nombre: string;
  descripcion: string;
  /** Tipo de cultivo de la receta (desde la versión 2; un archivo de la 1 es de setas). */
  tipo: TipoCultivo;
  /** Nombre de la especie de la receta, o `null`: con él se busca al importar. */
  especie: string | null;
  fases: FaseArchivo[];
  transiciones: TransicionReceta[];
  /** Consumo habitual por cultivo, por nombre y unidad del insumo. */
  insumos: InsumoArchivo[];
}

/** El consumo habitual de una receta, por nombre y unidad (solo insumos en uso). */
function insumosDeReceta(recetaId: string, db: DatabaseSync): InsumoArchivo[] {
  const filas = db
    .prepare(
      `SELECT i.nombre, i.unidad, r.cantidad FROM receta_insumos r JOIN insumos i ON i.id = r.insumo_id
        WHERE r.receta = ? AND i.retirado_en IS NULL ORDER BY i.nombre COLLATE NOCASE, i.id`,
    )
    .all(recetaId) as { nombre: string; unidad: string; cantidad: number }[];
  return filas.map((f) => ({ nombre: f.nombre, unidad: f.unidad, cantidad: Number(f.cantidad) }));
}

/** Una receta (predefinida o propia) como archivo. */
export function archivoDeReceta(receta: Receta, db: DatabaseSync = dbCompartida()): ArchivoReceta {
  const perfiles = new Map(listarPerfiles(db).map((p) => [p.id, p]));
  return {
    formato: FORMATO_ARCHIVO_RECETA,
    version: VERSION_ARCHIVO_RECETA,
    nombre: receta.nombre,
    descripcion: receta.descripcion,
    tipo: receta.tipo,
    especie: especieDeReceta(receta, catalogoEspecies(db))?.nombre ?? null,
    fases: receta.fases.map((f) => ({
      nombre: f.nombre,
      clase: f.clase,
      perfil: f.perfil,
      perfil_nombre: perfiles.get(f.perfil)?.nombre ?? "",
      luz: perfiles.get(f.perfil)?.luz ?? null,
      dias: f.dias,
      tareas: (f.tareas ?? []).map((t) => ({ titulo: t.titulo, tipo: t.tipo, dia: t.dia, repetir_dias: t.repetir_dias })),
      fuera: f.fuera === true,
      ...(f.aclimatar_dias ? { aclimatar_dias: f.aclimatar_dias, ...(f.aclimatar_cada_h ? { aclimatar_cada_h: f.aclimatar_cada_h } : {}) } : {}),
    })),
    transiciones: receta.transiciones.map((t) => ({
      desde: t.desde,
      a: t.a,
      condicion: t.condicion,
      hito: t.hito ? { tipo: t.hito.tipo, marca: t.hito.marca } : null,
      max_vueltas: t.max_vueltas,
      nombre: t.nombre,
      ...(t.condicion === "fecha" && t.fecha ? { fecha: { dia: t.fecha.dia, mes: t.fecha.mes } } : {}),
    })),
    insumos: insumosDeReceta(receta.id, db),
  };
}

/** Un nombre como trozo del de un archivo: «Gírgola por oleadas» → `girgola-por-oleadas`; puede quedar vacío. */
export function slugDeArchivo(nombre: string): string {
  return nombre
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60);
}

/** Nombre del archivo descargado: `setops-receta-girgola-por-oleadas.json`. */
export function nombreArchivoReceta(nombre: string): string {
  const slug = slugDeArchivo(nombre);
  return `setops-receta${slug ? `-${slug}` : ""}.json`;
}

/** Segmento de la ruta de descarga de una receta: `predefinida:girgola` → `predefinida-girgola`. */
export function rutaDescargaReceta(id: string): string {
  return `/recetas/${id.replace(":", "-")}/receta.json`;
}

/** Lo contrario de `rutaDescargaReceta`: el segmento → id de receta, o `null`. */
export function idDeSegmento(segmento: string): string | null {
  const m = /^(predefinida|propia)-([\w-]+)$/.exec(segmento);
  return m ? `${m[1]}:${m[2]}` : null;
}

/** `GET /recetas/<id>/receta.json`: la receta como adjunto JSON, o 404. */
export function respuestaArchivoReceta(segmento: string, db: DatabaseSync = dbCompartida()): Response {
  const id = idDeSegmento(segmento);
  const receta = id ? buscarReceta(id, db) : null;
  if (!receta) {
    return Response.json(
      { error: "no_encontrada", mensaje: "Esa receta no existe." },
      { status: 404, headers: { "Cache-Control": "no-store" } },
    );
  }
  return new Response(`${JSON.stringify(archivoDeReceta(receta, db), null, 2)}\n`, {
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Content-Disposition": `attachment; filename="${nombreArchivoReceta(receta.nombre)}"`,
      "Cache-Control": "no-store",
    },
  });
}

// ------------------------------------------------------------------ lectura

type Objeto = Record<string, unknown>;
const esObjeto = (v: unknown): v is Objeto => typeof v === "object" && v !== null && !Array.isArray(v);

/** Un texto, o `undefined` si falta; con otro tipo, el archivo no vale. */
function textoOpcional(o: Objeto, campo: string, donde: string): string | undefined {
  const v = o[campo];
  if (v === undefined || v === null) return undefined;
  if (typeof v !== "string") throw new RecetaInvalida(`En el archivo, «${campo}» de ${donde} tiene que ser un texto.`);
  return v;
}

/** Un número, `null` o `undefined`; con otro tipo, el archivo no vale. El rango lo mira `validarReceta`. */
function numeroOpcional(o: Objeto, campo: string, donde: string): number | null | undefined {
  const v = o[campo];
  if (v === undefined || v === null) return v as null | undefined;
  if (typeof v !== "number" || !Number.isFinite(v)) {
    throw new RecetaInvalida(`En el archivo, «${campo}» de ${donde} tiene que ser un número.`);
  }
  return v;
}

function lista(o: Objeto, campo: string, donde: string, maximo: number): unknown[] {
  const v = o[campo];
  if (v === undefined || v === null) return [];
  if (!Array.isArray(v)) throw new RecetaInvalida(`En el archivo, «${campo}» de ${donde} tiene que ser una lista.`);
  if (v.length > maximo) throw new RecetaInvalida(`En el archivo, ${donde} trae demasiados elementos en «${campo}» (como mucho ${maximo}).`);
  return v;
}

export interface RecetaLeida {
  datos: DatosReceta;
  /** La especie del archivo, si aquí no hay ninguna que se llame así y sea del mismo tipo. */
  sinEspecie: string | null;
  /** Fases cuyo perfil tiene aquí otro horario de luz que en el archivo, dichas para la persona. */
  luzDistinta: string[];
  insumos: InsumoArchivo[];
}

/**
 * Lee el texto de un archivo de receta: comprueba tamaño, JSON, formato y versión, y copia
 * solo los campos conocidos con su tipo. Los perfiles propios se traducen por su nombre a
 * los de esta instalación. No guarda nada; lo demás lo valida `guardarReceta`. Lanza
 * `RecetaInvalida` con un mensaje para la persona.
 */
export function leerArchivoReceta(texto: string, db: DatabaseSync = dbCompartida()): RecetaLeida {
  if (Buffer.byteLength(texto, "utf8") > TAMANO_MAXIMO_ARCHIVO_RECETA) {
    throw new RecetaInvalida(`El archivo es demasiado grande: una receta ocupa como mucho ${TAMANO_MAXIMO_ARCHIVO_RECETA / 1024} KB.`);
  }
  let crudo: unknown;
  try {
    crudo = JSON.parse(texto.replace(/^﻿/, ""));
  } catch {
    throw new RecetaInvalida("El archivo no es un JSON válido: ¿es una receta descargada de SetOps?");
  }
  if (!esObjeto(crudo) || crudo.formato !== FORMATO_ARCHIVO_RECETA) {
    throw new RecetaInvalida(
      esObjeto(crudo) && crudo.formato === "setops-especie"
        ? "El archivo es una especie completa, no una receta suelta: impórtala en «Importar especies»."
        : "El archivo no es una receta de SetOps: usa el que da «Descargar» en Recetas.",
    );
  }
  if (typeof crudo.version !== "number" || !VERSIONES_LEIDAS_RECETA.includes(crudo.version)) {
    throw new RecetaInvalida(
      `El archivo es de otra versión del formato (${typeof crudo.version === "number" ? crudo.version : "sin versión"}) y esta web solo lee hasta la ${VERSION_ARCHIVO_RECETA}: actualiza la web o descárgala de nuevo.`,
    );
  }
  const version = crudo.version;
  // La versión 1 no decía el tipo: todo lo de entonces eran setas, y lo que traiga en ese campo
  // no se lee. Desde la 2 lo lleva; si falta (un archivo escrito a mano), también es de setas,
  // pero si viene tiene que ser uno de los que hay.
  let tipo: TipoCultivo = TIPO_POR_DEFECTO;
  if (version >= 2 && crudo.tipo !== undefined && crudo.tipo !== null) {
    if (!esTipoCultivo(crudo.tipo)) {
      throw new RecetaInvalida(`En el archivo, «tipo» de la receta tiene que ser uno de: ${TIPOS_CULTIVO.join(", ")}.`);
    }
    tipo = crudo.tipo;
  }

  const predefinidos = new Map(listarPerfiles(db).filter((p) => !p.propio).map((p) => [p.id, p]));
  const propios = listarPerfilesPropios(db);
  const luzDistinta: string[] = [];
  const fasesCrudas = lista(crudo, "fases", "la receta", MAXIMO_FASES);
  const fases = fasesCrudas.map((f, i) => {
    const donde = `la fase ${i + 1}`;
    if (!esObjeto(f)) throw new RecetaInvalida(`En el archivo, ${donde} no vale.`);
    const nombre = textoOpcional(f, "nombre", donde) ?? "";
    const perfil = textoOpcional(f, "perfil", donde) ?? "";
    const perfilNombre = (textoOpcional(f, "perfil_nombre", donde) ?? "").trim();
    let local = predefinidos.get(perfil);
    if (!local) {
      const igual = propios.find((p) => p.nombre.toLowerCase() === perfilNombre.toLowerCase());
      if (!perfilNombre || !igual) {
        throw new FaltaPerfilDeReceta(
          `La fase ${i + 1} («${nombre.trim()}») usa el perfil ${perfilNombre ? `«${perfilNombre}»` : "propio de otra instalación"}, que aquí no existe: importa antes en Perfiles el paquete de perfiles de la instalación de origen (su «Exportar»), o crea uno con ese nombre, y vuelve a importarla.`,
        );
      }
      local = igual;
    }
    // Hasta la versión 3 no se decía la luz: lo que traiga en ese campo no se lee.
    if (version >= 4) {
      const luz = validarHorarioLuz(f.luz);
      if (!luz.ok) throw new RecetaInvalida(`En el archivo, el horario de luz de ${donde} no vale: ${luz.detalles[0].motivo}.`);
      if (!mismoHorario(luz.luz, local.luz)) {
        const dicho = (l: HorarioLuz | null) => (l ? textoHorarioLuz(l) : "sin horario de luz");
        luzDistinta.push(`«${nombre.trim()}»: ${dicho(luz.luz)} en el archivo y ${dicho(local.luz)} en tu perfil «${local.nombre}»`);
      }
    }
    const tareas = lista(f, "tareas", donde, MAXIMO_TAREAS_FASE).map((t, j) => {
      const cual = `la tarea ${j + 1} de ${donde}`;
      if (!esObjeto(t)) throw new RecetaInvalida(`En el archivo, ${cual} no vale.`);
      return {
        titulo: textoOpcional(t, "titulo", cual) ?? "",
        tipo: (textoOpcional(t, "tipo", cual) ?? "") as PlantillaTarea["tipo"],
        dia: numeroOpcional(t, "dia", cual) ?? 0,
        repetir_dias: numeroOpcional(t, "repetir_dias", cual) ?? null,
      };
    });
    // Hasta la versión 2 no había clases: se deduce, y lo que traiga en ese campo no se lee.
    let clase = deducirClaseAntigua({ nombre, perfil }, i, tipo);
    if (version >= 3 && f.clase !== undefined && f.clase !== null) {
      if (!esClaseFase(f.clase)) {
        throw new RecetaInvalida(`En el archivo, «clase» de ${donde} tiene que ser una de: ${CLASES_FASE.join(", ")}.`);
      }
      clase = f.clase;
    }
    if (f.fuera !== undefined && f.fuera !== null && typeof f.fuera !== "boolean") {
      throw new RecetaInvalida(`En el archivo, «fuera» de ${donde} tiene que ser verdadero o falso.`);
    }
    const aclimatar_dias = numeroOpcional(f, "aclimatar_dias", donde);
    const aclimatar_cada_h = numeroOpcional(f, "aclimatar_cada_h", donde);
    return {
      nombre,
      clase,
      perfil: local.id,
      dias: numeroOpcional(f, "dias", donde) ?? null,
      tareas,
      ...(f.fuera === true ? { fuera: true } : {}),
      ...(aclimatar_dias ? { aclimatar_dias, ...(aclimatar_cada_h ? { aclimatar_cada_h } : {}) } : {}),
    };
  });

  const transiciones = lista(crudo, "transiciones", "la receta", MAXIMO_FASES * MAXIMO_SALIDAS).map((t, k) => {
    const cual = `la transición ${k + 1}`;
    if (!esObjeto(t)) throw new RecetaInvalida(`En el archivo, ${cual} no vale.`);
    const condicion = textoOpcional(t, "condicion", cual) as TransicionReceta["condicion"];
    let hito: TransicionReceta["hito"] = null;
    if (t.hito !== undefined && t.hito !== null) {
      if (!esObjeto(t.hito)) throw new RecetaInvalida(`En el archivo, el hito de ${cual} no vale.`);
      hito = {
        tipo: (textoOpcional(t.hito, "tipo", `el hito de ${cual}`) ?? null) as NonNullable<TransicionReceta["hito"]>["tipo"],
        marca: textoOpcional(t.hito, "marca", `el hito de ${cual}`) ?? null,
      };
    }
    // El día y el mes de una salida por fecha: que existan lo mira `validarTransiciones`.
    let fecha: TransicionReceta["fecha"];
    if (t.fecha !== undefined && t.fecha !== null) {
      if (!esObjeto(t.fecha)) throw new RecetaInvalida(`En el archivo, la fecha de ${cual} no vale.`);
      fecha = {
        dia: numeroOpcional(t.fecha, "dia", `la fecha de ${cual}`) as number,
        mes: numeroOpcional(t.fecha, "mes", `la fecha de ${cual}`) as number,
      };
    }
    return {
      desde: numeroOpcional(t, "desde", cual) as number,
      a: numeroOpcional(t, "a", cual) as number,
      condicion,
      hito,
      max_vueltas: numeroOpcional(t, "max_vueltas", cual) ?? null,
      nombre: textoOpcional(t, "nombre", cual) ?? "",
      ...(fecha ? { fecha } : {}),
    };
  });

  const insumos = lista(crudo, "insumos", "la receta", MAXIMO_INSUMOS_ARCHIVO).map((x, k) => {
    const cual = `el insumo ${k + 1}`;
    if (!esObjeto(x)) throw new RecetaInvalida(`En el archivo, ${cual} no vale.`);
    const nombre = (textoOpcional(x, "nombre", cual) ?? "").trim().replace(/\s+/g, " ");
    const unidad = (textoOpcional(x, "unidad", cual) ?? "").trim();
    const cantidad = numeroOpcional(x, "cantidad", cual);
    if (!nombre || nombre.length > LONGITUD_INSUMO.nombre || unidad.length > LONGITUD_UNIDAD) {
      throw new RecetaInvalida(`En el archivo, ${cual} no tiene un nombre o una unidad válidos.`);
    }
    if (typeof cantidad !== "number" || cantidad <= 0) {
      throw new RecetaInvalida(`En el archivo, la cantidad de «${nombre}» tiene que ser un número mayor que 0.`);
    }
    return { nombre, unidad, cantidad };
  });

  const nombreEspecie = (textoOpcional(crudo, "especie", "la receta") ?? "").trim();
  const especie = buscarEspecie(
    nombreEspecie,
    catalogoEspecies(db).filter((e) => e.tipo === tipo),
  );

  return {
    datos: {
      nombre: textoOpcional(crudo, "nombre", "la receta") ?? "",
      descripcion: textoOpcional(crudo, "descripcion", "la receta") ?? "",
      tipo,
      especie: especie?.clave ?? null,
      fases,
      // Sin la lista en el archivo, la receta es lineal, como en el formulario.
      transiciones: crudo.transiciones === undefined || crudo.transiciones === null ? undefined : transiciones,
    },
    sinEspecie: nombreEspecie && !especie ? nombreEspecie.slice(0, LONGITUD_ESPECIE.nombre) : null,
    luzDistinta,
    insumos,
  };
}

export interface RecetaImportada {
  receta: Receta;
  /** El nombre con el que venía, si se ha guardado con otro porque ya estaba cogido. */
  renombradaDe: string | null;
  /** Insumos del archivo que no están en el inventario (por nombre y unidad): quedan sin enlazar. */
  sinEnlazar: string[];
  /** La especie que traía y aquí no está: la receta entra sin especie. */
  sinEspecie: string | null;
  /** Fases cuyo perfil tiene aquí otro horario de luz que en el archivo: manda el de aquí. */
  luzDistinta: string[];
}

/**
 * Importa un archivo de receta como receta propia (ver el comentario del módulo). O se
 * guarda la receta entera o nada; el consumo habitual se enlaza después con los insumos que
 * coinciden.
 */
export function importarReceta(texto: string, db: DatabaseSync = dbCompartida()): RecetaImportada {
  const { datos, insumos, sinEspecie, luzDistinta } = leerArchivoReceta(texto, db);
  const original = (datos.nombre ?? "").trim().replace(/\s+/g, " ");
  const ocupados = listarRecetas(db).map((r) => r.nombre);
  const cogido = original !== "" && ocupados.some((n) => n.toLowerCase() === original.toLowerCase());
  const nombre = cogido ? nombreDeCopia(original, ocupados) : original;
  const receta = guardarReceta({ ...datos, nombre }, null, db);

  const enUso = db.prepare("SELECT id, nombre, unidad FROM insumos WHERE retirado_en IS NULL").all() as {
    id: number;
    nombre: string;
    unidad: string;
  }[];
  const enlazados = new Map<number, number>();
  const sinEnlazar: string[] = [];
  for (const i of insumos) {
    const igual = enUso.find((x) => x.nombre.toLowerCase() === i.nombre.toLowerCase() && x.unidad === i.unidad);
    if (igual) enlazados.set(Number(igual.id), (enlazados.get(Number(igual.id)) ?? 0) + i.cantidad);
    else sinEnlazar.push(i.unidad ? `${i.nombre} (${i.unidad})` : i.nombre);
  }
  if (enlazados.size > 0) {
    guardarConsumoDeReceta(
      receta.id,
      [...enlazados].map(([insumo_id, cantidad]) => ({ insumo_id, cantidad })),
      db,
    );
  }
  return { receta, renombradaDe: cogido ? original : null, sinEnlazar, sinEspecie, luzDistinta };
}
