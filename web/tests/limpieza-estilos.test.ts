// Que los estilos y el marcado no acumulen restos (auditoría del código, B1–B5) y que las
// primitivas se vean con el foco y con colores forzados (M8):
// - toda clase escrita a mano en el marcado (el atributo o `clases(...)`) tiene alguna regla: lo que solo
//   sirve para encontrar un elemento (un test, la búsqueda) va en un atributo `data-*`;
// - toda clase de las hojas la usa algún componente (una regla de una clase que ya no existe
//   no se aplica, como la de impresión de la línea de vida que pedía `.lv`);
// - ningún selector por `#id`: las reglas van por clase;
// - el foco se distingue sobre los botones rellenos y las primitivas tienen su bloque de
//   `forced-colors`.

import { existsSync, readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { leerHojas } from "./hojas";

const WEB = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const SRC = path.join(WEB, "src");

/** Los `.ts` y `.tsx` de `src/`, con su texto. */
const fuentes = readdirSync(SRC, { recursive: true, encoding: "utf8" })
  .filter((f) => /\.tsx?$/.test(f))
  .map((f) => ({ ruta: f.split(path.sep).join("/"), texto: readFileSync(path.join(SRC, f), "utf8") }));

const hojas = leerHojas();
const sinComentarios = (css: string) => css.replace(/\/\*[\s\S]*?\*\//g, "");
const estilos = hojas.map((h) => sinComentarios(h.css)).join("\n");

/** Las clases que nombra algún selector de las hojas. */
const clasesConRegla = new Set([...estilos.replace(/url\([^)]*\)/g, "").matchAll(/\.([a-zA-Z_][\w-]*)/g)].map((m) => m[1]));

/** Las clases de un atributo o de un literal de `clases(...)`: las de plantilla (`serie-e${i}`) salen como prefijo seguido de `*`. */
function clasesDe(literal: string): string[] {
  return literal
    .replace(/\$\{[^}]*\}/g, "*")
    .split(/\s+/)
    .filter((c) => /^[a-z][\w-]*\*?$/.test(c));
}

/** El atributo de las clases en JSX, por partes: este test no cita clases (tests-sin-clases.test.ts). */
const ATRIBUTO = new RegExp(String.raw`${"class"}${"Name"}=\{?(["\`])((?:(?!\1).)*)\1`, "g");

/** Cada clase escrita a mano en el marcado, con dónde. */
function clasesDelMarcado(): Map<string, string[]> {
  const res = new Map<string, string[]>();
  const anotar = (clase: string, donde: string) => res.set(clase, [...(res.get(clase) ?? []), donde]);
  for (const { ruta, texto } of fuentes) {
    const linea = (i: number) => `${ruta}:${texto.slice(0, i).split("\n").length}`;
    for (const m of texto.matchAll(ATRIBUTO)) for (const c of clasesDe(m[2])) anotar(c, linea(m.index));
    for (const m of texto.matchAll(/\bclases\(([^)]*)\)/g))
      for (const lit of m[1].matchAll(/"([^"]*)"/g)) for (const c of clasesDe(lit[1])) anotar(c, linea(m.index));
  }
  return res;
}

/**
 * Valores de una opción que `clases(...)` recibe junto a una clase, no clases: la variante
 * «normal» de `Tarjeta` y la forma «enlace» de `Plegable` no añaden clase.
 */
const NO_SON_CLASES = new Set(["normal", "enlace"]);

/** Las marcas del eje de la línea de vida (`p2`, `p7`…), que se montan fuera del atributo (`p${paso}`). */
const MARCAS_DEL_EJE = /^p\d+$/;

