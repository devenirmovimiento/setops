// Los estilos de la web, para los tests que los leen: `src/app/globals.css` es un índice que
// importa las hojas de `src/app/estilos/` en el orden de la cascada (web/README.md,
// «Estilos»). Los tests comprueban todas las hojas, juntas y en ese orden, no el índice.

import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const APP = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../src/app");

export type Hoja = {
  /** Ruta desde `src/app/estilos/`, con `/`: `componentes/tarjetas.css`. */
  ruta: string;
  /** Número y nombre del bloque del índice bajo el que se importa: `4. Componentes`. */
  bloque: string;
  css: string;
};

/** El índice, tal cual. */
export const INDICE = readFileSync(path.join(APP, "globals.css"), "utf8");

/** Las hojas que importa el índice, en su orden, cada una con el bloque al que pertenece. */
export function leerHojas(indice: string = INDICE): Hoja[] {
  const hojas: Hoja[] = [];
  let bloque = "";
  for (const linea of indice.split("\n")) {
    const titulo = /^ {3}(\d)\. (\S+)\./.exec(linea);
    if (titulo) bloque = `${titulo[1]}. ${titulo[2]}`;
    const importada = /^@import "\.\/estilos\/([^"]+)";$/.exec(linea);
    if (importada) {
      hojas.push({ ruta: importada[1], bloque, css: readFileSync(path.join(APP, "estilos", importada[1]), "utf8") });
    }
  }
  return hojas;
}

/** Todas las hojas seguidas, en el orden en el que las aplica el navegador. */
export function leerEstilos(): string {
  return leerHojas()
    .map((h) => h.css)
    .join("\n");
}

/** Todos los `.css` que hay bajo un directorio, con su ruta relativa a él. */
function cssBajo(directorio: string): string[] {
  return readdirSync(directorio, { recursive: true, encoding: "utf8" })
    .filter((f) => f.endsWith(".css"))
    .map((f) => f.split(path.sep).join("/"))
    .sort();
}

/** Los archivos `.css` que hay en `src/app/estilos/`, estén importados o no. */
export const hojasEnDisco = (): string[] => cssBajo(path.join(APP, "estilos"));

/** Todos los `.css` de `src/`, con su ruta desde `src/`. */
export const cssDelFuente = (): string[] => cssBajo(path.resolve(APP, ".."));

/** Las líneas del índice que no son comentario, línea en blanco ni un `@import` de una hoja. */
export function reglasEnElIndice(indice: string = INDICE): string[] {
  return indice
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .split("\n")
    .map((l) => l.trim())
    .filter((l) => l !== "" && !/^@import "\.\/estilos\/[^"]+";$/.test(l));
}
