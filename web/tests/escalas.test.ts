// Sistema visual de los estilos: los tamaños de letra, los espaciados y los radios salen de
// las escalas de :root (web/README.md, «Estilos»), no de valores escritos a mano en cada regla.
// Se comprueban todas las hojas de src/app/estilos/, en el orden en el que las importa
// globals.css (tests/hojas.ts).

import { describe, expect, it } from "vitest";
import { INDICE, cssDelFuente, hojasEnDisco, leerEstilos, leerHojas, reglasEnElIndice } from "./hojas";

const hojas = leerHojas();
const css = leerEstilos();
const sinComentarios = css.replace(/\/\*[\s\S]*?\*\//g, "");

/** Propiedades que tienen que usar la escala. */
const PROPIEDAD_CON_ESCALA =
  /^(?:font-size|border(?:-(?:top|bottom)-(?:left|right))?-radius|(?:row-|column-)?gap|(?:scroll-)?(?:padding|margin)(?:-(?:top|bottom|left|right|block|inline)(?:-(?:start|end))?)?)$/;

/** Prefijo de las variables de cada escala, según la propiedad. */
function escalaDe(propiedad: string): string {
  if (propiedad === "font-size") return "letra";
  if (propiedad.includes("radius")) return "radio";
  return "espacio";
}

/**
 * Valores sueltos permitidos, cada uno con su porqué. Un valor nuevo aquí tiene que tener
 * una razón que no resuelva la escala.
 */
const EXCEPCIONES: { selector: string; propiedad: string; valor: string; porque: string }[] = [
  {
    selector: ".solo-lector",
    propiedad: "margin",
    valor: "-1px",
    porque: "patrón estándar de texto solo para lectores de pantalla: no es un espaciado",
  },
  {
    selector: ".grafica .eje",
    propiedad: "font-size",
    valor: "11px",
    porque: "texto dentro del SVG de la gráfica: son unidades del viewBox, que se escala con la figura",
  },
  {
    selector: ".grafica .sin-datos",
    propiedad: "font-size",
    valor: "13px",
    porque: "texto dentro del SVG de la gráfica: son unidades del viewBox, que se escala con la figura",
  },
  {
    selector: ".casilla input",
    propiedad: "margin-top",
    valor: "calc((44px - 1.35rem) / 2)",
    porque: "en el móvil centra la casilla en la zona táctil de 44 px de su etiqueta",
  },
];

/** Variables definidas en :root (la primera regla :root, la del tema claro y las escalas). */
const variables = new Map(
  [...(sinComentarios.match(/:root\s*\{([^}]*)\}/)?.[1] ?? "").matchAll(/--([\w-]+):\s*([^;]+);/g)].map((m) => [
    m[1],
    m[2].trim(),
  ]),
);

/** Parte un valor por los espacios que no están dentro de paréntesis. */
function partes(valor: string): string[] {
  const res: string[] = [];
  let actual = "";
  let nivel = 0;
  for (const c of valor.trim()) {
    if (c === "(") nivel++;
    if (c === ")") nivel--;
    if (/\s/.test(c) && nivel === 0) {
      if (actual) res.push(actual);
      actual = "";
    } else actual += c;
  }
  if (actual) res.push(actual);
  return res;
}

