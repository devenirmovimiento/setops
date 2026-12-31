// Acciones rápidas del móvil (/rapido y el «+» de la navegación de abajo, componentes/boton-accion-rapida.tsx):
// lo poco que se hace delante de las cajas, cada cosa en una sola pantalla. Aquí, sin React ni
// Next, lo que decide qué se enseña: qué acciones hay, sobre qué se hace cada una, qué cultivo
// o caja ya viene elegido (por la página de la que se viene o por el último usado) y la
// navegación inferior. Las acciones en sí son las de siempre (cultivos/acciones.ts,
// tareas/acciones.ts, inventario/acciones.ts y las de la estación): aquí no se escribe nada.

import { RUTA_PANEL_DEMO, rutaInicio } from "./demo";

export type IdAccionRapida = "anotar" | "foto" | "cosecha" | "medida" | "tarea" | "compra" | "luz" | "pausa" | "deposito";

/** Sobre qué se hace: un cultivo en curso, una caja o nada (las tareas y la compra se eligen en su lista). */
export type SobreQue = "cultivo" | "estacion" | "nada";

export interface AccionRapida {
  id: IdAccionRapida;
  titulo: string;
  /** Una línea bajo el título, en la hoja y en /rapido. */
  detalle: string;
  sobre: SobreQue;
  /** Lo que se dice al terminar, delante del nombre: «Anotado en Bloque A». */
  hecho: string;
}

export const ACCIONES_RAPIDAS: readonly AccionRapida[] = [
  { id: "anotar", titulo: "Anotar", detalle: "Una nota o una incidencia en el diario", sobre: "cultivo", hecho: "Anotado en" },
  { id: "foto", titulo: "Foto", detalle: "Abre la cámara y la guarda en el diario", sobre: "cultivo", hecho: "Foto guardada en" },
  { id: "cosecha", titulo: "Cosecha", detalle: "Peso o cantidad, y de qué tanda", sobre: "cultivo", hecho: "Cosecha apuntada en" },
  { id: "medida", titulo: "Medida", detalle: "Altura, hojas, diámetro o peso, con lo último ya puesto", sobre: "cultivo", hecho: "Medida apuntada en" },
  { id: "tarea", titulo: "Tarea hecha", detalle: "Las de hoy y las vencidas, de un toque", sobre: "nada", hecho: "Hecha" },
  { id: "compra", titulo: "Lista de la compra", detalle: "Lo que falta: márcalo en la tienda y apunta lo comprado", sobre: "nada", hecho: "Apuntado" },
  { id: "luz", titulo: "Encender la luz", detalle: "15 minutos, para revisar el cultivo o hacerle una foto", sobre: "estacion", hecho: "Encendida" },
  { id: "pausa", titulo: "Pausar la caja", detalle: "Para abrirla sin que nebulice ni ventile; y reanudar", sobre: "estacion", hecho: "Pausada" },
  { id: "deposito", titulo: "Rellené el depósito", detalle: "U otro mantenimiento rápido de la caja", sobre: "estacion", hecho: "Apuntado en" },
];

export function esAccionRapida(v: unknown): v is IdAccionRapida {
  return typeof v === "string" && ACCIONES_RAPIDAS.some((a) => a.id === v);
}

export function accionRapida(id: IdAccionRapida): AccionRapida {
  return ACCIONES_RAPIDAS.find((a) => a.id === id)!;
}

/**
 * Las acciones que se ofrecen: todas menos «Rellené el depósito» si ninguna caja tiene
 * apuntado lo que aguanta su depósito (sin eso no hay recordatorio que reiniciar) y «Encender
 * la luz» si ninguna lleva luces.
 */
export function accionesDisponibles(hayDeposito: boolean, hayLuces: boolean): readonly AccionRapida[] {
  return ACCIONES_RAPIDAS.filter((a) => (a.id !== "deposito" || hayDeposito) && (a.id !== "luz" || hayLuces));
}

/** Un mantenimiento que se apunta de un toque, con el texto de su botón. */
export interface MantenimientoDeUnToque {
  tipo: "deposito" | "limpieza_deposito" | "filtro" | "discos" | "limpieza";
  texto: string;
  /** El texto del segundo botón, que apunta también el relleno del depósito. Sin él no se ofrece. */
  conRelleno?: string;
}

