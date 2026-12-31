// Panel: la sección «Luz, aire y bomba» de «Configuración» y sus acciones (`PUT /api/funciones`
// y `POST /api/rellenado/rearmar`) contra el simulador, la prueba de la bomba bloqueada y la
// composición, que no deja montar una bomba sin el flotador.

import type { DatabaseSync } from "node:sqlite";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SeccionFunciones } from "@/app/componentes/seccion-funciones";
import { CONSIGNAS_DE_FABRICA } from "@/lib/api-estacion/consignas";
import { FUNCIONES_DE_FABRICA } from "@/lib/api-estacion/funciones";
import { abrirBaseDeDatos } from "@/lib/db";
import { guardarClaveOta, guardarEstacion, type Estacion } from "@/lib/estaciones";
import { listarEventos } from "@/lib/eventos";
import { arrancarSimulador, type OpcionesSimulador, type SimuladorEnMarcha } from "../simulador/estacion-simulada";

const compartida = vi.hoisted(() => ({ db: null as DatabaseSync | null }));
vi.mock("@/lib/db", async (original) => ({
  ...(await original<typeof import("@/lib/db")>()),
  db: () => compartida.db!,
}));
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));

const acciones = () => import("@/app/estaciones/[id]/acciones");

const BOMBA = { id: "bomba", funcion: "rellenado", pin: 14 } as const;
const LUZ = { id: "luz_1", funcion: "luz", pin: 13 } as const;

let sim: SimuladorEnMarcha;
let db: DatabaseSync;
let estacion: Estacion;
let peticiones: string[];

async function arrancar(opciones: Partial<OpcionesSimulador> = {}) {
  sim = await arrancarSimulador({ nombre: "caja1", host: "127.0.0.1", reloj: false, aleatorio: () => 0.5, ...opciones });
  estacion = guardarEstacion(sim.estacion.info(), `127.0.0.1:${sim.puerto}`, "manual", db).estacion;
  peticiones = [];
  sim.servidor.on("request", (req) => {
    if (req.method !== "GET") peticiones.push(`${req.method} ${req.url}`);
  });
}

beforeEach(() => {
  db = abrirBaseDeDatos(":memory:");
  compartida.db = db;
  delete (globalThis as { __setopsRecolector?: unknown }).__setopsRecolector;
});
afterEach(async () => {
  await sim?.parar();
  db.close();
  compartida.db = null;
  delete (globalThis as { __setopsRecolector?: unknown }).__setopsRecolector;
});

const eventos = (tipo: string) => listarEventos(estacion.id, { porPagina: 100 }, db).eventos.filter((e) => e.tipo === tipo);

function formulario(campos: Record<string, string>): FormData {
  const datos = new FormData();
  datos.set("estacion_id", String(estacion.id));
  datos.set("original", JSON.stringify(FUNCIONES_DE_FABRICA));
  for (const [k, v] of Object.entries(campos)) datos.set(k, v);
  return datos;
}

