// Lista única de las secciones del panel de una estación. De ella salen sus subpáginas
// (`/estaciones/<id>`, `…/historico`, `…/mantenimiento`, `…/configuracion` y `…/registro`),
// las pestañas con las que se pasa de una a otra, el orden en que se pinta cada una y el
// pie «En profundidad hay además» del modo día a día (src/lib/vista.ts). Sin dependencias
// de React ni de Next: la usan las páginas y los tests.
//
// El panel era una sola página con todas las secciones seguidas; ahora cada subpágina
// lleva unos grupos (`PAGINAS_ESTACION`). Una sección nueva se añade aquí, en su grupo, y
// `panel.tsx` le da contenido con el mismo `id`: un test comprueba que no hay
// `<section id>` en el panel fuera de la lista. Un enlace a una sección se hace con
// `rutaSeccion`, que sabe en qué subpágina está.

import type { Vista } from "./vista";

export type GrupoEstacion =
  | "ahora"
  | "acciones"
  | "cultivo"
  | "historico"
  | "configuracion"
  | "mantenimiento"
  | "registro"
  | "peligro";

/** Los grupos, en el orden en que se pintan. */
export const GRUPOS_ESTACION: readonly { id: GrupoEstacion; titulo: string }[] = [
  { id: "ahora", titulo: "Ahora" },
  { id: "acciones", titulo: "Acciones" },
  { id: "cultivo", titulo: "Cultivo" },
  { id: "historico", titulo: "Histórico" },
  { id: "configuracion", titulo: "Configuración" },
  { id: "mantenimiento", titulo: "Mantenimiento" },
  { id: "registro", titulo: "Registro" },
  { id: "peligro", titulo: "Zona de peligro" },
];

/** Subpáginas del panel. */
export type PaginaEstacion = "ahora" | "historico" | "configuracion" | "mantenimiento" | "registro";

/**
 * Las dos mitades de una estación, que la barra lateral de la web enseña por separado
 * (src/lib/navegacion.ts): `control` es lo que se mira a diario para llevar el cultivo;
 * `mantenimiento`, lo que se toca de vez en cuando (mantenimiento, configuración y registro).
 */
export type AreaEstacion = "control" | "mantenimiento";

export const AREAS_ESTACION: Record<AreaEstacion, string> = {
  control: "Control",
  mantenimiento: "Mantenimiento y configuración",
};

/**
 * Las subpáginas, en el orden de sus pestañas: su área, su ruta bajo `/estaciones/<id>` (la
 * primera es la propia) y los grupos de secciones que lleva cada una. Las pestañas de una
 * subpágina son las de su área.
 */
export const PAGINAS_ESTACION: readonly {
  id: PaginaEstacion;
  titulo: string;
  area: AreaEstacion;
  sufijo: string;
  grupos: readonly GrupoEstacion[];
}[] = [
  { id: "ahora", titulo: "Ahora", area: "control", sufijo: "", grupos: ["ahora", "acciones", "cultivo"] },
  { id: "historico", titulo: "Histórico", area: "control", sufijo: "/historico", grupos: ["historico"] },
  { id: "mantenimiento", titulo: "Mantenimiento", area: "mantenimiento", sufijo: "/mantenimiento", grupos: ["mantenimiento"] },
  { id: "configuracion", titulo: "Configuración", area: "mantenimiento", sufijo: "/configuracion", grupos: ["configuracion", "peligro"] },
  { id: "registro", titulo: "Registro", area: "mantenimiento", sufijo: "/registro", grupos: ["registro"] },
];

/** El área de una subpágina. */
export function areaDePagina(pagina: PaginaEstacion): AreaEstacion {
  return PAGINAS_ESTACION.find((p) => p.id === pagina)!.area;
}

export interface SeccionEstacion {
  /** El `id` del `<section>` y el ancla de sus enlaces. */
  id: string;
  /** Texto del índice. */
  titulo: string;
  grupo: GrupoEstacion;
  /** Nivel mínimo: `diario` sale en los dos modos; `profundo`, solo en profundidad. */
  nivel: Vista;
  /**
   * Lo que el modo en profundidad tiene de esta sección y el día a día no, para el pie: la
   * sección entera si es de nivel `profundo`, o lo que se le añade si es de nivel `diario`.
   */
  enProfundidad?: string;
}

