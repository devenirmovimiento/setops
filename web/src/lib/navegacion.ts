// Secciones de la cabecera y a cuál pertenece cada ruta. Sin dependencias de React ni de
// Next: lo usan la navegación de la cabecera (componente cliente) y los tests.

export type Seccion = "estaciones" | "cultivos" | "sistema";

export const SECCIONES: readonly { id: Seccion; texto: string; href: string }[] = [
  { id: "estaciones", texto: "Estaciones", href: "/" },
  { id: "cultivos", texto: "Cultivos", href: "/cultivos" },
  { id: "sistema", texto: "Sistema", href: "/sistema" },
];

/** ¿La ruta es `base` o algo debajo de ella? (`/cultivos/3` sí; `/cultivosx` no). */
function bajo(ruta: string, base: string): boolean {
  return ruta === base || ruta.startsWith(`${base}/`);
}

/**
 * Sección de la cabecera que se marca como actual para una ruta: la portada y
 * `/estaciones/*` son Estaciones; `/cultivos/*`, `/recetas/*` y `/especies/*`, Cultivos; `/sistema` y
 * `/cableado`, Sistema. Cualquier otra (`/entrar`, una que no existe) no marca ninguna.
 */
export function seccionActiva(ruta: string | null | undefined): Seccion | null {
  if (!ruta) return null;
  // Sin consulta ni ancla, y sin la barra final que puede traer.
  const limpia = ruta.replace(/[?#].*$/, "").replace(/(.)\/+$/, "$1");
  if (limpia === "/" || bajo(limpia, "/estaciones")) return "estaciones";
  if (bajo(limpia, "/cultivos") || bajo(limpia, "/recetas") || bajo(limpia, "/especies")) return "cultivos";
  if (bajo(limpia, "/sistema") || bajo(limpia, "/cableado") || bajo(limpia, "/informes")) return "sistema";
  return null;
}

/** Texto del contador de alertas de la cabecera; vacío si no hay ninguna. */
export function textoContadorAlertas(n: number): string {
  if (n <= 0) return "";
  return n === 1 ? "1 alerta activa" : `${n} alertas activas`;
}
