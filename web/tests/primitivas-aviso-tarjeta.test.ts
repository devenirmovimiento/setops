// Primitivas `Aviso`, `Tarjeta`, `Plegable` y `Chip` (src/app/componentes/aviso.tsx,
// tarjeta.tsx, plegable.tsx y chip.tsx): fuera de ellas no se escribe a mano ningún
// `<details>`/`<summary>` ni ninguna de sus clases; ningún aviso lleva como único acento un
// borde lateral grueso; las hojas no repiten bloques de reglas idénticos; y lo que pintan
// lleva el tono en `data-tono`, con el mismo vocabulario en avisos y chips.

import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import ts from "typescript";
import { describe, expect, it } from "vitest";
import { Aviso, ListaAvisos } from "@/app/componentes/aviso";
import { Chip } from "@/app/componentes/chip";
import { Plegable } from "@/app/componentes/plegable";
import { CabeceraTarjeta, Tarjeta } from "@/app/componentes/tarjeta";
import { leerHojas, type Hoja } from "./hojas";

const SRC = fileURLToPath(new URL("../src", import.meta.url));
const PRIMITIVAS = new Set(["app/componentes/aviso.tsx", "app/componentes/tarjeta.tsx", "app/componentes/plegable.tsx", "app/componentes/chip.tsx"]);

/** Las etiquetas y las palabras de clase que solo ponen las primitivas (o sus nombres de antes). */
const ETIQUETAS_DE_PRIMITIVA = new Set(["details", "summary"]);
const CLASES_DE_PRIMITIVA = new Set([
  "aviso",
  "aviso-cuerpo",
  "aviso-titulo",
  "aviso-acciones",
  "advertencia",
  "resultado",
  "chip",
  "insignia",
  "plegable",
  "tarjeta",
  "tarjeta-cabecera",
  "tarjeta-acciones",
  "tarjeta-pie",
]);

