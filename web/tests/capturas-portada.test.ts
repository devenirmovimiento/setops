// Capturas de la portada de promoción (src/lib/capturas-portada.ts): las que pinta la portada
// están todas en public/portada/, en WebP, con el tamaño que dice la lista, y pesan poco. Se
// regeneran con `npm run capturas-portada`.

import { readFileSync, readdirSync, statSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  CAPTURAS_PORTADA,
  CARPETA_PORTADA,
  PESO_MAXIMO_CAPTURA,
  PESO_MAXIMO_CAPTURAS,
  TEMAS_CAPTURA,
  archivoCaptura,
  rutaCaptura,
} from "@/lib/capturas-portada";

const CARPETA = path.join(__dirname, "..", "public", CARPETA_PORTADA);

/** Ancho y alto de un WebP (con pérdida, sin pérdida o extendido), o `null` si no lo es. */
function medidasWebp(b: Buffer): { ancho: number; alto: number } | null {
  if (b.toString("ascii", 0, 4) !== "RIFF" || b.toString("ascii", 8, 12) !== "WEBP") return null;
  const tipo = b.toString("ascii", 12, 16);
  if (tipo === "VP8 ") return { ancho: b.readUInt16LE(26) & 0x3fff, alto: b.readUInt16LE(28) & 0x3fff };
  if (tipo === "VP8L") {
    const bits = b.readUInt32LE(21);
    return { ancho: (bits & 0x3fff) + 1, alto: ((bits >> 14) & 0x3fff) + 1 };
  }
  if (tipo === "VP8X") return { ancho: b.readUIntLE(24, 3) + 1, alto: b.readUIntLE(27, 3) + 1 };
  return null;
}

describe("capturas de la portada", () => {
  const archivos = CAPTURAS_PORTADA.flatMap((c) => TEMAS_CAPTURA.map((t) => ({ c, t, archivo: archivoCaptura(c.id, t) })));

  it.each(archivos.map((a) => [a.archivo, a]))("%s está, es WebP y mide lo que dice la lista", (_, { c, archivo }) => {
    const b = readFileSync(path.join(CARPETA, archivo));
    expect(medidasWebp(b)).toEqual({ ancho: c.ancho, alto: c.alto });
    expect(b.length).toBeLessThanOrEqual(PESO_MAXIMO_CAPTURA);
  });

  it("no sobra ninguna en la carpeta y entre todas pesan poco", () => {
    const enDisco = readdirSync(CARPETA).sort();
    expect(enDisco).toEqual(archivos.map((a) => a.archivo).sort());
    const total = enDisco.reduce((s, f) => s + statSync(path.join(CARPETA, f)).size, 0);
    expect(total).toBeLessThanOrEqual(PESO_MAXIMO_CAPTURAS);
  });

  it("cada una tiene su texto alternativo, su pie y una ruta en la web", () => {
    expect(new Set(CAPTURAS_PORTADA.map((c) => c.id)).size).toBe(CAPTURAS_PORTADA.length);
    for (const c of CAPTURAS_PORTADA) {
      expect(c.alt.length, c.id).toBeGreaterThan(20);
      expect(c.pie.length, c.id).toBeGreaterThan(5);
      expect(rutaCaptura(c.id, "oscuro")).toBe(`/portada/${c.id}-oscuro.webp`);
    }
  });
});
