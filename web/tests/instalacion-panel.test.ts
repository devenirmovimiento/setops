// Panel: ajustes de la instalación y calibración del CO₂ desde las acciones, contra el
// simulador, y la sección según las capacidades que anuncia el firmware.

import type { DatabaseSync } from "node:sqlite";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SeccionInstalacion } from "@/app/componentes/seccion-instalacion";
import { AJUSTES_DE_FABRICA } from "@/lib/api-estacion/ajustes";
import { CAPACIDADES, type Ajustes } from "@/lib/api-estacion/tipos";
import {
  mensajeErrorCalibracion,
  validarCalibracion,
  validarFormularioAjustes,
  valoresAjustesDesde,
} from "@/lib/ajustes-formulario";
import { abrirBaseDeDatos } from "@/lib/db";
import { guardarEstacion, type Estacion } from "@/lib/estaciones";
import { listarEventos, type Evento } from "@/lib/eventos";
import { SCD40_ESTABLE_TRAS_S, arrancarSimulador, type SimuladorEnMarcha } from "../simulador/estacion-simulada";

// Las acciones usan la conexión compartida: en los tests, la base de cada test.
const compartida = vi.hoisted(() => ({ db: null as DatabaseSync | null }));
vi.mock("@/lib/db", async (original) => ({
  ...(await original<typeof import("@/lib/db")>()),
  db: () => compartida.db!,
}));
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));

const acciones = () => import("@/app/estaciones/[id]/acciones");

let sim: SimuladorEnMarcha;
let db: DatabaseSync;
let estacion: Estacion;
let peticiones: string[];

beforeEach(async () => {
  sim = await arrancarSimulador({ nombre: "caja1", host: "127.0.0.1", reloj: false, aleatorio: () => 0.5 });
  db = abrirBaseDeDatos(":memory:");
  compartida.db = db;
  estacion = guardarEstacion(sim.estacion.info(), `127.0.0.1:${sim.puerto}`, "manual", db).estacion;
  // Cuenta las escrituras que llegan a la estación simulada.
  peticiones = [];
  sim.servidor.on("request", (req) => {
    if (req.method !== "GET") peticiones.push(`${req.method} ${req.url}`);
  });
});
afterEach(async () => {
  await sim.parar();
  db.close();
  compartida.db = null;
});

function eventos(tipo: string): Evento[] {
  return listarEventos(estacion.id, { porPagina: 1000 }, db).eventos.filter((e) => e.tipo === tipo);
}

function formularioAjustes(original: Ajustes, cambios: Partial<Record<keyof Ajustes, string | boolean>>): FormData {
  const valores = { ...valoresAjustesDesde(original), ...cambios };
  const datos = new FormData();
  datos.set("estacion_id", String(estacion.id));
  datos.set("original", JSON.stringify(original));
  if (valores.calentador_instalado) datos.set("calentador_instalado", "on");
  datos.set("altitud_m", String(valores.altitud_m));
  if (valores.co2_autocalibracion) datos.set("co2_autocalibracion", "on");
  if (valores.atomizadores_autoajuste) datos.set("atomizadores_autoajuste", "on");
  return datos;
}

function formularioCalibracion(referencia: string, confirmar: boolean): FormData {
  const datos = new FormData();
  datos.set("estacion_id", String(estacion.id));
  datos.set("referencia_ppm", referencia);
  if (confirmar) datos.set("confirmar", "on");
  return datos;
}