/** Lo que una fuente TSX escribe a mano: `<details>`, `<summary>` y las clases de las primitivas. */
export function escritoAMano(fuente: string, archivo = "x.tsx"): string[] {
  const sf = ts.createSourceFile(archivo, fuente, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const usos: string[] = [];
  const linea = (n: ts.Node) => sf.getLineAndCharacterOfPosition(n.getStart(sf)).line + 1;
  const textos = (n: ts.Node, fuera: string[] = []): string[] => {
    if (ts.isStringLiteral(n) || ts.isNoSubstitutionTemplateLiteral(n)) fuera.push(n.text);
    else if (ts.isTemplateExpression(n)) {
      fuera.push(n.head.text);
      for (const s of n.templateSpans) fuera.push(s.literal.text);
    }
    ts.forEachChild(n, (c) => void textos(c, fuera));
    return fuera;
  };
  const visitar = (n: ts.Node) => {
    if (ts.isJsxOpeningElement(n) || ts.isJsxSelfClosingElement(n)) {
      const etiqueta = n.tagName.getText(sf);
      if (ETIQUETAS_DE_PRIMITIVA.has(etiqueta)) usos.push(`línea ${linea(n)}: <${etiqueta}>`);
      for (const a of n.attributes.properties) {
        if (!ts.isJsxAttribute(a) || !/^class(Name)?$/.test(a.name.getText(sf)) || !a.initializer) continue;
        const palabras = textos(a.initializer).flatMap((t) => t.split(/\s+/));
        for (const p of palabras) if (CLASES_DE_PRIMITIVA.has(p)) usos.push(`línea ${linea(n)}: clase «${p}»`);
      }
    }
    ts.forEachChild(n, visitar);
  };
  visitar(sf);
  return usos;
}

function fuentes(): string[] {
  return (readdirSync(SRC, { recursive: true, encoding: "utf8" }) as string[])
    .map((f) => f.split(path.sep).join("/"))
    .filter((f) => f.endsWith(".tsx") && !PRIMITIVAS.has(f))
    .sort();
}

type Bloque = { hoja: string; selector: string; cuerpo: string; contexto: string };

/** Las reglas de una hoja, cada una con las `@media`/`@supports` que la envuelven. */
function bloquesDe(hoja: Hoja): Bloque[] {
  const css = hoja.css.replace(/\/\*[\s\S]*?\*\//g, "");
  const bloques: Bloque[] = [];
  const pila: string[] = [];
  let inicio = 0;
  for (let i = 0; i < css.length; i++) {
    if (css[i] === "{") {
      pila.push(css.slice(inicio, i).trim().replace(/\s+/g, " "));
      inicio = i + 1;
    } else if (css[i] === "}") {
      const cuerpo = css.slice(inicio, i);
      const selector = pila.pop() ?? "";
      if (!selector.startsWith("@") && !cuerpo.includes("{")) {
        bloques.push({ hoja: hoja.ruta, selector, cuerpo: cuerpo.trim(), contexto: `${hoja.capa}|${pila.join(" ")}` });
      }
      inicio = i + 1;
    } else if (css[i] === ";" && pila.length === 0) inicio = i + 1;
  }
  return bloques;
}

const HOJAS = leerHojas();

const pintar = (nodo: Parameters<typeof renderToStaticMarkup>[0]) => renderToStaticMarkup(nodo);

/** Las declaraciones de una regla, en una línea y ordenadas, para comparar bloques. */
const firma = (cuerpo: string) =>
  cuerpo
    .split(";")
    .map((d) => d.trim().replace(/\s+/g, " "))
    .filter(Boolean)
    .sort()
    .join("; ");

describe("avisos, tarjetas, plegables y chips solo con las primitivas", () => {
  it("ningún .tsx escribe a mano un <details>, un <summary> ni sus clases", () => {
    const archivos = fuentes();
    expect(archivos.length).toBeGreaterThan(100);
    const usos = archivos.flatMap((f) => escritoAMano(readFileSync(path.join(SRC, f), "utf8"), f).map((u) => `${f}, ${u}`));
    expect(usos).toEqual([]);
  });

  it("detecta cada forma de escribirlos a mano y deja pasar las demás clases", () => {
    const cl = "class" + "Name";
    expect(escritoAMano(`<details><summary>Más</summary></details>`)).toHaveLength(2);
    expect(escritoAMano(`<p ${cl}="advertencia">Ojo</p>`)).toHaveLength(1);
    expect(escritoAMano(`<li ${cl}={\`tarjeta \${v}\`} />`)).toHaveLength(1);
    expect(escritoAMano(`<span ${cl}={x ? "chip" : "otra"} />`)).toHaveLength(1);

    expect(escritoAMano(`<Plegable resumen="Más">…</Plegable>`)).toEqual([]);
    expect(escritoAMano(`<li ${cl}="tarjeta-placa aviso-valores insignia-servicio" />`)).toEqual([]);
  });

  it("ningún aviso lleva como único acento un borde lateral grueso", () => {
    const usos: string[] = [];
    for (const hoja of HOJAS) {
      for (const b of bloquesDe(hoja)) {
        if (!/aviso|advertencia|alerta|resultado/.test(b.selector)) continue;
        if (/border-left(?:-width)?\s*:\s*[^;]*var\(--grosor-(?:grueso|marca)\)/.test(b.cuerpo)) usos.push(`${hoja.ruta}: ${b.selector}`);
      }
    }
    expect(usos).toEqual([]);
  });

  it("las hojas no repiten un bloque de tres declaraciones o más en el mismo contexto", () => {
    const vistos = new Map<string, string>();
    const repetidos: string[] = [];
    for (const hoja of HOJAS) {
      for (const b of bloquesDe(hoja)) {
        const f = firma(b.cuerpo);
        if (f.split("; ").length < 3 || /[{}]/.test(f)) continue;
        const clave = `${b.contexto}|${f}`;
        const antes = vistos.get(clave);
        if (antes) repetidos.push(`${antes} = ${hoja.ruta}: ${b.selector}`);
        else vistos.set(clave, `${hoja.ruta}: ${b.selector}`);
      }
    }
    expect(repetidos).toEqual([]);
  });
});

describe("lo que pintan", () => {
  it("Aviso: el tono en data-tono, el icono oculto al lector, título, texto y acciones", () => {
    for (const tono of ["info", "exito", "aviso", "peligro"] as const) {
      const html = pintar(h(Aviso, { tono }, "Texto"));
      expect(html).toMatch(new RegExp(`^<div [^>]*data-tono="${tono}"><svg [^>]*aria-hidden="true"[^>]*>.*?</svg><div[^>]*>Texto</div></div>$`));
    }
    const bloque = pintar(h(Aviso, { tono: "peligro", titulo: "No se pudo", acciones: h("a", { href: "/x" }, "Reintentar"), role: "alert" }, "La caja no responde."));
    expect(bloque).toMatch(/^<div [^>]*role="alert"/);
    expect(bloque).toMatch(/<strong[^>]*>No se pudo<\/strong>La caja no responde\.<div[^>]*><a href="\/x">Reintentar<\/a><\/div>/);
    // Sin icono y en un párrafo: el cuerpo es un <span>, para no meter un bloque en el <p>.
    const enLinea = pintar(h(Aviso, { tono: "aviso", enLinea: true, como: "p", icono: false }, "Breve"));
    expect(enLinea).toMatch(/^<p [^>]*data-tono="aviso"><span[^>]*>Breve<\/span><\/p>$/);
    expect(pintar(h(ListaAvisos, { etiqueta: "Avisos" }, h(Aviso, { como: "li" }, "Uno")))).toMatch(/^<ul [^>]*aria-label="Avisos"><li [^>]*data-tono="info">/);
  });

  it("Chip: el mismo vocabulario de tonos, y neutro", () => {
    for (const tono of ["info", "exito", "aviso", "peligro", "neutro"] as const) {
      expect(pintar(h(Chip, { tono }, "estado"))).toMatch(new RegExp(`^<span [^>]*data-tono="${tono}">estado</span>$`));
    }
  });

  it("Plegable: un <details> con su resumen, abierto si se pide, y los atributos del resumen", () => {
    expect(pintar(h(Plegable, { resumen: "Más" }, "Dentro"))).toMatch(/^<details[^>]*><summary>Más<\/summary>Dentro<\/details>$/);
    expect(pintar(h(Plegable, { resumen: "Más" }, "Dentro"))).not.toContain("open");
    expect(pintar(h(Plegable, { resumen: "Más", forma: "titulo", abierto: true, "data-x": "1" }, "Dentro"))).toMatch(/^<details [^>]*open="" data-x="1"><summary>Más<\/summary>/);
    expect(pintar(h(Plegable, { resumen: "Más", forma: "discreto", propsResumen: { "aria-label": "Ver más" } }))).toContain('<summary aria-label="Ver más">Más</summary>');
  });

  it("Tarjeta: cabecera con título, lo de al lado y acciones; cuerpo y pie; y la de enlace", () => {
    const html = pintar(
      h(Tarjeta, { como: "li", titulo: "caja1", nivel: 3, junto: h(Chip, { tono: "exito" }, "conectada"), acciones: h("a", { href: "/a" }, "Ver"), pie: "Pie", variante: "caducada", "data-caja": "1" }, "Cuerpo"),
    );
    expect(html).toMatch(/^<li [^>]*data-caja="1"><div[^>]*><h3>caja1<\/h3><span [^>]*data-tono="exito">conectada<\/span><div[^>]*><a href="\/a">Ver<\/a><\/div><\/div>Cuerpo<div[^>]*>Pie<\/div><\/li>$/);
    expect(pintar(h(Tarjeta, { titulo: "Cultivo", href: "/cultivos/1" }))).toMatch(/<h2><a href="\/cultivos\/1"[^>]*>Cultivo<\/a><\/h2>/);
    expect(pintar(h(CabeceraTarjeta, { titulo: "Solo la cabecera" }))).toMatch(/^<div[^>]*><h2>Solo la cabecera<\/h2><\/div>$/);
  });
});
