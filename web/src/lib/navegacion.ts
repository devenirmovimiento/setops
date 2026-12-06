// La barra lateral de la web: sus grupos, sus entradas y cuál se marca para cada ruta. Sin
// dependencias de React ni de Next: la usan la barra (componente cliente) y los tests.
//
// Los grupos separan lo que se hace a diario de lo que se toca de vez en cuando:
// - «Cultivo»: el panel de los cultivos en marcha, la actividad (lo que ha pasado en todas
//   las cajas y cultivos, src/lib/centro-actividad.ts), el flujo de fases, las tareas, el calendario, los cultivos (y, si son
//   pocos, cada uno de los que están en curso), las recetas, las especies y el tablero de
//   rendimiento.
// - «Estaciones»: cómo está cada caja ahora y su histórico (lo que se mira para controlar), y
//   el explorador de gráficas de todas ellas.
// - «Mantenimiento y configuración»: el mantenimiento, la configuración y el registro de
//   cada caja, el inventario de insumos, las reglas («cuando pase esto, haz esto»), las placas
//   (el hardware de cada una), los informes y lo del sistema.
// Cada estación sale dos veces, una en cada uno de los dos últimos: son sus dos mitades
// (src/lib/secciones-estacion.ts).

export type GrupoNav = "cultivo" | "estaciones" | "mantenimiento";

export const GRUPOS_NAV: readonly { id: GrupoNav; titulo: string }[] = [
  { id: "cultivo", titulo: "Cultivo" },
  { id: "estaciones", titulo: "Estaciones" },
  { id: "mantenimiento", titulo: "Mantenimiento y configuración" },
];

export interface EntradaNav {
  /** Único en la barra: `panel`, `cultivos`…, `estacion-3`, `mantenimiento-3`. */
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
}

/** Con menos cultivos en curso que estos, cada uno tiene su entrada en la barra. */
export const CULTIVOS_EN_LA_BARRA = 5;

const FIJAS_MANTENIMIENTO: readonly EntradaNav[] = [
  { id: "inventario", texto: "Inventario", href: "/inventario", grupo: "mantenimiento" },
  { id: "reglas", texto: "Reglas", href: "/reglas", grupo: "mantenimiento" },
  { id: "placas", texto: "Placas", href: "/placas", grupo: "mantenimiento" },
  { id: "informes", texto: "Informes", href: "/informes", grupo: "mantenimiento" },
  { id: "sistema", texto: "Sistema", href: "/sistema", grupo: "mantenimiento" },
];

/**
 * Las entradas de la barra, en su orden, con las estaciones dadas de alta y los cultivos en
 * curso. Los cultivos salen, bajo «Cultivos», solo si son menos de `CULTIVOS_EN_LA_BARRA`.
 */
export function entradasNav(
  estaciones: readonly { id: number; nombre: string }[] = [],
  cultivos: readonly { id: number; nombre: string }[] = [],
): EntradaNav[] {
  const enLaBarra = cultivos.length < CULTIVOS_EN_LA_BARRA ? cultivos : [];
  return [
    { id: "panel", texto: "Panel", href: "/", grupo: "cultivo" },
    { id: "actividad", texto: "Actividad", href: "/actividad", grupo: "cultivo" },
    { id: "flujo", texto: "Flujo de fases", href: "/flujo", grupo: "cultivo" },
    { id: "tareas", texto: "Tareas", href: "/tareas", grupo: "cultivo" },
    { id: "calendario", texto: "Calendario", href: "/calendario", grupo: "cultivo" },
    { id: "cultivos", texto: "Cultivos", href: "/cultivos", grupo: "cultivo" },
    ...enLaBarra.map((c): EntradaNav => ({ id: `cultivo-${c.id}`, texto: c.nombre, href: `/cultivos/${c.id}`, grupo: "cultivo" })),
    { id: "recetas", texto: "Recetas", href: "/recetas", grupo: "cultivo" },
    { id: "especies", texto: "Especies", href: "/especies", grupo: "cultivo" },
    { id: "rendimiento", texto: "Rendimiento", href: "/rendimiento", grupo: "cultivo" },
    { id: "todas", texto: "Todas", href: "/estaciones", grupo: "estaciones" },
    { id: "graficas", texto: "Gráficas", href: "/graficas", grupo: "estaciones" },
    ...estaciones.map((e): EntradaNav => ({ id: `estacion-${e.id}`, texto: e.nombre, href: `/estaciones/${e.id}`, grupo: "estaciones" })),
    ...estaciones.map(
      (e): EntradaNav => ({
        id: `mantenimiento-${e.id}`,
        texto: e.nombre,
        href: `/estaciones/${e.id}/mantenimiento`,
        grupo: "mantenimiento",
      }),
    ),
    ...FIJAS_MANTENIMIENTO,
  ];
}

