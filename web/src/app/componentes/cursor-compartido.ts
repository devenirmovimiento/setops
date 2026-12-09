// Cursor compartido entre gráficas apiladas (las del explorador, las del histórico de una
// estación): al leer un instante en una, las demás de su grupo marcan ese mismo instante. Es
// un almacén mínimo en el navegador, por grupo, para `useSyncExternalStore` en la capa de
// lectura (lectura-grafica.tsx). Se comparte el instante (segundos Unix), no la posición:
// cada gráfica lo lleva a su propio eje.

/** El instante que se está leyendo en un grupo y qué gráfica lo lee. */
export interface CursorCompartido {
  /** Id de la capa de lectura que lo publica: ella no lo dibuja dos veces. */
  origen: string;
  t: number;
}

const cursores = new Map<string, CursorCompartido | null>();
const oyentes = new Map<string, Set<() => void>>();

export function leerCursor(grupo: string): CursorCompartido | null {
  return cursores.get(grupo) ?? null;
}

/**
 * Pone (o quita, con `null`) el cursor de un grupo y avisa a sus gráficas. Quitar solo vale
 * para quien lo puso (`origen`), para que una gráfica que suelta su lectura no borre la de
 * otra que acaba de empezar.
 */
export function publicarCursor(grupo: string, cursor: CursorCompartido | null, origen?: string): void {
  const actual = cursores.get(grupo) ?? null;
  if (cursor === null) {
    if (actual === null || (origen !== undefined && actual.origen !== origen)) return;
  } else if (actual && actual.origen === cursor.origen && actual.t === cursor.t) {
    return;
  }
  cursores.set(grupo, cursor);
  for (const avisar of oyentes.get(grupo) ?? []) avisar();
}

export function suscribirCursor(grupo: string, avisar: () => void): () => void {
  let lista = oyentes.get(grupo);
  if (!lista) {
    lista = new Set();
    oyentes.set(grupo, lista);
  }
  lista.add(avisar);
  return () => {
    lista.delete(avisar);
  };
}

/** El instante de una posición `x` del viewBox en un eje de tiempo de `x0` a `x1`. */
export function instanteDeX(x: number, eje: { x0: number; x1: number; desde_s: number; hasta_s: number }): number {
  return eje.desde_s + ((x - eje.x0) / (eje.x1 - eje.x0)) * (eje.hasta_s - eje.desde_s);
}

/** La posición `x` del viewBox de un instante, o `null` si cae fuera del eje. */
export function xDeInstante(t: number, eje: { x0: number; x1: number; desde_s: number; hasta_s: number }): number | null {
  if (t < eje.desde_s || t > eje.hasta_s || eje.hasta_s <= eje.desde_s) return null;
  return eje.x0 + ((t - eje.desde_s) / (eje.hasta_s - eje.desde_s)) * (eje.x1 - eje.x0);
}
