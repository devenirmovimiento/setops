// VPD, punto de rocío y humedad absoluta (src/lib/psicrometria.ts), la tarjeta de estado
// con esas medidas y el aviso de condensación.

import { describe, expect, it } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import {
  humedadAbsoluta_g_m3,
  presionSaturacion_kPa,
  puntoRocio_c,
  riesgoCondensacion,
  serieVpd,
  vpd_kPa,
} from "@/lib/psicrometria";
import { MedidasDerivadas, TarjetaEstado } from "@/app/componentes/tarjeta-estado";
import type { EstadoEstacion } from "@/lib/api-estacion/tipos";
import { avisosDe, type EstadoVivo } from "@/lib/recolector";

const cerca = (v: number | null, esperado: number, tolerancia = 0.05) => {
  expect(v).not.toBeNull();
  expect(Math.abs((v as number) - esperado)).toBeLessThanOrEqual(tolerancia);
};

describe("psicrometría", () => {
  it("20 °C y 50 %: VPD ≈ 1,17 kPa y rocío ≈ 9,3 °C", () => {
    cerca(vpd_kPa(20, 50), 1.17);
    cerca(puntoRocio_c(20, 50), 9.3);
  });

  it("21 °C y 90 %: VPD ≈ 0,25 kPa y rocío ≈ 19,3 °C", () => {
    cerca(vpd_kPa(21, 90), 0.25);
    cerca(puntoRocio_c(21, 90), 19.3);
  });

  it("presión de saturación y humedad absoluta con valores de tabla", () => {
    cerca(presionSaturacion_kPa(20), 2.338, 0.005);
    cerca(presionSaturacion_kPa(0), 0.611, 0.001);
    cerca(humedadAbsoluta_g_m3(20, 100), 17.3, 0.1);
    cerca(humedadAbsoluta_g_m3(20, 50), 8.65, 0.1);
  });

  it("a saturación el VPD es 0 y el rocío es la temperatura", () => {
    expect(vpd_kPa(18, 100)).toBe(0);
    cerca(puntoRocio_c(18, 100), 18, 1e-9);
  });

  it("sin un dato, o con uno imposible, devuelve null", () => {
    for (const [t, hr] of [
      [null, 50],
      [20, null],
      [undefined, undefined],
      [Number.NaN, 50],
      [20, 120],
      [20, -1],
    ] as const) {
      expect(vpd_kPa(t, hr)).toBeNull();
      expect(puntoRocio_c(t, hr)).toBeNull();
      expect(humedadAbsoluta_g_m3(t, hr)).toBeNull();
    }
    expect(presionSaturacion_kPa(null)).toBeNull();
    // Con 0 % no hay punto de rocío, pero sí VPD.
    expect(puntoRocio_c(20, 0)).toBeNull();
    cerca(vpd_kPa(20, 0), 2.338, 0.005);
  });

  it("la serie de VPD deja huecos donde falta un dato", () => {
    const serie = serieVpd([
      { t: 0, temperatura_c: 20, humedad_pct: 50 },
      { t: 60, temperatura_c: null, humedad_pct: 50 },
    ]);
    expect(serie[0].t).toBe(0);
    cerca(serie[0].v, 1.17);
    expect(serie[1]).toEqual({ t: 60, v: null });
  });

  it("hay riesgo de condensación con el rocío a menos de 1 °C de la temperatura", () => {
    expect(riesgoCondensacion(20, 95)).toBe(true); // rocío ≈ 19,2 °C
    expect(riesgoCondensacion(21, 90)).toBe(false); // rocío ≈ 19,3 °C
    expect(riesgoCondensacion(null, 99)).toBe(false);
    expect(riesgoCondensacion(20, null)).toBe(false);
  });
});

function estado(temperatura_c: number | null, humedad_pct: number | null): EstadoEstacion {
  return {
    nombre: "caja1",
    uptime_s: 120,
    wifi_rssi_dbm: -60,
    fallos: [],
    sensores: {},
    actuadores: {},
    control: { temperatura_c, humedad_pct, co2_ppm: 800 },
  } as unknown as EstadoEstacion;
}

describe("tarjeta de estado", () => {
  const medida = (html: string, nombre: string) =>
    // El «?» de la ayuda va dentro del <dt>, detrás del nombre.
    new RegExp(`<dt>${nombre}(?:<span class="termino-ayuda"[\\s\\S]*?</span></span>)?</dt><dd>([^<]*)<small> ([^<]*)</small>`).exec(html)?.slice(1);

  it("muestra el VPD con dos decimales y el punto de rocío con uno, aparte de las tres principales", () => {
    const html = renderToStaticMarkup(createElement(TarjetaEstado, { estado: estado(20, 50) }));
    expect(medida(html, "VPD")).toEqual(["1,17", "kPa"]);
    expect(medida(html, "Punto de rocío")).toEqual(["9,3", "°C"]);
    const principales = /<dl[^>]*data-medidas[^>]*>([\s\S]*?)<\/dl>/.exec(html)?.[1] ?? "";
    expect(principales).not.toContain("VPD");
    // La pieza suelta de las derivadas da lo mismo y nada más.
    const derivadas = renderToStaticMarkup(createElement(MedidasDerivadas, { control: estado(20, 50).control }));
    expect(medida(derivadas, "VPD")).toEqual(["1,17", "kPa"]);
    expect(derivadas).not.toContain("Humedad");
  });

  it("con la temperatura o la humedad a null pone la raya y no rompe", () => {
    for (const [t, hr] of [
      [null, 90],
      [20, null],
      [null, null],
    ] as const) {
      const html = renderToStaticMarkup(createElement(TarjetaEstado, { estado: estado(t, hr) }));
      expect(medida(html, "VPD")?.[0]).toBe("—");
      expect(medida(html, "Punto de rocío")?.[0]).toBe("—");
      expect(html).not.toContain("NaN");
    }
  });
});

describe("aviso de condensación", () => {
  const vivo = (t: number | null, hr: number | null): EstadoVivo => ({
    estacionId: 1,
    estado: estado(t, hr),
    consignas: null,
    ultimaRespuesta: 1_000,
    consignasLeidas: null,
    ultimoIntento: 1_000,
    error: null,
  });

  it("avisa (sin ser grave) cuando el aire está casi saturado", () => {
    const avisos = avisosDe(vivo(20, 96), 2_000);
    expect(avisos).toEqual([
      { tipo: "condensacion", clave: "condensacion", mensaje: "Riesgo de condensación: el aire está casi saturado" },
    ]);
  });

  it("no avisa con margen suficiente ni sin datos", () => {
    expect(avisosDe(vivo(21, 90), 2_000)).toEqual([]);
    expect(avisosDe(vivo(null, 99), 2_000)).toEqual([]);
  });

  it("con la estación desconectada no avisa por datos viejos", () => {
    const avisos = avisosDe(vivo(20, 99), 10 * 60_000);
    expect(avisos.map((a) => a.tipo)).toEqual(["desconectada"]);
  });
});
