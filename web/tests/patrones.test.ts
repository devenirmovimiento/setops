// Patrones del histórico: el mapa de calor por día y hora y la distribución (los tipos
// «calor» y «distribucion» del explorador, /graficas). Las agregaciones (cambio de hora,
// horas sin datos, periodo sin consigna, percentiles, intervalos comunes), lo que se lee de
// la base (cajas, cultivo con fases y traslado, retención), el dibujo y su accesibilidad
// (texto de cada celda, leyenda, signo además del color, tabla alternativa) y el contraste
// de la escala de color en los dos temas.

import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("next/navigation", async (original) => ({
  ...(await original<typeof import("next/navigation")>()),
  usePathname: () => "/graficas",
  useRouter: () => ({ refresh: () => {}, push: () => {}, replace: () => {} }),
}));

import type { DatabaseSync } from "node:sqlite";
import { GraficaDistribucion } from "@/app/componentes/grafica-distribucion";
import { MapaCalor } from "@/app/componentes/mapa-calor";
import { SeccionPatrones } from "@/app/graficas/patrones";
import { anotar, crearCultivo, moverCultivo } from "@/lib/cultivos";
import { abrirBaseDeDatos } from "@/lib/db";
import { consultaExplorador, enlaceAGraficas, leerEstado } from "@/lib/explorador";
import { agregarHoras, type PuntoHistorico } from "@/lib/historico";
import {
  DIAS_MAXIMOS_MAPA,
  PASOS_CALOR,
  distribucion,
  escalaCalor,
  histograma,
  intervalosPara,
  magnitudesPatron,
  mapaDeCalor,
  pasoCalor,
  posicionConsigna,
  resumenMapa,
  textoCelda,
  textoDistribucion,
  type Muestra,
} from "@/lib/patrones";
import { cargarPatrones, muestrasDe } from "@/lib/patrones-datos";
import { instanteLocal } from "@/lib/zona-horaria";
import { leerEstilos } from "./hojas";

const MADRID = "Europe/Madrid";
const DIA = 86_400;
const HORA = 3_600;
/** 4 de diciembre de 2026, 12:00 en Madrid. */
const AHORA = instanteLocal(2026, 12, 4, 12, MADRID);

const punto = (t: number, extra: Partial<PuntoHistorico> = {}): PuntoHistorico => ({
  t,
  temperatura_c: 20,
  humedad_pct: 90,
  co2_ppm: 700,
  sustrato_c: null,
  hr_objetivo_pct: 90,
  hr_banda_pct: 3,
  co2_maximo_ppm: 800,
  t_objetivo_c: 20,
  t_banda_c: 1,
  atomizador_a_on: null,
  atomizador_b_on: null,
  ventilador_on: null,
  calentador_on: null,
  ...extra,
});

/** Un punto por hora en `[desde, hasta)`. */
const horas = (desde: number, hasta: number, extra: (t: number) => Partial<PuntoHistorico> = () => ({})) =>
  Array.from({ length: Math.round((hasta - desde) / HORA) }, (_, i) => punto(desde + i * HORA, extra(desde + i * HORA)));

describe("estado en la dirección", () => {
  it("el tipo y el color van en la dirección, y por defecto no se escriben", () => {
    expect(leerEstado({ tipo: "calor", color: "consigna" })).toMatchObject({ tipo: "calor", color: "consigna" });
    expect(leerEstado({ tipo: "tarta", color: "arcoiris" })).toMatchObject({ tipo: "lineas", color: "valor" });
    expect(consultaExplorador(leerEstado({ tipo: "calor", color: "consigna", e: "1" }))).toBe("tipo=calor&color=consigna&e=1&m=humedad,temperatura,co2");
    expect(consultaExplorador(leerEstado({ tipo: "distribucion", color: "consigna" }))).toBe("tipo=distribucion&m=humedad,temperatura,co2");
    expect(consultaExplorador(leerEstado({ tipo: "lineas" }))).toBe("m=humedad,temperatura,co2");
  });

  it("se llega desde una caja o un cultivo con el tipo ya puesto", () => {
    expect(enlaceAGraficas({ estaciones: [2], rango: "30d", tipo: "calor" })).toBe("/graficas?tipo=calor&e=2&m=humedad,temperatura,co2&r=30d");
    expect(enlaceAGraficas({ cultivo: 5, tipo: "distribucion" })).toBe("/graficas?tipo=distribucion&c=5&m=humedad,temperatura,co2");
    expect(enlaceAGraficas({ cultivo: 5 })).toBe("/graficas?c=5&m=humedad,temperatura,co2");
  });

  it("solo cuatro magnitudes tienen estas vistas; sin ninguna de ellas, las tres de siempre", () => {
    expect(magnitudesPatron(["humedad", "vpd", "rocio", "ventilador"])).toEqual(["humedad", "vpd"]);
    expect(magnitudesPatron(["rocio"])).toEqual(["humedad", "temperatura", "co2"]);
  });
});

