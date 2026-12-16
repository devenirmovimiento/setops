// Primitivas `Boton` y `Campo` (src/app/componentes/boton.tsx y campo.tsx): fuera de ellas no
// se escribe a mano ningún `<button>`, ningún botón por su clase ni ningún campo por su clase;
// y lo que pintan enlaza cada error con su control (`aria-describedby`, `aria-invalid`).

import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import ts from "typescript";
import { describe, expect, it } from "vitest";
import { Boton, BotonEnlace } from "@/app/componentes/boton";
import { Campo, CampoCasilla, ConUnidad, GrupoOpciones, Opcion } from "@/app/componentes/campo";

const SRC = fileURLToPath(new URL("../src", import.meta.url));
const PRIMITIVAS = new Set(["app/componentes/boton.tsx", "app/componentes/campo.tsx"]);

/** Las palabras de clase que solo ponen las primitivas. */
const CLASES_DE_PRIMITIVA = new Set(["boton", "campo"]);

/** Lo que una fuente TSX escribe a mano: `<button>` y las clases de las primitivas. */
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
      if (n.tagName.getText(sf) === "button") usos.push(`línea ${linea(n)}: <button>`);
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

const pintar = (nodo: Parameters<typeof renderToStaticMarkup>[0]) => renderToStaticMarkup(nodo);

describe("botones y campos solo con las primitivas", () => {
  it("ningún .tsx escribe a mano un <button>, un botón ni un campo por su clase", () => {
    const archivos = fuentes();
    expect(archivos.length).toBeGreaterThan(100);
    const usos = archivos.flatMap((f) => escritoAMano(readFileSync(path.join(SRC, f), "utf8"), f).map((u) => `${f}, ${u}`));
    expect(usos).toEqual([]);
  });

  it("detecta cada forma de escribirlos a mano y deja pasar las demás clases", () => {
    const cl = "class" + "Name";
    expect(escritoAMano(`<button type="submit">Guardar</button>`)).toHaveLength(1);
    expect(escritoAMano(`<a href="/x" ${cl}="boton secundario">Ir</a>`)).toHaveLength(1);
    expect(escritoAMano(`<a href="/x" ${cl}={\`boton \${v}\`}>Ir</a>`)).toHaveLength(1);
    expect(escritoAMano(`<div ${cl}={x ? "campo cambiado" : "otra"} />`)).toHaveLength(1);
    expect(escritoAMano(`<label ${cl}={["boton", v].join(" ")} />`)).toHaveLength(1);

    expect(escritoAMano(`<Boton variante="secundario">Guardar</Boton>`)).toEqual([]);
    expect(escritoAMano(`<div ${cl}="campos campo-ancho boton-confirmar" />`)).toEqual([]);
    expect(escritoAMano(`<p>Un <code>&lt;button&gt;</code> no se escribe a mano.</p>`)).toEqual([]);
  });
});

describe("Boton y BotonEnlace", () => {
  it("un Boton sin type deja el del HTML (submit en un formulario) y pasa sus atributos", () => {
    const html = pintar(h(Boton, { name: "accion", value: "guardar" }, "Guardar"));
    expect(html).toMatch(/^<button [^>]*>Guardar<\/button>$/);
    expect(html).toContain('name="accion"');
    expect(html).toContain('value="guardar"');
    // Los atributos (con su `=`), no el texto de las clases de Bardioc, que dicen `disabled:opacity-50`.
    expect(html).not.toMatch(/\s(?:type|disabled|aria-busy)=/);
  });

  it("ocupado lleva aria-busy y no se puede volver a pulsar", () => {
    const html = pintar(h(Boton, { type: "submit", ocupado: true }, "Aplicando…"));
    expect(html).toContain('disabled=""');
    expect(html).toContain('aria-busy="true"');
    // El `Spinner` de Bardioc gira delante del texto, decorativo: sin su role="status" ni su «Loading».
    expect(html).toMatch(/<span[^>]*aria-hidden="true"><svg[^>]*aria-hidden="true"[^>]*>[\s\S]*<\/svg><\/span>Aplicando…<\/button>$/);
    expect(html).not.toMatch(/role="status"|Loading/);
    expect(pintar(h(Boton, { type: "submit" }, "Aplicar"))).not.toContain("<svg");
  });

  it("el icono es decorativo: el nombre del botón es su texto", () => {
    const html = pintar(h(Boton, { type: "button", icono: h("svg") }, "Anotar"));
    expect(html).toMatch(/<span[^>]*aria-hidden="true"><svg><\/svg><\/span>Anotar<\/button>$/);
  });

  it("un enlace nativo es un <a> con su href; desactivado, sin href y con aria-disabled", () => {
    expect(pintar(h(BotonEnlace, { href: "/x.csv", nativo: true, download: true }, "Descargar"))).toMatch(
      /^<a href="\/x\.csv"[^>]*download=""[^>]*>Descargar<\/a>$/,
    );
    const desactivado = pintar(h(BotonEnlace, { href: "/x", deshabilitado: true }, "Ir"));
    expect(desactivado).not.toContain("href=");
    expect(desactivado).toContain('aria-disabled="true"');
    expect(desactivado).toContain('role="link"');
  });
});

