// Lista única de las subsecciones y secciones de una estación. De ella salen sus subpáginas
// (`/estaciones/<id>`, `…/historico`, `…/diagnostico`, `…/mantenimiento`, `…/configuracion`,
// `…/composicion` —«Placa y composición», que lleva también lo que era la ficha de la placa
// de `/placas/<id>`— y `…/registro`), las pestañas de su cabecera,
// el orden en que se pinta cada sección y el nivel de detalle de cada subpágina. Sin
// dependencias de React ni de Next: la usan las páginas y los tests.
//
// Una estación tiene una sola entrada en la barra lateral: lo que se mira a diario y lo que
// se toca de vez en cuando (mantenimiento, configuración, registro) son subsecciones de la
// misma página. La primera, «Ahora», es la del día a día; las demás añaden profundidad
// (web/README.md, «Secciones y subsecciones»).
//
// Una sección nueva se añade aquí, en su grupo, y el archivo de su grupo en
// `src/app/estaciones/[id]/secciones/` le da contenido con el mismo `id`: un test comprueba que
// no hay `<section id>` en el panel fuera de la lista. Un enlace
// a una sección se hace con `rutaSeccion`, que sabe en qué subpágina está.

import type { Vista } from "./vista";

export type GrupoEstacion =
  | "ahora"
  | "acciones"
  | "cultivo"
  | "historico"
  | "diagnostico"
  | "configuracion"
  | "composicion"
  | "mantenimiento"
  | "registro"
  | "peligro";

/** Los grupos, en el orden en que se pintan. */
export const GRUPOS_ESTACION: readonly { id: GrupoEstacion; titulo: string }[] = [
  { id: "ahora", titulo: "Ahora" },
  { id: "acciones", titulo: "Acciones" },
  { id: "cultivo", titulo: "Cultivo" },
  { id: "historico", titulo: "Histórico" },
  { id: "diagnostico", titulo: "Diagnóstico" },
  { id: "mantenimiento", titulo: "Mantenimiento" },
  { id: "configuracion", titulo: "Configuración" },
  { id: "composicion", titulo: "Placa y composición" },
  { id: "registro", titulo: "Registro" },
  { id: "peligro", titulo: "Zona de peligro" },
];

/** Subpáginas de una estación bajo `/estaciones/<id>`. */
export type PaginaEstacion =
  | "ahora"
  | "historico"
  | "diagnostico"
  | "mantenimiento"
  | "configuracion"
  | "composicion"
  | "registro";

/**
 * Las subpáginas, en el orden de sus pestañas: su ruta bajo `/estaciones/<id>` (la primera
 * es la propia) y los grupos de secciones que lleva cada una.
 */
export const PAGINAS_ESTACION: readonly {
  id: PaginaEstacion;
  titulo: string;
  sufijo: string;
  grupos: readonly GrupoEstacion[];
}[] = [
  { id: "ahora", titulo: "Ahora", sufijo: "", grupos: ["ahora", "acciones", "cultivo"] },
  { id: "historico", titulo: "Histórico", sufijo: "/historico", grupos: ["historico"] },
  { id: "diagnostico", titulo: "Diagnóstico", sufijo: "/diagnostico", grupos: ["diagnostico"] },
  { id: "mantenimiento", titulo: "Mantenimiento", sufijo: "/mantenimiento", grupos: ["mantenimiento"] },
  { id: "configuracion", titulo: "Configuración", sufijo: "/configuracion", grupos: ["configuracion", "peligro"] },
  // La placa y lo que lleva la caja: salidas y sensores con su pieza, pin, conmutador y
  // estado; la composición y sus cambios; la corrección del SHT45, el consumo, el esquema, el
  // chip y la red y la salud. Antes eran «Composición» y la ficha de `/placas/<id>`.
  { id: "composicion", titulo: "Placa y composición", sufijo: "/composicion", grupos: ["composicion"] },
  { id: "registro", titulo: "Registro", sufijo: "/registro", grupos: ["registro"] },
];

/**
 * Nivel de detalle con el que se pintan los componentes de una subpágina: la primera es la
 * del día a día; en las demás va todo.
 */
