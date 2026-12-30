// El tiempo dentro y fuera de un rango (src/lib/tiempo-en-rango.ts, puro): horas, acumulado, huecos,
// resúmenes por hora y episodios.

import { describe, expect, it } from "vitest";
import { HUECO_EPISODIO_S, episodiosFuera, juntarTiempos, tiempoEnRango, unirEpisodios, type MuestraEnTiempo } from "@/lib/tiempo-en-rango";

const H = 3_600;
const minutos = (desde_min: number, n: number, valor: number): MuestraEnTiempo[] =>
  Array.from({ length: n }, (_, i) => ({ desde_s: (desde_min + i) * 60, hasta_s: (desde_min + i + 1) * 60, valor, dura_s: 60 }));
const CRITICO = { min: 10, max: 30 };

describe("tiempo en rango", () => {
  it("dos horas a 3 °C por encima dan 2 h y 6 °C·h", () => {
    const t = tiempoEnRango([...minutos(0, 60, 25), ...minutos(60, 120, 33)], CRITICO, 3 * H);
    expect(t.encima.s).toBe(2 * H);
    expect(t.encima.acumulado).toBeCloseTo(6, 9);
    expect(t.debajo).toEqual({ s: 0, acumulado: 0 });
    expect(t).toMatchObject({ dentro_s: H, sin_datos_s: 0, minimo: 25, maximo: 33, aproximado: false });
  });

  it("los dos lados van por separado, y el borde está dentro", () => {
    const t = tiempoEnRango([...minutos(0, 30, 8), ...minutos(30, 30, 10), ...minutos(60, 60, 30), ...minutos(120, 60, 31)], CRITICO, 3 * H);
    expect(t.debajo).toEqual({ s: 1_800, acumulado: expect.closeTo(1, 9) });
    expect(t.encima).toEqual({ s: H, acumulado: expect.closeTo(1, 9) });
    expect(t.dentro_s).toBe(1.5 * H);
  });

  it("lo que falta es «sin datos», nunca tiempo bueno", () => {
    const t = tiempoEnRango(minutos(0, 60, 25), CRITICO, 5 * H);
    expect(t).toMatchObject({ dentro_s: H, sin_datos_s: 4 * H, total_s: 5 * H });
    expect(tiempoEnRango([], CRITICO, H)).toMatchObject({ dentro_s: 0, sin_datos_s: H, minimo: null, maximo: null });
  });

  it("un límite por un solo lado no cuenta el otro", () => {
    expect(tiempoEnRango(minutos(0, 60, -50), { min: null, max: 30 }, H)).toMatchObject({ dentro_s: H, debajo: { s: 0, acumulado: 0 } });
  });

  it("un resumen por hora: exacto si cae entero a un lado, repartido si el límite queda en medio", () => {
    const fuera = tiempoEnRango([{ valor: 33, min: 31, max: 36, dura_s: H }], CRITICO, H);
    expect(fuera.encima).toEqual({ s: H, acumulado: expect.closeTo(3, 9) });
    expect(fuera.aproximado).toBe(true);
    // De 28 a 32 con media 30: la mitad del rato por encima, 1 °C de media en ella.
    const mitad = tiempoEnRango([{ valor: 30, min: 28, max: 32, dura_s: H }], CRITICO, H);
    expect(mitad.encima.s).toBeCloseTo(H / 2, 6);
    expect(mitad.encima.acumulado).toBeCloseTo(0.5, 6);
    expect(mitad.dentro_s).toBeCloseTo(H / 2, 6);
    // Un pico breve en una hora buena no la cuenta entera.
    const pico = tiempoEnRango([{ valor: 25, min: 24, max: 32, dura_s: H }], CRITICO, H);
    expect(pico.encima.s).toBeGreaterThan(0);
    expect(pico.encima.s).toBeLessThan(H / 4);
  });

  it("juntar suma periodos con límites distintos", () => {
    const a = tiempoEnRango(minutos(0, 60, 33), CRITICO, H);
    const b = tiempoEnRango(minutos(0, 60, 33), { min: null, max: 32 }, 2 * H);
    expect(juntarTiempos([a, b])).toMatchObject({ total_s: 3 * H, encima: { s: 2 * H, acumulado: expect.closeTo(4, 9) }, sin_datos_s: H });
    expect(juntarTiempos([])).toBeNull();
  });
});

describe("episodios", () => {
  it("un rato seguido es un episodio, con su peor valor; una vuelta breve no lo parte, una larga sí", () => {
    const breve = HUECO_EPISODIO_S / 60;
    const e = episodiosFuera([...minutos(0, 30, 31), ...minutos(30, breve, 29), ...minutos(30 + breve, 30, 34), ...minutos(200, 10, 31)], CRITICO);
    expect(e).toHaveLength(2);
    expect(e[0]).toMatchObject({ lado: "encima", desde_s: 0, hasta_s: (60 + breve) * 60, fuera_s: H, peor: 34, limite: 30, aproximado: false });
    expect(e[0].acumulado).toBeCloseTo(0.5 * 1 + 0.5 * 4, 9);
    expect(e[1].desde_s).toBe(200 * 60);
  });

  it("por debajo y por encima son episodios distintos", () => {
    const e = episodiosFuera([...minutos(0, 5, 31), ...minutos(5, 5, 8)], CRITICO);
    expect(e.map((x) => [x.lado, x.peor])).toEqual([["encima", 31], ["debajo", 8]]);
  });

  it("unir no cambia los que recibe", () => {
    const [a] = episodiosFuera(minutos(0, 10, 31), CRITICO);
    const [b] = episodiosFuera(minutos(10, 10, 33), CRITICO);
    const copia = { ...a };
    expect(unirEpisodios([b, a])).toEqual([expect.objectContaining({ desde_s: 0, hasta_s: 1_200, fuera_s: 1_200, peor: 33 })]);
    expect(a).toEqual(copia);
  });
});
