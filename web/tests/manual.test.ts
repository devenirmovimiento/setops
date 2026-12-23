// Modo manual de las cuatro salidas de siempre (docs/api.md, «GET /api/manual y PUT
// /api/manual» y «Modo manual» en las salvaguardas): la validación del cuerpo, el simulador con
// la precedencia de motivos del contrato, la API y el cliente, la acción del panel con su evento,
// lo que anota el recolector, el 409 `manual` de la prueba de salidas y lo que se pinta.

import type { DatabaseSync } from "node:sqlite";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { InsigniaManual } from "@/app/componentes/insignia-manual";
import { MenuSalida } from "@/app/componentes/menu-salida";
import { opcionesSalida } from "@/lib/menu-salida";
import { ListaSalidas } from "@/app/componentes/tarjeta-estado";
import { ClienteEstacion, comprobarEstado, comprobarManual } from "@/lib/api-estacion/cliente";
import {
  MANUAL_DE_ARRANQUE,
  fraseModo,
  resumenManual,
  salidasEnManual,
  validarManual,
} from "@/lib/api-estacion/manual";
import { CAPACIDADES, IDS_ACTUADOR } from "@/lib/api-estacion/tipos";
import { abrirBaseDeDatos } from "@/lib/db";
import { guardarClaveOta, guardarEstacion, type Estacion } from "@/lib/estaciones";
import { listarEventos, type Evento } from "@/lib/eventos";
import { explicarActuador, motivoBreve } from "@/lib/explicacion";
import { Recolector } from "@/lib/recolector";
import { EstacionSimulada, arrancarSimulador, type SimuladorEnMarcha } from "../simulador/estacion-simulada";

const compartida = vi.hoisted(() => ({ db: null as DatabaseSync | null }));
vi.mock("@/lib/db", async (original) => ({
  ...(await original<typeof import("@/lib/db")>()),
  db: () => compartida.db!,
}));
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));

const acciones = () => import("@/app/estaciones/[id]/acciones");
const CLAVE = "clave-de-actualizacion";

function simulada(opciones: Partial<ConstructorParameters<typeof EstacionSimulada>[0]> = {}): EstacionSimulada {
  const e = new EstacionSimulada({ nombre: "x", aleatorio: () => 0.5, claveOta: CLAVE, ...opciones });
  for (let i = 0; i < 120; i++) e.paso(1);
  return e;
}

/** Caja húmeda, caliente y sin CO₂: en automático no enciende nada. */
function cajaQueNoPideNada(e: EstacionSimulada): void {
  e.humedad_pct = 99;
  e.temperatura_c = 30;
  e.co2_ppm = 450;
}

describe("validación del cuerpo de PUT /api/manual", () => {
  it("acepta un cuerpo parcial con los tres modos", () => {
    expect(validarManual({ calentador: "encendido" })).toEqual({ ok: true, cambio: { calentador: "encendido" } });
    expect(validarManual({ atomizador_a: "auto", ventilador: "apagado" })).toEqual({
      ok: true,
      cambio: { atomizador_a: "auto", ventilador: "apagado" },
    });
  });

  it("rechaza el cuerpo vacío, un campo de otra salida y un valor que no es uno de los tres", () => {
    expect(validarManual({})).toEqual({
      ok: false,
      detalles: [{ campo: "atomizador_a, atomizador_b, ventilador, calentador", motivo: "falta al menos uno" }],
    });
    expect(validarManual({ luz_1: "encendido" })).toEqual({ ok: false, detalles: [{ campo: "luz_1", motivo: "campo desconocido" }] });
    expect(validarManual({ calentador: "on" })).toEqual({
      ok: false,
      detalles: [{ campo: "calentador", motivo: "debe ser auto, encendido o apagado" }],
    });
    expect(validarManual({ calentador: true })).toMatchObject({ ok: false });
    expect(validarManual([])).toMatchObject({ ok: false });
    expect(validarManual(null)).toMatchObject({ ok: false });
  });
});

