// Fuera de servicio (docs/api.md, «/api/servicio»): el simulador lo implementa como el
// firmware (persistente, también tras el reinicio de una actualización), el cliente lo
// cambia, el panel lo ofrece con confirmación solo con la capacidad, la portada lo dice,
// los eventos quedan sin repetirse y las alertas de clima y de actuadores callan.

import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import type { DatabaseSync } from "node:sqlite";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SeccionPausa } from "@/app/componentes/seccion-pausa";
import { SeccionServicio } from "@/app/componentes/seccion-servicio";
import { TarjetaEstado } from "@/app/componentes/tarjeta-estado";
import { TarjetaPortada } from "@/app/componentes/tarjeta-portada";
import { MotorAlertas, alertasActivas, alertasResueltas } from "@/lib/alertas";
import { ClienteEstacion, comprobarEstado, comprobarServicio } from "@/lib/api-estacion/cliente";
import { CONSIGNAS_DE_FABRICA } from "@/lib/api-estacion/consignas";
import { validarServicio } from "@/lib/api-estacion/servicio";
import { CAPACIDADES, IDS_ACTUADOR, fueraDeServicio, type EstadoEstacion } from "@/lib/api-estacion/tipos";
import { abrirBaseDeDatos } from "@/lib/db";
import { guardarEstacion, guardarToken, type Estacion } from "@/lib/estaciones";
import { anotarEvento, listarEventos, type Evento } from "@/lib/eventos";
import { resumenPortada } from "@/lib/portada";
import { Recolector, conexionDe, type EstadoVivo } from "@/lib/recolector";
import { EstacionSimulada, arrancarSimulador, type SimuladorEnMarcha } from "../simulador/estacion-simulada";

// Las acciones usan la conexión compartida: en los tests, la base de cada test.
const compartida = vi.hoisted(() => ({ db: null as DatabaseSync | null }));
vi.mock("@/lib/db", async (original) => ({
  ...(await original<typeof import("@/lib/db")>()),
  db: () => compartida.db!,
}));
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));

const acciones = () => import("@/app/estaciones/[id]/acciones");
const TOKEN = "clave-secreta-123";
const MIN = 60_000;

/** Caja seca, fría y cargada de CO₂: en servicio lo tendría todo encendido. */
function cajaQueLoPideTodo(e: EstacionSimulada): void {
  // Si pilla a los atomizadores en el reposo de una ráfaga, hasta que empiece la siguiente.
  do {
    e.humedad_pct = 70;
    e.temperatura_c = 15;
    e.co2_ppm = 1500;
    e.paso(1);
  } while (e.actuadores.atomizador_a.motivo === "reposo");
}

function encendidos(e: EstacionSimulada): string[] {
  return IDS_ACTUADOR.filter((id) => e.actuadores[id].encendido);
}

function simulada(opciones: Partial<ConstructorParameters<typeof EstacionSimulada>[0]> = {}): EstacionSimulada {
  const e = new EstacionSimulada({ nombre: "x", aleatorio: () => 0.5, ...opciones });
  for (let i = 0; i < 120; i++) e.paso(1);
  return e;
}

describe("validación del cuerpo", () => {
  it("solo acepta fuera_de_servicio con un booleano de verdad", () => {
    expect(validarServicio({ fuera_de_servicio: true })).toEqual({ ok: true, fuera_de_servicio: true });
    expect(validarServicio({ fuera_de_servicio: false })).toEqual({ ok: true, fuera_de_servicio: false });
    const booleano = [{ campo: "fuera_de_servicio", motivo: "debe ser true o false" }];
    for (const malo of [1, 0, "true", null]) {
      expect(validarServicio({ fuera_de_servicio: malo })).toEqual({ ok: false, detalles: booleano });
    }
    expect(validarServicio({})).toEqual({ ok: false, detalles: [{ campo: "fuera_de_servicio", motivo: "falta" }] });
    expect(validarServicio({ fuera_de_servicio: true, otro: 1 })).toEqual({
      ok: false,
      detalles: [{ campo: "otro", motivo: "campo desconocido" }],
    });
    expect(validarServicio([true]).ok).toBe(false);
    expect(validarServicio(null).ok).toBe(false);
  });
});

