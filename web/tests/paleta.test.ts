// Paleta y capa semántica de los estilos (web/README.md, «Estilos»): los colores salen de
// src/lib/paleta.ts, variables.css los recoge (`npm run paleta`) y define encima la capa
// semántica, y las hojas solo usan esa capa. Fuera de variables.css no se escriben colores,
// sombras, capas (z-index), pesos, interlineados ni familias a mano. Los archivos que no
// pueden leer variables CSS (el icono, la barra del navegador, el manifiesto y los esquemas
// SVG) toman sus colores de la misma paleta.

import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { COLORES, COLORES_CABLE, COLORES_ESTADO } from "@/lib/cableado/svg";
import { COLORES_ICONO } from "@/lib/icono";
import { GRUPOS_PALETA, PALETA, TONOS_CRUDOS, bloquesPaleta, valorEn, variablesConPaleta, type NombreColor } from "@/lib/paleta";
import { COLOR_FONDO } from "@/app/manifest";
import { leerHojas } from "./hojas";

const leer = (ruta: string) => readFileSync(new URL(`../${ruta}`, import.meta.url), "utf8");
const sinComentarios = (css: string) => css.replace(/\/\*[\s\S]*?\*\//g, "");

const hojas = leerHojas();
const variables = hojas.find((h) => h.ruta === "variables.css")!;
const resto = hojas.filter((h) => h.ruta !== "variables.css");

type Declaracion = { hoja: string; selector: string; propiedad: string; valor: string };

function declaraciones(ruta: string, css: string): Declaracion[] {
  const res: Declaracion[] = [];
  for (const bloque of sinComentarios(css).matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    const selector = bloque[1].trim().replace(/\s+/g, " ");
    for (const d of bloque[2].matchAll(/(?<![\w-])(--[\w-]+|[\w-]+)\s*:\s*([^;]+)/g)) {
      res.push({ hoja: ruta, selector, propiedad: d[1], valor: d[2].trim() });
    }
  }
  return res;
}

const enLasHojas = resto.flatMap((h) => declaraciones(h.ruta, h.css));
const texto = (d: Declaracion) => `${d.hoja}: ${d.selector} { ${d.propiedad}: ${d.valor} }`;

/** Lo que vale cada variable del primer :root de variables.css (el del tema claro). */
const raiz = new Map(
  [...(/:root\s*\{([^}]*)\}/.exec(sinComentarios(variables.css))?.[1] ?? "").matchAll(/--([\w-]+):\s*([^;]+);/g)].map(
    (m) => [m[1], m[2].trim()],
  ),
);

/** Sigue los alias (`--exito: var(--verde)`) hasta un color de la paleta. */
function tonoDe(variable: string): string {
  let nombre = variable.replace(/^--/, "");
  for (let i = 0; i < 5; i++) {
    const valor = raiz.get(nombre);
    const alias = /^var\(--([\w-]+)\)$/.exec(valor ?? "");
    if (!alias) break;
    nombre = alias[1];
  }
  return nombre;
}

