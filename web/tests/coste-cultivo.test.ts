// El coste de un cultivo y su coste por kilo (src/lib/coste-cultivo.ts): la cuenta que
// comparten el resumen, el informe, la comparación y el CSV de cultivos.

import { describe, expect, it } from "vitest";
import { costeCultivo, hayCoste, textoCostePorKilo, textoCosteTotal } from "@/lib/coste-cultivo";

const completos = { coste: null, incompleto: false };

describe("costeCultivo", () => {
  it("suma insumos y energía y lo reparte por kilo cosechado", () => {
    const c = costeCultivo({ insumos: { coste: 6, incompleto: false }, energia: 1.5, gramos: 2500 });
    expect(c).toEqual({ insumos: 6, energia: 1.5, total: 7.5, incompleto: false, por_kg: 3 });
    expect(textoCosteTotal(c)).toBe("7,50");
    expect(textoCostePorKilo(c)).toBe("3,00 por kg");
  });

  it("redondea a céntimos", () => {
    const c = costeCultivo({ insumos: { coste: 1.5, incompleto: false }, energia: null, gramos: 450 });
    expect(c.total).toBe(1.5);
    expect(c.por_kg).toBe(3.33);
  });

  it("sin cosechas pesadas, el coste por kilo es «sin dato» y no un cero", () => {
    const c = costeCultivo({ insumos: { coste: 4, incompleto: false }, energia: null, gramos: 0 });
    expect(c.total).toBe(4);
    expect(c.por_kg).toBeNull();
    expect(textoCostePorKilo(c)).toBe("sin dato");
  });

  it("sin precios ni energía no hay coste: «sin dato» en los dos", () => {
    const c = costeCultivo({ insumos: completos, energia: null, gramos: 800 });
    expect(c.total).toBeNull();
    expect(c.por_kg).toBeNull();
    expect(textoCosteTotal(c)).toBe("sin dato");
    expect(textoCostePorKilo(c)).toBe("sin dato");
    expect(hayCoste(c)).toBe(false);
  });

  it("con algún gasto sin precio, la cifra lleva «(incompleto)»", () => {
    const c = costeCultivo({ insumos: { coste: 2, incompleto: true }, energia: null, gramos: 1000 });
    expect(textoCosteTotal(c)).toBe("2,00 (incompleto)");
    expect(textoCostePorKilo(c)).toBe("2,00 por kg (incompleto)");
    // Todo sin precio: hay gasto, pero no cifra.
    const sinNada = costeCultivo({ insumos: { coste: null, incompleto: true }, energia: null, gramos: 1000 });
    expect(hayCoste(sinNada)).toBe(true);
    expect(textoCostePorKilo(sinNada)).toBe("sin dato");
  });

  it("solo con la energía estimada también hay coste", () => {
    const c = costeCultivo({ insumos: completos, energia: 0.8, gramos: 400 });
    expect(c.total).toBe(0.8);
    expect(c.por_kg).toBe(2);
  });
});