/** Las secciones, en el orden en que se pintan: las de un mismo grupo van seguidas. */
export const SECCIONES_ESTACION = [
  {
    id: "ahora",
    titulo: "Ahora",
    grupo: "ahora",
    nivel: "diario",
    enProfundidad: "la dirección, la MAC y el firmware, el punto de rocío, el VPD y el diagnóstico",
  },
  { id: "pausa", titulo: "Pausa", grupo: "acciones", nivel: "diario" },
  { id: "servicio", titulo: "Servicio", grupo: "acciones", nivel: "diario" },
  { id: "anotar", titulo: "Anotar", grupo: "acciones", nivel: "diario" },
  { id: "cultivo", titulo: "Cultivo", grupo: "cultivo", nivel: "diario" },
  {
    id: "historico",
    titulo: "Histórico",
    grupo: "historico",
    nivel: "diario",
    enProfundidad: "el histórico de hasta un año, con el VPD, la actividad de las salidas (agua y energía) y el CSV",
  },
  { id: "consignas", titulo: "Consignas", grupo: "configuracion", nivel: "profundo", enProfundidad: "las consignas y los perfiles" },
  { id: "nombre", titulo: "Nombre", grupo: "configuracion", nivel: "profundo", enProfundidad: "el nombre" },
  { id: "token", titulo: "Token", grupo: "configuracion", nivel: "profundo", enProfundidad: "el token" },
  {
    id: "instalacion",
    titulo: "Instalación",
    grupo: "configuracion",
    nivel: "profundo",
    enProfundidad: "los ajustes de la instalación y la calibración del CO₂",
  },
  // En los dos modos: es a donde llevan los avisos de mantenimiento y la barra lateral.
  { id: "mantenimiento", titulo: "Mantenimiento", grupo: "mantenimiento", nivel: "diario" },
  // Las tareas apuntadas para esta caja (src/lib/tareas.ts).
  { id: "tareas", titulo: "Tareas", grupo: "mantenimiento", nivel: "diario" },
  { id: "prueba", titulo: "Probar salidas", grupo: "mantenimiento", nivel: "profundo", enProfundidad: "la prueba de salidas" },
  { id: "firmware", titulo: "Firmware", grupo: "mantenimiento", nivel: "profundo", enProfundidad: "la actualización del firmware" },
  { id: "eventos", titulo: "Eventos", grupo: "registro", nivel: "diario", enProfundidad: "el resto de los eventos" },
  {
    id: "arranques",
    titulo: "Arranques",
    grupo: "registro",
    nivel: "profundo",
    enProfundidad: "los últimos arranques de la placa, con su motivo",
  },
  { id: "alertas", titulo: "Alertas", grupo: "registro", nivel: "profundo", enProfundidad: "las alertas resueltas" },
  { id: "informe", titulo: "Informe semanal", grupo: "registro", nivel: "profundo", enProfundidad: "el informe semanal" },
  { id: "quitar", titulo: "Quitar", grupo: "peligro", nivel: "profundo", enProfundidad: "quitar la estación" },
] as const satisfies readonly SeccionEstacion[];

export type IdSeccionEstacion = (typeof SECCIONES_ESTACION)[number]["id"];

/** Eventos del panel en cada modo; el registro completo está en `/estaciones/<id>/eventos`. */
export const EVENTOS_EN_PANEL: Record<Vista, number> = { diario: 5, profundo: 20 };

type Presentes = Partial<Record<IdSeccionEstacion, boolean>>;

function presente(id: IdSeccionEstacion, presentes: Presentes): boolean {
  return presentes[id] !== false;
}

/**
 * Las secciones que se pintan en un modo, en orden. `presentes` quita las que esta estación
 * no tiene (p. ej. `token: false` si ni lo pide ni hay uno guardado); lo que no se nombra,
 * está.
 */
export function seccionesDe(vista: Vista, presentes: Presentes = {}): SeccionEstacion[] {
  return SECCIONES_ESTACION.filter((s) => (vista === "profundo" || s.nivel === "diario") && presente(s.id, presentes));
}

export interface GrupoConSecciones {
  id: GrupoEstacion;
  titulo: string;
  secciones: SeccionEstacion[];
  /**
   * El grupo lleva su título a la vista. No lo lleva el que solo tiene la sección que se
   * llama como él («Cultivo», «Histórico»): repetiría el encabezado.
   */
  conTitulo: boolean;
}

