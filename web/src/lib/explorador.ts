// Explorador de gráficas (/graficas): la parte que no toca la base de datos. Qué magnitudes
// hay (las del registro, src/lib/magnitudes.ts, y la actividad de las salidas) y cómo sale cada
// una de un punto del histórico, el estado de la página (que va entero en la dirección, para
// poder compartirla), la resolución que toca a cada rango, el acercamiento (zoom), las marcas y
// la tabla alternativa. Sin dependencias de Node ni de React: lo usan el servidor, la capa
// cliente y los tests. Lo que lee de la base (y el CSV de lo que se ve) está en
// src/lib/explorador-datos.ts.

import type { PuntoSerie } from "./grafica";
import type { CampoExtremos, PuntoHistorico, RangoHistorico } from "./historico";
import {
  CLAVES_MAGNITUD,
  CLAVES_REGULADAS,
  REGISTRO_MAGNITUDES,
  type ClaveCalculada,
  type ClaveMagnitud,
  type ColumnaConsigna,
  type ColumnaMaximo,
} from "./magnitudes";
import { puntoRocio_c, vpd_kPa } from "./psicrometria";
import { partesLocales } from "./zona-horaria";
import { formatoFecha } from "./fechas";
import { esIdFijo, nombreSalida } from "./api-estacion/tipos";
import { CAJAS_SUPERPUESTAS } from "./umbrales-cajas";

/** Cajas que se pueden ver a la vez: una serie por caja, cada una con su trazo y su marcador. */
export const MAX_ESTACIONES = CAJAS_SUPERPUESTAS;

/** Cajas que se comparan como mucho en «Comparar cajas»: ahí cada una va en su minigráfica, sin superponerse. */
export const MAX_CAJAS_REJILLA = 40;

/**
 * Cómo se distingue cada caja, por su posición entre las elegidas: el trazo de su línea y
 * el marcador que lleva cada pocos puntos, además del color (el dibujo va en
 * estilos/paginas/graficas.css). Es lo que se dice también en texto.
 */
export const ESTILOS_SERIE = [
  { trazo: "continua", marcador: "círculos" },
  { trazo: "discontinua", marcador: "cuadrados" },
  { trazo: "punteada", marcador: "triángulos" },
  { trazo: "de raya y punto", marcador: "rombos" },
  { trazo: "de rayas largas", marcador: "triángulos invertidos" },
  { trazo: "de dos rayas y hueco", marcador: "aspas" },
] as const;

/** Puntos que como mucho se mandan al navegador por magnitud, entre todas las cajas. */
export const PUNTOS_MAXIMOS = 6_000;

/**
 * Puntos que como mucho lleva cada serie en la vista de banda (la de por defecto): con más,
 * el área de 656 unidades del viewBox no los separa y dos cajas se pisan en una masa.
 */
export const PUNTOS_BANDA = 300;

/** Puntos que como mucho lleva cada minigráfica de «Comparar cajas»: 10 minutos en 24 h, una hora en 7 días. */
export const PUNTOS_REJILLA = 170;

/** Días que como mucho abarca un rango libre. */
export const DIAS_MAXIMOS = 5 * 366;

/** Lo menos que se puede acercar: diez minutos. */
export const ZOOM_MINIMO_S = 600;

/** Marcas verticales que como mucho se dibujan. */
export const MARCAS_MAXIMAS = 150;

type CampoHistorico = Exclude<keyof PuntoHistorico, "t" | "micelio_ppm_min" | "dli_mol" | "salidas" | `${CampoExtremos}_${"min" | "max"}`>;

export interface Magnitud {
  titulo: string;
  unidad: string;
  decimales: number;
  /** Rango mínimo del eje Y, para que el ruido no parezca una montaña. */
  minimoRango: number;
  /** Valores que el eje Y abarca siempre (0 y 100 en lo que es un porcentaje del tiempo). */
  dominio?: readonly [number, number];
  /** Nombre de la columna en el CSV. */
  columna: string;
  /** Consigna que se dibuja de fondo, si la magnitud la tiene. */
  consigna:
    /** `maximo`: el que ventila, aparte de la banda (humedad y temperatura). */
    | { tipo: "banda"; objetivo: ColumnaConsigna; banda: ColumnaConsigna; maximo?: ColumnaMaximo }
    | { tipo: "maximo"; maximo: ColumnaConsigna }
    | { tipo: "ninguna" };
  /** De qué sale: de un campo del histórico o de un cálculo con varios. */
  valor: (p: PuntoHistorico) => number | null;
  /**
   * Campo medido cuyo mínimo y máximo por cubo se dibujan como banda alrededor de la media.
   * Las calculadas (VPD, rocío) y las fracciones de actividad no lo tienen: solo la línea.
   */
  extremos?: CampoExtremos;
}

const actividad = (titulo: string, columna: string, campo: CampoHistorico): Magnitud => ({
  titulo,
  unidad: "%",
  decimales: 0,
  minimoRango: 100,
  dominio: [0, 100],
  columna,
  consigna: { tipo: "ninguna" },
  // Parte del tiempo encendido, en tanto por ciento.
  valor: (p) => (p[campo] == null ? null : (p[campo] as number) * 100),
});

/** Las que se calculan con varios campos del punto en vez de leer su columna. */
const CALCULADAS: Record<ClaveCalculada, (p: PuntoHistorico) => number | null> = {
  vpd: (p) => vpd_kPa(p.temperatura_c, p.humedad_pct),
  rocio: (p) => puntoRocio_c(p.temperatura_c, p.humedad_pct),
  // No es una columna del histórico: la añade `cargarExplorador` de `micelio_hora`.
  micelio: (p) => p.micelio_ppm_min ?? null,
  // Tampoco: la añade de los días que calcula src/lib/dli-datos.ts.
  dli: (p) => p.dli_mol ?? null,
};

