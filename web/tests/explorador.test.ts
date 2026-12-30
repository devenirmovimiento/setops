// Explorador de gráficas (/graficas): el estado en la dirección, la resolución según el
// rango, el acercamiento, las series de cada magnitud, las marcas, la tabla alternativa, lo
// que se lee de la base (cajas, cultivos con traslado, retención), el CSV de lo que se ve
// y la página (formulario sin JavaScript, gráficas juntas o separadas y su alternativa en texto).

import { createElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const galletas = vi.hoisted(() => new Map<string, string>());
vi.mock("next/headers", () => ({
  cookies: async () => ({ get: (n: string) => (galletas.has(n) ? { value: galletas.get(n) } : undefined) }),
  headers: async () => new Headers(),
}));
vi.mock("next/navigation", async (original) => ({
  ...(await original<typeof import("next/navigation")>()),
  usePathname: () => "/graficas",
  useRouter: () => ({ refresh: () => {}, push: () => {}, replace: () => {} }),
}));

import type { DatabaseSync } from "node:sqlite";
import { anotar, crearCultivo, eliminarAnotacion, moverCultivo } from "@/lib/cultivos";
import { abrirBaseDeDatos } from "@/lib/db";
import {
  agruparLimites,
  nombresDeLimite,
  ESTILOS_SERIE,
  IDS_MAGNITUD,
  MAGNITUDES,
  MARCAS_MAXIMAS,
  COOKIE_CAJAS_GRAFICAS,
  MAX_CAJAS_REJILLA,
  MAX_ESTACIONES,
  cajasDePartida,
  cajasParaCookie,
  leerCajasDeCookie,
  PUNTOS_BANDA,
  PUNTOS_MAXIMOS,
  RESOLUCIONES,
  ZOOM_MINIMO_S,
  acercar,
  acotarMarcas,
  ajustarZoom,
  alejar,
  consignaDe,
  extremosDe,
  consultaExplorador,
  desplazar,
  enlaceAGraficas,
  enlaceExplorador,
  leerEstado,
  leerZoom,
  magnitudDe,
  marcasSinRepetir,
  nombreCortoSerie,
  ordenarSeries,
  resolucionBanda,
  resolucionPara,
  salidaDeSerie,
  serieDe,
  seriesConDato,
  tablaSeries,
  tramoArrastrado,
  valoresEje,
  type MarcaExplorador,
} from "@/lib/explorador";
import { cargarExplorador, csvExplorador, marcasExplorador, respuestaCsvExplorador } from "@/lib/explorador-datos";
import { etiquetaTiempo, marcasX } from "@/lib/grafica";
import { agregarHoras, guardarActividadExtras, type PuntoHistorico } from "@/lib/historico";
import { puntoRocio_c, vpd_kPa } from "@/lib/psicrometria";
import { instanteLocal } from "@/lib/zona-horaria";

const MADRID = "Europe/Madrid";
const DIA = 86_400;
const HORA = 3_600;
/** 4 de diciembre de 2026, 12:00 en Madrid. */
const AHORA = instanteLocal(2026, 12, 4, 12, MADRID);

const punto = (t: number, extra: Partial<PuntoHistorico> = {}): PuntoHistorico => ({
  t,
  temperatura_c: null,
  humedad_pct: null,
  co2_ppm: null,
  sustrato_c: null,
  luz_lux: null,
  suelo_1_pct: null,
  suelo_2_pct: null,
  ph: null,
  ec_us_cm: null, temperatura_2_c: null, humedad_2_pct: null,
  hr_objetivo_pct: null,
  hr_banda_pct: null,
  co2_maximo_ppm: null,
  t_objetivo_c: null,
  t_banda_c: null,
  atomizador_a_on: null,
  atomizador_b_on: null,
  ventilador_on: null,
  calentador_on: null,
  ...extra,
});

describe("estado en la dirección", () => {
  it("sin parámetros: todas las cajas, las tres magnitudes de siempre y el rango por defecto", () => {
    expect(leerEstado({})).toEqual({
      tipo: "lineas",
      color: "valor",
      estaciones: [],
      cultivo: null,
      magnitudes: ["humedad", "temperatura", "co2"],
      rango: null,
      desde: null,
      hasta: null,
      zoom: null,
      modo: "juntas",
      marcas: true,
      medidas: false,
      consigna: true,
      detalle: false,
    });
  });

  it("lee listas con comas o repetidas (como las manda el formulario de casillas), sin repetidos", () => {
    const e = leerEstado({ e: ["2", "1,2"], m: ["vpd", "humedad,rocio"], r: "7d", modo: "separadas", marcas: "no", consigna: "no" });
    expect(e.estaciones).toEqual([2, 1]);
    // Las magnitudes, en su orden fijo y no en el de la dirección.
    expect(e.magnitudes).toEqual(["humedad", "vpd", "rocio"]);
    expect(e).toMatchObject({ rango: "7d", modo: "separadas", marcas: false, consigna: false });
  });

  it("lo que no vale se ignora en vez de romper el enlace", () => {
    const e = leerEstado({ e: "0,x,3,-1", m: "nada", r: "siempre", z: "10-5", c: "abc", modo: "otra" });
    expect(e.estaciones).toEqual([3]);
    expect(e.magnitudes).toEqual(["humedad", "temperatura", "co2"]);
    expect(e).toMatchObject({ rango: null, zoom: null, cultivo: null, modo: "juntas" });
    // Más de seis no se superponen: pasan a una minigráfica por caja. Los demás tipos se quedan en seis.
    expect(leerEstado({ e: "1,2,3,4,5,6" }).tipo).toBe("lineas");
    expect(leerEstado({ e: "1,2,3,4,5,6,7,8" })).toMatchObject({ tipo: "cajas", estaciones: [1, 2, 3, 4, 5, 6, 7, 8] });
    expect(leerEstado({ tipo: "calor", e: "1,2,3,4,5,6,7,8" }).estaciones).toHaveLength(MAX_ESTACIONES);
    expect(leerEstado({ e: Array.from({ length: 50 }, (_, i) => i + 1).join(",") }).estaciones).toHaveLength(MAX_CAJAS_REJILLA);
    expect(leerEstado({ c: "3", e: "1,2,3,4,5,6,7,8" }).tipo).toBe("lineas");
  });

  it("la actividad de una salida añadida se pide como salida:<id>, detrás de las magnitudes y por su id", () => {
    const e = leerEstado({ m: ["salida:luz,ventilador", "salida:atomizador_c", "humedad", "salida:luz"] });
    expect(e.magnitudes).toEqual(["humedad", "ventilador", "salida:atomizador_c", "salida:luz"]);
    // Los dos puntos se quedan a la vista en la dirección, y leerla da lo mismo.
    const consulta = consultaExplorador(e);
    expect(consulta).toBe("m=humedad,ventilador,salida:atomizador_c,salida:luz");
    expect(leerEstado(Object.fromEntries(new URLSearchParams(consulta)))).toEqual(e);
    // Como la manda el formulario de casillas (repetida y con los dos puntos escapados por el navegador).
    expect(leerEstado({ m: [...new URLSearchParams("m=co2&m=salida%3Aluz").getAll("m")] }).magnitudes).toEqual(["co2", "salida:luz"]);
    expect(enlaceAGraficas({ estaciones: [1], magnitudes: ["salida:luz", "co2"] })).toBe("/graficas?e=1&m=co2,salida:luz");
  });

  it("un id de salida mal escrito, o el de una de las cuatro de siempre, se ignora", () => {
    for (const m of ["salida:", "salida:Luz", "salida:1luz", "salida:a", "salida:luz;drop", "salida:luz%20", `salida:${"a".repeat(17)}`, "salida:ventilador", "foco", "salida:salida:luz"]) {
      expect(leerEstado({ m }).magnitudes, m).toEqual(["humedad", "temperatura", "co2"]);
    }
    expect(leerEstado({ m: "salida:__proto__,salida:constructor,vpd" }).magnitudes).toEqual(["vpd", "salida:constructor"]);
    expect(salidaDeSerie("salida:atomizador_c")).toBe("atomizador_c");
    expect(salidaDeSerie("humedad")).toBeNull();
    expect(salidaDeSerie(3)).toBeNull();
  });

  it("los enlaces de antes se leen igual que antes", () => {
    const viejo = "e=1,2&m=humedad,vpd,atomizador_a,calentador&r=7d&modo=separadas&z=10-5000";
    const e = leerEstado(Object.fromEntries(new URLSearchParams(viejo)));
    expect(e.magnitudes).toEqual(["humedad", "vpd", "atomizador_a", "calentador"]);
    expect(consultaExplorador(e)).toBe(viejo);
  });

  it("de las salidas pedidas quedan las que tienen dato en las cajas; si no queda nada, las de por defecto", () => {
    expect(seriesConDato(["humedad", "salida:atomizador_c", "salida:luz"], ["luz"])).toEqual(["humedad", "salida:luz"]);
    expect(seriesConDato(["salida:luz"], [])).toEqual(["humedad", "temperatura", "co2"]);
    expect(ordenarSeries(["salida:luz", "co2", "salida:atomizador_c", "humedad", "salida:luz"])).toEqual(["humedad", "co2", "salida:atomizador_c", "salida:luz"]);
  });

  it("con r0 y las fechas cambiadas sin tocar el radio, el rango es el libre; si cambió el radio, gana el radio", () => {
    const f = { desde: "2026-11-01", hasta: "2026-11-10" };
    // «24 h» marcado, fechas nuevas: el tramo.
    expect(leerEstado({ r: "24h", r0: "24h", desde0: "", hasta0: "", ...f })).toMatchObject({ rango: "libre", ...f });
    // Sin ningún radio marcado, igual.
    expect(leerEstado({ r0: "", desde0: "", hasta0: "", ...f }).rango).toBe("libre");
    // Con un libre puesto, marcar «7 días» vuelve a 7 días y las fechas no cuentan.
    expect(leerEstado({ r: "7d", r0: "libre", ...f, desde0: f.desde, hasta0: f.hasta })).toMatchObject({
      rango: "7d",
      desde: null,
      hasta: null,
    });
    // Sin cambios, el radio se queda; con el libre y una fecha cambiada, sigue libre.
    expect(leerEstado({ r: "30d", r0: "30d", desde: "", hasta: "", desde0: "", hasta0: "" }).rango).toBe("30d");
    expect(leerEstado({ r: "libre", r0: "libre", desde: "2026-11-02", hasta: f.hasta, desde0: f.desde, hasta0: f.hasta })).toMatchObject({
      rango: "libre",
      desde: "2026-11-02",
    });
    // Los campos de partida no salen en la dirección.
    const e = leerEstado({ r: "24h", r0: "24h", desde0: "", hasta0: "", ...f });
    expect(consultaExplorador(e)).not.toMatch(/r0|desde0|hasta0/);
    // Enlaces antiguos: igual que siempre.
    expect(leerEstado({ r: "libre", ...f })).toMatchObject({ rango: "libre", ...f });
    expect(leerEstado(f)).toMatchObject({ rango: "libre", ...f });
  });

  it("con fechas y sin rango, el rango es el libre; con un rango rápido, las fechas no cuentan", () => {
    expect(leerEstado({ desde: "2026-11-01", hasta: "2026-11-10" })).toMatchObject({
      rango: "libre",
      desde: "2026-11-01",
      hasta: "2026-11-10",
    });
    // El formulario manda siempre los dos campos de fecha, vacíos o no.
    expect(leerEstado({ r: "30d", desde: "2026-11-01", hasta: "" })).toMatchObject({ rango: "30d", desde: null, hasta: null });
    expect(leerEstado({ r: "24h", desde: "", hasta: "" }).rango).toBe("24h");
  });

  it("«todo el cultivo» solo vale con un cultivo", () => {
    expect(leerEstado({ r: "cultivo" }).rango).toBeNull();
    expect(leerEstado({ r: "cultivo", c: "4" })).toMatchObject({ rango: "cultivo", cultivo: 4 });
    // El select manda `c=` vacío cuando no se elige ninguno.
    expect(leerEstado({ c: "", e: "1" })).toMatchObject({ cultivo: null, estaciones: [1] });
  });

  it("la consulta reproduce el estado: leerla da lo mismo, siempre en el mismo orden", () => {
    const estado = leerEstado({
      m: "co2,humedad",
      e: "3,1",
      desde: "2026-11-01",
      hasta: "2026-11-10",
      z: "1795000000-1795003600",
      modo: "separadas",
      marcas: "no",
      detalle: "si",
    });
    const consulta = consultaExplorador(estado);
    expect(consulta).toBe(
      "e=3,1&m=humedad,co2&r=libre&desde=2026-11-01&hasta=2026-11-10&modo=separadas&marcas=no&detalle=si&z=1795000000-1795003600",
    );
    expect(leerEstado(Object.fromEntries(new URLSearchParams(consulta)))).toEqual(estado);
    expect(enlaceExplorador(estado, { zoom: null, detalle: false })).toBe(
      "/graficas?e=3,1&m=humedad,co2&r=libre&desde=2026-11-01&hasta=2026-11-10&modo=separadas&marcas=no",
    );
    // Con un cultivo, las cajas no van: las pone él.
    expect(consultaExplorador({ ...estado, cultivo: 7, rango: "cultivo", zoom: null, detalle: false })).toBe(
      "c=7&m=humedad,co2&r=cultivo&modo=separadas&marcas=no",
    );
  });

  it("los enlaces de entrada: una caja con su rango, o un cultivo entero", () => {
    expect(enlaceAGraficas({ estaciones: [3], rango: "7d" })).toBe("/graficas?e=3&m=humedad,temperatura,co2&r=7d");
    expect(enlaceAGraficas({ estaciones: [3] })).toBe("/graficas?e=3&m=humedad,temperatura,co2");
    expect(enlaceAGraficas({ cultivo: 5 })).toBe("/graficas?c=5&m=humedad,temperatura,co2");
    // Un rato suyo: su tramo de días y acercado a él.
    const deUnRato = enlaceAGraficas({ cultivo: 5, magnitudes: ["temperatura"], desde: "2026-12-01", hasta: "2026-12-02", zoom: { desde_s: 100, hasta_s: 200 } });
    const parametros = Object.fromEntries(new URL(deUnRato, "http://x").searchParams);
    expect(leerEstado(parametros)).toMatchObject({ cultivo: 5, magnitudes: ["temperatura"], desde: "2026-12-01", hasta: "2026-12-02", zoom: { desde_s: 100, hasta_s: 200 } });
  });

  it("leerZoom pide dos instantes en orden", () => {
    expect(leerZoom("100-200")).toEqual({ desde_s: 100, hasta_s: 200 });
    for (const malo of [null, "", "200-100", "100-100", "a-b", "100", "100-200-300"]) expect(leerZoom(malo)).toBeNull();
  });
});

describe("resolución según el rango", () => {
  const cubo = (dias: number, series = 1, recortado = false) => {
    const r = resolucionPara(dias * DIA, series, recortado);
    return `${r.fuente}:${r.cubo_s}`;
  };

  it("lecturas por minuto, medias de 10 y 30 min, de 3 h y diarias, como el histórico de una estación", () => {
    expect(cubo(1)).toBe("lecturas:60");
    expect(cubo(2)).toBe("lecturas:60");
    expect(cubo(7)).toBe("lecturas:600");
    expect(cubo(30)).toBe("lecturas:1800");
    expect(cubo(90)).toBe("horas:10800");
    expect(cubo(365)).toBe("horas:86400");
    expect(cubo(5 * 366)).toBe("horas:86400");
    // Un tramo acercado de una hora, dentro de un año, vuelve a verse por minutos.
    expect(cubo(1 / 24)).toBe("lecturas:60");
  });

  it("si la retención ya borró las lecturas por minuto, medias horarias como muy fino", () => {
    expect(cubo(1, 1, true)).toBe("horas:3600");
    expect(cubo(30, 1, true)).toBe("horas:3600");
    expect(cubo(90, 1, true)).toBe("horas:10800");
  });

  it("con muchas cajas baja la resolución para no pasar del tope de puntos", () => {
    // 24 h por minuto son 1440 puntos por caja: con seis cajas ya no caben.
    expect(cubo(1, 4)).toBe("lecturas:60");
    expect(cubo(1, 6)).toBe("lecturas:600");
    expect(cubo(30, 6)).toBe("horas:3600");
    for (const series of [1, 2, 4, 6]) {
      for (const dias of [0.01, 1, 2, 7, 10, 31, 90, 120, 365, 800]) {
        const r = resolucionPara(dias * DIA, series);
        if (r !== RESOLUCIONES.at(-1)) expect(((dias * DIA) / r.cubo_s) * series, `${dias} d, ${series}`).toBeLessThanOrEqual(PUNTOS_MAXIMOS);
      }
    }
  });
});

describe("resolución de la vista de banda (la de por defecto)", () => {
  const cubo = (dias: number, recortado = false) => {
    const r = resolucionBanda(dias * DIA, recortado);
    return `${r.fuente}:${r.cubo_s}`;
  };

  it("medias de 10 min en 24 h, horarias en 7 días, de 3 h en 30 días y diarias en 90 días y un año", () => {
    expect(cubo(1)).toBe("lecturas:600");
    expect(cubo(7)).toBe("horas:3600");
    expect(cubo(30)).toBe("horas:10800");
    expect(cubo(90)).toBe("horas:86400");
    expect(cubo(365)).toBe("horas:86400");
    // Al acercar baja sola hasta el minuto a minuto: unas 5 h o menos.
    expect(cubo(5 / 24)).toBe("lecturas:60");
    expect(cubo(6 / 24)).toBe("lecturas:600");
  });

  it("nunca pasa de PUNTOS_BANDA por serie (salvo las diarias, lo más grueso) y respeta la retención", () => {
    for (const dias of [0.01, 0.2, 1, 2, 7, 10, 31, 90, 120, 365, 800]) {
      const r = resolucionBanda(dias * DIA);
      if (r !== RESOLUCIONES.at(-1)) expect((dias * DIA) / r.cubo_s, `${dias} d`).toBeLessThanOrEqual(PUNTOS_BANDA);
    }
    expect(cubo(1, true)).toBe("horas:3600");
    expect(cubo(0.1, true)).toBe("horas:3600");
  });
});

describe("acercar, alejar y desplazar", () => {
  const rango = { desde_s: 1_000_000, hasta_s: 1_000_000 + 10 * DIA };

  it("el acercamiento se recorta al rango; fuera de él o si lo abarca entero, no hay", () => {
    expect(ajustarZoom(null, rango)).toBeNull();
    expect(ajustarZoom({ desde_s: 0, hasta_s: rango.desde_s + DIA }, rango)).toEqual({ desde_s: rango.desde_s, hasta_s: rango.desde_s + DIA });
    expect(ajustarZoom({ desde_s: 0, hasta_s: 500 }, rango)).toBeNull();
    expect(ajustarZoom({ desde_s: 0, hasta_s: rango.hasta_s + 5 }, rango)).toBeNull();
  });

  it("nunca queda más estrecho que diez minutos, ni se sale del rango al ensancharlo", () => {
    const z = ajustarZoom({ desde_s: rango.desde_s + 5_000, hasta_s: rango.desde_s + 5_060 }, rango)!;
    expect(z.hasta_s - z.desde_s).toBe(ZOOM_MINIMO_S);
    expect(z.desde_s).toBeLessThanOrEqual(rango.desde_s + 5_000);
    const alBorde = ajustarZoom({ desde_s: rango.hasta_s - 30, hasta_s: rango.hasta_s }, rango)!;
    expect(alBorde).toEqual({ desde_s: rango.hasta_s - ZOOM_MINIMO_S, hasta_s: rango.hasta_s });
  });

  it("acercar deja la mitad alrededor del centro, y alejar deshace el paso", () => {
    const a = acercar(rango, rango)!;
    expect(a).toEqual({ desde_s: rango.desde_s + 2.5 * DIA, hasta_s: rango.desde_s + 7.5 * DIA });
    // Alejar desde la mitad vuelve al rango entero: ya no hay acercamiento.
    expect(alejar(a, rango)).toBeNull();
    const b = acercar(a, rango)!;
    expect(alejar(b, rango)).toEqual(a);
    // En el mínimo ya no se acerca más.
    expect(acercar({ desde_s: rango.desde_s, hasta_s: rango.desde_s + ZOOM_MINIMO_S }, rango)).toBeNull();
  });

  it("alejar junto a un borde no se sale del rango", () => {
    const pegado = { desde_s: rango.desde_s, hasta_s: rango.desde_s + DIA };
    expect(alejar(pegado, rango)).toEqual({ desde_s: rango.desde_s, hasta_s: rango.desde_s + 2 * DIA });
  });

  it("desplazar mueve medio ancho, se para en los bordes y conserva el ancho", () => {
    const v = { desde_s: rango.desde_s + 4 * DIA, hasta_s: rango.desde_s + 6 * DIA };
    expect(desplazar(v, rango, -1)).toEqual({ desde_s: rango.desde_s + 3 * DIA, hasta_s: rango.desde_s + 5 * DIA });
    expect(desplazar(v, rango, 1)).toEqual({ desde_s: rango.desde_s + 5 * DIA, hasta_s: rango.desde_s + 7 * DIA });
    const casi = { desde_s: rango.hasta_s - 2.5 * DIA, hasta_s: rango.hasta_s - 0.5 * DIA };
    expect(desplazar(casi, rango, 1)).toEqual({ desde_s: rango.hasta_s - 2 * DIA, hasta_s: rango.hasta_s });
    expect(desplazar({ desde_s: rango.hasta_s - 2 * DIA, hasta_s: rango.hasta_s }, rango, 1)).toBeNull();
    expect(desplazar({ desde_s: rango.desde_s, hasta_s: rango.desde_s + DIA }, rango, -1)).toBeNull();
  });

  it("el tramo arrastrado sale de las dos posiciones, en cualquier orden; un clic no acerca", () => {
    const v = { desde_s: 0, hasta_s: 1_000 };
    expect(tramoArrastrado(v, 0.25, 0.75)).toEqual({ desde_s: 250, hasta_s: 750 });
    expect(tramoArrastrado(v, 0.75, 0.25)).toEqual({ desde_s: 250, hasta_s: 750 });
    expect(tramoArrastrado(v, -0.5, 0.5)).toEqual({ desde_s: 0, hasta_s: 500 });
    expect(tramoArrastrado(v, 0.5, 0.505)).toBeNull();
  });
});

describe("series de cada magnitud", () => {
  const puntos = [
    punto(0, { temperatura_c: 20, humedad_pct: 90, co2_ppm: 700, sustrato_c: 22, ventilador_on: 0.25, hr_objetivo_pct: 90, hr_banda_pct: 5, co2_maximo_ppm: 800 }),
    punto(60, { temperatura_c: 21, humedad_pct: null, ventilador_on: 0 }),
    punto(120),
  ];

  it("las medidas salen de su campo; el VPD y el punto de rocío, de la temperatura y la humedad", () => {
    expect(serieDe(puntos, "humedad")).toEqual([{ t: 0, v: 90 }, { t: 60, v: null }, { t: 120, v: null }]);
    expect(serieDe(puntos, "co2").map((p) => p.v)).toEqual([700, null, null]);
    expect(serieDe(puntos, "sustrato").map((p) => p.v)).toEqual([22, null, null]);
    expect(serieDe(puntos, "vpd").map((p) => p.v)).toEqual([vpd_kPa(20, 90), null, null]);
    expect(serieDe(puntos, "rocio").map((p) => p.v)).toEqual([puntoRocio_c(20, 90), null, null]);
  });

  it("la actividad de una salida es el tanto por ciento del tiempo encendida", () => {
    expect(serieDe(puntos, "ventilador").map((p) => p.v)).toEqual([25, 0, null]);
    expect(serieDe(puntos, "calentador").map((p) => p.v)).toEqual([null, null, null]);
    expect(MAGNITUDES.ventilador.unidad).toBe("%");
  });

  it("la de una salida añadida: su nombre, en %, de 0 a 100, sin consigna ni banda, y vacía donde la caja no la tiene", () => {
    const conLuz = [punto(0, { salidas: { luz: 0.5, atomizador_c: 0 } }), punto(60, { salidas: { luz: null } }), punto(120)];
    expect(serieDe(conLuz, "salida:luz")).toEqual([{ t: 0, v: 50 }, { t: 60, v: null }, { t: 120, v: null }]);
    expect(serieDe(conLuz, "salida:atomizador_c").map((p) => p.v)).toEqual([0, null, null]);
    // Una caja sin esa salida (sus puntos no traen `salidas`): todo sin dato, no un cero.
    expect(serieDe(puntos, "salida:luz").map((p) => p.v)).toEqual([null, null, null]);
    // Ni los nombres raros de un objeto dan un valor.
    expect(serieDe(conLuz, "salida:constructor").map((p) => p.v)).toEqual([null, null, null]);
    expect(magnitudDe("salida:atomizador_c")).toMatchObject({
      titulo: "Actividad de la salida Atomizador C",
      unidad: "%",
      decimales: 0,
      dominio: [0, 100],
      columna: "salida_atomizador_c_pct",
      consigna: { tipo: "ninguna" },
    });
    expect(nombreCortoSerie("salida:ventilador_int")).toBe("Ventilador interior");
    expect(nombreCortoSerie("co2")).toBe("CO₂");
    expect(consignaDe(conLuz, "salida:luz")).toBeNull();
    expect(extremosDe(conLuz, "salida:luz")).toBeNull();
    // El eje abarca siempre de 0 a 100, también sin ningún dato.
    expect(valoresEje(puntos, "salida:luz")).toEqual([0, 100]);
    // La columna lleva prefijo: una salida no pisa la de otra magnitud.
    expect(IDS_MAGNITUD.map((m) => MAGNITUDES[m].columna)).not.toContain(magnitudDe("salida:humedad").columna);
    expect(magnitudDe("ventilador")).toBe(MAGNITUDES.ventilador);
  });

  it("la consigna: banda en humedad y temperatura, máximo en CO₂ y nada en las demás", () => {
    expect(consignaDe(puntos, "humedad")).toEqual([
      { t: 0, v: 90, arriba: 95, abajo: 85 },
      { t: 60, v: null, arriba: 0, abajo: 0 },
      { t: 120, v: null, arriba: 0, abajo: 0 },
    ]);
    expect(consignaDe(puntos, "co2")![0]).toEqual({ t: 0, v: 800, arriba: 800, abajo: 800 });
    for (const m of ["vpd", "rocio", "sustrato", "ventilador"] as const) expect(consignaDe(puntos, m)).toBeNull();
  });

  it("están todas las magnitudes y las cuatro salidas, cada una con su columna de CSV distinta", () => {
    expect(IDS_MAGNITUD).toEqual(["humedad", "temperatura", "co2", "vpd", "rocio", "sustrato", "micelio", "luz", "suelo_1", "suelo_2", "ph", "ec", "dli", "temperatura_2", "humedad_2", "atomizador_a", "atomizador_b", "ventilador", "calentador"]);
    expect(new Set(IDS_MAGNITUD.map((m) => MAGNITUDES[m].columna)).size).toBe(IDS_MAGNITUD.length);
    // Tantos trazos y marcadores distintos como cajas se pueden ver a la vez.
    expect(ESTILOS_SERIE).toHaveLength(MAX_ESTACIONES);
    expect(new Set(ESTILOS_SERIE.map((e) => e.trazo)).size).toBe(MAX_ESTACIONES);
    expect(new Set(ESTILOS_SERIE.map((e) => e.marcador)).size).toBe(MAX_ESTACIONES);
  });
});

describe("marcas", () => {
  const marca = (t: number, tipo: MarcaExplorador["tipo"], texto = "x", estacion_id = 1): MarcaExplorador => ({ t, tipo, texto, estacion_id });

  it("si caben todas, van por orden de tiempo", () => {
    const r = acotarMarcas([marca(30, "nota"), marca(10, "alerta"), marca(20, "fase")]);
    expect(r.omitidas).toBe(0);
    expect(r.marcas.map((m) => m.t)).toEqual([10, 20, 30]);
  });

  it("si sobran, se quedan las fases y las cosechas antes que las alertas y las notas, y de cada tipo las últimas", () => {
    const muchas = [
      ...Array.from({ length: 5 }, (_, i) => marca(100 + i, "nota")),
      ...Array.from({ length: 4 }, (_, i) => marca(200 + i, "alerta")),
      marca(50, "fase"),
      marca(60, "cosecha"),
    ];
    const r = acotarMarcas(muchas, 4);
    expect(r.omitidas).toBe(7);
    expect(r.marcas.map((m) => `${m.tipo}@${m.t}`)).toEqual(["fase@50", "cosecha@60", "alerta@202", "alerta@203"]);
    expect(acotarMarcas(Array.from({ length: MARCAS_MAXIMAS + 3 }, (_, i) => marca(i, "nota"))).omitidas).toBe(3);
  });

  it("en una gráfica con varias cajas, la misma marca (un traslado) sale una vez", () => {
    const traslado = "Traslado de «A»: de caja1 a caja2";
    expect(
      marcasSinRepetir([marca(10, "traslado", traslado, 1), marca(10, "traslado", traslado, 2), marca(10, "nota", "otra", 2)]).map(
        (m) => m.tipo,
      ),
    ).toEqual(["traslado", "nota"]);
  });
});

describe("tabla alternativa", () => {
  const cada = (desde: number, hasta: number, paso: number, v: (t: number) => number | null) =>
    Array.from({ length: Math.floor((hasta - desde) / paso) }, (_, i) => ({ t: desde + i * paso, v: v(desde + i * paso) }));
  const medianoche = instanteLocal(2026, 12, 3, 0, MADRID);

  it("con un día por minuto, una fila por hora con la media de cada caja", () => {
    const visible = { desde_s: medianoche, hasta_s: medianoche + DIA };
    const t = tablaSeries(
      [cada(medianoche, medianoche + 2 * HORA, 60, (x) => (x < medianoche + HORA ? 10 : 20)), cada(medianoche + HORA, medianoche + 2 * HORA, 60, () => 5)],
      visible,
      60,
      MADRID,
    );
    expect(t.periodo).toBe("hora");
    expect(t.filas.map((f) => [f.etiqueta, f.medias])).toEqual([
      ["3 dic, 00:00", [10, null]],
      ["3 dic, 01:00", [20, 5]],
    ]);
  });

  it("con rangos largos pasa a días y a meses para no dar miles de filas", () => {
    const tresMeses = { desde_s: medianoche - 90 * DIA, hasta_s: medianoche };
    const dias = tablaSeries([cada(tresMeses.desde_s, tresMeses.hasta_s, 3 * HORA, () => 1)], tresMeses, 3 * HORA, MADRID);
    expect(dias.periodo).toBe("dia");
    expect(dias.filas.length).toBeGreaterThanOrEqual(90);
    expect(dias.filas.length).toBeLessThanOrEqual(91);
    const tresAnios = { desde_s: medianoche - 1_095 * DIA, hasta_s: medianoche };
    const meses = tablaSeries([cada(tresAnios.desde_s, tresAnios.hasta_s, DIA, () => 1)], tresAnios, DIA, MADRID);
    expect(meses.periodo).toBe("mes");
    expect(meses.filas.length).toBeLessThanOrEqual(37);
    expect(meses.filas.at(-1)!.etiqueta).toBe("diciembre de 2026");
  });

  it("los periodos sin ningún dato no salen", () => {
    const visible = { desde_s: medianoche, hasta_s: medianoche + DIA };
    expect(tablaSeries([cada(medianoche, medianoche + HORA, 60, () => null)], visible, 60, MADRID).filas).toEqual([]);
  });
});

describe("eje del tiempo en tramos cortos y largos", () => {
  const hora = (h: number, m = 0) => instanteLocal(2026, 12, 3, h, MADRID) + m * 60;
  const reloj = (t: number) => etiquetaTiempo(t, HORA, MADRID);

  it("media hora: cada 5 minutos; dos horas: cada cuarto; ocho horas: cada hora en punto", () => {
    expect(marcasX(hora(10, 2), hora(10, 32), MADRID).map(reloj)).toEqual(["10:05", "10:10", "10:15", "10:20", "10:25", "10:30"]);
    expect(marcasX(hora(10), hora(12), MADRID).map(reloj)).toEqual(["10:00", "10:15", "10:30", "10:45", "11:00", "11:15", "11:30", "11:45", "12:00"]);
    expect(marcasX(hora(8, 20), hora(16, 20), MADRID).map(reloj)).toEqual(["09:00", "10:00", "11:00", "12:00", "13:00", "14:00", "15:00", "16:00"]);
  });

  it("dos años: el día 1 de cada trimestre; cinco: el 1 de enero", () => {
    const fin = instanteLocal(2026, 12, 4, 0, MADRID);
    const fecha = (t: number) => new Intl.DateTimeFormat("sv-SE", { timeZone: MADRID, dateStyle: "short" }).format(new Date(t * 1000));
    expect(marcasX(fin - 730 * DIA, fin, MADRID).map(fecha)).toEqual([
      "2025-01-01", "2025-04-01", "2025-07-01", "2025-10-01", "2026-01-01", "2026-04-01", "2026-07-01", "2026-10-01",
    ]);
    expect(marcasX(fin - 5 * 365 * DIA, fin, MADRID).map(fecha)).toEqual(["2022-01-01", "2023-01-01", "2024-01-01", "2025-01-01", "2026-01-01"]);
  });

  it("la etiqueta: hora hasta 2 días, día y mes hasta 400, y mes con año en lo más largo", () => {
    const t = instanteLocal(2026, 4, 1, 0, MADRID);
    expect(etiquetaTiempo(t, DIA, MADRID)).toBe("00:00");
    expect(etiquetaTiempo(t, 90 * DIA, MADRID)).toBe("1 abr");
    expect(etiquetaTiempo(t, 730 * DIA, MADRID)).toBe("abr 26");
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
  const clima = (hr: number) => () => ({ humedad_pct: hr, temperatura_c: 20, co2_ppm: 700, hr_objetivo_pct: 90, hr_banda_pct: 5, ventilador_on: 0.5 });

  beforeEach(() => {
    db = abrirBaseDeDatos(":memory:");
    for (const [i, nombre] of ["caja1", "caja2", "caja3"].entries()) {
      db.prepare("INSERT INTO estaciones (mac, nombre, direccion, origen) VALUES (?, ?, 'x', 'manual')").run(`AA:BB:CC:DD:EE:0${i + 1}`, nombre);
    }
    db.prepare("UPDATE estaciones SET plazas = 2");
  });
  afterEach(() => db.close());

  it("sin elegir nada: todas las cajas, las últimas 24 h y medias de 10 min con su mínimo y su máximo", () => {
    sembrar(1, AHORA - 2 * HORA, AHORA, clima(88));
    sembrar(2, AHORA - HORA, AHORA, clima(92));
    const d = cargarExplorador({}, opciones());
    expect(d.estado.estaciones).toEqual([1, 2, 3]);
    expect(d.estado.rango).toBe("24h");
    expect(d.rango).toEqual({ desde_s: AHORA - DIA, hasta_s: AHORA });
    expect(d.visible).toEqual(d.rango);
    expect(d.resolucion).toMatchObject({ fuente: "lecturas", cubo_s: 600 });
    expect(d.extremos).toBe(true);
    expect(d.series.map((s) => [s.estacion.nombre, s.indice, s.puntos.length])).toEqual([
      ["caja1", 0, 12],
      ["caja2", 1, 6],
      ["caja3", 2, 0],
    ]);
    expect(d.series[0].puntos[0]).toMatchObject({ humedad_pct: 88, humedad_pct_min: 88, humedad_pct_max: 88 });
    expect(d.avisos).toEqual([]);
  });

  it("con «Minuto a minuto», una lectura por minuto y sin extremos", () => {
    sembrar(1, AHORA - 2 * HORA, AHORA, clima(88));
    const d = cargarExplorador({ e: "1", detalle: "si" }, opciones());
    expect(d.resolucion).toMatchObject({ fuente: "lecturas", cubo_s: 60 });
    expect(d.extremos).toBe(false);
    expect(d.series[0].puntos).toHaveLength(120);
    expect(d.series[0].puntos[0]).not.toHaveProperty("humedad_pct_min");
  });

  it("la banda es el mínimo y el máximo de las lecturas de cada cubo, por minutos y por horas", () => {
    // La humedad sube un 1 % por minuto dentro de cada hora: 60 a 119 en cada una.
    sembrar(1, AHORA - 3 * DIA, AHORA, (t) => ({ humedad_pct: 60 + ((t / 60) % 60), temperatura_c: 20, co2_ppm: 700 }));
    const dia = cargarExplorador({ e: "1", r: "24h" }, opciones());
    const p = dia.series[0].puntos[3];
    expect(p.humedad_pct_max! - p.humedad_pct_min!).toBe(9);
    expect(p.humedad_pct).toBeCloseTo((p.humedad_pct_min! + p.humedad_pct_max!) / 2);
    expect(extremosDe(dia.series[0].puntos, "humedad")![3]).toMatchObject({ abajo: p.humedad_pct_min, arriba: p.humedad_pct_max });
    // Las magnitudes calculadas no tienen banda.
    expect(extremosDe(dia.series[0].puntos, "vpd")).toBeNull();
    // En 7 días, horas: unas resumidas en lecturas_hora y las de hoy calculadas al vuelo.
    agregarHoras(1, AHORA - 3 * DIA, AHORA - DIA, AHORA, db);
    const semana = cargarExplorador({ e: "1", r: "7d" }, opciones());
    expect(semana.resolucion).toMatchObject({ fuente: "horas", cubo_s: HORA });
    const horas = semana.series[0].puntos.filter((h) => h.humedad_pct !== null);
    expect(horas.length).toBeGreaterThan(70);
    expect(horas.every((h) => h.humedad_pct_min === 60 && h.humedad_pct_max === 119)).toBe(true);
  });

  it("las cajas pedidas, en su orden; las que no existen se avisan y no cuentan", () => {
    const d = cargarExplorador({ e: "2,9,1" }, opciones());
    expect(d.series.map((s) => s.estacion.id)).toEqual([2, 1]);
    expect(d.estado.estaciones).toEqual([2, 1]);
    expect(d.avisos).toEqual(["Alguna de las estaciones pedidas ya no existe."]);
  });

  it("rango libre: días locales enteros, los dos incluidos, con la resolución que toca", () => {
    const d = cargarExplorador({ e: "1", desde: "2026-11-01", hasta: "2026-11-10" }, opciones());
    expect(d.estado.rango).toBe("libre");
    expect(d.rango).toEqual({ desde_s: instanteLocal(2026, 11, 1, 0, MADRID), hasta_s: instanteLocal(2026, 11, 11, 0, MADRID) });
    expect(d.resolucion).toMatchObject({ fuente: "horas", cubo_s: HORA });
    expect(cargarExplorador({ e: "1", desde: "2026-11-01", hasta: "2026-11-10", detalle: "si" }, opciones()).resolucion.cubo_s).toBe(600);
    const largo = cargarExplorador({ e: "1", desde: "2026-01-01", hasta: "2026-12-01" }, opciones());
    expect(largo.resolucion).toMatchObject({ fuente: "horas", cubo_s: 86_400 });
  });

  it("una fecha que no vale se avisa y deja las últimas 24 h; un rango de más de cinco años se recorta", () => {
    const d = cargarExplorador({ e: "1", r: "libre", desde: "2026-13-40" }, opciones());
    expect(d.estado.rango).toBe("24h");
    expect(d.avisos[0]).toContain("no válida");
    expect(cargarExplorador({ e: "1", desde: "2026-12-02", hasta: "2026-12-01" }, opciones()).avisos[0]).toContain("posterior");
    const enorme = cargarExplorador({ e: "1", desde: "2010-01-01", hasta: "2026-12-01" }, opciones());
    expect(enorme.rango.hasta_s - enorme.rango.desde_s).toBe(5 * 366 * DIA);
    expect(enorme.avisos[0]).toContain("como mucho");
  });

  it("acercar un tramo sube la resolución, y los puntos son solo los del tramo", () => {
    sembrar(1, AHORA - 3 * DIA, AHORA, clima(90));
    const todo = cargarExplorador({ e: "1", r: "7d" }, opciones());
    expect(todo.resolucion.cubo_s).toBe(HORA);
    const z = { desde_s: AHORA - 2 * DIA, hasta_s: AHORA - 2 * DIA + HORA };
    const cerca = cargarExplorador({ e: "1", r: "7d", z: `${z.desde_s}-${z.hasta_s}` }, opciones());
    expect(cerca.visible).toEqual(z);
    expect(cerca.rango).toEqual(todo.rango);
    expect(cerca.resolucion.cubo_s).toBe(60);
    expect(cerca.series[0].puntos).toHaveLength(60);
    expect(cerca.series[0].puntos.every((p) => p.t >= z.desde_s && p.t < z.hasta_s)).toBe(true);
    // Un acercamiento que cae fuera del rango se descarta, y el estado lo dice.
    expect(cargarExplorador({ e: "1", r: "24h", z: "5-10" }, opciones()).estado.zoom).toBeNull();
  });

  it("una caja con lecturas más nuevas que el tramo no está recortada: ni resúmenes por hora ni aviso", () => {
    // Empieza a medir a las 9:20 de hoy, y sus horas cerradas ya están resumidas.
    const alta = AHORA - 3 * HORA + 20 * 60;
    sembrar(1, alta, AHORA, clima(88));
    agregarHoras(1, alta, AHORA, AHORA, db);
    const d = cargarExplorador({ e: "1" }, opciones());
    expect(d.recortado).toBe(false);
    expect(d.resolucion).toMatchObject({ fuente: "lecturas", cubo_s: 600 });
  });

  it("si la retención borró las lecturas por minuto, se leen los resúmenes por hora", () => {
    const desde = AHORA - 5 * DIA;
    sembrar(1, desde, AHORA, clima(90));
    agregarHoras(1, desde, AHORA, AHORA, db);
    db.prepare("DELETE FROM lecturas WHERE ts < ?").run(AHORA - DIA);
    // Con el minuto a minuto (por defecto, 7 días ya se leen por horas).
    const d = cargarExplorador({ e: "1", r: "7d", detalle: "si" }, opciones());
    expect(d.recortado).toBe(true);
    expect(d.resolucion).toMatchObject({ fuente: "horas", cubo_s: HORA });
    // Cinco días de horas, estén ya resumidas o todavía abiertas.
    expect(d.series[0].puntos.length).toBeGreaterThanOrEqual(5 * 24 - 1);
    expect(d.series[0].puntos.length).toBeLessThanOrEqual(5 * 24 + 1);
    expect(d.series[0].puntos[0].humedad_pct).toBeCloseTo(90);
    // Lo de ayer a hoy sigue entero por minutos.
    expect(cargarExplorador({ e: "1", r: "24h", detalle: "si" }, opciones())).toMatchObject({ recortado: false, resolucion: { cubo_s: 60 } });
  });

  it("un tramo antiguo por horas no trae las horas de después (las diarias de un mes pasado)", () => {
    const desde = AHORA - 100 * DIA;
    sembrar(1, desde, desde + 3 * DIA, clima(80));
    sembrar(1, AHORA - 2 * DIA, AHORA - DIA, clima(95));
    agregarHoras(1, desde, AHORA, AHORA, db);
    const dia = (t: number) => new Intl.DateTimeFormat("sv-SE", { timeZone: MADRID, dateStyle: "short" }).format(new Date(t * 1000));
    const d = cargarExplorador({ e: "1", desde: dia(desde - 60 * DIA), hasta: dia(desde + 70 * DIA) }, opciones());
    expect(d.resolucion.cubo_s).toBe(86_400);
    expect(d.series[0].puntos.length).toBeGreaterThanOrEqual(3);
    expect(d.series[0].puntos.length).toBeLessThanOrEqual(4);
    expect(d.series[0].puntos.every((p) => Math.round(p.humedad_pct!) === 80)).toBe(true);
  });

  describe("un cultivo trasladado", () => {
    let cultivo: number;
    const inicio = AHORA - 6 * DIA;
    const traslado = AHORA - 2 * DIA;

    beforeEach(() => {
      sembrar(1, inicio - DIA, AHORA, clima(85));
      sembrar(2, inicio - DIA, AHORA, clima(95));
      cultivo = crearCultivo(1, { nombre: "Gírgola", inicio }, db).id;
      anotar(cultivo, { tipo: "fase", texto: "Fructificación", ts: inicio + DIA }, db);
      anotar(cultivo, { tipo: "nota", texto: "Primordios a la vista", ts: inicio + 2 * DIA }, db);
      moverCultivo(cultivo, 2, traslado, db, AHORA);
      anotar(cultivo, { tipo: "cosecha", peso_g: 350, ts: traslado + DIA }, db);
      anotar(cultivo, { tipo: "incidencia", texto: "Moho en una esquina", ts: traslado + DIA + HORA }, db);
    });

    it("trae sus estancias: cada caja solo mientras estuvo en ella, de su inicio a ahora", () => {
      const d = cargarExplorador({ c: String(cultivo) }, opciones());
      expect(d.estado).toMatchObject({ cultivo, rango: "cultivo", estaciones: [] });
      expect(d.rango).toEqual({ desde_s: inicio, hasta_s: AHORA });
      expect(d.series.map((s) => [s.estacion.nombre, s.tramos])).toEqual([
        ["caja1", [{ desde_s: inicio, hasta_s: traslado }]],
        ["caja2", [{ desde_s: traslado, hasta_s: AHORA }]],
      ]);
      const [caja1, caja2] = d.series;
      expect(caja1.puntos.every((p) => p.t >= inicio - d.resolucion.cubo_s && p.t < traslado && Math.round(p.humedad_pct!) === 85)).toBe(true);
      expect(caja2.puntos.every((p) => p.t + d.resolucion.cubo_s > traslado && Math.round(p.humedad_pct!) === 95)).toBe(true);
      // Seis días por horas: cuatro en la primera caja y dos en la segunda.
      expect(caja1.puntos.length).toBeGreaterThan(90);
      expect(caja2.puntos.length).toBeGreaterThan(45);
    });

    it("con el cultivo y un rango rápido, las últimas 24 h de la caja en la que está", () => {
      const d = cargarExplorador({ c: String(cultivo), r: "24h" }, opciones());
      expect(d.rango).toEqual({ desde_s: AHORA - DIA, hasta_s: AHORA });
      expect(d.series.map((s) => s.estacion.nombre)).toEqual(["caja2"]);
    });

    it("sus marcas: fase, nota, traslado (una sola vez, sin la nota que deja), cosecha e incidencia", () => {
      const d = cargarExplorador({ c: String(cultivo) }, opciones());
      expect(d.marcas.map((m) => [m.tipo, m.texto, m.estacion_id])).toEqual([
        ["fase", "Fase: Fructificación", 1],
        ["nota", "Nota: Primordios a la vista", 1],
        ["traslado", "Traslado de «Gírgola»: de caja1 a caja2", 1],
        ["traslado", "Traslado de «Gírgola»: de caja1 a caja2", 2],
        ["cosecha", "Cosecha: 350 g", 2],
        ["incidencia", "Incidencia: Moho en una esquina", 2],
      ]);
      expect(marcasSinRepetir(d.marcas).filter((m) => m.tipo === "traslado")).toHaveLength(1);
    });

    it("por cajas: cada una con lo que pasó en ella, diciendo de qué cultivo; lo borrado no sale", () => {
      const nota = db.prepare("SELECT id FROM anotaciones WHERE texto = 'Primordios a la vista'").get() as { id: number };
      eliminarAnotacion(nota.id, db, AHORA);
      const d = cargarExplorador({ e: "1,2,3", r: "7d" }, opciones());
      expect(d.marcas.filter((m) => m.estacion_id === 1).map((m) => m.texto)).toEqual([
        "Fase de «Gírgola»: Fructificación",
        "Traslado de «Gírgola»: de caja1 a caja2",
      ]);
      expect(d.marcas.filter((m) => m.estacion_id === 2).map((m) => m.tipo)).toEqual(["traslado", "cosecha", "incidencia"]);
      expect(d.marcas.filter((m) => m.estacion_id === 3)).toEqual([]);
    });

    it("las alertas del periodo son marcas de su caja; fuera del tramo no salen", () => {
      const alerta = (estacion: number, t: number, titulo: string, gravedad = "aviso") =>
        db
          .prepare(
            `INSERT INTO alertas (estacion_id, regla, estado, gravedad, titulo, mensaje, desde, activada_en, resuelta_en)
             VALUES (?, 'humedad', 'resuelta', ?, ?, '', ?, ?, ?)`,
          )
          .run(estacion, gravedad, titulo, t - 600, t, t + 600);
      alerta(2, AHORA - HORA, "Humedad baja", "grave");
      alerta(2, AHORA - 30 * DIA, "Antigua");
      alerta(1, AHORA - HORA, "CO₂ alto");
      const series = [{ estacion: { id: 2, nombre: "caja2" }, tramos: [{ desde_s: AHORA - DIA, hasta_s: AHORA }] }];
      expect(marcasExplorador(series, null, db).filter((m) => m.tipo === "alerta")).toEqual([
        { t: AHORA - HORA, tipo: "alerta", texto: "Alerta grave: Humedad baja", estacion_id: 2 },
      ]);
      // Con «ocultar las marcas» no se lee ninguna.
      expect(cargarExplorador({ e: "1,2", marcas: "no" }, opciones()).marcas).toEqual([]);
    });

    it("un cultivo que ya no existe se avisa y deja las estaciones", () => {
      const d = cargarExplorador({ c: "999" }, opciones());
      expect(d.cultivo).toBeNull();
      expect(d.avisos[0]).toContain("No existe el cultivo n.º 999");
      expect(d.estado).toMatchObject({ cultivo: null, rango: "24h", estaciones: [1, 2, 3] });
    });
  });

  describe("salidas añadidas", () => {
    /** Un minuto sí y otro no encendida, en las últimas `horas`. */
    function sembrarSalida(estacion: number, salida: string, horas: number, fraccion = 0.5) {
      db.exec("BEGIN");
      for (let t = AHORA - horas * HORA; t < AHORA; t += 60) {
        guardarActividadExtras(estacion, t, { [salida]: { fraccion, funcion: salida === "luz" ? "luz" : "humedad", carga: null } }, db);
      }
      db.exec("COMMIT");
    }

    it("se ofrecen las de las cajas que se ven, y la pedida sale como serie; en la caja que no la tiene, vacía", () => {
      sembrar(1, AHORA - 3 * HORA, AHORA, clima(88));
      sembrar(2, AHORA - 3 * HORA, AHORA, clima(92));
      sembrarSalida(1, "luz", 3, 0.5);
      sembrarSalida(1, "atomizador_c", 3, 0.25);
      const d = cargarExplorador({ e: "1,2", m: "humedad,salida:luz", detalle: "si" }, opciones());
      expect(d.salidas).toEqual(["atomizador_c", "luz"]);
      expect(d.estado.magnitudes).toEqual(["humedad", "salida:luz"]);
      const [caja1, caja2] = d.series;
      expect(caja1.puntos).toHaveLength(180);
      expect(new Set(serieDe(caja1.puntos, "salida:luz").map((p) => p.v))).toEqual(new Set([50]));
      // caja2 no tiene luz: su serie no tiene ningún dato, pero sus puntos (y su humedad) siguen ahí.
      expect(caja2.puntos).toHaveLength(180);
      expect(serieDe(caja2.puntos, "salida:luz").every((p) => p.v === null)).toBe(true);
      expect(serieDe(caja2.puntos, "humedad").every((p) => p.v === 92)).toBe(true);
    });

    it("la de una caja que no se ve, o una que no existe, se ignora; si no queda nada, las de por defecto", () => {
      sembrar(1, AHORA - 3 * HORA, AHORA, clima(88));
      sembrar(2, AHORA - 3 * HORA, AHORA, clima(92));
      sembrarSalida(1, "luz", 3);
      const soloCaja2 = cargarExplorador({ e: "2", m: "salida:luz" }, opciones());
      expect(soloCaja2.salidas).toEqual([]);
      expect(soloCaja2.estado.magnitudes).toEqual(["humedad", "temperatura", "co2"]);
      expect(soloCaja2.avisos).toEqual([]);
      const inventada = cargarExplorador({ e: "1", m: "co2,salida:nada,salida:luz" }, opciones());
      expect(inventada.estado.magnitudes).toEqual(["co2", "salida:luz"]);
    });

    it("vale aunque en el periodo no haya dato (sale vacía), y con los resúmenes por hora", () => {
      sembrar(1, AHORA - 40 * DIA, AHORA - 39 * DIA, clima(88));
      sembrarSalida(1, "luz", 2);
      // Un día de hace más de un mes: la luz aún no estaba.
      const antes = cargarExplorador({ e: "1", m: "salida:luz", r: "libre", desde: "2026-10-26", hasta: "2026-10-26" }, opciones());
      expect(antes.estado.magnitudes).toEqual(["salida:luz"]);
      expect(antes.series[0].puntos.length).toBeGreaterThan(0);
      expect(serieDe(antes.series[0].puntos, "salida:luz").every((p) => p.v === null)).toBe(true);
      // Por horas (30 días): la media de cada cubo sale de las filas por minuto que aún no se han resumido.
      sembrar(1, AHORA - 2 * HORA, AHORA, clima(88));
      const mes = cargarExplorador({ e: "1", m: "salida:luz", r: "30d" }, opciones());
      expect(mes.resolucion.fuente).toBe("horas");
      expect(serieDe(mes.series[0].puntos, "salida:luz").filter((p) => p.v !== null).map((p) => p.v)).toEqual([50]);
    });

    it("con un cultivo, las salidas son las de las cajas por las que pasó", () => {
      sembrar(2, AHORA - 3 * HORA, AHORA, clima(92));
      sembrarSalida(2, "luz", 3);
      const c = crearCultivo(2, { nombre: "Shiitake", inicio: AHORA - 2 * HORA }, db);
      const d = cargarExplorador({ c: String(c.id), m: "salida:luz" }, opciones());
      expect(d.salidas).toEqual(["luz"]);
      expect(d.estado.magnitudes).toEqual(["salida:luz"]);
    });

    it("en el CSV es una columna más, vacía en la caja que no la tiene", async () => {
      sembrar(1, AHORA - HORA, AHORA, clima(88));
      sembrar(2, AHORA - HORA, AHORA, clima(92));
      sembrarSalida(1, "atomizador_c", 1, 0.25);
      const r = respuestaCsvExplorador(new URLSearchParams("e=1&e=2&m=humedad&m=salida%3Aatomizador_c&m=salida:nada&r=24h&detalle=si"), opciones());
      const lineas = (await r.text()).trimEnd().split("\n");
      expect(lineas[0]).toBe("fecha_hora,estacion,humedad_pct,salida_atomizador_c_pct");
      expect(lineas).toHaveLength(1 + 2 * 60);
      expect(lineas[1]).toBe("2026-12-04T11:00:00+01:00,caja1,88,25");
      expect(lineas[2]).toBe("2026-12-04T11:00:00+01:00,caja2,92,");
    });
  });

  describe("CSV de lo que se ve", () => {
    it("una fila por caja e instante, con una columna por magnitud y los vacíos sin dato", () => {
      const t = instanteLocal(2026, 12, 3, 10, MADRID);
      const csv = csvExplorador(
        [
          { nombre: "caja1", puntos: [punto(t, { humedad_pct: 90.123, temperatura_c: 20, ventilador_on: 0.5 }), punto(t + 60)] },
          { nombre: 'la "otra", caja', puntos: [punto(t, { humedad_pct: 80 })] },
        ],
        ["humedad", "vpd", "ventilador"],
        MADRID,
      );
      expect(csv.split("\n")).toEqual([
        "fecha_hora,estacion,humedad_pct,vpd_kpa,ventilador_pct",
        `2026-12-03T10:00:00+01:00,caja1,90.12,${Number(vpd_kPa(20, 90.123)!.toFixed(3))},50`,
        '2026-12-03T10:00:00+01:00,"la ""otra"", caja",80,,',
        "2026-12-03T10:01:00+01:00,caja1,,,",
        "",
      ]);
    });

    it("la respuesta lleva lo mismo que la página: cajas, magnitudes, tramo acercado y resolución", async () => {
      sembrar(1, AHORA - 3 * HORA, AHORA, clima(88));
      sembrar(2, AHORA - 3 * HORA, AHORA, clima(92));
      const z = `${AHORA - 2 * HORA}-${AHORA - HORA}`;
      const r = respuestaCsvExplorador(new URLSearchParams(`e=2&e=1&m=humedad,co2&r=24h&z=${z}&detalle=si`), opciones());
      expect(r.headers.get("Content-Type")).toBe("text/csv; charset=utf-8");
      expect(r.headers.get("Content-Disposition")).toBe('attachment; filename="setops-graficas-2-estaciones-2026-12-04-2026-12-04.csv"');
      expect(r.headers.get("X-Setops-Resolucion")).toBe("60 s");
      const lineas = (await r.text()).trimEnd().split("\n");
      expect(lineas[0]).toBe("fecha_hora,estacion,humedad_pct,co2_ppm");
      expect(lineas).toHaveLength(1 + 2 * 60);
      // A igual instante, en el orden pedido: caja2 antes que caja1.
      expect(lineas[1]).toBe("2026-12-04T10:00:00+01:00,caja2,92,700");
      expect(lineas[2]).toBe("2026-12-04T10:00:00+01:00,caja1,88,700");
      const una = respuestaCsvExplorador(new URLSearchParams("e=1"), opciones());
      expect(una.headers.get("Content-Disposition")).toContain("setops-graficas-caja1-2026-12-03-2026-12-04.csv");
    });
  });
});

describe("las cajas de partida", () => {
  it("todas si caben; si no, alertas, últimas elegidas y primeras, sin las que ya no existen", () => {
    const todas = [1, 2, 3, 4, 5, 6, 7, 8];
    expect(cajasDePartida([1, 2], [2], [1], 6)).toEqual({ ids: [1, 2], origen: "todas" });
    expect(cajasDePartida(todas, [8, 8, 99, 3], [1], 6)).toEqual({ ids: [8, 3], origen: "alertas" });
    expect(cajasDePartida(todas, [], [7, 99, 2], 6)).toEqual({ ids: [7, 2], origen: "ultimas" });
    expect(cajasDePartida(todas, [], [99], 6)).toEqual({ ids: [1, 2, 3, 4, 5, 6], origen: "primeras" });
  });

  it("la cookie guarda los ids y lo que no lo sea se ignora", () => {
    expect(leerCajasDeCookie(cajasParaCookie([3, 1, 8]))).toEqual([3, 1, 8]);
    expect(leerCajasDeCookie("3-x-<b>-0-5")).toEqual([3, 5]);
    expect(leerCajasDeCookie(undefined)).toEqual([]);
  });
});

// --- La página -----------------------------------------------------------------------------

describe("página /graficas", () => {
  let cultivo: number;
  let caja1: number;
  let caja2: number;

  async function pagina(parametros: Record<string, string | string[]> = {}): Promise<string> {
    const { default: Graficas } = await import("@/app/graficas/page");
    const nodo = (await Graficas({ searchParams: Promise.resolve(parametros) })) as ReactNode;
    return renderToStaticMarkup(createElement("div", null, nodo));
  }
  const figuras = (html: string) => html.split("<figure").slice(1);
  // La línea de la cabecera con lo que se ve, de entrada (el CO₂, aparte: se pinta «co₂»).
  const LO_QUE_SE_VE = /^Líneas en el tiempo · caja1, caja2 &lt;b&gt; · humedad relativa, temperatura, CO₂ · 24 h$/;

  beforeEach(async () => {
    vi.stubEnv("SETOPS_TZ", MADRID);
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(AHORA * 1000);
    const { db } = await import("@/lib/db");
    const base = db();
    for (const tabla of ["alertas", "anotaciones", "estancias", "cultivos", "actividad_salidas_hora", "actividad_salidas", "lecturas_hora", "lecturas", "estaciones"]) base.exec(`DELETE FROM ${tabla}`);
    const alta = (mac: string, nombre: string) =>
      Number(base.prepare("INSERT INTO estaciones (mac, nombre, direccion, origen) VALUES (?, ?, 'x', 'manual')").run(mac, nombre).lastInsertRowid);
    caja1 = alta("AA:BB:CC:DD:EE:01", "caja1");
    caja2 = alta("AA:BB:CC:DD:EE:02", "caja2 <b>");
    base.exec("BEGIN");
    const insertar = base.prepare(
      "INSERT INTO lecturas (estacion_id, ts, humedad_pct, temperatura_c, co2_ppm, hr_objetivo_pct, hr_banda_pct, co2_maximo_ppm, ventilador_on) VALUES (?, ?, ?, 20, 700, 90, 5, 800, 0.5)",
    );
    for (let t = AHORA - 6 * HORA; t < AHORA; t += 60) {
      insertar.run(caja1, t, 88);
      insertar.run(caja2, t, 93);
    }
    base.exec("COMMIT");
    cultivo = crearCultivo(caja1, { nombre: "Gírgola", inicio: AHORA - 5 * HORA }).id;
    anotar(cultivo, { tipo: "fase", texto: "Fructificación", ts: AHORA - 3 * HORA });
    anotar(cultivo, { tipo: "nota", texto: "Primordios", ts: AHORA - 2 * HORA });
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllEnvs();
  });

  it("los ajustes rápidos cambian tipo, periodo, cajas y magnitudes con un enlace, sin abrir el panel", async () => {
    const html = await pagina({ r: "7d", z: "1-2" });
    const ajustes = html.slice(html.indexOf("data-ajustes-rapidos"));
    // El periodo elegido, marcado; cada enlace quita el acercamiento.
    expect(ajustes).toMatch(/aria-current="page" data-opcion="7d"/);
    expect(ajustes).not.toMatch(/z=1-2/);
    // Las dos cajas, puestas; quitar una deja la otra, y la magnitud que falta se añade.
    expect(ajustes).toContain(`href="/graficas?e=${caja2}&amp;m=humedad,temperatura,co2&amp;r=7d"`);
    expect(ajustes).toContain(`href="/graficas?e=${caja1},${caja2}&amp;m=humedad,temperatura,co2,vpd&amp;r=7d"`);
    expect(ajustes).toMatch(/data-opcion="humedad" data-puesta=""/);
    expect(ajustes).toContain("Quitar ");
    // En la actividad no hay magnitudes que elegir.
    const actividad = await pagina({ tipo: "actividad" });
    expect(actividad.slice(actividad.indexOf("data-ajustes-rapidos"))).not.toContain('aria-label="Magnitudes"');
  });

  it("la actividad de una salida añadida se elige, se dibuja y se exporta; la caja que no la tiene no rompe la gráfica conjunta", async () => {
    const { db } = await import("@/lib/db");
    const base = db();
    base.exec("BEGIN");
    for (let t = AHORA - 6 * HORA; t < AHORA; t += 60) {
      guardarActividadExtras(caja1, t, { atomizador_c: { fraccion: 0.25, funcion: "humedad", carga: null }, luz: { fraccion: 1, funcion: "luz", carga: null } }, base);
    }
    base.exec("COMMIT");
    const consulta = { e: `${caja1},${caja2}`, m: "humedad,salida:atomizador_c" };
    const html = await pagina(consulta);
    expect(/data-lo-que-se-ve[^>]*>([^<]*)</.exec(html)?.[1]).toBe(
      "Líneas en el tiempo · caja1, caja2 &lt;b&gt; · humedad relativa, actividad de la salida Atomizador C · 24 h",
    );
    const fs = figuras(html);
    expect(fs.map((f) => /data-magnitud="([^"]+)"/.exec(f)?.[1])).toEqual(["humedad", "salida:atomizador_c"]);
    // Sus ids en la página no llevan los dos puntos (van en `id` y en `url(#…)`).
    const figura = fs[1];
    expect(figura).toContain('data-grafica="salida-atomizador_c"');
    expect(figura).toContain('id="resumen-salida-atomizador_c"');
    expect(figura).not.toMatch(/id="[^"]*:/);
    expect(figura).toContain("Actividad de la salida Atomizador C");
    // La gráfica conjunta sigue con las dos cajas: la que la tiene, con su 25 %; la otra, sin datos.
    expect(figura).toMatch(/caja1[^<]*25 %/);
    expect(figura).toMatch(/caja2 &lt;b&gt;[^<]*sin datos/i);
    // Los ajustes rápidos ofrecen las añadidas detrás de las de siempre, y el enlace las pone y las quita.
    const ajustes = html.slice(html.indexOf("data-ajustes-rapidos"));
    expect(ajustes).toMatch(/data-opcion="salida:atomizador_c" data-puesta=""/);
    expect(ajustes).toContain(`href="/graficas?e=${caja1},${caja2}&amp;m=humedad,salida:atomizador_c,salida:luz&amp;r=24h"`);
    expect(ajustes).toContain(`href="/graficas?e=${caja1},${caja2}&amp;m=humedad&amp;r=24h"`);
    expect(ajustes.indexOf('data-opcion="ventilador"')).toBeLessThan(ajustes.indexOf('data-opcion="salida:atomizador_c"'));
    // El calentador, sin actividad guardada en ninguna de las dos, va detrás, en «Más magnitudes».
    expect(ajustes.indexOf('data-opcion="calentador"')).toBeGreaterThan(ajustes.indexOf("data-mas-magnitudes"));
    // Al quitar la caja que la tiene, la serie se va con ella.
    const sinCaja1 = await pagina({ e: String(caja2), m: "humedad,salida:atomizador_c" });
    expect(figuras(sinCaja1).map((f) => /data-magnitud="([^"]+)"/.exec(f)?.[1])).toEqual(["humedad"]);
    expect(sinCaja1.slice(sinCaja1.indexOf("data-ajustes-rapidos"))).not.toContain('data-opcion="salida:');
    // En el panel, sus casillas van con las de las otras salidas.
    const panel = await pagina({ ...consulta, panel: "configurar" });
    expect(panel).toMatch(/<input type="checkbox" name="m" checked="" value="salida:atomizador_c"\/> Atomizador C/);
    expect(panel).toMatch(/<input type="checkbox" name="m" value="salida:luz"\/> Luz/);
    expect(panel).toMatch(/<input type="checkbox" name="m" value="calentador"\/> Calentador/);
    // Una gráfica por caja: la de la caja sin esa salida sale sin datos, con la misma escala.
    const separadas = await pagina({ ...consulta, modo: "separadas" });
    expect(figuras(separadas).map((f) => /data-grafica="([^"]+)"/.exec(f)?.[1])).toEqual([
      `humedad-${caja1}`, `humedad-${caja2}`, `salida-atomizador_c-${caja1}`, `salida-atomizador_c-${caja2}`,
    ]);
    // Y el CSV de lo que se ve lleva su columna.
    expect(html).toContain(`href="/graficas/exportar.csv?e=${caja1},${caja2}&amp;m=humedad,salida:atomizador_c&amp;r=24h"`);
    const { GET } = await import("@/app/graficas/exportar.csv/route");
    const csv = (await (await GET(new Request(`http://web.test/graficas/exportar.csv?e=${caja1},${caja2}&m=humedad,salida:atomizador_c&r=24h&detalle=si`))).text()).split("\n");
    expect(csv[0]).toBe("fecha_hora,estacion,humedad_pct,salida_atomizador_c_pct");
    expect(csv[1]).toBe("2026-12-04T06:00:00+01:00,caja1,88,25");
    expect(csv[2]).toBe("2026-12-04T06:00:00+01:00,caja2 <b>,93,");
  });

  describe("elegir entre lo que tiene datos", () => {
    const partes = (html: string) => {
      const ajustes = html.slice(html.indexOf("data-ajustes-rapidos"), html.indexOf('id="intro"'));
      const corte = ajustes.indexOf("data-mas-magnitudes");
      const opciones = (h: string) => [...h.matchAll(/data-opcion="([^"]+)"/g)].map((m) => m[1]);
      return { aLaVista: opciones(ajustes.slice(0, corte)), mas: ajustes.slice(corte), enMas: opciones(ajustes.slice(corte)) };
    };

    it("lo que ninguna caja mide va tras «Más magnitudes», con su motivo y su enlace; las salidas, en su grupo", async () => {
      const html = await pagina();
      const { aLaVista, mas, enMas } = partes(html);
      expect(aLaVista).toEqual(expect.arrayContaining(["humedad", "temperatura", "co2", "vpd", "rocio", "ventilador"]));
      for (const m of ["ph", "ec", "luz", "suelo_1", "calentador"]) {
        expect(aLaVista).not.toContain(m);
        expect(enMas).toContain(m);
      }
      expect(mas).toContain("Sin su sensor en estas cajas:");
      expect(mas).toContain("Salidas sin actividad guardada en el periodo que se ve:");
      expect(mas).toContain(`href="/graficas?e=${caja1},${caja2}&amp;m=humedad,temperatura,co2,ph&amp;r=24h"`);
      expect(html).toMatch(/<nav[^>]*aria-label="Actividad de las salidas"/);
    });

    it("una que ya está en la dirección se ve siempre, también sin datos", async () => {
      const { aLaVista, enMas } = partes(await pagina({ m: "humedad,ph,calentador" }));
      expect(aLaVista).toEqual(expect.arrayContaining(["ph", "calentador"]));
      expect(enMas).not.toContain("ph");
      expect(enMas).toContain("ec");
    });

    it("basta con que una de las cajas la mida, y solo cuenta el periodo que se ve", async () => {
      const { db } = await import("@/lib/db");
      db().prepare("UPDATE lecturas SET ph = 6 WHERE estacion_id = ? AND ts < ?").run(caja2, AHORA - 5 * HORA);
      expect(partes(await pagina()).aLaVista).toContain("ph");
      expect(partes(await pagina({ e: String(caja1) })).enMas).toContain("ph");
      expect(partes(await pagina({ z: `${AHORA - 2 * HORA}-${AHORA - HORA}` })).enMas).toContain("ph");
      // El micelio no va en los puntos: se mira aparte.
      expect(partes(await pagina()).enMas).toContain("micelio");
      db().prepare("INSERT INTO micelio_hora (estacion_id, hora, pendiente_ppm_min) VALUES (?, ?, 3)").run(caja1, AHORA - 3 * HORA);
      expect(partes(await pagina()).aLaVista).toContain("micelio");
      db().exec("DELETE FROM micelio_hora");
    });

    it("en el mapa de calor se sabe por los resúmenes por hora y los minutos que aún no están en ellos", async () => {
      const { db } = await import("@/lib/db");
      const { agregarHoras } = await import("@/lib/historico");
      db().exec("UPDATE lecturas SET co2_ppm = NULL");
      expect(partes(await pagina({ tipo: "calor", m: "humedad" })).enMas).toEqual(["co2"]);
      db().prepare("UPDATE lecturas SET co2_ppm = 700 WHERE estacion_id = ? AND ts >= ?").run(caja1, AHORA - 300);
      expect(partes(await pagina({ tipo: "calor", m: "humedad" })).aLaVista).toContain("co2");
      // Con las horas resumidas y sin sus minutos (la retención), sigue saliendo.
      agregarHoras(caja1, AHORA - 6 * HORA, AHORA, AHORA, db());
      db().exec("DELETE FROM lecturas");
      expect(partes(await pagina({ tipo: "calor", m: "humedad" })).aLaVista).toContain("co2");
    });

    it("el panel «Configurar» reparte igual sus casillas", async () => {
      const panel = await pagina({ panel: "configurar" });
      const formulario = panel.slice(panel.indexOf("formulario-explorador"));
      const corte = formulario.indexOf("data-mas-magnitudes");
      expect(formulario.indexOf('name="m" value="ph"')).toBeGreaterThan(corte);
      expect(formulario.indexOf('name="m" value="vpd"')).toBeLessThan(corte);
    });
  });

  describe("de qué caja es cada límite", () => {
    const rotulos = (f: string) => [...f.split("</svg>")[0].matchAll(/data-limite="(\w+)"[^>]*><title>([^<]*)</g)].map((m) => `${m[1]}: ${m[2]}`);

    it("cada máximo distinto lleva el nombre de su caja; el que comparten es una línea que las nombra", async () => {
      const { db } = await import("@/lib/db");
      const igual = figuras(await pagina())[2];
      expect(igual.split("</svg>")[0].match(/data-consigna="maximo"/g)).toHaveLength(1);
      expect(rotulos(igual)).toEqual(["maximo: máx. 800 ppm: caja1, caja2 &lt;b&gt;"]);
      db().prepare("UPDATE lecturas SET co2_maximo_ppm = 1000 WHERE estacion_id = ?").run(caja2);
      const distintos = figuras(await pagina())[2];
      expect(distintos.split("</svg>")[0].match(/data-consigna="maximo"/g)).toHaveLength(2);
      expect(rotulos(distintos).sort()).toEqual(["maximo: máx. 1000 ppm: caja2 &lt;b&gt;", "maximo: máx. 800 ppm: caja1"]);
      expect(distintos).toContain("Máximo de 800 ppm al final de lo que se ve: caja1.");
      // Con una caja sola, o sin la consigna, no hay nada que rotular.
      expect(rotulos(figuras(await pagina({ e: String(caja1) }))[2])).toEqual([]);
      expect(rotulos(figuras(await pagina({ consigna: "no" }))[2])).toEqual([]);
    });

    it("agrupa por valores y no por huecos, y no junta lo que se contradice", () => {
      const p = (t: number, v: number | null) => ({ t, v, arriba: v ?? 0, abajo: v ?? 0 });
      const series = (a: ReturnType<typeof agruparLimites>) => a.map((g) => g.series);
      expect(series(agruparLimites([[p(0, 75), p(1, 75)], [p(0, null), p(1, 75)], [p(0, 70)], null, [p(0, null)]]))).toEqual([[0, 1], [2]]);
      // Mismos valores, pero cambiaron en momentos distintos.
      expect(series(agruparLimites([[p(0, 70), p(1, 75), p(2, 75)], [p(0, 70), p(1, 70), p(2, 75)]]))).toEqual([[0], [1]]);
      expect(agruparLimites([[p(0, null), p(1, 75)], [p(0, 75), p(1, 75)]])[0].puntos.map((q) => q.v)).toEqual([75, 75]);
    });

    it("los nombres caben o dicen cuántos faltan", () => {
      expect(nombresDeLimite(["caja1", "caja2"], 20)).toBe("caja1, caja2");
      expect(nombresDeLimite(["caja1", "caja2", "caja3", "caja4"], 20)).toBe("caja1 y 3 más");
      expect(nombresDeLimite(["una caja con un nombre larguísimo"], 12)).toBe("una caja co…");
    });
  });

  it("diez alertas en una hora son una o dos marcas con su número, que las lista; debajo siguen todas", async () => {
    const { db } = await import("@/lib/db");
    const alta = db().prepare(
      `INSERT INTO alertas (estacion_id, regla, clave, estado, gravedad, titulo, mensaje, desde, activada_en, resuelta_en)
       VALUES (?, 'humedad', '', 'resuelta', 'aviso', 'Humedad baja', 'm', ?, ?, ?)`,
    );
    for (let i = 0; i < 10; i++) alta.run(caja1, AHORA - HORA + i * 360, AHORA - HORA + i * 360, AHORA - HORA + i * 360 + 30);
    const html = await pagina();
    const svg = figuras(html)[0].split("</svg>")[0];
    const marcas = [...svg.matchAll(/data-marca="alerta"[^>]*?data-cuantas="(\d+)"[^>]*><title>([^<]*)</g)];
    expect(marcas.length).toBeGreaterThan(0);
    expect(svg.match(/data-marca="alerta"/g)!.length).toBeLessThanOrEqual(2);
    expect(marcas.reduce((n, m) => n + Number(m[1]), 0)).toBe(10);
    expect(marcas[0][2]).toMatch(/^\d+ alertas, 4 dic, de 11:00 a .*: Humedad baja \(caja1\), \d+ veces$/);
    expect(html.match(/<li[^>]* data-marca="alerta">/g)).toHaveLength(10);
  });

  it("con una sola magnitud puesta, quitarla no se puede: sale inactiva", async () => {
    const html = await pagina({ m: "co2" });
    expect(html).toMatch(/<a (?=[^>]*aria-disabled="true")(?![^>]*href)[^>]*data-opcion="co2"/);
  });

  it("de entrada: todas las cajas en la misma gráfica, una figura por magnitud, y el panel «Configurar» lo refleja", async () => {
    const html = await pagina();
    expect(html).toContain("<h1>Gráficas</h1>");
    expect(figuras(html).map((f) => /data-magnitud="([^"]+)"/.exec(f)?.[1])).toEqual(["humedad", "temperatura", "co2"]);
    // El formulario no está en la página: lo abre el botón «Configurar» de la cabecera en el
    // panel derecho, y la cabecera dice en una línea lo que se ve.
    expect(html).not.toContain("<form");
    expect(html).toMatch(/<a[^>]*href="\/graficas\?panel=configurar"[^>]*>Configurar<\/a>/);
    expect(/<p data-lo-que-se-ve="true">([^<]*)<\/p>/.exec(html)?.[1]).toMatch(LO_QUE_SE_VE);
    const panel = await pagina({ panel: "configurar" });
    expect(panel).toMatch(/<aside[^>]*data-panel="configurar"/);
    expect(panel).toMatch(/<form[^>]*action="\/graficas" method="get"/);
    // Las dos cajas marcadas, y las magnitudes y el periodo que se ven.
    expect(panel).toMatch(new RegExp(`<input type="checkbox" name="e" checked="" value="${caja1}"/>`));
    expect(panel).toMatch(new RegExp(`<input type="checkbox" name="e" checked="" value="${caja2}"/>`));
    expect([...panel.matchAll(/<input type="checkbox" name="m" checked="" value="([^"]+)"/g)].map((m) => m[1])).toEqual(["humedad", "temperatura", "co2"]);
    expect(panel).toContain('<input type="radio" name="r" checked="" value="24h"/>');
    expect(panel).toContain('<input type="radio" name="modo" checked="" value="juntas"/>');
    // Cada caja, con su trazo y su marcador, dicho también en texto.
    const humedad = figuras(html)[0];
    expect(humedad).toContain('data-indice-serie="0"');
    expect(humedad).toContain('data-indice-serie="1"');
    expect(humedad).toContain("caja1 (línea continua, círculos): lecturas entre mínimo 88,0 %, máximo 88,0 %, media 88,0 %, último 88,0 %.");
    expect(humedad).toContain("caja2 &lt;b&gt; (línea discontinua, cuadrados): lecturas entre mínimo 93,0 %");
    // Por defecto, cada caja es su media con la banda del mínimo al máximo, y el cursor es común.
    expect(humedad).toContain('data-banda-extremos="0"');
    expect(humedad).toContain('data-banda-extremos="1"');
    expect(html).toMatch(/<nav[^>]*aria-label="Cómo se dibuja"/);
    expect(html).toContain("la media de 10 minutos, con una banda del mínimo al máximo de sus lecturas");
    // La consigna de fondo: banda en humedad, máximo en CO₂.
    expect(humedad).toContain('data-consigna="banda"');
    expect(figuras(html)[2]).toContain('data-consigna="maximo"');
  });

  it("con una gráfica por caja, las de la misma magnitud comparten escala para poder compararlas", async () => {
    const html = await pagina({ m: "humedad", modo: "separadas", consigna: "no" });
    const fs = figuras(html);
    expect(fs).toHaveLength(2);
    const ejeY = (f: string) => [...f.matchAll(/text-anchor="end">([^<]+)</g)].map((m) => m[1]);
    // caja1 está en el 88 % y caja2 en el 93 %: las dos escalas abarcan los dos valores.
    expect(ejeY(fs[0]).length).toBeGreaterThan(1);
    expect(ejeY(fs[0])).toEqual(ejeY(fs[1]));
    const valores = ejeY(fs[0]).map((v) => Number(v.replace(",", ".")));
    expect(Math.min(...valores)).toBeLessThanOrEqual(88);
    expect(Math.max(...valores)).toBeGreaterThanOrEqual(93);
  });

  it("cada gráfica conserva su alternativa accesible: resumen ligado al SVG y tabla, con ids que no se repiten", async () => {
    const html = await pagina({ m: "humedad,vpd,ventilador", modo: "separadas" });
    const fs = figuras(html);
    // Tres magnitudes por dos cajas, cada una en su figura.
    expect(fs).toHaveLength(6);
    expect(fs.map((f) => /<figcaption[^>]*><span[^>]*>([^<]*)</.exec(f)?.[1])).toEqual([
      "Humedad relativa · caja1",
      "Humedad relativa · caja2 &lt;b&gt;",
      "Déficit de presión de vapor · caja1",
      "Déficit de presión de vapor · caja2 &lt;b&gt;",
      "Actividad del ventilador · caja1",
      "Actividad del ventilador · caja2 &lt;b&gt;",
    ]);
    const ids = [...html.matchAll(/ id="([^"]+)"/g)].map((m) => m[1]);
    expect(new Set(ids).size).toBe(ids.length);
    for (const f of fs) {
      const descrita = /aria-describedby="([^"]+)"/.exec(f)?.[1];
      expect(f).toContain(`id="${descrita}"`);
      expect(f).toMatch(/role="img"[^>]*aria-label="[^"]+"|aria-label="[^"]+"[^>]*role="img"/);
      expect(f).toContain("<summary>Ver los datos en una tabla (media de cada hora)</summary>");
      expect(f).toContain('<th scope="row">4 dic, 06:00</th>');
    }
    // La misma caja, el mismo trazo en todas sus gráficas.
    expect(fs[1]).toContain('data-indice-serie="1"');
    expect(fs[1]).not.toContain('data-indice-serie="0"');
    expect(fs[4]).toContain("mínimo 50 %");
  });

  it("las anotaciones del diario y los cambios de fase salen como marcas, con su texto, y se pueden ocultar", async () => {
    const html = await pagina();
    const humedad = figuras(html)[0];
    expect(humedad).toMatch(/<g[^>]* data-marca="fase"/);
    expect(humedad).toContain("<title>Fase de «Gírgola»: Fructificación (caja1), 4 dic, 09:00</title>");
    expect(humedad).toContain("<title>Nota de «Gírgola»: Primordios (caja1), 4 dic, 10:00</title>");
    expect(humedad).toMatch(/aria-label="[^"]*y 2 marcas del periodo"/);
    expect(html).toContain("<h3>Marcas del periodo</h3>");
    expect([...html.matchAll(/<li[^>]* data-marca="(\w+)">/g)].map((m) => m[1])).toEqual(["fase", "nota"]);

    const sin = await pagina({ marcas: "no", consigna: "no", panel: "configurar" });
    expect(sin).not.toMatch(/<g[^>]* data-marca=/);
    expect(sin).not.toContain("Marcas del periodo");
    expect(sin).not.toContain('data-consigna="banda"');
    expect(sin).toContain('<input type="checkbox" name="marcas" checked="" value="no"/>');
  });

  it("acercar, alejar y desplazar son enlaces (valen con teclado y sin JavaScript); el estado va en la dirección", async () => {
    const html = await pagina({ e: String(caja1), r: "24h" });
    const base = `/graficas?e=${caja1}&amp;m=humedad,temperatura,co2&amp;r=24h`;
    // Las opciones son `BotonEnlace`: el enlace de cada una (sus atributos, en cualquier orden) y su texto.
    const opcion = (h: string, id: string) => {
      const m = new RegExp(`<a ([^>]*data-opcion="${id}"[^>]*)>([^<]*)`).exec(h);
      return { href: /href="([^"]*)"/.exec(m?.[1] ?? "")?.[1], inactiva: m?.[1].includes('aria-disabled="true"'), texto: m?.[2] };
    };
    // Sin acercar: solo «Acercar» es un enlace.
    expect(opcion(html, "acercar")).toEqual({ href: `${base}&amp;z=${AHORA - 18 * HORA}-${AHORA - 6 * HORA}`, inactiva: false, texto: "Acercar" });
    for (const [id, texto] of [["antes", "← Antes"], ["alejar", "Alejar"], ["despues", "Después →"], ["todo", "Ver todo el periodo"]]) {
      expect(opcion(html, id)).toEqual({ href: undefined, inactiva: true, texto });
    }
    expect(html).toContain(`href="/graficas/exportar.csv?e=${caja1}&amp;m=humedad,temperatura,co2&amp;r=24h"`);

    const z = `${AHORA - 4 * HORA}-${AHORA - 2 * HORA}`;
    const cerca = await pagina({ e: String(caja1), r: "24h", z });
    expect(cerca).toContain(`data-desde="${AHORA - 4 * HORA}" data-hasta="${AHORA - 2 * HORA}"`);
    expect(cerca).toContain("del 4 dic, 08:00 al 4 dic, 10:00");
    expect(cerca).toMatch(/<a [^>]*data-opcion="todo"[^>]*data-volver=""/);
    expect(opcion(cerca, "todo")).toEqual({ href: base, inactiva: false, texto: "Ver todo el periodo" });
    expect(opcion(cerca, "antes")).toEqual({ href: `${base}&amp;z=${AHORA - 5 * HORA}-${AHORA - 3 * HORA}`, inactiva: false, texto: "← Antes" });
    expect(opcion(cerca, "despues")).toEqual({ href: `${base}&amp;z=${AHORA - 3 * HORA}-${AHORA - HORA}`, inactiva: false, texto: "Después →" });
    expect(opcion(cerca, "alejar")).toEqual({ href: `${base}&amp;z=${AHORA - 5 * HORA}-${AHORA - HORA}`, inactiva: false, texto: "Alejar" });
    // La exportación lleva el mismo tramo.
    expect(cerca).toContain(`href="/graficas/exportar.csv?e=${caja1}&amp;m=humedad,temperatura,co2&amp;r=24h&amp;z=${z}"`);
    expect(cerca).toContain("Tramo acercado dentro del periodo elegido");
  });

  describe("con más de seis cajas", () => {
    let ids: number[];
    let zona: number;
    beforeEach(async () => {
      const { db } = await import("@/lib/db");
      const base = db();
      zona = Number(base.prepare("INSERT INTO zonas (nombre, orden) VALUES ('Sala A', 1)").run().lastInsertRowid);
      ids = [caja1, caja2];
      for (let i = 3; i <= 9; i++) {
        ids.push(
          Number(
            base
              .prepare("INSERT INTO estaciones (mac, nombre, direccion, origen, zona_id) VALUES (?, ?, 'x', 'manual', ?)")
              .run(`cc:cc:cc:cc:cc:0${i}`, `caja${i}`, i <= 5 ? zona : null).lastInsertRowid,
          ),
        );
      }
    });
    afterEach(async () => {
      galletas.clear();
      const { db } = await import("@/lib/db");
      db().prepare("DELETE FROM alertas").run();
      for (const id of ids.slice(2)) db().prepare("DELETE FROM estaciones WHERE id = ?").run(id);
      db().prepare("DELETE FROM zonas WHERE id = ?").run(zona);
    });
    const origen = (html: string) => /data-origen-cajas="(\w+)"/.exec(html)?.[1];
    const marcadas = (html: string) => {
      const dialogo = html.slice(html.indexOf('aria-label="Elegir las cajas que se ven"'), html.indexOf("data-ver-cajas"));
      return [...dialogo.matchAll(/<input(?=[^>]*name="e")(?=[^>]*checked="")[^>]*value="(\d+)"/g)].map((m) => Number(m[1])).sort((a, b) => a - b);
    };

    it("las cajas se eligen en un desplegable por zona, que conserva lo demás de la dirección", async () => {
      const html = await pagina({ e: `${ids[2]},${ids[3]}`, r: "7d", m: "co2" });
      expect(html).toContain('data-desplegable-cajas="2"');
      expect(html).toContain("2 de 9 cajas");
      expect(html).not.toContain('aria-label="Cajas que se ven"');
      expect(marcadas(html)).toEqual([ids[2], ids[3]]);
      const dialogo = html.slice(html.indexOf('aria-label="Elegir las cajas que se ven"'), html.indexOf("data-ver-cajas"));
      expect(dialogo).toContain('<input type="hidden" name="r" value="7d"/>');
      expect(dialogo).toContain('<input type="hidden" name="m" value="co2"/>');
      expect([...dialogo.matchAll(/data-grupo-cajas-elegibles="(\d+)"/g)].map((m) => Number(m[1]))).toEqual([zona, 0]);
      expect(dialogo).toContain("Sala A");
    });

    it("sin elegir parte de las que tienen alertas, si no de las últimas elegidas y solo si no, de las primeras; y lo dice", async () => {
      expect(origen(await pagina())).toBe("primeras");
      galletas.set(COOKIE_CAJAS_GRAFICAS, `${ids[6]}-${ids[4]}-9999`);
      const recordadas = await pagina();
      expect(origen(recordadas)).toBe("ultimas");
      expect(marcadas(recordadas)).toEqual([ids[4], ids[6]]);
      const { db } = await import("@/lib/db");
      db()
        .prepare(
          `INSERT INTO alertas (estacion_id, regla, clave, estado, gravedad, titulo, mensaje, desde, activada_en)
           VALUES (?, 'humedad', '', 'activa', 'aviso', 'humedad baja', '', ?, ?)`,
        )
        .run(ids[7], AHORA - 900, AHORA - 600);
      const conAlerta = await pagina();
      expect(origen(conAlerta)).toBe("alertas");
      expect(marcadas(conAlerta)).toEqual([ids[7]]);
      // Con cajas en la dirección, mandan esas y no hay nada que explicar.
      expect(origen(await pagina({ e: String(caja1) }))).toBeUndefined();
    });

    it("más de seis se comparan en una rejilla de minigráficas, con la misma escala", async () => {
      const html = await pagina({ e: ids.join(","), m: "humedad" });
      expect(html).not.toContain("<figure");
      expect([...html.matchAll(/data-mini-caja="([^"]+)"/g)]).toHaveLength(9);
      expect(html.match(/data-escala-comun/g)).toHaveLength(1);
      expect(html).toContain('aria-label="Humedad relativa de caja1: mínimo 88,0 %, máximo 88,0 %, media 88,0 %"');
      expect(html).toContain('aria-label="Humedad relativa de caja9: sin datos en este periodo"');
      expect(html).toContain('data-consigna="banda"');
      expect(html).toContain("9 de 9 cajas");
      // El nombre abre esa caja sola, en líneas; volver a «Líneas» no arrastra las seis primeras.
      expect(html).toContain(`href="/graficas?e=${caja1}&amp;m=humedad&amp;r=24h"`);
      expect(html).toMatch(/<a (?=[^>]*data-opcion="lineas")[^>]*href="\/graficas\?m=humedad&amp;r=24h"/);
      expect(html).toContain(`href="/graficas/exportar.csv?tipo=cajas&amp;e=${ids.join(",")}&amp;m=humedad&amp;r=24h"`);
      // «Comparar cajas» sin elegir ninguna, todas.
      expect([...(await pagina({ tipo: "cajas", m: "humedad" })).matchAll(/data-mini-caja=/g)]).toHaveLength(9);
    });
  });

  it("con un cultivo: sus cajas, toda su vida y el cultivo elegido en el formulario", async () => {
    const html = await pagina({ c: String(cultivo), panel: "configurar" });
    expect(/<p data-lo-que-se-ve="true">([^<]*)<\/p>/.exec(html)?.[1]).toContain("el cultivo «Gírgola»");
    expect(html).toContain("«Gírgola»: del 4 dic, 07:00 al 4 dic, 12:00");
    expect(html).toContain(`<option value="${cultivo}" selected="">Gírgola (caja1, en curso)</option>`);
    expect(html).toContain('<input type="radio" name="r" checked="" value="cultivo"/>');
    expect(html).not.toMatch(/<input type="checkbox" name="e" checked=""/);
    expect(figuras(html)[0]).toContain("caja1 (línea continua, círculos)");
    expect(figuras(html)[0]).not.toContain("caja2 &lt;b&gt;");
    // Con un solo cultivo las marcas no repiten su nombre.
    expect(html).toContain("<title>Fase: Fructificación, 4 dic, 09:00</title>");
  });

  it("sin estaciones ofrece el alta en vez del formulario, y ni el botón «Configurar» ni su panel", async () => {
    const { db } = await import("@/lib/db");
    db().exec("DELETE FROM estaciones");
    const html = await pagina({ panel: "configurar" });
    expect(html).not.toContain("panel=configurar");
    expect(html).not.toMatch(/<aside[^>]*data-panel=/);
    expect(html).not.toContain("data-lo-que-se-ve");
    expect(html).toContain("Todavía no hay ninguna estación dada de alta.");
    expect(html).not.toContain("<form");
    expect(html).not.toContain("<figure");
  });

  it("GET /graficas/exportar.csv devuelve lo que se ve", async () => {
    const { GET } = await import("@/app/graficas/exportar.csv/route");
    // Con la vista por defecto, las medias de 10 minutos que se ven.
    const medias = await GET(new Request(`http://web.test/graficas/exportar.csv?e=${caja1}&m=humedad&r=24h`));
    expect((await medias.text()).trimEnd().split("\n")).toHaveLength(1 + 6 * 6);
    const r = await GET(new Request(`http://web.test/graficas/exportar.csv?e=${caja1}&m=humedad&r=24h&detalle=si`));
    expect(r.status).toBe(200);
    const lineas = (await r.text()).trimEnd().split("\n");
    expect(lineas[0]).toBe("fecha_hora,estacion,humedad_pct");
    expect(lineas).toHaveLength(1 + 6 * 60);
    expect(lineas.at(-1)).toBe("2026-12-04T11:59:00+01:00,caja1,88");
  });
});

describe("enlaces al explorador desde otras páginas", () => {
  const fuente = async (ruta: string) => (await import("node:fs")).readFileSync(new URL(`../src/app/${ruta}`, import.meta.url), "utf8");

  it("el histórico de una estación enlaza con su caja y su rango, y el cultivo con su tramo", async () => {
    expect(await fuente("estaciones/[id]/secciones/historico.tsx")).toContain("enlaceAGraficas({ estaciones: [estacion.id], rango })");
    expect(await fuente("cultivos/[id]/secciones/rendimiento.tsx")).toContain("enlaceAGraficas({ cultivo: cultivo.id })");
  });
});