describe("simulador fuera de servicio", () => {
  it("apaga todo al momento con su motivo, lo dice en el estado y los sensores siguen", () => {
    const e = simulada();
    cajaQueLoPideTodo(e);
    expect(encendidos(e)).toEqual([...IDS_ACTUADOR]);
    expect(e.estado().fuera_de_servicio).toBe(false);

    expect(e.cambiarServicio(true)).toEqual({ fuera_de_servicio: true });
    const estado = e.estado();
    expect(estado.fuera_de_servicio).toBe(true);
    for (const id of IDS_ACTUADOR) {
      expect(estado.actuadores[id]).toMatchObject({ encendido: false, motivo: "fuera_de_servicio", encendido_s: 0 });
    }
    expect(estado.actuadores.ventilador.potencia_pct).toBe(0);
    expect(estado.sensores.sht45.ok).toBe(true);
    expect(estado.control.humedad_pct).not.toBeNull();
    expect(estado.control.co2_ppm).not.toBeNull();
  });

  it("no enciende nada en horas, ni la renovación periódica, y los sensores siguen midiendo", () => {
    const e = simulada();
    cajaQueLoPideTodo(e);
    e.cambiarServicio(true);
    for (let s = 0; s < 4 * 3600; s++) {
      e.paso(1);
      if (encendidos(e).length > 0) throw new Error(`algo encendido en el segundo ${s}`);
    }
    const estado = e.estado();
    expect(estado.sensores.sht45.ok).toBe(true);
    expect(estado.sensores.scd40.ok).toBe(true);
    expect(estado.sensores.sht45.edad_s).toBeLessThan(30);
    expect(estado.actuadores.calentador.motivo).toBe("fuera_de_servicio");
  });

  it("el calentador no instalado sigue diciendo no instalado", () => {
    const e = simulada({ conCalentador: false });
    e.cambiarServicio(true);
    const estado = e.estado();
    expect(estado.actuadores.calentador).toMatchObject({ instalado: false, encendido: false, motivo: "no_instalado" });
    expect(estado.actuadores.ventilador.motivo).toBe("fuera_de_servicio");
  });

  it("al reactivarla vuelve a regular con las consignas del momento", () => {
    const e = simulada();
    cajaQueLoPideTodo(e);
    e.cambiarServicio(true);
    for (let s = 0; s < 3600; s++) e.paso(1);
    // Mientras tanto alguien bajó la humedad objetivo: vale la nueva.
    e.aplicarConsignas({ ...e.consignas, humedad: { objetivo_pct: 60, banda_pct: 5 } });
    e.humedad_pct = 62;
    e.temperatura_c = 15;
    e.co2_ppm = 1500;
    expect(e.cambiarServicio(false)).toEqual({ fuera_de_servicio: false });
    const estado = e.estado();
    expect(estado.fuera_de_servicio).toBe(false);
    expect(estado.actuadores.atomizador_a).toMatchObject({ encendido: false, motivo: "en_consigna" });
    expect(estado.actuadores.calentador).toMatchObject({ encendido: true, motivo: "bajo_consigna" });
    expect(estado.actuadores.ventilador.encendido).toBe(true);
  });

  it("no acorta el bloqueo por tiempo máximo de un actuador", () => {
    const e = simulada();
    e.sinAgua = true;
    e.humedad_pct = 70;
    e.paso(1);
    while (e.actuadores.atomizador_a.motivo !== "tiempo_maximo") e.paso(1);
    const bloqueo = e.actuadores.atomizador_a.bloqueo_restante_s;
    expect(bloqueo).toBeGreaterThan(100);
    e.cambiarServicio(true);
    for (let s = 0; s < 60; s++) e.paso(1);
    expect(e.estado().actuadores.atomizador_a).toMatchObject({ encendido: false, motivo: "fuera_de_servicio" });
    e.cambiarServicio(false);
    expect(e.actuadores.atomizador_a).toMatchObject({ encendido: false, motivo: "tiempo_maximo" });
    expect(e.actuadores.atomizador_a.bloqueo_restante_s).toBeGreaterThan(bloqueo - 62);
  });

  it("corta la prueba y la pausa en curso; un firmware anterior al 0.17.0 no deja probar mientras dura", () => {
    const e = simulada({ claveOta: TOKEN, sinPruebaFuera: true });
    expect(e.info().capacidades).not.toContain("prueba_fuera_de_servicio");
    e.pausar(600);
    e.cambiarServicio(true);
    expect(e.pausa()).toEqual({ activa: false, restante_s: 0 });
    expect(e.probar("ventilador", 5)).toMatchObject({ ok: false, codigo: "fuera_de_servicio" });
    expect(encendidos(e)).toEqual([]);
    // Al reactivarla no vuelve la pausa vieja y la prueba vuelve a valer.
    e.cambiarServicio(false);
    expect(e.pausa().activa).toBe(false);
    expect(e.probar("atomizador_a", 1)).toMatchObject({ activa: true });

    const otra = simulada({ claveOta: TOKEN });
    expect(otra.probar("ventilador", 5)).toMatchObject({ activa: true });
    otra.cambiarServicio(true);
    expect(otra.prueba().activa).toBe(false);
    expect(encendidos(otra)).toEqual([]);
  });

  it("sobrevive al reinicio de una actualización por WiFi sin encender nada", async () => {
    const e = simulada({ claveOta: TOKEN, reinicioOtaMs: 1, arranqueOtaMs: 1 });
    cajaQueLoPideTodo(e);
    e.cambiarServicio(true);
    e.programarReinicioOta("9.9.9");
    await vi.waitFor(() => expect(e.version).toBe("9.9.9"));
    expect(e.uptime_s).toBe(0);
    expect(e.fueraDeServicio).toBe(true);
    for (let s = 0; s < 1200; s++) {
      e.paso(1);
      if (encendidos(e).length > 0) throw new Error(`algo encendido ${s} s después del reinicio`);
    }
    expect(e.estado()).toMatchObject({ fuera_de_servicio: true, version: "9.9.9" });
    expect(e.estado().actuadores.ventilador.motivo).toBe("fuera_de_servicio");
  });

  it("se guarda como en la NVS: otro arranque con el mismo archivo sigue fuera de servicio", () => {
    const carpeta = mkdtempSync(path.join(process.env.TMPDIR ?? tmpdir(), "setops-servicio-"));
    try {
      const archivoServicio = path.join(carpeta, "caja.servicio.json");
      const e = simulada({ archivoServicio });
      expect(e.fueraDeServicio).toBe(false);
      e.cambiarServicio(true);
      const reiniciada = simulada({ archivoServicio });
      cajaQueLoPideTodo(reiniciada);
      expect(reiniciada.fueraDeServicio).toBe(true);
      expect(encendidos(reiniciada)).toEqual([]);
      reiniciada.cambiarServicio(false);
      expect(simulada({ archivoServicio }).fueraDeServicio).toBe(false);
      // Lo guardado manda sobre la opción de arranque.
      expect(simulada({ archivoServicio, fueraDeServicio: true }).fueraDeServicio).toBe(false);
    } finally {
      rmSync(carpeta, { recursive: true, force: true });
    }
    expect(simulada({ fueraDeServicio: true }).fueraDeServicio).toBe(true);
  });

  it("si no se puede guardar no cambia nada", () => {
    const e = simulada();
    cajaQueLoPideTodo(e);
    e.falloAlGuardarServicio = true;
    expect(() => e.cambiarServicio(true)).toThrow();
    expect(e.fueraDeServicio).toBe(false);
    expect(encendidos(e)).toEqual([...IDS_ACTUADOR]);
  });

  it("sin la capacidad no anuncia nada ni manda el campo", () => {
    const e = simulada();
    e.conServicio = false;
    expect(e.info().capacidades).not.toContain(CAPACIDADES.fuera_de_servicio);
    expect("fuera_de_servicio" in e.estado()).toBe(false);
    expect(fueraDeServicio(e.estado())).toBe(false);
    expect(fueraDeServicio(null)).toBe(false);
  });
});

