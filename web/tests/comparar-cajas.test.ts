// Comparar cajas en vivo (interfaz 4.5, /estaciones#comparar): qué cajas se eligen, la escala
// común de los indicadores de franja, la serie de la última hora y lo que pinta la comparación
// (una columna por caja, mismas escalas y una gráfica por magnitud con una línea por caja).

import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { ComparacionCajas, type CajaComparada } from "@/app/componentes/comparar-cajas";
import { comprobarEstado } from "@/lib/api-estacion/cliente";
import type { Consignas, EstadoEstacion } from "@/lib/api-estacion/tipos";
import { elegirCajas, enlaceCompararCajas, minutosConDato, serieUltimaHora } from "@/lib/comparar-cajas";
import type { PuntoHistorico } from "@/lib/historico";
import { escalaFranja, escalaFranjaComun, indicadorFranja } from "@/lib/medida";
import type { EstadoVivo } from "@/lib/recolector";
import { EstacionSimulada } from "../simulador/estacion-simulada";
import { soloAncha } from "./variante-ancha";

const AHORA_S = 1_780_000_020;
const ZONA = "Europe/Madrid";

const CONSIGNAS: Consignas = {
  humedad: { objetivo_pct: 90, banda_pct: 3 },
  co2: { maximo_ppm: 800 },
  temperatura: { objetivo_c: 20, banda_c: 1 },
  renovacion: { periodo_s: 900, duracion_s: 60 },
  tiempos_maximos: { atomizadores_s: 600, ventilador_s: 600, calentador_s: 600, pausa_s: 60 },
};
const OTRAS: Consignas = { ...CONSIGNAS, temperatura: { objetivo_c: 24, banda_c: 1 }, co2: { maximo_ppm: 1200 } };

function estado(humedad: number, co2: number, temperatura: number): EstadoEstacion {
  const sim = new EstacionSimulada({ nombre: "caja", aleatorio: () => 0.5 });
  sim.paso(10);
  const e = comprobarEstado(structuredClone(sim.estado()));
  return { ...e, control: { ...e.control, humedad_pct: humedad, co2_ppm: co2, temperatura_c: temperatura } };
}

function vivo(id: number, e: EstadoEstacion | null, consignas: Consignas | null): EstadoVivo {
  return {
    estacionId: id,
    estado: e,
    consignas,
    ultimaRespuesta: AHORA_S * 1000,
    consignasLeidas: AHORA_S * 1000,
    ultimoIntento: AHORA_S * 1000,
    error: null,
  };
}

/** Dos horas de lecturas por minuto, con la temperatura fija en `t`. */
function historico(t: number): PuntoHistorico[] {
  const puntos: PuntoHistorico[] = [];
  const fin = Math.floor(AHORA_S / 60) * 60;
  for (let i = 0; i < 120; i++) {
    puntos.push({
      t: fin - 119 * 60 + i * 60,
      humedad_pct: 88 + (i % 5),
      co2_ppm: 700 + i,
      sustrato_c: null,
      luz_lux: null,
      suelo_1_pct: null,
      suelo_2_pct: null,
      ph: null,
      ec_us_cm: null, temperatura_2_c: null, humedad_2_pct: null,
      temperatura_c: t,
      hr_objetivo_pct: null,
      hr_banda_pct: null,
      co2_maximo_ppm: null,
      t_objetivo_c: null,
      t_banda_c: null,
      atomizador_a_on: null,
      atomizador_b_on: null,
      ventilador_on: null,
      calentador_on: null,
    });
  }
  return puntos;
}

