// Un paquete de perfiles de consignas como archivo JSON, para sacar los perfiles propios de
// una instalación y traerlos a otra. Es lo que hay que llevar antes de importar una receta
// que usa un perfil propio (src/lib/recetas-archivo.ts los busca por su nombre).
//
// Exportar (`archivoDePerfiles`): `formato`, `version`, la fecha y, por perfil, nombre,
// descripción, consignas, variante de noche (con sus tramos de más), horario de luz y su brillo, brillo de cada tipo de luz y umbral de riego. Sin ids: no valen en otra base. Lo descarga
// `GET /perfiles/perfiles.json` (todos los propios, o los de `?perfil=<número>`, que se
// puede repetir).
//
// Importar: el archivo viene de fuera, así que no se da nada por bueno. Primero el tamaño
// (`TAMANO_MAXIMO_ARCHIVO_PERFILES`), luego que sea JSON, de este formato y de esta versión;
// después se copian solo los campos conocidos y cada perfil pasa por lo mismo que uno escrito
// a mano (`validarPerfil`, `validarVarianteNoche` y los largos del nombre y la descripción).
// Si uno no vale, no vale el archivo, y se dice cuál y por qué (`leerArchivoPerfiles`).
//
// Antes de guardar se enseña qué pasará con cada uno (`planDeImportacion`):
// - `nuevo`: no hay ninguno propio con ese nombre; se crea.
// - `igual`: ya hay uno con ese nombre (o una copia suya de una importación anterior) y los
//   mismos valores; se omite.
// - `choque`: hay uno con ese nombre y otros valores; a elegir, se guarda como «… (copia)»
//   (por defecto) o sustituye al que hay, que conserva su id: las recetas y los cultivos que
//   lo usan pasan a usar los valores nuevos.
// - `predefinido`: se llama como un predefinido, que no se cambia; entra como «… (copia)».
// Los nombres se comparan sin distinguir mayúsculas. `importarPerfiles` vuelve a leer y a
// planificar con lo que hay en ese momento y guarda todo en una transacción: o todos o ninguno.

import type { DatabaseSync } from "node:sqlite";
import type { DetalleError } from "./api-estacion/tipos";
import { CAMPOS, GRUPOS_PERFIL, mensajeDeDetalle, type ConsignasPerfil } from "./consignas-formulario";
import { validarBrilloLuz } from "./brillo-luz";
import { db as dbCompartida } from "./db";
import { mismoHorario, validarHorarioLuz, type HorarioLuz } from "./horario-luz";
import {
  LONGITUD_MAXIMA_DESCRIPCION,
  LONGITUD_MAXIMA_NOMBRE,
  PERFILES_PREDEFINIDOS,
  PerfilInvalido,
  actualizarPerfil,
  crearPerfil,
  enTransaccion,
  entradaDeTramos,
  idPropioDe,
  listarPerfilesPropios,
  maximaHumedad,
  maximaTemperatura,
  modoVpd,
  vpdDePerfil,
  nombreDeCopiaPerfil,
  validarPerfil,
  validarVarianteNoche,
  type EntradaTramo,
  type Perfil,
  type VarianteNoche,
} from "./perfiles";
import { mismasLuces, validarLucesPerfil, type LucesPerfil } from "./luces-perfil";
import { mismaFranja, validarFranjaAgua, type FranjaAgua } from "./franja-agua";
import { validarUmbralRiego } from "./umbral-riego";

/** Marca del formato, para no confundirlo con otro JSON (p. ej. el de una receta). */
export const FORMATO_ARCHIVO_PERFILES = "setops-perfiles";
/**
 * Versión del formato con la que se exporta. La 2 añadió `luz` (src/lib/horario-luz.ts); la 3,
 * `riego_umbral_pct` (src/lib/umbral-riego.ts); la 4, `agua` (src/lib/franja-agua.ts); la 5, `luces`
 * (src/lib/luces-perfil.ts), y la 6, `luz_brillo_pct` (src/lib/brillo-luz.ts); las anteriores se siguen leyendo, y sus perfiles
 * entran sin lo que no traían. La 7 añadió `noche.tramos` (los tramos de más del día, src/lib/tramos.ts):
 * solo se exporta con ella si algún perfil los lleva, para que una web anterior siga leyendo los
 * paquetes que no los usan (`VERSION_ARCHIVO_SIN_TRAMOS`). Uno de otra versión no se importa.
 */