describe("API de la estación simulada y cliente", () => {
  let sim: SimuladorEnMarcha;
  let cliente: ClienteEstacion;
  let url: string;

  beforeEach(async () => {
    sim = await arrancarSimulador({ nombre: "caja1", host: "127.0.0.1", reloj: false, aleatorio: () => 0.5, claveOta: TOKEN });
    url = `http://127.0.0.1:${sim.puerto}/api/servicio`;
    cliente = new ClienteEstacion(`127.0.0.1:${sim.puerto}`);
  });
  afterEach(() => sim.parar());

  const put = (cuerpo: string, cabeceras: Record<string, string> = { "Content-Type": "application/json" }) =>
    fetch(url, { method: "PUT", headers: cabeceras, body: cuerpo });

  it("anuncia la capacidad, se lee con GET y el estado lleva el campo", async () => {
    expect((await cliente.info()).capacidades).toContain(CAPACIDADES.fuera_de_servicio);
    expect((await cliente.estado()).fuera_de_servicio).toBe(false);
    expect(await (await fetch(url)).json()).toEqual({ fuera_de_servicio: false });
  });

  it("ponerla fuera de servicio apaga los actuadores y reactivarla los devuelve", async () => {
    cajaQueLoPideTodo(sim.estacion);
    expect(await cliente.cambiarServicio(true)).toEqual({ fuera_de_servicio: true });
    const estado = await cliente.estado();
    expect(estado.fuera_de_servicio).toBe(true);
    for (const id of IDS_ACTUADOR) expect(estado.actuadores[id]).toMatchObject({ encendido: false, motivo: "fuera_de_servicio" });
    // Pedir lo que ya hay no es un error.
    expect(await cliente.cambiarServicio(true)).toEqual({ fuera_de_servicio: true });
    expect(await (await fetch(url)).json()).toEqual({ fuera_de_servicio: true });

    expect(await cliente.cambiarServicio(false)).toEqual({ fuera_de_servicio: false });
    expect((await cliente.estado()).actuadores.atomizador_a).toMatchObject({ encendido: true, motivo: "bajo_consigna" });
  });

  it("un cuerpo que no vale no cambia nada, ni para ponerla fuera ni para reactivarla", async () => {
    for (const fuera of [false, true]) {
      sim.estacion.cambiarServicio(fuera);
      for (const cuerpo of ["{}", '{"fuera_de_servicio":1}', '{"fuera_de_servicio":"true"}', '{"fuera_de_servicio":true,"x":1}']) {
        const r = await put(cuerpo);
        expect(r.status).toBe(422);
        expect(((await r.json()) as { error: { codigo: string } }).error.codigo).toBe("servicio_invalido");
      }
      expect((await put("{no es json")).status).toBe(400);
      expect((await put('{"fuera_de_servicio":true}', { "Content-Type": "text/plain" })).status).toBe(415);
      expect(sim.estacion.fueraDeServicio).toBe(fuera);
    }
    const r = await fetch(url, { method: "DELETE" });
    expect(r.status).toBe(405);
    expect(r.headers.get("allow")).toBe("GET, PUT");
  });

  it("si la estación no puede guardarlo responde 500 y sigue como estaba", async () => {
    sim.estacion.falloAlGuardarServicio = true;
    await expect(cliente.cambiarServicio(true)).rejects.toMatchObject({ codigo: "error_interno", estadoHttp: 500 });
    expect(sim.estacion.fueraDeServicio).toBe(false);
  });

  it("fuera de servicio no admite la pausa, pero sí la prueba de salidas, que enciende solo la suya", async () => {
    await cliente.cambiarServicio(true);
    await expect(cliente.pausar(600)).rejects.toMatchObject({ codigo: "fuera_de_servicio", estadoHttp: 409 });
    expect((await cliente.info()).capacidades).toContain("prueba_fuera_de_servicio");
    expect(await cliente.probarSalida({ actuador: "ventilador", duracion_s: 5 }, TOKEN)).toMatchObject({ activa: true });
    expect(encendidos(sim.estacion)).toEqual(["ventilador"]);
    // La caja sigue fuera de servicio: lo demás, apagado con ese motivo.
    const estado = await cliente.estado();
    expect(estado.fuera_de_servicio).toBe(true);
    expect(estado.actuadores.ventilador).toMatchObject({ encendido: true, motivo: "prueba" });
    expect(estado.actuadores.atomizador_a).toMatchObject({ encendido: false, motivo: "fuera_de_servicio" });
    // Al acabar la prueba, todo apagado otra vez.
    sim.estacion.paso(6);
    expect(encendidos(sim.estacion)).toEqual([]);
    expect((await cliente.estado()).actuadores.ventilador).toMatchObject({ encendido: false, motivo: "fuera_de_servicio" });
    // Terminar una pausa que no hay sigue sin ser un error.
    expect((await cliente.reanudar()).activa).toBe(false);
  });

  it("con token, cambiarlo da 401 sin él y funciona con él; leerlo sigue abierto", async () => {
    sim.estacion.tokenEnEscrituras = true;
    for (const autorizacion of [undefined, "Bearer otra-clave-distinta"]) {
      const cabeceras = { "Content-Type": "application/json", ...(autorizacion ? { Authorization: autorizacion } : {}) };
      const r = await put('{"fuera_de_servicio":true}', cabeceras);
      expect(r.status).toBe(401);
      expect(r.headers.get("www-authenticate")).toBe("Bearer");
      // Antes de mirar el cuerpo.
      expect((await put("{no es json", cabeceras)).status).toBe(401);
    }
    await expect(cliente.cambiarServicio(true)).rejects.toMatchObject({ codigo: "no_autorizado", estadoHttp: 401 });
    expect(sim.estacion.fueraDeServicio).toBe(false);

    const conToken = new ClienteEstacion(`127.0.0.1:${sim.puerto}`, { token: TOKEN });
    expect(await conToken.cambiarServicio(true)).toEqual({ fuera_de_servicio: true });
    // Tampoco se reactiva sin token una caja fuera de servicio.
    await expect(cliente.cambiarServicio(false)).rejects.toMatchObject({ codigo: "no_autorizado" });
    expect(sim.estacion.fueraDeServicio).toBe(true);
    expect((await fetch(url)).status).toBe(200);
    expect((await cliente.estado()).fuera_de_servicio).toBe(true);
  });

  it("un firmware sin la capacidad responde 404 y su estado se sigue aceptando", async () => {
    sim.estacion.conServicio = false;
    await expect(cliente.cambiarServicio(true)).rejects.toMatchObject({ codigo: "no_encontrado", estadoHttp: 404 });
    expect((await cliente.estado()).fuera_de_servicio).toBeUndefined();
  });

  it("no envía nada a una estación con una API que la web no entiende", async () => {
    const viejo = new ClienteEstacion(`127.0.0.1:${sim.puerto}`, { versionApi: 99 });
    await expect(viejo.cambiarServicio(true)).rejects.toMatchObject({ codigo: "api_incompatible" });
    expect(sim.estacion.fueraDeServicio).toBe(false);
  });

  it("un campo con otra forma es una respuesta inválida", () => {
    const estado = sim.estacion.estado();
    expect(() => comprobarEstado({ ...estado, fuera_de_servicio: "si" })).toThrow(/fuera_de_servicio/);
    expect(() => comprobarServicio({})).toThrow(/fuera_de_servicio/);
    expect(() => comprobarServicio({ fuera_de_servicio: 1 })).toThrow(/fuera_de_servicio/);
  });
});

