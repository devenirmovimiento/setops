// Las especies propias como archivo JSON, para compartirlas o llevarlas a otra instalación. El
// mismo estilo que las recetas (src/lib/recetas-archivo.ts) y los perfiles
// (src/lib/perfiles-archivo.ts). Una especie con todo lo suyo en un solo archivo, en
// src/lib/especie-completa.ts.
//
// Exportar (`archivoDeEspecies`): `formato`, `version` y, por especie, lo que se escribe en su
// formulario, con el nombre de cada perfil sugerido (el id de uno propio no vale en otra base).
// La versión 2 añade a cada fase sus límites (src/lib/limites-especie.ts): `temperatura_noche`,
// `vpd`, `co2`, `criticos` y `fuente`, todos opcionales; la 3, la luz diaria y las horas de luz (`dli`
// y `horas_luz`); la 4, el agua: la que pide cada fase (`ph`, `ec` y sus críticos, dentro de `criticos`) y que la especie pide agua de pocas sales (`notas.aguaPocasSales`). Un archivo dice ser de la versión más baja que tiene todo lo que lleva: así lo lee
// también una web anterior que lo entienda, y a la que no le dice que se actualice en vez de perder
// los límites sin avisar.
// Lo descarga `GET /especies/especies.json` (todas las propias, o las de `?especie=<número>`,
// que se puede repetir).
//
// Importar (`importarEspecies`): el archivo viene de fuera, así que no se da nada por bueno:
// tamaño, JSON, formato y versión (de la 1 a la 4); después se copian solo los campos conocidos, con su tipo, y
// cada especie pasa por la misma validación que una escrita a mano (`guardarEspecie`). O se
// guardan todas o ninguna. Una que ya está con el mismo contenido se omite; si el nombre está
// cogido por otra distinta (también de serie), entra como «… (copia)».
//
// Los perfiles predefinidos se reconocen por su id y los propios por su nombre. El perfil de una
// especie es solo una sugerencia: si aquí no está, la fase entra sin él y se dice cuál falta.

import type { DatabaseSync } from "node:sqlite";
import { db as dbCompartida } from "./db";
import { MAXIMO_FASES_ESPECIE, type Especie, type NotasEspecie, type Rango } from "./especies";
import {
  EspecieInvalida,
  catalogoEspecies,
  especieConNombre,
  guardarEspecie,
  idDeEspecie,
  listarEspeciesPropias,
  nombreDeCopiaEspecie,
  validarEspecie,
  type DatosEspecie,
} from "./especies-propias";
import { IDEALES_DE_LIMITES, MAGNITUDES_CRITICAS, limitesAColumnas, limitesDeColumnas, pideAgua, tieneLimites, type Critico, type LimitesFase } from "./limites-especie";
import { enTransaccion, listarPerfiles } from "./perfiles";
import { TIPOS_CULTIVO, esTipoCultivo, type TipoCultivo } from "./tipo-cultivo";

/** Marca del formato, para no confundirlo con otro JSON. */
export const FORMATO_ARCHIVO_ESPECIES = "setops-especies";
/** Versión del formato con el agua: el pH y la conductividad por fase, y el agua de pocas sales. Se leen esta y las anteriores; un archivo de otra no se importa. */
export const VERSION_ARCHIVO_ESPECIES = 4;
/** La de los archivos con luz diaria y sin agua. */
export const VERSION_ARCHIVO_ESPECIES_SIN_AGUA = 3;
/** La de los archivos con límites y sin luz diaria. */
export const VERSION_ARCHIVO_ESPECIES_SIN_LUZ = 2;
/** La de los archivos sin límites: la que entiende también una web anterior a ellos. */
export const VERSION_ARCHIVO_ESPECIES_SIN_LIMITES = 1;
export const MAXIMO_ESPECIES_ARCHIVO = 200;
export const TAMANO_MAXIMO_ARCHIVO_ESPECIES = 512 * 1024;
export const NOMBRE_ARCHIVO_ESPECIES = "especies.json";
const RUTA_ARCHIVO_ESPECIES = "/especies/especies.json";

export interface FaseEspecieArchivo extends LimitesFase {
  nombre: string;
  dias: Rango | null;
  temperatura: Rango | null;
  humedad: Rango | null;
  /** Id del perfil sugerido en la instalación de origen, o `null`. */
  perfil: string | null;
  /** Su nombre: con él se busca un perfil propio en la de destino. */
  perfil_nombre: string | null;
}