export const VERSION_ARCHIVO_PERFILES = 7;
/** La versión con la que sale un paquete en el que ningún perfil lleva tramos de más. */
export const VERSION_ARCHIVO_SIN_TRAMOS = 6;
/** Versiones del formato que esta web sabe leer. */
export const VERSIONES_LEIDAS_PERFILES: readonly number[] = [1, 2, 3, 4, 5, 6, 7];
/** Perfiles que caben en un paquete. */
export const MAXIMO_PERFILES_ARCHIVO = 200;
/** Tamaño máximo del archivo: un perfil con su noche ocupa menos de 1 KB. */
export const TAMANO_MAXIMO_ARCHIVO_PERFILES = 256 * 1024;
/** Nombre del archivo descargado. */
export const NOMBRE_ARCHIVO_PERFILES = "perfiles.json";
/** La ruta de descarga del paquete. */
export const RUTA_ARCHIVO_PERFILES = "/perfiles/perfiles.json";

export interface PerfilArchivo {
  nombre: string;
  descripcion: string;
  consignas: ConsignasPerfil;
  /** `null`: sin variante de noche. Las horas, en minutos desde la medianoche. */
  noche: VarianteNoche | null;
  /** `null`: no toca la luz. Si no, `"apagada"` o las horas, en minutos desde la medianoche. */
  luz: HorarioLuz | null;
  /** `null`: no toca el brillo de la luz común. Si no, en %. */
  luz_brillo_pct: number | null;
  /** `null`: no toca el riego. */
  riego_umbral_pct: number | null;
  /** `null`: sin franja de pH ni de EC. La EC, en µS/cm. */
  agua: FranjaAgua | null;
  /** `null`: no distingue las luces por su color. Si no, el brillo de cada tipo, en %. */
  luces: LucesPerfil | null;
}

export interface ArchivoPerfiles {
  formato: typeof FORMATO_ARCHIVO_PERFILES;
  version: typeof VERSION_ARCHIVO_PERFILES | typeof VERSION_ARCHIVO_SIN_TRAMOS;
  /** Cuándo se exportó (ISO 8601, UTC). Informativa: al importar no se lee. */
  exportado_en: string;
  perfiles: PerfilArchivo[];
}

/** `regular` solo sale en el archivo si el lazo está apagado. */
function lazo(g: { regular?: boolean }): { regular?: false } {
  return g.regular === false ? { regular: false } : {};
}

function copiaConsignas(c: ConsignasPerfil): ConsignasPerfil {
  return {
    humedad: {
      objetivo_pct: c.humedad.objetivo_pct,
      banda_pct: c.humedad.banda_pct,
      ...maximaHumedad(c.humedad.maxima_pct),
      ...modoVpd(vpdDePerfil(c)),
      ...lazo(c.humedad),
    },
    co2: { maximo_ppm: c.co2.maximo_ppm, ...lazo(c.co2) },
    temperatura: {
      objetivo_c: c.temperatura.objetivo_c,
      banda_c: c.temperatura.banda_c,
      ...maximaTemperatura(c.temperatura.maxima_c),
      ...lazo(c.temperatura),
    },
    renovacion: { periodo_s: c.renovacion.periodo_s, duracion_s: c.renovacion.duracion_s, ...lazo(c.renovacion) },
  };
}

function perfilDeArchivo(p: Pick<Perfil, "nombre" | "descripcion" | "consignas" | "noche" | "luz" | "luz_brillo_pct" | "riego_umbral_pct" | "agua" | "luces">): PerfilArchivo {
  return {
    nombre: p.nombre,
    descripcion: p.descripcion,
    consignas: copiaConsignas(p.consignas),
    noche: p.noche
      ? {
          activa: p.noche.activa,
          dia_desde_min: p.noche.dia_desde_min,
          noche_desde_min: p.noche.noche_desde_min,
          consignas: copiaConsignas(p.noche.consignas),
          ...(p.noche.activa && p.noche.tramos && p.noche.tramos.length > 0
            ? { tramos: p.noche.tramos.map((t) => ({ desde_min: t.desde_min, consignas: copiaConsignas(t.consignas) })) }
            : {}),
        }
      : null,
    luz: p.luz,
    luz_brillo_pct: p.luz_brillo_pct ?? null,
    riego_umbral_pct: p.riego_umbral_pct ?? null,
    agua: p.agua ?? null,
    luces: p.luces ?? null,
  };
}