describe("clases del marcado", () => {
  it("toda clase escrita en el marcado tiene alguna regla (los ganchos van en data-*)", () => {
    const sinRegla = [...clasesDelMarcado()]
      .filter(([c]) => !NO_SON_CLASES.has(c))
      .filter(([c]) => (c.endsWith("*") ? ![...clasesConRegla].some((r) => r.startsWith(c.slice(0, -1))) : !clasesConRegla.has(c)))
      .map(([c, donde]) => `${c} (${donde[0]})`);
    expect(sinRegla).toEqual([]);
  });

  it("toda clase de las hojas la usa algún componente", () => {
    const texto = fuentes.map((f) => f.texto).join("\n");
    const palabras = new Set(texto.match(/[A-Za-z_][\w-]*/g));
    // Las de plantilla: las del marcado (`serie-e${i}`) y cualquier prefijo con guion de una
    // plantilla de texto (`chip-${tono}`, `apilada-${i}`), que puede montarse fuera del atributo.
    const plantillas = [
      ...[...clasesDelMarcado().keys()].filter((c) => c.endsWith("*")).map((c) => c.slice(0, -1)),
      ...[...texto.matchAll(/([a-z][\w-]*-)\$\{/g)].map((m) => m[1]),
    ];
    const muertas = [...clasesConRegla]
      .filter((c) => !palabras.has(c) && !plantillas.some((p) => c.startsWith(p)) && !MARCAS_DEL_EJE.test(c))
      .sort();
    expect(muertas).toEqual([]);
  });

  it("la impresión del informe no parte la línea de vida: su regla nombra la clase que se pinta", () => {
    const informe = hojas.find((h) => h.ruta === "paginas/informe-cultivo.css")!;
    expect(sinComentarios(informe.css)).toMatch(/\.informe-cultivo \.lv-marco,[^{]*\{\s*break-inside: avoid;/);
    expect(fuentes.find((f) => f.ruta === "app/componentes/linea-de-vida.tsx")!.texto).toContain('"lv-marco"');
  });

  it("no queda el componente de migas, sin importadores", () => {
    expect(existsSync(path.join(SRC, "app/componentes/migas.tsx"))).toBe(false);
    expect(clasesConRegla.has("migas")).toBe(false);
  });
});

describe("selectores", () => {
  it("ninguno por #id", () => {
    const conId = hojas.flatMap((h) =>
      [...sinComentarios(h.css).matchAll(/([^{};]+)\{/g)]
        .map((m) => m[1].trim())
        .filter((sel) => !sel.startsWith("@") && /(^|[\s,>+~(])#[a-zA-Z]/.test(sel))
        .map((sel) => `${h.ruta}: ${sel}`),
    );
    expect(conId).toEqual([]);
  });
});

describe("foco y colores forzados", () => {
  const hoja = (ruta: string) => sinComentarios(hojas.find((h) => h.ruta === ruta)!.css);

  it("sobre un botón relleno el foco añade una línea interior del color de su texto", () => {
    expect(hoja("componentes/botones.css")).toMatch(
      /\.boton:where\(:not\(\[data-slot\]\)\):where\(\.primario, \.peligro\):is\(:focus-visible, \[data-muestra="foco"\]\) \{\s*box-shadow: var\(--sombra-foco-relleno\);/,
    );
  });

  it("los colores del sistema tienen nombre y dentro de un SVG los tokens pasan a ellos (el sistema no fuerza fill ni stroke)", () => {
    const declaraciones = (bloque: string) => Object.fromEntries([...bloque.matchAll(/(--[\w-]+): ([^;]+);/g)].map((m) => [m[1], m[2]]));
    const sistema = declaraciones(/@media \(forced-colors: active\) \{\s*:root \{([^}]*)\}/.exec(hoja("variables.css"))?.[1] ?? "");
    expect(sistema).toEqual({
      "--sistema-texto": "CanvasText",
      "--sistema-fondo": "Canvas",
      "--sistema-tenue": "GrayText",
      "--sistema-seleccion": "Highlight",
      "--sistema-sobre-seleccion": "HighlightText",
    });
    const svg = declaraciones(/@media \(forced-colors: active\) \{\s*svg \{([^}]*)\}/.exec(hoja("base.css"))?.[1] ?? "");
    for (const t of ["--serie-hr", "--serie-co2", "--serie-temp", "--serie-vpd", "--categoria-1", "--categoria-2", "--categoria-3", "--categoria-4", "--texto"]) {
      expect(svg[t], t).toBe("var(--sistema-texto)");
    }
    for (const t of ["--consigna", "--consigna-fondo", "--acento"]) expect(svg[t], t).toBe("var(--sistema-seleccion)");
    expect(svg["--superficie-papel"]).toBe("var(--sistema-fondo)");
  });

  it.each([
    ["componentes/botones.css", ".boton:where(.primario)"],
    ["componentes/enlaces-y-rangos.css", '.selector-segmentado a[aria-current="page"]'],
    ["estructura/cabecera-seccion.css", ".pestanas a"],
    ["componentes/graficas.css", ".grafica .banda"],
  ])("%s retoca %s con colores forzados", (ruta, selector) => {
    const css = hoja(ruta);
    const inicio = css.indexOf("@media (forced-colors: active)");
    expect(inicio, ruta).toBeGreaterThanOrEqual(0);
    expect(css.slice(inicio)).toContain(selector);
  });
});