describe("panel: interruptor, eventos y recolector", () => {
  let sim: SimuladorEnMarcha;
  let db: DatabaseSync;
  let estacion: Estacion;
  let peticiones: string[];

  beforeEach(async () => {
    sim = await arrancarSimulador({ nombre: "caja1", host: "127.0.0.1", reloj: false, aleatorio: () => 0.5, claveOta: TOKEN });
    db = abrirBaseDeDatos(":memory:");
    compartida.db = db;
    estacion = guardarEstacion(sim.estacion.info(), `127.0.0.1:${sim.puerto}`, "manual", db).estacion;
    peticiones = [];
    sim.servidor.on("request", (req) => {
      // La hora la pone el recolector tras sondear (tiene sus tests en hora.test.ts).
      if (req.method !== "GET" && req.url !== "/api/hora") peticiones.push(`${req.method} ${req.url}`);
    });
    // El recolector del proceso guarda estado entre tests: uno nuevo para cada uno.
    delete (globalThis as { __setopsRecolector?: unknown }).__setopsRecolector;
  });
  afterEach(async () => {
    await sim.parar();
    db.close();
    compartida.db = null;
    delete (globalThis as { __setopsRecolector?: unknown }).__setopsRecolector;
  });

  function eventos(tipos = ["fuera_de_servicio", "en_servicio"]): Evento[] {
    return listarEventos(estacion.id, { porPagina: 1000 }, db)
      .eventos.filter((e) => tipos.includes(e.tipo))
      .sort((a, b) => a.id - b.id);
  }

  function formulario(campos: Record<string, string>): FormData {
    const datos = new FormData();
    datos.set("estacion_id", String(estacion.id));
    for (const [nombre, valor] of Object.entries(campos)) datos.set(nombre, valor);
    return datos;
  }

  it("la pone fuera de servicio, la reactiva y quedan los dos eventos", async () => {
    const { cambiarServicio } = await acciones();
    const { recolector } = await import("@/lib/recolector");
    cajaQueLoPideTodo(sim.estacion);
    await recolector().sondearEstacion(estacion);
    expect(recolector().vivo(estacion.id)?.estado?.actuadores.atomizador_a.encendido).toBe(true);

    const r = await cambiarServicio(null, formulario({ fuera: "1" }));
    expect(r).toMatchObject({ ok: true });
    expect(r.mensaje).toMatch(/«caja1» queda fuera de servicio/);
    expect(peticiones).toEqual(["PUT /api/servicio"]);
    expect(sim.estacion.fueraDeServicio).toBe(true);
    expect(encendidos(sim.estacion)).toEqual([]);
    // El panel lo enseña ya, sin esperar al siguiente sondeo.
    const vivo = recolector().vivo(estacion.id)!;
    expect(vivo.estado?.fuera_de_servicio).toBe(true);
    expect(vivo.estado?.actuadores.atomizador_a).toMatchObject({ encendido: false, motivo: "fuera_de_servicio" });
    expect(vivo.estado?.control.humedad_pct).not.toBeNull();

    const vuelta = await cambiarServicio(null, formulario({ fuera: "0" }));
    expect(vuelta).toMatchObject({ ok: true, mensaje: "«caja1» vuelve a estar en servicio: regula con sus consignas." });
    expect(peticiones).toEqual(["PUT /api/servicio", "PUT /api/servicio"]);
    expect(sim.estacion.fueraDeServicio).toBe(false);
    expect(recolector().vivo(estacion.id)?.estado?.fuera_de_servicio).toBe(false);
    expect(recolector().vivo(estacion.id)?.estado?.actuadores.atomizador_a.encendido).toBe(true);

    expect(eventos()).toMatchObject([
      { tipo: "fuera_de_servicio", gravedad: "info", datos: { origen: "web" } },
      { tipo: "en_servicio", gravedad: "info", datos: { origen: "web" } },
    ]);
    expect(eventos()[0].mensaje).toMatch(/^Caja fuera de servicio desde la web/);
    expect(eventos()[1].mensaje).toMatch(/^Caja en servicio otra vez desde la web/);
  });

  it("no envía nada con una petición que no vale, sin la capacidad o si ya no existe", async () => {
    const { cambiarServicio } = await acciones();
    expect(await cambiarServicio(null, formulario({}))).toMatchObject({ ok: false });
    expect(await cambiarServicio(null, formulario({ fuera: "si" }))).toMatchObject({ ok: false });
    const sinCapacidad = guardarEstacion(
      { ...sim.estacion.info(), mac: "AA:BB:CC:00:00:01", capacidades: [CAPACIDADES.consignas, CAPACIDADES.pausa] },
      "10.0.0.50",
      "manual",
      db,
    ).estacion;
    const datos = formulario({ fuera: "1" });
    datos.set("estacion_id", String(sinCapacidad.id));
    const r = await cambiarServicio(null, datos);
    expect(r).toMatchObject({ ok: false });
    expect(r.mensaje).toMatch(/no admite ponerla fuera de servicio/);
    datos.set("estacion_id", "9999");
    expect(await cambiarServicio(null, datos)).toMatchObject({ ok: false, mensaje: "Esa estación ya no está dada de alta." });
    expect(peticiones).toEqual([]);
    expect(eventos()).toEqual([]);
  });

  it("con token: sin él guardado falla con un mensaje claro y con él funciona", async () => {
    const { cambiarServicio } = await acciones();
    sim.estacion.tokenEnEscrituras = true;
    const sin = await cambiarServicio(null, formulario({ fuera: "1" }));
    expect(sin).toMatchObject({ ok: false });
    expect(sin.mensaje).toMatch(/token.*La caja sigue regulando como estaba/);
    expect(sim.estacion.fueraDeServicio).toBe(false);
    guardarToken(estacion.id, TOKEN, db);
    expect(await cambiarServicio(null, formulario({ fuera: "1" }))).toMatchObject({ ok: true });
    expect(sim.estacion.fueraDeServicio).toBe(true);
  });

  it("si la estación no responde o no puede guardarlo lo dice y no anota nada", async () => {
    const { cambiarServicio } = await acciones();
    sim.estacion.falloAlGuardarServicio = true;
    const fallo = await cambiarServicio(null, formulario({ fuera: "1" }));
    expect(fallo).toMatchObject({ ok: false });
    expect(fallo.mensaje).toMatch(/No se pudo guardar el cambio/);
    sim.estacion.falloAlGuardarServicio = false;
    sim.estacion.cambiarServicio(true);
    await sim.parar();
    const r = await cambiarServicio(null, formulario({ fuera: "0" }));
    expect(r).toMatchObject({ ok: false });
    expect(r.mensaje).toMatch(/La caja sigue fuera de servicio/);
    expect(eventos()).toEqual([]);
  });

  describe("lo que anota el recolector", () => {
    let reloj: number;
    let recolector: Recolector;

    beforeEach(() => {
      reloj = Date.now();
      recolector = new Recolector({ db, ahora: () => reloj });
    });

    async function sondeo(segundos = 10) {
      for (let s = 0; s < segundos; s++) sim.estacion.paso(1);
      reloj += segundos * 1000;
      await recolector.sondearEstacion(estacion);
    }

    it("lo cambiado desde la web no se anota dos veces", async () => {
      const { cambiarServicio } = await acciones();
      await sondeo();
      await cambiarServicio(null, formulario({ fuera: "1" }));
      await sondeo();
      await sondeo();
      await cambiarServicio(null, formulario({ fuera: "0" }));
      await sondeo();
      await sondeo();
      expect(eventos().map((e) => `${e.tipo}:${(e.datos as { origen: string }).origen}`)).toEqual([
        "fuera_de_servicio:web",
        "en_servicio:web",
      ]);
    });

    it("lo cambiado por otro lado (el portal de la placa) también queda en el registro", async () => {
      await sondeo();
      sim.estacion.cambiarServicio(true);
      await sondeo();
      await sondeo();
      sim.estacion.cambiarServicio(false);
      await sondeo();
      expect(eventos()).toMatchObject([
        { tipo: "fuera_de_servicio", datos: { origen: "estacion" } },
        { tipo: "en_servicio", datos: { origen: "estacion" } },
      ]);
      expect(eventos()[0].mensaje).toMatch(/no pedido desde la web/);
    });

    it("al arrancar la web con la caja ya fuera de servicio no inventa el principio", async () => {
      sim.estacion.cambiarServicio(true);
      await sondeo();
      await sondeo();
      expect(eventos()).toEqual([]);
      sim.estacion.cambiarServicio(false);
      await sondeo();
      expect(eventos().map((e) => e.tipo)).toEqual(["en_servicio"]);
    });

    it("la pausa que corta dice que la caja queda fuera de servicio, no que vuelve a regular", async () => {
      await sondeo();
      sim.estacion.pausar(600);
      await sondeo();
      sim.estacion.cambiarServicio(true);
      await sondeo();
      expect(eventos(["pausa_fin"])).toMatchObject([
        { mensaje: "Fin de la pausa de mantenimiento: la caja queda fuera de servicio" },
      ]);
    });

    it("un actuador bloqueado de antes no cuenta como otro tiempo máximo al reactivarla", async () => {
      const tiemposMaximos = () => eventos(["tiempo_maximo"]);
      sim.estacion.sinAgua = true;
      sim.estacion.humedad_pct = 70;
      await sondeo(1);
      while (sim.estacion.actuadores.atomizador_a.motivo !== "tiempo_maximo") await sondeo(1);
      const antes = tiemposMaximos().length;
      expect(antes).toBeGreaterThan(0);
      sim.estacion.cambiarServicio(true);
      await sondeo(30);
      sim.estacion.cambiarServicio(false);
      await sondeo(1);
      expect(sim.estacion.actuadores.atomizador_a.motivo).toBe("tiempo_maximo");
      expect(tiemposMaximos()).toHaveLength(antes);
    });

    it("los sensores se siguen guardando en el histórico", async () => {
      sim.estacion.cambiarServicio(true);
      for (let i = 0; i < 8; i++) await sondeo(10);
      const fila = db.prepare("SELECT COUNT(*) AS n FROM lecturas WHERE estacion_id = ?").get(estacion.id) as { n: number };
      expect(fila.n).toBeGreaterThan(0);
    });
  });
});