/**
 * Los mantenimientos que se apuntan de un toque desde «Rellené el depósito»: el depósito
 * primero, solo si la caja tiene apuntado lo que aguanta, y los otros que se hacen con la caja
 * abierta. Vaciar y limpiar el depósito, solo si lleva atomizadores (sin ellos no hay depósito); con
 * `conRelleno` lleva un segundo botón que apunta también el relleno, si la caja lleva su cuenta.
 * La calibración del CO₂ no: se hace desde su sección, con la placa.
 */
export function mantenimientosRapidos({ conDeposito, conAtomizadores }: { conDeposito: boolean; conAtomizadores: boolean }): MantenimientoDeUnToque[] {
  return [
    ...(conDeposito ? [{ tipo: "deposito" as const, texto: "Rellené el depósito" }] : []),
    ...(conAtomizadores
      ? [{ tipo: "limpieza_deposito" as const, texto: "Vacié y limpié el depósito", ...(conDeposito ? { conRelleno: "Lo vacié, lo limpié y lo rellené" } : {}) }]
      : []),
    { tipo: "filtro", texto: "Cambié el filtro HEPA" },
    { tipo: "discos", texto: "Cambié los discos" },
    { tipo: "limpieza", texto: "Limpié la caja" },
  ];
}

/** Lo que ya viene elegido: el cultivo o la caja de la página desde la que se abre. */
export interface Contexto {
  cultivo?: number;
  estacion?: number;
}

/**
 * El cultivo o la caja de una ruta: `/cultivos/3` (y sus subpáginas, también desde el QR de
 * su etiqueta) o `/estaciones/2…`. Cualquier otra ruta, nada.
 */