export interface EspecieArchivo {
  nombre: string;
  cientifico: string;
  tipo: TipoCultivo;
  notas: NotasEspecie;
  fases: FaseEspecieArchivo[];
}

export interface ArchivoEspecies {
  formato: typeof FORMATO_ARCHIVO_ESPECIES;
  version: typeof VERSION_ARCHIVO_ESPECIES | typeof VERSION_ARCHIVO_ESPECIES_SIN_AGUA | typeof VERSION_ARCHIVO_ESPECIES_SIN_LUZ | typeof VERSION_ARCHIVO_ESPECIES_SIN_LIMITES;
  especies: EspecieArchivo[];
}

/** Las versiones que se leen. */
const VERSIONES: readonly unknown[] = [VERSION_ARCHIVO_ESPECIES, VERSION_ARCHIVO_ESPECIES_SIN_AGUA, VERSION_ARCHIVO_ESPECIES_SIN_LUZ, VERSION_ARCHIVO_ESPECIES_SIN_LIMITES];

function versionPara(especies: readonly Especie[]): ArchivoEspecies["version"] {
  if (especies.some((e) => e.notas.aguaPocasSales)) return VERSION_ARCHIVO_ESPECIES;
  const fases = especies.flatMap((e) => e.fases);
  if (fases.some(pideAgua)) return VERSION_ARCHIVO_ESPECIES;
  if (fases.some((f) => f.dli || f.horas_luz)) return VERSION_ARCHIVO_ESPECIES_SIN_AGUA;
  return fases.some(tieneLimites) ? VERSION_ARCHIVO_ESPECIES_SIN_LUZ : VERSION_ARCHIVO_ESPECIES_SIN_LIMITES;
}

export function archivoDeEspecies(especies: readonly Especie[], db: DatabaseSync = dbCompartida()): ArchivoEspecies {
  const perfiles = new Map(listarPerfiles(db).map((p) => [p.id, p.nombre]));
  return {
    formato: FORMATO_ARCHIVO_ESPECIES,
    version: versionPara(especies),
    especies: especies.map((e) => ({
      nombre: e.nombre,
      cientifico: e.cientifico,
      tipo: e.tipo,
      notas: { ...e.notas },
      fases: e.fases.map((f) => ({ ...f, perfil_nombre: f.perfil === null ? null : (perfiles.get(f.perfil) ?? null) })),
    })),
  };
}

/** Enlace de descarga: de todas las propias, o de una por su clave. */
export function rutaDescargaEspecies(clave?: string): string {
  const id = clave === undefined ? null : idDeEspecie(clave);
  return id === null ? RUTA_ARCHIVO_ESPECIES : `${RUTA_ARCHIVO_ESPECIES}?especie=${id}`;
}

/** `GET /especies/especies.json`: las propias pedidas (sin ninguna, todas) como adjunto, o 404. */
export function respuestaArchivoEspecies(pedidas: string[], db: DatabaseSync = dbCompartida()): Response {
  const propias = listarEspeciesPropias(db);
  const claves = new Set(pedidas.map((p) => `propia-${p}`));
  const elegidas = pedidas.length === 0 ? propias : propias.filter((e) => claves.has(e.clave));
  if (elegidas.length === 0 || (pedidas.length > 0 && elegidas.length !== claves.size)) {
    const mensaje = pedidas.length === 0 ? "No hay especies propias que exportar." : "Alguna de esas especies no existe.";
    return Response.json({ error: "no_encontrada", mensaje }, { status: 404, headers: { "Cache-Control": "no-store" } });
  }
  return new Response(`${JSON.stringify(archivoDeEspecies(elegidas, db), null, 2)}\n`, {
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Content-Disposition": `attachment; filename="${NOMBRE_ARCHIVO_ESPECIES}"`,
      "Cache-Control": "no-store",
    },
  });
}

// ------------------------------------------------------------------ lectura

type Objeto = Record<string, unknown>;
const esObjeto = (v: unknown): v is Objeto => typeof v === "object" && v !== null && !Array.isArray(v);

function texto(o: Objeto, campo: string, donde: string): string {
  const v = o[campo];
  if (v === undefined || v === null) return "";
  if (typeof v !== "string") throw new EspecieInvalida(`En el archivo, «${campo}» de ${donde} tiene que ser un texto.`);
  return v;
}

function rango(o: Objeto, campo: string, donde: string): Rango | null {
  const v = o[campo];
  if (v === undefined || v === null) return null;
  if (!esObjeto(v) || typeof v.min !== "number" || typeof v.max !== "number") {
    throw new EspecieInvalida(`En el archivo, «${campo}» de ${donde} tiene que llevar un mínimo y un máximo.`);
  }
  return { min: v.min, max: v.max };
}

