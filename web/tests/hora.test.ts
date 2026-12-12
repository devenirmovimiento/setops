// Hora de pared de la placa (`PUT /api/hora`): el cálculo del desfase y del próximo cambio de
// hora con `Intl`, la validación espejo del firmware y el recolector, que se la pone a cada
// estación con la capacidad `hora` cuando le falta, tiene más de 6 h o difiere más de 30 s, sin
// romper el sondeo y sin reintentar en bucle si falla.

import type { DatabaseSync } from "node:sqlite";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ClienteEstacion, comprobarEstado } from "@/lib/api-estacion/cliente";
import {
  HORA_EPOCH_MINIMO_S,
  RelojPared,
  horaDeLaWeb,
  motivoParaPonerHora,
  proximoCambioHora,
  validarHora,
} from "@/lib/api-estacion/hora";
import { abrirBaseDeDatos } from "@/lib/db";
import { guardarEstacion, guardarToken, type Estacion } from "@/lib/estaciones";
import { ESPERA_TRAS_HORA_MS, REINTENTO_HORA_MS, Recolector } from "@/lib/recolector";
import { EstacionSimulada, arrancarSimulador, type OpcionesSimulador, type SimuladorEnMarcha } from "../simulador/estacion-simulada";

const MADRID = "Europe/Madrid";
/** 2026-12-07 10:00 UTC (11:00 en Madrid, horario de invierno). */
const INVIERNO = Date.UTC(2026, 11, 7, 10, 0, 0);

describe("hora de la web", () => {
  it("el próximo cambio de hora de Madrid, al segundo y con su desfase", () => {
    expect(proximoCambioHora(INVIERNO / 1000, MADRID)).toEqual({ epoch_s: Date.UTC(2027, 2, 28, 1, 0, 0) / 1000, desfase_min: 120 });
    expect(proximoCambioHora(Date.UTC(2026, 6, 1) / 1000, MADRID)).toEqual({
      epoch_s: Date.UTC(2026, 9, 25, 1, 0, 0) / 1000,
      desfase_min: 60,
    });
    // Justo antes del cambio, es ese mismo.
    expect(proximoCambioHora(Date.UTC(2027, 2, 28, 0, 59, 59) / 1000, MADRID)?.epoch_s).toBe(Date.UTC(2027, 2, 28, 1) / 1000);
  });

  it("una zona sin cambios de hora no lleva cambio", () => {
    expect(proximoCambioHora(INVIERNO / 1000, "UTC")).toBeNull();
    expect(proximoCambioHora(INVIERNO / 1000, "Asia/Tokyo")).toBeNull();
    expect(horaDeLaWeb(INVIERNO, "America/Argentina/Buenos_Aires")).toEqual({ epoch_s: INVIERNO / 1000, desfase_min: -180, cambio: null });
  });

  it("el cuerpo del PUT: epoch, desfase de ahora y el próximo cambio; y la placa lo acepta", () => {
    const hora = horaDeLaWeb(INVIERNO + 999, MADRID);
    expect(hora).toEqual({ epoch_s: INVIERNO / 1000, desfase_min: 60, cambio: { epoch_s: Date.UTC(2027, 2, 28, 1) / 1000, desfase_min: 120 } });
    expect(validarHora(hora)).toEqual({ ok: true, hora });
  });

  it("valida como el firmware: obligatorios, rangos, cambio posterior y a menos de 400 días, nada de más", () => {
    const e = INVIERNO / 1000;
    expect(validarHora({ epoch_s: e, desfase_min: 60 })).toMatchObject({ ok: true, hora: { cambio: null } });
    expect(validarHora({ epoch_s: e, desfase_min: 60, cambio: null })).toMatchObject({ ok: true });
    const detalles = (c: unknown) => (validarHora(c) as { detalles: { campo: string }[] }).detalles.map((d) => d.campo);
    expect(detalles({})).toEqual(["epoch_s", "desfase_min"]);
    expect(detalles({ epoch_s: HORA_EPOCH_MINIMO_S - 1, desfase_min: 60 })).toEqual(["epoch_s"]);
    expect(detalles({ epoch_s: e, desfase_min: 900 })).toEqual(["desfase_min"]);
    expect(detalles({ epoch_s: e + 0.5, desfase_min: 60 })).toEqual(["epoch_s"]);
    expect(detalles({ epoch_s: e, desfase_min: 60, zona: "x" })).toEqual(["zona"]);
    expect(detalles({ epoch_s: e, desfase_min: 60, cambio: { epoch_s: e, desfase_min: 120 } })).toEqual(["cambio.epoch_s"]);
    expect(detalles({ epoch_s: e, desfase_min: 60, cambio: { epoch_s: e + 401 * 86_400, desfase_min: 120 } })).toEqual(["cambio.epoch_s"]);
    expect(detalles({ epoch_s: e, desfase_min: 60, cambio: { epoch_s: e + 10 } })).toEqual(["cambio.desfase_min"]);
  });

  it("cuándo hay que volver a ponerla: sin hora, con más de 6 h, a más de 30 s o con otro desfase", () => {
    const buena = { valida: true, epoch_s: INVIERNO / 1000, desfase_min: 60, minuto_del_dia: 660, edad_s: 60, cambio: null };
    expect(motivoParaPonerHora(buena, INVIERNO, MADRID)).toBeNull();
    expect(motivoParaPonerHora(buena, INVIERNO + 30_000, MADRID)).toBeNull();
    expect(motivoParaPonerHora(buena, INVIERNO + 31_000, MADRID)).toMatch(/difiere 31 s/);
    expect(motivoParaPonerHora({ ...buena, edad_s: 6 * 3600 + 1 }, INVIERNO, MADRID)).toMatch(/6 h/);
    expect(motivoParaPonerHora({ ...buena, desfase_min: 120 }, INVIERNO, MADRID)).toMatch(/desfase/);
    expect(
      motivoParaPonerHora({ valida: false, epoch_s: null, desfase_min: null, minuto_del_dia: null, edad_s: null, cambio: null }, INVIERNO, MADRID),
    ).toBe("no tiene hora");
  });

  it("el reloj de la placa cuenta con su reloj de marcha y cambia de hora solo", () => {
    const reloj = new RelojPared();
    expect(reloj.json(5)).toEqual({ valida: false, epoch_s: null, desfase_min: null, minuto_del_dia: null, edad_s: null, cambio: null, origen: null });
    // 2027-03-28 00:59 UTC: 01:59 en Madrid, un minuto antes del cambio.
    const antes = Date.UTC(2027, 2, 28, 0, 59) / 1000;
    reloj.poner(horaDeLaWeb(antes * 1000, MADRID), 100);
    expect(reloj.json(100)).toMatchObject({ valida: true, desfase_min: 60, minuto_del_dia: 119, edad_s: 0 });
    expect(reloj.json(160)).toMatchObject({ desfase_min: 120, minuto_del_dia: 3 * 60, edad_s: 60, cambio: null, origen: "web" });
  });

  it("como la memoria RTC del firmware: un reinicio por software la conserva y sigue contando", () => {
    const reloj = new RelojPared();
    reloj.conservarTrasReinicio(50);
    expect(reloj.valida()).toBe(false);
    const t = Date.UTC(2027, 5, 15, 10, 0) / 1000;
    reloj.poner(horaDeLaWeb(t * 1000, MADRID), 100);
    // Se reinicia con 400 s de marcha: arranca de 0 y la hora sigue donde iba.
    reloj.conservarTrasReinicio(400);
    expect(reloj.json(0)).toMatchObject({ valida: true, epoch_s: t + 300, edad_s: 300, origen: "restaurada" });
    expect(reloj.json(60)).toMatchObject({ epoch_s: t + 360, edad_s: 360, minuto_del_dia: 12 * 60 + 6 });
    reloj.poner(horaDeLaWeb((t + 400) * 1000, MADRID), 70);
    expect(reloj.json(70)).toMatchObject({ edad_s: 0, origen: "web" });
  });
});