/** Una magnitud del registro (src/lib/magnitudes.ts) como serie del explorador. */
function deRegistro(clave: ClaveMagnitud): Magnitud {
  const { titulo, unidad, decimales, minimoRango, csv, consigna, columna } = REGISTRO_MAGNITUDES[clave];
  const comun = { titulo, unidad, decimales, minimoRango, columna: csv.columna, consigna };
  return columna === null ? { ...comun, valor: CALCULADAS[clave as ClaveCalculada] } : { ...comun, valor: (p) => p[columna], extremos: columna };
}

/** Las magnitudes que se pueden elegir, en el orden en que salen: las del registro y la actividad de las salidas. */
export const MAGNITUDES = {
  ...(Object.fromEntries(CLAVES_MAGNITUD.map((c) => [c, deRegistro(c)])) as Record<ClaveMagnitud, Magnitud>),
  atomizador_a: actividad("Actividad del atomizador A", "atomizador_a_pct", "atomizador_a_on"),
  atomizador_b: actividad("Actividad del atomizador B", "atomizador_b_pct", "atomizador_b_on"),
  ventilador: actividad("Actividad del ventilador", "ventilador_pct", "ventilador_on"),
  calentador: actividad("Actividad del calentador", "calentador_pct", "calentador_on"),
} satisfies Record<string, Magnitud>;

export type IdMagnitud = keyof typeof MAGNITUDES;

export const IDS_MAGNITUD = Object.keys(MAGNITUDES) as IdMagnitud[];

/** Las que salen si no se elige ninguna. */
export const MAGNITUDES_POR_DEFECTO: readonly IdMagnitud[] = CLAVES_REGULADAS;

/** Las que son la actividad de una salida (se agrupan aparte en el formulario). */
export const MAGNITUDES_DE_SALIDA: readonly IdMagnitud[] = ["atomizador_a", "atomizador_b", "ventilador", "calentador"];

export function esMagnitud(v: unknown): v is IdMagnitud {
  return typeof v === "string" && Object.hasOwn(MAGNITUDES, v);
}

// --- Salidas añadidas ---------------------------------------------------------------------
//
// Las cuatro salidas de siempre son magnitudes fijas (arriba). Las añadidas (atomizador_c,
// luz…) dependen de cada caja, así que no están en `MAGNITUDES`: se piden en `m` como
// `salida:<id>` y su magnitud se construye al vuelo (`magnitudDe`). Aquí solo se mira la
// forma del id; que alguna de las cajas elegidas tenga dato de esa salida lo comprueba
// `resolverExplorador` (src/lib/explorador-datos.ts), que es quien lee la base.

const PREFIJO_SALIDA = "salida:";

/** La actividad de una salida añadida como serie: `salida:atomizador_c`, `salida:luz`. */
export type IdSerieSalida = `salida:${string}`;

/** Lo que se puede elegir en `m`: una magnitud fija o la actividad de una salida añadida. */
export type IdSerie = IdMagnitud | IdSerieSalida;

/**
 * Las letras de un id de salida, con el mismo largo que deja la composición (`idSalidaValido`,
 * src/lib/api-estacion/composicion.ts, y `id_salida_valido` del firmware): 16 como mucho.
 */
const FORMA_ID_SALIDA = /^[a-z][a-z0-9_]{1,15}$/;

/** El id de serie de una salida añadida. */
export function serieDeSalida(salida: string): IdSerieSalida {
  return `${PREFIJO_SALIDA}${salida}`;
}

/** El id de la salida de una serie `salida:<id>`, o `null` si no lo es (o es una de las cuatro de siempre). */
export function salidaDeSerie(v: unknown): string | null {
  if (typeof v !== "string" || !v.startsWith(PREFIJO_SALIDA)) return null;
  const salida = v.slice(PREFIJO_SALIDA.length);
  return FORMA_ID_SALIDA.test(salida) && !esIdFijo(salida) ? salida : null;
}

export function esSerieDeSalida(v: unknown): v is IdSerieSalida {
  return salidaDeSerie(v) !== null;
}

/** Vale como serie por su forma: una magnitud fija o `salida:<id>` con un id bien escrito. */
export function esSerie(v: unknown): v is IdSerie {
  return esMagnitud(v) || esSerieDeSalida(v);
}

/**
 * Las series en su orden fijo y sin repetir: las magnitudes como en `IDS_MAGNITUD` y,
 * detrás, las salidas añadidas por su id. La misma selección da siempre la misma página.
 */
export function ordenarSeries(series: readonly IdSerie[]): IdSerie[] {
  const anadidas = [...new Set(series.filter(esSerieDeSalida))].sort();
  return [...IDS_MAGNITUD.filter((m) => series.includes(m)), ...anadidas];
}

/**
 * Las series pedidas que se pueden enseñar: las magnitudes fijas y las salidas añadidas que
 * estén entre `salidas` (las que tienen dato en alguna de las cajas elegidas). Si no queda
 * ninguna, las de por defecto, como cuando no se pide nada.
 */
export function seriesConDato(pedidas: readonly IdSerie[], salidas: readonly string[]): IdSerie[] {
  const validas = pedidas.filter((m) => {
    const salida = salidaDeSerie(m);
    return salida === null ? esMagnitud(m) : salidas.includes(salida);
  });
  return validas.length > 0 ? validas : [...MAGNITUDES_POR_DEFECTO];
}

/**
 * La magnitud de una serie. La de una salida añadida es como la actividad de las de siempre:
 * tanto por ciento del tiempo encendida, de 0 a 100 y sin consigna. Una caja sin esa salida
 * no tiene dato (`null`) y deja su línea vacía.
 */
