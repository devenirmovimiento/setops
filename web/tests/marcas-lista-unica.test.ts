// «Histórico»: las alertas y notas del periodo se listan una vez, no bajo cada gráfica; y en
// /graficas el tipo de una marca no se antepone a un texto que ya lo lleva.

import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { Grafica } from "@/app/componentes/grafica";
import type { MarcaGrafica } from "@/lib/grafica";

const marcas: MarcaGrafica[] = [{ t: 3600, tipo: "alerta", etiqueta: "Alerta: toca rellenar el depósito" }];
const grafica = (extra: object) =>
  renderToStaticMarkup(
    createElement(Grafica, {
      titulo: "CO₂",
      unidad: "ppm",
      decimales: 0,
      minimoRango: 200,
      id: "co2",
      serie: [{ t: 0, v: 800 }],
      consigna: { tipo: "ninguna" },
      tono: "co2",
      puntos: [],
      desde_s: 0,
      hasta_s: 7200,
      cubo_s: 60,
      zona: "UTC",
      marcas,
      tituloMarcas: "Diario y alertas",
      ...extra,
    }),
  );

describe("lista de marcas del «Histórico»", () => {
  it("sola, la gráfica lista sus marcas; con sinListaMarcas no, pero sigue diciéndolas en su texto alternativo", () => {
    expect(grafica({})).toMatch(/<li[^>]*>Alerta: toca rellenar el depósito, /);
    const sin = grafica({ sinListaMarcas: true });
    expect(sin).not.toMatch(/<li[^>]*>Alerta: toca/);
    expect(sin).toContain("Diario y alertas: Alerta: toca rellenar el depósito");
  });

  it("la sección pinta las cuatro gráficas sin lista y una lista única con su título", () => {
    const fuente = readFileSync("src/app/estaciones/[id]/secciones/historico.tsx", "utf8");
    expect(fuente).toContain("sinListaMarcas: true");
    expect(fuente.match(/Alertas y diario del periodo/g)).toHaveLength(1);
    expect(fuente).toContain("data-marcas-periodo");
  });
});

describe("marcas de /graficas", () => {
  it("la lista no antepone el tipo al texto, que ya lo lleva", () => {
    const fuente = readFileSync("src/app/graficas/page.tsx", "utf8");
    expect(fuente).not.toContain("TIPOS_MARCA[m.tipo]");
    expect(fuente).toContain("· {m.texto}");
  });
});