describe("alertas con la caja fuera de servicio", () => {
  const INICIO = Date.UTC(2026, 11, 3, 10, 0, 0);
  let db: DatabaseSync;
  let reloj: number;
  let estacion: Estacion;
  let sim: EstacionSimulada;
  let vivo: EstadoVivo;

  beforeEach(() => {
    db = abrirBaseDeDatos(":memory:");
    sim = new EstacionSimulada({ nombre: "caja1", aleatorio: () => 0.5 });
    estacion = guardarEstacion(sim.info(), "10.0.0.9", "manual", db).estacion;
    reloj = INICIO;
    vivo = {
      estacionId: estacion.id,
      estado: null,
      consignas: structuredClone(CONSIGNAS_DE_FABRICA),
      ultimaRespuesta: null,
      consignasLeidas: null,
      ultimoIntento: null,
      error: null,
      avisoGrave: null,
    };
    vi.spyOn(console, "error").mockImplementation(() => {});
  });
  afterEach(() => {
    db.close();
    vi.restoreAllMocks();
  });

  /** Estado en consigna, o con los cambios que se pidan; `fuera` lo pone fuera de servicio. */
  function estado(cambios: Partial<EstadoEstacion["control"]> = {}, fuera = false): EstadoEstacion {
    const e = sim.estado();
    e.uptime_s = 86_400;
    e.fallos = [];
    e.control = {
      humedad_pct: CONSIGNAS_DE_FABRICA.humedad.objetivo_pct,
      temperatura_c: CONSIGNAS_DE_FABRICA.temperatura.objetivo_c,
      co2_ppm: CONSIGNAS_DE_FABRICA.co2.maximo_ppm - 100,
      ...cambios,
    };
    e.fuera_de_servicio = fuera;
    return e;
  }
  /** Caja vacía en una habitación: seca, fría y con el CO₂ de la casa. */
  const vacia = (fuera: boolean) => estado({ humedad_pct: 45, temperatura_c: 16, co2_ppm: 1000 }, fuera);

  const motorCon = () => new MotorAlertas({ db, ahora: () => reloj, env: {} });
  async function vuelta(motor: MotorAlertas, e: EstadoEstacion | null, ms = 10_000) {
    reloj += ms;
    vivo.ultimoIntento = reloj;
    if (e) {
      vivo.estado = e;
      vivo.ultimaRespuesta = reloj;
      vivo.error = null;
    } else {
      vivo.error = "sin respuesta";
    }
    motor.evaluar([{ estacion, vivo, conexion: conexionDe(vivo, reloj) }], reloj);
    await motor.despachar(reloj);
  }
  async function durante(motor: MotorAlertas, ms: number, e: () => EstadoEstacion | null) {
    for (let t = 0; t < ms; t += 10_000) await vuelta(motor, e());
  }
  const reglas = () => alertasActivas(estacion.id, db).map((a) => (a.clave ? `${a.regla}:${a.clave}` : a.regla));
  const resueltas = () => alertasResueltas(estacion.id, 50, db).map((a) => a.regla).sort();

  it("no saltan las de humedad, temperatura ni CO₂, pasen las horas que pasen", async () => {
    const motor = motorCon();
    await durante(motor, 6 * 60 * MIN, () => vacia(true));
    expect(reglas()).toEqual([]);
    // La misma caja en servicio sí avisa: la diferencia es el modo.
    await durante(motor, 31 * MIN, () => vacia(false));
    expect(reglas().sort()).toEqual(["co2", "humedad", "temperatura"]);
  });

  it("las que ya estaban activas se resuelven al ponerla fuera de servicio y no vuelven", async () => {
    const motor = motorCon();
    await durante(motor, 31 * MIN, () => vacia(false));
    expect(reglas().sort()).toEqual(["co2", "humedad", "temperatura"]);
    await vuelta(motor, vacia(true));
    expect(reglas()).toEqual([]);
    expect(resueltas()).toEqual(["co2", "humedad", "temperatura"]);
    await durante(motor, 12 * 60 * MIN, () => vacia(true));
    expect(reglas()).toEqual([]);
  });

  it("al reactivarla la espera empieza de cero", async () => {
    const motor = motorCon();
    await durante(motor, 2 * 60 * MIN, () => vacia(true));
    await durante(motor, 29 * MIN, () => vacia(false));
    expect(reglas()).toEqual([]);
    await durante(motor, 2 * MIN, () => vacia(false));
    expect(reglas().sort()).toEqual(["co2", "humedad", "temperatura"]);
  });

  it("tampoco las de actuadores: ni tiempo máximo repetido ni sin efecto", async () => {
    const motor = motorCon();
    const maximo = () =>
      anotarEvento(
        estacion.id,
        { tipo: "tiempo_maximo", gravedad: "aviso", mensaje: "x", datos: { actuador: "atomizador_a", bloqueo_restante_s: 300 } },
        Math.floor(reloj / 1000),
        db,
      );
    const sinEfecto = (fuera: boolean) => {
      const e = estado({}, fuera);
      e.fallos = [
        { sensor: "atomizador_a", codigo: "sin_efecto", mensaje: "El atomizador A no sube la humedad", desde_s: 86_400 - 600 },
      ];
      return e;
    };
    for (let i = 0; i < 3; i++) maximo();
    await vuelta(motor, sinEfecto(false));
    expect(reglas().sort()).toEqual(["fallo_sensor:atomizador_a", "tiempo_maximo:atomizador_a"]);
    // Fuera de servicio las dos se resuelven, aunque los eventos sigan dentro de la hora.
    await vuelta(motor, sinEfecto(true));
    expect(reglas()).toEqual([]);
    await durante(motor, 20 * MIN, () => sinEfecto(true));
    expect(reglas()).toEqual([]);
  });

  it("las de fallo de sensor, conexión y reinicio siguen saltando", async () => {
    const motor = motorCon();
    const sensorCaido = () => {
      const e = estado({ humedad_pct: null, temperatura_c: null }, true);
      e.fallos = [{ sensor: "sht45", codigo: "sin_respuesta", mensaje: "El SHT45 no responde en 0x44", desde_s: 86_400 - 600 }];
      return e;
    };
    await vuelta(motor, sensorCaido());
    expect(reglas()).toEqual(["fallo_sensor:sht45"]);
    await vuelta(motor, estado({}, true));
    expect(reglas()).toEqual([]);

    const reiniciada = estado({}, true);
    reiniciada.uptime_s = 30;
    reiniciada.diagnostico = { ...reiniciada.diagnostico!, motivo_reinicio: "perro_guardian" };
    await vuelta(motor, reiniciada);
    expect(reglas()).toEqual(["reinicio"]);
    await vuelta(motor, estado({}, true));
    expect(reglas()).toEqual([]);

    await durante(motor, 5 * MIN + 10_000, () => null);
    expect(reglas()).toEqual(["desconectada"]);
  });
});

