// Sistema visual de los estilos: los tamaños de letra, los espaciados y los radios salen de
// las escalas de :root (web/README.md, «Estilos»), no de valores escritos a mano en cada regla.
// Se comprueban todas las hojas de src/app/estilos/, en el orden en el que las importa
// globals.css (tests/hojas.ts).

import { describe, expect, it } from "vitest";
import { IMPORTACION_BARDIOC, INDICE, cssDelFuente, hojasEnDisco, leerEstilos, leerHojas, ordenDeCapas, reglasEnElIndice } from "./hojas";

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
    selector: "html[data-demo] main :target",
    propiedad: "scroll-margin-top",
    valor: "calc(6 * var(--espacio-6) + var(--alto-leyenda-demo))",
    porque: "en la demo la cabecera pegada baja lo que mide la leyenda de arriba, que no es de la escala: el ancla baja lo mismo",
  },
  {
    selector: ".grafica .eje",
    propiedad: "font-size",
    valor: "clamp(7px, calc(12px * var(--unidades-por-px, 0.9167)), 20px)",
    porque: "texto dentro del SVG de la gráfica, en unidades del viewBox: se compensa la escala del SVG para que en pantalla mida 12 px (14 el «sin datos»), con tope",
  },
  {
    selector: ".grafica .sin-datos",
    propiedad: "font-size",
    valor: "clamp(7px, calc(14px * var(--unidades-por-px, 0.9286)), 26px)",
    porque: "texto dentro del SVG de la gráfica, en unidades del viewBox: se compensa la escala del SVG para que en pantalla mida 12 px (14 el «sin datos»), con tope",
  },
  {
    selector: ".grafica .rotulo-franja",
    propiedad: "font-size",
    valor: "clamp(7px, calc(12px * var(--unidades-por-px, 0.9167)), 15px)",
    porque: "texto dentro del SVG de la gráfica, en unidades del viewBox: se compensa la escala del SVG para que en pantalla mida 12 px (14 el «sin datos»), con tope; tope menor, su hueco es de 13 unidades",
  },
  {
    selector: ".grafica .rotulo-limite",
    propiedad: "font-size",
    valor: "clamp(7px, calc(12px * var(--unidades-por-px, 0.9167)), 13px)",
    porque: "texto dentro del SVG de la gráfica, en unidades del viewBox: se compensa la escala del SVG para que en pantalla mida 12 px, con tope; tope menor, los rótulos se apilan cada 14 unidades",
  },
  {
    selector: ".marca-grafica .numero-marca",
    propiedad: "font-size",
    valor: "clamp(7px, calc(12px * var(--unidades-por-px, 0.9167)), 13px)",
    porque: "texto dentro del SVG de la gráfica, en unidades del viewBox: se compensa la escala del SVG para que en pantalla mida 12 px, con tope; tope menor, dos marcas pueden estar a 18 unidades",
  },
  {
    selector: ".grafica .nombre-serie",
    propiedad: "font-size",
    valor: "clamp(7px, calc(12px * var(--unidades-por-px, 0.9167)), 16px)",
    porque: "texto dentro del SVG de la gráfica, en unidades del viewBox: se compensa la escala del SVG para que en pantalla mida 12 px (14 el «sin datos»), con tope; tope menor, las filas de la leyenda van a 16 unidades",
  },
  {
    selector: ".deposito-rotulo, .sensor-rotulo, .pieza-rotulo, .pieza-forma, .pieza-motivo, .esquema-caja-pista",
    propiedad: "font-size",
    valor: "max(var(--letra-minima), calc(var(--letra-minima) * var(--unidades-por-px, 1)))",
    porque: "texto dentro del SVG del dibujo de la caja en estrecho, en unidades del viewBox: se compensa la escala del SVG para que en pantalla mida --letra-minima (12 px), y nunca menos de 12 unidades",
  },
  {
    selector: '.casilla input:not(:where([data-slot="input-group-control"]))',
    propiedad: "margin-top",
    valor: "calc((var(--toque-min) - 1.35rem) / 2)",
    porque: "en el móvil centra la casilla en la zona táctil de 44 px de su etiqueta",
  },
  {
    selector: ":is(p.meta > a, .tarea-datos a, .insumo-notas a):not([class])",
    propiedad: "padding-block",
    valor: "max(0px, (1lh - 1.2em) / 2)",
    porque: "en el móvil, la zona táctil de un enlace dentro de una frase llena su renglón sin pasar de él: sale del alto del renglón, no es un espaciado",
  },
  {
    selector: ".lado-guia",
    propiedad: "margin-right",
    valor: "max(0px, var(--hueco-lado) - var(--ancho-lado))",
    porque: "lo que sobra a la derecha de un esquema de la guía de construcción, para que empiece junto al texto: es la diferencia entre dos anchos, no un espaciado",
  },
  ...[
    { selector: ".cabecera-seccion", propiedad: "margin-inline", valor: "calc((100% - 100cqi) / 2 - var(--espacio-5)) 0" },
    {
      selector: ".cabecera-seccion",
      propiedad: "padding",
      valor: "var(--espacio-4) max(var(--espacio-5), calc(var(--espacio-5) + (100cqi - var(--ancho-datos)) / 2)) 0",
    },
    {
      selector: "body.con-barra .cabecera-seccion:not(.no-pegada)",
      propiedad: "margin-inline-start",
      valor: "calc(-1 * var(--espacio-7) - max(0px, (100cqi - var(--ancho-datos)) / 2))",
    },
    {
      selector: "body.con-barra .cabecera-seccion:not(.no-pegada)",
      propiedad: "padding-inline",
      valor: "max(var(--espacio-7), calc(var(--espacio-7) + (100cqi - var(--ancho-datos)) / 2))",
    },
  ].map((d) => ({
    ...d,
    porque:
      "la cabecera de la sección sale de la columna de la página a todo el ancho de <main> (100cqi) y alinea su contenido con el ancho de datos: es un espaciado de la escala más la diferencia entre dos anchos",
  })),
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
  // No se fija cuántos pasos tiene cada escala ni cómo se llaman: se puede añadir o quitar
  // uno sin tocar este test. Lo que se exige es que existan y que vayan de menor a mayor.
  it("define las escalas de letra, espaciado y radio, cada una de menor a mayor", () => {
    const pasos = (prefijo: string) =>
      [...variables].filter(([n]) => n.startsWith(prefijo) && !n.startsWith("letra-pared-")).map(([, v]) => v);
    // La de la vista de pared (--letra-pared-*) va aparte: crece con la ventana (prueba de abajo).
    for (const prefijo of ["letra-", "espacio-"]) {
      const valores = pasos(prefijo);
      expect(valores.length, prefijo).toBeGreaterThan(1);
      for (const v of valores) expect(v, prefijo).toMatch(/^[\d.]+rem$/);
      const rem = valores.map((v) => parseFloat(v));
      expect(rem, prefijo).toEqual([...rem].sort((a, b) => a - b));
    }
    const radios = [...variables].filter(([n]) => n === "radio" || n.startsWith("radio-"));
    expect(radios.length).toBeGreaterThan(0);
  });

  it("la letra de la vista de pared crece con la ventana y nunca baja de la del texto normal", () => {
    const pared = [...variables].filter(([n]) => n.startsWith("letra-pared-"));
    expect(pared.length).toBeGreaterThan(0);
    const textoNormal = parseFloat(variables.get("letra-base") ?? "1rem");
    for (const [nombre, v] of pared) {
      const m = /^clamp\(([\d.]+)rem, [\d.]+vw \+ [\d.]+vh, ([\d.]+)rem\)$/.exec(v);
      expect(m, `${nombre}: ${v}`).not.toBeNull();
      expect(parseFloat(m![2])).toBeGreaterThan(parseFloat(m![1]));
      expect(parseFloat(m![1]), nombre).toBeGreaterThan(textoNormal);
    }
    // En las hojas de la pared, ningún tamaño de letra de la escala normal: se lee de lejos.
    const tamanos = hojas
      .filter((h) => /(^|\/)pared[\w-]*\.css$/.test(h.ruta))
      .flatMap((h) => [...h.css.replace(/\/\*[\s\S]*?\*\//g, "").matchAll(/font-size:\s*([^;]+);/g)].map((m) => m[1].trim()));
    expect(tamanos.length).toBeGreaterThan(0);
    for (const t of tamanos) expect(t).toMatch(/^var\(--letra-pared-[\w-]+\)$/);
  });

  it("comprueba de verdad las reglas (también las de dentro de @media y @container)", () => {
    expect(conEscala.length).toBeGreaterThan(200);
    const dentro = declaraciones("@media (max-width: 1px) { @container (width < 2px) { .x { padding: 3px } } }");
    expect(dentro).toEqual([{ selector: ".x", propiedad: "padding", valor: "3px" }]);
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

describe("orden de las hojas", () => {
  it("los bloques del índice van en orden y cada uno importa alguna hoja", () => {
    // Lo de pantallas estrechas va con su componente: no hay bloque de móvil.
    const BLOQUES = ["1. Variables", "2. Base", "3. Estructura", "4. Componentes", "5. Páginas", "6. Bardioc"];
    const titulos = [...INDICE.matchAll(/^ {3}(\d)\. (\S+)\./gm)].map((m) => `${m[1]}. ${m[2]}`);
    expect(titulos).toEqual(BLOQUES);
    // Las hojas van agrupadas por bloque, en el orden de los títulos.
    expect([...new Set(hojas.map((h) => h.bloque))]).toEqual(titulos);
  });

  it("cada hoja está en el directorio de su bloque", () => {
    const DONDE: Record<string, RegExp> = {
      "1. Variables": /^variables\.css$/,
      "2. Base": /^base\.css$/,
      "3. Estructura": /^estructura\/[\w-]+\.css$/,
      "4. Componentes": /^componentes\/[\w-]+\.css$/,
      "5. Páginas": /^paginas\/[\w-]+\.css$/,
      "6. Bardioc": /^bardioc\.css$/,
    };
    for (const h of hojas) expect(h.ruta, `${h.ruta} en «${h.bloque}»`).toMatch(DONDE[h.bloque]);
  });

  it("cada hoja va en la capa de su bloque, y las capas se declaran antes, en el orden de los bloques", () => {
    // Estructura y componentes comparten capa: entre ellas mandan el orden y la especificidad.
    const CAPA: Record<string, string> = {
      "1. Variables": "variables",
      "2. Base": "base",
      "3. Estructura": "componentes",
      "4. Componentes": "componentes",
      "5. Páginas": "paginas",
      // Sin capa, como el tema de Bardioc al que ata (estilos/bardioc.css).
      "6. Bardioc": "",
    };
    for (const h of hojas) expect(h.capa, `${h.ruta} en «${h.bloque}»`).toBe(CAPA[h.bloque]);
    // Las nuestras, en el orden de los bloques; las de @bardioc/ui intercaladas (globals.css):
    // su preflight bajo nuestra base y sus componentes y utilidades entre la base y los nuestros.
    const propias = [...new Set(hojas.map((h) => h.capa).filter(Boolean))];
    expect(ordenDeCapas().filter((c) => propias.includes(c))).toEqual(propias);
    expect(ordenDeCapas()).toEqual(["properties", "theme", "variables", "base", "components", "utilities", "componentes", "paginas"]);
    // Bardioc se importa antes que todas las hojas, y la hoja sin capa es la última.
    expect(INDICE.indexOf(IMPORTACION_BARDIOC)).toBeLessThan(INDICE.indexOf('@import "./estilos/'));
    expect(hojas.at(-1)?.capa).toBe("");
    const sinComentarios = INDICE.replace(/\/\*[\s\S]*?\*\//g, "");
    expect(sinComentarios.indexOf("@layer ")).toBeLessThan(sinComentarios.indexOf("@import "));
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

  it("ninguna hoja importa otra ni está vacía", () => {
    for (const h of hojas) {
      const sinComentar = h.css.replace(/\/\*[\s\S]*?\*\//g, "");
      expect(sinComentar, h.ruta).not.toMatch(/@import/);
      expect(sinComentar.trim().length, h.ruta).toBeGreaterThan(0);
    }
  });

  it("el lector del índice detecta una regla suelta, una hoja sin importar y el bloque de cada hoja", () => {
    const indice =
      '/* ===\n   4. Componentes. Piezas.\n   === */\n@layer base, componentes;\n@import "./estilos/componentes/tarjetas.css" layer(componentes);\n' +
      '@import "./otra/sin-capa.css";\n.suelta { color: var(--texto); }\n';
    expect(reglasEnElIndice(indice)).toEqual(['@import "./otra/sin-capa.css";', ".suelta { color: var(--texto); }"]);
    expect(ordenDeCapas(indice)).toEqual(["base", "componentes"]);
    expect(leerHojas(indice.replace(/@import "[^"]*sin-capa[^\n]*\n/, "")).map((h) => [h.bloque, h.ruta, h.capa])).toEqual([
      ["4. Componentes", "componentes/tarjetas.css", "componentes"],
    ]);
    expect(hojasEnDisco()).toContain("componentes/tarjetas.css");
  });
});
