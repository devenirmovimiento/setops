// Comparar versiones «X.Y.Z» del firmware y de la web. Sin dependencias: lo usan tanto lo que
// ofrece un firmware (firmware-disponible.ts) como lo que lo envía (ota.ts).

/** `[mayor, menor, parche]` del principio de una versión («0.17.0», «0.17.0-sim»), o `null`. */
export function partesVersion(version: string | null | undefined): [number, number, number] | null {
  const m = /^(\d+)\.(\d+)\.(\d+)/.exec(version ?? "");
  return m ? [Number(m[1]), Number(m[2]), Number(m[3])] : null;
}

/** Negativo si `a` es anterior a `b`, positivo si es posterior, 0 si son la misma; `null` si alguna no es una versión. */
export function compararVersiones(a: string | null | undefined, b: string | null | undefined): number | null {
  const [x, y] = [partesVersion(a), partesVersion(b)];
  if (!x || !y) return null;
  return x[0] - y[0] || x[1] - y[1] || x[2] - y[2];
}
