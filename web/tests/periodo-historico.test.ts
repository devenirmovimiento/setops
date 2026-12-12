// La caché de «Histórico» (src/lib/periodo-historico.ts): el refresco de cada 5 s no vuelve a
// calcular las marcas, las estadísticas ni las salidas guardadas del periodo mientras siga en
// el mismo cubo, pero una cosecha recién apuntada o una alerta que salta salen en el
// siguiente refresco. Se pinta la subsección de verdad contra el simulador y se cuentan las
// consultas.

import type { DatabaseSync } from "node:sqlite";
import { createElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { anotar, crearCultivo } from "@/lib/cultivos";
import { abrirBaseDeDatos } from "@/lib/db";
import { avisarCambio } from "@/lib/en-vivo-servidor";
import { guardarEstacion, type Estacion } from "@/lib/estaciones";
import { CachePeriodoHistorico, calcularPeriodoHistorico } from "@/lib/periodo-historico";
import { arrancarSimulador, type SimuladorEnMarcha } from "../simulador/estacion-simulada";

const compartida = vi.hoisted(() => ({
  db: null as DatabaseSync | null,
  /** Cuántas veces se ha calculado cada cosa desde el último `pintar`. */
  llamadas: new Map<string, number>(),
}));

const vigilar = vi.hoisted(
  () =>
    <A extends unknown[], R>(nombre: string, f: (...a: A) => R) =>
    (...a: A): R => {
      compartida.llamadas.set(nombre, (compartida.llamadas.get(nombre) ?? 0) + 1);
      return f(...a);
    },
);

vi.mock("@/lib/db", async (original) => ({
  ...(await original<typeof import("@/lib/db")>()),
  db: () => compartida.db!,
}));
vi.mock("next/headers", () => ({ cookies: async () => ({ get: () => undefined }) }));
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));
vi.mock("next/navigation", async (original) => ({
  ...(await original<typeof import("next/navigation")>()),
  usePathname: () => "/estaciones/1/historico",
  useRouter: () => ({ refresh: () => {}, push: () => {}, replace: () => {} }),
}));
vi.mock("@/lib/marcas-historico", async (original) => {
  const o = await original<typeof import("@/lib/marcas-historico")>();
  return { ...o, marcasHistorico: vigilar("marcas", o.marcasHistorico) };
});
vi.mock("@/lib/estadisticas", async (original) => {
  const o = await original<typeof import("@/lib/estadisticas")>();
  return { ...o, estadisticasIntervalo: vigilar("estadisticas", o.estadisticasIntervalo) };
});
vi.mock("@/lib/historico", async (original) => {
  const o = await original<typeof import("@/lib/historico")>();
  return { ...o, salidasGuardadas: vigilar("salidas", o.salidasGuardadas) };
});

const limpiarGlobales = () => {
  for (const k of ["__setopsRecolector", "__setopsCacheAjustes", "__setopsCachePeriodoHistorico", "__setopsCacheHistorico", "__setopsCacheConsignaAnterior"]) {
    delete (globalThis as Record<string, unknown>)[k];
  }
};

/** 2026-12-03 12:00:30 UTC: a mitad de un cubo de un minuto, para que +5 s y +10 s sigan en él. */
const AHORA_MS = Date.UTC(2026, 11, 3, 12, 0, 30);