/** Un trozo vale si es 0, auto, un porcentaje o una variable de su escala (también en un calc sin unidades). */
function valeParte(parte: string, escala: string): boolean {
  if (/^(?:0|auto|inherit|\d+(?:\.\d+)?%)$/.test(parte)) return true;
  const deLaEscala = (nombre: string) => nombre.startsWith(`${escala}-`) || nombre === escala;
  const usa = [...parte.matchAll(/var\(--([\w-]+)\)/g)].map((m) => m[1]);
  if (usa.length === 0 || !usa.every((n) => deLaEscala(n) && variables.has(n))) return false;
  if (parte.startsWith("var(")) return usa.length === 1 && /^var\(--[\w-]+\)$/.test(parte);
  // calc(-1 * var(--espacio-5)): fuera de las variables, solo números sin unidad y operadores.
  return /^calc\(/.test(parte) && /^[\d.\s*/+\-()calc]*$/.test(parte.replace(/var\(--[\w-]+\)/g, ""));
}

type Declaracion = { selector: string; propiedad: string; valor: string };

function declaraciones(fuente: string): Declaracion[] {
  const res: Declaracion[] = [];
  // Bloques más internos: selector { declaraciones } (también los de dentro de @media).
  for (const bloque of fuente.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    const selector = bloque[1].trim().replace(/\s+/g, " ");
    for (const d of bloque[2].matchAll(/([\w-]+)\s*:\s*([^;]+)/g)) {
      res.push({ selector, propiedad: d[1], valor: d[2].trim() });
    }
  }
  return res;
}

const todas = declaraciones(sinComentarios);
const conEscala = todas.filter((d) => PROPIEDAD_CON_ESCALA.test(d.propiedad));

const esExcepcion = (d: Declaracion) =>
  EXCEPCIONES.some((e) => e.selector === d.selector && e.propiedad === d.propiedad && e.valor === d.valor);

describe("escalas de los estilos", () => {
  it("define la escala de letra (5 pasos), la de espaciado (7) y los tres radios, de menor a mayor", () => {
    const rem = (prefijo: string) =>
      [...variables]
        .filter(([n]) => n.startsWith(prefijo) && !n.startsWith("letra-pared-"))
        .map(([, v]) => parseFloat(v.replace("rem", "")));
    // La de la vista de pared (--letra-pared-*) va aparte: crece con la ventana (prueba de abajo).
    const letra = rem("letra-");
    const espacio = rem("espacio-");
    expect(letra).toHaveLength(5);
    expect(espacio).toHaveLength(7);
    expect(letra).toEqual([...letra].sort((a, b) => a - b));
    expect(espacio).toEqual([...espacio].sort((a, b) => a - b));
    expect([...variables.keys()].filter((n) => n.startsWith("radio")).sort()).toEqual([
      "radio",
      "radio-pequeno",
      "radio-pildora",
    ]);
  });

  it("la letra de la vista de pared crece con la ventana y nunca baja del título de la escala", () => {
    const pared = [...variables].filter(([n]) => n.startsWith("letra-pared-"));
    expect(pared.map(([n]) => n)).toEqual(["letra-pared-texto", "letra-pared-titulo", "letra-pared-cifra"]);
    const titulo = parseFloat(variables.get("letra-titulo")!);
    const minimos = pared.map(([, v]) => {
      const m = /^clamp\(([\d.]+)rem, [\d.]+vw \+ [\d.]+vh, ([\d.]+)rem\)$/.exec(v);
      expect(m, v).not.toBeNull();
      expect(parseFloat(m![2])).toBeGreaterThan(parseFloat(m![1]));
      return parseFloat(m![1]);
    });
    expect(Math.min(...minimos)).toBeGreaterThan(titulo);
    expect(minimos).toEqual([...minimos].sort((a, b) => a - b));
    // En su hoja, ningún tamaño de letra de la escala normal: todo lo de la pared se lee de lejos.
    const hoja = hojas.find((h) => h.ruta === "paginas/pared.css")!.css.replace(/\/\*[\s\S]*?\*\//g, "");
    const tamanos = [...hoja.matchAll(/font-size:\s*([^;]+);/g)].map((m) => m[1].trim());
    expect(tamanos.length).toBeGreaterThan(5);
    for (const t of tamanos) expect(t).toMatch(/^var\(--letra-pared-(?:texto|titulo|cifra)\)$/);
  });

  it("comprueba de verdad las reglas (lee las de dentro de @media)", () => {
    expect(conEscala.length).toBeGreaterThan(200);
    expect(conEscala.some((d) => d.selector === ".boton-confirmar summary" && d.propiedad === "padding")).toBe(true);
  });

  it("los tamaños de letra, espaciados y radios usan la escala, 0, un porcentaje o una excepción justificada", () => {
    const sueltos = conEscala
      .filter((d) => !esExcepcion(d))
      .filter((d) => !partes(d.valor).every((p) => valeParte(p, escalaDe(d.propiedad))))
      .map((d) => `${d.selector} { ${d.propiedad}: ${d.valor} }`);
    expect(sueltos).toEqual([]);
  });

  it("cada excepción sigue existiendo y dice por qué", () => {
    for (const e of EXCEPCIONES) {
      expect(e.porque.length, e.selector).toBeGreaterThan(20);
      expect(
        todas.some((d) => d.selector === e.selector && d.propiedad === e.propiedad && d.valor === e.valor),
        `${e.selector} { ${e.propiedad}: ${e.valor} }`,
      ).toBe(true);
    }
  });

  it("detecta un valor suelto o de otra escala", () => {
    const comprobar = (propiedad: string, valor: string) =>
      partes(valor).every((p) => valeParte(p, escalaDe(propiedad)));
    expect(comprobar("padding", "0.5rem 1rem")).toBe(false);
    expect(comprobar("font-size", "13px")).toBe(false);
    expect(comprobar("border-radius", "8px")).toBe(false);
    expect(comprobar("gap", "var(--letra-base)")).toBe(false);
    expect(comprobar("margin", "var(--espacio-99)")).toBe(false);
    expect(comprobar("margin", "calc(var(--espacio-3) + 2px)")).toBe(false);
    expect(comprobar("padding", "var(--espacio-3) var(--espacio-5)")).toBe(true);
    expect(comprobar("margin", "0 auto")).toBe(true);
    expect(comprobar("margin", "calc(-1 * var(--espacio-5))")).toBe(true);
    expect(comprobar("border-radius", "50%")).toBe(true);
  });
});

describe("reglas base y orden de las hojas", () => {
  const reglaDe = (selector: string) => todas.filter((d) => d.selector === selector);

  it("input no lleva flex ni ancho mínimo: se los dan las filas que los necesitan", () => {
    const deInput = todas.filter((d) => /(^|,\s*)input(\s*,|$)/.test(d.selector));
    expect(deInput.map((d) => d.propiedad)).not.toContain("flex");
    expect(deInput.map((d) => d.propiedad)).not.toContain("min-width");
    expect(reglaDe(".fila > input, .fila > select").map((d) => d.propiedad)).toEqual(["flex", "min-width"]);
  });

  it("un botón inactivo no pone el cursor de ocupado; solo aria-busy", () => {
    expect(reglaDe("button:disabled")).toContainEqual({ selector: "button:disabled", propiedad: "cursor", valor: "not-allowed" });
    expect(todas.filter((d) => d.propiedad === "cursor" && d.valor === "progress").map((d) => d.selector)).toEqual([
      'button[aria-busy="true"]',
    ]);
  });

  it("hay regla base para h3, enlaces, tablas, label, fieldset, legend y summary", () => {
    for (const s of ["h3", "a", "table", "caption", "th, td", "label", "fieldset", "legend", "summary"]) {
      expect(reglaDe(s).length, s).toBeGreaterThan(0);
    }
  });

  it("los bloques del índice van en orden y el móvil al final", () => {
    const titulos = [...INDICE.matchAll(/^ {3}(\d)\. (\S+)\./gm)].map((m) => `${m[1]}. ${m[2]}`);
    const BLOQUES = ["1. Variables", "2. Base", "3. Estructura", "4. Componentes", "5. Páginas", "6. Móvil"];
    expect(titulos).toEqual(BLOQUES);
    // Cada bloque importa al menos una hoja, y las hojas van agrupadas por bloque.
    expect([...new Set(hojas.map((h) => h.bloque))]).toEqual(BLOQUES);
    expect(hojas.at(-1)?.ruta).toBe("movil.css");
    expect(hojas.filter((h) => h.bloque === "6. Móvil").map((h) => h.ruta)).toEqual(["movil.css"]);
    const movil = css.indexOf(hojas.at(-1)!.css);
    expect(css.indexOf("@media (max-width: 30rem)")).toBeGreaterThanOrEqual(movil);
    expect(css.indexOf("@media (max-width: 40rem)")).toBeGreaterThanOrEqual(movil);
  });

  it("cada hoja está en el directorio de su bloque", () => {
    const DONDE: Record<string, RegExp> = {
      "1. Variables": /^variables\.css$/,
      "2. Base": /^base\.css$/,
      "3. Estructura": /^estructura\/[\w-]+\.css$/,
      "4. Componentes": /^componentes\/[\w-]+\.css$/,
      "5. Páginas": /^paginas\/[\w-]+\.css$/,
      "6. Móvil": /^movil\.css$/,
    };
    for (const h of hojas) expect(h.ruta, `${h.ruta} en «${h.bloque}»`).toMatch(DONDE[h.bloque]);
  });

  it("el índice importa todas las hojas, una vez cada una, y no lleva reglas propias", () => {
    const importadas = hojas.map((h) => h.ruta);
    expect(importadas.length).toBeGreaterThan(20);
    expect([...importadas].sort()).toEqual(hojasEnDisco());
    expect(new Set(importadas).size).toBe(importadas.length);
    expect(reglasEnElIndice()).toEqual([]);
  });

  it("no hay más CSS que el índice y sus hojas: nada queda fuera de estas comprobaciones", () => {
    expect(cssDelFuente()).toEqual(["app/globals.css", ...hojasEnDisco().map((h) => `app/estilos/${h}`)].sort());
  });

  it("lo de pantallas estrechas va solo en la hoja de móvil, y ninguna hoja importa otra", () => {
    for (const h of hojas) {
      const sinComentar = h.css.replace(/\/\*[\s\S]*?\*\//g, "");
      expect(sinComentar, h.ruta).not.toMatch(/@import/);
      if (h.ruta !== "movil.css") expect(sinComentar, h.ruta).not.toMatch(/@media[^{]*max-width/);
      expect(sinComentar.trim().length, h.ruta).toBeGreaterThan(0);
    }
  });

  it("el lector del índice detecta una regla suelta, una hoja sin importar y el bloque de cada hoja", () => {
    const indice = '/* ===\n   4. Componentes. Piezas.\n   === */\n@import "./estilos/componentes/tarjetas.css";\n.suelta { color: var(--tinta); }\n';
    expect(reglasEnElIndice(indice)).toEqual([".suelta { color: var(--tinta); }"]);
    expect(leerHojas(indice).map((h) => [h.bloque, h.ruta])).toEqual([["4. Componentes", "componentes/tarjetas.css"]]);
    expect(hojasEnDisco()).toContain("componentes/tarjetas.css");
  });
});