describe("acción de las funciones", () => {
  it("manda solo lo tocado, la estación lo aplica y queda un evento", async () => {
    await arrancar();
    const { cambiarFunciones } = await acciones();
    const r = await cambiarFunciones(null, formulario({ grupo: "luz", encender: "07:30", apagar: "20:00" }));
    expect(r).toMatchObject({ ok: true, funciones: { luz: { encender_min: 450, apagar_min: 1200 } } });
    expect(r.mensaje).toMatch(/de 07:30 a 20:00/);
    expect(peticiones).toEqual(["PUT /api/funciones"]);
    expect(sim.estacion.funciones.luz.encender_min).toBe(450);
    expect(eventos("funciones")).toHaveLength(1);
  });

  it("no manda lo que no vale: la recirculación más larga que el máximo del ventilador", async () => {
    await arrancar();
    const { cambiarFunciones } = await acciones();
    const max = CONSIGNAS_DE_FABRICA.tiempos_maximos.ventilador_s;
    const r = await cambiarFunciones(null, formulario({ grupo: "recirculacion", periodo_min: "30", duracion_s: String(max + 1), con_niebla: "on" }));
    expect(r.ok).toBe(false);
    expect(r.errores[0]).toMatchObject({ campo: "recirculacion.duracion_s", mensaje: expect.stringMatching(/tiempo máximo encendido del ventilador/) });
    expect(peticiones).toEqual([]);
  });

  it("deja la recirculación siempre encendida y lo cuenta en el evento", async () => {
    await arrancar();
    const { cambiarFunciones } = await acciones();
    const campos = { grupo: "recirculacion", periodo_min: "30", duracion_s: "120", con_niebla: "on" };
    const original = JSON.stringify(sim.estacion.funciones);
    const r = await cambiarFunciones(null, formulario({ ...campos, original, continua: "on" }));
    expect(r).toMatchObject({ ok: true, funciones: { recirculacion: { periodo_s: 1800, duracion_s: 120, continua: true } } });
    expect(eventos("funciones")[0].mensaje).toMatch(/recirculación siempre encendida/);
    // Y sin la casilla se vuelve a los ciclos.
    const s = await cambiarFunciones(null, formulario({ ...campos, original: JSON.stringify(sim.estacion.funciones) }));
    expect(s.mensaje).toMatch(/recirculación 120 s cada 30 min y mientras nebuliza/);
    expect(sim.estacion.funciones.recirculacion.continua).toBe(false);
  });

  it("sin la capacidad no hace nada", async () => {
    await arrancar({ sinHora: true });
    const { cambiarFunciones } = await acciones();
    const r = await cambiarFunciones(null, formulario({ grupo: "rellenado", max_s: "20", pausa_min: "30", dia_max: "4" }));
    expect(r).toMatchObject({ ok: false, mensaje: expect.stringMatching(/actualízalo/) });
    expect(peticiones).toEqual([]);
  });
});

describe("rearmar la bomba", () => {
  it("mira antes el flotador y la bomba, rearma y lo deja en los eventos con la causa", async () => {
    await arrancar({ salidasExtra: [BOMBA], sensorDeposito: true, flotadorRoto: true });
    for (let i = 0; i < 40; i++) sim.estacion.paso(1);
    const { rearmarBomba } = await acciones();
    const datos = new FormData();
    datos.set("estacion_id", String(estacion.id));
    const r = await rearmarBomba(null, datos);
    expect(r).toMatchObject({ ok: true, rellenado: { estado: "reposo" } });
    expect(r.mensaje).toMatch(/falta agua/);
    expect(peticiones).toEqual(["POST /api/rellenado/rearmar"]);
    expect(eventos("rellenado_rearme")[0].mensaje).toMatch(/agotó su tiempo máximo/);
    // Ya no está bloqueada: no hay nada que rearmar.
    const otra = await rearmarBomba(null, datos);
    expect(otra.mensaje).toMatch(/no está bloqueada/);
  });

  it("sin el flotador activado no rearma", async () => {
    await arrancar({ salidasExtra: [BOMBA], sensorDeposito: true, flotadorRoto: true });
    for (let i = 0; i < 40; i++) sim.estacion.paso(1);
    sim.estacion.ajustes = { ...sim.estacion.ajustes, deposito_sensor: false };
    const { rearmarBomba } = await acciones();
    const datos = new FormData();
    datos.set("estacion_id", String(estacion.id));
    const r = await rearmarBomba(null, datos);
    expect(r).toMatchObject({ ok: false, mensaje: expect.stringMatching(/flotador del depósito no está activado/) });
    expect(peticiones).toEqual([]);
  });

  it("probar la bomba bloqueada lo explica", async () => {
    await arrancar({ salidasExtra: [BOMBA], sensorDeposito: true, flotadorRoto: true, claveOta: "clave-de-prueba-1" });
    for (let i = 0; i < 40; i++) sim.estacion.paso(1);
    guardarClaveOta(estacion.id, "clave-de-prueba-1", db);
    const { probarSalida } = await acciones();
    const datos = new FormData();
    datos.set("estacion_id", String(estacion.id));
    datos.set("prueba", "bomba:encender");
    const r = await probarSalida(null, datos);
    expect(r).toMatchObject({ ok: false, mensaje: expect.stringMatching(/bomba de rellenado está bloqueada.*rearmala/) });
  });
});