describe("paleta", () => {
  it("variables.css lleva la paleta de src/lib/paleta.ts al día (si no: npm run paleta)", () => {
    expect(variablesConPaleta(variables.css)).toBe(variables.css);
    const { claro, temas } = bloquesPaleta();
    expect(variables.css).toContain(claro);
    expect(variables.css).toContain(temas);
  });

  it("cada color tiene su valor claro y, salvo los de las etiquetas, su par oscuro", () => {
    for (const [nombre, c] of Object.entries(PALETA)) {
      expect(c.claro, nombre).toMatch(/^#[0-9a-f]{3,6}$/);
      if (nombre.startsWith("etiqueta-")) expect(c.oscuro, nombre).toBeUndefined();
      else expect(c.oscuro, nombre).toMatch(/^#[0-9a-f]{3,6}$/);
    }
    expect(Object.keys(GRUPOS_PALETA.tonos.colores)).toEqual(TONOS_CRUDOS);
  });

  it("el icono, la barra del navegador, el manifiesto y los esquemas no llevan colores escritos a mano", () => {
    const archivos = ["src/lib/icono.ts", "src/app/layout.tsx", "src/app/manifest.ts", "src/lib/cableado/svg.ts"];
    for (const ruta of archivos) {
      const fuente = leer(ruta).replace(/^\s*\/\/.*$/gm, "").replace(/\/\*[\s\S]*?\*\//g, "");
      expect(fuente, ruta).not.toMatch(/["'`]#[0-9a-fA-F]{3,8}\b|\brgba?\(\d/);
      expect(fuente, ruta).toMatch(/from "(?:\.\.?\/|@\/lib\/)paleta"/);
    }
    expect(COLORES_ICONO).toEqual({ fondo: valorEn("icono-fondo", "claro"), sombrero: valorEn("icono-sombrero", "oscuro"), pie: valorEn("icono-pie", "claro") });
    expect(COLOR_FONDO).toBe(valorEn("fondo", "claro"));
    expect(leer("src/app/layout.tsx")).toContain('color: valorEn("fondo", "claro")');
    expect(leer("src/app/layout.tsx")).toContain('color: valorEn("fondo", "oscuro")');
  });

  it("cada color de los esquemas es una variable de los estilos que lleva al tono de su respaldo", () => {
    for (const [variable, respaldo] of [...Object.values(COLORES), ...Object.values(COLORES_CABLE), ...Object.values(COLORES_ESTADO)]) {
      const tono = tonoDe(variable) as NombreColor;
      expect(PALETA[tono], variable).toBeDefined();
      expect(valorEn(tono, "claro"), variable).toBe(respaldo);
      // Dentro de la web, el esquema usa la capa semántica, como las hojas.
      expect(TONOS_CRUDOS, variable).not.toContain(variable.replace(/^--/, ""));
    }
  });
});

describe("las hojas solo usan la capa semántica", () => {
  it("comprueba de verdad las hojas", () => {
    expect(resto.length).toBeGreaterThan(50);
    expect(enLasHojas.length).toBeGreaterThan(2000);
  });

  it("ningún tono crudo de la paleta fuera de variables.css", () => {
    const crudo = new RegExp(`var\\(--(?:${TONOS_CRUDOS.join("|")})[,)]`);
    expect(enLasHojas.filter((d) => crudo.test(d.valor)).map(texto)).toEqual([]);
    // Ni redefinidos en una hoja: la capa semántica se calcula en :root a partir de ellos.
    const redefinidos = enLasHojas.filter((d) => TONOS_CRUDOS.some((t) => d.propiedad === `--${t}`));
    expect(redefinidos.map(texto)).toEqual([]);
  });

  it("cada variable de la capa semántica es un alias (de la paleta o de otra semántica)", () => {
    for (const nombre of ["acento", "enlace", "foco", "exito", "aviso", "peligro", "info", "superficie-papel", "texto", "borde-sutil"]) {
      expect(raiz.get(nombre), nombre).toMatch(/^var\(--[\w-]+\)$/);
      expect(PALETA[tonoDe(nombre) as NombreColor], nombre).toBeDefined();
    }
  });

  it("sin sombras, capas, pesos, interlineados ni familias escritos a mano", () => {
    const soloVariables = (valor: string, prefijos: string[]) => {
      const partes = valor.split(/\s*,\s*/);
      return partes.every((p) => new RegExp(`^var\\(--(?:${prefijos.join("|")})[\\w-]*\\)$`).test(p));
    };
    const REGLAS: Record<string, (v: string) => boolean> = {
      "box-shadow": (v) => v === "none" || soloVariables(v, ["sombra-", "muestra"]),
      "z-index": (v) => soloVariables(v, ["capa-"]),
      "font-weight": (v) => soloVariables(v, ["peso-", "muestra"]),
      "line-height": (v) => soloVariables(v, ["interlinea-", "alto-", "muestra"]),
      "font-family": (v) => v === "inherit" || soloVariables(v, ["fuente-", "muestra"]),
      font: (v) => v === "inherit",
      "text-shadow": (v) => v === "none" || soloVariables(v, ["sombra-"]),
    };
    const sueltos = enLasHojas.filter((d) => REGLAS[d.propiedad] && !REGLAS[d.propiedad](d.valor));
    expect(sueltos.map(texto)).toEqual([]);
  });

  it("el lector distingue lo que vale de lo que no", () => {
    const [d] = declaraciones("x.css", ".a { color: var(--primario); --serie: var(--tinta) }");
    expect(d).toEqual({ hoja: "x.css", selector: ".a", propiedad: "color", valor: "var(--primario)" });
    expect(declaraciones("x.css", ".a { --serie: var(--tinta) }")[0].propiedad).toBe("--serie");
    expect(tonoDe("--exito")).toBe("verde");
    expect(tonoDe("--cable-rojo")).toBe("cable-rojo");
  });
});