/** Unos perfiles como paquete: sin ids, solo lo que hace falta para volver a crearlos. */
export function archivoDePerfiles(perfiles: Perfil[], ahora: Date = new Date()): ArchivoPerfiles {
  return {
    formato: FORMATO_ARCHIVO_PERFILES,
    version: perfiles.some((p) => p.noche?.activa && (p.noche.tramos?.length ?? 0) > 0) ? VERSION_ARCHIVO_PERFILES : VERSION_ARCHIVO_SIN_TRAMOS,
    exportado_en: ahora.toISOString(),
    perfiles: perfiles.map(perfilDeArchivo),
  };
}

/** Enlace de descarga: de todos los propios, o de los de esos ids (`propio:<n>` o el número). */
export function rutaDescargaPerfiles(ids?: (string | number)[]): string {
  if (!ids || ids.length === 0) return RUTA_ARCHIVO_PERFILES;
  const numeros = ids.map((id) => (typeof id === "number" ? id : (idPropioDe(id) ?? id)));
  return `${RUTA_ARCHIVO_PERFILES}?${numeros.map((n) => `perfil=${encodeURIComponent(String(n))}`).join("&")}`;
}

function errorJson(estado: number, error: string, mensaje: string): Response {
  return Response.json({ error, mensaje }, { status: estado, headers: { "Cache-Control": "no-store" } });
}

/**
 * `GET /perfiles/perfiles.json`: los perfiles propios como adjunto JSON. Con `pedidos` (los
 * `?perfil=` de la URL), solo esos; si alguno no es un propio que exista, 404 y ningún archivo
 * a medias. Sin propios que exportar, 404.
 */
export function respuestaArchivoPerfiles(pedidos: string[], db: DatabaseSync = dbCompartida(), ahora: Date = new Date()): Response {
  const propios = listarPerfilesPropios(db);
  let elegidos = propios;
  if (pedidos.length > 0) {
    const numeros = new Set<number>();
    for (const p of pedidos) {
      if (!/^\d{1,15}$/.test(p)) return errorJson(404, "no_encontrado", "Ese perfil no existe.");
      numeros.add(Number(p));
    }
    elegidos = propios.filter((p) => numeros.has(idPropioDe(p.id)!));
    if (elegidos.length !== numeros.size) return errorJson(404, "no_encontrado", "Alguno de esos perfiles ya no existe.");
  }
  if (elegidos.length === 0) return errorJson(404, "sin_perfiles", "No hay perfiles propios que exportar.");
  return new Response(`${JSON.stringify(archivoDePerfiles(elegidos, ahora), null, 2)}\n`, {
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Content-Disposition": `attachment; filename="${NOMBRE_ARCHIVO_PERFILES}"`,
      "Cache-Control": "no-store",
    },
  });
}

// ------------------------------------------------------------------ lectura

/** Los campos que un archivo puede traer a `null`: los máximos. */
const OPCIONALES: ReadonlySet<string> = new Set(CAMPOS.filter((c) => c.opcional).map((c) => c.ruta));

type Objeto = Record<string, unknown>;
const esObjeto = (v: unknown): v is Objeto => typeof v === "object" && v !== null && !Array.isArray(v);
const minusculas = (s: string) => s.toLocaleLowerCase("es");

/** «El perfil 2 («Gírgola fresca»)», para decir cuál falla. */
function cual(i: number, nombre: string): string {
  return nombre ? `el perfil ${i + 1} («${nombre}»)` : `el perfil ${i + 1}`;
}

/** Los motivos de un perfil que no valida, en una frase. */
function motivos(detalles: DetalleError[]): string {
  return detalles.map(mensajeDeDetalle).join("; ");
}

/**
 * Solo los grupos de un perfil y, de cada uno, lo que traiga: un archivo con un grupo de más
 * (los tiempos máximos, que son de la caja) no vale, y lo dice `validarPerfil`.
 */
