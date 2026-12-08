// Las ilustraciones propias (src/app/componentes/ilustracion.tsx): una por especie del
// catálogo, distinta de las demás, más la genérica, la caja y las escenas de los estados
// vacíos; todas a línea y con `currentColor`, para que valgan en los dos temas.

import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { ESCENAS, ILUSTRACIONES, Ilustracion, IlustracionEspecie, ilustracionDeEspecie } from "@/app/componentes/ilustracion";
import { ESPECIES } from "@/lib/especies";
import { leerAsistente } from "@/lib/asistente-cultivo";

const pintar = (nombre: (typeof ILUSTRACIONES)[number], titulo?: string) => renderToStaticMarkup(createElement(Ilustracion, { nombre, titulo }));

describe("ilustraciones", () => {
  it("cada especie del catálogo tiene la suya, distinta de las demás, y hay genérica, caja y tres escenas", () => {
    for (const e of ESPECIES) expect(ILUSTRACIONES, e.clave).toContain(e.clave);
    expect(ILUSTRACIONES).toEqual(expect.arrayContaining(["generica", "caja", "sin-cultivos", "sin-datos", "en-orden"]));
    expect(ESCENAS).toEqual(["sin-cultivos", "sin-datos", "en-orden"]);
    // Ningún dibujo repite el de otro.
    const trazos = ILUSTRACIONES.map((c) => pintar(c).replace(/data-ilustracion="[^"]*"/, "").replace(/viewBox="[^"]*"/, ""));
    expect(new Set(trazos).size).toBe(ILUSTRACIONES.length);
  });

  it("son a línea y toman el color del texto: ni un color escrito, ni un relleno", () => {
    for (const clave of ILUSTRACIONES) {
      const svg = pintar(clave);
      expect(svg, clave).toMatch(/^<svg[^>]*fill="none"[^>]*stroke="currentColor"/);
      expect(svg, clave).not.toMatch(/#[0-9a-f]{3,8}\b|rgb\(|hsl\(|fill="(?!none)/i);
      expect(svg, clave).not.toMatch(/stroke="(?!currentColor)/);
    }
  });

  it("son decorativas salvo que lleven título", () => {
    expect(pintar("caja")).toMatch(/aria-hidden="true"/);
    const conTitulo = pintar("shiitake", "Shiitake");
    expect(conTitulo).toMatch(/role="img"[^>]*aria-label="Shiitake"/);
    expect(conTitulo).toContain("<title>Shiitake</title>");
  });

  it("la de un cultivo sale de lo escrito en su especie: nombre común o científico, y si no, la genérica", () => {
    expect(ilustracionDeEspecie("Lentinula edodes")).toBe("shiitake");
    expect(ilustracionDeEspecie("melena de león")).toBe("melena");
    expect(ilustracionDeEspecie("Gírgola (Pleurotus ostreatus)")).toBe("girgola");
    expect(ilustracionDeEspecie("Agaricus bisporus")).toBe("generica");
    expect(ilustracionDeEspecie("")).toBe("generica");
    expect(ilustracionDeEspecie(null)).toBe("generica");
    expect(renderToStaticMarkup(createElement(IlustracionEspecie, { especie: "Ganoderma lucidum" }))).toContain('data-ilustracion="reishi"');
  });

  it("el asistente lee la especie elegida en sus tarjetas, o la escrita si se elige «Otra»", () => {
    expect(leerAsistente({ especie: "Lentinula edodes", especie_otra: "Agaricus" }, "2026-12-01").especie).toBe("Lentinula edodes");
    expect(leerAsistente({ especie: "", especie_otra: "Agaricus bisporus" }, "2026-12-01").especie).toBe("Agaricus bisporus");
    expect(leerAsistente({ especie_otra: "Agaricus bisporus" }, "2026-12-01").especie).toBe("Agaricus bisporus");
    expect(leerAsistente({ especie: "Pleurotus ostreatus" }, "2026-12-01").especie).toBe("Pleurotus ostreatus");
  });
});