export function nivelDePagina(pagina: PaginaEstacion): Vista {
  return pagina === "ahora" ? "diario" : "profundo";
}

export interface SeccionEstacion {
  /** El `id` del `<section>` y el ancla de sus enlaces. */
  id: string;
  /** Texto del índice y título del panel derecho. */
  titulo: string;
  grupo: GrupoEstacion;
}

/** Las secciones, en el orden en que se pintan: las de un mismo grupo van seguidas. */
export const SECCIONES_ESTACION = [
  { id: "ahora", titulo: "Ahora", grupo: "ahora" },
  { id: "pausa", titulo: "Pausa", grupo: "acciones" },
  { id: "servicio", titulo: "Servicio", grupo: "acciones" },
  // Encender y apagar a mano las cuatro salidas de siempre (PUT /api/manual, firmware 0.22.0).
  { id: "manual", titulo: "Control manual", grupo: "acciones" },
  { id: "anotar", titulo: "Anotar", grupo: "acciones" },
  { id: "cultivo", titulo: "Cultivo", grupo: "cultivo" },
  { id: "historico", titulo: "Histórico", grupo: "historico" },
  // La identidad de la placa (dirección, MAC, firmware), las medidas derivadas (punto de
  // rocío, VPD) y el diagnóstico: lo que «Ahora» deja fuera.
  { id: "diagnostico", titulo: "Diagnóstico", grupo: "diagnostico" },
  // A donde llevan los avisos de mantenimiento.
  { id: "mantenimiento", titulo: "Mantenimiento", grupo: "mantenimiento" },
  // Las tareas apuntadas para esta caja (src/lib/tareas.ts).
  { id: "tareas", titulo: "Tareas", grupo: "mantenimiento" },
  { id: "prueba", titulo: "Probar salidas", grupo: "mantenimiento" },
  { id: "firmware", titulo: "Firmware", grupo: "mantenimiento" },
  // «Configuración», de lo que más se toca a lo que se pone una vez: las consignas; la luz,
  // el aire y la bomba; las plazas; la instalación (plegada: se ajusta al montar la caja); el
  // nombre y el token.
  { id: "consignas", titulo: "Consignas", grupo: "configuracion" },
  // Horario de la luz, recirculación y bomba de rellenado (GET y PUT /api/funciones).
  { id: "funciones", titulo: "Luz, aire y bomba", grupo: "configuracion" },
  // Cuántos cultivos caben a la vez en la caja.
  { id: "plazas", titulo: "Plazas", grupo: "configuracion" },
  { id: "instalacion", titulo: "Instalación", grupo: "configuracion" },
  { id: "nombre", titulo: "Nombre", grupo: "configuracion" },
  { id: "token", titulo: "Token", grupo: "configuracion" },
  // «Placa y composición». Arriba, lo del día a día: cada salida y cada sensor con su pieza,
  // su pin, su conmutador y su estado (src/lib/placas.ts y la composición de la web). Lo
  // demás, debajo y plegado (`SECCIONES_PLEGADAS`).
  { id: "salidas", titulo: "Salidas", grupo: "composicion" },
  { id: "sensores", titulo: "Sensores", grupo: "composicion" },
  // El formulario de la composición (GET y PUT /api/composicion): piezas, pines, salidas añadidas.
  { id: "piezas", titulo: "Cambiar la composición", grupo: "composicion" },
  { id: "cambios", titulo: "Cambios", grupo: "composicion" },
  { id: "correccion", titulo: "Corrección del SHT45", grupo: "composicion" },
  { id: "consumo", titulo: "Consumo de las salidas", grupo: "composicion" },
  { id: "esquema", titulo: "Esquema de conexión", grupo: "composicion" },
  // Lo que la placa dice de sí misma (GET /api/placa): chip, red, diagnóstico y pines ocupados.
  { id: "placa", titulo: "Chip, red y diagnóstico", grupo: "composicion" },
  { id: "salud", titulo: "Salud en el último mes", grupo: "composicion" },
  { id: "eventos", titulo: "Eventos", grupo: "registro" },
  { id: "arranques", titulo: "Arranques", grupo: "registro" },
  { id: "alertas", titulo: "Alertas", grupo: "registro" },
  { id: "informe", titulo: "Informe semanal", grupo: "registro" },
  { id: "quitar", titulo: "Quitar", grupo: "peligro" },
] as const satisfies readonly SeccionEstacion[];