/** ¿La ruta es `base` o algo debajo de ella? (`/cultivos/3` sí; `/cultivosx` no). */
function bajo(ruta: string, base: string): boolean {
  return ruta === base || ruta.startsWith(`${base}/`);
}

/**
 * `id` de la entrada que se marca como actual para una ruta, o `null` si no es de ninguna
 * (`/entrar`, una que no existe). De una estación, su página y su histórico son de
 * «Estaciones»; lo demás que cuelga de ella (mantenimiento, configuración, registro, eventos
 * y quitar), de «Mantenimiento y configuración».
 */
export function entradaActiva(ruta: string | null | undefined, entradas: readonly Pick<EntradaNav, "id">[] = []): string | null {
  if (!ruta) return null;
  // Sin consulta ni ancla, y sin la barra final que puede traer.
  const limpia = ruta.replace(/[?#].*$/, "").replace(/(.)\/+$/, "$1");
  if (limpia === "/") return "panel";
  if (bajo(limpia, "/actividad")) return "actividad";
  if (bajo(limpia, "/flujo")) return "flujo";
  if (bajo(limpia, "/tareas")) return "tareas";
  if (bajo(limpia, "/calendario")) return "calendario";
  // La página de un cultivo marca su propia entrada, si la tiene en la barra (`entradas`).
  const cultivo = /^\/cultivos\/(\d+)(?:\/|$)/.exec(limpia);
  if (cultivo && entradas.some((e) => e.id === `cultivo-${cultivo[1]}`)) return `cultivo-${cultivo[1]}`;
  if (bajo(limpia, "/cultivos")) return "cultivos";
  if (bajo(limpia, "/recetas")) return "recetas";
  if (bajo(limpia, "/especies")) return "especies";
  if (bajo(limpia, "/rendimiento")) return "rendimiento";
  if (bajo(limpia, "/graficas")) return "graficas";
  if (bajo(limpia, "/informes")) return "informes";
  if (bajo(limpia, "/inventario")) return "inventario";
  if (bajo(limpia, "/reglas")) return "reglas";
  if (bajo(limpia, "/placas")) return "placas";
  if (bajo(limpia, "/sistema") || bajo(limpia, "/cableado")) return "sistema";
  if (limpia === "/estaciones") return "todas";
  const estacion = /^\/estaciones\/(\d+)(?:\/([^/]+))?/.exec(limpia);
  if (estacion) {
    const resto = estacion[2];
    return resto === undefined || resto === "historico" ? `estacion-${estacion[1]}` : `mantenimiento-${estacion[1]}`;
  }
  return null;
}

/** El grupo de la entrada actual, para decir en qué parte de la web se está. */
export function grupoActivo(ruta: string | null | undefined): GrupoNav | null {
  const id = entradaActiva(ruta);
  if (id === null) return null;
  if (id.startsWith("estacion-") || id === "todas" || id === "graficas") return "estaciones";
  if (id.startsWith("mantenimiento-") || id === "inventario" || id === "reglas" || id === "placas" || id === "informes" || id === "sistema") return "mantenimiento";
  return "cultivo";
}

/**
 * La barra se puede plegar para dejar más sitio al contenido: quedan los iconos y, de cada
 * estación, sus siglas. La preferencia va en una cookie, como el tema, para que el servidor
 * la pinte ya plegada en el primer HTML, sin parpadeo.
 */
export const COOKIE_BARRA = "setops_barra";
export type Barra = "abierta" | "plegada";

/** Interpreta el valor de la cookie o del formulario; cualquier otra cosa es «abierta». */
export function leerBarra(valor: unknown): Barra {
  return valor === "plegada" ? "plegada" : "abierta";
}

/**
 * Siglas de una estación para la barra plegada: las iniciales de sus dos primeras palabras
 * («Caja 1 · Gírgola» → «C1»), o sus dos primeras letras si es una sola («primula» → «PR»).
 */
export function siglas(nombre: string): string {
  const palabras = nombre.split(/[^\p{L}\p{N}]+/u).filter(Boolean);
  if (palabras.length === 0) return "?";
  const letras = palabras.length === 1 ? [...palabras[0]].slice(0, 2) : [[...palabras[0]][0], [...palabras[1]][0]];
  return letras.join("").toUpperCase();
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

/** Texto del contador de alertas de la barra; vacío si no hay ninguna. */
export function textoContadorAlertas(n: number): string {
  if (n <= 0) return "";
  return n === 1 ? "1 alerta activa" : `${n} alertas activas`;
}
