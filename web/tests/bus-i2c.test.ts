// Diagnóstico del bus I²C (`sensor: "bus"` en `fallos`): el simulador lo reproduce como el
// firmware, delante de los `sin_respuesta` de los dos sensores; el cliente lo acepta; y la
// web lo muestra en los avisos y en el registro de eventos, y lo quita sola cuando vuelve.

import type { DatabaseSync } from "node:sqlite";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { ClienteEstacion } from "@/lib/api-estacion/cliente";
import { CODIGOS_BUS, esFalloDeBus, nombreOrigenFallo } from "@/lib/api-estacion/tipos";
import { abrirBaseDeDatos } from "@/lib/db";
import { guardarEstacion, type Estacion } from "@/lib/estaciones";
import { listarEventos } from "@/lib/eventos";
import { Recolector } from "@/lib/recolector";
import { CABLE_SCL_SUELTO } from "../simulador/escenarios";
import {
  EstacionSimulada,
  MENSAJES_BUS,
  arrancarSimulador,
  type SimuladorEnMarcha,
} from "../simulador/estacion-simulada";

const MENSAJE_SCL =
  "El SCL (GPIO22) no tiene nada conectado (sin resistencia de subida): revisa el cable SCL y la masa común";

describe("simulador con el bus averiado", () => {
  it("no contesta ningún sensor y el fallo del bus va delante de los dos sin_respuesta", () => {
    const e = new EstacionSimulada({ nombre: "x", aleatorio: () => 0.5, bus: "bus_scl_sin_subida" });
    e.paso(40);
    const estado = e.estado();
    expect(estado.fallos).toEqual([
      { sensor: "bus", codigo: "bus_scl_sin_subida", mensaje: MENSAJE_SCL, desde_s: 0 },
      expect.objectContaining({ sensor: "sht45", codigo: "sin_respuesta" }),
      expect.objectContaining({ sensor: "scd40", codigo: "sin_respuesta" }),
    ]);
    expect(estado.sensores.sht45.ok).toBe(false);
    expect(estado.sensores.scd40.ok).toBe(false);
    // Sin sensores, nada que caliente o moje sigue encendido.
    expect(estado.actuadores.atomizador_a).toMatchObject({ encendido: false, motivo: "fallo_sensor" });
    expect(estado.actuadores.calentador).toMatchObject({ encendido: false, motivo: "fallo_sensor" });
  });

  it("al volver el bus el fallo desaparece solo, sin reiniciar", () => {
    const e = new EstacionSimulada({ nombre: "x", aleatorio: () => 0.5 });
    e.paso(100);
    e.fallarBus("bus_sda_bajo");
    e.paso(30);
    expect(e.estado().fallos[0]).toMatchObject({ sensor: "bus", codigo: "bus_sda_bajo", desde_s: 100 });
    // Cambia de código sin que cambie desde cuándo falla.
    e.fallarBus("bus_bajo");
    expect(e.estado().fallos[0]).toMatchObject({ codigo: "bus_bajo", desde_s: 100 });
    e.fallarBus(null);
    e.paso(10);
    const estado = e.estado();
    expect(estado.fallos).toEqual([]);
    expect(estado.sensores.sht45.ok).toBe(true);
    expect(estado.sensores.scd40.ok).toBe(true);
    expect(estado.uptime_s).toBe(140);
  });

  it("cada código tiene su mensaje, que nombra la línea y su GPIO y distingue masa de subida", () => {
    for (const codigo of CODIGOS_BUS) {
      const mensaje = MENSAJES_BUS[codigo];
      if (!codigo.includes("scl")) expect(mensaje, codigo).toContain("SDA (GPIO21)");
      if (!codigo.includes("sda")) expect(mensaje, codigo).toContain("SCL (GPIO22)");
      expect(mensaje.includes("masa:"), codigo).toBe(codigo.endsWith("_bajo"));
      expect(/sin resistencias? de subida/.test(mensaje), codigo).toBe(codigo.endsWith("_sin_subida"));
    }
  });

  it("escenario cable-scl-suelto: sale a su hora, dura dos minutos y se va solo", () => {
    const mensajes: string[] = [];
    const e = new EstacionSimulada({
      nombre: "x",
      aleatorio: () => 0.5,
      escenario: "cable-scl-suelto",
      registro: (m) => mensajes.push(m),
    });
    const [[desde, hasta]] = CABLE_SCL_SUELTO.tramos;
    for (let s = 1; s <= CABLE_SCL_SUELTO.periodo_s; s++) {
      e.paso(1);
      const suelto = s >= desde && s < hasta;
      expect(e.codigoBus, `segundo ${s}`).toBe(suelto ? "bus_scl_sin_subida" : null);
      expect(e.estado().fallos.some(esFalloDeBus), `segundo ${s}`).toBe(suelto);
    }
    expect(e.estado().fallos).toEqual([]);
    expect(mensajes.filter((m) => m.includes("SCL"))).toHaveLength(2);
  });
});