export function magnitudDe(serie: IdSerie): Magnitud {
  const salida = salidaDeSerie(serie);
  if (salida === null) return MAGNITUDES[serie as IdMagnitud];
  return {
    titulo: `Actividad de la salida ${nombreSalida(salida)}`,
    unidad: "%",
    decimales: 0,
    minimoRango: 100,
    dominio: [0, 100],
    // Con prefijo: un id cualquiera no puede pisar la columna de otra magnitud.
    columna: `salida_${salida}_pct`,
    consigna: { tipo: "ninguna" },
    valor: (p) => {
      const f = p.salidas?.[salida];
      return f === null || f === undefined ? null : f * 100;
    },
  };
}

/** El nombre de una serie en una o dos palabras: «Humedad», «VPD», «Atomizador C». */
export function nombreCortoSerie(serie: IdSerie): string {
  const salida = salidaDeSerie(serie);
  return salida === null ? MAGNITUDES_CORTAS[serie as IdMagnitud] : nombreSalida(salida);
}

/** Cada magnitud en una o dos palabras, para los ajustes rápidos (el título entero va en el panel). */
const MAGNITUDES_CORTAS: Record<IdMagnitud, string> = {
  ...(Object.fromEntries(CLAVES_MAGNITUD.map((c) => [c, REGISTRO_MAGNITUDES[c].corto])) as Record<ClaveMagnitud, string>),
  atomizador_a: "Atomizador A",
  atomizador_b: "Atomizador B",
  ventilador: "Ventilador",
  calentador: "Calentador",
};

/** La serie de una magnitud a partir de los puntos del histórico. */
export function serieDe(puntos: PuntoHistorico[], magnitud: IdSerie): PuntoSerie[] {
  const { valor } = magnitudDe(magnitud);
  return puntos.map((p) => {
    const v = valor(p);
    return { t: p.t, v: v !== null && Number.isFinite(v) ? v : null };
  });
}

/** Un punto de la banda mín–máx de una serie: `null` donde el cubo no tiene dato. */
export interface PuntoExtremos {
  t: number;
  /** La media del cubo (lo que marca la línea); `null` sin dato. */
  v: number | null;
  abajo: number;
  arriba: number;
}

/**
 * La banda mín–máx de una magnitud en cada punto, o `null` si la magnitud no la tiene o los
 * puntos no traen extremos (se leyeron sin `extremos`). Un punto sin mínimo o máximo queda
 * sin dato (`v: null`) y corta la banda.
 */
export function extremosDe(puntos: PuntoHistorico[], magnitud: IdSerie): PuntoExtremos[] | null {
  const campo = magnitudDe(magnitud).extremos;
  if (campo === undefined || !puntos.some((p) => p[`${campo}_min`] !== undefined)) return null;
  return puntos.map((p) => {
    const abajo = p[`${campo}_min`];
    const arriba = p[`${campo}_max`];
    const v = p[campo];
    return abajo == null || arriba == null || v === null ? { t: p.t, v: null, abajo: 0, arriba: 0 } : { t: p.t, v, abajo, arriba };
  });
}

/** Un punto de la consigna: el borde de arriba y el de abajo (iguales en un máximo). */
export interface PuntoConsigna {
  t: number;
  /** El objetivo o el máximo; `null` si en ese punto no se sabía la consigna. */
  v: number | null;
  arriba: number;
  abajo: number;
}

/** La consigna de una magnitud en cada punto, o `null` si la magnitud no tiene. */
export function consignaDe(puntos: PuntoHistorico[], magnitud: IdSerie): PuntoConsigna[] | null {
  const { consigna } = magnitudDe(magnitud);
  if (consigna.tipo === "ninguna") return null;
  return puntos.map((p) => {
    if (consigna.tipo === "banda") {
      const o = p[consigna.objetivo];
      const b = p[consigna.banda];
      return o == null || b == null ? { t: p.t, v: null, arriba: 0, abajo: 0 } : { t: p.t, v: o, arriba: o + b, abajo: o - b };
    }
    return puntoMaximo(p, consigna.maximo);
  });
}

/** El máximo guardado en un punto, como punto de consigna. */
export function puntoMaximo(p: PuntoHistorico, campo: CampoHistorico): PuntoConsigna {
  const m = p[campo] ?? null;
  return { t: p.t, v: m, arriba: m ?? 0, abajo: m ?? 0 };
}

/**
 * El máximo que ventila de una magnitud con banda (humedad y temperatura) en cada punto, o
 * `null` si no hay ninguno que dibujar.
 */
export function maximoQueVentila(puntos: PuntoHistorico[], magnitud: IdSerie): PuntoConsigna[] | null {
  const { consigna } = magnitudDe(magnitud);
  if (consigna.tipo !== "banda" || consigna.maximo === undefined) return null;
  const campo = consigna.maximo;
  const maximos = puntos.map((p) => puntoMaximo(p, campo));
  return maximos.some((m) => m.v !== null) ? maximos : null;
}

/** Un límite dibujado una vez: sus puntos y las series (por su posición) que lo comparten. */
export interface LimiteComun {
  puntos: PuntoConsigna[];
  series: number[];
}

/**
 * Los límites de varias cajas sin repetir: las que tuvieron los mismos valores, en el mismo orden
 * y sin contradecirse en ningún instante, comparten uno. Una a la que le faltan lecturas de un
 * rato no lo parte: vale lo que dicen las demás. Las series sin límite no salen.
 */
