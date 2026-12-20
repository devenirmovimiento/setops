// Lo de la búsqueda global que también usa el navegador (la paleta, Ctrl+K): los tipos de
// resultado, cómo se compara un texto sin acentos ni mayúsculas, el resaltado del término y
// los extractos. Sin base de datos ni nada de Node. La búsqueda en sí está en busqueda.ts.

export type TipoResultado = "accion" | "ajuste" | "pagina" | "cultivo" | "estacion" | "tarea" | "receta" | "especie" | "anotacion";

/** Los grupos, en el orden en que salen, con su título. */
export const GRUPOS_BUSQUEDA: readonly { tipo: TipoResultado; titulo: string }[] = [
  { tipo: "accion", titulo: "Acciones" },
  // Las secciones de ajustes de cada estación y los grupos de `/sistema` (src/lib/busqueda-ajustes.ts).
  { tipo: "ajuste", titulo: "Ajustes" },
  { tipo: "pagina", titulo: "Páginas" },
  { tipo: "cultivo", titulo: "Cultivos" },
  { tipo: "estacion", titulo: "Estaciones" },
  { tipo: "tarea", titulo: "Tareas" },
  { tipo: "receta", titulo: "Recetas" },
  { tipo: "especie", titulo: "Especies" },
  { tipo: "anotacion", titulo: "Diario" },
];

export interface ResultadoBusqueda {
  /** Único entre todos los resultados (`cultivo-3`): sirve de `id` en la lista. */
  id: string;
  tipo: TipoResultado;
  titulo: string;
  /** Segunda línea: de qué es, dónde está o un extracto del texto que coincide. */
  detalle: string;
  href: string;
}

export interface GrupoBusqueda {
  tipo: TipoResultado;
  titulo: string;
  resultados: ResultadoBusqueda[];
  /** Cuántos hay en total; si son más que `resultados`, el resto se quedó fuera por el límite. */
  total: number;
}

export interface RespuestaBusqueda {
  /** La consulta tal como se buscó (recortada). */
  consulta: string;
  grupos: GrupoBusqueda[];
}

/** Resultados por grupo en la paleta y en la página `/buscar`. */
export const LIMITE_PALETA = 5;
export const LIMITE_PAGINA = 25;
/** Lo que se lee de la consulta: más letras o más palabras que estas se ignoran. */
export const LONGITUD_CONSULTA = 100;
export const MAXIMO_TERMINOS = 6;
/** Espera, en ms, desde la última tecla hasta que la paleta pregunta al servidor. */
export const ESPERA_BUSQUEDA_MS = 150;

/** Minúsculas y sin tildes ni diéresis (ni la virgulilla de la ñ): «Gírgola» → «girgola». */
export function normalizar(texto: string): string {
  return texto
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .toLowerCase();
}

/** La consulta recortada: sin espacios en los extremos y con su longitud máxima. */
export function limpiarConsulta(consulta: unknown): string {
  return typeof consulta === "string" ? consulta.trim().slice(0, LONGITUD_CONSULTA).trim() : "";
}

/** Las palabras de la consulta, normalizadas y sin repetir: un resultado tiene que llevarlas todas. */
export function terminosDe(consulta: string): string[] {
  const palabras = normalizar(limpiarConsulta(consulta)).split(/\s+/).filter(Boolean);
  return [...new Set(palabras)].slice(0, MAXIMO_TERMINOS);
}

/** ¿Lleva el texto todos los términos? (los términos ya vienen normalizados). */
export function coincide(texto: string, terminos: readonly string[]): boolean {
  const t = normalizar(texto);
  return terminos.every((termino) => t.includes(termino));
}

/**
 * El texto normalizado letra a letra y, de cada letra del resultado, en qué posición del
 * original estaba: una letra con tilde puede ocupar una posición o dos (letra + tilde
 * combinada), así que las posiciones no coinciden sin esta tabla.
 */
function conPosiciones(texto: string): { normal: string; posiciones: number[] } {
  let normal = "";
  const posiciones: number[] = [];
  for (let i = 0; i < texto.length; i++) {
    const n = normalizar(texto[i]);
    for (let j = 0; j < n.length; j++) posiciones.push(i);
    normal += n;
  }
  return { normal, posiciones };
}

/** Tramos `[desde, hasta)` del texto original donde aparece algún término, ordenados y sin solaparse. */
function tramos(texto: string, terminos: readonly string[]): [number, number][] {
  const { normal, posiciones } = conPosiciones(texto);
  const encontrados: [number, number][] = [];
  for (const termino of terminos) {
    if (!termino) continue;
    for (let i = normal.indexOf(termino); i !== -1; i = normal.indexOf(termino, i + termino.length)) {
      let hasta = posiciones[i + termino.length - 1] + 1;
      // Las tildes combinadas que sigan a la última letra van con ella.
      while (hasta < texto.length && normalizar(texto[hasta]) === "") hasta++;
      encontrados.push([posiciones[i], hasta]);
    }
  }
  encontrados.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const unidos: [number, number][] = [];
  for (const t of encontrados) {
    const ultimo = unidos.at(-1);
    if (ultimo && t[0] <= ultimo[1]) ultimo[1] = Math.max(ultimo[1], t[1]);
    else unidos.push([t[0], t[1]]);
  }
  return unidos;
}

export interface Trozo {
  texto: string;
  /** Es parte de lo buscado: se pinta resaltado. */
  marca: boolean;
}

/** El texto partido en trozos, marcando donde aparece algún término (sin mirar acentos ni mayúsculas). */
export function trozos(texto: string, terminos: readonly string[]): Trozo[] {
  const res: Trozo[] = [];
  let cursor = 0;
  for (const [desde, hasta] of tramos(texto, terminos)) {
    if (desde > cursor) res.push({ texto: texto.slice(cursor, desde), marca: false });
    res.push({ texto: texto.slice(desde, hasta), marca: true });
    cursor = hasta;
  }
  if (cursor < texto.length) res.push({ texto: texto.slice(cursor), marca: false });
  return res;
}

/**
 * Un texto largo recortado a `largo` letras alrededor de la primera coincidencia, con «…»
 * donde se ha cortado. Los saltos de línea pasan a espacios.
 */
export function extracto(texto: string, terminos: readonly string[], largo = 90): string {
  const plano = texto.replace(/\s+/g, " ").trim();
  if (plano.length <= largo) return plano;
  const primero = tramos(plano, terminos)[0]?.[0] ?? 0;
  let desde = Math.max(0, Math.min(primero - Math.floor(largo / 3), plano.length - largo));
  // Se empieza en un principio de palabra, si hay uno cerca.
  if (desde > 0) {
    const espacio = plano.indexOf(" ", desde);
    if (espacio !== -1 && espacio < primero) desde = espacio + 1;
  }
  const hasta = Math.min(plano.length, desde + largo);
  return `${desde > 0 ? "…" : ""}${plano.slice(desde, hasta).trim()}${hasta < plano.length ? "…" : ""}`;
}

/** «3 resultados», «1 resultado» o «Sin resultados», para el estado que se anuncia. */
export function textoTotal(grupos: readonly GrupoBusqueda[]): string {
  const n = grupos.reduce((suma, g) => suma + g.resultados.length, 0);
  if (n === 0) return "Sin resultados";
  return n === 1 ? "1 resultado" : `${n} resultados`;
}
