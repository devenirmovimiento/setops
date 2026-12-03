// `npm run esquemas`: escribe docs/esquemas/<variante>.svg y docs/esquemas/conexiones.md a
// partir de src/lib/cableado/datos.ts. Los archivos se versionan; tests/cableado.test.ts
// falla si dejan de coincidir con lo que sale de aquí.

import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { CARPETA_ESQUEMAS, archivosEsquemas } from "../src/lib/cableado/archivos";

const raiz = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const carpeta = path.join(raiz, CARPETA_ESQUEMAS);
mkdirSync(carpeta, { recursive: true });
for (const { nombre, contenido } of archivosEsquemas()) {
  writeFileSync(path.join(carpeta, nombre), contenido);
  console.log(`${CARPETA_ESQUEMAS}/${nombre}`);
}
