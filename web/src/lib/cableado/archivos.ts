// Los archivos de docs/esquemas/ que salen de los datos del cableado. Los escribe
// `npm run esquemas` (scripts/esquemas.ts) y los compara tests/cableado.test.ts.

import { VARIANTES } from "./datos";
import { esquemaSvg } from "./svg";
import { conexionesMarkdown } from "./tabla";

/** Carpeta de destino, relativa a la raíz del repositorio. */
export const CARPETA_ESQUEMAS = "docs/esquemas";

export function archivosEsquemas(): { nombre: string; contenido: string }[] {
  return [
    ...VARIANTES.map((v) => ({ nombre: `${v.id}.svg`, contenido: esquemaSvg(v.id) })),
    { nombre: "conexiones.md", contenido: conexionesMarkdown() },
  ];
}