export function contextoDeRuta(ruta: string | null | undefined): Contexto {
  if (!ruta) return {};
  const limpia = ruta.replace(/[?#].*$/, "");
  const cultivo = /^\/cultivos\/(\d+)(?:\/|$)/.exec(limpia);
  if (cultivo) return { cultivo: Number(cultivo[1]) };
  const estacion = /^\/estaciones\/(\d+)(?:\/|$)/.exec(limpia);
  if (estacion) return { estacion: Number(estacion[1]) };
  return {};
}

/** Enlace a /rapido (con la acción, si se da) que conserva el cultivo o la caja elegidos. */
export function enlaceRapido(accion?: IdAccionRapida, contexto: Contexto = {}): string {
  const p = new URLSearchParams();
  if (accion) p.set("accion", accion);
  if (contexto.cultivo !== undefined) p.set("cultivo", String(contexto.cultivo));
  if (contexto.estacion !== undefined) p.set("estacion", String(contexto.estacion));
  const q = p.toString();
  return q ? `/rapido?${q}` : "/rapido";
}

/** Un id de la consulta (`?cultivo=3`); `undefined` si falta o no es un entero positivo. */
export function leerId(v: string | string[] | undefined): number | undefined {
  const s = Array.isArray(v) ? v[0] : v;
  return s !== undefined && /^\d+$/.test(s) && Number(s) > 0 ? Number(s) : undefined;
}

/**
 * El último cultivo y la última caja usados en una acción rápida, en una cookie del
 * dispositivo (como el tema): `c3-e1`, `c3-`, `-e1`. La escribe el navegador al elegir
 * (componentes/acciones-rapidas.tsx); sirve para poner esos primeros la próxima vez.
 */
export const COOKIE_RAPIDO = "setops_rapido";

export function leerUltimos(valor: string | undefined): Contexto {
  const m = /^(?:c(\d+))?-(?:e(\d+))?$/.exec(valor ?? "");
  if (!m) return {};
  return {
    ...(m[1] ? { cultivo: Number(m[1]) } : {}),
    ...(m[2] ? { estacion: Number(m[2]) } : {}),
  };
}

/** El valor de la cookie con lo nuevo elegido encima de lo que había. */
export function codificarUltimos(previos: Contexto, nuevo: Contexto): string {
  const c = nuevo.cultivo ?? previos.cultivo;
  const e = nuevo.estacion ?? previos.estacion;
  return `${c !== undefined ? `c${c}` : ""}-${e !== undefined ? `e${e}` : ""}`;
}

/**
 * Las opciones con las preferidas delante, en el orden dado (la del último uso, luego las de
 * la caja de la que se viene…), y el resto como venían.
 */
export function ordenarPreferidos<T extends { id: number }>(opciones: readonly T[], preferidos: readonly (number | undefined)[]): T[] {
  const orden = preferidos.filter((p): p is number => p !== undefined);
  const peso = (o: T) => {
    const i = orden.indexOf(o.id);
    return i === -1 ? orden.length : i;
  };
  return [...opciones].map((o, i) => ({ o, i })).sort((a, b) => peso(a.o) - peso(b.o) || a.i - b.i).map((x) => x.o);
}

export type Eleccion<T> = { tipo: "elegido"; opcion: T } | { tipo: "elegir"; opciones: T[] } | { tipo: "ninguno" };

/**
 * Sobre qué se hace la acción: el pedido si existe; si solo hay uno, ese (no se pregunta); si
 * no hay ninguno, nada; y si hay varios, la lista para elegir con los preferidos delante.
 */
export function elegir<T extends { id: number }>(
  opciones: readonly T[],
  pedido: number | undefined,
  preferidos: readonly (number | undefined)[] = [],
): Eleccion<T> {
  const encontrado = pedido === undefined ? undefined : opciones.find((o) => o.id === pedido);
  if (encontrado) return { tipo: "elegido", opcion: encontrado };
  if (opciones.length === 0) return { tipo: "ninguno" };
  if (opciones.length === 1) return { tipo: "elegido", opcion: opciones[0] };
  return { tipo: "elegir", opciones: ordenarPreferidos(opciones, preferidos) };
}

/**
 * Lo que se dice al terminar: «Anotado en Bloque A.» y, detrás, lo que añade el servidor
 * (las fotos, si el cultivo ha pasado de fase…) sin repetir su «Anotado en el diario».
 */
export function mensajeHecho(accion: IdAccionRapida, nombre: string, delServidor = ""): string {
  const resto = delServidor.replace(/^Anotado en el diario[^.]*\.\s*/, "").trim();
  return `${accionRapida(accion).hecho} ${nombre}.${resto ? ` ${resto}` : ""}`;
}

// --- Navegación inferior --------------------------------------------------------------------

/** Los cuatro destinos de la barra de abajo del móvil; lo demás, tras «Más» (la barra entera). */
export const DESTINOS_INFERIORES: readonly { id: "panel" | "tareas" | "cultivos" | "estaciones"; texto: string; href: string; icono: string }[] = [
  { id: "panel", texto: "Panel", href: rutaInicio(), icono: "panel" },
  { id: "tareas", texto: "Tareas", href: "/tareas", icono: "tareas" },
  { id: "cultivos", texto: "Cultivos", href: "/cultivos", icono: "cultivos" },
  { id: "estaciones", texto: "Estaciones", href: "/estaciones", icono: "todas" },
];

/** El destino de abajo que se marca para una ruta, o `null` si es de los de «Más». */
export function destinoInferior(ruta: string | null | undefined): (typeof DESTINOS_INFERIORES)[number]["id"] | null {
  if (!ruta) return null;
  const limpia = ruta.replace(/[?#].*$/, "").replace(/(.)\/+$/, "$1");
  if (limpia === "/" || limpia === RUTA_PANEL_DEMO) return "panel";
  const bajo = (base: string) => limpia === base || limpia.startsWith(`${base}/`);
  if (bajo("/tareas")) return "tareas";
  if (bajo("/cultivos")) return "cultivos";
  if (bajo("/estaciones") || bajo("/graficas")) return "estaciones";
  return null;
}

/** Si la ruta es ya la de las acciones rápidas: ahí el «+» es un enlace a su lista y no abre la hoja. */
export function enAccionesRapidas(ruta: string | null | undefined): boolean {
  return !!ruta && (ruta === "/rapido" || ruta.startsWith("/rapido?") || ruta.startsWith("/rapido/"));
}
