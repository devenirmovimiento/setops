// Estado de una tabla de datos (src/app/componentes/tabla.tsx): por qué columna se ordena,
// qué se filtra y en qué página se está. Va en parámetros de la URL y lo resuelve el
// servidor, así que la tabla funciona sin JavaScript y el enlace se puede compartir.
//
// Parámetros (con `prefijo`, `<prefijo>-orden`…, para que dos tablas de una página no se pisen):
//   orden=<columna>        en el sentido propio de la columna (`primero`)
//   orden=<columna>.asc    o `.desc`, en el otro
//   buscar=<texto>         filtro de texto
//   filtro-<columna>=<v>   filtro por valor de una columna
//   pagina=<n>             desde 1
//   por=<n>                filas por página, uno de los tamaños de la tabla
// Lo que vale lo de por defecto no se escribe. Los enlaces conservan los demás parámetros de
// la página (`vista`, `panel`, los de otra tabla…), igual que `enlaceVista` y el panel derecho.

import { enlaceVista } from "./vista";

export type Sentido = "asc" | "desc";

type Valor = string | number | null | undefined;

/** Parámetros de una página, como los da Next en `searchParams`. */
export type ParametrosPagina = Record<string, string | string[] | undefined>;

/** Lo que el estado necesita saber de una columna. */
export interface ColumnaDatos<F> {
  /** Su nombre en la URL: minúsculas, cifras y `_`. */
  id: string;
  /**
   * Valor por el que se ordena. Con él, la columna se puede ordenar. `true` si quien ordena
   * no es `aplicarTabla` sino la consulta (p. ej. en SQL).
   */
  orden?: ((fila: F) => Valor) | true;
  /** Sentido del primer clic (por defecto, ascendente). Una fecha suele ser `desc`. */
  primero?: Sentido;
  /** Texto de la columna en el que busca el filtro de texto. */
  texto?: (fila: F) => string | null | undefined;
  /** Filtro por valor: un desplegable con estas opciones. */
  filtro?: {
    /** Valor de la fila que se compara con la opción. Sin él, filtra la consulta. */
    valor?: (fila: F) => string | null | undefined;
    opciones: readonly { valor: string; texto: string }[];
    /** Texto de la opción que no filtra (por defecto, «Todos»). */
    todos?: string;
  };
}

export interface OrdenTabla {
  columna: string;
  sentido: Sentido;
}

export interface OpcionesTabla {
  /** Prefijo de sus parámetros, si en la página hay más de una tabla. */
  prefijo?: string;
  /** El orden con el que llegan las filas si la URL no dice otro. */
  ordenInicial?: OrdenTabla | null;
  /** Filas por página si la URL no dice otra cosa (por defecto 25). `0`: sin paginar. */
  porPagina?: number;
  /** Tamaños de página que se pueden elegir. */
  tamanos?: readonly number[];
}

export interface EstadoTabla {
  orden: OrdenTabla | null;
  texto: string;
  /** Por id de columna. Solo valores que son una de sus opciones. */
  filtros: Record<string, string>;
  /** La pedida, desde 1: `aplicarTabla` y `paginar` la ajustan a las que hay. */
  pagina: number;
  /** `0`: sin paginar. */
  porPagina: number;
}

/** Lo que se pinta: las filas de la página y las cuentas. */
export interface PaginaTabla<F> {
  filas: F[];
  /** Filas que pasan los filtros. */
  total: number;
  /** Filas que hay sin filtrar. */
  sinFiltrar: number;
  pagina: number;
  paginas: number;
  porPagina: number;
}

export const POR_PAGINA = 25;
export const TAMANOS: readonly number[] = [10, 25, 50];
const TEXTO_MAXIMO = 100;

/** Nombres de los parámetros de una tabla. */
export function clavesTabla(prefijo = "") {
  const p = prefijo ? `${prefijo}-` : "";
  return {
    orden: `${p}orden`,
    buscar: `${p}buscar`,
    pagina: `${p}pagina`,
    por: `${p}por`,
    filtro: (columna: string) => `${p}filtro-${columna}`,
  };
}

const tamanosDe = (o: OpcionesTabla) => o.tamanos ?? TAMANOS;
const porPaginaDe = (o: OpcionesTabla) => o.porPagina ?? POR_PAGINA;
const sePuedeOrdenar = <F>(c: ColumnaDatos<F>) => c.orden !== undefined;

