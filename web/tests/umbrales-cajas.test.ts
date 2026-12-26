// Los umbrales por número de cajas viven en un solo módulo (src/lib/umbrales-cajas.ts) y son
// coherentes entre pantallas.

import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import * as umbrales from "@/lib/umbrales-cajas";

const SRC = path.resolve(import.meta.dirname, "..", "src");
const MODULO = path.join("lib", "umbrales-cajas.ts");

const fuentes = (readdirSync(SRC, { recursive: true }) as string[]).filter((f) => /\.tsx?$/.test(f) && f !== MODULO);

describe("los umbrales por número de cajas", () => {
  it("la barra, el inicio, la tabla, el refresco y la retención cambian a la vez", () => {
    for (const u of [
      umbrales.UMBRAL_CAJAS_BARRA,
      umbrales.UMBRAL_COMPACTA,
      umbrales.UMBRAL_TABLA,
      umbrales.CAJAS_LECTURAS_AGRUPADAS,
      umbrales.CAJAS_SIN_RETENCION,
    ]) {
      expect(u).toBe(8);
    }
    // Lo que resume antes de compactar: la franja del inicio y el mosaico de la pared.
    expect(umbrales.UMBRAL_RESUMEN).toBe(umbrales.UMBRAL_MOSAICO);
    expect(umbrales.UMBRAL_RESUMEN).toBeLessThan(umbrales.UMBRAL_COMPACTA);
  });

  it("ningún otro archivo declara uno de ellos", () => {
    const nombres = Object.keys(umbrales).join("|");
    const declaracion = new RegExp(`\\b(?:const|let|var)\\s+(?:${nombres})\\b`);
    expect(fuentes.filter((f) => declaracion.test(readFileSync(path.join(SRC, f), "utf8")))).toEqual([]);
  });

  it("ningún archivo compara el número de cajas con un número suelto", () => {
    // `cajas.length > 8`, `estaciones.length <= 4`… Con 0 y 1 («hay alguna», «más de una») vale.
    const suelto = /\b(?:cajas|estaciones)(?:\.length|\.size)?\s*(?:>=?|<=?)\s*(?:[2-9]|\d{2,})\b/;
    expect(fuentes.filter((f) => suelto.test(readFileSync(path.join(SRC, f), "utf8")))).toEqual([]);
  });
});
