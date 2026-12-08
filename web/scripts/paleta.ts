// `npm run paleta`: escribe en src/app/estilos/variables.css los dos bloques de la paleta (el
// del tema claro y el de los pares claro/oscuro) a partir de src/lib/paleta.ts, la única
// fuente de los colores. tests/paleta.test.ts falla si la hoja deja de coincidir.

import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { variablesConPaleta } from "../src/lib/paleta";

const hoja = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../src/app/estilos/variables.css");
const antes = readFileSync(hoja, "utf8");
const despues = variablesConPaleta(antes);
if (despues === antes) console.log("variables.css ya estaba al día");
else {
  writeFileSync(hoja, despues);
  console.log("variables.css actualizada");
}
