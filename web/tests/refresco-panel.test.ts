// Refresco fiable del panel: los ajustes de la instalación salen de una caché de un minuto
// (no de una petición a la placa en cada refresco de 5 s) y el indicador de refresco
// enseña la hora de los datos del servidor y avisa si la web deja de responder.

import type { DatabaseSync } from "node:sqlite";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CacheAjustes, VIGENCIA_AJUSTES_MS, VIGENCIA_ERROR_AJUSTES_MS } from "@/lib/ajustes-en-cache";
import { AJUSTES_DE_FABRICA } from "@/lib/api-estacion/ajustes";
import { ErrorEstacion } from "@/lib/api-estacion/cliente";
import type { Ajustes } from "@/lib/api-estacion/tipos";
import { valoresAjustesDesde } from "@/lib/ajustes-formulario";
import { abrirBaseDeDatos } from "@/lib/db";
import { guardarEstacion, type Estacion } from "@/lib/estaciones";
import { INTERVALOS_SIN_RESPUESTA, estadoRefresco, horaDe, intervaloMs, sinRespuesta } from "@/lib/refresco";
import { arrancarSimulador, type SimuladorEnMarcha } from "../simulador/estacion-simulada";

// El panel y las acciones usan la conexión compartida: en los tests, la base de cada test.
const compartida = vi.hoisted(() => ({ db: null as DatabaseSync | null }));
vi.mock("@/lib/db", async (original) => ({
  ...(await original<typeof import("@/lib/db")>()),
  db: () => compartida.db!,
}));
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));
// Sin cookie de modo: el panel se pide con `?vista=profundo`, que es donde están los ajustes.
vi.mock("next/headers", () => ({ cookies: async () => ({ get: () => undefined }) }));

function estacionFalsa(id: number, direccion = "10.0.0.2"): Estacion {
  return { id, direccion } as Estacion;
}

describe("CacheAjustes", () => {
  function preparar() {
    const reloj = { ahora: 1_000_000 };
    const lecturas: number[] = [];
    let fallar = false;
    const cache = new CacheAjustes(async (e) => {
      lecturas.push(e.id);
      if (fallar) throw new ErrorEstacion("timeout", "tiempo agotado");
      return { ajustes: AJUSTES_DE_FABRICA };
    }, () => reloj.ahora);
    return { cache, reloj, lecturas, fallar: (v: boolean) => (fallar = v) };
  }

  it("guarda una lectura buena un minuto por estación", async () => {
    const { cache, reloj, lecturas } = preparar();
    expect(await cache.obtener(estacionFalsa(1))).toEqual({ ajustes: AJUSTES_DE_FABRICA, error: null });
    reloj.ahora += 5_000;
    await cache.obtener(estacionFalsa(1));
    await cache.obtener(estacionFalsa(2));
    expect(lecturas).toEqual([1, 2]);
    reloj.ahora += VIGENCIA_AJUSTES_MS;
    await cache.obtener(estacionFalsa(1));
    expect(lecturas).toEqual([1, 2, 1]);
  });

  it("dos peticiones a la vez esperan a la misma lectura", async () => {
    const { cache, lecturas } = preparar();
    await Promise.all([cache.obtener(estacionFalsa(1)), cache.obtener(estacionFalsa(1))]);
    expect(lecturas).toEqual([1]);
  });

  it("un error no dura más de un ciclo de refresco", async () => {
    const { cache, reloj, lecturas, fallar } = preparar();
    fallar(true);
    expect(await cache.obtener(estacionFalsa(1))).toEqual({ ajustes: null, error: "tiempo agotado" });
    expect(VIGENCIA_ERROR_AJUSTES_MS).toBeLessThan(intervaloMs(5));
    await cache.obtener(estacionFalsa(1));
    expect(lecturas).toEqual([1]);
    fallar(false);
    reloj.ahora += intervaloMs(5);
    expect((await cache.obtener(estacionFalsa(1))).ajustes).toEqual(AJUSTES_DE_FABRICA);
    expect(lecturas).toEqual([1, 1]);
  });

  it("vuelve a leer si se olvida o si la estación cambia de dirección", async () => {
    const { cache, lecturas } = preparar();
    await cache.obtener(estacionFalsa(1));
    cache.olvidar(1);
    await cache.obtener(estacionFalsa(1));
    await cache.obtener(estacionFalsa(1, "10.0.0.9"));
    expect(lecturas).toEqual([1, 1, 1]);
  });

  it("un reloj que va hacia atrás no deja una lectura guardada para siempre", async () => {
    const { cache, reloj, lecturas } = preparar();
    await cache.obtener(estacionFalsa(1));
    reloj.ahora -= 3_600_000;
    await cache.obtener(estacionFalsa(1));
    expect(lecturas).toEqual([1, 1]);
  });
});

