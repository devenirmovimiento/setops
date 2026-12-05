// La barra lateral de la web: sus grupos, sus entradas y cuál se marca para cada ruta. Sin
// dependencias de React ni de Next: la usan la barra (componente cliente) y los tests.
//
// Los grupos separan lo que se hace a diario de lo que se toca de vez en cuando:
// - «Cultivo»: el panel de los cultivos en marcha, los cultivos, las recetas y las especies.
// - «Estaciones»: cómo está cada caja ahora y su histórico (lo que se mira para controlar).
// - «Mantenimiento y configuración»: el mantenimiento, la configuración y el registro de
//   cada caja, los informes y lo del sistema.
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
}

const FIJAS_CULTIVO: readonly EntradaNav[] = [
  { id: "panel", texto: "Panel", href: "/", grupo: "cultivo" },
  { id: "cultivos", texto: "Cultivos", href: "/cultivos", grupo: "cultivo" },
  { id: "recetas", texto: "Recetas", href: "/recetas", grupo: "cultivo" },
  { id: "especies", texto: "Especies", href: "/especies", grupo: "cultivo" },
];

const FIJAS_MANTENIMIENTO: readonly EntradaNav[] = [
  { id: "informes", texto: "Informes", href: "/informes", grupo: "mantenimiento" },
  { id: "sistema", texto: "Sistema", href: "/sistema", grupo: "mantenimiento" },
];

/** Las entradas de la barra, en su orden, con las estaciones dadas de alta. */
export function entradasNav(estaciones: readonly { id: number; nombre: string }[] = []): EntradaNav[] {
  return [
    ...FIJAS_CULTIVO,
    { id: "todas", texto: "Todas", href: "/estaciones", grupo: "estaciones" },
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
export function entradaActiva(ruta: string | null | undefined): string | null {
  if (!ruta) return null;
  // Sin consulta ni ancla, y sin la barra final que puede traer.
  const limpia = ruta.replace(/[?#].*$/, "").replace(/(.)\/+$/, "$1");
  if (limpia === "/") return "panel";
  if (bajo(limpia, "/cultivos")) return "cultivos";
  if (bajo(limpia, "/recetas")) return "recetas";
  if (bajo(limpia, "/especies")) return "especies";
  if (bajo(limpia, "/informes")) return "informes";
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
  if (id.startsWith("estacion-") || id === "todas") return "estaciones";
  if (id.startsWith("mantenimiento-") || id === "informes" || id === "sistema") return "mantenimiento";
  return "cultivo";
}

/** Texto del contador de alertas de la barra; vacío si no hay ninguna. */
export function textoContadorAlertas(n: number): string {
  if (n <= 0) return "";
  return n === 1 ? "1 alerta activa" : `${n} alertas activas`;
}