function consignasCrudas(v: unknown, donde: string): unknown {
  if (!esObjeto(v)) throw new PerfilInvalido(`En el archivo, a ${donde} le faltan las consignas.`);
  for (const grupo of GRUPOS_PERFIL) {
    if (!esObjeto(v[grupo])) throw new PerfilInvalido(`En el archivo, a ${donde} le falta el grupo «${grupo}» de las consignas.`);
    for (const [campo, valor] of Object.entries(v[grupo])) {
      if (campo === "regular") {
        if (typeof valor === "boolean") continue;
        throw new PerfilInvalido(`En el archivo, «${grupo}.regular» de ${donde} tiene que ser verdadero o falso.`);
      }
      // El modo de la humedad es un texto; si vale, lo dice `validarPerfil`.
      if (grupo === "humedad" && campo === "modo" && typeof valor === "string") continue;
      // «Sin máximo» también se puede decir en el archivo.
      if (valor === null && OPCIONALES.has(`${grupo}.${campo}`)) continue;
      if (typeof valor !== "number" || !Number.isFinite(valor)) {
        throw new PerfilInvalido(`En el archivo, «${grupo}.${campo}» de ${donde} tiene que ser un número.`);
      }
    }
  }
  return v;
}

/** Los tramos de más de la noche de un perfil del archivo, con la forma comprobada; si valen, lo dice `validarVarianteNoche`. */
function tramosCrudos(v: unknown, donde: string): EntradaTramo[] {
  if (v === undefined || v === null) return [];
  if (!Array.isArray(v)) throw new PerfilInvalido(`En el archivo, «noche.tramos» de ${donde} tiene que ser una lista.`);
  return v.map((t, i) => {
    if (!esObjeto(t) || typeof t.desde_min !== "number") {
      throw new PerfilInvalido(`En el archivo, el tramo ${i + 1} de ${donde} tiene que llevar «desde_min», un número de minutos.`);
    }
    return { desde: t.desde_min, consignas: consignasCrudas(t.consignas, `el tramo ${i + 1} de ${donde}`) };
  });
}

function leerPerfil(crudo: unknown, i: number, version: number): PerfilArchivo {
  if (!esObjeto(crudo)) throw new PerfilInvalido(`En el archivo, el perfil ${i + 1} no vale.`);
  if (typeof crudo.nombre !== "string") throw new PerfilInvalido(`En el archivo, el perfil ${i + 1} no tiene nombre.`);
  const nombre = crudo.nombre.trim().replace(/\s+/g, " ");
  if (!nombre) throw new PerfilInvalido(`En el archivo, el perfil ${i + 1} no tiene nombre.`);
  const donde = cual(i, nombre.slice(0, LONGITUD_MAXIMA_NOMBRE));
  if (nombre.length > LONGITUD_MAXIMA_NOMBRE) {
    throw new PerfilInvalido(`En el archivo, el nombre de ${donde} pasa de ${LONGITUD_MAXIMA_NOMBRE} caracteres.`);
  }
  if (crudo.descripcion !== undefined && crudo.descripcion !== null && typeof crudo.descripcion !== "string") {
    throw new PerfilInvalido(`En el archivo, la descripción de ${donde} tiene que ser un texto.`);
  }
  const descripcion = (crudo.descripcion ?? "").trim();
  if (descripcion.length > LONGITUD_MAXIMA_DESCRIPCION) {
    throw new PerfilInvalido(`En el archivo, la descripción de ${donde} pasa de ${LONGITUD_MAXIMA_DESCRIPCION} caracteres.`);
  }

  const dia = validarPerfil(consignasCrudas(crudo.consignas, donde));
  if (!dia.ok) throw new PerfilInvalido(`En el archivo, ${donde} tiene valores que no valen: ${motivos(dia.detalles)}.`, dia.detalles);

  let noche: VarianteNoche | null = null;
  if (crudo.noche !== undefined && crudo.noche !== null) {
    const n = crudo.noche;
    if (!esObjeto(n)) throw new PerfilInvalido(`En el archivo, la variante de noche de ${donde} no vale.`);
    if (n.activa !== undefined && typeof n.activa !== "boolean") {
      throw new PerfilInvalido(`En el archivo, «noche.activa» de ${donde} tiene que ser verdadero o falso.`);
    }
    for (const hora of ["dia_desde_min", "noche_desde_min"] as const) {
      if (typeof n[hora] !== "number") throw new PerfilInvalido(`En el archivo, «noche.${hora}» de ${donde} tiene que ser un número de minutos.`);
    }
    // Una noche desactivada también tiene que valer: en un archivo no hay formulario a medias.
    const r = validarVarianteNoche({
      activa: n.activa === true,
      dia_desde: n.dia_desde_min as number,
      noche_desde: n.noche_desde_min as number,
      consignas: consignasCrudas(n.consignas, `la noche de ${donde}`),
      // La versión 7 añadió los tramos de más: en una anterior, lo que traiga ese campo no se lee.
      tramos: version >= 7 ? tramosCrudos(n.tramos, donde) : [],
    });
    if (!r.ok) throw new PerfilInvalido(`En el archivo, ${donde} tiene valores que no valen: ${motivos(r.detalles)}.`, r.detalles);
    noche = r.noche;
  }
  // La versión 1 no tenía luz: lo que traiga en ese campo no se lee.
  const luz = validarHorarioLuz(version >= 2 ? crudo.luz : null);
  if (!luz.ok) throw new PerfilInvalido(`En el archivo, ${donde} tiene valores que no valen: ${motivos(luz.detalles)}.`, luz.detalles);
  const riego = validarUmbralRiego(version >= 3 ? crudo.riego_umbral_pct : null);
  if (!riego.ok) throw new PerfilInvalido(`En el archivo, ${donde} tiene valores que no valen: ${motivos(riego.detalles)}.`, riego.detalles);
  const agua = validarFranjaAgua(version >= 4 ? crudo.agua : null);
  if (!agua.ok) throw new PerfilInvalido(`En el archivo, ${donde} tiene valores que no valen: ${motivos(agua.detalles)}.`, agua.detalles);
  const luces = validarLucesPerfil(version >= 5 ? crudo.luces : null, luz.luz);
  if (!luces.ok) throw new PerfilInvalido(`En el archivo, ${donde} tiene valores que no valen: ${motivos(luces.detalles)}.`, luces.detalles);
  const brillo = validarBrilloLuz(version >= 6 ? crudo.luz_brillo_pct : null, luz.luz);
  if (!brillo.ok) throw new PerfilInvalido(`En el archivo, ${donde} tiene valores que no valen: ${motivos(brillo.detalles)}.`, brillo.detalles);
  return { nombre, descripcion, consignas: dia.consignas, noche, luz: luz.luz, luz_brillo_pct: brillo.brillo, riego_umbral_pct: riego.umbral, agua: agua.franja, luces: luces.luces };
}

