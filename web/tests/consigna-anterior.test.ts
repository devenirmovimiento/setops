// El tiempo en consigna de «Histórico» frente al periodo anterior de la misma duración
// (src/lib/consigna-anterior.ts, `diferenciaConsigna` de src/lib/medida.ts y `MedidaPeriodo`):
// el texto de la diferencia, que sin datos anteriores o con la retención no sale nada y que
// el refresco de cada 5 s no vuelve a consultar el periodo anterior.

import type { DatabaseSync } from "node:sqlite";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { GrupoMedidas, MedidaPeriodo } from "@/app/componentes/medida";
import { CacheConsignaAnterior, NOMBRE_PERIODO_ANTERIOR, consignaPeriodo } from "@/lib/consigna-anterior";
import { abrirBaseDeDatos } from "@/lib/db";
import { RANGOS_HISTORICO } from "@/lib/historico";
import { aplicarRetencion } from "@/lib/mantenimiento-historico";
import { diferenciaConsigna, textoDiferenciaConsigna } from "@/lib/medida";

const AHORA = Date.UTC(2026, 11, 3, 12, 0, 0) / 1000;
const HORA = 3600;
const DIA = 86_400;
const CONSIGNAS = { hr_objetivo_pct: 90, hr_banda_pct: 5, co2_maximo_ppm: 800, t_objetivo_c: 21, t_banda_c: 1.5 };

describe("texto de la diferencia", () => {
  it("dice los puntos de diferencia con las cifras redondeadas como se ven", () => {
    expect(diferenciaConsigna(98, 95)).toEqual({ sentido: "sube", puntos: 3 });
    expect(diferenciaConsigna(80.4, 82.6)).toEqual({ sentido: "baja", puntos: 3 });
    // 97,6 y 98,4 se ven los dos como «98 %»: igual, no «1 punto menos».
    expect(diferenciaConsigna(97.6, 98.4)).toEqual({ sentido: "igual", puntos: 0 });
  });

  it("sin uno de los dos no hay diferencia", () => {
    expect(diferenciaConsigna(98, null)).toBeNull();
    expect(diferenciaConsigna(null, 98)).toBeNull();
    expect(diferenciaConsigna(98, undefined)).toBeNull();
    expect(diferenciaConsigna(Number.NaN, 98)).toBeNull();
  });

  it("en palabras, con el nombre del periodo anterior", () => {
    expect(textoDiferenciaConsigna({ sentido: "sube", puntos: 3 }, "las 24 h anteriores")).toBe("3 puntos más que las 24 h anteriores");
    expect(textoDiferenciaConsigna({ sentido: "baja", puntos: 1 }, "los 7 días anteriores")).toBe("1 punto menos que los 7 días anteriores");
    expect(textoDiferenciaConsigna({ sentido: "igual", puntos: 0 }, "los 30 días anteriores")).toBe("igual que los 30 días anteriores");
  });

  it("cada periodo del histórico tiene nombre para el anterior", () => {
    expect(Object.keys(NOMBRE_PERIODO_ANTERIOR).sort()).toEqual(Object.keys(RANGOS_HISTORICO).sort());
  });
});

describe("MedidaPeriodo con el periodo anterior", () => {
  const pintar = (props: Partial<Parameters<typeof MedidaPeriodo>[0]>) =>
    renderToStaticMarkup(
      createElement(
        GrupoMedidas,
        null,
        createElement(MedidaPeriodo, {
          magnitud: "humedad",
          titulo: "Humedad",
          unidad: "%",
          decimales: 1,
          enConsignaPct: 98,
          media: 90,
          minimo: 85,
          maximo: 95,
          ...props,
        }),
      ),
    );
  const texto = (html: string) => html.replace(/<[^>]+>/g, "");

  it("debajo de la cifra, con forma y texto", () => {
    const html = pintar({ anteriorPct: 95, periodoAnterior: "las 24 h anteriores" });
    expect(html).toContain('data-cambio-consigna="sube"');
    expect(texto(html)).toContain("▲ 3 puntos más que las 24 h anteriores");
    expect(texto(pintar({ anteriorPct: 99.6, periodoAnterior: "los 7 días anteriores" }))).toContain(
      "▼ 2 puntos menos que los 7 días anteriores",
    );
    expect(texto(pintar({ anteriorPct: 98.2, periodoAnterior: "los 30 días anteriores" }))).toContain(
      "= igual que los 30 días anteriores",
    );
  });

  it("sin datos anteriores, sin periodo anterior o recortado, no sale nada", () => {
    for (const props of [
      { anteriorPct: null, periodoAnterior: "las 24 h anteriores" },
      { anteriorPct: 95 },
      { periodoAnterior: "las 24 h anteriores" },
      { anteriorPct: 95, periodoAnterior: "las 24 h anteriores", recortado: true },
      { anteriorPct: 95, periodoAnterior: "las 24 h anteriores", enConsignaPct: null },
    ]) {
      const html = pintar(props);
      expect(html).not.toContain("data-cambio-consigna");
      expect(texto(html)).not.toContain("anteriores");
    }
  });
});

