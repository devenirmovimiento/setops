// El inicio con muchas cajas (src/app/panel-inicio.tsx): el resumen de estados que filtra la
// lista, el orden por gravedad, los grupos por zona, las dos densidades («tarjetas» y
// «compacta») y el tope de «Qué toca ahora». Sin React ni base de datos: recibe lo que la
// página ya ha leído, para poder probarlo (tests/inicio.test.ts).
//
// Los cinco estados del resumen salen del estado general de cada caja
// (src/lib/estado-general.ts) y de su conexión, con las mismas formas (✓ ▲ ✕ ‖ ○):
// - `incidencia` (✕): algo grave en una caja que responde;
// - `aviso` (▲): avisos o un mantenimiento vencido, nada grave;
// - `sin-conexion` (○): no responde, o aún no ha llegado su primer estado;
// - `parada` (‖): en pausa de mantenimiento o fuera de servicio;
// - `bien` (✓): en orden, sin nada pendiente. Es la misma cuenta que «sin nada pendiente» en la
//   pared en mosaico: el criterio está en un solo sitio, `estadoDeCaja`.
// Una caja que no responde es «grave» en su chip («No responde») y aquí cuenta como «sin
// conexión»: no se sabe qué le pasa por dentro, y lo que hay que hacer es otra cosa (mirar la
// red o la corriente, no la caja).

import { FORMA_NIVEL, type EstadoGeneralCaja } from "./estado-general";
import type { ElementoQueToca } from "./que-toca";
import { enlaceCon } from "./vista";
import { agruparPorZona, type Zona } from "./zonas";
import { UMBRAL_COMPACTA, UMBRAL_TIRA } from "./umbrales-cajas";

export type EstadoResumen = "incidencia" | "aviso" | "sin-conexion" | "parada" | "bien";

type Conexion = "conectada" | "desconectada" | "comprobando";

/** Los estados por gravedad (el orden de la lista) con su forma y cómo se dicen (`antes` + `corto`: «con aviso»; en estrecho, solo `corto`). */
export const ESTADOS_RESUMEN: readonly { id: EstadoResumen; forma: string; antes: string; corto: string; una: string; varias: string }[] = [
  { id: "incidencia", forma: FORMA_NIVEL.grave, antes: "con ", corto: "incidencia", una: "caja con incidencia", varias: "cajas con incidencia" },
  { id: "aviso", forma: FORMA_NIVEL.aviso, antes: "con ", corto: "aviso", una: "caja con aviso", varias: "cajas con aviso" },
  { id: "sin-conexion", forma: FORMA_NIVEL["sin-datos"], antes: "", corto: "sin conexión", una: "caja sin conexión", varias: "cajas sin conexión" },
  { id: "parada", forma: FORMA_NIVEL.parada, antes: "en ", corto: "pausa", una: "caja en pausa o fuera de servicio", varias: "cajas en pausa o fuera de servicio" },
  { id: "bien", forma: FORMA_NIVEL.bien, antes: "", corto: "bien", una: "caja va bien", varias: "cajas van bien" },
];

const PESO = new Map(ESTADOS_RESUMEN.map((e, i) => [e.id, i]));

/** El estado del resumen de una caja, de su estado general y su conexión. */
export function estadoResumen(general: Pick<EstadoGeneralCaja, "nivel">, conexion: Conexion): EstadoResumen {
  if (conexion === "desconectada" || general.nivel === "sin-datos") return "sin-conexion";
  if (general.nivel === "grave") return "incidencia";
  if (general.nivel === "aviso") return "aviso";
  if (general.nivel === "parada") return "parada";
  return "bien";
}

/** Por gravedad (incidencia, aviso, sin conexión, pausa, bien) y, dentro, en el orden en que venían. */
export function ordenarPorGravedad<C extends { resumen: EstadoResumen }>(cajas: readonly C[]): C[] {
  return cajas
    .map((c, i) => ({ c, i }))
    .sort((a, b) => PESO.get(a.c.resumen)! - PESO.get(b.c.resumen)! || a.i - b.i)
    .map(({ c }) => c);
}

export type CuentaEstados = Record<EstadoResumen, number>;

/** Cuántas cajas hay en cada estado. */
export function contarEstados(cajas: readonly { resumen: EstadoResumen }[]): CuentaEstados {
  const cuenta: CuentaEstados = { incidencia: 0, aviso: 0, "sin-conexion": 0, parada: 0, bien: 0 };
  for (const c of cajas) cuenta[c.resumen]++;
  return cuenta;
}

/** «3 cajas con incidencia», «1 caja va bien»: una cifra del resumen, dicha entera. */
export function textoCuenta(estado: EstadoResumen, n: number): string {
  const e = ESTADOS_RESUMEN.find((x) => x.id === estado)!;
  return `${n} ${n === 1 ? e.una : e.varias}`;
}

