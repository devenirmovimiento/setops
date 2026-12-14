// El modal de confirmación (dialogo-confirmar.tsx) y el botón que lo usa (boton-confirmar.tsx).

import { readFileSync, readdirSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { BotonConfirmar } from "@/app/componentes/boton-confirmar";
import { DialogoConfirmar } from "@/app/componentes/dialogo-confirmar";

const nada = () => {};

describe("modal de confirmación", () => {
  it("es un <dialog> con su título, su texto y los dos botones; Cancelar va primero y con el foco", () => {
    const html = renderToStaticMarkup(
      createElement(DialogoConfirmar, { titulo: "¿Trasladar «A» a «caja2»?", confirmar: "Trasladar", alConfirmar: nada, alCancelar: nada }, "Su clima se conserva."),
    );
    const dialogo = /<dialog[^>]*>/.exec(html)?.[0] ?? "";
    const idTitulo = /aria-labelledby="([^"]+)"/.exec(dialogo)?.[1];
    const idTexto = /aria-describedby="([^"]+)"/.exec(dialogo)?.[1];
    expect(html).toContain(`<h2 id="${idTitulo}">¿Trasladar «A» a «caja2»?</h2>`);
    expect(html).toMatch(new RegExp(`<div id="${idTexto}"[^>]*>Su clima se conserva\\.</div>`));
    const botones = [...html.matchAll(/<button[^>]*>([^<]*)<\/button>/g)].map((m) => [m[1], m[0]]);
    expect(botones.map((b) => b[0])).toEqual(["Cancelar", "Trasladar"]);
    expect(botones[0][1]).toContain("autofocus");
    // Sin `peligro`, el botón que confirma no va en rojo.
    expect(botones[1][1]).not.toContain("data-peligro");
  });

  it("con una acción, confirmar envía un formulario con sus campos; con `peligro`, en rojo", () => {
    const html = renderToStaticMarkup(
      createElement(DialogoConfirmar, { titulo: "¿Borrar?", confirmar: "Sí, borrar", peligro: true, accion: nada, campos: { id: 7 }, alConfirmar: nada, alCancelar: nada }),
    );
    expect(html).toMatch(/<form[^>]*><input type="hidden" name="id" value="7"\/>/);
    expect(html).toMatch(/<button (?=[^>]*type="submit")[^>]*data-peligro="true"[^>]*>Sí, borrar<\/button>/);
    expect(html).not.toContain("aria-describedby");
  });

  it("el botón que confirma, sin JavaScript, sigue siendo un desplegable con su formulario (el modal se abre al pulsar)", () => {
    const html = renderToStaticMarkup(
      createElement(BotonConfirmar, { accion: nada, campos: { id: 3 }, objeto: "la anotación del 3 dic", aviso: "Se pierde el texto." }),
    );
    expect(html).toMatch(/^<details[^>]*data-boton-confirmar[^>]*><summary aria-label="Borrar la anotación del 3 dic">Borrar…<\/summary>/);
    expect(html).toContain('<input type="hidden" name="id" value="3"/>');
    expect(html).toContain('aria-label="Sí, borrar: la anotación del 3 dic"');
    expect(html).not.toContain("<dialog");
  });

  it("nada en la web pregunta con window.confirm: todo pasa por el modal", () => {
    const fuentes = readdirSync(new URL("../src", import.meta.url), { recursive: true, encoding: "utf8" }).filter((f) => /\.tsx?$/.test(f));
    const conConfirm = fuentes.filter((f) => /\b(window\.)?confirm\(/.test(readFileSync(new URL(`../src/${f}`, import.meta.url), "utf8").replace(/\/\/.*$/gm, "")));
    expect(conConfirm).toEqual([]);
  });
});
