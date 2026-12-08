import { describe, expect, it } from "vitest";
import { LARGO_NOMBRE_FASE, partirTextoFase } from "@/lib/nombre-fase";

describe("partirTextoFase", () => {
  it("deja solo la fase de una anotación del planificador", () => {
    expect(partirTextoFase("Fructificación: Fructificación de gírgola (Pleurotus) (programado)")).toEqual({
      nombre: "Fructificación",
      nota: "Perfil «Fructificación de gírgola (Pleurotus)», programado",
    });
  });

  it("separa la razón de no haber cambiado las consignas", () => {
    const r = partirTextoFase(
      "Fructificación: Fructificación de gírgola (Pleurotus) (programado, sin cambiar las consignas: en la caja manda «Shiitake de demostración»)",
    );
    expect(r.nombre).toBe("Fructificación");
    expect(r.nota).toBe(
      "Perfil «Fructificación de gírgola (Pleurotus)», programado, sin cambiar las consignas: en la caja manda «Shiitake de demostración»",
    );
  });

  it("conserva la vuelta", () => {
    expect(partirTextoFase("Fructificación, 2.ª vuelta: Gírgola (programado)").nombre).toBe("Fructificación, 2.ª vuelta");
  });

  it("sin fase de receta, el nombre es el perfil", () => {
    expect(partirTextoFase("Gírgola otoño (programado)")).toEqual({ nombre: "Gírgola otoño", nota: "Programado" });
  });

  it("un texto libre corto se queda igual, sin la puntuación final", () => {
    expect(partirTextoFase("  Pasa a fructificación. ")).toEqual({ nombre: "Pasa a fructificación", nota: null });
    expect(partirTextoFase("Inducción: frío")).toEqual({ nombre: "Inducción: frío", nota: null });
  });

  it("un texto libre largo se recorta y va entero a la nota", () => {
    const largo = "Pasa a fructificación porque los primordios ya asoman por los cortes de la bolsa";
    const r = partirTextoFase(largo);
    expect(r.nombre.length).toBeLessThanOrEqual(LARGO_NOMBRE_FASE);
    expect(r.nombre.endsWith("…")).toBe(true);
    expect(r.nota).toBe(largo);
  });

  it("vacío", () => {
    expect(partirTextoFase("  ")).toEqual({ nombre: "Fase", nota: null });
    expect(partirTextoFase("", "otra fase").nombre).toBe("otra fase");
  });
});