describe("Campo", () => {
  it("enlaza etiqueta, control y ayuda; sin error no marca aria-invalid", () => {
    const html = pintar(h(Campo, { etiqueta: "Objetivo", ayuda: "Entre 40 y 99 %.", id: "obj", children: h("input", { name: "objetivo" }) }));
    expect(html).toContain('<label for="obj">Objetivo</label>');
    const input = html.match(/<input [^>]*\/>/)?.[0] ?? "";
    expect(input).toContain('id="obj"');
    expect(input).toContain('aria-describedby="obj-ayuda"');
    expect(html).toContain('<small id="obj-ayuda"');
    // El atributo, no el texto de las clases de Bardioc (`aria-invalid:border-destructive`).
    expect(html).not.toMatch(/\saria-invalid=/);
  });

  it("con error, el control marca aria-invalid y se lee con el error, la ayuda y lo que ya traía", () => {
    const html = pintar(
      h(
        Campo,
        {
          etiqueta: "CO₂ máximo",
          ayuda: "Entre 400 y 5000 ppm.",
          error: "No vale.",
          unidad: "ppm",
          id: "co2",
          children: h("input", { name: "co2", "aria-describedby": "otra" }),
        },
      ),
    );
    // La unidad va primero: se lee con la cifra («450, ppm»).
    expect(html).toContain('aria-describedby="otra co2-unidad co2-error co2-ayuda"');
    expect(html).toContain('aria-invalid="true"');
    expect(html).toMatch(/<small id="co2-error"[^>]*>No vale\.<\/small>/);
    expect(html).toMatch(/<span (?=[^>]*id="co2-unidad")[^>]*>ppm<\/span>/);
  });

  it("la unidad va dentro del borde del campo (InputGroup) y el control la lleva en aria-describedby", () => {
    const html = pintar(h(Campo, { etiqueta: "Humedad", unidad: "%", id: "hr", children: h("input", { name: "hr", inputMode: "decimal" }) }));
    // El grupo, con el control y la unidad dentro; el control sigue siendo el mismo <input>.
    expect(html).toMatch(/<div (?=[^>]*data-slot="input-group")[^>]*><input (?=[^>]*data-slot="input-group-control")(?=[^>]*id="hr")(?=[^>]*name="hr")(?=[^>]*aria-describedby="hr-unidad")[^>]*\/><div (?=[^>]*data-slot="input-group-addon")[^>]*><span (?=[^>]*id="hr-unidad")[^>]*>%<\/span><\/div><\/div>/);
    // Un desplegable de unidades no cabe dentro del grupo: va al lado, fuera del borde.
    const conSelect = pintar(
      h(Campo, { etiqueta: "Tiempo", id: "t", unidad: h("select", { name: "u", "aria-label": "Unidad" }, h("option", null, "min")), children: h("input", { name: "t" }) }),
    );
    expect(conSelect).not.toContain('data-slot="input-group"');
    expect(conSelect).toMatch(/<input (?=[^>]*data-slot="input")(?=[^>]*aria-describedby="t-unidad")[^>]*\/><span id="t-unidad"[^>]*><select/);
  });

  it("ConUnidad: un control suelto con lo de antes y la unidad dentro del borde, los dos en su aria-describedby", () => {
    const html = pintar(h(ConUnidad, { antes: "cada", unidad: "días", children: h("input", { name: "n", "aria-label": "Cada cuántos días" }) }));
    const ids = html.match(/aria-describedby="([^"]+)"/)?.[1].split(" ") ?? [];
    expect(ids).toHaveLength(2);
    expect(html).toMatch(new RegExp(`<span (?=[^>]*id="${ids[0]}")[^>]*>cada</span>`));
    expect(html).toMatch(new RegExp(`<span (?=[^>]*id="${ids[1]}")[^>]*>días</span>`));
    expect(html).toContain('data-slot="input-group"');
  });

  it("sin id pone uno propio, y obligatorio pone required y la marca fuera del nombre accesible", () => {
    const html = pintar(h(Campo, { etiqueta: "Nombre", obligatorio: true, children: h("input", { name: "nombre" }) }));
    const id = html.match(/<label for="([^"]+)">/)?.[1];
    expect(id).toBeTruthy();
    expect(html).toContain(`id="${id}"`);
    expect(html).toContain('required=""');
    expect(html).toMatch(/<span[^>]*aria-hidden="true"> \*<\/span><\/label>/);
  });

  it("etiquetaComo texto: el control recibe la etiqueta en aria-labelledby", () => {
    const html = pintar(h(Campo, { etiqueta: "Etiquetas", etiquetaComo: "texto", children: h("div", { role: "group" }) }));
    const id = html.match(/<span id="([^"]+)"[^>]*>Etiquetas<\/span>/)?.[1];
    expect(id).toBeTruthy();
    expect(html).toContain(`aria-labelledby="${id}"`);
    expect(html).not.toContain("<label");
  });

  it("una casilla con error marca aria-invalid y lo enlaza", () => {
    const html = pintar(
      h(CampoCasilla, {
        etiqueta: "Lleva calentador",
        error: "Falta el relé.",
        id: "cal",
        children: h("input", { type: "checkbox", name: "c" }),
      }),
    );
    expect(html).toContain('<label for="cal">Lleva calentador</label>');
    const input = html.match(/<input [^>]*\/>/)?.[0] ?? "";
    expect(input).toContain('id="cal"');
    expect(input).toContain('aria-describedby="cal-error"');
    expect(input).toContain('aria-invalid="true"');
  });

  it("un grupo de radios es un radiogroup con su leyenda, y el error lo enlaza", () => {
    const html = pintar(
      h(
        GrupoOpciones,
        {
          leyenda: "Origen",
          radios: true,
          error: "Elige uno.",
          ayuda: "De dónde viene.",
          children: h(Opcion, { etiqueta: "Lote externo", children: h("input", { type: "radio", name: "origen", value: "lote" }) }),
        },
      ),
    );
    expect(html).toMatch(/^<fieldset[^>]*role="radiogroup"[^>]*aria-describedby="([^"]+)-error \1-ayuda" aria-invalid="true"/);
    expect(html).toContain("<legend>Origen</legend>");
    expect(html).toMatch(/<label[^>]*><input type="radio" name="origen" value="lote"\/><span>Lote externo<\/span><\/label>/);
  });
});