describe("lo que se ve", () => {
  const seccion = (
    capacidades: string[] | null,
    fuera?: boolean,
    version_api = 1,
    conexion: "conectada" | "desconectada" = "conectada",
  ) =>
    renderToStaticMarkup(
      createElement(SeccionServicio, { estacion: { id: 1, capacidades, version_api }, fuera, conexion }),
    );

  it("sin saber qué admite el firmware no hay bloque; con uno anterior, pide actualizarlo", () => {
    expect(seccion(null)).toBe("");
    const viejo = seccion([CAPACIDADES.consignas, CAPACIDADES.pausa], undefined);
    expect(viejo).toContain('<section id="servicio">');
    expect(viejo).toMatch(/no admite ponerla fuera de servicio/);
    expect(viejo).not.toContain("<form");
  });

  it("en servicio dice el estado en texto y ofrece ponerla fuera, sin enviar nada todavía", () => {
    const html = seccion([CAPACIDADES.fuera_de_servicio], false);
    expect(html).toContain('<section id="servicio">');
    expect(html).toContain('data-servicio="en-servicio"');
    expect(html).toMatch(/Estado: <strong>En servicio<\/strong>/);
    expect(html).toMatch(/<button (?=[^>]*type="button")[^>]*data-cambiar-servicio="true"[^>]*>Poner fuera de servicio…<\/button>/);
    // El primer botón solo abre la confirmación: no hay ningún botón de envío a la vista.
    expect(html).not.toContain('type="submit"');
    expect(html).toContain('<input type="hidden" name="fuera" value="1"/>');
  });

  it("fuera de servicio lo dice en texto y ofrece reactivarla", () => {
    const html = seccion([CAPACIDADES.fuera_de_servicio], true);
    expect(html).toContain('data-servicio="fuera"');
    expect(html).toMatch(/Estado: <strong>Fuera de servicio<\/strong>/);
    expect(html).toMatch(/>Poner en servicio…<\/button>/);
    expect(html).not.toContain('type="submit"');
    expect(html).toContain('<input type="hidden" name="fuera" value="0"/>');
  });

  it("con una estación incompatible, que no responde o aún sin estado no ofrece el interruptor", () => {
    const incompatible = seccion([CAPACIDADES.fuera_de_servicio], false, 99);
    expect(incompatible).not.toContain("<form");
    expect(incompatible).toMatch(/actualiza la web/);
    const caida = seccion([CAPACIDADES.fuera_de_servicio], true, 1, "desconectada");
    expect(caida).not.toContain("<form");
    expect(caida).toMatch(/no responde.*estaba fuera de servicio/);
    expect(seccion([CAPACIDADES.fuera_de_servicio], undefined)).not.toContain("<form");
  });

  it("la pausa no se ofrece con la caja fuera de servicio", () => {
    const html = renderToStaticMarkup(
      createElement(SeccionPausa, {
        estacion: { id: 1, capacidades: [CAPACIDADES.pausa], version_api: 1 },
        pausa: { activa: false, restante_s: 0 },
        conexion: "conectada",
        fuera: true,
      }),
    );
    expect(html).not.toContain("<form");
    expect(html).toMatch(/fuera de servicio.*href="#servicio"/);
  });

  it("la tarjeta lo dice con texto, con el motivo de cada actuador y sin «por debajo» de la consigna", () => {
    const e = simulada();
    cajaQueLoPideTodo(e);
    const consignas = structuredClone(CONSIGNAS_DE_FABRICA);
    const antes = renderToStaticMarkup(createElement(TarjetaEstado, { estado: e.estado(), consignas }));
    expect(antes).not.toContain("uera de servicio");
    expect(antes).toContain("por debajo");
    e.cambiarServicio(true);
    const html = renderToStaticMarkup(createElement(TarjetaEstado, { estado: e.estado(), consignas }));
    expect(html).toMatch(/<strong>Fuera de servicio:<\/strong> la caja no regula nada/);
    expect(html.match(/<span[^>]*data-detalle-salida[^>]*>Fuera de servicio: la caja no regula nada</g)).toHaveLength(4);
    // Ni objetivo junto a las medidas: nadie lo persigue.
    expect(antes).toContain("data-objetivo-medida");
    expect(html).not.toContain("data-objetivo-medida");
    expect(html).not.toContain(">encendido<");
    expect(html).not.toContain("por debajo");
    // Las medidas siguen ahí.
    expect(html).toMatch(/<dt>Humedad<\/dt><dd>\d/);
  });

  it("la tarjeta de la portada lleva la etiqueta y el enlace para reactivarla", () => {
    const e = simulada();
    const estacion: Estacion = {
      id: 7,
      mac: e.mac,
      nombre: "caja2",
      direccion: "10.0.0.7",
      origen: "manual",
      version_firmware: "0.7.0",
      version_api: 1,
      capacidades: e.info().capacidades,
      tiene_token: false,
    } as Estacion;
    const tarjeta = (conexion: "conectada" | "desconectada") =>
      renderToStaticMarkup(
        createElement(TarjetaPortada, {
          estacion,
          conexion,
          vivo: {
            estacionId: 7,
            estado: e.estado(),
            consignas: structuredClone(CONSIGNAS_DE_FABRICA),
            ultimaRespuesta: 1,
            consignasLeidas: 1,
            ultimoIntento: 1,
            error: null,
            avisoGrave: null,
          },
          avisos: [],
          alertas: [],
          ahora: 1_780_000_000_000,
          historico: null,
          cultivo: null,
          zona: "Europe/Madrid",
        }),
      );
    expect(tarjeta("conectada")).not.toContain("data-insignia-servicio");
    e.cambiarServicio(true);
    const html = tarjeta("conectada");
    expect(html).toMatch(/<span[^>]*data-tono="aviso"[^>]*data-servicio="fuera">Fuera de servicio<\/span>/);
    expect(html).toContain('href="/estaciones/7#servicio"');
    // Sin conexión se sigue diciendo: fuera de servicio no cambia sola.
    expect(tarjeta("desconectada")).toContain("data-insignia-servicio");
  });

  it("el resumen de la portada cuenta las que están fuera de servicio, si hay alguna", () => {
    expect(resumenPortada({ estaciones: 2, conectadas: 2, alertas: 0, cultivos: 1, fueraDeServicio: 1 })).toBe(
      "2 estaciones, 2 conectadas, 1 fuera de servicio · 0 alertas activas · 1 cultivo en curso",
    );
    expect(resumenPortada({ estaciones: 2, conectadas: 2, alertas: 0, cultivos: 1, fueraDeServicio: 0 })).toBe(
      "2 estaciones, 2 conectadas · 0 alertas activas · 1 cultivo en curso",
    );
  });
});