/** Parámetro de la dirección con el estado por el que se filtra la lista (`?estado=aviso`). */
export const PARAMETRO_ESTADO = "estado";

/** El filtro de la dirección; `null` (todas) si no es un estado. */
export function leerFiltroEstado(valor: string | string[] | undefined | null): EstadoResumen | null {
  const v = Array.isArray(valor) ? valor[0] : valor;
  return ESTADOS_RESUMEN.find((e) => e.id === v)?.id ?? null;
}

// ------------------------------------------------------------ densidad

export type Densidad = "tarjetas" | "compacta";

/** Parámetro de la dirección con la densidad elegida (`?densidad=compacta`). */
export const PARAMETRO_DENSIDAD = "densidad";
/** Cookie de preferencia con la densidad elegida en este dispositivo. */
export const COOKIE_DENSIDAD = "setops_inicio_densidad";
/** Un año, como las demás preferencias de presentación. */
export const DURACION_DENSIDAD_S = 365 * 24 * 60 * 60;

/** Cuántos elementos enseña «Qué toca ahora» en el inicio; el resto, tras «ver todo». */
export const MAXIMO_QUE_TOCA = 6;

function unaDensidad(valor: unknown): Densidad | null {
  const v = Array.isArray(valor) ? valor[0] : valor;
  return v === "tarjetas" || v === "compacta" ? v : null;
}

/**
 * La densidad con la que se pinta: la de la dirección (alguien acaba de elegirla), la recordada
 * en la cookie o, si nadie ha elegido, «compacta» con más de `UMBRAL_COMPACTA` cajas y
 * «tarjetas» con menos. `elegida` dice si viene de la dirección (entonces se guarda).
 */
export function leerDensidad(parametro: unknown, cookie: unknown, cajas: number): { densidad: Densidad; elegida: boolean } {
  const pedida = unaDensidad(parametro);
  if (pedida) return { densidad: pedida, elegida: true };
  return { densidad: unaDensidad(cookie) ?? (cajas > UMBRAL_COMPACTA ? "compacta" : "tarjetas"), elegida: false };
}

/**
 * Si una caja se pinta en tarjeta. En «compacta», ninguna. En «tarjetas», todas mientras sean
 * pocas; con más de `UMBRAL_COMPACTA`, las que van bien pasan a una fila (lo que no pide nada
 * no ocupa media pantalla), salvo que se haya filtrado por «bien»: quien las pide, las ve enteras.
 */
export function enTarjeta(densidad: Densidad, resumen: EstadoResumen, cajas: number, filtro: EstadoResumen | null): boolean {
  if (densidad === "compacta") return false;
  return cajas <= UMBRAL_COMPACTA || resumen !== "bien" || filtro === "bien";
}

// ------------------------------------------------------------ grupos por zona

export interface GrupoInicio<C> {
  /** La zona; `null`, las cajas sin zona (o todas, si no hay zonas). */
  zona: Zona | null;
  /** Las del grupo que pasan el filtro, por gravedad. */
  cajas: C[];
  /** La cuenta del grupo entero, sin filtrar. */
  cuenta: CuentaEstados;
  total: number;
}

/**
 * Las cajas del inicio en sus grupos: por zona en su orden (las sin zona, al final) y, dentro,
 * por gravedad. Sin zonas, un solo grupo. Con `filtro`, solo las de ese estado; los grupos que
 * se quedan sin ninguna no salen.
 */
export function gruposInicio<C extends { resumen: EstadoResumen; estacion: { zona_id: number | null } }>(
  cajas: readonly C[],
  zonas: readonly Zona[],
  filtro: EstadoResumen | null = null,
): GrupoInicio<C>[] {
  const porZona = agruparPorZona(
    cajas.map((c) => ({ c, zona_id: c.estacion.zona_id })),
    zonas,
  );
  return porZona
    .map((g) => {
      const todas = g.estaciones.map((x) => x.c);
      return {
        zona: g.zona,
        cajas: ordenarPorGravedad(filtro ? todas.filter((c) => c.resumen === filtro) : todas),
        cuenta: contarEstados(todas),
        total: todas.length,
      };
    })
    .filter((g) => g.cajas.length > 0);
}

// ------------------------------------------------------------ la tira del móvil

/** Líneas de la tira con más de `UMBRAL_TIRA` cajas: con ellas, lo primero de «Qué toca ahora» sigue entrando en la primera pantalla. */
export const MAXIMO_TIRA = 3;

export interface TiraCajas<C> {
  visibles: C[];
  /** Las que no salen: las que piden atención, las que van bien y, de estas, las que tienen una medida fuera de consigna. */
  resto: { atencion: number; enOrden: number; fuera: number };
}

