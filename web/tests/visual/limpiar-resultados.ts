// globalSetup de la regresión visual: borra las diferencias de la ejecución anterior una sola
// vez, antes de la primera batería (cada una deja las suyas en la misma carpeta).

import { rmSync } from "node:fs";
import { fileURLToPath } from "node:url";

export default function limpiarResultados(): void {
  rmSync(fileURLToPath(new URL("./resultados", import.meta.url)), { recursive: true, force: true });
}