export function agruparLimites(porSerie: readonly (PuntoConsigna[] | null)[]): LimiteComun[] {
  const valor = (p: PuntoConsigna) => `${p.arriba.toFixed(2)}|${p.abajo.toFixed(2)}`;
  const grupos: { clave: string; porT: Map<number, PuntoConsigna>; series: number[] }[] = [];
  porSerie.forEach((puntos, i) => {
    const valores = (puntos ?? []).flatMap((p) => (p.v === null ? [] : [valor(p)]));
    if (!puntos || valores.length === 0) return;
    const clave = valores.filter((v, j) => v !== valores[j - 1]).join(" ");
    const choca = (otro: Map<number, PuntoConsigna>) =>
      puntos.some((p) => {
        const suyo = otro.get(p.t);
        return p.v !== null && suyo !== undefined && suyo.v !== null && valor(suyo) !== valor(p);
      });
    let grupo = grupos.find((g) => g.clave === clave && !choca(g.porT));
    if (!grupo) grupos.push((grupo = { clave, porT: new Map(), series: [] }));
    grupo.series.push(i);
    for (const p of puntos) if ((grupo.porT.get(p.t)?.v ?? null) === null) grupo.porT.set(p.t, p);
  });
  return grupos.map((g) => ({ puntos: [...g.porT.values()].sort((a, b) => a.t - b.t), series: g.series }));
}

/**
 * Los nombres de las cajas de un límite en `maximo` letras como mucho: todos si caben, y si no, el
 * primero (recortado si hace falta) y cuántas más.
 */
export function nombresDeLimite(nombres: readonly string[], maximo: number): string {
  const todos = nombres.join(", ");
  if ([...todos].length <= maximo) return todos;
  const cola = nombres.length > 1 ? ` y ${nombres.length - 1} más` : "";
  const letras = [...nombres[0]];
  const hueco = Math.max(4, maximo - cola.length);
  return (letras.length > hueco ? `${letras.slice(0, hueco - 1).join("")}…` : nombres[0]) + cola;
}

/**
 * Los valores que tiene que abarcar el eje Y para dibujar una magnitud de una caja: la serie,
 * su banda mín–máx (si la trae) y, con `conConsigna`, la consigna. La página junta los de
 * todas las cajas para que las gráficas de una misma magnitud tengan la misma escala.
 */
export function valoresEje(puntos: PuntoHistorico[], magnitud: IdSerie, conConsigna = true): number[] {
  const mag = magnitudDe(magnitud);
  return [
    ...(mag.dominio ?? []),
    ...serieDe(puntos, magnitud).flatMap((p) => (p.v === null ? [] : [p.v])),
    ...(extremosDe(puntos, magnitud) ?? []).flatMap((p) => (p.v === null ? [] : [p.abajo, p.arriba])),
    ...((conConsigna ? consignaDe(puntos, magnitud) : null) ?? []).flatMap((l) => (l.v === null ? [] : [l.arriba, l.abajo])),
    ...((conConsigna ? maximoQueVentila(puntos, magnitud) : null) ?? []).flatMap((l) => (l.v === null ? [] : [l.v])),
  ];
}

// --- Estado de la página, en la dirección -------------------------------------------------

/** Rangos rápidos (los del histórico), el libre entre dos fechas y la vida de un cultivo. */
export type RangoExplorador = RangoHistorico | "libre" | "cultivo";

export const RANGOS_RAPIDOS: readonly RangoHistorico[] = ["24h", "7d", "30d", "90d", "1a"];

export interface Ventana {
  desde_s: number;
  hasta_s: number;
}

/**
 * Qué se dibuja: las líneas en el tiempo, una minigráfica por caja (para comparar muchas), el mapa de calor por día y hora o la distribución
 * (histograma) de cada magnitud (las dos en src/lib/patrones.ts), o la actividad de las
 * salidas por día, con el agua y la energía estimadas (src/lib/actividad.ts).
 */
export const TIPOS_GRAFICA = {
  lineas: "Líneas en el tiempo",
  cajas: "Comparar cajas (una minigráfica por caja)",
  calor: "Mapa de calor por día y hora",
  distribucion: "Distribución (histograma)",
  actividad: "Actividad de las salidas (agua y energía)",
} as const;

export type TipoGrafica = keyof typeof TIPOS_GRAFICA;

/** Cuántas cajas caben en cada tipo: solo «Comparar cajas» pasa de `MAX_ESTACIONES`. */
export function maximoCajas(tipo: TipoGrafica): number {
  return tipo === "cajas" ? MAX_CAJAS_REJILLA : MAX_ESTACIONES;
}

export interface EstadoExplorador {
  tipo: TipoGrafica;
  /** Qué colorea el mapa de calor: el valor de cada hora o dónde cae respecto a su consigna. */
  color: "valor" | "consigna";
  /** Cajas elegidas, en el orden pedido. Vacío: las de partida (`cajasDePartida`). */
  estaciones: number[];
  /** Cultivo elegido: manda sobre las cajas (se ven las suyas, cada una durante su estancia). */
  cultivo: number | null;
  /**
   * Magnitudes y, como `salida:<id>`, la actividad de salidas añadidas. Las de salida que
   * trae `leerEstado` solo están bien escritas: `resolverExplorador` quita las que no tienen
   * dato en ninguna de las cajas elegidas.
   */
  magnitudes: IdSerie[];
  /** `null`: el que toca por defecto (24 h, o toda la vida del cultivo si hay uno). */
  rango: RangoExplorador | null;
  /** Fechas del rango libre, `AAAA-MM-DD` tal como llegaron (se validan al leer los datos). */
  desde: string | null;
  hasta: string | null;
  /** Tramo acercado, dentro del rango. */
  zoom: Ventana | null;
  /** Todas las cajas en la misma gráfica, o una gráfica por caja. */
  modo: "juntas" | "separadas";
  marcas: boolean;
  consigna: boolean;
  /** Con un cultivo elegido y en líneas: además, las gráficas de lo medido en él (src/lib/medidas-cultivo.ts). */
  medidas: boolean;
  /**
   * El detalle pedido (`detalle=si`): la resolución más fina que cabe (el minuto a minuto
   * hasta dos días) y solo las líneas. Sin él, cada serie es su media con la banda mín–máx
   * del cubo, en cubos más gruesos (`resolucionBanda`); al acercar, el cubo baja solo.
   */
  detalle: boolean;
}