describe("validador de /api/estado", () => {
  it("acepta el grupo hora aunque la estación no anuncie la capacidad, y rechaza uno mal formado", () => {
    const sim = new EstacionSimulada({ nombre: "x", aleatorio: () => 0.5, sinHora: true });
    const crudo = JSON.parse(JSON.stringify(sim.estado())) as Record<string, unknown>;
    expect(crudo.hora).toBeUndefined();
    expect(comprobarEstado(crudo).hora).toBeUndefined();
    const hora = { valida: true, epoch_s: 1_796_000_000, desfase_min: 60, minuto_del_dia: 600, edad_s: 3, cambio: null };
    expect(comprobarEstado({ ...crudo, hora }).hora).toEqual(hora);
    expect(comprobarEstado({ ...crudo, hora: null }).hora).toBeUndefined();
    expect(() => comprobarEstado({ ...crudo, hora: { ...hora, epoch_s: null } })).toThrow(/hora\.valida/);
    expect(() => comprobarEstado({ ...crudo, hora: { ...hora, cambio: 3 } })).toThrow(/hora\.cambio/);
    // `origen` (firmware 0.25.0) es opcional: sin él vale como antes.
    expect(comprobarEstado({ ...crudo, hora: { ...hora, origen: "restaurada" } }).hora?.origen).toBe("restaurada");
    expect(comprobarEstado({ ...crudo, hora: { ...hora, origen: "web" } }).hora?.origen).toBe("web");
    expect(comprobarEstado({ ...crudo, hora }).hora?.origen).toBeUndefined();
    expect(() => comprobarEstado({ ...crudo, hora: { ...hora, origen: "ntp" } })).toThrow(/hora\.origen/);
  });
});

