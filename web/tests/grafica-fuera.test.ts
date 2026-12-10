// Los ratos fuera de consigna resaltados en las gráficas de histórico (serieFueraDeConsigna,
// src/lib/grafica.ts; el trazo `serie-fuera` de Grafica).
import { describe, expect, it } from "vitest";
import { serieFueraDeConsigna, tramos } from "@/lib/grafica";

const limite = (o: number, b: number) => ({ v: o, arriba: o + b, abajo: o - b });

describe("serieFueraDeConsigna", () => {
  it("deja solo los puntos fuera de la banda; los de dentro y los que no tienen consigna, a null", () => {
    const serie = [80, 86, 90, 96, 97, 90].map((v, i) => ({ t: i * 60, v }));
    const limites = [limite(90, 5), limite(90, 5), limite(90, 5), limite(90, 5), limite(90, 5), { v: null, arriba: 0, abajo: 0 }];
    expect(serieFueraDeConsigna(serie, limites, "banda").map((p) => p.v)).toEqual([80, null, null, 96, 97, null]);
    // Partida en tramos: el rato de 96 y 97 es un trazo; el 80 suelto, otro de un punto.
    expect(tramos(serieFueraDeConsigna(serie, limites, "banda"), 180).map((t) => t.length)).toEqual([1, 2]);
  });

  it("con un máximo (CO₂), solo por encima", () => {
    const serie = [400, 900, 1200].map((v, i) => ({ t: i * 60, v }));
    const max = { v: 1000, arriba: 1000, abajo: 1000 };
    expect(serieFueraDeConsigna(serie, [max, max, max], "maximo").map((p) => p.v)).toEqual([null, null, 1200]);
  });
});