/** Sí, no o nada (que es no); otra cosa no vale. */
function casilla(o: Objeto, campo: string, donde: string): boolean {
  const v = o[campo];
  if (v === undefined || v === null) return false;
  if (typeof v !== "boolean") throw new EspecieInvalida(`En el archivo, «${campo}» de ${donde} tiene que ser verdadero o falso.`);
  return v;
}

/** Un número o nada; otra cosa no vale. */
function cifra(o: Objeto, campo: string, donde: string): number | null {
  const v = o[campo];
  if (v === undefined || v === null) return null;
  if (typeof v !== "number") throw new EspecieInvalida(`En el archivo, «${campo}» de ${donde} tiene que ser un número.`);
  return v;
}

/** Los límites de una fase del archivo; uno de la versión 1 no trae ninguno. */
function limites(f: Objeto, cual: string): LimitesFase {
  const leidos: LimitesFase = {};
  for (const i of IDEALES_DE_LIMITES) {
    const r = rango(f, i.campo, cual);
    if (r) leidos[i.campo] = r;
  }
  const criticos = f.criticos ?? {};
  if (!esObjeto(criticos)) throw new EspecieInvalida(`En el archivo, «criticos» de ${cual} no vale.`);
  for (const m of MAGNITUDES_CRITICAS) {
    const c = criticos[m];
    if (c === undefined || c === null) continue;
    const suyo = `el límite crítico de ${m} de ${cual}`;
    if (!esObjeto(c)) throw new EspecieInvalida(`En el archivo, ${suyo} no vale.`);
    const leido: Critico = { min: cifra(c, "min", suyo), max: cifra(c, "max", suyo), aguante_min: cifra(c, "aguante_min", suyo) };
    leidos.criticos = { ...leidos.criticos, [m]: leido };
  }
  const fuente = texto(f, "fuente", cual);
  // Lo mismo que al leerlos de la base: sin las claves de lo que no hay.
  return limitesDeColumnas(limitesAColumnas(leidos), fuente);
}

interface EspecieLeida {
  datos: DatosEspecie;
  /** Nombres de los perfiles sugeridos que aquí no existen. */
  sinPerfil: string[];
}

