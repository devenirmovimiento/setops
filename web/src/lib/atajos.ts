// Atajos de teclado de la web: la única lista, de la que salen el comportamiento
// (componentes/atajos-teclado.tsx), la hoja de ayuda que abre `?` y la tabla de /referencia/ayuda.
// Sin React ni Next: lo usan el componente y los tests.
//
// Reglas (WCAG 2.1.4, atajos de una sola tecla):
// - Teclas sueltas sin Ctrl, Alt ni ⌘: no pisan los atajos del navegador ni los del sistema.
//   Se evitan `/` y `'`, que en Firefox abren la búsqueda rápida en la página.
// - No actúan mientras se escribe en un campo (ni en un desplegable o un texto editable), ni
//   con un modal abierto, ni si otro componente ya ha usado la tecla.
// - Un lector de pantalla en modo exploración se queda con las letras (saltar a títulos, a
//   botones…) antes de que lleguen a la página: no se pisan, mandan las suyas.
// - Se pueden desactivar en /sistema (cookie `setops_atajos`, del dispositivo).

import { rutaInicio } from "./demo";

export type GrupoAtajo = "ir" | "hacer";

export type AccionAtajo =
  | { tipo: "ir"; href: string }
  | { tipo: "buscar" }
  | { tipo: "anotar" }
  | { tipo: "tarea" }
  | { tipo: "subseccion" }
  | { tipo: "ordenar-barra" }
  | { tipo: "barra" }
  | { tipo: "ayuda" };

export interface Atajo {
  id: string;
  /** Las teclas en orden: una (`?`) o dos (`g` y luego `c`). Como `KeyboardEvent.key`. */
  teclas: readonly string[];
  /** Lo que hace, para la hoja de ayuda. */
  texto: string;
  grupo: GrupoAtajo;
  accion: AccionAtajo;
}

/** La tecla que empieza las secuencias de «ir a» (como en GitHub o Gmail). */
export const TECLA_IR = "g";

/** Tiempo para pulsar la segunda tecla de una secuencia. */
export const ESPERA_SECUENCIA_MS = 1500;

export const GRUPOS_ATAJOS: readonly { id: GrupoAtajo; titulo: string }[] = [
  { id: "ir", titulo: "Ir a" },
  { id: "hacer", titulo: "Hacer" },
];

const ir = (id: string, tecla: string, texto: string, href: string): Atajo => ({
  id,
  teclas: [TECLA_IR, tecla],
  texto,
  grupo: "ir",
  accion: { tipo: "ir", href },
});

export const ATAJOS: readonly Atajo[] = [
  ir("ir-panel", "i", "Inicio (el panel)", rutaInicio()),
  ir("ir-actividad", "a", "Actividad", "/actividad"),
  ir("ir-tareas", "t", "Tareas", "/tareas"),
  ir("ir-calendario", "l", "Calendario", "/calendario"),
  ir("ir-cultivos", "c", "Cultivos", "/cultivos"),
  ir("ir-recetas", "r", "Especies y recetas", "/recetas"),
  ir("ir-estaciones", "e", "Estaciones", "/estaciones"),
  ir("ir-graficas", "f", "Gráficas", "/graficas"),
  ir("ir-inventario", "v", "Inventario", "/inventario"),
  ir("ir-sistema", "s", "Sistema", "/sistema"),
  ir("ir-ayuda", "y", "Ayuda", "/referencia/ayuda"),
  { id: "buscar", teclas: ["b"], texto: "Buscar (también Ctrl+K o ⌘K)", grupo: "hacer", accion: { tipo: "buscar" } },
  { id: "anotar", teclas: ["n"], texto: "Anotar en el diario (del cultivo que se está viendo)", grupo: "hacer", accion: { tipo: "anotar" } },
  { id: "tarea", teclas: ["t"], texto: "Apuntar una tarea", grupo: "hacer", accion: { tipo: "tarea" } },
  // Las dos siguientes no pasan por `resolverAtajo` (no son letras sueltas): las atienden la
  // cabecera de cada sección (componentes/teclas-pestanas.tsx) y la barra lateral
  // (componentes/navegacion.tsx). Están aquí para que salgan en la hoja de ayuda.
  {
    id: "subseccion-anterior",
    teclas: ["ArrowLeft"],
    texto: "Subsección anterior de la sección que se está viendo",
    grupo: "ir",
    accion: { tipo: "subseccion" },
  },
  {
    id: "subseccion-siguiente",
    teclas: ["ArrowRight"],
    texto: "Subsección siguiente",
    grupo: "ir",
    accion: { tipo: "subseccion" },
  },
  {
    id: "ordenar-barra",
    teclas: ["Alt+Shift+ArrowUp"],
    texto: "Con el foco en una entrada de la barra lateral: subirla (con ↓, bajarla). También se arrastran con el ratón",
    grupo: "hacer",
    accion: { tipo: "ordenar-barra" },
  },
  { id: "barra", teclas: ["p"], texto: "Plegar o desplegar la barra lateral", grupo: "hacer", accion: { tipo: "barra" } },
  { id: "ayuda", teclas: ["?"], texto: "Esta hoja con todos los atajos", grupo: "hacer", accion: { tipo: "ayuda" } },
];