describe("mapa de calor: agregación", () => {
  it("una fila por día de la zona y 24 columnas; cada celda, la media de su hora", () => {
    const desde = instanteLocal(2026, 12, 1, 0, MADRID);
    const ventana = { desde_s: desde, hasta_s: desde + 2 * DIA };
    const mapa = mapaDeCalor(
      horas(desde, desde + 2 * DIA, (t) => ({ humedad_pct: 80 + ((t - desde) / HORA) % 24 })),
      "humedad",
      ventana,
      MADRID,
    );
    expect(mapa.filas.map((f) => [f.dia, f.horas, f.celdas.length])).toEqual([
      ["2026-12-01", 24, 24],
      ["2026-12-02", 24, 24],
    ]);
    expect(mapa.filas[1].celdas[15]).toMatchObject({ hora: 15, estado: "dato", v: 95, repetida: false, posicion: "encima", distancia: 2 });
    expect(mapa.filas[0].celdas[0]).toMatchObject({ v: 80, posicion: "debajo", distancia: 7 });
    expect(mapa.filas[0].celdas[10]).toMatchObject({ v: 90, posicion: "dentro", distancia: 0 });
    expect(mapa.mediasPorHora[15]).toBe(95);
    expect(mapa).toMatchObject({ conDato: 48, conConsigna: 48, diasOmitidos: 0 });
  });

  it("el día de 23 horas marca la hora que no existió, y no la confunde con una sin dato", () => {
    // 29 de marzo de 2026: en Madrid las 02:00 pasan a ser las 03:00.
    const desde = instanteLocal(2026, 3, 29, 0, MADRID);
    const hasta = instanteLocal(2026, 3, 30, 0, MADRID);
    expect((hasta - desde) / HORA).toBe(23);
    const mapa = mapaDeCalor(horas(desde, hasta), "humedad", { desde_s: desde, hasta_s: hasta }, MADRID);
    expect(mapa.filas).toHaveLength(1);
    expect(mapa.filas[0].horas).toBe(23);
    expect(mapa.filas[0].celdas.map((c) => c.estado)).toEqual([
      "dato",
      "dato",
      "no-existe",
      ...Array.from({ length: 21 }, () => "dato"),
    ]);
    expect(mapa.conDato).toBe(23);
    expect(textoCelda(mapa.filas[0], mapa.filas[0].celdas[2], "humedad")).toBe("dom, 29 mar, 02:00: esa hora no existió (cambio de hora)");
  });

  it("el día de 25 horas junta las dos 02:00 en una celda con su media, y lo dice", () => {
    // 25 de octubre de 2026: en Madrid las 03:00 vuelven a ser las 02:00.
    const desde = instanteLocal(2026, 10, 25, 0, MADRID);
    const hasta = instanteLocal(2026, 10, 26, 0, MADRID);
    expect((hasta - desde) / HORA).toBe(25);
    // La primera 02:00 (CEST) con 80 % y la segunda (CET) con 90 %.
    const mapa = mapaDeCalor(
      horas(desde, hasta, (t) => ({ humedad_pct: t === desde + 2 * HORA ? 80 : t === desde + 3 * HORA ? 90 : 88 })),
      "humedad",
      { desde_s: desde, hasta_s: hasta },
      MADRID,
    );
    const fila = mapa.filas[0];
    expect(fila.horas).toBe(25);
    expect(fila.celdas).toHaveLength(24);
    expect(fila.celdas[2]).toMatchObject({ estado: "dato", v: 85, repetida: true, posicion: "debajo", distancia: 2 });
    expect(fila.celdas.filter((c) => c.repetida)).toHaveLength(1);
    expect(fila.celdas[3]).toMatchObject({ v: 88, repetida: false });
    expect(mapa.conDato).toBe(24);
    expect(textoCelda(fila, fila.celdas[2], "humedad")).toBe(
      "dom, 25 oct, 02:00: 85,0 %, 2,0 % por debajo de la consigna (87,0–93,0 %); media de las dos 02:00 del cambio de hora",
    );
  });

  it("las horas sin lecturas son celdas sin dato, y los días enteros sin datos siguen saliendo", () => {
    const desde = instanteLocal(2026, 12, 1, 0, MADRID);
    const puntos = [
      ...horas(desde, desde + 5 * HORA),
      // Una hora con la fila pero sin medida (sensor caído) tampoco tiene dato.
      punto(desde + 5 * HORA, { humedad_pct: null }),
      ...horas(desde + 2 * DIA, desde + 2 * DIA + 3 * HORA),
    ];
    const mapa = mapaDeCalor(puntos, "humedad", { desde_s: desde, hasta_s: desde + 3 * DIA }, MADRID);
    expect(mapa.filas.map((f) => f.celdas.filter((c) => c.estado === "dato").length)).toEqual([5, 0, 3]);
    expect(mapa.filas[0].celdas[5]).toMatchObject({ estado: "sin-dato", v: null, posicion: null });
    expect(mapa.filas[1].celdas.every((c) => c.estado === "sin-dato")).toBe(true);
    expect(mapa.mediasPorHora[4]).toBe(90);
    expect(mapa.mediasPorHora[12]).toBeNull();
    expect(textoCelda(mapa.filas[1], mapa.filas[1].celdas[7], "humedad")).toBe("mié, 2 dic, 07:00: sin dato");
  });

  it("un periodo sin consigna guardada tiene valores pero no posición; el VPD nunca la tiene", () => {
    const desde = instanteLocal(2026, 12, 1, 0, MADRID);
    const ventana = { desde_s: desde, hasta_s: desde + DIA };
    const sin = horas(desde, desde + DIA, () => ({ hr_objetivo_pct: null, hr_banda_pct: null, co2_maximo_ppm: null }));
    const hr = mapaDeCalor(sin, "humedad", ventana, MADRID);
    expect(hr).toMatchObject({ conDato: 24, conConsigna: 0 });
    expect(hr.filas[0].celdas[3]).toMatchObject({ v: 90, franja: null, posicion: null, distancia: 0 });
    expect(textoCelda(hr.filas[0], hr.filas[0].celdas[3], "humedad")).toBe("mar, 1 dic, 03:00: 90,0 %, sin consigna guardada");
    expect(resumenMapa(hr)).toMatchObject({ dentro: 0, encima: 0, debajo: 0, horaPeor: null });
    const vpd = mapaDeCalor(horas(desde, desde + DIA), "vpd", ventana, MADRID);
    expect(vpd.conConsigna).toBe(0);
    expect(textoCelda(vpd.filas[0], vpd.filas[0].celdas[3], "vpd")).toBe("mar, 1 dic, 03:00: 0,23 kPa");
    // El CO₂ tiene un máximo: dentro o por encima, nunca por debajo.
    const co2 = mapaDeCalor(horas(desde, desde + DIA, (t) => ({ co2_ppm: t === desde ? 950 : 600 })), "co2", ventana, MADRID);
    expect(co2.filas[0].celdas.slice(0, 2).map((c) => [c.posicion, c.distancia])).toEqual([["encima", 150], ["dentro", 0]]);
    expect(textoCelda(co2.filas[0], co2.filas[0].celdas[0], "co2")).toBe("mar, 1 dic, 00:00: 950 ppm, 150 ppm por encima de la consigna (máximo 800 ppm)");
  });

  it("los bordes de la banda y el propio máximo cuentan como dentro", () => {
    const banda = { tipo: "banda", abajo: 87, arriba: 93 } as const;
    expect(posicionConsigna(87, banda).posicion).toBe("dentro");
    expect(posicionConsigna(93, banda).posicion).toBe("dentro");
    expect(posicionConsigna(93.5, banda)).toEqual({ posicion: "encima", distancia: 0.5 });
    expect(posicionConsigna(800, { tipo: "maximo", maximo: 800 }).posicion).toBe("dentro");
  });

  it("lo que cae fuera de la ventana no cuenta, y de un periodo largo salen los últimos días", () => {
    const desde = instanteLocal(2026, 12, 1, 6, MADRID);
    const mapa = mapaDeCalor(horas(desde - 6 * HORA, desde + DIA), "humedad", { desde_s: desde, hasta_s: desde + 12 * HORA }, MADRID);
    expect(mapa.filas).toHaveLength(1);
    expect(mapa.filas[0].celdas.map((c) => c.estado === "dato")).toEqual(Array.from({ length: 24 }, (_, h) => h >= 6 && h < 18));

    const largo = mapaDeCalor([], "humedad", { desde_s: AHORA - 200 * DIA, hasta_s: AHORA }, MADRID);
    expect(largo.filas).toHaveLength(DIAS_MAXIMOS_MAPA);
    expect(largo.diasOmitidos).toBe(201 - DIAS_MAXIMOS_MAPA);
    expect(largo.filas.at(-1)!.dia).toBe("2026-12-04");
  });

  it("en una zona con media hora de desfase cada hora cae en una sola celda", () => {
    const desde = instanteLocal(2026, 12, 1, 0, "Asia/Kolkata");
    const mapa = mapaDeCalor(horas(desde, desde + DIA), "humedad", { desde_s: desde, hasta_s: desde + DIA }, "Asia/Kolkata");
    expect(mapa.filas).toHaveLength(1);
    expect(mapa.conDato).toBe(24);
  });

  it("el resumen dice la hora más baja, la más alta y la que más veces estuvo fuera", () => {
    const desde = instanteLocal(2026, 12, 1, 0, MADRID);
    // Cada tarde, a las 16:00, la caja se seca; el segundo día, además, a las 15:00.
    const mapa = mapaDeCalor(
      horas(desde, desde + 3 * DIA, (t) => {
        const h = ((t - desde) / HORA) % 24;
        const dia = Math.floor((t - desde) / DIA);
        return { humedad_pct: h === 16 ? 80 : h === 15 && dia === 1 ? 84 : h === 6 ? 92 : 90 };
      }),
      "humedad",
      { desde_s: desde, hasta_s: desde + 3 * DIA },
      MADRID,
    );
    expect(resumenMapa(mapa)).toEqual({
      horaMinima: { hora: 16, media: 80 },
      horaMaxima: { hora: 6, media: 92 },
      dentro: 68,
      encima: 0,
      debajo: 4,
      horaPeor: { hora: 16, fuera: 3, dias: 3 },
    });
  });
});