describe("acción de ajustes de la instalación", () => {
  it("cambiar los ajustes actualiza la estación y anota un evento con anterior y nuevo", async () => {
    const { cambiarAjustes } = await acciones();
    const original = sim.estacion.ajustes;
    expect(original).toEqual(AJUSTES_DE_FABRICA);
    const r = await cambiarAjustes(
      null,
      formularioAjustes(original, { calentador_instalado: false, altitud_m: "620" }),
    );
    expect(r.ok).toBe(true);
    expect(r.ajustes).toEqual({ calentador_instalado: false, altitud_m: 620, co2_autocalibracion: false, deposito_sensor: false, sonda_sustrato: false, ventilador_potencia_pct: 100, atomizadores_autoajuste: true, atomizadores_rafaga_s: 30, atomizadores_reposo_s: 90, correccion_humedad_pct: 0, correccion_temperatura_c: 0, correccion_sustrato_c: 0, correccion_humedad_2_pct: 0, correccion_temperatura_2_c: 0, sonda_sustrato_en: "sustrato", salidas_activas_bajo: [] });
    expect(sim.estacion.ajustesJson()).toEqual(r.ajustes);
    expect(sim.estacion.estado().actuadores.calentador.instalado).toBe(false);
    // Solo se manda lo que cambia.
    expect(peticiones).toEqual(["PUT /api/ajustes"]);
    expect(r.mensaje).toMatch(/Calentador instalado → no instalado, Altitud 0 → 620 m/);

    const [e] = eventos("ajustes");
    expect(e).toMatchObject({
      gravedad: "info",
      datos: { anterior: { calentador_instalado: true, altitud_m: 0 }, nuevo: { calentador_instalado: false, altitud_m: 620 } },
    });
    expect(e.mensaje).toMatch(/^Ajustes de la instalación cambiados desde la web: /);
  });

  it("sin cambios no envía nada ni anota evento", async () => {
    const { cambiarAjustes } = await acciones();
    const r = await cambiarAjustes(null, formularioAjustes(sim.estacion.ajustes, {}));
    expect(r).toMatchObject({ ok: true, mensaje: "No has cambiado ningún ajuste." });
    expect(peticiones).toEqual([]);
    expect(eventos("ajustes")).toEqual([]);
  });

  it.each([
    ["4000", "Altitud: debe estar entre 0 y 3000 m"],
    ["-5", "Altitud: debe estar entre 0 y 3000 m"],
    ["620,5", "Altitud: debe ser un número entero"],
    ["mucha", "Altitud: no es un número"],
    ["", "Altitud: falta el valor"],
  ])("la altitud «%s» no llega a enviarse y da un mensaje por campo", async (altitud, mensaje) => {
    const { cambiarAjustes } = await acciones();
    const r = await cambiarAjustes(null, formularioAjustes(sim.estacion.ajustes, { altitud_m: altitud }));
    expect(r.ok).toBe(false);
    expect(r.errores).toEqual([{ campo: "altitud_m", mensaje }]);
    expect(peticiones).toEqual([]);
    expect(sim.estacion.ajustes).toEqual(AJUSTES_DE_FABRICA);
    expect(eventos("ajustes")).toEqual([]);
  });

  it("no envía nada a una estación sin la capacidad", async () => {
    db.prepare("UPDATE estaciones SET capacidades = ? WHERE id = ?").run(
      JSON.stringify([CAPACIDADES.consignas]),
      estacion.id,
    );
    const { cambiarAjustes } = await acciones();
    const r = await cambiarAjustes(null, formularioAjustes(sim.estacion.ajustes, { altitud_m: "100" }));
    expect(r.ok).toBe(false);
    expect(r.mensaje).toMatch(/actualízalo/);
    expect(peticiones).toEqual([]);
  });

  it("acepta el punto de miles y manda solo lo tocado", () => {
    const r = validarFormularioAjustes(AJUSTES_DE_FABRICA, {
      ...valoresAjustesDesde(AJUSTES_DE_FABRICA),
      altitud_m: " 1.200 ",
      co2_autocalibracion: true,
    });
    expect(r).toEqual({
      ok: true,
      cambio: { altitud_m: 1200, co2_autocalibracion: true },
      ajustes: { calentador_instalado: true, altitud_m: 1200, co2_autocalibracion: true, deposito_sensor: false, sonda_sustrato: false, ventilador_potencia_pct: 100, atomizadores_autoajuste: true, correccion_humedad_pct: 0, correccion_temperatura_c: 0, correccion_sustrato_c: 0, correccion_humedad_2_pct: 0, correccion_temperatura_2_c: 0, sonda_sustrato_en: "sustrato", salidas_activas_bajo: [] },
    });
  });
});