describe("simulador en modo manual", () => {
  it("arranca todo en auto, lo anuncia y el grupo manual va detrás de los demás, salvo el autoajuste", () => {
    const e = simulada();
    expect(e.info().capacidades).toEqual(expect.arrayContaining([CAPACIDADES.manual, CAPACIDADES.nvs]));
    const estado = e.estado();
    expect(estado.manual).toEqual(MANUAL_DE_ARRANQUE);
    expect(Object.keys(estado).slice(-2)).toEqual(["manual", "autoajuste"]);
  });

  it("encendido a mano no tiene tiempo máximo y no mira las consignas", () => {
    const e = simulada();
    cajaQueNoPideNada(e);
    e.cambiarManual({ calentador: "encendido" });
    const maximo = e.consignas.tiempos_maximos.calentador_s;
    for (let s = 0; s < maximo * 3; s++) e.paso(1);
    expect(e.estado().actuadores.calentador).toMatchObject({ encendido: true, motivo: "manual", bloqueo_restante_s: 0 });
    expect(e.estado().actuadores.calentador.encendido_s).toBeGreaterThanOrEqual(maximo * 3 - 1);
    // Los demás siguen con el lazo.
    expect(e.estado().actuadores.atomizador_a.motivo).not.toBe("manual");
  });

  it("apagado a mano no enciende aunque la caja lo pida", () => {
    const e = simulada();
    // Con niebla seguida: el otro atomizador no para a reposar.
    e.ajustes.atomizadores_autoajuste = false;
    e.rafagaCaja.atomizadores_reposo_s = 0;
    e.humedad_pct = 60;
    e.cambiarManual({ atomizador_a: "apagado" });
    for (let s = 0; s < 30; s++) e.paso(1);
    expect(e.estado().actuadores.atomizador_a).toMatchObject({ encendido: false, motivo: "manual" });
    expect(e.estado().actuadores.atomizador_b).toMatchObject({ encendido: true, motivo: "bajo_consigna" });
  });

  it("manda sobre fuera de servicio", () => {
    const e = simulada();
    e.cambiarServicio(true);
    e.cambiarManual({ ventilador: "encendido" });
    e.paso(1);
    const a = e.estado().actuadores;
    expect(a.ventilador).toMatchObject({ encendido: true, motivo: "manual" });
    expect(a.calentador).toMatchObject({ encendido: false, motivo: "fuera_de_servicio" });
  });

  it("la pausa apaga lo manual y al terminar vuelve lo pedido", () => {
    const e = simulada();
    cajaQueNoPideNada(e);
    e.cambiarManual({ calentador: "encendido", ventilador: "apagado" });
    e.pausar(60);
    e.paso(1);
    expect(e.estado().actuadores.calentador).toMatchObject({ encendido: false, motivo: "pausa" });
    // Como el firmware: la pausa gana también a lo apagado a mano.
    expect(e.estado().actuadores.ventilador).toMatchObject({ encendido: false, motivo: "pausa" });
    e.reanudar();
    e.paso(1);
    expect(e.estado().actuadores.calentador).toMatchObject({ encendido: true, motivo: "manual" });
  });

  it("sin el SHT45 no enciende los atomizadores ni el calentador, pero sí el ventilador", () => {
    const e = simulada();
    e.cambiarManual({ atomizador_a: "encendido", calentador: "encendido", ventilador: "encendido" });
    e.fallar("sht45", true);
    e.paso(1);
    const a = e.estado().actuadores;
    expect(a.atomizador_a).toMatchObject({ encendido: false, motivo: "fallo_sensor" });
    expect(a.calentador).toMatchObject({ encendido: false, motivo: "fallo_sensor" });
    expect(a.ventilador).toMatchObject({ encendido: true, motivo: "manual" });
    expect(e.estado().manual).toMatchObject({ atomizador_a: "encendido", calentador: "encendido" });
    e.fallar("sht45", false);
    e.paso(1);
    expect(e.estado().actuadores.atomizador_a).toMatchObject({ encendido: true, motivo: "manual" });
  });

  it("por encima del techo de 35 °C el calentador a mano se apaga con sobretemperatura y vuelve al bajar de 34 °C", () => {
    const e = simulada();
    e.cambiarManual({ calentador: "encendido", atomizador_a: "encendido" });
    e.temperatura_c = 37;
    e.paso(1);
    const a = e.estado().actuadores;
    expect(a.calentador).toMatchObject({ encendido: false, motivo: "sobretemperatura" });
    expect(a.atomizador_a).toMatchObject({ encendido: true, motivo: "manual" });
    expect(e.estado().manual?.calentador).toBe("encendido");
    // Dentro de la histéresis sigue apagado; por debajo, vuelve solo.
    e.temperatura_c = 34.5;
    e.paso(1);
    expect(e.estado().actuadores.calentador.motivo).toBe("sobretemperatura");
    e.temperatura_c = 33;
    e.paso(1);
    expect(e.estado().actuadores.calentador).toMatchObject({ encendido: true, motivo: "manual" });
  });

  it("la prueba del calentador tampoco enciende por encima del techo", () => {
    const e = simulada();
    e.temperatura_c = 37;
    e.paso(1);
    expect(e.probar("calentador", 2)).toMatchObject({ actuador: "calentador" });
    e.paso(1);
    expect(e.estado().actuadores.calentador).toMatchObject({ encendido: false, motivo: "sobretemperatura" });
  });

  it("sin agua los atomizadores no encienden, y sin_agua manda sobre fallo_sensor", () => {
    const e = simulada({ sensorDeposito: true });
    e.cambiarManual({ atomizador_b: "encendido" });
    e.sinAgua = true;
    for (let s = 0; s < 10; s++) e.paso(1);
    expect(e.estado().actuadores.atomizador_b).toMatchObject({ encendido: false, motivo: "sin_agua" });
    e.fallar("sht45", true);
    e.paso(1);
    expect(e.estado().actuadores.atomizador_b.motivo).toBe("sin_agua");
  });

  it("manda sobre un bloqueo por tiempo máximo y al volver a auto decide desde apagado y sin bloqueo", () => {
    const e = simulada();
    // Recién llegado a su tiempo máximo: en su pausa de seguridad.
    Object.assign(e.actuadores.atomizador_a, { encendido: false, encendido_s: 0, bloqueo_restante_s: 120, motivo: "tiempo_maximo" });
    e.paso(1);
    expect(e.estado().actuadores.atomizador_a.motivo).toBe("tiempo_maximo");
    e.cambiarManual({ atomizador_a: "encendido" });
    expect(e.estado().actuadores.atomizador_a).toMatchObject({ encendido: true, motivo: "manual", bloqueo_restante_s: 0 });
    e.paso(5);
    e.cambiarManual({ atomizador_a: "auto" });
    const a = e.estado().actuadores.atomizador_a;
    expect(a.bloqueo_restante_s).toBe(0);
    expect(a.encendido_s).toBe(0);
    expect(e.estado().manual?.atomizador_a).toBe("auto");
  });

  it("no enciende un calentador que la caja no lleva: 409 no_instalado y no cambia nada", () => {
    const e = simulada({ conCalentador: false });
    expect(e.cambiarManual({ calentador: "encendido", ventilador: "encendido" })).toMatchObject({ ok: false, codigo: "no_instalado" });
    expect(e.modosManual()).toEqual(MANUAL_DE_ARRANQUE);
    // Apagarlo o volverlo a auto sí se puede; sigue diciendo que no está instalado.
    e.cambiarManual({ calentador: "apagado" });
    expect(e.estado().actuadores.calentador).toMatchObject({ instalado: false, motivo: "no_instalado" });
  });

  it("vive en RAM: un reinicio lo devuelve todo a auto", () => {
    const e = simulada();
    e.cambiarManual({ calentador: "encendido", atomizador_a: "apagado" });
    e.reiniciar("perro_guardian");
    expect(e.modosManual()).toEqual(MANUAL_DE_ARRANQUE);
  });

  it("una salida a mano no se prueba: 409 manual", () => {
    const e = simulada();
    e.cambiarManual({ ventilador: "apagado" });
    expect(e.probar("ventilador", 2)).toMatchObject({ ok: false, codigo: "manual" });
    expect(e.probar("calentador", 2)).toMatchObject({ actuador: "calentador" });
  });

  it("un firmware anterior al 0.22.0 no lo anuncia ni manda el grupo", () => {
    const e = simulada({ sinManual: true });
    expect(e.info().capacidades).not.toContain(CAPACIDADES.manual);
    expect(e.info().capacidades).not.toContain(CAPACIDADES.nvs);
    expect(e.estado()).not.toHaveProperty("manual");
    expect(e.placa()).not.toHaveProperty("nvs");
  });
});

