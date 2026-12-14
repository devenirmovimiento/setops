// La ruta base (src/lib/ruta-base.ts): dentro de Home Assistant la web va bajo
// `/api/hassio_ingress/<token>/setops`, y una dirección escrita como «/algo» que no pase por
// Next ni por `conRutaBase()` apuntaría a la raíz de Home Assistant. Este test repasa todo
// src/ con el analizador de TypeScript y falla si vuelve a aparecer una:
//
// - en un elemento nativo (`<a href>`, `<form action>`, `<img src>`, `srcSet`…): solo valen
//   un literal que no empiece por «/» (un ancla, una dirección de fuera), `conRutaBase(…)` o
//   `conRutaBaseSrcset(…)`, una constante `URL_…` (de fuera, por convención) y, en `action`,
//   una acción de servidor. `<Link>`/`Enlace` no cuentan: Next ya pone la ruta base;
// - en `fetch`, `new EventSource`, `serviceWorker.register`, `location.assign`/`replace` o
//   `window.open`: ni un literal que empiece por «/» ni una constante `RUTA_…` sin envolver;
// - en una cabecera `Location` escrita a mano;
// - en un `url("/…")` de una hoja de estilos (las letras van con ruta relativa).

import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import ts from "typescript";
import { describe, expect, it } from "vitest";
import { conRutaBase, conRutaBaseSrcset, sinRutaBase } from "@/lib/ruta-base";

const SRC = path.join(__dirname, "..", "src");
const ENVOLTURAS = new Set(["conRutaBase", "conRutaBaseSrcset"]);
const ATRIBUTOS = new Set(["href", "src", "srcSet", "action", "formAction", "poster"]);
const LLAMADAS = /^(fetch|EventSource|(navigator\.)?serviceWorker\.register|(window\.)?location\.(assign|replace)|window\.open)$/;

function archivos(carpeta: string, extension: RegExp): string[] {
  return readdirSync(carpeta, { withFileTypes: true }).flatMap((e) => {
    const ruta = path.join(carpeta, e.name);
    if (e.isDirectory()) return archivos(ruta, extension);
    return extension.test(e.name) ? [ruta] : [];
  });
}

function sinParentesis(e: ts.Expression): ts.Expression {
  while (ts.isParenthesizedExpression(e)) e = e.expression;
  return e;
}

/** ¿Empieza por «/» un literal (o la parte fija del principio de una plantilla)? */
function literalDeRuta(e: ts.Expression): boolean {
  if (ts.isStringLiteral(e) || ts.isNoSubstitutionTemplateLiteral(e)) return e.text.startsWith("/") && !e.text.startsWith("//");
  if (ts.isTemplateExpression(e)) return e.head.text.startsWith("/") && !e.head.text.startsWith("//");
  return false;
}

function envuelta(e: ts.Expression): boolean {
  return ts.isCallExpression(e) && ENVOLTURAS.has(e.expression.getText());
}

/** ¿Vale este valor en un atributo de dirección de un elemento nativo? */
function valorSeguro(valor: ts.Expression, atributo: string): boolean {
  const e = sinParentesis(valor);
  if (envuelta(e)) return true;
  if (ts.isStringLiteral(e) || ts.isNoSubstitutionTemplateLiteral(e)) return !literalDeRuta(e);
  // Una plantilla que no empieza por un trozo fijo puede empezar por cualquier ruta.
  if (ts.isTemplateExpression(e)) return e.head.text !== "" && !literalDeRuta(e);
  if (ts.isConditionalExpression(e)) return valorSeguro(e.whenTrue, atributo) && valorSeguro(e.whenFalse, atributo);
  if (e.kind === ts.SyntaxKind.NullKeyword || (ts.isIdentifier(e) && e.text === "undefined")) return true;
  if (ts.isIdentifier(e) && /^URL_[A-Z0-9_]+$/.test(e.text)) return true;
  // Una acción de servidor (una función, no una dirección).
  if ((atributo === "action" || atributo === "formAction") && (ts.isIdentifier(e) || ts.isPropertyAccessExpression(e) || ts.isArrowFunction(e) || ts.isFunctionExpression(e))) {
    return !/^RUTA_/.test(e.getText());
  }
  return false;
}

