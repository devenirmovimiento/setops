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
 * Títulos de una sección con pestañas, iguales en todas (Cultivos, Sistema, una estación, un
 * cultivo): el `<h1>` es el de la sección y no cambia al cambiar de pestaña (la pestaña marcada
 * dice dónde se está), y el `<title>` del navegador es «Pestaña · Sección», o solo «Sección» en
 * la primera, la del día a día. Una página que no es una pestaña sino que cuelga de una (una
 * sección del catálogo, los eventos o quitar una estación) lleva su propio `<h1>`, con la pestaña
 * de la que sale marcada y sin migas, y pone delante del `<title>` su nombre con `dentro`.
 */
export function tituloSubseccion(seccion: string, lista: readonly Subseccion[], id: string, dentro?: string): string {
  const i = lista.findIndex((p) => p.id === id);
  const partes = [dentro, i > 0 ? lista[i].titulo : null, seccion].filter((p): p is string => !!p);
  return partes.join(" · ");
}

/** El `<h1>` de Cultivos, de Sistema y de Referencia en todas sus pestañas. */
export const TITULO_CULTIVOS = "Cultivos";
export const TITULO_SISTEMA = "Sistema";
export const TITULO_REFERENCIA = "Referencia";

/**
 * Cultivos: los en curso, todos (con los cerrados, la comparación y el CSV), el diario de
 * todos, el flujo de fases, las especies con sus recetas, los perfiles de consignas y las etiquetas. Flujo y «Especies y
 * recetas» conservan sus rutas de siempre (/flujo, /recetas), que se enlazan desde muchos
 * sitios; ya no tienen entrada propia en la barra (marcan «Cultivos»). /especies redirige a /recetas.
 */
export const SUBSECCIONES_CULTIVOS = [
  { id: "cultivos", titulo: "En curso", href: "/cultivos" },
  { id: "todos", titulo: "Todos", href: "/cultivos/todos" },
  { id: "diario", titulo: "Diario", href: "/cultivos/diario" },
  { id: "flujo", titulo: "Flujo de fases", href: "/flujo" },
  { id: "recetas", titulo: "Especies y recetas", href: "/recetas" },
  { id: "perfiles", titulo: "Perfiles", href: "/perfiles" },
  { id: "etiquetas", titulo: "Etiquetas", href: "/cultivos/etiquetas" },
] as const satisfies readonly Subseccion[];

/**
 * Actividad: la línea de tiempo de lo que ha pasado y el centro de alertas (lo que pasa ahora
 * y lo que la persona hace con ello, src/lib/centro-alertas.ts).
 */
export const SUBSECCIONES_ACTIVIDAD = [
  { id: "actividad", titulo: "Lo que ha pasado", href: "/actividad" },
  { id: "alertas", titulo: "Alertas", href: "/actividad/alertas" },
] as const satisfies readonly Subseccion[];

export type SubseccionCultivos = (typeof SUBSECCIONES_CULTIVOS)[number]["id"];

/**
 * Sistema: los ajustes de la web y, detrás, lo que se usa de vez en cuando. Lo que es
 * referencia (ayuda, novedades, cableado y el catálogo de componentes) está en Referencia.
 */
export const SUBSECCIONES_SISTEMA = [
  { id: "sistema", titulo: "Ajustes", href: "/sistema" },
  // Las vistas: crear, renombrar, duplicar y borrar (web/README.md, «Vistas»).
  { id: "vistas", titulo: "Vistas", href: "/sistema/vistas" },
  { id: "integraciones", titulo: "Integraciones", href: "/sistema/integraciones" },
  // La versión del firmware de cada caja y su despliegue escalonado (src/lib/lotes.ts).
  { id: "firmware", titulo: "Firmware de las cajas", href: "/sistema/firmware" },
  // La versión de la web, las novedades de GitHub y la actualización.
  { id: "version", titulo: "Versión", href: "/sistema/version" },
  { id: "papelera", titulo: "Papelera", href: "/sistema/papelera" },
  // Lo que ha fallado, para enviarlo por correo (src/lib/registro-errores.ts).
  { id: "errores", titulo: "Registro de errores", href: "/sistema/errores" },
] as const satisfies readonly Subseccion[];