export type Parametros = Record<string, string | string[] | undefined>;

/** Los valores de un parámetro, venga repetido (`?e=1&e=2`), con comas (`?e=1,2`) o las dos cosas. */
function lista(v: string | string[] | undefined): string[] {
  return (Array.isArray(v) ? v : v === undefined ? [] : [v])
    .flatMap((s) => s.split(","))
    .map((s) => s.trim())
    .filter(Boolean);
}

function uno(v: string | string[] | undefined): string | null {
  const s = (Array.isArray(v) ? v[0] : v)?.trim();
  return s ? s : null;
}

const esId = (s: string) => /^\d{1,9}$/.test(s) && Number(s) > 0;

/** `desde-hasta` en segundos Unix, o `null` si no vale. */
export function leerZoom(texto: string | null): Ventana | null {
  const m = texto === null ? null : /^(\d{1,11})-(\d{1,11})$/.exec(texto);
  if (!m) return null;
  const [desde_s, hasta_s] = [Number(m[1]), Number(m[2])];
  return hasta_s > desde_s ? { desde_s, hasta_s } : null;
}

/**
 * Lee el estado de los parámetros de la dirección. Es tolerante: lo que no vale se ignora
 * y queda el valor por defecto, para que un enlace viejo o mal copiado siga abriendo algo.
 */
export function leerEstado(p: Parametros): EstadoExplorador {
  const pedidas = [...new Set(lista(p.e).filter(esId).map(Number))];
  const cultivo = uno(p.c);
  // En el orden fijo de las magnitudes, no en el de la dirección: la misma selección da la misma página.
  const magnitudes = ordenarSeries(lista(p.m).filter(esSerie));
  const desde = uno(p.desde);
  const hasta = uno(p.hasta);
  let r = uno(p.r);
  // El formulario manda con qué se pintó (`r0`, `desde0`, `hasta0`): si las fechas han cambiado y
  // el radio no, la persona quería ese tramo aunque no marcara «Entre dos fechas». Si tocó el radio,
  // gana el radio. Los enlaces sin `r0` (los de siempre) se leen como antes.
  if (p.r0 !== undefined && r !== "libre" && r === uno(p.r0) && (desde !== uno(p.desde0) || hasta !== uno(p.hasta0))) {
    r = desde !== null || hasta !== null ? "libre" : r;
  }
  let rango: RangoExplorador | null = null;
  if (r === "libre" || r === "cultivo" || (RANGOS_RAPIDOS as readonly string[]).includes(r ?? "")) {
    rango = r as RangoExplorador;
  } else if (desde !== null || hasta !== null) {
    rango = "libre";
  }
  const conCultivo = cultivo !== null && esId(cultivo);
  if (rango === "cultivo" && !conCultivo) rango = null;
  const pedido = uno(p.tipo);
  let tipo: TipoGrafica = pedido !== null && Object.hasOwn(TIPOS_GRAFICA, pedido) ? (pedido as TipoGrafica) : "lineas";
  // Más cajas de las que se distinguen superpuestas: una minigráfica por caja, en vez de dejar fuera las que sobran.
  if (tipo === "lineas" && !conCultivo && pedidas.length > MAX_ESTACIONES) tipo = "cajas";
  return {
    tipo,
    color: uno(p.color) === "consigna" ? "consigna" : "valor",
    estaciones: pedidas.slice(0, maximoCajas(tipo)),
    cultivo: conCultivo ? Number(cultivo) : null,
    magnitudes: magnitudes.length > 0 ? magnitudes : [...MAGNITUDES_POR_DEFECTO],
    rango,
    desde: rango === "libre" ? desde : null,
    hasta: rango === "libre" ? hasta : null,
    zoom: leerZoom(uno(p.z)),
    modo: uno(p.modo) === "separadas" ? "separadas" : "juntas",
    marcas: uno(p.marcas) !== "no",
    consigna: uno(p.consigna) !== "no",
    medidas: conCultivo && uno(p.medidas) === "si",
    detalle: uno(p.detalle) === "si",
  };
}

/** De dónde salen las cajas que se ven cuando la dirección no pide ninguna. */
export type OrigenCajas = "elegidas" | "cultivo" | "todas" | "alertas" | "ultimas" | "primeras";

/**
 * Las cajas con las que se parte sin elegir ninguna. Si caben todas, todas. Si no, las que
 * tienen alertas (`conAlerta`, por gravedad); sin alertas, las últimas que se eligieron en este
 * navegador; y solo si tampoco hay, las primeras de la lista.
 */
export function cajasDePartida(
  todas: readonly number[],
  conAlerta: readonly number[],
  ultimas: readonly number[],
  maximo: number,
): { ids: number[]; origen: OrigenCajas } {
  if (todas.length <= maximo) return { ids: [...todas], origen: "todas" };
  const existentes = (ids: readonly number[]) => [...new Set(ids)].filter((id) => todas.includes(id)).slice(0, maximo);
  const alertadas = existentes(conAlerta);
  if (alertadas.length > 0) return { ids: alertadas, origen: "alertas" };
  const recordadas = existentes(ultimas);
  if (recordadas.length > 0) return { ids: recordadas, origen: "ultimas" };
  return { ids: todas.slice(0, maximo), origen: "primeras" };
}

