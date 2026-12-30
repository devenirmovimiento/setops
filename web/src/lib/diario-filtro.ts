// Búsqueda y filtros del diario de cultivo, y etiquetas libres de las anotaciones. Sin
// dependencias de Node ni de la base: lo usan las páginas (pestaña Diario de un cultivo y
// `/cultivos/diario`), el campo de etiquetas del formulario y los tests. La consulta en sí
// está en src/lib/diario.ts.
//
// El filtro va entero en la URL (`?tipo=incidencia&q=moho&desde=2026-01-01&fotos=1`), así
// que una búsqueda se guarda, se comparte y funciona sin JavaScript: es un formulario GET.

import type { TipoAnotacion } from "./cultivos";

const TIPOS: readonly TipoAnotacion[] = ["nota", "fase", "cosecha", "incidencia", "medida"];

/** Etiquetas por anotación y largo máximo de cada una. */
export const MAX_ETIQUETAS = 8;
export const LARGO_ETIQUETA = 30;
/** Largo máximo del texto que se busca. */
export const LARGO_BUSQUEDA = 100;

/** Una etiqueta que no se puede guardar. */
export class EtiquetaInvalida extends Error {
  constructor(mensaje: string) {
    super(mensaje);
    this.name = "EtiquetaInvalida";
  }
}

