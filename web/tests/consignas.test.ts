import { describe, expect, it } from "vitest";
import { CONSIGNAS_DE_FABRICA, combinarYValidar } from "@/lib/api-estacion/consignas";

describe("combinarYValidar", () => {
  it("combina un cambio parcial y conserva el resto", () => {
    const r = combinarYValidar(CONSIGNAS_DE_FABRICA, { humedad: { objetivo_pct: 92 }, renovacion: { periodo_s: 600 } });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.consignas.humedad).toEqual({ objetivo_pct: 92, banda_pct: 5, rafaga_s: 120, reposo_s: 0, regular: true, maxima_pct: null, vpd_objetivo_kpa: null, modo: "humedad" });
    expect(r.consignas.renovacion).toEqual({ periodo_s: 600, duracion_s: 60, regular: true });
    expect(r.consignas.co2).toEqual(CONSIGNAS_DE_FABRICA.co2);
  });

  it("no modifica las consignas de entrada", () => {
    combinarYValidar(CONSIGNAS_DE_FABRICA, { humedad: { objetivo_pct: 70 } });
    expect(CONSIGNAS_DE_FABRICA.humedad.objetivo_pct).toBe(90);
  });

  it("rechaza el ejemplo de docs/api.md con los dos detalles", () => {
    const r = combinarYValidar(CONSIGNAS_DE_FABRICA, {
      humedad: { objetivo_pct: 97, banda_pct: 4 },
      tiempos_maximos: { calentador_s: 3600 },
    });
    expect(r).toEqual({
      ok: false,
      detalles: [
        { campo: "tiempos_maximos.calentador_s", motivo: "debe estar entre 60 y 1800" },
        { campo: "humedad", motivo: "objetivo_pct + banda_pct debe ser como mucho 99 (es 101)" },
      ],
    });
  });

  it("redondea al paso y rechaza enteros con decimales", () => {
    const r = combinarYValidar(CONSIGNAS_DE_FABRICA, { temperatura: { objetivo_c: 20.04 }, humedad: { banda_pct: 4.3 } });
    expect(r.ok && r.consignas.temperatura.objetivo_c).toBe(20);
    expect(r.ok && r.consignas.humedad.banda_pct).toBe(4.5);
    const e = combinarYValidar(CONSIGNAS_DE_FABRICA, { co2: { maximo_ppm: 800.5 } });
    expect(e).toEqual({ ok: false, detalles: [{ campo: "co2.maximo_ppm", motivo: "debe ser un entero" }] });
  });

  it("marca los campos desconocidos para que una errata no pase", () => {
    const r = combinarYValidar(CONSIGNAS_DE_FABRICA, { humedad: { objetivo: 90 }, luz: {} });
    expect(r).toEqual({
      ok: false,
      detalles: [
        { campo: "humedad.objetivo", motivo: "campo desconocido" },
        { campo: "luz", motivo: "campo desconocido" },
      ],
    });
  });

  it("aplica las reglas entre campos", () => {
    const r = combinarYValidar(CONSIGNAS_DE_FABRICA, {
      renovacion: { duracion_s: 600, periodo_s: 300 },
      tiempos_maximos: { ventilador_s: 100 },
    });
    expect(r.ok).toBe(false);
    if (r.ok) return;
    expect(r.detalles.map((d) => d.campo)).toEqual(["renovacion", "renovacion.duracion_s"]);
  });
});