/** Cookie de preferencia con las últimas cajas elegidas en este navegador (`3-1-8`). */
export const COOKIE_CAJAS_GRAFICAS = "setops_graficas_cajas";

export function cajasParaCookie(ids: readonly number[]): string {
  return ids.slice(0, MAX_CAJAS_REJILLA).join("-");
}

export function leerCajasDeCookie(valor: string | undefined): number[] {
  return (valor ?? "").split("-").filter(esId).map(Number).slice(0, MAX_CAJAS_REJILLA);
}

/**
 * La consulta (`e=1,2&m=humedad,co2&r=7d…`, sin `?`) que reproduce un estado: es lo que se
 * comparte. Siempre en el mismo orden, y sin lo que está en su valor por defecto.
 */
export function consultaExplorador(estado: EstadoExplorador, cambios: Partial<EstadoExplorador> = {}): string {
  const e = { ...estado, ...cambios };
  const partes: [string, string][] = [];
  if (e.tipo !== "lineas") partes.push(["tipo", e.tipo]);
  if (e.tipo === "calor" && e.color === "consigna") partes.push(["color", "consigna"]);
  if (e.cultivo !== null) partes.push(["c", String(e.cultivo)]);
  else if (e.estaciones.length > 0) partes.push(["e", e.estaciones.slice(0, maximoCajas(e.tipo)).join(",")]);
  partes.push(["m", e.magnitudes.join(",")]);
  if (e.rango !== null) partes.push(["r", e.rango]);
  if (e.rango === "libre") {
    if (e.desde !== null) partes.push(["desde", e.desde]);
    if (e.hasta !== null) partes.push(["hasta", e.hasta]);
  }
  if (e.modo === "separadas") partes.push(["modo", "separadas"]);
  if (!e.marcas) partes.push(["marcas", "no"]);
  if (!e.consigna) partes.push(["consigna", "no"]);
  if (e.medidas && e.cultivo !== null) partes.push(["medidas", "si"]);
  if (e.detalle) partes.push(["detalle", "si"]);
  if (e.zoom !== null) partes.push(["z", `${e.zoom.desde_s}-${e.zoom.hasta_s}`]);
  // Las comas y los dos puntos (`salida:luz`) se dejan a la vista: son seguros en una consulta y
  // la dirección se lee mejor.
  return partes.map(([k, v]) => `${k}=${encodeURIComponent(v).replaceAll("%2C", ",").replaceAll("%3A", ":")}`).join("&");
}

/** Dirección del explorador para un estado. */
export function enlaceExplorador(estado: EstadoExplorador, cambios: Partial<EstadoExplorador> = {}): string {
  return `/graficas?${consultaExplorador(estado, cambios)}`;
}

/** Enlace corto para llegar desde otra página con algo ya puesto (una caja y su rango, o un cultivo). */
export function enlaceAGraficas(
  destino:
    | { estaciones: number[]; rango?: RangoHistorico; tipo?: TipoGrafica; magnitudes?: IdSerie[] }
    /** Con `desde` y `hasta` (`AAAA-MM-DD`, los dos incluidos), ese tramo del cultivo; sin ellos, entero. `zoom`, acercado a ese rato. */
    | { cultivo: number; desde?: string; hasta?: string; tipo?: TipoGrafica; magnitudes?: IdSerie[]; medidas?: boolean; zoom?: Ventana },
): string {
  const base = { ...leerEstado({}), tipo: destino.tipo ?? "lineas" };
  // Las magnitudes, en su orden fijo (como al leerlas de la dirección).
  if (destino.magnitudes?.length) base.magnitudes = ordenarSeries(destino.magnitudes);
  if ("cultivo" in destino && destino.medidas) base.medidas = true;
  if ("cultivo" in destino && destino.zoom) base.zoom = destino.zoom;
  return enlaceExplorador(
    "cultivo" in destino
      ? destino.desde !== undefined && destino.hasta !== undefined
        ? { ...base, cultivo: destino.cultivo, rango: "libre", desde: destino.desde, hasta: destino.hasta }
        : { ...base, cultivo: destino.cultivo }
      : { ...base, estaciones: destino.estaciones, rango: destino.rango ?? null },
  );
}

// --- Resolución -------------------------------------------------------------------------

export interface Resolucion {
  /** De dónde se lee: las filas por minuto o los resúmenes por hora (`lecturas_hora`). */
  fuente: "lecturas" | "horas";
  cubo_s: number;
  /** Para decirlo en la página: «una lectura por minuto», «medias diarias». */
  nombre: string;
  /** Lo que abarca cada punto, para la vista de banda: «10 minutos», «un día». */
  tramo: string;
}

/** De la más fina a la más gruesa. Las de `horas` siguen el reloj de la zona. */
export const RESOLUCIONES: readonly Resolucion[] = [
  { fuente: "lecturas", cubo_s: 60, nombre: "una lectura por minuto", tramo: "un minuto" },
  { fuente: "lecturas", cubo_s: 600, nombre: "medias de 10 minutos", tramo: "10 minutos" },
  { fuente: "lecturas", cubo_s: 1_800, nombre: "medias de 30 minutos", tramo: "30 minutos" },
  { fuente: "horas", cubo_s: 3_600, nombre: "medias horarias", tramo: "una hora" },
  { fuente: "horas", cubo_s: 3 * 3_600, nombre: "medias de 3 horas", tramo: "3 horas" },
  { fuente: "horas", cubo_s: 86_400, nombre: "medias diarias", tramo: "un día" },
];

const DIA_S = 86_400;