describe("mapa de calor: escala de color", () => {
  it("cinco pasos iguales entre el mínimo y el máximo, con los bordes redondeados a lo que se lee", () => {
    const e = escalaCalor([60.94, 93.42, 75], 1)!;
    expect(e).toMatchObject({ min: 60.9, max: 93.5 });
    expect(e.pasos).toHaveLength(PASOS_CALOR);
    expect(e.pasos[0].desde).toBe(60.9);
    expect(e.pasos[4].hasta).toBe(93.5);
    expect([60.94, 67.4, 67.5, 80, 93.42, 93.5].map((v) => pasoCalor(v, e))).toEqual([1, 1, 2, 3, 5, 5]);
    // Fuera de la escala (otra caja con la misma escala) no se sale de los pasos.
    expect(pasoCalor(10, e)).toBe(1);
    expect(pasoCalor(200, e)).toBe(5);
  });

  it("si casi no varía se ensancha: cada paso abarca al menos una unidad de las que se leen", () => {
    expect(escalaCalor([716, 716], 0)).toMatchObject({ min: 714, max: 719 });
    const e = escalaCalor([0.24, 0.25], 2)!;
    expect(e.max - e.min).toBeCloseTo(0.05, 10);
    expect(e.min).toBeLessThanOrEqual(0.24);
    expect(e.max).toBeGreaterThanOrEqual(0.25);
    expect(escalaCalor([], 1)).toBeNull();
  });
});

describe("distribución: cifras e intervalos", () => {
  const muestras: Muestra[] = [
    { v: 80, n: 10, posicion: "debajo" },
    { v: 88, n: 30, posicion: "dentro" },
    { v: 90, n: 40, posicion: "dentro" },
    { v: 92, n: 15, posicion: "dentro" },
    { v: 95, n: 5, posicion: "encima" },
  ];

  it("porcentaje del tiempo dentro, por encima y por debajo, mediana y percentiles 5 y 95", () => {
    expect(distribucion(muestras)).toEqual({
      minutos: 100,
      evaluados: 100,
      dentro_pct: 85,
      encima_pct: 5,
      debajo_pct: 10,
      minimo: 80,
      maximo: 95,
      mediana: 90,
      p5: 80,
      p95: 92,
    });
    // El orden en que llegan no importa.
    expect(distribucion([...muestras].reverse())).toEqual(distribucion(muestras));
  });

  it("los minutos sin consigna guardada no entran en los porcentajes, pero sí en los percentiles", () => {
    const d = distribucion([...muestras, { v: 70, n: 100, posicion: null }]);
    expect(d).toMatchObject({ minutos: 200, evaluados: 100, dentro_pct: 85, minimo: 70, mediana: 70, p5: 70, p95: 92 });
    const sin = distribucion([{ v: 90, n: 60, posicion: null }]);
    expect(sin).toMatchObject({ evaluados: 0, dentro_pct: null, encima_pct: null, debajo_pct: null, mediana: 90 });
    expect(textoDistribucion(sin, "humedad")).toBe(
      "No hay consigna guardada en este periodo: no se puede decir cuánto tiempo estuvo dentro. Mediana 90,0 %; el 90 % del tiempo estuvo entre 90,0 % (percentil 5) y 90,0 % (percentil 95).",
    );
  });

  it("sin datos no hay cifras", () => {
    expect(distribucion([])).toMatchObject({ minutos: 0, mediana: null, dentro_pct: null });
    expect(textoDistribucion(distribucion([]), "humedad")).toBe("Sin datos en este periodo.");
  });

  it("lo dice en una frase; el CO₂ no tiene «por debajo» y el VPD no tiene consigna", () => {
    expect(textoDistribucion(distribucion(muestras), "humedad")).toBe(
      "Dentro de la consigna el 85 % del tiempo, por encima el 5,0 % y por debajo el 10 %. Mediana 90,0 %; el 90 % del tiempo estuvo entre 80,0 % (percentil 5) y 92,0 % (percentil 95).",
    );
    expect(textoDistribucion(distribucion([{ v: 700, n: 9, posicion: "dentro" }, { v: 900, n: 1, posicion: "encima" }]), "co2")).toBe(
      "Dentro de la consigna el 90 % del tiempo, por encima el 10 %. Mediana 700 ppm; el 90 % del tiempo estuvo entre 700 ppm (percentil 5) y 900 ppm (percentil 95).",
    );
    expect(textoDistribucion(distribucion([{ v: 0.25, n: 9, posicion: null }]), "vpd")).toBe(
      "Mediana 0,25 kPa; el 90 % del tiempo estuvo entre 0,25 kPa (percentil 5) y 0,25 kPa (percentil 95).",
    );
  });

  it("intervalos de ancho redondo, con los bordes en sus múltiplos y nunca más finos que lo que se lee", () => {
    expect(intervalosPara(52.4, 94.6, 1)).toEqual({ desde: 52, paso: 2, n: 22 });
    expect(intervalosPara(15, 22, 1)).toEqual({ desde: 15, paso: 0.5, n: 15 });
    expect(intervalosPara(700, 700, 0)).toEqual({ desde: 700, paso: 1, n: 1 });
    expect(intervalosPara(0.11, 1.25, 2)).toEqual({ desde: 0.1, paso: 0.05, n: 24 });
  });

  it("el histograma reparte el tiempo en los intervalos y suma 100", () => {
    const intervalos = intervalosPara(80, 95, 1, 4);
    expect(intervalos).toEqual({ desde: 80, paso: 5, n: 4 });
    const barras = histograma(muestras, intervalos);
    expect(barras).toEqual([10, 30, 55, 5]);
    expect(barras.reduce((a, b) => a + b, 0)).toBe(100);
    // Con los intervalos de otro histograma, lo de fuera va al del borde.
    expect(histograma(muestras, { desde: 85, paso: 5, n: 2 })).toEqual([40, 60]);
    expect(histograma([], intervalos)).toEqual([0, 0, 0, 0]);
  });
});