describe("qué cajas se comparan (elegirCajas)", () => {
  it("sin nada pedido, las primeras cuatro; con menos de dos estaciones, ninguna", () => {
    expect(elegirCajas(undefined, [3, 1, 7])).toEqual({ ids: [3, 1, 7], aviso: null, porDefecto: true });
    expect(elegirCajas(undefined, [1, 2, 3, 4, 5, 6]).ids).toEqual([1, 2, 3, 4]);
    expect(elegirCajas(undefined, [1]).ids).toEqual([]);
    expect(elegirCajas("1,2", [1]).ids).toEqual([]);
  });

  it("las pedidas, en el orden de la lista, con la coma o repetidas, y sin las que no existen", () => {
    expect(elegirCajas("5,2", [1, 2, 3, 4, 5])).toEqual({ ids: [2, 5], aviso: null, porDefecto: false });
    expect(elegirCajas(["4", "1", "9"], [1, 2, 3, 4, 5]).ids).toEqual([1, 4]);
  });

  it("con menos de dos válidas vuelve a las primeras, y con más de cuatro se queda con cuatro; lo dice", () => {
    const una = elegirCajas("2,abc,99", [1, 2, 3]);
    expect(una.ids).toEqual([1, 2, 3]);
    expect(una.aviso).toMatch(/al menos 2/);
    const muchas = elegirCajas("1,2,3,4,5", [1, 2, 3, 4, 5]);
    expect(muchas.ids).toEqual([1, 2, 3, 4]);
    expect(muchas.aviso).toMatch(/como mucho 4/);
  });

  it("el enlace lleva el parámetro y el ancla de la sección", () => {
    expect(enlaceCompararCajas([1, 3])).toBe("/estaciones?cajas=1,3#comparar");
  });
});

describe("escala común de la franja (src/lib/medida.ts)", () => {
  it("abarca las escalas de todas las cajas; sin consignas, ninguna", () => {
    const a = escalaFranja("temperatura", CONSIGNAS)!;
    const b = escalaFranja("temperatura", OTRAS)!;
    expect(escalaFranjaComun("temperatura", [CONSIGNAS, OTRAS, null])).toEqual({ min: a.min, max: b.max });
    expect(escalaFranjaComun("humedad", [null, undefined])).toBeNull();
  });

  it("la misma cifra cae en el mismo sitio en dos cajas con consignas distintas", () => {
    const comun = escalaFranjaComun("temperatura", [CONSIGNAS, OTRAS]);
    const enA = indicadorFranja("temperatura", "Temperatura", 22, "°C", 1, CONSIGNAS, comun)!;
    const enB = indicadorFranja("temperatura", "Temperatura", 22, "°C", 1, OTRAS, comun)!;
    expect(enA.valor).toBe(enB.valor);
    // Cada una con su banda: la de A acaba antes que la de B.
    expect(enA.hasta).toBeLessThan(enB.desde);
    // Sin escala común, cada una la suya: la misma cifra cae en sitios distintos.
    const soloA = indicadorFranja("temperatura", "Temperatura", 22, "°C", 1, CONSIGNAS)!;
    const soloB = indicadorFranja("temperatura", "Temperatura", 22, "°C", 1, OTRAS)!;
    expect(soloA.valor).not.toBe(soloB.valor);
  });
});

describe("la última hora", () => {
  it("se queda con los minutos de la hora, en orden, y con el valor de la magnitud", () => {
    const serie = serieUltimaHora(historico(20), "temperatura", AHORA_S - 3600, AHORA_S);
    // De hace una hora justa a ahora, los dos incluidos.
    expect(serie.length).toBe(61);
    expect(serie.every((p) => p.v === 20)).toBe(true);
    expect(serie[0].t).toBeGreaterThanOrEqual(AHORA_S - 3600);
    expect(minutosConDato([serie, [{ t: 1, v: null }]])).toEqual(serie.map((p) => p.t));
  });
});