describe("API /api/manual del simulador y cliente", () => {
  let sim: SimuladorEnMarcha;
  let cliente: ClienteEstacion;
  let url: string;

  beforeEach(async () => {
    sim = await arrancarSimulador({ nombre: "caja1", host: "127.0.0.1", reloj: false, aleatorio: () => 0.5, claveOta: CLAVE });
    url = `http://127.0.0.1:${sim.puerto}/api/manual`;
    cliente = new ClienteEstacion(`127.0.0.1:${sim.puerto}`);
  });
  afterEach(() => sim.parar());

  const put = (cuerpo: string, cabeceras: Record<string, string> = {}) =>
    fetch(url, { method: "PUT", headers: { "Content-Type": "application/json", ...cabeceras }, body: cuerpo });

  it("se lee con GET y con el estado; el PUT con la contraseña responde las cuatro", async () => {
    expect(await cliente.manual()).toEqual(MANUAL_DE_ARRANQUE);
    expect(await cliente.cambiarManual({ calentador: "encendido" }, CLAVE)).toEqual({ ...MANUAL_DE_ARRANQUE, calentador: "encendido" });
    const estado = await cliente.estado();
    expect(estado.manual).toEqual({ ...MANUAL_DE_ARRANQUE, calentador: "encendido" });
    expect(estado.actuadores.calentador.motivo).toBe("manual");
  });

  it("pide siempre la contraseña de actualización, también para volver a auto, aunque no haya token", async () => {
    const sin = await put('{"calentador":"auto"}');
    expect(sin.status).toBe(401);
    expect(sin.headers.get("www-authenticate")).toBe("Bearer");
    await expect(cliente.cambiarManual({ calentador: "auto" }, "otra-cosa")).rejects.toMatchObject({
      codigo: "no_autorizado",
      estadoHttp: 401,
      message: "la contraseña de actualización no es correcta",
    });
    // Antes de mirar el cuerpo: un cuerpo que no vale sin contraseña es 401, no 422.
    expect((await put("{}")).status).toBe(401);
  });

  it("sin contraseña de actualización en la estación: 403 manual_desactivado", async () => {
    sim.estacion.claveOta = null;
    await expect(cliente.cambiarManual({ ventilador: "encendido" }, CLAVE)).rejects.toMatchObject({
      codigo: "manual_desactivado",
      estadoHttp: 403,
    });
  });

  it("un cuerpo que no vale es 422 manual_invalido con detalles, y no cambia nada", async () => {
    const r = await put('{"calentador":"si","luz":"encendido"}', { Authorization: `Bearer ${CLAVE}` });
    expect(r.status).toBe(422);
    const cuerpo = (await r.json()) as { error: { codigo: string; detalles: { campo: string }[] } };
    expect(cuerpo.error.codigo).toBe("manual_invalido");
    expect(cuerpo.error.detalles.map((d) => d.campo).sort()).toEqual(["calentador", "luz"]);
    expect((await put("{}", { Authorization: `Bearer ${CLAVE}` })).status).toBe(422);
    expect(sim.estacion.modosManual()).toEqual(MANUAL_DE_ARRANQUE);
  });

  it("encender el calentador de una caja sin él es 409 no_instalado", async () => {
    sim.estacion.aplicarAjustes({ ...sim.estacion.ajustes, calentador_instalado: false });
    await expect(cliente.cambiarManual({ calentador: "encendido" }, CLAVE)).rejects.toMatchObject({
      codigo: "no_instalado",
      estadoHttp: 409,
    });
  });

  it("otro método es 405 con Allow: GET, PUT", async () => {
    const r = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: "{}" });
    expect(r.status).toBe(405);
    expect(r.headers.get("allow")).toBe("GET, PUT");
  });

  it("la prueba de una salida a mano responde 409 manual", async () => {
    await cliente.cambiarManual({ ventilador: "encendido" }, CLAVE);
    await expect(cliente.probarSalida({ actuador: "ventilador", duracion_s: 2 }, CLAVE)).rejects.toMatchObject({
      codigo: "manual",
      estadoHttp: 409,
    });
  });

  it("un grupo manual con otra forma es una respuesta inválida", () => {
    expect(() => comprobarManual({ ...MANUAL_DE_ARRANQUE, calentador: "on" })).toThrow(/calentador no es auto, encendido ni apagado/);
    expect(() => comprobarManual({ atomizador_a: "auto" })).toThrow(/falta atomizador_b/);
    const estado = sim.estacion.estado();
    expect(() => comprobarEstado({ ...estado, manual: { ...MANUAL_DE_ARRANQUE, ventilador: 1 } })).toThrow(/manual\.ventilador/);
    // Sin el grupo (firmware anterior), el estado vale y no lo trae.
    const sinGrupo: Record<string, unknown> = { ...estado };
    delete sinGrupo.manual;
    expect(comprobarEstado(sinGrupo)).not.toHaveProperty("manual");
  });

  it("un firmware sin la capacidad responde 404", async () => {
    const viejo = await arrancarSimulador({ nombre: "caja2", host: "127.0.0.1", reloj: false, sinManual: true, claveOta: CLAVE });
    try {
      await expect(new ClienteEstacion(`127.0.0.1:${viejo.puerto}`).manual()).rejects.toMatchObject({ codigo: "no_encontrado" });
    } finally {
      await viejo.parar();
    }
  });

  it("no envía nada a una estación con una API que la web no entiende", async () => {
    const otra = new ClienteEstacion(`127.0.0.1:${sim.puerto}`, { versionApi: 99 });
    await expect(otra.cambiarManual({ calentador: "apagado" }, CLAVE)).rejects.toMatchObject({ codigo: "api_incompatible" });
  });
});