describe("panel contra el simulador: GET /api/ajustes", () => {
  let sim: SimuladorEnMarcha;
  let db: DatabaseSync;
  let estacion: Estacion;
  let lecturasAjustes: number;

  const limpiarGlobales = () => {
    delete (globalThis as { __setopsRecolector?: unknown }).__setopsRecolector;
    delete (globalThis as { __setopsCacheAjustes?: unknown }).__setopsCacheAjustes;
  };

  beforeEach(async () => {
    sim = await arrancarSimulador({ nombre: "caja1", host: "127.0.0.1", reloj: false, aleatorio: () => 0.5 });
    db = abrirBaseDeDatos(":memory:");
    compartida.db = db;
    estacion = guardarEstacion(sim.estacion.info(), `127.0.0.1:${sim.puerto}`, "manual", db).estacion;
    lecturasAjustes = 0;
    sim.servidor.on("request", (req) => {
      if (req.method === "GET" && req.url?.startsWith("/api/ajustes")) lecturasAjustes++;
    });
    limpiarGlobales();
  });
  afterEach(async () => {
    await sim.parar();
    db.close();
    compartida.db = null;
    limpiarGlobales();
  });

  async function renderizarPanel() {
    const { PanelEstacion } = await import("@/app/estaciones/[id]/panel");
    return PanelEstacion({
      params: Promise.resolve({ id: String(estacion.id) }),
      // Los ajustes de la instalación solo se leen en profundidad y en su subpágina (tests/panel-estacion.test.ts).
      searchParams: Promise.resolve({ vista: "profundo" }),
      pagina: "configuracion",
    });
  }

  function formularioAjustes(original: Ajustes, cambios: Partial<Ajustes>): FormData {
    const valores = { ...valoresAjustesDesde(original), ...cambios };
    const datos = new FormData();
    datos.set("estacion_id", String(estacion.id));
    datos.set("original", JSON.stringify(original));
    if (valores.calentador_instalado) datos.set("calentador_instalado", "on");
    datos.set("altitud_m", String(valores.altitud_m));
    if (valores.co2_autocalibracion) datos.set("co2_autocalibracion", "on");
    return datos;
  }

  it("dos renders seguidos piden los ajustes una sola vez, y tras cambiarlos se vuelven a leer", async () => {
    await renderizarPanel();
    await renderizarPanel();
    expect(lecturasAjustes).toBe(1);

    const { cambiarAjustes } = await import("@/app/estaciones/[id]/acciones");
    const r = await cambiarAjustes(null, formularioAjustes(sim.estacion.ajustes, { altitud_m: 640 }));
    expect(r).toMatchObject({ ok: true });
    // La acción lee los ajustes actuales antes de mandar el cambio: no cuenta como render.
    lecturasAjustes = 0;

    await renderizarPanel();
    expect(lecturasAjustes).toBe(1);
    await renderizarPanel();
    expect(lecturasAjustes).toBe(1);
  });

  it("los renders ven los ajustes nuevos tras el cambio", async () => {
    const { cacheAjustes } = await import("@/lib/ajustes-en-cache");
    await renderizarPanel();
    expect((await cacheAjustes().obtener(estacion)).ajustes?.altitud_m).toBe(0);
    const { cambiarAjustes } = await import("@/app/estaciones/[id]/acciones");
    await cambiarAjustes(null, formularioAjustes(sim.estacion.ajustes, { altitud_m: 640 }));
    await renderizarPanel();
    expect((await cacheAjustes().obtener(estacion)).ajustes?.altitud_m).toBe(640);
  });
});

describe("indicador de refresco", () => {
  const zona = "Europe/Madrid";
  // 2026-12-04 13:05:09 UTC = 14:05:09 en Madrid.
  const datos_ms = Date.UTC(2026, 11, 4, 13, 5, 9);

  it("al día: la hora es la de los datos del servidor, en la zona de la web", () => {
    expect(estadoRefresco({ segundos: 5, pausado: false, sinRespuesta: false, datos_ms, zona })).toEqual({
      estado: "activo",
      texto: "Se actualiza cada 5 s · datos de las 14:05:09",
    });
    expect(horaDe(datos_ms, "UTC")).toBe("13:05:09");
  });

  it("en pausa: dice de qué hora son los datos, aunque no lleguen otros", () => {
    expect(estadoRefresco({ segundos: 5, pausado: true, sinRespuesta: true, datos_ms, zona })).toEqual({
      estado: "pausado",
      texto: "Actualización en pausa · datos de las 14:05:09",
    });
  });

  it("sin respuesta: lo dice con la hora de los últimos datos", () => {
    expect(estadoRefresco({ segundos: 5, pausado: false, sinRespuesta: true, datos_ms, zona })).toEqual({
      estado: "sin-respuesta",
      texto: "Sin respuesta de la web desde las 14:05:09",
    });
  });

  it("avisa solo cuando pasan más de tres intervalos sin datos nuevos", () => {
    expect(INTERVALOS_SIN_RESPUESTA).toBe(3);
    const desde = 1_000_000;
    const espera = (ahora_ms: number, segundos = 5) => sinRespuesta({ segundos, esperandoDesde_ms: desde, ahora_ms });
    expect(espera(desde)).toBe(false);
    expect(espera(desde + 15_000)).toBe(false);
    expect(espera(desde + 15_001)).toBe(true);
    expect(espera(desde + 30_000, 10)).toBe(false);
    expect(espera(desde + 30_001, 10)).toBe(true);
    // Por debajo de 5 s no se pide más a menudo (docs/api.md), así que tampoco se avisa antes.
    expect(espera(desde + 15_000, 1)).toBe(false);
  });
});