/**
 * Resolución con la que se lee un tramo de `duracion_s` segundos para `series` cajas. La
 * elige el servidor, igual que el histórico de una estación: lecturas por minuto hasta 2
 * días, medias de 10 min hasta 10 días y de 30 min hasta 31, de 3 h hasta 120 días y
 * diarias a partir de ahí. Dos cosas la hacen más gruesa:
 * - `recortado`: la retención ya borró filas por minuto de ese tramo, así que se leen los
 *   resúmenes por hora (medias horarias como muy fino);
 * - el tope de puntos: entre todas las cajas no pasan de `PUNTOS_MAXIMOS`.
 * Las diarias son lo más grueso que hay, quepan o no.
 */
export function resolucionPara(duracion_s: number, series = 1, recortado = false): Resolucion {
  let i = duracion_s <= 2 * DIA_S ? 0 : duracion_s <= 10 * DIA_S ? 1 : duracion_s <= 31 * DIA_S ? 2 : duracion_s <= 120 * DIA_S ? 4 : 5;
  if (recortado && RESOLUCIONES[i].fuente === "lecturas") i = 3;
  const porSerie = Math.floor(PUNTOS_MAXIMOS / Math.max(1, series));
  while (i < RESOLUCIONES.length - 1 && duracion_s / RESOLUCIONES[i].cubo_s > porSerie) i += 1;
  return RESOLUCIONES[i];
}

/**
 * Resolución de la vista de banda (la de por defecto): la más fina con la que cada serie no
 * pasa de `PUNTOS_BANDA` puntos. Media de 10 minutos en 24 h, horaria en 7 días, de 3 h en
 * 30 días y diaria en 90 días y un año; al acercar baja hasta el minuto (unas 5 h o menos).
 * Con `recortado`, como en `resolucionPara`, nada más fino que los resúmenes por hora.
 * «Comparar cajas» pide menos `puntos` (`PUNTOS_REJILLA`).
 */
export function resolucionBanda(duracion_s: number, recortado = false, puntos = PUNTOS_BANDA): Resolucion {
  const i = RESOLUCIONES.findIndex(
    (r) => (!recortado || r.fuente === "horas") && duracion_s / r.cubo_s <= puntos,
  );
  return RESOLUCIONES[i === -1 ? RESOLUCIONES.length - 1 : i];
}

// --- Acercar, alejar y desplazar ----------------------------------------------------------

/**
 * El tramo acercado que de verdad se enseña: recortado al rango y con el ancho mínimo.
 * `null` si no hay acercamiento, si cae fuera del rango o si lo abarca entero.
 */
export function ajustarZoom(zoom: Ventana | null, rango: Ventana): Ventana | null {
  if (zoom === null) return null;
  const total = rango.hasta_s - rango.desde_s;
  let desde_s = Math.max(rango.desde_s, Math.floor(zoom.desde_s));
  let hasta_s = Math.min(rango.hasta_s, Math.ceil(zoom.hasta_s));
  if (hasta_s <= desde_s) return null;
  const minimo = Math.min(ZOOM_MINIMO_S, total);
  if (hasta_s - desde_s < minimo) {
    // Se ensancha alrededor de su centro, sin salirse del rango.
    const centro = (desde_s + hasta_s) / 2;
    desde_s = Math.round(Math.min(Math.max(rango.desde_s, centro - minimo / 2), rango.hasta_s - minimo));
    hasta_s = desde_s + minimo;
  }
  return desde_s <= rango.desde_s && hasta_s >= rango.hasta_s ? null : { desde_s, hasta_s };
}

/** A la mitad, alrededor del centro de lo que se ve. `null` si ya no se puede acercar más. */
export function acercar(visible: Ventana, rango: Ventana): Ventana | null {
  const ancho = visible.hasta_s - visible.desde_s;
  if (ancho <= Math.min(ZOOM_MINIMO_S, rango.hasta_s - rango.desde_s)) return null;
  const centro = (visible.desde_s + visible.hasta_s) / 2;
  return ajustarZoom({ desde_s: centro - ancho / 4, hasta_s: centro + ancho / 4 }, rango);
}

/** Al doble, alrededor del centro. `null` cuando eso ya es el rango entero (se quita el acercamiento). */
export function alejar(visible: Ventana, rango: Ventana): Ventana | null {
  const ancho = Math.min(rango.hasta_s - rango.desde_s, (visible.hasta_s - visible.desde_s) * 2);
  const centro = (visible.desde_s + visible.hasta_s) / 2;
  const desde_s = Math.round(Math.min(Math.max(rango.desde_s, centro - ancho / 2), rango.hasta_s - ancho));
  return ajustarZoom({ desde_s, hasta_s: desde_s + ancho }, rango);
}

/** Medio ancho hacia atrás (-1) o hacia delante (1), sin salirse del rango. `null` si ya está en el borde. */
export function desplazar(visible: Ventana, rango: Ventana, sentido: -1 | 1): Ventana | null {
  const ancho = visible.hasta_s - visible.desde_s;
  const desde_s = Math.round(
    Math.min(Math.max(rango.desde_s, visible.desde_s + (sentido * ancho) / 2), rango.hasta_s - ancho),
  );
  if (desde_s === visible.desde_s) return null;
  return { desde_s, hasta_s: desde_s + ancho };
}

/**
 * El tramo elegido al arrastrar entre dos posiciones `x` (0–1 a lo ancho de la gráfica)
 * sobre lo que se ve. `null` si el arrastre es demasiado corto para ser a propósito.
 */
export function tramoArrastrado(visible: Ventana, x0: number, x1: number): Ventana | null {
  const a = Math.min(Math.max(0, Math.min(x0, x1)), 1);
  const b = Math.min(Math.max(0, Math.max(x0, x1)), 1);
  if (b - a < 0.01) return null;
  const ancho = visible.hasta_s - visible.desde_s;
  return { desde_s: Math.round(visible.desde_s + a * ancho), hasta_s: Math.round(visible.desde_s + b * ancho) };
}

