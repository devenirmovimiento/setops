// La barra lateral de la web: sus grupos, sus entradas, cuál se marca para cada ruta y el
// orden que le ha dado cada dispositivo. Sin dependencias de React ni de Next: la usan la
// barra (componente cliente) y los tests.
//
// La estructura que se propone (el orden de fábrica):
// - «Día a día»: el panel de los cultivos en marcha, la actividad (lo que ha pasado en todas
//   las cajas y cultivos, src/lib/centro-actividad.ts), las tareas y el calendario.
// - «Cultivos»: los cultivos (y, si son pocos, cada uno de los que están en curso) y el
//   tablero de rendimiento. El flujo de fases, las recetas y las especies son subsecciones de
//   Cultivos (src/lib/secciones-web.ts): conservan sus rutas y marcan «Cultivos».
// - «Estaciones»: cada caja (una sola entrada por caja: su control, su mantenimiento, su
//   configuración y su placa son subsecciones de su página, src/lib/secciones-estacion.ts),
//   «Todas» solo cuando no hay ninguna o son muchas, el explorador de gráficas y las reglas.
// - «Gestión»: el inventario de insumos, los informes, lo del sistema y la referencia (ayuda,
//   novedades, cableado y catálogo de componentes, src/lib/secciones-web.ts).
//
// Cada dispositivo puede reordenarla arrastrando (entradas y grupos, también de un grupo a
// otro): el orden va en una cookie (`COOKIE_ORDEN_NAV`) para que el servidor la pinte ya
// ordenada, y `ordenarNav` lo aplica sobre las entradas de ahora (las estaciones y cultivos
// nuevos caen junto a sus vecinos de fábrica).

import { RUTA_PANEL_DEMO, rutaInicio } from "./demo";
import { PAGINAS_ESTACION } from "./secciones-estacion";

export type GrupoNav = "dia" | "cultivo" | "estaciones" | "gestion";

export const GRUPOS_NAV: readonly { id: GrupoNav; titulo: string }[] = [
  { id: "dia", titulo: "Día a día" },
  { id: "cultivo", titulo: "Cultivos" },
  { id: "estaciones", titulo: "Estaciones" },
  { id: "gestion", titulo: "Gestión" },
];

export interface EntradaNav {
  /** Único en la barra: `panel`, `cultivos`…, `estacion-3`, `cultivo-7`. */
  id: string;
  texto: string;
  href: string;
  grupo: GrupoNav;
  /**
   * Contador junto al texto (el de «Tareas»: vencidas o para hoy; el de «Actividad»: lo
   * importante nuevo); sin él, nada. `clave` identifica lo que cuenta: la barra la recuerda
   * al abrir la entrada y no vuelve a enseñar ese mismo contador (componentes/navegacion.tsx).
   */
  insignia?: { texto: string; etiqueta: string; urgente: boolean; clave?: string };
  /**
   * Lo que va delante en vez del icono en la entrada de una cosa concreta: una estación lleva
   * una cajita con su número (`numerosCajas`: distinto en cada caja) y un cultivo, el dibujo
   * de su especie (componentes/ilustracion.tsx). Sin él, el icono de la entrada.
   */
  distintivo?: { tipo: "caja"; numero: string } | { tipo: "especie"; especie: string };
}

/** Con menos cultivos en curso que estos, cada uno tiene su entrada en la barra. */
export const CULTIVOS_EN_LA_BARRA = 5;

/**
 * Con al menos una estación y menos que estas, cada una tiene su entrada y la lista de todas
 * (`/estaciones`) sobra en la barra: «Todas» solo sale sin ninguna (para darla de alta) o con
 * estas o más. La página sigue existiendo (la enlazan las migas y otras páginas).
 */
export const ESTACIONES_SIN_TODAS = 5;

/**
 * Las entradas de la barra, en el orden de fábrica, con las estaciones dadas de alta y los
 * cultivos en curso. Los cultivos salen, bajo «Cultivos», solo si son menos de
 * `CULTIVOS_EN_LA_BARRA`. Cada estación sale una sola vez, y «Todas» solo sin ninguna o con
 * `ESTACIONES_SIN_TODAS` o más.
 */