describe("acción de calibrar el CO₂", () => {
  /** Deja el SCD40 con más de 3 minutos midiendo sin fallos. */
  function estabilizar() {
    for (let i = 0; i < SCD40_ESTABLE_TRAS_S + 5; i++) sim.estacion.paso(1);
  }

  it("sin la casilla de confirmación no se envía", async () => {
    estabilizar();
    const { calibrarCo2 } = await acciones();
    const r = await calibrarCo2(null, formularioCalibracion("420", false));
    expect(r.ok).toBe(false);
    expect(r.errores.map((e) => e.campo)).toEqual(["confirmar"]);
    expect(peticiones).toEqual([]);
    expect(eventos("calibracion_co2")).toEqual([]);
  });

  it.each([
    ["300", "Referencia: debe estar entre 400 y 2000 ppm"],
    ["420,5", "Referencia: debe ser un número entero"],
    ["", "Referencia: falta el valor"],
  ])("la referencia «%s» no se envía", async (referencia, mensaje) => {
    estabilizar();
    const { calibrarCo2 } = await acciones();
    const r = await calibrarCo2(null, formularioCalibracion(referencia, true));
    expect(r.ok).toBe(false);
    expect(r.errores).toEqual([{ campo: "referencia_ppm", mensaje }]);
    expect(peticiones).toEqual([]);
  });

  it("con el sensor sin preparar traduce no_preparado a un mensaje claro y no anota nada", async () => {
    // Recién arrancado: el SCD40 no lleva 3 minutos midiendo.
    const { calibrarCo2 } = await acciones();
    const r = await calibrarCo2(null, formularioCalibracion("420", true));
    expect(r).toMatchObject({ ok: false, codigo: "no_preparado", errores: [] });
    expect(r.mensaje).toBe(mensajeErrorCalibracion("no_preparado", ""));
    expect(r.mensaje).toMatch(/todavía no está listo para calibrar: tiene que llevar al menos 3 minutos/);
    expect(r.mensaje).toMatch(/No se ha calibrado nada/);
    expect(peticiones).toEqual(["POST /api/calibracion/co2"]);
    expect(eventos("calibracion_co2")).toEqual([]);
  });

  it("calibra, devuelve la corrección y anota un evento", async () => {
    estabilizar();
    const { calibrarCo2 } = await acciones();
    const r = await calibrarCo2(null, formularioCalibracion("420", true));
    expect(r).toMatchObject({ ok: true, correccion_ppm: expect.any(Number) });
    expect(r.mensaje).toMatch(/calibrado a 420 ppm/);
    // La estación simulada mide ahora la referencia.
    expect(Math.abs(sim.estacion.co2_ppm + sim.estacion.desviacionCo2_ppm - 420)).toBeLessThan(1);
    const [e] = eventos("calibracion_co2");
    expect(e).toMatchObject({ gravedad: "info", datos: { referencia_ppm: 420, correccion_ppm: r.correccion_ppm } });
    expect(e.mensaje).toMatch(/^Sensor de CO₂ recalibrado desde la web con una referencia de 420 ppm/);
  });

  it("si el sensor la rechaza lo dice y no anota nada", async () => {
    estabilizar();
    sim.estacion.rechazarCalibracion = true;
    const { calibrarCo2 } = await acciones();
    const r = await calibrarCo2(null, formularioCalibracion("420", true));
    expect(r).toMatchObject({ ok: false, codigo: "calibracion_rechazada" });
    expect(r.mensaje).toMatch(/ha rechazado la calibración/);
    expect(eventos("calibracion_co2")).toEqual([]);
  });

  it("validarCalibracion junta los errores de referencia y confirmación", () => {
    const r = validarCalibracion("5000", false);
    expect(r.ok).toBe(false);
    if (r.ok) return;
    expect(r.detalles.map((d) => d.campo)).toEqual(["referencia_ppm", "confirmar"]);
  });
});

describe("sección «Ajustes de la instalación» según las capacidades", () => {
  const render = (capacidades: string[] | null, ajustes: Ajustes | null = AJUSTES_DE_FABRICA) =>
    renderToStaticMarkup(
      createElement(SeccionInstalacion, {
        estacion: { id: 1, capacidades, version_api: 1 },
        ajustes,
        errorAjustes: null,
      }),
    );

  it("con un firmware sin las capacidades explica que hay que actualizarlo", () => {
    const html = render([CAPACIDADES.consignas, CAPACIDADES.diagnostico], null);
    expect(html).toContain("Ajustes de la instalación");
    expect(html).toContain('data-sin-capacidad="ajustes"');
    expect(html).toContain('data-sin-capacidad="calibracion_co2"');
    expect(html).toMatch(/Actualiza su firmware/);
    expect(html).not.toContain("<form");
  });

  it("con las dos capacidades muestra los dos formularios", () => {
    const html = render([CAPACIDADES.ajustes, CAPACIDADES.calibracion_co2]);
    expect(html).toContain("Esta caja lleva calentador");
    expect(html).toContain('name="altitud_m"');
    expect(html).toContain("Calibrar el sensor de CO₂");
    expect(html).toContain('value="420"');
    expect(html).toContain('name="confirmar"');
    expect(html).not.toContain("data-sin-capacidad");
  });

  it("con ajustes pero sin calibración, solo el formulario de ajustes y el aviso de la calibración", () => {
    const html = render([CAPACIDADES.ajustes]);
    expect(html).toContain('name="altitud_m"');
    expect(html).toContain('data-sin-capacidad="calibracion_co2"');
    expect(html).toMatch(/solo guarda la altitud y la autocalibración/);
  });

  it("con una estación incompatible no ofrece formularios", () => {
    const html = renderToStaticMarkup(
      createElement(SeccionInstalacion, {
        estacion: { id: 1, capacidades: [CAPACIDADES.ajustes, CAPACIDADES.calibracion_co2], version_api: 99 },
        ajustes: AJUSTES_DE_FABRICA,
        errorAjustes: null,
      }),
    );
    expect(html).not.toContain("<form");
    expect(html).toMatch(/actualiza la web/);
  });
});
