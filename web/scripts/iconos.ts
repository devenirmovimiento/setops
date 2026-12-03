// `npm run iconos`: escribe src/app/icon.svg, src/app/apple-icon.png y los PNG del manifiesto
// en public/ a partir de src/lib/icono.ts. Los archivos se versionan; tests/icono.test.ts
// falla si dejan de coincidir con lo que sale de aquí.

import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { archivosIconos } from "../src/lib/icono";

const web = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
for (const { ruta, contenido } of archivosIconos()) {
  const destino = path.join(web, ruta);
  mkdirSync(path.dirname(destino), { recursive: true });
  writeFileSync(destino, contenido);
  console.log(ruta);
}