export function entradasNav(
  estaciones: readonly { id: number; nombre: string }[] = [],
  cultivos: readonly { id: number; nombre: string; especie?: string }[] = [],
): EntradaNav[] {
  const numeros = numerosCajas(estaciones);
  const enLaBarra = cultivos.length < CULTIVOS_EN_LA_BARRA ? cultivos : [];
  const conTodas = estaciones.length === 0 || estaciones.length >= ESTACIONES_SIN_TODAS;
  return [
    { id: "panel", texto: "Panel", href: rutaInicio(), grupo: "dia" },
    { id: "actividad", texto: "Actividad", href: "/actividad", grupo: "dia" },
    { id: "tareas", texto: "Tareas", href: "/tareas", grupo: "dia" },
    { id: "calendario", texto: "Calendario", href: "/calendario", grupo: "dia" },
    { id: "cultivos", texto: "Cultivos", href: "/cultivos", grupo: "cultivo" },
    ...enLaBarra.map(
      (c): EntradaNav => ({
        id: `cultivo-${c.id}`,
        texto: c.nombre,
        href: `/cultivos/${c.id}`,
        grupo: "cultivo",
        distintivo: { tipo: "especie", especie: c.especie ?? "" },
      }),
    ),
    { id: "rendimiento", texto: "Rendimiento", href: "/rendimiento", grupo: "cultivo" },
    ...(conTodas ? [{ id: "todas", texto: "Todas", href: "/estaciones", grupo: "estaciones" } satisfies EntradaNav] : []),
    ...estaciones.map(
      (e): EntradaNav => ({
        id: `estacion-${e.id}`,
        texto: e.nombre,
        href: `/estaciones/${e.id}`,
        grupo: "estaciones",
        distintivo: { tipo: "caja", numero: numeros.get(e.id)! },
      }),
    ),
    { id: "graficas", texto: "Gráficas", href: "/graficas", grupo: "estaciones" },
    { id: "reglas", texto: "Reglas", href: "/reglas", grupo: "estaciones" },
    { id: "inventario", texto: "Inventario", href: "/inventario", grupo: "gestion" },
    { id: "informes", texto: "Informes", href: "/informes", grupo: "gestion" },
    { id: "sistema", texto: "Sistema", href: "/sistema", grupo: "gestion" },
    { id: "referencia", texto: "Referencia", href: "/referencia/ayuda", grupo: "gestion" },
  ];
}

/**
 * El número de cada caja en la barra, distinto en cada una aunque sus nombres se parezcan
 * («Caja A» y «Caja B» empezaban las dos por «CA»). Si el nombre lleva un número y ninguna
 * otra caja lleva el mismo («Caja 2 · Shiitake» → «2»), ese; si no, el menor que quede libre,
 * en el orden en que llegan las cajas.
 */
export function numerosCajas(estaciones: readonly { id: number; nombre: string }[]): Map<number, string> {
  const delNombre = estaciones.map((e) => /\d{1,3}/.exec(e.nombre)?.[0].replace(/^0+(?=\d)/, "") ?? null);
  const veces = new Map<string, number>();
  for (const n of delNombre) if (n !== null) veces.set(n, (veces.get(n) ?? 0) + 1);
  const numeros = new Map<number, string>();
  const usados = new Set<string>();
  estaciones.forEach((e, i) => {
    const n = delNombre[i];
    if (n !== null && veces.get(n) === 1) {
      numeros.set(e.id, n);
      usados.add(n);
    }
  });
  let siguiente = 1;
  for (const e of estaciones) {
    if (numeros.has(e.id)) continue;
    while (usados.has(String(siguiente))) siguiente++;
    numeros.set(e.id, String(siguiente));
    usados.add(String(siguiente));
  }
  return numeros;
}

/* ---------- Orden propio de cada dispositivo ---------- */

/** Cookie con el orden de la barra que ha elegido el dispositivo. */
export const COOKIE_ORDEN_NAV = "setops_orden_nav";

/** Un año, como el tema: es una preferencia de presentación. */
export const DURACION_ORDEN_NAV_S = 365 * 24 * 60 * 60;

/** El orden guardado: los grupos en su orden, cada uno con los `id` de sus entradas. */
export type OrdenNav = { grupo: GrupoNav; entradas: string[] }[];

/** Un grupo de la barra ya ordenado, con sus entradas. */
export interface GrupoOrdenado {
  id: GrupoNav;
  titulo: string;
  entradas: EntradaNav[];
}

