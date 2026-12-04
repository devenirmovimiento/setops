// Lista única de las secciones del panel de una estación (`/estaciones/<id>`). De ella
// salen el orden en que se pintan, el índice de anclas del modo en profundidad y el pie
// «En profundidad hay además» del modo día a día (src/lib/vista.ts). Sin dependencias de
// React ni de Next: la usan la página y los tests.
//
// Una sección nueva del panel se añade aquí, en su grupo, y la página le da contenido con
// el mismo `id`: un test comprueba que no hay `<section id>` en la página fuera de la lista.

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
    enProfundidad: "el histórico de hasta un año, con el VPD y el CSV",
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
  {
    id: "mantenimiento",
    titulo: "Mantenimiento",
    grupo: "mantenimiento",
    nivel: "profundo",
    enProfundidad: "el mantenimiento de la caja (depósito, filtro, discos, calibración y limpieza)",
  },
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

/** Lo mismo que `seccionesDe`, por grupos y sin los grupos que se quedan vacíos. */
export function gruposDe(vista: Vista, presentes: Presentes = {}): GrupoConSecciones[] {
  const secciones = seccionesDe(vista, presentes);
  return GRUPOS_ESTACION.map((g) => {
    const suyas = secciones.filter((s) => s.grupo === g.id);
    // Se decide con todas las del grupo, no con las del modo: un grupo no gana ni pierde su
    // título al cambiar de modo.
    const todas = SECCIONES_ESTACION.filter((s) => s.grupo === g.id);
    return { ...g, secciones: suyas, conTitulo: !(todas.length === 1 && todas[0].titulo === g.titulo) };
  }).filter((g) => g.secciones.length > 0);
}

/**
 * Lo que el modo día a día deja fuera, para `PieProfundidad`: cada entrada enlaza a su
 * sección con `?vista=profundo#<id>`. Con las mismas `presentes` que la página.
 */
export function omitidoEnDiario(presentes: Presentes = {}): { texto: string; ancla: string }[] {
  return SECCIONES_ESTACION.filter((s) => presente(s.id, presentes)).flatMap((s: SeccionEstacion) =>
    s.enProfundidad ? [{ texto: s.enProfundidad, ancla: s.id }] : [],
  );
}