export type SubseccionSistema = (typeof SUBSECCIONES_SISTEMA)[number]["id"];

/**
 * Los grupos de Ajustes (`/sistema`), en su orden: el índice lateral y el acordeón del móvil.
 * Su `id` es el ancla de cada uno; el buscador lleva a ellos (src/lib/busqueda-ajustes.ts).
 */
export const GRUPOS_AJUSTES = [
  { id: "estaciones", titulo: "Estaciones" },
  { id: "alertas", titulo: "Alertas e informe" },
  { id: "consumo", titulo: "Agua y energía" },
  { id: "etiquetas", titulo: "Etiquetas con QR" },
  { id: "calendario", titulo: "Calendario en otras aplicaciones" },
  { id: "copia", titulo: "Copia de seguridad" },
  { id: "atajos", titulo: "Atajos de teclado" },
  { id: "aplicacion", titulo: "Como aplicación" },
  { id: "acceso", titulo: "Acceso" },
  { id: "restablecer", titulo: "Restablecer" },
  { id: "despliegue", titulo: "Solo desde el despliegue" },
] as const;

export type GrupoAjustes = (typeof GRUPOS_AJUSTES)[number]["id"];

/**
 * Referencia: lo que se consulta y no se configura, también cómo empezar. Hasta diciembre de 2026 eran pestañas de
 * Sistema (/sistema/ayuda, /sistema/novedades, /cableado y /sistema/componentes): esas
 * direcciones redirigen aquí (`REDIRECCIONES_REFERENCIA`, next.config.ts) y su ámbito en las
 * vistas sigue siendo el de entonces (src/lib/vistas-claves.ts). `/referencia` lleva a la ayuda
 * (src/app/referencia/page.tsx).
 */
export const SUBSECCIONES_REFERENCIA = [
  { id: "ayuda", titulo: "Ayuda", href: "/referencia/ayuda" },
  { id: "novedades", titulo: "Novedades", href: "/referencia/novedades" },
  // El recorrido de quien empieza: la caja, dónde se ve (Docker, Home Assistant o, más adelante,
  // solo la caja) y lo de después (src/lib/empezar.ts). Va delante de Construir: es su paso 1.
  { id: "empezar", titulo: "Cómo empezar", href: "/referencia/empezar" },
  // La guía de construcción de una estación, de la caja vacía a la caja en marcha (contenido en
  // MDX: src/app/referencia/construir/guia.mdx). Va junto a Cableado: las dos son el montaje.
  { id: "construir", titulo: "Construir", href: "/referencia/construir" },
  { id: "cableado", titulo: "Cableado", href: "/referencia/cableado" },
  { id: "componentes", titulo: "Componentes", href: "/referencia/componentes" },
] as const satisfies readonly Subseccion[];

export type SubseccionReferencia = (typeof SUBSECCIONES_REFERENCIA)[number]["id"];

/** Las direcciones antiguas (o cortas) de lo que ahora está en Referencia, con su destino (`:resto*` sigue igual). */
export const REDIRECCIONES_REFERENCIA = [
  { source: "/sistema/ayuda", destination: "/referencia/ayuda" },
  { source: "/sistema/novedades", destination: "/referencia/novedades" },
  { source: "/cableado", destination: "/referencia/cableado" },
  // La dirección corta de la guía de construcción (la que se cita en la documentación).
  { source: "/construir", destination: "/referencia/construir" },
  // La dirección corta de «Cómo empezar» (la del README del repositorio y la demo).
  { source: "/empezar", destination: "/referencia/empezar" },
  { source: "/sistema/componentes", destination: "/referencia/componentes" },
  { source: "/sistema/componentes/:resto*", destination: "/referencia/componentes/:resto*" },
] as const;