const ES_GRUPO = new Set<string>(GRUPOS_NAV.map((g) => g.id));
const ID_ENTRADA = /^[a-z]+(?:-\d+)?$/;

/**
 * Interpreta el valor de la cookie (`grupo:id,id|grupo:id…`, compacto para que quepa con
 * muchas cajas). Lo que no se entiende se descarta: un valor roto es el orden de fábrica.
 */
export function leerOrdenNav(valor: unknown): OrdenNav | null {
  if (typeof valor !== "string" || valor === "" || valor.length > 3000) return null;
  const orden: OrdenNav = [];
  const vistas = new Set<string>();
  for (const parte of valor.split("|")) {
    const [grupo, lista = ""] = parte.split(":");
    if (!ES_GRUPO.has(grupo) || orden.some((g) => g.grupo === grupo)) continue;
    const entradas: string[] = [];
    for (const id of lista.split(",")) {
      if (!ID_ENTRADA.test(id) || vistas.has(id)) continue;
      vistas.add(id);
      entradas.push(id);
    }
    orden.push({ grupo: grupo as GrupoNav, entradas });
  }
  return orden.length > 0 ? orden : null;
}

/** El valor de la cookie para un orden (lo inverso de `leerOrdenNav`). */
export function escribirOrdenNav(orden: OrdenNav): string {
  return orden.map((g) => `${g.grupo}:${g.entradas.join(",")}`).join("|");
}

/** El orden de unos grupos ya ordenados, para guardarlo. */
export function ordenDe(grupos: readonly Pick<GrupoOrdenado, "id" | "entradas">[]): OrdenNav {
  return grupos.map((g) => ({ grupo: g.id, entradas: g.entradas.map((e) => e.id) }));
}

/**
 * Las entradas repartidas en sus grupos, en el orden guardado o, sin él, en el de fábrica.
 * Del guardado se respeta todo lo que sigue existiendo; lo que no estaba (una caja o un
 * cultivo nuevos, una entrada que trae una versión nueva de la web) se coloca detrás de la
 * entrada que tiene delante en el orden de fábrica, esté donde esté ahora; si es la primera
 * de su grupo, al principio de él. Los grupos que no estaban van al final. Una entrada
 * movida a otro grupo cambia su `grupo`. Los grupos vacíos se quedan (son donde soltar).
 */
export function ordenarNav(entradas: readonly EntradaNav[], orden: OrdenNav | null = null): GrupoOrdenado[] {
  const porId = new Map(entradas.map((e) => [e.id, e]));
  const grupos: { id: GrupoNav; ids: string[] }[] = (orden ?? []).map((g) => ({
    id: g.grupo,
    ids: g.entradas.filter((id) => porId.has(id)),
  }));
  for (const g of GRUPOS_NAV) if (!grupos.some((x) => x.id === g.id)) grupos.push({ id: g.id, ids: [] });
  const colocadas = new Set(grupos.flatMap((g) => g.ids));
  entradas.forEach((e, i) => {
    if (colocadas.has(e.id)) return;
    const anterior = i > 0 && entradas[i - 1].grupo === e.grupo ? entradas[i - 1].id : null;
    const donde = anterior ? grupos.find((g) => g.ids.includes(anterior)) : undefined;
    if (donde && anterior) donde.ids.splice(donde.ids.indexOf(anterior) + 1, 0, e.id);
    else grupos.find((g) => g.id === e.grupo)!.ids.unshift(e.id);
    colocadas.add(e.id);
  });
  return grupos.map((g) => ({
    id: g.id,
    titulo: GRUPOS_NAV.find((x) => x.id === g.id)!.titulo,
    entradas: g.ids.map((id) => ({ ...porId.get(id)!, grupo: g.id })),
  }));
}

/**
 * Mueve una entrada (`tipo: "entrada"`) o un grupo (`tipo: "grupo"`) delante de `antesDe`
 * (otra entrada u otro grupo; `null`, al final). Una entrada se suelta en `grupo`. Devuelve
 * los grupos nuevos; si el movimiento no tiene sentido, los mismos.
 */
