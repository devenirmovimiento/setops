import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { Grafica } from "@/app/componentes/grafica";
import { puntoMasCercano } from "@/lib/grafica";

describe("puntoMasCercano", () => {
  const serie = [
    { t: 0, v: 10 },
    { t: 60, v: 11 },
    { t: 120, v: null },
    { t: 180, v: 13 },
    // Hueco: la web estuvo apagada una hora.
    { t: 3780, v: 20 },
  ];

  it("da el punto con dato más cercano", () => {
    expect(puntoMasCercano(serie, 50)).toEqual({ t: 60, v: 11 });
    expect(puntoMasCercano(serie, 3000)).toEqual({ t: 3780, v: 20 });
  });

  it("salta los nulos y a igual distancia se queda con el anterior", () => {
    expect(puntoMasCercano(serie, 120)).toEqual({ t: 60, v: 11 });
    expect(puntoMasCercano(serie, 130)).toEqual({ t: 180, v: 13 });
  });

  it("en un hueco más largo que la distancia máxima no da ningún valor", () => {
    expect(puntoMasCercano(serie, 2000, 60)).toBeNull();
    expect(puntoMasCercano(serie, 230, 60)).toEqual({ t: 180, v: 13 });
  });

  it("en los extremos da el primero y el último, y fuera de rango respeta la distancia", () => {
    expect(puntoMasCercano(serie, -500)).toEqual({ t: 0, v: 10 });
    expect(puntoMasCercano(serie, 99_999)).toEqual({ t: 3780, v: 20 });
    expect(puntoMasCercano(serie, -500, 60)).toBeNull();
  });

  it("no depende del orden de la serie", () => {
    expect(puntoMasCercano([...serie].reverse(), 50)).toEqual({ t: 60, v: 11 });
  });

  it("con la serie vacía o sin ningún dato devuelve null", () => {
    expect(puntoMasCercano([], 0)).toBeNull();
    expect(puntoMasCercano([{ t: 0, v: null }], 0)).toBeNull();
  });
});

describe("Capa de lectura de la gráfica", () => {
  const html = () =>
    renderToStaticMarkup(
      createElement(Grafica, {
        titulo: "Déficit de presión de vapor",
        unidad: "kPa",
        decimales: 2,
        minimoRango: 0.2,
        id: "vpd",
        serie: [
          { t: 0, v: 0.25 },
          { t: 3600, v: 0.31 },
        ],
        consigna: { tipo: "ninguna" },
        tono: "vpd",
        puntos: [],
        desde_s: 0,
        hasta_s: 7200,
        cubo_s: 60,
        zona: "UTC",
      }),
    );

  it("en el servidor solo añade un contenedor alrededor del SVG", () => {
    const salida = html();
    expect(salida).toMatch(/<div class="lienzo-grafica"><svg viewBox="0 0 720 220" role="img"/);
    expect(salida).toContain("</svg></div>");
    // Sin interacción no hay capa, y nada de la capa es una región viva.
    expect(salida).not.toContain("capa-lectura");
    expect(salida).not.toContain("aria-live");
  });
});