describe("dos pintados seguidos del Histórico", () => {
  let sim: SimuladorEnMarcha;
  let db: DatabaseSync;
  let estacion: Estacion;
  let cultivoId: number;
  /** Las sentencias que se han preparado desde el último `pintar`. */
  let consultas: string[];

  beforeEach(async () => {
    sim = await arrancarSimulador({ nombre: "caja1", host: "127.0.0.1", reloj: false, aleatorio: () => 0.5 });
    sim.estacion.conHistorial = false;
    db = abrirBaseDeDatos(":memory:");
    compartida.db = db;
    limpiarGlobales();
    estacion = guardarEstacion(sim.estacion.info(), `127.0.0.1:${sim.puerto}`, "manual", db).estacion;
    const ahora = Math.floor(AHORA_MS / 1000);
    cultivoId = crearCultivo(estacion.id, { nombre: "Gírgola de prueba", inicio: ahora - 2 * 86_400 }, db).id;
    anotar(cultivoId, { tipo: "cosecha", peso_g: 120, texto: "", ts: ahora - 3600 }, db);
    const preparar = db.prepare.bind(db);
    consultas = [];
    vi.spyOn(db, "prepare").mockImplementation((sql: string) => {
      consultas.push(sql);
      return preparar(sql);
    });
    // Solo el reloj de pared: los temporizadores siguen siendo de verdad para hablar con el simulador.
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(AHORA_MS);
  });
  afterEach(async () => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    await sim.parar();
    db.close();
    compartida.db = null;
    limpiarGlobales();
  });

  async function pintar(): Promise<{ html: string; llamadas: Record<string, number>; consultas: string[] }> {
    compartida.llamadas.clear();
    consultas = [];
    const { PanelEstacion } = await import("@/app/estaciones/[id]/panel");
    const nodo = (await PanelEstacion({
      params: Promise.resolve({ id: String(estacion.id) }),
      searchParams: Promise.resolve({}),
      pagina: "historico",
    })) as ReactNode;
    const html = renderToStaticMarkup(createElement("div", null, nodo));
    return { html, llamadas: Object.fromEntries(compartida.llamadas), consultas: [...consultas] };
  }

  /** Las consultas de las marcas (diario y alertas), de las estadísticas y de las salidas guardadas. */
  const delPeriodo = (sqls: string[]) =>
    sqls.filter(
      (s) =>
        /FROM alertas WHERE estacion_id = \? AND activada_en BETWEEN/.test(s) ||
        /FROM anotaciones a JOIN cultivos c ON c\.id = a\.cultivo_id\s+WHERE a\.tipo IN/.test(s) ||
        /\ben_consigna|actividad_salidas/.test(s),
    );

  it("el segundo, en el mismo cubo, no repite marcas, estadísticas ni salidas guardadas", async () => {
    const primero = await pintar();
    // Dos estadísticas: las del periodo y las del anterior (consignaAnteriorEnCache, con su caché).
    expect(primero.llamadas).toEqual({ marcas: 1, estadisticas: 2, salidas: 1 });
    expect(delPeriodo(primero.consultas).length).toBeGreaterThan(0);
    expect(primero.html).toContain("Cosecha: 120 g");

    vi.setSystemTime(AHORA_MS + 5_000);
    const segundo = await pintar();
    expect(segundo.llamadas).toEqual({});
    expect(delPeriodo(segundo.consultas)).toEqual([]);
    expect(segundo.consultas.length).toBeLessThan(primero.consultas.length);
  });

  it("una cosecha recién apuntada sale en el siguiente refresco", async () => {
    await pintar();
    vi.setSystemTime(AHORA_MS + 5_000);
    anotar(cultivoId, { tipo: "cosecha", peso_g: 350, texto: "", ts: Math.floor(AHORA_MS / 1000) + 4 }, db);
    const siguiente = await pintar();
    expect(siguiente.llamadas).toEqual({ marcas: 1, estadisticas: 1, salidas: 1 });
    expect(siguiente.html).toContain("Cosecha: 350 g");
  });

  it("una alerta que salta también rehace el periodo", async () => {
    await pintar();
    vi.setSystemTime(AHORA_MS + 5_000);
    avisarCambio({ tipo: "alerta", estacion: estacion.id });
    expect((await pintar()).llamadas).toEqual({ marcas: 1, estadisticas: 1, salidas: 1 });
    // Las lecturas de cada sondeo no la tocan.
    avisarCambio({ tipo: "lectura", estacion: estacion.id });
    expect((await pintar()).llamadas).toEqual({});
  });
});

describe("CachePeriodoHistorico", () => {
  const vacio = () => ({ marcas: [], omitidas: 0, estadisticas: {} as ReturnType<typeof calcularPeriodoHistorico>["estadisticas"], salidas: [] });

  it("se recalcula al cambiar de cubo, al pasar un cubo entero y con el reloj hacia atrás", () => {
    const calculos: [number, number, number][] = [];
    const cache = new CachePeriodoHistorico((id, desde, hasta) => {
      calculos.push([id, desde, hasta]);
      return vacio();
    }, () => 0);
    const t = 1_764_763_200; // un múltiplo de 600: el principio de un cubo de 7 días
    cache.obtener(1, "7d", t + 10, "UTC");
    cache.obtener(1, "7d", t + 599, "UTC");
    expect(calculos).toEqual([[1, t + 10 - 7 * 86_400, t + 10]]);
    cache.obtener(1, "7d", t + 600, "UTC");
    cache.obtener(1, "7d", t + 5, "UTC");
    cache.obtener(2, "7d", t + 5, "UTC");
    expect(calculos.map((c) => c[2])).toEqual([t + 10, t + 600, t + 5, t + 5]);
  });

  it("se recalcula cuando sube la generación de los avisos, y `olvidar` la borra", () => {
    let generacion = 0;
    let n = 0;
    const cache = new CachePeriodoHistorico(() => {
      n++;
      return vacio();
    }, () => generacion);
    cache.obtener(1, "24h", 1000, "UTC");
    cache.obtener(1, "24h", 1005, "UTC");
    expect(n).toBe(1);
    generacion++;
    cache.obtener(1, "24h", 1010, "UTC");
    expect(n).toBe(2);
    cache.olvidar(1);
    cache.obtener(1, "24h", 1015, "UTC");
    expect(n).toBe(3);
  });
});