/** Lee el texto de un archivo de especies. No guarda nada. Lanza `EspecieInvalida` con un mensaje para la persona. */
export function leerArchivoEspecies(contenido: string, db: DatabaseSync = dbCompartida()): EspecieLeida[] {
  if (Buffer.byteLength(contenido, "utf8") > TAMANO_MAXIMO_ARCHIVO_ESPECIES) {
    throw new EspecieInvalida(`El archivo es demasiado grande: como mucho, ${TAMANO_MAXIMO_ARCHIVO_ESPECIES / 1024} KB.`);
  }
  let crudo: unknown;
  try {
    crudo = JSON.parse(contenido.replace(/^\uFEFF/, ""));
  } catch {
    throw new EspecieInvalida("El archivo no es un JSON válido: ¿es el especies.json descargado de SetOps?");
  }
  if (!esObjeto(crudo) || crudo.formato !== FORMATO_ARCHIVO_ESPECIES) {
    throw new EspecieInvalida("El archivo no es de especies de SetOps: usa el que da «Descargar» en una especie tuya.");
  }
  if (!VERSIONES.includes(crudo.version)) {
    throw new EspecieInvalida(`El archivo es de otra versión del formato y esta web lee hasta la ${VERSION_ARCHIVO_ESPECIES}: actualiza la web o descárgalo de nuevo.`);
  }
  if (!Array.isArray(crudo.especies) || crudo.especies.length === 0) throw new EspecieInvalida("El archivo no trae ninguna especie.");
  if (crudo.especies.length > MAXIMO_ESPECIES_ARCHIVO) {
    throw new EspecieInvalida(`El archivo trae demasiadas especies (como mucho ${MAXIMO_ESPECIES_ARCHIVO}).`);
  }
  const perfiles = listarPerfiles(db);
  return crudo.especies.map((e: unknown, i): EspecieLeida => {
    if (!esObjeto(e)) throw new EspecieInvalida(`En el archivo, la especie ${i + 1} no vale.`);
    const nombre = texto(e, "nombre", `la especie ${i + 1}`);
    const donde = nombre.trim() ? `«${nombre.trim().slice(0, 80)}»` : `la especie ${i + 1}`;
    if (!esTipoCultivo(e.tipo)) throw new EspecieInvalida(`En el archivo, «tipo» de ${donde} tiene que ser uno de: ${TIPOS_CULTIVO.join(", ")}.`);
    const notas = e.notas ?? {};
    if (!esObjeto(notas)) throw new EspecieInvalida(`En el archivo, las notas de ${donde} no valen.`);
    const fases = e.fases ?? [];
    if (!Array.isArray(fases) || fases.length > MAXIMO_FASES_ESPECIE) {
      throw new EspecieInvalida(`En el archivo, «fases» de ${donde} tiene que ser una lista de ${MAXIMO_FASES_ESPECIE} como mucho.`);
    }
    const sinPerfil: string[] = [];
    const datos: DatosEspecie = {
      nombre,
      cientifico: texto(e, "cientifico", donde),
      tipo: e.tipo,
      notas: {
        dificultad: (texto(notas, "dificultad", donde) || null) as NotasEspecie["dificultad"],
        co2Alto: texto(notas, "co2Alto", donde),
        luz: texto(notas, "luz", donde),
        otras: texto(notas, "otras", donde),
        // Un archivo anterior a la versión 4 no la trae: entra sin pedirla.
        ...(casilla(notas, "aguaPocasSales", donde) ? { aguaPocasSales: true } : {}),
      },
      fases: fases.map((f: unknown, j) => {
        const cual = `la fase ${j + 1} de ${donde}`;
        if (!esObjeto(f)) throw new EspecieInvalida(`En el archivo, ${cual} no vale.`);
        const id = texto(f, "perfil", cual);
        const suNombre = texto(f, "perfil_nombre", cual).trim();
        const perfil =
          perfiles.find((p) => !p.propio && p.id === id) ??
          perfiles.find((p) => p.propio && suNombre !== "" && p.nombre.toLowerCase() === suNombre.toLowerCase());
        if (id && !perfil) sinPerfil.push(suNombre || id);
        return {
          nombre: texto(f, "nombre", cual),
          dias: rango(f, "dias", cual),
          temperatura: rango(f, "temperatura", cual),
          humedad: rango(f, "humedad", cual),
          perfil: perfil?.id ?? null,
          ...limites(f, cual),
        };
      }),
    };
    return { datos, sinPerfil };
  });
}

export interface ImportacionEspecies {
  /** Las creadas; `de`, el nombre con el que venía si ha entrado como copia. */
  creadas: { especie: Especie; de: string | null }[];
  /** Nombres de las que ya estaban, iguales. */
  omitidas: string[];
  /** Perfiles sugeridos que aquí no existen: sus fases entran sin perfil. */
  sinPerfil: string[];
}

/** Lo que cuenta para decir que dos especies son la misma, sin el nombre. */
export function contenidoEspecie(e: DatosEspecie): string {
  const n = e.notas ?? {};
  return JSON.stringify([
    e.cientifico ?? "",
    e.tipo,
    [n.dificultad ?? null, n.co2Alto ?? "", n.luz ?? "", n.otras ?? "", n.aguaPocasSales === true],
    (e.fases ?? []).map((f) => [f.nombre, f.perfil, ...[f.dias, f.temperatura, f.humedad].map((r) => r && [r.min, r.max]), limitesAColumnas(f), f.fuente ?? ""]),
  ]);
}

/** Importa un archivo de especies como propias (ver el comentario del módulo): todas o ninguna. */
export function importarEspecies(textoArchivo: string, db: DatabaseSync = dbCompartida()): ImportacionEspecies {
  const leidas = leerArchivoEspecies(textoArchivo, db);
  return enTransaccion(db, () => {
    const r: ImportacionEspecies = { creadas: [], omitidas: [], sinPerfil: [] };
    for (const { datos, sinPerfil } of leidas) {
      const limpia = validarEspecie(datos, db);
      const tocaya = especieConNombre(limpia.nombre, db);
      if (tocaya?.propia && contenidoEspecie(tocaya) === contenidoEspecie(limpia)) {
        r.omitidas.push(tocaya.nombre);
        continue;
      }
      const nombre = tocaya
        ? nombreDeCopiaEspecie(
            limpia.nombre,
            catalogoEspecies(db).map((e) => e.nombre),
          )
        : limpia.nombre;
      r.creadas.push({ especie: guardarEspecie({ ...limpia, nombre }, null, db), de: tocaya ? limpia.nombre : null });
      r.sinPerfil.push(...sinPerfil);
    }
    return { ...r, sinPerfil: [...new Set(r.sinPerfil)] };
  });
}