describe("la web ante un fallo del bus", () => {
  const INICIO = Date.UTC(2026, 11, 1, 10, 0, 0);
  let sim: SimuladorEnMarcha;
  let db: DatabaseSync;
  let reloj: number;
  let recolector: Recolector;
  let estacion: Estacion;

  beforeEach(async () => {
    sim = await arrancarSimulador({ nombre: "caja1", host: "127.0.0.1", reloj: false });
    db = abrirBaseDeDatos(":memory:");
    estacion = guardarEstacion(sim.estacion.info(), `127.0.0.1:${sim.puerto}`, "manual", db).estacion;
    reloj = INICIO;
    recolector = new Recolector({ db, ahora: () => reloj, cliente: { timeoutMs: 1000 } });
  });
  afterEach(async () => {
    await sim.parar();
    db.close();
  });

  async function sondeos(n: number) {
    for (let i = 0; i < n; i++) {
      sim.estacion.paso(10);
      reloj += 10_000;
      await recolector.vuelta();
    }
  }

  it("el cliente acepta los códigos nuevos tal como llegan", async () => {
    sim.estacion.fallarBus("bus_sin_subida");
    const estado = await new ClienteEstacion(`127.0.0.1:${sim.puerto}`).estado();
    expect(estado.fallos[0]).toEqual({
      sensor: "bus",
      codigo: "bus_sin_subida",
      mensaje: MENSAJES_BUS.bus_sin_subida,
      desde_s: sim.estacion.uptime_s,
    });
    expect(estado.fallos).toHaveLength(3);
  });

  it("el panel lo lista el primero, con el nombre del bus y sin «sin lectura válida» de más", async () => {
    await sondeos(2);
    sim.estacion.fallarBus("bus_scl_sin_subida");
    await sondeos(4);
    const { avisos } = await recolector.instantanea(estacion);
    const deFallo = avisos.filter((a) => a.tipo === "fallo_sensor");
    expect(deFallo).toHaveLength(3);
    expect(deFallo[0].clave).toBe("fallo_sensor:bus:bus_scl_sin_subida");
    expect(deFallo[0].mensaje).toMatch(new RegExp(`^Bus I²C: ${MENSAJE_SCL.replace(/[()]/g, "\\$&")} \\(desde hace `));
    expect(avisos.some((a) => a.tipo === "sin_lectura")).toBe(false);
    expect(nombreOrigenFallo("bus")).toBe("Bus I²C");
  });

  it("deja un evento al empezar y otro al volver, sin reinicio de por medio", async () => {
    await sondeos(2);
    sim.estacion.fallarBus("bus_scl_sin_subida");
    await sondeos(6);
    sim.estacion.fallarBus(null);
    await sondeos(6);
    const eventos = listarEventos(estacion.id, { porPagina: 1000 }, db).eventos.reverse();
    const delBus = eventos.filter((e) => (e.datos as { sensor?: string } | null)?.sensor === "bus");
    expect(delBus.map((e) => e.tipo)).toEqual(["fallo_sensor_inicio", "fallo_sensor_fin"]);
    expect(delBus[0].mensaje).toBe(`Bus I²C: ${MENSAJE_SCL}`);
    expect(delBus[0].datos).toMatchObject({ codigo: "bus_scl_sin_subida" });
    expect(delBus[1].mensaje).toBe("Bus I²C: vuelve a funcionar tras 1 min");
    expect(eventos.some((e) => e.tipo === "reinicio")).toBe(false);
    const { avisos } = await recolector.instantanea(estacion);
    expect(avisos.filter((a) => a.tipo === "fallo_sensor")).toEqual([]);
  });
});