/** La subpágina que lleva un grupo. */
function paginaDeGrupo(grupo: GrupoEstacion): PaginaEstacion {
  return PAGINAS_ESTACION.find((p) => p.grupos.includes(grupo))!.id;
}

/** La subpágina en la que está una sección. */
export function paginaDeSeccion(id: IdSeccionEstacion): PaginaEstacion {
  return paginaDeGrupo(SECCIONES_ESTACION.find((s) => s.id === id)!.grupo);
}

/** Ruta de una subpágina del panel de una estación. */
export function rutaPagina(estacionId: number, pagina: PaginaEstacion): string {
  return `/estaciones/${estacionId}${PAGINAS_ESTACION.find((p) => p.id === pagina)!.sufijo}`;
}

/** Ruta de la subpágina en la que está una sección (sin el ancla ni el modo: eso lo pone `enlaceVista`). */
export function rutaSeccion(estacionId: number, id: IdSeccionEstacion): string {
  return rutaPagina(estacionId, paginaDeSeccion(id));
}

export interface PaginaConSecciones {
  id: PaginaEstacion;
  titulo: string;
  area: AreaEstacion;
  /** Las secciones que se pintan en ese modo; vacía si la subpágina solo tiene contenido en profundidad. */
  secciones: SeccionEstacion[];
  /** En ese modo no tiene nada: su enlace de la lista lateral lleva `?vista=profundo`. */
  soloProfundo: boolean;
}

/**
 * Las subpáginas para las pestañas, siempre las mismas y en su orden, con lo que enseña
 * cada una en ese modo. Con `area`, solo las de esa mitad de la estación. No sale la que no
 * tendría nada ni en profundidad.
 */
export function paginasDe(vista: Vista, presentes: Presentes = {}, area?: AreaEstacion): PaginaConSecciones[] {
  const de = (p: (typeof PAGINAS_ESTACION)[number], v: Vista) =>
    seccionesDe(v, presentes).filter((s) => p.grupos.includes(s.grupo));
  return PAGINAS_ESTACION.filter((p) => (area === undefined || p.area === area) && de(p, "profundo").length > 0).map((p) => {
    const secciones = de(p, vista);
    return { id: p.id, titulo: p.titulo, area: p.area, secciones, soloProfundo: secciones.length === 0 };
  });
}

/**
 * Lo mismo que `seccionesDe`, por grupos y sin los grupos que se quedan vacíos. Con
 * `pagina`, solo los grupos de esa subpágina.
 */
export function gruposDe(vista: Vista, presentes: Presentes = {}, pagina?: PaginaEstacion): GrupoConSecciones[] {
  const secciones = seccionesDe(vista, presentes);
  const grupos = pagina ? GRUPOS_ESTACION.filter((g) => paginaDeGrupo(g.id) === pagina) : GRUPOS_ESTACION;
  return grupos.map((g) => {
    const suyas = secciones.filter((s) => s.grupo === g.id);
    // Se decide con todas las del grupo, no con las del modo: un grupo no gana ni pierde su
    // título al cambiar de modo.
    const todas = SECCIONES_ESTACION.filter((s) => s.grupo === g.id);
    return { ...g, secciones: suyas, conTitulo: !(todas.length === 1 && todas[0].titulo === g.titulo) };
  }).filter((g) => g.secciones.length > 0);
}

/**
 * Lo que el modo día a día deja fuera, para `PieProfundidad`: cada entrada enlaza a su
 * sección con `?vista=profundo#<id>`, en la subpágina en la que está (`pagina`). Con las
 * mismas `presentes` que la página. Con `pagina`, solo lo de esa subpágina.
 */
export function omitidoEnDiario(
  presentes: Presentes = {},
  pagina?: PaginaEstacion,
): { texto: string; ancla: string; pagina: PaginaEstacion }[] {
  return SECCIONES_ESTACION.filter((s) => presente(s.id, presentes)).flatMap((s: SeccionEstacion) => {
    const suya = paginaDeGrupo(s.grupo);
    return s.enProfundidad && (pagina === undefined || suya === pagina) ? [{ texto: s.enProfundidad, ancla: s.id, pagina: suya }] : [];
  });
}
