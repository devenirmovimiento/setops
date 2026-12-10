import { describe, expect, it } from "vitest";
import { aclararMarcas } from "@/lib/grafica";

describe("aclararMarcas (el eje X de la variante estrecha)", () => {
  it("deja como mucho las pedidas, una de cada pocas y empezando por la primera", () => {
    expect(aclararMarcas([1, 2, 3, 4, 5, 6], 4)).toEqual([1, 3, 5]);
    expect(aclararMarcas([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12], 4)).toEqual([1, 4, 7, 10]);
  });

  it("con pocas, las deja todas", () => {
    expect(aclararMarcas([1, 2, 3], 4)).toEqual([1, 2, 3]);
    expect(aclararMarcas([], 4)).toEqual([]);
  });
});
