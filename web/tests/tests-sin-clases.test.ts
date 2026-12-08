// Los tests prueban lo que la página enseña y hace, no su aspecto: buscan por rol, por texto
// accesible, por `id` o por un atributo `data-*` estable, nunca por una clase. Las clases son
// de los estilos y cambian con el diseño; lo que protege el aspecto es la regresión visual
// (`npm run test:visual`). Este test recorre los tests (unitarios y e2e) y falla si alguno
// vuelve a citar una clase. Detalle en web/README.md, «Tests».

import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const TESTS = path.dirname(fileURLToPath(import.meta.url));
const ESTE = path.basename(fileURLToPath(import.meta.url));

/** Funciones que reciben un selector CSS como primer argumento. */
const CON_SELECTOR = [
  "locator",
  "querySelector",
  "querySelectorAll",
  "closest",
  "matches",
  "waitForSelector",
  "\\$",
  "\\$\\$",
  "\\$eval",
  "\\$\\$eval",
  "pequenos",
];

const LLAMADA_CON_SELECTOR = new RegExp(String.raw`(?:^|[^\w$])(?:${CON_SELECTOR.join("|")})\(\s*(["'\`])((?:(?!\1)[^\\]|\\.)*)\1`, "g");

/** Un selector de clase (`.tarjeta`, `li.tarea`, `[x] .y`), no una ruta (`./x`, `.next`, `a.ts`). */
const SELECTOR_DE_CLASE = /(?:^|[\s,>+~(\w\])])\.(?!next\b)[a-zA-Z_][\w-]*/;

/** Lo que delata que un test depende de una clase. Devuelve una descripción por cada uso. */
export function usosDeClases(fuente: string): string[] {
  const usos: string[] = [];
  fuente.split("\n").forEach((linea, i) => {
    const donde = `línea ${i + 1}`;
    if (/\bclass(?:Name)?\s*=|\bclassName\b/.test(linea)) usos.push(`${donde}: atributo class`);
    if (/\bclassList\b/.test(linea)) usos.push(`${donde}: classList`);
    for (const m of linea.matchAll(LLAMADA_CON_SELECTOR)) {
      if (SELECTOR_DE_CLASE.test(m[2].replace(/\[[^\]]*\]/g, "[]"))) usos.push(`${donde}: selector «${m[2]}»`);
    }
  });
  return usos;
}

function archivosDeTest(): string[] {
  return (readdirSync(TESTS, { recursive: true, encoding: "utf8" }) as string[])
    .filter((f) => /\.(?:ts|mjs)$/.test(f) && !f.split(path.sep).includes("referencias") && path.basename(f) !== ESTE)
    .map((f) => f.split(path.sep).join("/"))
    .sort();
}

describe("los tests no dependen de las clases", () => {
  it("ningún test cita una clase: ni class= en el HTML, ni className, ni un selector .clase", () => {
    const archivos = archivosDeTest();
    expect(archivos.length).toBeGreaterThan(100);
    expect(archivos).toContain("e2e/web.e2e.ts");
    const usos = archivos.flatMap((f) => usosDeClases(readFileSync(path.join(TESTS, f), "utf8")).map((u) => `${f}, ${u}`));
    expect(usos).toEqual([]);
  });

  it("detecta cada forma de citar una clase y deja pasar roles, ids, data-* y rutas", () => {
    expect(usosDeClases(`expect(html).toContain('<dl class="medidas">');`)).toHaveLength(1);
    expect(usosDeClases(`createElement(X, { className: "y" })`)).toHaveLength(1);
    expect(usosDeClases(`document.body.classList.contains("z")`)).toHaveLength(1);
    expect(usosDeClases(`p.locator(".nav-inferior [data-destino]")`)).toHaveLength(1);
    expect(usosDeClases(`p.locator('li.tarea')`)).toHaveLength(1);
    expect(usosDeClases("pagina.locator(`#plazas .ayuda-seccion`)")).toHaveLength(1);
    expect(usosDeClases(`document.querySelector("[data-x] .y")`)).toHaveLength(1);

    expect(usosDeClases(`p.locator('[data-destino="panel"]')`)).toEqual([]);
    expect(usosDeClases(`p.getByRole("button", { name: "Guardar" })`)).toEqual([]);
    expect(usosDeClases(`p.locator("#plazas section")`)).toEqual([]);
    expect(usosDeClases(`readFileSync(path.join(WEB, ".next", "BUILD_ID"))`)).toEqual([]);
    expect(usosDeClases(`fuente("sistema/page.tsx")`)).toEqual([]);
    expect(usosDeClases(`p.locator("a[href='/x.csv']")`)).toEqual([]);
  });
});