export function moverEnNav(
  grupos: readonly GrupoOrdenado[],
  movimiento:
    | { tipo: "entrada"; id: string; grupo: GrupoNav; antesDe: string | null }
    | { tipo: "grupo"; id: GrupoNav; antesDe: GrupoNav | null },
): GrupoOrdenado[] {
  if (movimiento.tipo === "grupo") {
    const g = grupos.find((x) => x.id === movimiento.id);
    if (!g || movimiento.antesDe === movimiento.id) return [...grupos];
    const resto = grupos.filter((x) => x.id !== movimiento.id);
    const i = movimiento.antesDe === null ? resto.length : resto.findIndex((x) => x.id === movimiento.antesDe);
    if (i < 0) return [...grupos];
    return [...resto.slice(0, i), g, ...resto.slice(i)];
  }
  const { id, grupo, antesDe } = movimiento;
  const entrada = grupos.flatMap((g) => g.entradas).find((e) => e.id === id);
  if (!entrada || antesDe === id || !grupos.some((g) => g.id === grupo)) return [...grupos];
  const sin = grupos.map((g) => ({ ...g, entradas: g.entradas.filter((e) => e.id !== id) }));
  return sin.map((g) => {
    if (g.id !== grupo) return g;
    const i = antesDe === null ? g.entradas.length : g.entradas.findIndex((e) => e.id === antesDe);
    const pos = i < 0 ? g.entradas.length : i;
    return { ...g, entradas: [...g.entradas.slice(0, pos), { ...entrada, grupo }, ...g.entradas.slice(pos)] };
  });
}

/**
 * Para el teclado (Alt+Mayús+↑/↓ con el foco en una entrada): sube o baja la entrada un
 * puesto; al pasar del borde de su grupo, entra en el de al lado. `null` si no se puede.
 */
export function desplazarEnNav(grupos: readonly GrupoOrdenado[], id: string, sentido: -1 | 1): GrupoOrdenado[] | null {
  const gi = grupos.findIndex((g) => g.entradas.some((e) => e.id === id));
  if (gi < 0) return null;
  const g = grupos[gi];
  const i = g.entradas.findIndex((e) => e.id === id);
  if (sentido === -1 && i > 0) return moverEnNav(grupos, { tipo: "entrada", id, grupo: g.id, antesDe: g.entradas[i - 1].id });
  if (sentido === 1 && i < g.entradas.length - 1) {
    const despues = g.entradas[i + 2]?.id ?? null;
    return moverEnNav(grupos, { tipo: "entrada", id, grupo: g.id, antesDe: despues });
  }
  const vecino = grupos[gi + sentido];
  if (!vecino) return null;
  // Al grupo de arriba entra por el final; al de abajo, por el principio.
  return moverEnNav(grupos, { tipo: "entrada", id, grupo: vecino.id, antesDe: sentido === -1 ? null : (vecino.entradas[0]?.id ?? null) });
}

/**
 * Para los botones «Subir» y «Bajar» de un grupo (modo «Ordenar» de la barra, pensado para
 * el dedo): el grupo cambia de puesto con el de al lado. `null` si ya está en el borde.
 */
export function desplazarGrupoEnNav(grupos: readonly GrupoOrdenado[], id: GrupoNav, sentido: -1 | 1): GrupoOrdenado[] | null {
  const i = grupos.findIndex((g) => g.id === id);
  if (i < 0) return null;
  const vecino = grupos[i + sentido];
  if (!vecino) return null;
  // Al subir se pone delante del de arriba; al bajar, delante del que va detrás del de abajo.
  const antesDe = sentido === -1 ? vecino.id : (grupos[i + 2]?.id ?? null);
  return moverEnNav(grupos, { tipo: "grupo", id, antesDe });
}

/** ¿El orden es el de fábrica? (Entonces no hace falta el botón de restablecerlo.) */
export function esOrdenDeFabrica(grupos: readonly GrupoOrdenado[], entradas: readonly EntradaNav[]): boolean {
  return escribirOrdenNav(ordenDe(grupos)) === escribirOrdenNav(ordenDe(ordenarNav(entradas)));
}

/** ¿La ruta es `base` o algo debajo de ella? (`/cultivos/3` sí; `/cultivosx` no). */
function bajo(ruta: string, base: string): boolean {
  return ruta === base || ruta.startsWith(`${base}/`);
}

/**
 * `id` de la entrada que se marca como actual para una ruta, o `null` si no es de ninguna
 * (`/entrar`, una que no existe). Todo lo de una estación (sus subsecciones, sus eventos,
 * quitarla y la ficha de su placa) marca su entrada.
 */