/** Un parámetro repetido (`?a=1&a=2`, que llega como lista) no cuenta. */
const texto = (v: unknown): string | null => (typeof v === "string" ? v : null);

/** El estado que pide la URL. Lo que no entiende (columna que no existe, tamaño raro…) se ignora. */
export function leerEstadoTabla<F>(
  parametros: ParametrosPagina,
  columnas: readonly ColumnaDatos<F>[],
  opciones: OpcionesTabla = {},
): EstadoTabla {
  const claves = clavesTabla(opciones.prefijo);

  let orden: OrdenTabla | null = opciones.ordenInicial ?? null;
  const pedido = /^([a-z0-9_]+)(?:\.(asc|desc))?$/.exec(texto(parametros[claves.orden]) ?? "");
  const columna = pedido ? columnas.find((c) => c.id === pedido[1] && sePuedeOrdenar(c)) : undefined;
  if (pedido && columna) orden = { columna: columna.id, sentido: (pedido[2] as Sentido | undefined) ?? columna.primero ?? "asc" };

  const filtros: Record<string, string> = {};
  for (const c of columnas) {
    const v = texto(parametros[claves.filtro(c.id)]);
    if (c.filtro && v !== null && c.filtro.opciones.some((o) => o.valor === v)) filtros[c.id] = v;
  }

  const paginaPedida = texto(parametros[claves.pagina]) ?? "";
  const porPedida = texto(parametros[claves.por]) ?? "";
  const porDefecto = porPaginaDe(opciones);
  const por = /^\d{1,6}$/.test(porPedida) ? Number(porPedida) : porDefecto;

  return {
    orden,
    texto: (texto(parametros[claves.buscar]) ?? "").trim().replace(/\s+/g, " ").slice(0, TEXTO_MAXIMO),
    filtros,
    pagina: /^\d{1,9}$/.test(paginaPedida) ? Math.max(1, Number(paginaPedida)) : 1,
    porPagina: porDefecto === 0 ? 0 : tamanosDe(opciones).includes(por) ? por : porDefecto,
  };
}

/** Hay algún filtro puesto (de texto o por valor). */
export function hayFiltro(estado: EstadoTabla): boolean {
  return estado.texto !== "" || Object.keys(estado.filtros).length > 0;
}

/**
 * Los parámetros de la tabla para un estado: lo que vale lo de por defecto va como
 * `undefined`, para que al mezclarlos con los de la página lo quiten de la URL.
 */
export function parametrosTabla<F>(
  estado: EstadoTabla,
  columnas: readonly ColumnaDatos<F>[],
  opciones: OpcionesTabla = {},
): Record<string, string | undefined> {
  const claves = clavesTabla(opciones.prefijo);
  const inicial = opciones.ordenInicial ?? null;
  const columna = estado.orden ? columnas.find((c) => c.id === estado.orden!.columna) : undefined;
  const res: Record<string, string | undefined> = {
    [claves.orden]:
      !estado.orden || (inicial && inicial.columna === estado.orden.columna && inicial.sentido === estado.orden.sentido)
        ? undefined
        : estado.orden.sentido === (columna?.primero ?? "asc")
          ? estado.orden.columna
          : `${estado.orden.columna}.${estado.orden.sentido}`,
    [claves.buscar]: estado.texto || undefined,
    [claves.pagina]: estado.pagina > 1 ? String(estado.pagina) : undefined,
    [claves.por]: estado.porPagina !== porPaginaDe(opciones) ? String(estado.porPagina) : undefined,
  };
  for (const c of columnas) if (c.filtro) res[claves.filtro(c.id)] = estado.filtros[c.id];
  return res;
}

/** Enlace a la misma página con la tabla en `estado`, conservando los demás parámetros. */
export function enlaceTabla<F>(
  ruta: string,
  parametros: ParametrosPagina,
  estado: EstadoTabla,
  columnas: readonly ColumnaDatos<F>[],
  opciones: OpcionesTabla = {},
  ancla?: string,
): string {
  return enlaceVista(ruta, { ...parametros, ...parametrosTabla(estado, columnas, opciones) }, undefined, ancla);
}

/**
 * De los parámetros de la página, los que son de la tabla con ese prefijo. Para los enlaces
 * que tienen que conservarlos (el conmutador de modo, un filtro de la página…).
 */