/**
 * Lee el texto de un paquete de perfiles: tamaño, JSON, formato, versión y cada perfil
 * validado como uno escrito a mano. No mira la base ni guarda nada. Lanza `PerfilInvalido`
 * con un mensaje para la persona que dice qué perfil falla y por qué.
 */
export function leerArchivoPerfiles(texto: string): PerfilArchivo[] {
  if (Buffer.byteLength(texto, "utf8") > TAMANO_MAXIMO_ARCHIVO_PERFILES) {
    throw new PerfilInvalido(`El archivo es demasiado grande: un paquete de perfiles ocupa como mucho ${TAMANO_MAXIMO_ARCHIVO_PERFILES / 1024} KB.`);
  }
  let crudo: unknown;
  try {
    crudo = JSON.parse(texto.replace(/^\uFEFF/, ""));
  } catch {
    throw new PerfilInvalido("El archivo no es un JSON válido: ¿es el perfiles.json descargado de SetOps?");
  }
  if (!esObjeto(crudo) || crudo.formato !== FORMATO_ARCHIVO_PERFILES) {
    throw new PerfilInvalido(
      esObjeto(crudo) && crudo.formato === "setops-receta"
        ? "El archivo es una receta, no un paquete de perfiles: impórtala en «Especies y recetas»."
        : esObjeto(crudo) && crudo.formato === "setops-especie"
          ? "El archivo es una especie completa, que ya trae sus perfiles: impórtala en «Especies y recetas», en «Importar especies»."
          : "El archivo no es un paquete de perfiles de SetOps: usa el que da «Exportar» en Perfiles.",
    );
  }
  const { version } = crudo;
  if (typeof version !== "number" || !VERSIONES_LEIDAS_PERFILES.includes(version)) {
    throw new PerfilInvalido(
      `El archivo es de otra versión del formato (${typeof version === "number" ? version : "sin versión"}) y esta web solo lee hasta la ${VERSION_ARCHIVO_PERFILES}: actualiza la web o expórtalo de nuevo.`,
    );
  }
  if (!Array.isArray(crudo.perfiles)) throw new PerfilInvalido("En el archivo, «perfiles» tiene que ser una lista.");
  if (crudo.perfiles.length === 0) throw new PerfilInvalido("El archivo no trae ningún perfil.");
  if (crudo.perfiles.length > MAXIMO_PERFILES_ARCHIVO) {
    throw new PerfilInvalido(`El archivo trae demasiados perfiles (como mucho ${MAXIMO_PERFILES_ARCHIVO}).`);
  }
  const perfiles = crudo.perfiles.map((p, i) => leerPerfil(p, i, version));
  const vistos = new Map<string, number>();
  perfiles.forEach((p, i) => {
    const antes = vistos.get(minusculas(p.nombre));
    if (antes !== undefined) {
      throw new PerfilInvalido(`En el archivo, los perfiles ${antes + 1} y ${i + 1} se llaman igual («${p.nombre}»): cada uno necesita su nombre.`);
    }
    vistos.set(minusculas(p.nombre), i);
  });
  return perfiles;
}

