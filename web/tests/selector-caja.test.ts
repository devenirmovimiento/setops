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
  });
});