export function parametrosDeTabla(parametros: ParametrosPagina, prefijo = ""): Record<string, string> {
  const claves = clavesTabla(prefijo);
  const fijas = [claves.orden, claves.buscar, claves.pagina, claves.por];
  const filtro = claves.filtro("");
  const res: Record<string, string> = {};
  for (const [clave, valor] of Object.entries(parametros)) {
    if (typeof valor === "string" && valor !== "" && (fijas.includes(clave) || clave.startsWith(filtro))) res[clave] = valor;
  }
  return res;
}

/** El sentido que toca al pulsar la cabecera de una columna: el suyo, o el contrario si ya manda. */
export function sentidoAlPulsar<F>(estado: EstadoTabla, columna: ColumnaDatos<F>): Sentido {
  if (estado.orden?.columna === columna.id) return estado.orden.sentido === "asc" ? "desc" : "asc";
  return columna.primero ?? "asc";
}

/** El estado tras un cambio. Cambiar el orden, el filtro o el tamaño vuelve a la primera página. */
export function conCambio(estado: EstadoTabla, cambio: Partial<EstadoTabla>): EstadoTabla {
  return { ...estado, pagina: 1, ...cambio };
}

/** Minúsculas y sin tildes, para que «girgola» encuentre «Gírgola». */
export function normalizar(s: string): string {
  return s
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase();
}

const alfabetico = new Intl.Collator("es", { numeric: true, sensitivity: "base" });

function comparar(a: Valor, b: Valor): number {
  if (typeof a === "number" && typeof b === "number") return a - b;
  return alfabetico.compare(String(a), String(b));
}

const vacio = (v: Valor) => v === null || v === undefined || v === "" || (typeof v === "number" && Number.isNaN(v));

/** La página que toca de `total` filas: la pedida, ajustada a las que hay. */
export function paginar(total: number, pedida: number, porPagina: number): { pagina: number; paginas: number; desde: number } {
  if (porPagina <= 0) return { pagina: 1, paginas: 1, desde: 0 };
  const paginas = Math.max(1, Math.ceil(total / porPagina));
  const pagina = Math.min(Math.max(1, Math.floor(pedida) || 1), paginas);
  return { pagina, paginas, desde: (pagina - 1) * porPagina };
}

/**
 * Filtra, ordena y pagina en memoria, para las listas que caben enteras. El orden es
 * estable (a igualdad queda el orden en que llegan las filas) y lo que no tiene valor va
 * al final en los dos sentidos. El texto busca todas sus palabras, sin tildes ni mayúsculas.
 */
export function aplicarTabla<F>(filas: readonly F[], columnas: readonly ColumnaDatos<F>[], estado: EstadoTabla): PaginaTabla<F> {
  let res = [...filas];

  for (const c of columnas) {
    const pedido = estado.filtros[c.id];
    const valor = c.filtro?.valor;
    if (pedido !== undefined && valor) res = res.filter((f) => valor(f) === pedido);
  }

  if (estado.texto) {
    const palabras = normalizar(estado.texto).split(" ").filter(Boolean);
    const conTexto = columnas.filter((c) => c.texto);
    res = res.filter((f) => {
      const todo = normalizar(conTexto.map((c) => c.texto!(f) ?? "").join(" "));
      return palabras.every((p) => todo.includes(p));
    });
  }

  const columna = estado.orden ? columnas.find((c) => c.id === estado.orden!.columna) : undefined;
  if (estado.orden && columna && typeof columna.orden === "function") {
    const valor = columna.orden;
    const signo = estado.orden.sentido === "asc" ? 1 : -1;
    res = res
      .map((fila, i) => ({ fila, i, v: valor(fila) }))
      .sort((a, b) => {
        if (vacio(a.v) || vacio(b.v)) return vacio(a.v) === vacio(b.v) ? a.i - b.i : vacio(a.v) ? 1 : -1;
        return signo * comparar(a.v, b.v) || a.i - b.i;
      })
      .map((x) => x.fila);
  }

  const total = res.length;
  const { pagina, paginas, desde } = paginar(total, estado.pagina, estado.porPagina);
  return {
    filas: estado.porPagina > 0 ? res.slice(desde, desde + estado.porPagina) : res,
    total,
    sinFiltrar: filas.length,
    pagina,
    paginas,
    porPagina: estado.porPagina,
  };
}