// ------------------------------------------------------------------ plan e importación

export type SituacionPerfil = "nuevo" | "igual" | "choque" | "predefinido";
/** Qué hacer con un perfil cuyo nombre ya usa otro propio con otros valores. */
export type DecisionChoque = "copia" | "sustituir";

export interface PerfilPlaneado {
  perfil: PerfilArchivo;
  situacion: SituacionPerfil;
  /** `igual`: el propio de aquí que ya tiene esos valores. `choque`: el que se llama igual. */
  existente: { id: string; nombre: string } | null;
  /** `choque` y `predefinido`: el nombre con el que entraría como copia. */
  nombreCopia: string | null;
}

function mismasConsignas(a: ConsignasPerfil, b: ConsignasPerfil): boolean {
  return JSON.stringify(copiaConsignas(a)) === JSON.stringify(copiaConsignas(b));
}

/** ¿Llevan los mismos tramos de más? Solo cuentan con la noche activa. */
function mismosTramos(a: VarianteNoche, b: VarianteNoche): boolean {
  const de = (n: VarianteNoche) => (n.activa ? (n.tramos ?? []) : []);
  const [ta, tb] = [de(a), de(b)];
  return ta.length === tb.length && ta.every((t, i) => t.desde_min === tb[i].desde_min && mismasConsignas(t.consignas, tb[i].consignas));
}

/** ¿Tienen los mismos valores, la misma noche, la misma luz, el mismo riego, la misma franja del agua y la misma descripción? El nombre no cuenta. */
function mismoContenido(a: PerfilArchivo, b: Pick<Perfil, "descripcion" | "consignas" | "noche" | "luz" | "luz_brillo_pct" | "riego_umbral_pct" | "agua" | "luces">): boolean {
  if (a.descripcion !== b.descripcion.trim() || !mismasConsignas(a.consignas, b.consignas) || !mismoHorario(a.luz, b.luz)) return false;
  if (a.luz_brillo_pct !== (b.luz_brillo_pct ?? null)) return false;
  if (a.riego_umbral_pct !== (b.riego_umbral_pct ?? null) || !mismaFranja(a.agua, b.agua) || !mismasLuces(a.luces, b.luces)) return false;
  if (a.noche === null || b.noche === null) return a.noche === b.noche;
  return (
    a.noche.activa === b.noche.activa &&
    a.noche.dia_desde_min === b.noche.dia_desde_min &&
    a.noche.noche_desde_min === b.noche.noche_desde_min &&
    mismasConsignas(a.noche.consignas, b.noche.consignas) &&
    mismosTramos(a.noche, b.noche)
  );
}

/**
 * Qué pasaría con cada perfil leído si se importara ahora (ver el comentario del módulo). Los
 * nombres de copia no se repiten entre sí ni pisan a los nuevos del mismo paquete.
 */
