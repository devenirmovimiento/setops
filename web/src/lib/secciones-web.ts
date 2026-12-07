// Las subsecciones de las secciones de la web que no son una cosa concreta (las de una
// estación y las de un cultivo están en secciones-estacion.ts y secciones-cultivo.ts). Cada
// lista es la de las pestañas de la cabecera de la sección (componentes/cabecera-seccion.tsx),
// en orden: la primera es la del día a día; las siguientes añaden profundidad
// (web/README.md, «Secciones y subsecciones»). Sin React ni Next: la usan las páginas y los tests.

export interface Subseccion {
  id: string;
  titulo: string;
  href: string;
}

/**
 * Cultivos: los en curso, todos (con los cerrados, la comparación y el CSV), el diario de
 * todos, el flujo de fases, las especies con sus recetas y las etiquetas. Flujo y «Especies y
 * recetas» conservan sus rutas de siempre (/flujo, /recetas), que se enlazan desde muchos
 * sitios; ya no tienen entrada propia en la barra (marcan «Cultivos»). /especies redirige a /recetas.
 */
export const SUBSECCIONES_CULTIVOS = [
  { id: "cultivos", titulo: "En curso", href: "/cultivos" },
  { id: "todos", titulo: "Todos", href: "/cultivos/todos" },
  { id: "diario", titulo: "Diario", href: "/cultivos/diario" },
  { id: "flujo", titulo: "Flujo de fases", href: "/flujo" },
  { id: "recetas", titulo: "Especies y recetas", href: "/recetas" },
  { id: "etiquetas", titulo: "Etiquetas", href: "/cultivos/etiquetas" },
] as const satisfies readonly Subseccion[];

export type SubseccionCultivos = (typeof SUBSECCIONES_CULTIVOS)[number]["id"];

/** Sistema: los ajustes de la web y, detrás, lo que se usa de vez en cuando. */
export const SUBSECCIONES_SISTEMA = [
  { id: "sistema", titulo: "Ajustes", href: "/sistema" },
  { id: "integraciones", titulo: "Integraciones", href: "/sistema/integraciones" },
  { id: "papelera", titulo: "Papelera", href: "/sistema/papelera" },
  // Las vistas: crear, renombrar, duplicar y borrar (web/README.md, «Vistas»).
  { id: "vistas", titulo: "Vistas", href: "/sistema/vistas" },
  { id: "cableado", titulo: "Cableado", href: "/cableado" },
  { id: "novedades", titulo: "Novedades", href: "/sistema/novedades" },
  { id: "ayuda", titulo: "Ayuda", href: "/sistema/ayuda" },
  { id: "componentes", titulo: "Componentes", href: "/sistema/componentes" },
] as const satisfies readonly Subseccion[];

export type SubseccionSistema = (typeof SUBSECCIONES_SISTEMA)[number]["id"];
