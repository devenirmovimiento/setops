// Confirmación en dos pasos (src/app/componentes/boton-confirmar.tsx): el botón que envía
// va dentro de un <details> cerrado, así que sin JavaScript hace falta abrirlo primero.
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { BotonConfirmar } from "@/app/componentes/boton-confirmar";

async function accion(): Promise<void> {}

function pintar(extra: Partial<Parameters<typeof BotonConfirmar>[0]> = {}) {
  return renderToStaticMarkup(
    createElement(BotonConfirmar, {
      accion,
      campos: { id: 7 },
      objeto: "la anotación del 3 dic, 10:15",
      aviso: "Se borra la anotación del diario. No se puede deshacer.",
      ...extra,
    }),
  );
}

describe("BotonConfirmar", () => {
  it("deja el envío dentro de un <details> cerrado", () => {
    const html = pintar();
    expect(html).toMatch(/^<details class="boton-confirmar">/);
    expect(html).not.toMatch(/<details[^>]*\sopen/);
    const summary = html.indexOf("<summary");
    const boton = html.indexOf('<button type="submit"');
    expect(summary).toBeGreaterThan(-1);
    expect(boton).toBeGreaterThan(summary);
    expect(html.indexOf("</details>")).toBeGreaterThan(boton);
    // Solo hay un botón: el summary no envía nada.
    expect(html.match(/<button/g)).toHaveLength(1);
  });

  it("nombra lo que se borra y dice lo que se pierde", () => {
    const html = pintar();
    expect(html).toContain('<summary aria-label="Borrar la anotación del 3 dic, 10:15">Borrar…</summary>');
    expect(html).toContain('aria-label="Sí, borrar: la anotación del 3 dic, 10:15"');
    expect(html).toContain(">Sí, borrar</button>");
    expect(html).toContain("No se puede deshacer.");
  });

  it("envía los campos ocultos", () => {
    const html = pintar({ campos: { perfil_id: "4", otro: 2 } });
    expect(html).toContain('<input type="hidden" name="perfil_id" value="4"/>');
    expect(html).toContain('<input type="hidden" name="otro" value="2"/>');
  });

  it("admite otro verbo, como cancelar un cambio de fase", () => {
    const html = pintar({ etiqueta: "Cancelar", confirmar: "Sí, cancelar", objeto: "«Fructificación» del 5 dic, 09:00" });
    expect(html).toContain('aria-label="Cancelar «Fructificación» del 5 dic, 09:00">Cancelar…</summary>');
    expect(html).toContain(">Sí, cancelar</button>");
  });

  it("el summary y el botón miden al menos 44 px en el móvil", () => {
    const css = readFileSync(new URL("../src/app/globals.css", import.meta.url), "utf8");
    const movil = css.slice(css.indexOf("@media (max-width: 40rem)"));
    expect(movil).toMatch(/\.boton-confirmar summary \{[^}]*min-height: 44px/);
    // «Sí, borrar» es un <button> normal: le alcanza la regla general.
    expect(movil).toMatch(/button,\s*select,[^{]*\{\s*min-height: 44px/);
  });
});