/** Cookie del dispositivo con los atajos apagados (`no`); sin ella, encendidos. */
export const COOKIE_ATAJOS = "setops_atajos";

export function atajosActivos(valor: unknown): boolean {
  return valor !== "no";
}

/** Lo que hace falta de un evento de teclado (`KeyboardEvent`). */
export interface Pulsacion {
  key: string;
  ctrlKey: boolean;
  metaKey: boolean;
  altKey: boolean;
  repeat?: boolean;
  isComposing?: boolean;
  defaultPrevented?: boolean;
}

/** Lo que hace falta del elemento con el foco (`document.activeElement` o el destino del evento). */
export interface ElementoFoco {
  tagName: string;
  isContentEditable?: boolean;
  type?: string;
  getAttribute?: (nombre: string) => string | null;
}

/** Tipos de `<input>` en los que no se escribe: ahí los atajos sí actúan. */
const ENTRADAS_SIN_TEXTO = new Set(["button", "submit", "reset", "checkbox", "radio", "range", "color", "file", "image", "hidden"]);

/** ¿Se está escribiendo (o eligiendo) en este elemento? Entonces la tecla es suya. */
export function esCampo(el: ElementoFoco | null | undefined): boolean {
  if (!el) return false;
  if (el.isContentEditable) return true;
  const etiqueta = el.tagName.toUpperCase();
  if (etiqueta === "TEXTAREA" || etiqueta === "SELECT") return true;
  if (etiqueta === "INPUT") return !ENTRADAS_SIN_TEXTO.has((el.type ?? "text").toLowerCase());
  const rol = el.getAttribute?.("role");
  return rol === "textbox" || rol === "combobox" || rol === "searchbox" || rol === "spinbutton";
}

/**
 * La tecla que cuenta para los atajos, o `null` si la pulsación no es para ellos: con Ctrl,
 * Alt o ⌘ (son del navegador o del sistema; AltGr llega como Ctrl+Alt), repetida por dejarla
 * pulsada, a media composición (acentos) o ya usada por otro. Mayúsculas sí vale (`?`), y una
 * letra cuenta igual en mayúscula.
 */
export function teclaDeAtajo(p: Pulsacion): string | null {
  if (p.ctrlKey || p.metaKey || p.altKey || p.repeat || p.isComposing || p.defaultPrevented) return null;
  if (p.key.length !== 1) return null;
  return /^[A-Z]$/.test(p.key) ? p.key.toLowerCase() : p.key;
}

/** Estado entre teclas: la primera de una secuencia y cuándo se pulsó. */
export interface Secuencia {
  tecla: string;
  t_ms: number;
}

/**
 * Qué hace una tecla, dada la secuencia empezada (o ninguna): el atajo que se cumple, o la
 * secuencia que queda pendiente (`g` sola espera la segunda), o nada. Una secuencia caduca a
 * los `ESPERA_SECUENCIA_MS`.
 */
export function resolverAtajo(
  tecla: string,
  previa: Secuencia | null,
  ahora_ms: number,
  atajos: readonly Atajo[] = ATAJOS,
): { atajo: Atajo | null; secuencia: Secuencia | null } {
  const viva = previa && ahora_ms - previa.t_ms <= ESPERA_SECUENCIA_MS ? previa : null;
  if (viva) {
    const atajo = atajos.find((a) => a.teclas.length === 2 && a.teclas[0] === viva.tecla && a.teclas[1] === tecla);
    // Tras la primera tecla, la segunda no vale como atajo suelto: `g` y luego `t` es «Tareas», no «Apuntar una tarea».
    return { atajo: atajo ?? null, secuencia: null };
  }
  if (atajos.some((a) => a.teclas.length === 2 && a.teclas[0] === tecla)) return { atajo: null, secuencia: { tecla, t_ms: ahora_ms } };
  return { atajo: atajos.find((a) => a.teclas.length === 1 && a.teclas[0] === tecla) ?? null, secuencia: null };
}

const NOMBRES_TECLA: Record<string, string> = {
  "?": "?",
  ArrowLeft: "←",
  ArrowRight: "→",
  "Alt+Shift+ArrowUp": "Alt+Mayús+↑",
};

const LECTURA_TECLA: Record<string, string> = {
  ArrowLeft: "flecha izquierda",
  ArrowRight: "flecha derecha",
  "Alt+Shift+ArrowUp": "Alt, Mayúsculas y flecha arriba",
};

/** Cómo se lee una tecla en la hoja de ayuda. */
export function nombreTecla(tecla: string): string {
  return NOMBRES_TECLA[tecla] ?? tecla.toUpperCase();
}

/** Cómo se dice un atajo entero a un lector de pantalla: «G y luego T». */
export function textoTeclas(a: Pick<Atajo, "teclas">): string {
  return a.teclas.map((t) => LECTURA_TECLA[t] ?? nombreTecla(t)).join(" y luego ");
}