/** Lo que se ha escrito sin la ruta base, como «archivo:línea código». */
function sinRuta(): string[] {
  const culpables: string[] = [];
  for (const archivo of archivos(SRC, /\.(ts|tsx)$/)) {
    const texto = readFileSync(archivo, "utf8");
    const fuente = ts.createSourceFile(archivo, texto, ts.ScriptTarget.Latest, true, archivo.endsWith(".tsx") ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
    const apuntar = (nodo: ts.Node) => {
      const linea = fuente.getLineAndCharacterOfPosition(nodo.getStart(fuente)).line + 1;
      culpables.push(`${path.relative(SRC, archivo)}:${linea} ${nodo.getText(fuente).replace(/\s+/g, " ").slice(0, 100)}`);
    };
    const visitar = (nodo: ts.Node): void => {
      if (ts.isJsxAttribute(nodo) && ATRIBUTOS.has(nodo.name.getText(fuente)) && nodo.initializer) {
        const etiqueta = nodo.parent.parent.tagName.getText(fuente);
        const valor = ts.isJsxExpression(nodo.initializer) ? nodo.initializer.expression : nodo.initializer;
        if (/^[a-z]/.test(etiqueta) && valor && !valorSeguro(valor, nodo.name.getText(fuente))) apuntar(nodo);
      }
      if ((ts.isCallExpression(nodo) || ts.isNewExpression(nodo)) && LLAMADAS.test(nodo.expression.getText(fuente))) {
        const primero = nodo.arguments?.[0];
        if (primero) {
          const e = sinParentesis(primero);
          if (literalDeRuta(e) || (ts.isIdentifier(e) && /^RUTA_/.test(e.text))) apuntar(nodo);
        }
      }
      if (ts.isPropertyAssignment(nodo) && /^["']?[Ll]ocation["']?$/.test(nodo.name.getText(fuente))) {
        const e = sinParentesis(nodo.initializer);
        if (!envuelta(e) && !(ts.isStringLiteral(e) && !literalDeRuta(e))) apuntar(nodo);
      }
      ts.forEachChild(nodo, visitar);
    };
    visitar(fuente);
  }
  return culpables;
}

describe("ruta base", () => {
  it("conRutaBase pone la ruta base solo delante de las rutas de esta web", () => {
    const base = "/api/hassio_ingress/abc/setops";
    expect(conRutaBase("/estaciones/3", base)).toBe(`${base}/estaciones/3`);
    expect(conRutaBase("/", base)).toBe(`${base}/`);
    expect(conRutaBase("/api/salud?x=1#y", base)).toBe(`${base}/api/salud?x=1#y`);
    for (const igual of ["#paso-3", "https://github.com/x", "//otro/x", "blob:abc", "data:image/png;base64,x", "relativa", ""]) {
      expect(conRutaBase(igual, base)).toBe(igual);
    }
    // Sin ruta base (lo de siempre), nada cambia.
    expect(conRutaBase("/estaciones/3", "")).toBe("/estaciones/3");
    expect(conRutaBase("/estaciones/3")).toBe("/estaciones/3");
  });

  it("conRutaBaseSrcset la pone en cada dirección del srcset", () => {
    expect(conRutaBaseSrcset("/f/1?t=m 320w, /f/1?t=g 640w", "/b")).toBe("/b/f/1?t=m 320w, /b/f/1?t=g 640w");
    expect(conRutaBaseSrcset("/f/1", "/b")).toBe("/b/f/1");
    expect(conRutaBaseSrcset("/f/1 320w", "")).toBe("/f/1 320w");
  });

  it("sinRutaBase la quita de una ruta que la lleva", () => {
    expect(sinRutaBase("/b/tareas?x=1", "/b")).toBe("/tareas?x=1");
    expect(sinRutaBase("/b", "/b")).toBe("/");
    expect(sinRutaBase("/b?x=1", "/b")).toBe("/?x=1");
    expect(sinRutaBase("/bb/tareas", "/b")).toBe("/bb/tareas");
    expect(sinRutaBase("/tareas", "")).toBe("/tareas");
  });

  it("los tests corren sin ruta base: es la web de siempre", () => {
    expect(process.env.SETOPS_RUTA_BASE ?? "").toBe("");
  });

  it("ninguna dirección de la web se escribe sin la ruta base fuera de Next", () => {
    expect(sinRuta()).toEqual([]);
  });

  it("las hojas de estilos no piden nada a la raíz", () => {
    const culpables = archivos(SRC, /\.css$/).flatMap((archivo) =>
      [...readFileSync(archivo, "utf8").matchAll(/url\(\s*["']?\/(?!\/)[^)]*\)/g)].map((m) => `${path.relative(SRC, archivo)}: ${m[0]}`),
    );
    expect(culpables).toEqual([]);
  });

  it("el repaso encuentra lo que tiene que encontrar", () => {
    // Una comprobación de la comprobación: lo que se escribía antes tiene que salir.
    const ejemplos = [
      ['<a href="/api/copia">x</a>', true],
      ["<img src={`/cultivos/fotos/${id}`} />", true],
      ["<form action={`${RUTA}#x`} />", true],
      ["<a href={f.original}>x</a>", true],
      ["<a href={conRutaBase(f.original)}>x</a>", false],
      ['<a href="#arriba">x</a>', false],
      ["<a href={URL_RELEASES}>x</a>", false],
      ["<form action={guardar} />", false],
      ['<Enlace href="/tareas">x</Enlace>', false],
    ] as const;
    for (const [jsx, malo] of ejemplos) {
      const fuente = ts.createSourceFile("x.tsx", `const x = ${jsx};`, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
      let hallado = false;
      const visitar = (nodo: ts.Node): void => {
        if (ts.isJsxAttribute(nodo) && nodo.initializer) {
          const etiqueta = nodo.parent.parent.tagName.getText(fuente);
          const valor = ts.isJsxExpression(nodo.initializer) ? nodo.initializer.expression : nodo.initializer;
          if (/^[a-z]/.test(etiqueta) && valor && !valorSeguro(valor, nodo.name.getText(fuente))) hallado = true;
        }
        ts.forEachChild(nodo, visitar);
      };
      visitar(fuente);
      expect(hallado, jsx).toBe(malo);
    }
  });
});