describe("composición: la bomba exige el flotador", () => {
  it("no la manda sin el flotador activado y lo dice", async () => {
    await arrancar({ claveOta: "clave-de-prueba-1" });
    const { cambiarComposicion } = await acciones();
    const datos = new FormData();
    datos.set("estacion_id", String(estacion.id));
    datos.set("nueva_id", "bomba");
    datos.set("nueva_funcion", "rellenado");
    datos.set("nueva_pin", "14");
    datos.set("nueva_conmutador", "rele");
    datos.set("confirmar", "on");
    datos.set("clave", "clave-de-prueba-1");
    const r = await cambiarComposicion(null, datos);
    expect(r).toMatchObject({ ok: false, mensaje: expect.stringMatching(/flotador/) });
    expect(peticiones).toEqual([]);
  });
});

describe("la sección", () => {
  const html = (props: Parameters<typeof SeccionFunciones>[0]) => renderToStaticMarkup(createElement(SeccionFunciones, props));

  it("con salidas de cada función, su formulario; sin ellas, el enlace a Composición", async () => {
    await arrancar({ salidasExtra: [LUZ] });
    sim.estacion.paso(1);
    const h = html({ estacion, estado: sim.estacion.estado(), funciones: FUNCIONES_DE_FABRICA, consignas: CONSIGNAS_DE_FABRICA });
    expect(h).toContain('data-funcion="luz"');
    expect(h).toMatch(/sin hora la luz queda apagada/);
    expect(h).toMatch(/sigue encendida/);
    expect(h).toContain('data-sin-salidas="recirculacion"');
    expect(h).toContain('data-sin-salidas="rellenado"');
    expect(h).toContain(`/estaciones/${estacion.id}/composicion`);
    expect(h).not.toContain('data-funcion="rellenado"');
  });

  it("«Siempre apagada» solo se ofrece si el firmware la tiene, y se guarda sin perder las horas", async () => {
    await arrancar({ salidasExtra: [LUZ] });
    sim.estacion.paso(1);
    const { cambiarFunciones } = await acciones();
    const seccion = (funciones: typeof FUNCIONES_DE_FABRICA) => html({ estacion, estado: sim.estacion.estado(), funciones, consignas: CONSIGNAS_DE_FABRICA });
    expect(seccion(FUNCIONES_DE_FABRICA)).not.toContain('id="luz-apagada"');
    expect(seccion(sim.estacion.funciones)).toContain('id="luz-apagada"');
    const original = JSON.stringify(sim.estacion.funciones);
    const r = await cambiarFunciones(null, formulario({ grupo: "luz", encender: "08:00", apagar: "20:00", apagada: "on", original }));
    expect(r).toMatchObject({ ok: true, mensaje: expect.stringContaining("luz siempre apagada") });
    expect(sim.estacion.funciones.luz).toMatchObject({ encender_min: 480, apagar_min: 1200, apagada: true });
    expect(seccion(sim.estacion.funciones)).toContain(": siempre apagada");
    const vuelta = await cambiarFunciones(null, formulario({ grupo: "luz", encender: "08:00", apagar: "20:00", original: JSON.stringify(sim.estacion.funciones) }));
    expect(vuelta.ok).toBe(true);
    expect(sim.estacion.funciones.luz.apagada).toBe(false);
  });

  it("la bomba bloqueada enseña su estado con la causa y el botón de rearmar", async () => {
    await arrancar({ salidasExtra: [BOMBA], sensorDeposito: true, flotadorRoto: true });
    for (let i = 0; i < 40; i++) sim.estacion.paso(1);
    const h = html({ estacion, estado: sim.estacion.estado(), funciones: FUNCIONES_DE_FABRICA, consignas: CONSIGNAS_DE_FABRICA });
    expect(h).toContain('data-estado-bomba="bloqueada"');
    expect(h).toMatch(/agotó su tiempo máximo sin que el flotador/);
    expect(h).toContain("Rearmar la bomba");
    expect(h).toContain('data-funcion="rellenado"');
  });

  it("sin funciones leídas lo dice", async () => {
    await arrancar();
    const h = html({ estacion, estado: sim.estacion.estado(), funciones: null, consignas: null });
    expect(h).toContain("data-sin-funciones");
  });
});
