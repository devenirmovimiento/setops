// Cuándo un gesto con el dedo es deslizar para pasar de subsección (src/lib/deslizar.ts).

import { describe, expect, it } from "vitest";
import { DESLIZAR_BORDE_PX, DESLIZAR_MAX_MS, direccionDeslizar } from "@/lib/deslizar";

const ANCHO = 390;
const gesto = (x0: number, y0: number, x1: number, y1: number, ms = 200, ancho = ANCHO) =>
  direccionDeslizar({ x: x0, y: y0, t: 1000 }, { x: x1, y: y1, t: 1000 + ms }, ancho);

describe("direccionDeslizar", () => {
  it("hacia la izquierda es la siguiente; hacia la derecha, la anterior", () => {
    expect(gesto(300, 400, 120, 410)).toBe("siguiente");
    expect(gesto(100, 400, 280, 390)).toBe("anterior");
  });

  it("un toque o un gesto corto no cuentan", () => {
    expect(gesto(200, 400, 200, 400)).toBeNull();
    expect(gesto(200, 400, 150, 400)).toBeNull();
  });

  it("desplazar la página (sobre todo en vertical) no cuenta", () => {
    expect(gesto(300, 600, 200, 200)).toBeNull();
    // En diagonal, con lo horizontal menos del doble de lo vertical.
    expect(gesto(300, 400, 150, 320)).toBeNull();
  });

  it("lento ya es arrastrar o leer con el dedo", () => {
    expect(gesto(300, 400, 100, 400, DESLIZAR_MAX_MS + 1)).toBeNull();
    expect(gesto(300, 400, 100, 400, DESLIZAR_MAX_MS)).toBe("siguiente");
  });

  it("desde el borde de la pantalla es el gesto del navegador (volver atrás)", () => {
    expect(gesto(DESLIZAR_BORDE_PX - 1, 400, 250, 400)).toBeNull();
    expect(gesto(ANCHO - DESLIZAR_BORDE_PX + 1, 400, 100, 400)).toBeNull();
  });

  it("en una pantalla ancha hace falta recorrer más", () => {
    // En una tablet de 1024 px, el mínimo es el 18 % del ancho (unos 184 px).
    expect(gesto(600, 400, 450, 400, 200, 1024)).toBeNull();
    expect(gesto(600, 400, 380, 400, 200, 1024)).toBe("siguiente");
  });
});