// --- Marcas -----------------------------------------------------------------------------

export const TIPOS_MARCA = {
  fase: "Cambio de fase",
  cosecha: "Cosecha",
  traslado: "Traslado",
  incidencia: "Incidencia",
  alerta: "Alerta",
  nota: "Nota",
} as const;

export type TipoMarca = keyof typeof TIPOS_MARCA;

export interface MarcaExplorador {
  /** Segundos Unix. */
  t: number;
  tipo: TipoMarca;
  /** Lo que se lee al señalarla: «Fase: fructificación», «Alerta: humedad baja». Ya lleva el tipo delante: no se antepone otra vez (lista de marcas de /graficas). */
  texto: string;
  /** Caja a la que pertenece (en una gráfica por caja, solo sale en la suya). */
  estacion_id: number;
}

/** Orden de importancia: lo último es lo primero que se deja fuera si hay demasiadas. */
const PRIORIDAD: readonly TipoMarca[] = ["fase", "cosecha", "traslado", "incidencia", "alerta", "nota"];

/**
 * Deja como mucho `maximo` marcas, ordenadas por tiempo. Si sobran, se quedan las más
 * importantes (fases y cosechas antes que alertas y notas) y, de cada tipo, las más
 * recientes. `omitidas` dice cuántas no se dibujan.
 */
export function acotarMarcas<M extends Pick<MarcaExplorador, "t" | "tipo">>(
  marcas: M[],
  maximo = MARCAS_MAXIMAS,
): { marcas: M[]; omitidas: number } {
  const porTiempo = (a: M, b: M) => a.t - b.t;
  if (marcas.length <= maximo) return { marcas: [...marcas].sort(porTiempo), omitidas: 0 };
  const elegidas = [...marcas]
    .sort((a, b) => PRIORIDAD.indexOf(a.tipo) - PRIORIDAD.indexOf(b.tipo) || b.t - a.t)
    .slice(0, Math.max(0, maximo));
  return { marcas: elegidas.sort(porTiempo), omitidas: marcas.length - elegidas.length };
}

/**
 * Las marcas de varias cajas para una sola gráfica: la misma (un traslado sale en la caja
 * de la que se va y en la de llegada) se queda una vez.
 */
export function marcasSinRepetir<M extends Pick<MarcaExplorador, "t" | "tipo" | "texto">>(marcas: M[]): M[] {
  const vistas = new Set<string>();
  return marcas.filter((m) => {
    const clave = `${m.t}|${m.tipo}|${m.texto}`;
    if (vistas.has(clave)) return false;
    vistas.add(clave);
    return true;
  });
}

// --- Tabla alternativa --------------------------------------------------------------------

export type Periodo = "hora" | "dia" | "mes";

const NOMBRE_PERIODO: Record<Periodo, string> = { hora: "cada hora", dia: "cada día", mes: "cada mes" };

/** Filas que como mucho lleva la tabla de una gráfica. */
export const FILAS_MAXIMAS = 400;

/** Inicio (s) de la hora, el día o el mes de reloj de `zona` que contiene `t`. */
function inicioPeriodo(t: number, periodo: Periodo, zona: string): number {
  const p = partesLocales(t, zona);
  if (periodo === "hora") return t - p.minuto * 60 - p.segundo;
  // Clave estable por día o mes locales; no hace falta que sea su medianoche exacta.
  return Date.UTC(p.anio, p.mes - 1, periodo === "dia" ? p.dia : 1) / 1000;
}

export interface TablaSeries {
  periodo: Periodo;
  /** «cada hora», «cada día» o «cada mes». */
  nombre: string;
  /** Una fila por periodo con algún dato: su etiqueta y la media de cada serie (o `null`). */
  filas: { t: number; etiqueta: string; medias: (number | null)[] }[];
}

/**
 * La tabla que acompaña a una gráfica: la media de cada serie por hora, por día o por mes
 * de reloj de `zona`, el periodo más fino que no es menor que el cubo y cabe en
 * `FILAS_MAXIMAS` filas. Los datos completos están en el CSV.
 */
export function tablaSeries(series: PuntoSerie[][], visible: Ventana, cubo_s: number, zona: string): TablaSeries {
  const duracion = visible.hasta_s - visible.desde_s;
  const periodo: Periodo =
    cubo_s <= 3_600 && duracion / 3_600 <= FILAS_MAXIMAS ? "hora" : duracion / DIA_S <= FILAS_MAXIMAS ? "dia" : "mes";
  const celdas = new Map<number, { t: number; suma: number[]; n: number[] }>();
  series.forEach((serie, i) => {
    for (const p of serie) {
      if (p.v === null || !Number.isFinite(p.v)) continue;
      const clave = inicioPeriodo(p.t, periodo, zona);
      let c = celdas.get(clave);
      if (!c) {
        c = { t: p.t, suma: series.map(() => 0), n: series.map(() => 0) };
        celdas.set(clave, c);
      }
      c.t = Math.min(c.t, p.t);
      c.suma[i] += p.v;
      c.n[i] += 1;
    }
  });
  const formato = formatoFecha(periodo === "hora" ? "cortaHora" : periodo === "dia" ? "fecha" : "mes", zona);
  const filas = [...celdas.entries()]
    .sort(([a], [b]) => a - b)
    .map(([clave, c]) => ({
      t: clave,
      etiqueta: formato.format(new Date((periodo === "hora" ? clave : c.t) * 1000)),
      medias: c.suma.map((s, i) => (c.n[i] > 0 ? s / c.n[i] : null)),
    }));
  return { periodo, nombre: NOMBRE_PERIODO[periodo], filas };
}