export type IdSeccionEstacion = (typeof SECCIONES_ESTACION)[number]["id"];

/**
 * Las secciones que se pintan plegadas (un `<details>` con su título): lo que no se mira a
 * diario. Un enlace a su ancla las abre (`SeccionPlegable`).
 */
export const SECCIONES_PLEGADAS: ReadonlySet<IdSeccionEstacion> = new Set<IdSeccionEstacion>([
  "instalacion",
  "piezas",
  "cambios",
  "correccion",
  "consumo",
  "esquema",
  "placa",
  "salud",
]);

/** Eventos de la subpágina «Registro»; el registro completo está en `/estaciones/<id>/eventos`. */
export const EVENTOS_EN_PANEL = 20;

type Presentes = Partial<Record<IdSeccionEstacion, boolean>>;

function presente(id: IdSeccionEstacion, presentes: Presentes): boolean {
  return presentes[id] !== false;
}

/**
 * Las secciones de la estación, en orden. `presentes` quita las que esta estación no tiene
 * (p. ej. `token: false` si ni lo pide ni hay uno guardado); lo que no se nombra, está.
 */
export function seccionesDe(presentes: Presentes = {}): SeccionEstacion[] {
  return SECCIONES_ESTACION.filter((s) => presente(s.id, presentes));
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

/** Ruta de una subpágina de una estación. */
export function rutaPagina(estacionId: number, pagina: PaginaEstacion): string {
  return `/estaciones/${estacionId}${PAGINAS_ESTACION.find((p) => p.id === pagina)!.sufijo}`;
}

/** Ruta de la subpágina en la que está una sección (sin el ancla: eso lo pone `enlaceCon`). */
export function rutaSeccion(estacionId: number, id: IdSeccionEstacion): string {
  return rutaPagina(estacionId, paginaDeSeccion(id));
}

/**
 * Ruta del «Armado» de una estación: lista de materiales, esquema, cables y pasos de montaje
 * de su composición. Cuelga de la subsección «Placa y composición» (misma pestaña).
 */
export function rutaArmado(estacionId: number): string {
  return `${rutaPagina(estacionId, "composicion")}/armado`;
}

/**
 * Ruta de la placa de una estación: su subsección «Placa y composición». La ficha de
 * `/placas/<id>` redirige ahí (con sus anclas, que son las mismas secciones).
 */
export function rutaPlaca(estacionId: number): string {
  return rutaPagina(estacionId, "composicion");
}

/** Las pestañas de la cabecera de una estación: sus subpáginas. */
export function pestanasEstacion(estacionId: number): { id: PaginaEstacion; titulo: string; href: string }[] {
  return PAGINAS_ESTACION.map((p) => ({ id: p.id, titulo: p.titulo, href: rutaPagina(estacionId, p.id) }));
}

/**
 * Las secciones por grupos, sin los grupos que se quedan vacíos. Con `pagina`, solo los
 * grupos de esa subpágina.
 */
export function gruposDe(presentes: Presentes = {}, pagina?: PaginaEstacion): GrupoConSecciones[] {
  const secciones = seccionesDe(presentes);
  const grupos = pagina ? GRUPOS_ESTACION.filter((g) => paginaDeGrupo(g.id) === pagina) : GRUPOS_ESTACION;
  return grupos
    .map((g) => {
      const suyas = secciones.filter((s) => s.grupo === g.id);
      // Se decide con todas las del grupo, no con las presentes: un grupo no gana ni pierde
      // su título de una estación a otra.
      const todas = SECCIONES_ESTACION.filter((s) => s.grupo === g.id);
      return { ...g, secciones: suyas, conTitulo: !(todas.length === 1 && todas[0].titulo === g.titulo) };
    })
    .filter((g) => g.secciones.length > 0);
}