describe("ComparacionCajas", () => {
  const cajas: CajaComparada[] = [
    { estacion: { id: 1, nombre: "caja1" }, conexion: "conectada", vivo: vivo(1, estado(90, 700, 20), CONSIGNAS), historico: historico(20) },
    { estacion: { id: 2, nombre: "caja2" }, conexion: "conectada", vivo: vivo(2, estado(85, 900, 24), OTRAS), historico: historico(24) },
    { estacion: { id: 3, nombre: "caja3" }, conexion: "desconectada", vivo: vivo(3, null, null), historico: null },
  ];
  const pintar = (todas = cajas.map((c) => c.estacion), columnas?: boolean) =>
    renderToStaticMarkup(
      createElement(ComparacionCajas, {
        cajas,
        todas,
        eleccion: { ids: cajas.map((c) => c.estacion.id), aviso: null, porDefecto: true },
        hasta_s: AHORA_S,
        zona: ZONA,
        ...(columnas === undefined ? {} : { columnas }),
      }),
    );

  it("una columna por caja con sus medidas, sus salidas y su consigna, y la que no contesta lo dice", () => {
    const html = pintar();
    expect(html).toContain('data-cajas="3"');
    expect(html.match(/data-caja-comparada=/g)).toHaveLength(3);
    expect(html.match(/data-medidas/g)).toHaveLength(2);
    expect(html.match(/data-actuadores/g)).toHaveLength(2);
    expect(html).toContain("objetivo 20 ± 1 °C");
    expect(html).toContain("objetivo 24 ± 1 °C");
    expect(html).toContain("data-sin-estado");
    expect(html).toContain("/estaciones/2/configuracion#consignas");
  });

  it("las franjas de las cajas comparten escala: la misma temperatura, en el mismo sitio", () => {
    const comun = escalaFranjaComun("temperatura", [CONSIGNAS, OTRAS]);
    const esperado = indicadorFranja("temperatura", "Temperatura", 20, "°C", 1, CONSIGNAS, comun)!;
    expect(pintar()).toContain(`--valor:${esperado.valor}`);
  });

  it("una gráfica por magnitud con una línea por caja con datos, en un mismo eje, y su tabla", () => {
    const html = pintar();
    for (const m of ["humedad", "co2", "temperatura"]) expect(html).toContain(`data-grafica-cajas="${m}"`);
    const temperatura = soloAncha(html.slice(html.indexOf('data-grafica-cajas="temperatura"')));
    expect(temperatura.match(/<path[^>]*data-trazo=/g)?.length).toBe(2);
    expect(temperatura).toContain("Línea continua: caja1");
    expect(temperatura).toContain("caja3 (línea punteada): sin datos en la última hora.");
    expect(temperatura).toContain("Ver los datos en una tabla (cada minuto)");
  });

  it("con columnas={false}, ni medidas ni salidas: una fila por caja con sus tres franjas en la escala común, y las gráficas", () => {
    const html = pintar(undefined, false);
    expect(html).not.toContain("data-caja-comparada");
    expect(html).not.toContain("data-medidas");
    expect(html).not.toContain("data-actuadores");
    expect(html).not.toContain("objetivo 20 ± 1 °C");
    expect(html.match(/data-franjas-caja=/g)).toHaveLength(3);
    // Tres franjas por cada caja que contesta; la que no, lo dice.
    expect(html.match(/data-franja=/g)).toHaveLength(6);
    expect(html).toContain("data-sin-estado");
    const comun = escalaFranjaComun("temperatura", [CONSIGNAS, OTRAS]);
    const esperado = indicadorFranja("temperatura", "Temperatura", 24, "°C", 1, OTRAS, comun)!;
    expect(html).toContain(`--valor:${esperado.valor}`);
    expect(html).toContain(esperado.texto);
    for (const m of ["humedad", "co2", "temperatura"]) expect(html).toContain(`data-grafica-cajas="${m}"`);
  });

  it("las casillas para elegir solo salen con más de dos estaciones", () => {
    expect(pintar()).toContain("data-elegir-cajas");
    expect(pintar(cajas.slice(0, 2).map((c) => c.estacion))).not.toContain("data-elegir-cajas");
  });
});