export function entradaActiva(ruta: string | null | undefined, entradas: readonly Pick<EntradaNav, "id">[] = []): string | null {
  if (!ruta) return null;
  // Sin consulta ni ancla, y sin la barra final que puede traer.
  const limpia = ruta.replace(/[?#].*$/, "").replace(/(.)\/+$/, "$1");
  if (limpia === "/" || limpia === RUTA_PANEL_DEMO) return "panel";
  if (bajo(limpia, "/actividad")) return "actividad";
  if (bajo(limpia, "/tareas")) return "tareas";
  if (bajo(limpia, "/calendario")) return "calendario";
  // La página de un cultivo marca su propia entrada, si la tiene en la barra (`entradas`).
  const cultivo = /^\/cultivos\/(\d+)(?:\/|$)/.exec(limpia);
  if (cultivo && entradas.some((e) => e.id === `cultivo-${cultivo[1]}`)) return `cultivo-${cultivo[1]}`;
  // Flujo de fases, «Especies y recetas» y «Perfiles» son subsecciones de Cultivos fuera de /cultivos
  // (/especies, que redirige a /recetas, también).
  if (bajo(limpia, "/cultivos") || bajo(limpia, "/flujo") || bajo(limpia, "/recetas") || bajo(limpia, "/especies") || bajo(limpia, "/perfiles")) {
    return "cultivos";
  }
  if (bajo(limpia, "/rendimiento")) return "rendimiento";
  if (bajo(limpia, "/graficas")) return "graficas";
  if (bajo(limpia, "/informes")) return "informes";
  if (bajo(limpia, "/inventario")) return "inventario";
  if (bajo(limpia, "/reglas")) return "reglas";
  // La ficha de una placa es una subsección de su estación.
  const placa = /^\/placas\/(\d+)(?:\/|$)/.exec(limpia);
  if (placa) return `estacion-${placa[1]}`;
  // Lo que fue de Sistema y redirige a Referencia (next.config.ts) marca ya su destino.
  if (bajo(limpia, "/referencia") || bajo(limpia, "/cableado") || limpia === "/construir" || limpia === "/empezar" || ["/sistema/ayuda", "/sistema/novedades"].includes(limpia) || bajo(limpia, "/sistema/componentes")) {
    return "referencia";
  }
  if (bajo(limpia, "/sistema")) return "sistema";
  if (limpia === "/estaciones") return "todas";
  // Todo lo que cuelga de una estación es de su única entrada.
  const estacion = /^\/estaciones\/(\d+)(?:\/|$)/.exec(limpia);
  if (estacion) return `estacion-${estacion[1]}`;
  return null;
}

/** El grupo de fábrica de la entrada actual, para decir en qué parte de la web se está. */
export function grupoActivo(ruta: string | null | undefined): GrupoNav | null {
  const id = entradaActiva(ruta);
  if (id === null) return null;
  if (id.startsWith("estacion-")) return "estaciones";
  return entradasNav().find((e) => e.id === id)?.grupo ?? "cultivo";
}

/**
 * La barra se puede plegar para dejar más sitio al contenido: quedan los iconos (y, de cada
 * estación y cultivo, su distintivo). La preferencia va en una cookie, como el tema, para que el servidor
 * la pinte ya plegada en el primer HTML, sin parpadeo.
 */
export const COOKIE_BARRA = "setops_barra";
export type Barra = "abierta" | "plegada";

/** Interpreta el valor de la cookie o del formulario; cualquier otra cosa es «abierta». */
export function leerBarra(valor: unknown): Barra {
  return valor === "plegada" ? "plegada" : "abierta";
}

/**
 * Contador de la entrada «Tareas»: cuántas hay vencidas o para hoy, con su texto para
 * lectores de pantalla; `undefined` si no hay ninguna. `urgente` si alguna está vencida.
 */
export function insigniaTareas(r: { vencidas: number; hoy: number }): EntradaNav["insignia"] {
  const n = r.vencidas + r.hoy;
  if (n <= 0) return undefined;
  const partes = [
    r.vencidas > 0 ? (r.vencidas === 1 ? "1 vencida" : `${r.vencidas} vencidas`) : "",
    r.hoy > 0 ? `${r.hoy} para hoy` : "",
  ].filter(Boolean);
  return { texto: String(n), etiqueta: `${n === 1 ? "1 tarea" : `${n} tareas`}: ${partes.join(" y ")}`, urgente: r.vencidas > 0 };
}

/**
 * El enlace de una estación en la barra, estando en `ruta`: si se está en una subsección de
 * otra estación (`/estaciones/4/historico`), lleva a la misma subsección de esta
 * (`/estaciones/5/historico`): comparar el histórico o la configuración de dos cajas no
 * obliga a volver a elegir la pestaña. En cualquier otro sitio, `href` tal cual.
 */
export function hrefEstacionEn(ruta: string | null, href: string): string {
  const destino = /^\/estaciones\/(\d+)$/.exec(href);
  const aqui = ruta ? /^\/estaciones\/(\d+)(\/[a-z-]+)$/.exec(ruta) : null;
  if (!destino || !aqui || destino[1] === aqui[1]) return href;
  const sufijo = aqui[2];
  return PAGINAS_ESTACION.some((p) => p.sufijo === sufijo) ? `${href}${sufijo}` : href;
}

/**
 * Contador de la entrada de una estación: cuántas alertas pendientes tiene (activas y sin
 * posponer, `alertasPendientes`), con su texto para lectores de pantalla; `undefined` si
 * ninguna. `urgente` si alguna es grave. Así el «2 alertas activas» de arriba dice de qué caja.
 */
export function insigniaEstacion(alertas: readonly { gravedad: string }[]): EntradaNav["insignia"] {
  const n = alertas.length;
  if (n <= 0) return undefined;
  return { texto: String(n), etiqueta: n === 1 ? "1 alerta activa" : `${n} alertas activas`, urgente: alertas.some((a) => a.gravedad === "grave") };
}

/**
 * Cookie con lo que se ha visto de la actividad (`corte.visto`, segundos Unix;
 * src/lib/centro-actividad.ts). La escribe el navegador mientras está en /actividad
 * (componentes/marcar-actividad.tsx). Es del dispositivo, como el tema y la barra: la web no
 * tiene cuentas.
 */
export const COOKIE_ACTIVIDAD = "setops_actividad";

/**
 * Marca de «Actividad»: cuánto hay de importante (alertas, incidencias, desconexiones) desde
 * la última visita a /actividad; `undefined` si nada. No es el contador de alertas activas:
 * una alerta ya resuelta también es una novedad si no se ha visto. `ultima` (la fecha de lo
 * más reciente) es la clave: al abrir la actividad la barra la oculta hasta que llegue otra.
 */
export function insigniaActividad(r: { n: number; ultima: number | null }): EntradaNav["insignia"] {
  if (r.n <= 0) return undefined;
  const texto = r.n > 99 ? "99+" : String(r.n);
  return {
    texto,
    etiqueta: `${r.n === 1 ? "1 novedad importante" : `${r.n} novedades importantes`} desde tu última visita`,
    urgente: true,
    clave: String(r.ultima ?? ""),
  };
}

/**
 * Títulos de la pestaña del navegador: el de las páginas sin título propio y la plantilla de
 * las que sí lo tienen (`%s` es el suyo). Con alertas pendientes empiezan por «(N)», para
 * verlas con la web en segundo plano; sin ninguna, quedan como siempre.
 */
export function titulosPestana(pendientes: number): { default: string; template: string } {
  const prefijo = pendientes > 0 ? `(${pendientes}) ` : "";
  return { default: `${prefijo}setops`, template: `${prefijo}%s · setops` };
}

/** «Hay 1 alerta activa y 1 pospuesta.»: las pendientes como la barra, las pospuestas aparte. */
export function textoEstadoAlertas(activas: number, pospuestas: number): string {
  const pos = pospuestas === 1 ? "1 pospuesta" : `${pospuestas} pospuestas`;
  if (activas === 0) return pospuestas === 0 ? "Ahora no hay ninguna alerta activa." : `Ahora no hay ninguna alerta activa; ${pos}.`;
  const act = activas === 1 ? "1 alerta activa" : `${activas} alertas activas`;
  return pospuestas === 0 ? `Hay ${act}.` : `Hay ${act} y ${pos}.`;
}

/** Texto del contador de alertas de la barra; vacío si no hay ninguna. */
export function textoContadorAlertas(n: number): string {
  if (n <= 0) return "";
  return n === 1 ? "1 alerta activa" : `${n} alertas activas`;
}