// --- Con base de datos ------------------------------------------------------------------

describe("lo que se lee de la base", () => {
  let db: DatabaseSync;
  const opciones = () => ({ db, zona: MADRID, ahora_s: AHORA });

  type Fila = Record<string, number | null>;
  function sembrar(estacion: number, desde: number, hasta: number, valores: (t: number) => Fila) {
    db.exec("BEGIN");
    for (let t = desde; t < hasta; t += 60) {
      const v = valores(t);
      const columnas = ["estacion_id", "ts", ...Object.keys(v)];
      db.prepare(`INSERT INTO lecturas (${columnas.join(", ")}) VALUES (${columnas.map(() => "?").join(", ")})`).run(estacion, t, ...Object.values(v));
    }
    db.exec("COMMIT");
  }
  const clima = (hr: number, extra: Fila = {}) => () => ({
    humedad_pct: hr,
    temperatura_c: 20,
    co2_ppm: 700,
    hr_objetivo_pct: 90,
    hr_banda_pct: 3,
    t_objetivo_c: 20,
    t_banda_c: 1,
    co2_maximo_ppm: 800,
    ...extra,
  });

  beforeEach(() => {
    db = abrirBaseDeDatos(":memory:");
    for (const [i, nombre] of ["caja1", "caja2"].entries()) {
      db.prepare("INSERT INTO estaciones (mac, nombre, direccion, origen) VALUES (?, ?, 'x', 'manual')").run(`AA:BB:CC:DD:EE:0${i + 1}`, nombre);
    }
    db.prepare("UPDATE estaciones SET plazas = 2");
  });
  afterEach(() => db.close());

  it("muestras: minutos en cada valor y en cada posición, con la consigna de cada minuto", () => {
    const t0 = AHORA - 4 * HORA;
    sembrar(1, t0, t0 + HORA, clima(90.04));
    sembrar(1, t0 + HORA, t0 + 2 * HORA, clima(85));
    // Con otra consigna, el mismo 85 % está dentro.
    sembrar(1, t0 + 2 * HORA, t0 + 3 * HORA, clima(85, { hr_objetivo_pct: 86 }));
    // Sin consigna guardada, y un rato sin medida.
    sembrar(1, t0 + 3 * HORA, t0 + 3 * HORA + 1800, clima(95, { hr_objetivo_pct: null }));
    sembrar(1, t0 + 3 * HORA + 1800, AHORA, () => ({ humedad_pct: null, temperatura_c: 20 }));
    const m = muestrasDe(1, t0, AHORA, "humedad", db);
    const orden = (a: Muestra, b: Muestra) => a.v - b.v || String(a.posicion).localeCompare(String(b.posicion));
    expect(m.muestras.sort(orden)).toEqual([
      { v: 85, n: 60, posicion: "debajo" },
      { v: 85, n: 60, posicion: "dentro" },
      { v: 90, n: 60, posicion: "dentro" },
      { v: 95, n: 30, posicion: null },
    ]);
    expect(m.recortado).toBe(false);
    expect(m.consignas.sort((a, b) => b.n - a.n)).toEqual([
      { franja: { tipo: "banda", abajo: 87, arriba: 93 }, n: 120 },
      { franja: { tipo: "banda", abajo: 83, arriba: 89 }, n: 60 },
    ]);
    expect(distribucion(m.muestras)).toMatchObject({ minutos: 210, evaluados: 180, mediana: 85, p95: 95 });
    // El CO₂, contra su máximo; el VPD, calculado en cada minuto y sin consigna.
    expect(muestrasDe(1, t0, t0 + HORA, "co2", db).muestras).toEqual([{ v: 700, n: 60, posicion: "dentro" }]);
    expect(muestrasDe(1, t0, t0 + HORA, "vpd", db).muestras).toEqual([{ v: 0.23, n: 60, posicion: null }]);
    expect(() => muestrasDe(1, t0, AHORA, "rocio", db)).toThrow("no tiene distribución");
  });

  it("lo que la retención ya borró sale de las medias horarias, y se avisa", () => {
    const t0 = Math.floor((AHORA - 2 * DIA) / HORA) * HORA;
    sembrar(1, t0, t0 + 2 * HORA, clima(84));
    sembrar(1, t0 + 2 * HORA, t0 + 4 * HORA, clima(91));
    agregarHoras(1, t0, t0 + 4 * HORA, AHORA, db);
    db.prepare("DELETE FROM lecturas WHERE ts < ?").run(t0 + 2 * HORA);
    const m = muestrasDe(1, t0, t0 + 4 * HORA, "humedad", db);
    expect(m.recortado).toBe(true);
    expect(distribucion(m.muestras)).toMatchObject({ minutos: 240, evaluados: 240, dentro_pct: 50, debajo_pct: 50, minimo: 84, maximo: 91 });
    // Ninguna hora se cuenta dos veces: por minutos o resumida, no las dos.
    expect(m.muestras.reduce((s, x) => s + x.n, 0)).toBe(240);
  });

  it("mapa de calor de las cajas: uno por caja y magnitud, con la misma escala, y 30 días si no se elige periodo", () => {
    const t0 = Math.floor((AHORA - 3 * DIA) / HORA) * HORA;
    sembrar(1, t0, AHORA, clima(88));
    sembrar(2, t0, AHORA, clima(94));
    agregarHoras(1, t0, AHORA, AHORA, db);
    const d = cargarPatrones({ tipo: "calor", m: "humedad,rocio" }, opciones());
    expect(d.estado).toMatchObject({ tipo: "calor", rango: "30d", magnitudes: ["humedad"], estaciones: [1, 2] });
    expect(d.magnitudes).toHaveLength(1);
    const [hr] = d.magnitudes;
    expect(hr.mapas.map((m) => [m.id, m.nombre, m.mapa.filas.length])).toEqual([
      ["humedad-e1", "caja1", 31],
      ["humedad-e2", "caja2", 31],
    ]);
    expect(hr.escala).toMatchObject({ min: 88, max: 94 });
    // Las horas ya resumidas y las que siguen abiertas (caja2 no tiene ninguna resumida) dan lo mismo.
    expect(hr.mapas[0].mapa.conDato).toBe(hr.mapas[1].mapa.conDato);
    expect(hr.mapas[0].mapa.conDato).toBeGreaterThanOrEqual(72);
    expect(hr.mapas[1].mapa.filas.at(-1)!.celdas[11]).toMatchObject({ v: 94, posicion: "encima" });
    expect(d.avisos).toEqual([]);
  });

  it("un periodo de más días de los que caben se avisa", () => {
    const d = cargarPatrones({ tipo: "calor", e: "1", r: "1a" }, opciones());
    expect(d.diasOmitidos).toBeGreaterThan(0);
    expect(d.magnitudes[0].mapas[0].mapa.filas).toHaveLength(DIAS_MAXIMOS_MAPA);
    expect(d.avisos.join(" ")).toContain(`como mucho ${DIAS_MAXIMOS_MAPA} días`);
  });

  describe("un cultivo con dos fases y un traslado", () => {
    const inicio = Math.floor((AHORA - 4 * DIA) / HORA) * HORA;
    const traslado = inicio + DIA;
    const fase2 = inicio + 2 * DIA;
    let id: number;

    beforeEach(() => {
      id = crearCultivo(1, { nombre: "Shiitake", inicio }, db).id;
      moverCultivo(id, 2, traslado, db);
      anotar(id, { ts: fase2, tipo: "fase", texto: "Fructificación" }, db);
      // Mientras estuvo en caja1, 85 %; en caja2, 90 % hasta la fase y 92 % después.
      sembrar(1, inicio, traslado, clima(85));
      // Lo que caja1 midió después del traslado no es del cultivo.
      sembrar(1, traslado, AHORA, clima(50));
      sembrar(2, traslado, fase2, clima(90));
      sembrar(2, fase2, AHORA, clima(92));
    });

    it("mapa de calor: uno solo, que en cada rato lee la caja en la que estaba", () => {
      const d = cargarPatrones({ tipo: "calor", c: String(id), m: "humedad" }, opciones());
      expect(d.estado).toMatchObject({ rango: "cultivo", cultivo: id });
      const { mapas } = d.magnitudes[0];
      expect(mapas.map((m) => [m.id, m.nombre])).toEqual([["humedad-cultivo", "Shiitake"]]);
      const valores = [...new Set(mapas[0].mapa.filas.flatMap((f) => f.celdas.flatMap((c) => (c.v === null ? [] : [c.v]))))];
      expect(valores.sort()).toEqual([85, 90, 92]);
    });

    it("distribución: un histograma por fase y otro de todo, con los mismos intervalos", () => {
      const d = cargarPatrones({ tipo: "distribucion", c: String(id), m: "humedad" }, opciones());
      const [hr] = d.magnitudes;
      expect(hr.distribuciones.map((x) => [x.id, x.nombre])).toEqual([
        ["humedad-fase-1", "Fase «Inicio»"],
        ["humedad-fase-2", "Fase «Fructificación»"],
        ["humedad-todo", "Todo el periodo"],
      ]);
      const [f1, f2, todo] = hr.distribuciones;
      // La primera fase pasó un día en cada caja: mitad por debajo y mitad dentro.
      expect(f1.cifras).toMatchObject({ minutos: 2 * 1440, dentro_pct: 50, debajo_pct: 50, minimo: 85, maximo: 90 });
      expect(f2.cifras).toMatchObject({ dentro_pct: 100, minimo: 92, maximo: 92, mediana: 92 });
      expect(todo.cifras.minutos).toBe(f1.cifras.minutos + f2.cifras.minutos);
      expect(f1.ventana).toEqual({ desde_s: inicio, hasta_s: fase2 });
      expect(hr.intervalos).toEqual({ desde: 85, paso: 0.5, n: 15 });
      for (const x of hr.distribuciones) expect(x.barras).toHaveLength(15);
      expect(f2.barras[14]).toBe(100);
      expect(hr.barraMaxima).toBe(100);
      expect(f1.franja).toEqual({ tipo: "banda", abajo: 87, arriba: 93 });
      expect(f1.variasConsignas).toBe(false);
    });
  });

  it("distribución de las cajas: un histograma por caja, y sin datos no hay intervalos", () => {
    sembrar(1, AHORA - DIA, AHORA, clima(88));
    const d = cargarPatrones({ tipo: "distribucion", m: "humedad,co2", r: "7d" }, opciones());
    expect(d.magnitudes.map((m) => m.magnitud)).toEqual(["humedad", "co2"]);
    expect(d.magnitudes[0].distribuciones.map((x) => [x.nombre, x.cifras.minutos])).toEqual([
      ["caja1", 1440],
      ["caja2", 0],
    ]);
    const vacio = cargarPatrones({ tipo: "distribucion", e: "2", m: "humedad" }, opciones());
    expect(vacio.magnitudes[0].intervalos).toBeNull();
    expect(vacio.magnitudes[0].distribuciones[0].barras).toEqual([]);
  });

  it("la sección pinta los mapas o los histogramas, con los enlaces para cambiar de vista", () => {
    sembrar(1, AHORA - 2 * DIA, AHORA, clima(84));
    sembrar(2, AHORA - 2 * DIA, AHORA, clima(91));
    const pintar = (p: Record<string, string>) =>
      renderToStaticMarkup(createElement(SeccionPatrones, { datos: cargarPatrones(p, opciones()), zona: MADRID }));
    const calor = pintar({ tipo: "calor", color: "consigna", m: "humedad", r: "7d" });
    expect(calor.match(/<figure class="grafica mapa-de-calor"/g)).toHaveLength(2);
    expect(calor).toContain('data-color="consigna"');
    expect(calor).toContain('href="/graficas?tipo=calor&amp;e=1,2&amp;m=humedad&amp;r=7d" aria-current="page"'.replace(' aria-current="page"', ""));
    expect(calor).toMatch(/<a[^>]*aria-current="page"[^>]*>Color por consigna<\/a>/);
    expect(calor).toContain('href="/graficas?tipo=distribucion&amp;e=1,2&amp;m=humedad&amp;r=7d"');
    expect(calor).toContain('href="/graficas?e=1,2&amp;m=humedad&amp;r=7d"');

    const dist = pintar({ tipo: "distribucion", m: "humedad", r: "7d" });
    expect(dist.match(/<figure class="grafica grafica-distribucion hr"/g)).toHaveLength(2);
    // La tabla que los compara: una fila por caja.
    expect(dist).toContain("Humedad relativa: comparación");
    expect(dist).toMatch(/<th scope="row">caja1<span class="desde">[^<]*<\/span><\/th><td>0 %<\/td><td>0 %<\/td><td>100 %<\/td><td>84,0<\/td>/);
    expect(dist).toMatch(/<th scope="row">caja2<span class="desde">[^<]*<\/span><\/th><td>100 %<\/td>/);
  });
});