/**
 * Las cajas de la tira que abre el inicio en el móvil, por gravedad. Hasta `UMBRAL_TIRA`,
 * todas, y una medida que entra y sale de su banda (`fuera`) no las cambia de sitio bajo el dedo;
 * con más, las `MAXIMO_TIRA` primeras de las que no van bien y, detrás, de las que están fuera de consigna. «En orden» es
 * lo mismo que en la franja de estados: una medida suelta fuera de su banda no lo cambia
 * (src/lib/estado-general.ts), así que se cuenta aparte.
 */
export function tiraCajas<C extends { resumen: EstadoResumen; fuera: boolean }>(cajas: readonly C[]): TiraCajas<C> {
  const orden = ordenarPorGravedad(cajas);
  const atencion = orden.filter((c) => c.resumen !== "bien");
  const fuera = orden.filter((c) => c.resumen === "bien" && c.fuera);
  const enOrden = orden.filter((c) => c.resumen === "bien" && !c.fuera);
  const visibles = cajas.length <= UMBRAL_TIRA ? orden : [...atencion, ...fuera].slice(0, MAXIMO_TIRA);
  const ocultas = (lista: readonly C[]) => lista.filter((c) => !visibles.includes(c)).length;
  return { visibles, resto: { atencion: ocultas(atencion), enOrden: ocultas(fuera) + ocultas(enOrden), fuera: ocultas(fuera) } };
}

/** «y 24 en orden», «y 5 por mirar · 22 en orden (19 fuera de consigna)», «Las 8 cajas, en orden»; `null` si salen todas. */
export function textoRestoTira({ visibles, resto }: TiraCajas<unknown>): string | null {
  if (visibles.length === 0) return resto.enOrden > 0 ? `Las ${resto.enOrden} cajas, en orden` : null;
  const partes = [
    resto.atencion > 0 ? `${resto.atencion} por mirar` : null,
    resto.enOrden > 0 ? `${resto.enOrden} en orden${resto.fuera > 0 ? ` (${resto.fuera} fuera de consigna)` : ""}` : null,
  ].filter(Boolean);
  return partes.length > 0 ? `y ${partes.join(" · ")}` : null;
}

// ------------------------------------------------------------ «Qué toca ahora» con tope

/** Cuántos asuntos de los del inicio se ven en el móvil sin pulsar «Ver los N» (el CSS esconde los demás). */
export const MAXIMO_QUE_TOCA_MOVIL = 3;

/** Parámetro de la dirección que enseña la cola entera (`?cola=entera`): el «Ver los N» del móvil. */
export const PARAMETRO_COLA = "cola";
export const COLA_ENTERA = "entera";

export interface QueTocaRecortada {
  visibles: ElementoQueToca[];
  /** Lo que no cabe: cuántas tareas y cuántas cosas de las cajas (o de la web). */
  resto: { tareas: number; alertas: number };
}

/** Los primeros `maximo` de la cola (que ya viene por urgencia) y la cuenta de lo que queda fuera. */
export function recortarQueToca(cola: readonly ElementoQueToca[], maximo: number = MAXIMO_QUE_TOCA): QueTocaRecortada {
  const fuera = cola.slice(maximo);
  const tareas = fuera.filter((e) => e.tipo === "tarea").length;
  return { visibles: cola.slice(0, maximo), resto: { tareas, alertas: fuera.length - tareas } };
}

/** «y 12 más: 9 tareas y 3 de las cajas»; `null` si cabe todo. */
export function textoResto(resto: QueTocaRecortada["resto"]): string | null {
  const total = resto.tareas + resto.alertas;
  if (total === 0) return null;
  const partes = [
    resto.tareas > 0 ? `${resto.tareas} ${resto.tareas === 1 ? "tarea" : "tareas"}` : null,
    resto.alertas > 0 ? `${resto.alertas} de las cajas` : null,
  ].filter(Boolean);
  return `Y ${total} más: ${partes.join(" y ")}.`;
}

// ------------------------------------------------------------ enlaces

type Parametros = Record<string, string | string[] | undefined>;

/**
 * La dirección del inicio con un parámetro cambiado (`null` lo quita), conservando los demás
 * menos el panel derecho abierto. Con `ancla`, vuelve a ese sitio de la página.
 */
export function hrefInicio(ruta: string, parametros: Parametros, cambio: Record<string, string | null>, ancla?: string): string {
  const siguiente: Parametros = { ...parametros, panel: undefined };
  for (const [clave, valor] of Object.entries(cambio)) siguiente[clave] = valor ?? undefined;
  return enlaceCon(ruta, siguiente, ancla);
}