describe("textos del modo manual", () => {
  it("dice qué está a mano y qué lo para", () => {
    const estado = { manual: { ...MANUAL_DE_ARRANQUE, calentador: "encendido", ventilador: "apagado" } as const };
    expect(salidasEnManual(estado).map((s) => s.id)).toEqual(["ventilador", "calentador"]);
    expect(resumenManual(salidasEnManual(estado))).toBe("Ventilador apagado a mano, Calentador encendido a mano");
    expect(salidasEnManual({})).toEqual([]);
    expect(fraseModo("calentador", "encendido")).toMatch(/no se apaga solo por tiempo; solo lo para el SHT45 caído o una pausa/);
    expect(fraseModo("atomizador_a", "encendido")).toMatch(/depósito sin agua/);
    expect(fraseModo("ventilador", "encendido")).not.toMatch(/SHT45/);
  });

  it("el motivo manual tiene su texto breve y su frase", () => {
    const a = { instalado: true, encendido: true, motivo: "manual", encendido_s: 90, bloqueo_restante_s: 0 };
    const ctx = { control: { temperatura_c: null, humedad_pct: null, co2_ppm: null } };
    expect(motivoBreve("calentador", a)).toBe("a mano");
    expect(explicarActuador("calentador", a, ctx).frase).toMatch(/^Encendido a mano desde hace 1 min 30 s: no se apaga solo por tiempo/);
    expect(explicarActuador("calentador", { ...a, encendido: false }, ctx).frase).toMatch(/^Apagado a mano/);
  });
});