describe("el periodo anterior en la base", () => {
  let db: DatabaseSync;
  beforeEach(() => {
    db = abrirBaseDeDatos(":memory:");
    db.prepare("INSERT INTO estaciones (mac, nombre, direccion, origen) VALUES ('AA:BB:CC:DD:EE:01', 'caja1', 'x', 'manual')").run();
  });
  afterEach(() => db.close());

  function sembrar(desde: number, hasta: number, humedad: (i: number) => number) {
    const ins = db.prepare(
      "INSERT INTO lecturas (estacion_id, ts, humedad_pct, temperatura_c, co2_ppm, hr_objetivo_pct, hr_banda_pct, co2_maximo_ppm, t_objetivo_c, t_banda_c) VALUES (1, ?, ?, 21, 600, ?, ?, ?, ?, ?)",
    );
    db.exec("BEGIN");
    for (let t = desde, i = 0; t < hasta; t += 60, i++) {
      ins.run(t, humedad(i), CONSIGNAS.hr_objetivo_pct, CONSIGNAS.hr_banda_pct, CONSIGNAS.co2_maximo_ppm, CONSIGNAS.t_objetivo_c, CONSIGNAS.t_banda_c);
    }
    db.exec("COMMIT");
  }

  it("da el tiempo en consigna de cada magnitud, y null sin lecturas", () => {
    sembrar(AHORA - 2 * HORA, AHORA, (i) => (i % 4 === 0 ? 80 : 90));
    expect(consignaPeriodo(1, AHORA - 2 * HORA, AHORA, db)).toEqual({ humedad: 75, temperatura: 100, co2: 100 });
    expect(consignaPeriodo(1, AHORA - 4 * HORA, AHORA - 2 * HORA, db)).toEqual({ humedad: null, temperatura: null, co2: null });
  });

  it("con el periodo recortado por la retención, null", async () => {
    sembrar(AHORA - 5 * DIA, AHORA, () => 90);
    await aplicarRetencion(3, { db, ahora: () => AHORA * 1000, pausa: () => Promise.resolve() });
    expect(consignaPeriodo(1, AHORA - 5 * DIA, AHORA - 4 * DIA, db)).toEqual({ humedad: null, temperatura: null, co2: null });
    expect(consignaPeriodo(1, AHORA - DIA, AHORA, db).humedad).toBe(100);
  });
});

describe("CacheConsignaAnterior", () => {
  const VALOR = { humedad: 90, temperatura: 80, co2: 100 };

  it("dentro del mismo cubo no vuelve a consultar; al pasar de cubo, sí", () => {
    const calcular = vi.fn(() => VALOR);
    const cache = new CacheConsignaAnterior(calcular);
    const desde = AHORA - DIA;
    // El refresco de cada 5 s durante el mismo minuto: una sola consulta.
    for (let s = 0; s < 60; s += 5) expect(cache.obtener(1, "24h", desde + s)).toBe(VALOR);
    expect(calcular).toHaveBeenCalledTimes(1);
    // El periodo anterior acaba donde empieza el de ahora y dura lo mismo.
    expect(calcular).toHaveBeenLastCalledWith(1, desde - DIA, desde, undefined);
    cache.obtener(1, "24h", desde + 60);
    expect(calcular).toHaveBeenCalledTimes(2);
    // En 30 días el cubo es de media hora.
    cache.obtener(1, "30d", desde);
    cache.obtener(1, "30d", desde + 29 * 60);
    expect(calcular).toHaveBeenCalledTimes(3);
  });

  it("cada estación y cada periodo por su lado, y olvidar los vuelve a pedir", () => {
    const calcular = vi.fn(() => VALOR);
    const cache = new CacheConsignaAnterior(calcular);
    cache.obtener(1, "24h", AHORA);
    cache.obtener(2, "24h", AHORA);
    cache.obtener(1, "7d", AHORA);
    expect(calcular).toHaveBeenCalledTimes(3);
    cache.olvidar(1);
    cache.obtener(1, "24h", AHORA);
    cache.obtener(2, "24h", AHORA);
    expect(calcular).toHaveBeenCalledTimes(4);
  });
});
