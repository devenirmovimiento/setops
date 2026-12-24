// El ▾ de la cabecera de la estación (componentes/selector-caja.tsx): con una sola caja no sale;
// con más, un botón con `popovertarget` (sin JavaScript) y la lista de las demás.

import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { SelectorCaja } from "@/app/componentes/selector-caja";
import { hrefEstacionEn, insigniaEstacion } from "@/lib/navegacion";

const pintar = (props: Parameters<typeof SelectorCaja>[0]) => renderToStaticMarkup(createElement(SelectorCaja, props));

describe("SelectorCaja", () => {
  it("con una sola estación (ninguna otra) no pinta nada", () => {
    expect(pintar({ actual: "caja1", otras: [] })).toBe("");
  });

  it("con más, el botón dice la caja y abre la lista de las demás, cada una en su subsección", () => {
    const html = pintar({
      actual: "caja1",
      otras: [
        { id: 5, nombre: "caja2", href: hrefEstacionEn("/estaciones/4/historico", "/estaciones/5"), insignia: insigniaEstacion([{ gravedad: "grave" }, { gravedad: "aviso" }]) },
        { id: 6, nombre: "caja3", href: hrefEstacionEn("/estaciones/4/historico", "/estaciones/6") },
      ],
    });
    expect(html).toContain('aria-label="Cambiar de caja (estás en caja1)"');
    expect(html).toMatch(/popovertarget="selector-caja"/i);
    expect(html).toMatch(/<div[^>]*id="selector-caja"[^>]*popover="auto"/);
    expect(html).toContain('href="/estaciones/5/historico"');
    expect(html).toContain('href="/estaciones/6/historico"');
    expect(html).toContain("2 alertas activas");
    expect(html).toContain('data-insignia="urgente"');
    // caja3 no tiene alertas: un solo contador.
    expect(html.match(/insignia-nav/g)).toHaveLength(1);
    expect(html).not.toContain(">caja1<");
    // Pocas cajas y sin zonas: ni buscador ni títulos de grupo.
    expect(html).not.toContain("data-buscador-selector-caja");
    expect(html).not.toContain("data-zona-selector-caja");
  });

  it("con muchas cajas y zonas: buscador, un grupo por zona y, en cada uno, las que tienen alertas primero", () => {
    const zonas = [
      { id: 1, nombre: "Sala de incubación" },
      { id: 2, nombre: "Laboratorio" },
    ];
    const otras = Array.from({ length: 29 }, (_, i) => ({
      id: i + 2,
      nombre: `caja${String(i + 2).padStart(2, "0")}`,
      href: `/estaciones/${i + 2}`,
      zona: i < 14 ? 1 : i < 28 ? 2 : null,
      insignia: i === 5 || i === 20 ? insigniaEstacion([{ gravedad: "grave" }]) : undefined,
    }));
    const html = pintar({ actual: "caja01", otras, zonas });
    expect(html).toMatch(/<input[^>]*type="search"[^>]*aria-label="Buscar una caja por nombre"/);
    expect([...html.matchAll(/<p[^>]*data-zona-selector-caja[^>]*>([^<]*)</g)].map((m) => m[1])).toEqual(["Sala de incubación", "Laboratorio", "Sin zona"]);
    // Cada lista se llama como su zona.
    expect(html).toMatch(/<p[^>]*id="selector-caja-zona-1"[^>]*>[^<]*<\/p><ul aria-labelledby="selector-caja-zona-1">/);
    const orden = [...html.matchAll(/data-caja-selector="(\d+)"/g)].map((m) => Number(m[1]));
    expect(orden).toHaveLength(29);
    // La caja07 (alerta) abre la sala; la caja22, el laboratorio; la última, la que no tiene zona.
    expect(orden[0]).toBe(7);
    expect(orden[14]).toBe(22);
    expect(orden[28]).toBe(30);
  });

  it("el buscador sale por encima del umbral de la barra, contando la caja en la que se está", () => {
    const otras = (n: number) => Array.from({ length: n }, (_, i) => ({ id: i + 2, nombre: `caja${i + 2}`, href: `/estaciones/${i + 2}` }));
    expect(pintar({ actual: "caja1", otras: otras(7) })).not.toContain("data-buscador-selector-caja");
    expect(pintar({ actual: "caja1", otras: otras(8) })).toContain("data-buscador-selector-caja");
  });
});
