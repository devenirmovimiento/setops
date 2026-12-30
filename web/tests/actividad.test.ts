import { describe, expect, it } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { Grafica, type ActuadorFranja } from "@/app/componentes/grafica";
import type { PuntoHistorico } from "@/lib/historico";
import { porcentajeActividad, resumenActividad, tramosActividad } from "@/lib/grafica";

const serie = (cubo: number, fs: (number | null)[], t0 = 1_000_000) => fs.map((f, i) => ({ t: t0 + i * cubo, f }));

describe("tramosActividad", () => {
  it("junta cubos seguidos con la misma fracción y salta los apagados y sin dato", () => {
    const tr = tramosActividad(serie(60, [0, 1, 1, 0.5, 0.52, 0, null, 1]), 60);
    expect(tr).toEqual([
      { desde: 1_000_060, hasta: 1_000_180, fraccion: 1 },
      { desde: 1_000_180, hasta: 1_000_300, fraccion: 0.5 },
      { desde: 1_000_420, hasta: 1_000_480, fraccion: 1 },
    ]);
  });

  it("no junta cubos separados por un hueco y no deja desaparecer fracciones pequeñas", () => {
    const puntos = [
      { t: 0, f: 1 },
      { t: 600, f: 1 },
      { t: 1200, f: 0.01 },
    ];
    expect(tramosActividad(puntos, 300)).toEqual([
      { desde: 0, hasta: 300, fraccion: 1 },
      { desde: 600, hasta: 900, fraccion: 1 },
      { desde: 1200, hasta: 1500, fraccion: 0.1 },
    ]);
  });

  it("sin datos (filas antiguas) no hay tramos", () => {
    expect(tramosActividad(serie(60, [null, null]), 60)).toEqual([]);
    expect(tramosActividad([], 60)).toEqual([]);
  });
});

describe("resumenActividad", () => {
  it("calcula el porcentaje sobre el tiempo con datos y cuenta ciclos por minuto", () => {
    const r = resumenActividad(serie(60, [0, 1, 0.5, 0, null, 1, 0, 0.2, 0, 0]), 60);
    // 2,7 encendido sobre 9 cubos con dato.
    expect(r.fraccion).toBeCloseTo(0.3);
    expect(r.ciclos).toBe(3);
  });

  it("un hueco en el histórico empieza un ciclo nuevo", () => {
    const puntos = [
      { t: 0, f: 1 },
      { t: 60, f: 1 },
      { t: 600, f: 1 },
    ];
    expect(resumenActividad(puntos, 60)).toEqual({ fraccion: 1, ciclos: 2 });
  });

  it("con cubos de más de un minuto no cuenta ciclos", () => {
    expect(resumenActividad(serie(600, [0.1, 0.3]), 600)).toEqual({ fraccion: expect.closeTo(0.2) as number, ciclos: null });
  });

  it("sin datos devuelve null", () => {
    expect(resumenActividad(serie(60, [null, null]), 60)).toEqual({ fraccion: null, ciclos: null });
    expect(resumenActividad([], 60)).toEqual({ fraccion: null, ciclos: null });
  });
});

describe("porcentajeActividad", () => {
  it("redondea y distingue los extremos", () => {
    expect(porcentajeActividad(0)).toBe("0 %");
    expect(porcentajeActividad(0.004)).toBe("menos del 1 %");
    expect(porcentajeActividad(0.07)).toBe("7 %");
    expect(porcentajeActividad(0.996)).toBe("más del 99 %");
    expect(porcentajeActividad(1)).toBe("100 %");
  });
});

describe("Grafica con franjas de actividad", () => {
  const VENTILADOR: ActuadorFranja = { campo: "ventilador_on", nombre: "Ventilador", verbo: "ha ventilado" };
  const punto = (t: number, ventilador_on: number | null): PuntoHistorico => ({
    t,
    temperatura_c: 20,
    humedad_pct: 90,
    co2_ppm: 700,
    sustrato_c: null,
    luz_lux: null,
    suelo_1_pct: null,
    suelo_2_pct: null,
    ph: null,
    ec_us_cm: null, temperatura_2_c: null, humedad_2_pct: null,
    hr_objetivo_pct: 90,
    hr_banda_pct: 3,
    co2_maximo_ppm: 800,
    t_objetivo_c: 20,
    t_banda_c: 1,
    atomizador_a_on: null,
    atomizador_b_on: null,
    ventilador_on,
    calentador_on: null,
  });
  const html = (puntos: PuntoHistorico[]) =>
    renderToStaticMarkup(
      createElement(Grafica, {
        titulo: "CO₂",
        unidad: "ppm",
        decimales: 0,
        minimoRango: 200,
        campo: "co2_ppm",
        consigna: { tipo: "maximo", maximo: "co2_maximo_ppm" },
        tono: "co2",
        puntos,
        desde_s: 0,
        hasta_s: 600,
        cubo_s: 60,
        zona: "Europe/Madrid",
        actuadores: [VENTILADOR],
      }),
    );

  it("con el histórico vacío o con filas antiguas no dibuja franja", () => {
    for (const puntos of [[], [punto(0, null), punto(60, null)]]) {
      const salida = html(puntos);
      expect(salida).not.toContain("franja-actividad");
      expect(salida).not.toContain("resumen-actividad");
    }
  });

  it("dibuja la franja con su alternativa en texto", () => {
    const salida = html([punto(0, 0), punto(60, 1), punto(120, 0.5), punto(180, 0)]);
    expect(salida).toContain("data-franja-actividad=");
    expect(salida).toContain("Ventilador: ha ventilado el 38 % del tiempo; 1 ciclo");
    expect(salida).toMatch(/aria-label="[^"]*Actividad: Ventilador: ha ventilado el 38 %/);
  });
});