describe("panel: control manual, eventos y recolector", () => {
  let sim: SimuladorEnMarcha;
  let db: DatabaseSync;
  let estacion: Estacion;

  beforeEach(async () => {
    sim = await arrancarSimulador({ nombre: "caja1", host: "127.0.0.1", reloj: false, aleatorio: () => 0.5, claveOta: CLAVE });
    db = abrirBaseDeDatos(":memory:");
    compartida.db = db;
    estacion = guardarEstacion(sim.estacion.info(), `127.0.0.1:${sim.puerto}`, "manual", db).estacion;
    delete (globalThis as { __setopsRecolector?: unknown }).__setopsRecolector;
  });
  afterEach(async () => {
    await sim.parar();
    db.close();
    compartida.db = null;
    delete (globalThis as { __setopsRecolector?: unknown }).__setopsRecolector;
  });

  function eventos(): Evento[] {
    return listarEventos(estacion.id, { porPagina: 1000 }, db)
      .eventos.filter((e) => e.tipo === "manual")
      .sort((a, b) => a.id - b.id);
  }

  function formulario(campos: Record<string, string>): FormData {
    const datos = new FormData();
    datos.set("estacion_id", String(estacion.id));
    for (const [nombre, valor] of Object.entries(campos)) datos.set(nombre, valor);
    return datos;
  }

  it("con la contraseña guardada enciende, anota el evento y el panel lo ve al momento", async () => {
    const { cambiarModoManual } = await acciones();
    const { recolector } = await import("@/lib/recolector");
    guardarClaveOta(estacion.id, CLAVE, db);
    const r = await cambiarModoManual(null, formulario({ modo: "calentador:encendido" }));
    expect(r).toMatchObject({ ok: true });
    expect(r.mensaje).toMatch(/^Calentador queda encendido a mano y no se apaga solo por tiempo/);
    expect(sim.estacion.modosManual().calentador).toBe("encendido");
    expect(recolector().vivo(estacion.id)?.estado?.manual?.calentador).toBe("encendido");
    expect(eventos()).toMatchObject([
      { tipo: "manual", gravedad: "aviso", datos: { origen: "web", actuador: "calentador", modo: "encendido" } },
    ]);
    const vuelta = await cambiarModoManual(null, formulario({ modo: "calentador:auto" }));
    expect(vuelta).toMatchObject({ ok: true });
    expect(eventos().map((e) => (e.datos as { modo: string }).modo)).toEqual(["encendido", "auto"]);
  });

  it("sin contraseña guardada la pide; la escrita se recuerda si la estación la acepta", async () => {
    const { cambiarModoManual } = await acciones();
    const sin = await cambiarModoManual(null, formulario({ modo: "ventilador:apagado" }));
    expect(sin).toMatchObject({ ok: false });
    expect(sin.mensaje).toMatch(/escribe la contraseña de actualización/);
    const mala = await cambiarModoManual(null, formulario({ modo: "ventilador:apagado", clave: "no-es-esta", recordar: "si" }));
    expect(mala).toMatchObject({ ok: false });
    expect(mala.mensaje).toMatch(/no es correcta/);
    const buena = await cambiarModoManual(null, formulario({ modo: "ventilador:apagado", clave: CLAVE, recordar: "si" }));
    expect(buena).toMatchObject({ ok: true });
    const { claveOtaDe } = await import("@/lib/estaciones");
    expect(claveOtaDe(estacion.id, db)).toBe(CLAVE);
  });

  it("no envía nada con una petición que no vale o sin la capacidad", async () => {
    const { cambiarModoManual } = await acciones();
    guardarClaveOta(estacion.id, CLAVE, db);
    expect(await cambiarModoManual(null, formulario({ modo: "luz:encendido" }))).toMatchObject({ ok: false });
    expect(await cambiarModoManual(null, formulario({ modo: "calentador:on" }))).toMatchObject({ ok: false });
    const vieja = guardarEstacion(
      { ...sim.estacion.info(), mac: "AA:BB:CC:00:00:02", capacidades: [CAPACIDADES.consignas, CAPACIDADES.prueba] },
      "10.0.0.51",
      "manual",
      db,
    ).estacion;
    const datos = formulario({ modo: "calentador:encendido", clave: CLAVE });
    datos.set("estacion_id", String(vieja.id));
    const r = await cambiarModoManual(null, datos);
    expect(r.mensaje).toMatch(/0\.22\.0/);
    expect(sim.estacion.modosManual()).toEqual(MANUAL_DE_ARRANQUE);
    expect(eventos()).toEqual([]);
  });

  it("el calentador no instalado da un mensaje claro", async () => {
    const { cambiarModoManual } = await acciones();
    guardarClaveOta(estacion.id, CLAVE, db);
    sim.estacion.aplicarAjustes({ ...sim.estacion.ajustes, calentador_instalado: false });
    const r = await cambiarModoManual(null, formulario({ modo: "calentador:encendido" }));
    expect(r).toMatchObject({ ok: false });
    expect(r.mensaje).toMatch(/la caja no lleva calentador/);
  });

  it("la prueba de una salida a mano dice que hay que volverla a Auto", async () => {
    const { probarSalida } = await acciones();
    guardarClaveOta(estacion.id, CLAVE, db);
    sim.estacion.cambiarManual({ ventilador: "encendido" });
    const r = await probarSalida(null, formulario({ prueba: "ventilador:encender" }));
    expect(r).toMatchObject({ ok: false });
    expect(r.mensaje).toMatch(/Ventilador está en modo manual\. Vuelve a ponerlo en «Auto»/);
  });

  it("el recolector apunta la vuelta a automático tras un reinicio y no repite lo hecho desde la web", async () => {
    const { cambiarModoManual } = await acciones();
    guardarClaveOta(estacion.id, CLAVE, db);
    let reloj = Date.now();
    const recolector = new Recolector({ db, ahora: () => reloj });
    const sondeo = async () => {
      for (let s = 0; s < 10; s++) sim.estacion.paso(1);
      reloj += 10_000;
      await recolector.sondearEstacion(estacion);
    };
    await sondeo();
    await cambiarModoManual(null, formulario({ modo: "calentador:encendido" }));
    await sondeo();
    await sondeo();
    sim.estacion.reiniciar("caida_tension");
    await sondeo();
    expect(eventos().map((e) => `${(e.datos as { modo: string }).modo}:${(e.datos as { origen: string }).origen}`)).toEqual([
      "encendido:web",
      "auto:estacion",
    ]);
    expect(eventos()[1].mensaje).toMatch(/Calentador vuelve a automático \(no pedido desde la web; un reinicio/);
  });

  it("el menú de cada salida enseña su selector y, sin calentador, no ofrece Encendido", () => {
    const pintar = (e: Partial<Estacion> = {}, conexion: "conectada" | "desconectada" = "conectada") => {
      const est = { ...estacion, capacidades: sim.estacion.info().capacidades, tiene_clave_ota: true, ...e };
      const estado = comprobarEstado(sim.estacion.estado());
      return IDS_ACTUADOR.map((id) => {
        const opciones = opcionesSalida(est, estado, conexion, id);
        return opciones
          ? renderToStaticMarkup(createElement(MenuSalida, { estacionId: est.id, tieneClave: est.tiene_clave_ota === true, opciones, nombre: id }))
          : "";
      }).join("");
    };
    sim.estacion.cambiarManual({ calentador: "encendido" });
    const html = pintar();
    expect(html).toMatch(/no se apaga sola por tiempo/);
    expect(html).toMatch(/un reinicio la vuelve a «Auto»/);
    for (const id of IDS_ACTUADOR) {
      expect(html).toContain(`data-menu-salida="${id}"`);
      expect(html).toContain(`value="${id}:encendido"`);
    }
    expect(html).toMatch(/aria-pressed="true"[^>]*value="calentador:encendido"|value="calentador:encendido"[^>]*aria-pressed="true"/);
    expect(html).toContain('data-clave="guardada"');
    // A mano no se prueba: sus botones de prueba, desactivados y con el motivo.
    expect(html).toContain("No ahora: está a mano: vuelve a «Auto» para probarla.");

    sim.estacion.cambiarManual({ calentador: "auto" });
    sim.estacion.aplicarAjustes({ ...sim.estacion.ajustes, calentador_instalado: false });
    const sinCalentador = pintar();
    expect(sinCalentador).not.toContain('value="calentador:encendido"');
    expect(sinCalentador).toContain('value="calentador:auto"');
    expect(sinCalentador).not.toContain('value="calentador:encender"');
    expect(sinCalentador).toContain("La caja no la lleva instalada");

    // Sin la capacidad, la línea del firmware; sin conexión, que no responde; sin capacidades leídas, nada.
    expect(pintar({ capacidades: [CAPACIDADES.prueba] })).toMatch(/data-sin-manual[\s\S]*0\.22\.0/);
    expect(pintar({}, "desconectada")).toMatch(/la estación no responde/);
    expect(pintar({ capacidades: [CAPACIDADES.consignas] })).not.toContain('type="submit"');
    expect(pintar({ capacidades: null })).toBe("");
  });

  it("lo que está a mano se ve en la insignia y en la lista de salidas", () => {
    sim.estacion.cambiarManual({ calentador: "encendido" });
    const estado = comprobarEstado(sim.estacion.estado());
    const insignia = renderToStaticMarkup(createElement(InsigniaManual, { estado }));
    expect(insignia).toContain('data-insignia-manual="encendido"');
    expect(insignia).toMatch(/Manual.*Calentador encendido a mano/);
    expect(renderToStaticMarkup(createElement(InsigniaManual, { estado: { manual: MANUAL_DE_ARRANQUE } }))).toBe("");
    const lista = renderToStaticMarkup(createElement(ListaSalidas, { estado }));
    expect(lista).toContain("data-nota-manual");
    expect(lista).toMatch(/Modo manual:.*Calentador encendido a mano/);
    expect(lista).toContain('data-motivo="manual"');
    // En el panel, el nombre de cada salida despliega su menú.
    const est = { ...estacion, capacidades: sim.estacion.info().capacidades };
    const conMenus = renderToStaticMarkup(
      createElement(ListaSalidas, {
        estado,
        menus: (id: string) => {
          const opciones = opcionesSalida(est, estado, "conectada", id);
          return opciones ? { estacionId: est.id, tieneClave: false, opciones } : null;
        },
      }),
    );
    expect(conMenus).toContain('id="lista-salidas"');
    expect(conMenus).toContain('data-menu-salida="calentador"');
    expect(conMenus).toContain('id="salida-calentador"');
  });
});