// --- Dibujo y accesibilidad ---------------------------------------------------------------

describe("MapaCalor accesible", () => {
  const desde = instanteLocal(2026, 12, 1, 0, MADRID);
  const ventana = { desde_s: desde, hasta_s: desde + 2 * DIA };
  const puntos = [
    ...horas(desde, desde + DIA, (t) => {
      const h = (t - desde) / HORA;
      return { humedad_pct: h === 16 ? 82 : h === 3 ? 95 : 90, ...(h === 20 ? { hr_objetivo_pct: null } : {}) };
    }),
    ...horas(desde + DIA, desde + DIA + 6 * HORA),
  ];
  const mapa = mapaDeCalor(puntos, "humedad", ventana, MADRID);
  const escala = escalaCalor(mapa.filas.flatMap((f) => f.celdas.flatMap((c) => (c.v === null ? [] : [c.v]))), 1);
  const html = (color: "valor" | "consigna", m = mapa, e = escala) =>
    renderToStaticMarkup(createElement(MapaCalor, { id: "hr-caja1", titulo: "Humedad relativa · caja1", mapa: m, escala: e, color, zona: MADRID }));

  it("es una tabla con sus cabeceras: una fila por día y una columna por hora", () => {
    const salida = html("valor");
    expect(salida).toContain('<table class="mapa-calor" aria-describedby="resumen-hr-caja1">');
    expect(salida).toContain('<th scope="col"><span aria-hidden="true">16</span><span class="solo-lector">16:00</span></th>');
    expect(salida.match(/<th scope="row">(mar, 1 dic|mié, 2 dic)<\/th>/g)).toHaveLength(4); // el mapa y la tabla de cifras
    expect(salida.match(/<td class="[^"]*" data-celda=/g)).toHaveLength(48);
  });

  it("cada celda dice su día, su hora y su valor al señalarla (title) y al lector de pantalla", () => {
    const salida = html("valor");
    expect(salida).toContain(
      'title="mar, 1 dic, 16:00: 82,0 %, 5,0 % por debajo de la consigna (87,0–93,0 %)" tabindex="-1"><span class="solo-lector">82,0 %, 5,0 % por debajo de la consigna (87,0–93,0 %)</span></td>',
    );
    expect(salida).toContain('data-celda="sin-dato" title="mié, 2 dic, 06:00: sin dato"');
    // Todas las celdas llevan su texto; ninguna depende solo del color.
    expect(salida.match(/data-celda="[^"]*" title="[^"]+" tabindex="(?:0|-1)">(?:<span aria-hidden="true">[^<]<\/span>)?<span class="solo-lector">[^<]+<\/span><\/td>/g)).toHaveLength(48);
  });

  it("se enfoca: una sola parada de tabulador, y las demás celdas con las flechas", () => {
    const salida = html("valor");
    expect(salida.match(/data-celda="[^"]*" title="[^"]*" tabindex="0"/g)).toHaveLength(1);
    expect(salida.match(/data-celda="[^"]*" title="[^"]*" tabindex="-1"/g)).toHaveLength(47);
    expect(salida).toContain("con las flechas del teclado se pasa de una a otra");
  });

  it("por valor: cinco pasos de la escala, y la leyenda dice a qué valores corresponde cada uno", () => {
    const salida = html("valor");
    expect(salida).toContain('data-color="valor"');
    expect(salida).toContain('<td class="calor-1" data-celda="dato" title="mar, 1 dic, 16:00');
    expect(salida).toContain('<td class="calor-5" data-celda="dato" title="mar, 1 dic, 03:00');
    const leyenda = /<ul class="leyenda-calor"[^>]*>([\s\S]*?)<\/ul>/.exec(salida)![1];
    expect([...leyenda.matchAll(/class="muestra-calor (calor-[\w-]+)"/g)].map((m) => m[1])).toEqual([
      "calor-1",
      "calor-2",
      "calor-3",
      "calor-4",
      "calor-5",
      "calor-sin-dato",
    ]);
    expect(leyenda).toContain("82,0–<!-- -->84,6<!-- --> <!-- -->%");
    expect(leyenda).toContain("sin dato");
  });

  it("por consigna: dentro o fuera, y fuera con una flecha además del color", () => {
    const salida = html("consigna");
    expect(salida).toContain('data-color="consigna"');
    expect(salida).toContain('<td class="calor-debajo" data-celda="dato" title="mar, 1 dic, 16:00: 82,0 %, 5,0 % por debajo de la consigna (87,0–93,0 %)" tabindex="-1"><span aria-hidden="true">▼</span>');
    expect(salida).toContain('<td class="calor-encima" data-celda="dato" title="mar, 1 dic, 03:00: 95,0 %, 2,0 % por encima de la consigna (87,0–93,0 %)" tabindex="-1"><span aria-hidden="true">▲</span>');
    expect(salida).toContain('<td class="calor-sin-consigna" data-celda="dato" title="mar, 1 dic, 20:00: 90,0 %, sin consigna guardada" tabindex="-1"><span aria-hidden="true">·</span>');
    expect(salida.match(/<td class="calor-dentro"/g)).toHaveLength(27);
    const leyenda = /<ul class="leyenda-calor"[^>]*>([\s\S]*?)<\/ul>/.exec(salida)![1];
    expect(leyenda).toContain("dentro de la consigna");
    expect(leyenda).toContain("▲</span> por encima");
    expect(leyenda).toContain("▼</span> por debajo");
    expect(leyenda).toContain("sin consigna guardada");
  });

  it("sin consigna guardada (o en el VPD) se colorea por el valor, y lo dice", () => {
    const sin = mapaDeCalor(puntos.map((p) => ({ ...p, hr_objetivo_pct: null })), "humedad", ventana, MADRID);
    const salida = html("consigna", sin);
    expect(salida).toContain('data-color="valor"');
    expect(salida).not.toContain("calor-dentro");
    expect(salida).toContain("No hay consigna guardada en este periodo: se colorea por su valor.");
    const vpd = mapaDeCalor(puntos, "vpd", ventana, MADRID);
    const escalaVpd = escalaCalor(vpd.filas.flatMap((f) => f.celdas.flatMap((c) => (c.v === null ? [] : [c.v]))), 2);
    expect(html("consigna", vpd, escalaVpd)).toContain("Esta magnitud no tiene consigna: se colorea por su valor.");
  });

  it("lleva un resumen en texto ligado a la tabla y la tabla con las cifras, con la media de cada hora", () => {
    const salida = html("valor");
    expect(salida).toContain('<p class="resumen-serie" id="resumen-hr-caja1">De media entre todos los días, la hora más baja es la de las 16:00 (82,0 %) y la más alta la de las 03:00 (92,5 %).');
    expect(salida).toContain("La hora que más veces estuvo fuera: las 03:00 (1 de 2 días).");
    expect(salida).toContain('<details class="tabla-grafica"><summary>Ver los datos en una tabla (media de cada hora)</summary>');
    expect(salida).toMatch(/<th scope="row">mar, 1 dic<\/th><td>90,0<\/td><td>90,0<\/td><td>90,0<\/td><td>95,0<\/td>/);
    expect(salida).toMatch(/<tfoot><tr><th scope="row">Media<\/th><td>90,0<\/td>/);
  });

  it("el día de cambio de hora rotula la hora que no existió, también en la leyenda", () => {
    const d = instanteLocal(2026, 3, 29, 0, MADRID);
    const h = instanteLocal(2026, 3, 30, 0, MADRID);
    const m = mapaDeCalor(horas(d, h), "humedad", { desde_s: d, hasta_s: h }, MADRID);
    const salida = html("valor", m, escalaCalor([90], 1));
    expect(salida).toContain('<td class="calor-no-existe" data-celda="no-existe" title="dom, 29 mar, 02:00: esa hora no existió (cambio de hora)"');
    expect(salida).toContain("hora que no existió (cambio de hora)</li>");
    expect(salida).toMatch(/<td>90,0<\/td><td>no existió<\/td>/);
  });

  it("sin datos lo dice en texto y no pone tabla", () => {
    const salida = html("valor", mapaDeCalor([], "humedad", ventana, MADRID), null);
    expect(salida).toContain("Sin datos en este periodo.</p>");
    expect(salida).not.toContain("<table");
    expect(salida).not.toContain("<details");
  });
});

describe("GraficaDistribucion accesible", () => {
  const muestras: Muestra[] = [
    { v: 80, n: 10, posicion: "debajo" },
    { v: 88, n: 30, posicion: "dentro" },
    { v: 90, n: 40, posicion: "dentro" },
    { v: 92, n: 15, posicion: "dentro" },
    { v: 95, n: 5, posicion: "encima" },
  ];
  const intervalos = intervalosPara(80, 95, 1, 4);
  const barras = histograma(muestras, intervalos);
  const html = (extra: Partial<Parameters<typeof GraficaDistribucion>[0]> = {}) =>
    renderToStaticMarkup(
      createElement(GraficaDistribucion, {
        id: "humedad-e1",
        titulo: "Humedad relativa · caja1",
        magnitud: "humedad",
        cifras: distribucion(muestras),
        barras,
        intervalos,
        barraMaxima: 55,
        franja: { tipo: "banda", abajo: 87, arriba: 93 },
        ...extra,
      }),
    );

  it("una barra por intervalo con datos, la franja de la consigna y la mediana y los percentiles rotulados", () => {
    const salida = html();
    expect(salida.match(/<rect class="barra-distribucion"/g)).toHaveLength(4);
    expect(salida).toContain("<title>De 90,0 a 95,0 %: 55 % del tiempo</title>");
    expect(salida.match(/class="banda"/g)).toHaveLength(1);
    expect(salida.match(/class="objetivo"/g)).toHaveLength(2);
    expect(salida).toContain("P5<!-- --> <!-- -->80,0</text>");
    expect(salida).toContain("mediana<!-- --> <!-- -->90,0</text>");
    expect(salida).toContain("P95<!-- --> <!-- -->92,0</text>");
    expect(salida).toContain('aria-label="Humedad relativa · caja1: histograma del tiempo en cada valor, con la franja de la consigna, la mediana y los percentiles 5 y 95"');
  });

  it("lleva el resumen en texto ligado al SVG, con el tiempo dentro, por encima y por debajo", () => {
    const salida = html();
    expect(salida).toContain('aria-describedby="resumen-humedad-e1"');
    expect(salida).toContain(
      '<p class="resumen-serie" id="resumen-humedad-e1">Dentro de la consigna el 85 % del tiempo, por encima el 5,0 % y por debajo el 10 %. Mediana 90,0 %; el 90 % del tiempo estuvo entre 80,0 % (percentil 5) y 92,0 % (percentil 95). Consigna marcada: 87,0–93,0 %.</p>',
    );
  });

  it("lleva la tabla con el tiempo de cada intervalo", () => {
    const salida = html();
    expect(salida).toContain('<details class="tabla-grafica"><summary>Ver los datos en una tabla (tiempo en cada intervalo)</summary>');
    expect([...salida.matchAll(/<th scope="row">de (?:<!-- -->)?([\d,]+)(?:<!-- -->)? a (?:<!-- -->)?([\d,]+)<\/th><td>([^<]+)<\/td>/g)].map((m) => m.slice(1))).toEqual([
      ["80,0", "85,0", "10 %"],
      ["85,0", "90,0", "30 %"],
      ["90,0", "95,0", "55 %"],
      ["95,0", "100,0", "5,0 %"],
    ]);
  });

  it("un máximo es una línea, y sin consigna no se dibuja ninguna", () => {
    const co2 = html({ magnitud: "co2", franja: { tipo: "maximo", maximo: 800 }, intervalos: { desde: 600, paso: 100, n: 4 } });
    expect(co2).toContain('class="grafica grafica-distribucion co2"');
    expect(co2.match(/class="maximo"/g)).toHaveLength(1);
    expect(co2).not.toContain('class="banda"');
    expect(co2).toContain("Consigna marcada: máximo 800 ppm.");
    const sin = html({ franja: null });
    expect(sin).not.toContain('class="banda"');
    expect(sin).not.toContain("Consigna marcada");
  });

  it("avisa si la consigna cambió o si parte sale de medias horarias", () => {
    expect(html({ variasConsignas: true })).toContain("la que más tiempo estuvo puesta: cambió en el periodo");
    expect(html({ recortado: true })).toContain("ahí cuentan las medias de cada hora");
  });

  it("sin datos lo dice en texto y no pone tabla ni barras", () => {
    const salida = html({ cifras: distribucion([]), barras: [], intervalos: null, franja: null });
    expect(salida).toContain('aria-label="Humedad relativa · caja1: sin datos en este periodo"');
    expect(salida).toContain("Sin datos en este periodo.</p>");
    expect(salida).not.toContain("<details");
    expect(salida).not.toContain("barra-distribucion");
  });
});

// --- Contraste de la escala de color --------------------------------------------------------

function luminancia(hex: string): number {
  const c = hex.replace("#", "");
  const largo = c.length === 3 ? c.split("").map((x) => x + x).join("") : c;
  const [r, g, b] = [0, 2, 4].map((i) => {
    const v = parseInt(largo.slice(i, i + 2), 16) / 255;
    return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contraste(a: string, b: string): number {
  const [x, y] = [luminancia(a), luminancia(b)].sort((m, n) => n - m);
  return (x + 0.05) / (y + 0.05);
}

describe("escala de color del mapa, en claro y en oscuro", () => {
  const css = leerEstilos().replace(/\/\*[\s\S]*?\*\//g, "");
  const claro = new Map([...css.matchAll(/--([\w-]+):\s*(#[0-9a-fA-F]{3,6})\s*;/g)].map((m) => [m[1], m[2]]));
  const oscuro = new Map(
    [...css.matchAll(/--([\w-]+):\s*light-dark\(\s*#[0-9a-fA-F]{3,6}\s*,\s*(#[0-9a-fA-F]{3,6})\s*\)\s*;/g)].map((m) => [m[1], m[2]]),
  );
  const temas = [
    ["claro", claro],
    ["oscuro", oscuro],
  ] as const;
  const pasos = Array.from({ length: PASOS_CALOR }, (_, i) => `calor-${i + 1}`);

  it.each(temas)("tema %s: hay un color por paso", (_, variables) => {
    for (const p of pasos) expect(variables.get(p)).toMatch(/^#[0-9a-f]{6}$/i);
  });

  it.each(temas)("tema %s: un solo tono, y cada paso se aleja más del papel que el anterior", (_, variables) => {
    const papel = variables.get("papel")!;
    const lejos = pasos.map((p) => contraste(variables.get(p)!, papel));
    for (let i = 1; i < lejos.length; i++) expect(lejos[i]).toBeGreaterThan(lejos[i - 1]);
    // Mismo tono: en todos los pasos el azul es el canal mayor y el rojo el menor.
    for (const p of pasos) {
      const [r, g, b] = [1, 3, 5].map((i) => parseInt(variables.get(p)!.slice(i, i + 2), 16));
      expect(b).toBeGreaterThanOrEqual(g);
      expect(g).toBeGreaterThanOrEqual(r);
    }
  });

  it.each(temas)("tema %s: pasos contiguos (y el primero con el papel) se distinguen por luminosidad, al menos 1,3:1", (_, variables) => {
    const escala = [variables.get("papel")!, ...pasos.map((p) => variables.get(p)!)];
    for (let i = 1; i < escala.length; i++) expect(contraste(escala[i], escala[i - 1])).toBeGreaterThanOrEqual(1.3);
  });

  it.each(temas)("tema %s: el paso más intenso llega a 3:1 sobre el papel, y la flecha de fuera de consigna a 4,5:1 sobre él", (_, variables) => {
    expect(contraste(variables.get("calor-5")!, variables.get("papel")!)).toBeGreaterThanOrEqual(4.5);
    // «Dentro» (el paso más claro) y «fuera» (el más intenso) no se confunden.
    expect(contraste(variables.get("calor-5")!, variables.get("calor-1")!)).toBeGreaterThanOrEqual(3);
  });

  it("las celdas usan las variables de la escala, y conservan su color con colores forzados", () => {
    for (const p of pasos) expect(css).toMatch(new RegExp(String.raw`\.${p}\s*\{\s*background:\s*var\(--${p}\);`));
    expect(css).toMatch(/\.calor-encima,\s*\.calor-debajo\s*\{\s*background:\s*var\(--calor-5\);\s*color:\s*var\(--papel\);/);
    expect(css).toMatch(/\.mapa-calor td,\s*\.muestra-calor\s*\{\s*forced-color-adjust:\s*none;/);
    expect(css).toMatch(/\.mapa-calor td:focus-visible\s*\{\s*outline:/);
  });
});