export function planDeImportacion(perfiles: PerfilArchivo[], db: DatabaseSync = dbCompartida()): PerfilPlaneado[] {
  const propios = listarPerfilesPropios(db);
  const porNombre = new Map(propios.map((p) => [minusculas(p.nombre), p]));
  const predefinidos = new Set(PERFILES_PREDEFINIDOS.map((p) => minusculas(p.nombre)));
  // Nombres que ya no están libres: los de aquí y los que trae el paquete.
  const ocupados = [...PERFILES_PREDEFINIDOS.map((p) => p.nombre), ...propios.map((p) => p.nombre), ...perfiles.map((p) => p.nombre)];

  /** Una copia de una importación anterior («… (copia)», «… (copia 2)»…) con este contenido. */
  const copiaIgual = (perfil: PerfilArchivo): Perfil | null => {
    const libres: string[] = [];
    for (;;) {
      const candidato = porNombre.get(minusculas(nombreDeCopiaPerfil(perfil.nombre, libres)));
      if (!candidato) return null;
      if (mismoContenido(perfil, candidato)) return candidato;
      libres.push(candidato.nombre);
    }
  };

  return perfiles.map((perfil): PerfilPlaneado => {
    const clave = minusculas(perfil.nombre);
    const tocayo = porNombre.get(clave);
    const esPredefinido = predefinidos.has(clave);
    if (tocayo && mismoContenido(perfil, tocayo)) {
      return { perfil, situacion: "igual", existente: { id: tocayo.id, nombre: tocayo.nombre }, nombreCopia: null };
    }
    if (!tocayo && !esPredefinido) return { perfil, situacion: "nuevo", existente: null, nombreCopia: null };
    const copia = copiaIgual(perfil);
    if (copia) return { perfil, situacion: "igual", existente: { id: copia.id, nombre: copia.nombre }, nombreCopia: null };
    const nombreCopia = nombreDeCopiaPerfil(perfil.nombre, ocupados);
    ocupados.push(nombreCopia);
    return tocayo
      ? { perfil, situacion: "choque", existente: { id: tocayo.id, nombre: tocayo.nombre }, nombreCopia }
      : { perfil, situacion: "predefinido", existente: null, nombreCopia };
  });
}

export type HechoConPerfil = "creado" | "copiado" | "sustituido" | "omitido";

export interface PerfilImportado {
  /** El nombre con el que venía en el archivo. */
  nombre: string;
  hecho: HechoConPerfil;
  /** El perfil de aquí: el creado, la copia, el sustituido o el que ya estaba. */
  perfil: { id: string; nombre: string };
}

/**
 * Importa un paquete de perfiles (ver el comentario del módulo). `decisiones` dice, por el
 * nombre del perfil en el archivo (sin distinguir mayúsculas), qué hacer con los que chocan;
 * sin decisión, copia. O se guardan todos o ninguno: cualquier fallo deshace la transacción.
 */
export function importarPerfiles(
  texto: string,
  decisiones: Record<string, DecisionChoque> = {},
  db: DatabaseSync = dbCompartida(),
): PerfilImportado[] {
  const leidos = leerArchivoPerfiles(texto);
  const decision = new Map(Object.entries(decisiones).map(([nombre, d]) => [minusculas(nombre), d]));
  return enTransaccion(db, () =>
    planDeImportacion(leidos, db).map((p, i): PerfilImportado => {
      const { nombre, descripcion, consignas, noche, luz, luz_brillo_pct, riego_umbral_pct, agua, luces } = p.perfil;
      const datos = (conNombre: string) => ({
        nombre: conNombre,
        descripcion,
        consignas,
        noche: noche ? { activa: noche.activa, dia_desde: noche.dia_desde_min, noche_desde: noche.noche_desde_min, consignas: noche.consignas, tramos: entradaDeTramos(noche) } : null,
        luz,
        luz_brillo_pct,
        riego_umbral_pct,
        agua,
        luces,
      });
      try {
        if (p.situacion === "igual") return { nombre, hecho: "omitido", perfil: p.existente! };
        if (p.situacion === "nuevo") {
          const creado = crearPerfil(datos(nombre), db);
          return { nombre, hecho: "creado", perfil: { id: creado.id, nombre: creado.nombre } };
        }
        if (p.situacion === "choque" && decision.get(minusculas(nombre)) === "sustituir") {
          const cambiado = actualizarPerfil(idPropioDe(p.existente!.id)!, datos(nombre), db);
          return { nombre, hecho: "sustituido", perfil: { id: cambiado.id, nombre: cambiado.nombre } };
        }
        const copia = crearPerfil(datos(p.nombreCopia!), db);
        return { nombre, hecho: "copiado", perfil: { id: copia.id, nombre: copia.nombre } };
      } catch (e) {
        if (e instanceof PerfilInvalido) throw new PerfilInvalido(`${cual(i, nombre)[0].toUpperCase()}${cual(i, nombre).slice(1)}: ${e.message}`, e.detalles);
        throw e;
      }
    }),
  );
}
