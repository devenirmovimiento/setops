// Anotar en un toque desde la tarjeta de un cultivo del panel (src/lib/anotar-un-toque.ts):
// qué anotación sale de una foto, un peso y una línea, sin elegir el tipo.

import { describe, expect, it } from "vitest";
import { MENSAJE_VACIA, TEXTO_SOLO_FOTO, anotacionUnToque } from "@/lib/anotar-un-toque";

describe("anotación en un toque", () => {
  it("con peso es una cosecha, y el texto es su comentario (puede ir vacío)", () => {
    expect(anotacionUnToque({ peso: "315,5", texto: "  Racimos grandes ", fotos: 1 })).toEqual({ ok: true, tipo: "cosecha", texto: "Racimos grandes" });
    expect(anotacionUnToque({ peso: "120", texto: "", fotos: 0 })).toEqual({ ok: true, tipo: "cosecha", texto: "" });
  });

  it("sin peso es una nota con su línea", () => {
    expect(anotacionUnToque({ peso: "  ", texto: "Primordios", fotos: 0 })).toEqual({ ok: true, tipo: "nota", texto: "Primordios" });
    expect(anotacionUnToque({ peso: "", texto: "Primordios", fotos: 2 })).toEqual({ ok: true, tipo: "nota", texto: "Primordios" });
  });

  it("solo con la foto, una nota «Foto»", () => {
    expect(anotacionUnToque({ peso: "", texto: " ", fotos: 1 })).toEqual({ ok: true, tipo: "nota", texto: TEXTO_SOLO_FOTO });
  });

  it("sin nada, no hay qué anotar", () => {
    expect(anotacionUnToque({ peso: "", texto: "", fotos: 0 })).toEqual({ ok: false, mensaje: MENSAJE_VACIA });
  });
});