/** Una etiqueta como se guarda: en minúsculas, sin «#» delante y con los espacios justos. */
export function normalizarEtiqueta(v: string): string {
  return v
    .trim()
    .replace(/^#+/, "")
    .replace(/\s+/g, " ")
    .trim()
    .toLocaleLowerCase("es-ES");
}

/**
 * Las etiquetas de un campo de texto, separadas por comas («primordios, riego»; una etiqueta
 * puede llevar espacios), normalizadas y sin repetir. Lanza `EtiquetaInvalida` si alguna es
 * demasiado larga o son demasiadas.
 */
export function leerEtiquetas(v: unknown): string[] {
  const texto = typeof v === "string" ? v : "";
  const vistas = new Set<string>();
  for (const trozo of texto.split(/[,;\n]/)) {
    const e = normalizarEtiqueta(trozo);
    if (!e) continue;
    if (e.length > LARGO_ETIQUETA) {
      throw new EtiquetaInvalida(`La etiqueta «${e.slice(0, 40)}» pasa de ${LARGO_ETIQUETA} caracteres.`);
    }
    vistas.add(e);
  }
  if (vistas.size > MAX_ETIQUETAS) {
    throw new EtiquetaInvalida(`Una anotación lleva como mucho ${MAX_ETIQUETAS} etiquetas: has puesto ${vistas.size}.`);
  }
  return [...vistas];
}

export interface FiltroDiario {
  /** Tipos de anotación pedidos; vacío = todos. */
  tipos: TipoAnotacion[];
  /** Texto que se busca en la anotación y en sus etiquetas; vacío = cualquiera. */
  texto: string;
  /** `AAAA-MM-DD`, los dos incluidos; vacío = sin límite. */
  desde: string;
  hasta: string;
  /** Solo las anotaciones que llevan alguna foto. */
  soloFotos: boolean;
  /** Etiqueta exacta (ya normalizada); vacía = cualquiera. */
  etiqueta: string;
  /** Solo en `/cultivos/diario`: un cultivo concreto, o `null` para todos. */
  cultivo: number | null;
}

export const FILTRO_VACIO: FiltroDiario = {
  tipos: [],
  texto: "",
  desde: "",
  hasta: "",
  soloFotos: false,
  etiqueta: "",
  cultivo: null,
};

type Parametros = Record<string, string | string[] | undefined>;

const lista = (v: string | string[] | undefined): string[] => (v === undefined ? [] : Array.isArray(v) ? v : [v]);
const uno = (v: string | string[] | undefined): string => lista(v)[0] ?? "";

function fechaValida(v: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(v.trim());
  if (!m) return "";
  const [a, mes, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const f = new Date(Date.UTC(a, mes - 1, d));
  return f.getUTCFullYear() === a && f.getUTCMonth() === mes - 1 && f.getUTCDate() === d ? v.trim() : "";
}

/**
 * El filtro de los parámetros de la URL. Lo que no vale se ignora (nunca da error): un tipo
 * desconocido, una fecha imposible, un cultivo que no es un número.
 */
export function leerFiltroDiario(p: Parametros): FiltroDiario {
  const tipos = new Set<TipoAnotacion>();
  for (const v of lista(p.tipo)) {
    for (const t of v.split(",")) if ((TIPOS as readonly string[]).includes(t)) tipos.add(t as TipoAnotacion);
  }
  let desde = fechaValida(uno(p.desde));
  let hasta = fechaValida(uno(p.hasta));
  // Al revés, se entiende el intervalo igual.
  if (desde && hasta && desde > hasta) [desde, hasta] = [hasta, desde];
  const cultivo = uno(p.cultivo);
  return {
    // En el orden de siempre, para que la misma búsqueda dé la misma URL.
    tipos: TIPOS.filter((t) => tipos.has(t)),
    texto: uno(p.q).replace(/\s+/g, " ").trim().slice(0, LARGO_BUSQUEDA),
    desde,
    hasta,
    soloFotos: uno(p.fotos) === "1",
    etiqueta: normalizarEtiqueta(uno(p.etiqueta)).slice(0, LARGO_ETIQUETA),
    cultivo: /^\d{1,15}$/.test(cultivo) ? Number(cultivo) : null,
  };
}

/** Si el filtro pide algo (sin contar el cultivo, que en `/cultivos/diario` es otra cosa). */
export function hayFiltro(f: FiltroDiario): boolean {
  return f.tipos.length > 0 || f.texto !== "" || f.desde !== "" || f.hasta !== "" || f.soloFotos || f.etiqueta !== "";
}

/** Los parámetros de la URL de un filtro, sin los vacíos y en un orden fijo. */
export function parametrosFiltro(f: FiltroDiario): URLSearchParams {
  const p = new URLSearchParams();
  for (const t of f.tipos) p.append("tipo", t);
  if (f.texto) p.set("q", f.texto);
  if (f.desde) p.set("desde", f.desde);
  if (f.hasta) p.set("hasta", f.hasta);
  if (f.soloFotos) p.set("fotos", "1");
  if (f.etiqueta) p.set("etiqueta", f.etiqueta);
  if (f.cultivo !== null) p.set("cultivo", String(f.cultivo));
  return p;
}

/** «incidencias con «moho» desde el 1 de enero»: lo que se está buscando, para el resumen. */
export function describirFiltro(f: FiltroDiario, nombres: Record<TipoAnotacion, string>): string {
  const partes: string[] = [];
  if (f.tipos.length > 0) partes.push(f.tipos.map((t) => nombres[t].toLowerCase()).join(" o "));
  if (f.texto) partes.push(`con «${f.texto}»`);
  if (f.etiqueta) partes.push(`con la etiqueta «${f.etiqueta}»`);
  if (f.soloFotos) partes.push("con fotos");
  if (f.desde && f.hasta) partes.push(`del ${f.desde} al ${f.hasta}`);
  else if (f.desde) partes.push(`desde el ${f.desde}`);
  else if (f.hasta) partes.push(`hasta el ${f.hasta}`);
  return partes.join(", ");
}

/** «3 anotaciones (incidencia, con «moho»).», para el resultado de una búsqueda. */
export function textoResultado(total: number, descripcion: string): string {
  const cuantas = total === 0 ? "Ninguna anotación" : total === 1 ? "1 anotación" : `${total} anotaciones`;
  return `${cuantas}${descripcion ? ` (${descripcion})` : ""}.`;
}

/**
 * Las dos fotos que se comparan (`?comparar=12,40`): ids enteros, distintos y como mucho
 * dos. Con uno solo, está elegida la primera y falta la segunda.
 */
export function leerComparacion(v: string | string[] | undefined): number[] {
  const ids: number[] = [];
  for (const trozo of uno(v).split(",")) {
    if (!/^\d{1,15}$/.test(trozo)) continue;
    const id = Number(trozo);
    if (!ids.includes(id)) ids.push(id);
    if (ids.length === 2) break;
  }
  return ids;
}

/**
 * El `?comparar=` que deja el enlace «Comparar» de una foto: la quita si ya estaba
 * elegida; si no, la añade (con dos ya elegidas, sustituye a la segunda).
 */
export function alternarComparacion(elegidas: number[], id: number): number[] {
  if (elegidas.includes(id)) return elegidas.filter((x) => x !== id);
  return elegidas.length < 2 ? [...elegidas, id] : [elegidas[0], id];
}
