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
  /** La capa (`@layer`) en la que se importa: `componentes`. Vacía, la de Bardioc (sin capa). */
  capa: string;
  css: string;
};

/**
 * Una línea del índice que importa una hoja en su capa: `@import "./estilos/x.css" layer(capa);`,
 * o sin capa (`@import "./estilos/bardioc.css";`, la del bloque 6).
 */
const IMPORTACION = /^@import "\.\/estilos\/([^"]+)"(?: layer\(([\w-]+)\))?;$/;

/** La importación de @bardioc/ui, entera y con sus propias capas, al principio del índice. */
export const IMPORTACION_BARDIOC = '@import "@bardioc/ui/styles/bardioc-ui.css";';

/** La declaración del orden de las capas: `@layer variables, base, …;`. */
const ORDEN_CAPAS = /^@layer ([\w-]+(?:, [\w-]+)*);$/;

/** El índice, tal cual. */
export const INDICE = readFileSync(path.join(APP, "globals.css"), "utf8");

/** Las hojas que importa el índice, en su orden, cada una con el bloque al que pertenece. */
export function leerHojas(indice: string = INDICE): Hoja[] {
  const hojas: Hoja[] = [];
  let bloque = "";
  for (const linea of indice.split("\n")) {
    const titulo = /^ {3}(\d)\. (\S+)\./.exec(linea);
    if (titulo) bloque = `${titulo[1]}. ${titulo[2]}`;
    const importada = IMPORTACION.exec(linea);
    if (importada) {
      hojas.push({
        ruta: importada[1],
        bloque,
        capa: importada[2] ?? "",
        css: readFileSync(path.join(APP, "estilos", importada[1]), "utf8"),
      });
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

/** Las capas en el orden en que las declara el índice (`@layer a, b, c;`), o [] si no lo hace. */
export function ordenDeCapas(indice: string = INDICE): string[] {
  for (const linea of indice.split("\n")) {
    const m = ORDEN_CAPAS.exec(linea.trim());
    if (m) return m[1].split(", ");
  }
  return [];
}

/**
 * Las líneas del índice que no son comentario, línea en blanco, la declaración del orden de
 * las capas, un `@import` de una hoja ni el de @bardioc/ui.
 */
export function reglasEnElIndice(indice: string = INDICE): string[] {
  return indice
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .split("\n")
    .map((l) => l.trim())
    .filter((l) => l !== "" && !IMPORTACION.test(l) && !ORDEN_CAPAS.test(l) && l !== IMPORTACION_BARDIOC);
}