describe("recolector: pone la hora", () => {
  let sim: SimuladorEnMarcha;
  let db: DatabaseSync;
  let reloj: number;
  let recolector: Recolector;
  let estacion: Estacion;
  let puestas: { autorizacion: string | undefined }[];

  async function arrancar(opciones: Partial<OpcionesSimulador> = {}) {
    sim = await arrancarSimulador({ nombre: "caja1", host: "127.0.0.1", reloj: false, ...opciones });
    sim.estacion.conHistorial = false;
    puestas = [];
    sim.servidor.on("request", (req) => {
      if (req.method === "PUT" && req.url === "/api/hora") puestas.push({ autorizacion: req.headers.authorization });
    });
    estacion = guardarEstacion(sim.estacion.info(), `127.0.0.1:${sim.puerto}`, "manual", db).estacion;
    recolector = new Recolector({ db, ahora: () => reloj, cliente: { timeoutMs: 1000 }, zona: () => MADRID });
  }

  /** Una vuelta del recolector y lo que haya dejado en marcha, con `s` segundos simulados antes. */
  async function vuelta(s = 10) {
    reloj += s * 1000;
    sim.estacion.paso(s);
    await recolector.vuelta();
    await recolector.horasPuestas();
  }

  beforeEach(() => {
    db = abrirBaseDeDatos(":memory:");
    reloj = INVIERNO;
    vi.spyOn(console, "info").mockImplementation(() => {});
    vi.spyOn(console, "warn").mockImplementation(() => {});
  });
  afterEach(async () => {
    await sim.parar();
    db.close();
    vi.restoreAllMocks();
  });

  it("tras el primer sondeo se la pone con la zona, y no la repite mientras siga bien", async () => {
    await arrancar();
    expect(sim.estacion.reloj.valida()).toBe(false);
    await vuelta(0);
    expect(puestas).toHaveLength(1);
    expect(sim.estacion.hora()).toMatchObject({
      valida: true,
      epoch_s: INVIERNO / 1000,
      desfase_min: 60,
      minuto_del_dia: 11 * 60,
      cambio: { epoch_s: Date.UTC(2027, 2, 28, 1) / 1000, desfase_min: 120 },
    });
    for (let i = 0; i < 12; i++) await vuelta();
    expect(puestas).toHaveLength(1);
    expect(recolector.vivo(estacion.id)?.error).toBeNull();
  });

  it("la vuelve a poner si difiere más de 30 s, si tiene más de 6 h o tras un reinicio", async () => {
    await arrancar();
    await vuelta(0);
    expect(puestas).toHaveLength(1);
    // La web adelanta 40 s respecto a la placa.
    reloj += 40_000;
    await vuelta(ESPERA_TRAS_HORA_MS / 1000);
    expect(puestas).toHaveLength(2);
    await vuelta(6 * 3600 + 1);
    expect(puestas).toHaveLength(3);
    // Un reinicio por software o el perro guardián la conservan: no hace falta volver a ponerla.
    sim.estacion.reiniciar("perro_guardian");
    expect(sim.estacion.hora()).toMatchObject({ valida: true, origen: "restaurada" });
    await vuelta(ESPERA_TRAS_HORA_MS / 1000);
    expect(puestas).toHaveLength(3);
    // Una caída de tensión la pierde.
    sim.estacion.reiniciar("caida_tension");
    expect(sim.estacion.reloj.valida()).toBe(false);
    await vuelta(ESPERA_TRAS_HORA_MS / 1000);
    expect(puestas).toHaveLength(4);
    expect(sim.estacion.hora()).toMatchObject({ valida: true, origen: "web" });
  });

  it("lleva el token de las escrituras; si la placa lo rechaza no rompe el sondeo ni reintenta hasta pasados 10 min", async () => {
    await arrancar({ claveOta: "clave-de-prueba-1", tokenEnEscrituras: true });
    await vuelta(0);
    expect(puestas).toEqual([{ autorizacion: undefined }]);
    expect(sim.estacion.reloj.valida()).toBe(false);
    expect(recolector.vivo(estacion.id)?.error).toBeNull();
    expect(recolector.vivo(estacion.id)?.estado).not.toBeNull();
    guardarToken(estacion.id, "clave-de-prueba-1", db);
    for (let t = 10; t < REINTENTO_HORA_MS / 1000; t += 10) await vuelta();
    expect(puestas).toHaveLength(1);
    await vuelta();
    expect(puestas).toHaveLength(2);
    expect(puestas[1].autorizacion).toBe("Bearer clave-de-prueba-1");
    expect(sim.estacion.reloj.valida()).toBe(true);
  });

  it("a un firmware sin la capacidad no le pide nada", async () => {
    await arrancar({ sinHora: true });
    await vuelta(0);
    await vuelta();
    expect(puestas).toEqual([]);
    expect(recolector.vivo(estacion.id)?.estado?.hora).toBeUndefined();
  });

  it("el cliente pone y lee la hora", async () => {
    await arrancar();
    const cliente = new ClienteEstacion(`127.0.0.1:${sim.puerto}`);
    expect((await cliente.hora()).valida).toBe(false);
    const puesta = await cliente.ponerHora(horaDeLaWeb(INVIERNO, MADRID));
    expect(puesta).toMatchObject({ valida: true, epoch_s: INVIERNO / 1000, edad_s: 0 });
    await expect(cliente.ponerHora({ epoch_s: 1000, desfase_min: 0, cambio: null })).rejects.toMatchObject({
      codigo: "hora_invalida",
      estadoHttp: 422,
    });
  });
});
