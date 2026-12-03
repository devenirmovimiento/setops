// POST /api/calibracion/co2 y `sensores.scd40.configurado`: cliente contra el simulador.
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { ClienteEstacion, ErrorEstacion, comprobarCalibracionCo2, comprobarEstado } from "@/lib/api-estacion/cliente";
import { CAPACIDADES } from "@/lib/api-estacion/tipos";
import { SCD40_ESTABLE_TRAS_S, arrancarSimulador, type SimuladorEnMarcha } from "../simulador/estacion-simulada";

describe("cliente contra el simulador: /api/calibracion/co2", () => {
  let sim: SimuladorEnMarcha;
  let cliente: ClienteEstacion;
  let url: string;
  beforeAll(async () => {
    sim = await arrancarSimulador({ nombre: "caja1", host: "127.0.0.1", reloj: false, aleatorio: () => 0.5 });
    cliente = new ClienteEstacion(`127.0.0.1:${sim.puerto}`);
    url = `http://127.0.0.1:${sim.puerto}/api/calibracion/co2`;
  });
  afterAll(async () => {
    await sim.parar();
  });
  beforeEach(() => {
    sim.estacion.rechazarCalibracion = false;
    sim.estacion.fallar("scd40", false);
    // Deja el sensor con más de 3 minutos midiendo sin fallos y una lectura reciente.
    for (let i = 0; i < SCD40_ESTABLE_TRAS_S + 5; i++) sim.estacion.paso(1);
  });

  it("anuncia la capacidad y dice que el SCD40 está configurado", async () => {
    expect((await cliente.info()).capacidades).toContain(CAPACIDADES.calibracion_co2);
    expect((await cliente.estado()).sensores.scd40.configurado).toBe(true);
  });

  it("recalibra: devuelve la corrección y la medida pasa a ser la referencia", async () => {
    sim.estacion.desviacionCo2_ppm = 50;
    const antes = (await cliente.estado()).sensores.scd40.co2_ppm!;
    const referencia = antes - 50;
    const hecha = await cliente.calibrarCo2(referencia);
    expect(hecha).toEqual({ referencia_ppm: referencia, correccion_ppm: -50 });
    expect(sim.estacion.desviacionCo2_ppm).toBe(0);

    // Hasta la siguiente medida el SCD40 no da datos, sin que sea un fallo.
    const durante = await cliente.estado();
    expect(durante.sensores.scd40).toMatchObject({ ok: false, co2_ppm: null, edad_s: null });
    expect(durante.control.co2_ppm).toBeNull();
    expect(durante.fallos).toEqual([]);

    for (let i = 0; i < 5; i++) sim.estacion.paso(1);
    const despues = await cliente.estado();
    expect(despues.sensores.scd40.ok).toBe(true);
    expect(Math.abs(despues.sensores.scd40.co2_ppm! - referencia)).toBeLessThan(15);
  });

  it("mientras el SCD40 no da datos el ventilador no reacciona al CO₂", async () => {
    sim.estacion.consignas.co2.maximo_ppm = 400;
    sim.estacion.co2_ppm = 1500;
    sim.estacion.paso(1);
    await cliente.calibrarCo2(1500);
    // Paso a paso hasta justo antes de la siguiente medida (múltiplos de 5 s).
    while ((sim.estacion.uptime_s + 1) % 5 !== 0) {
      sim.estacion.paso(1);
      expect(sim.estacion.estado().actuadores.ventilador.motivo).not.toBe("co2_alto");
    }
    sim.estacion.paso(1);
    sim.estacion.paso(1);
    expect(sim.estacion.estado().actuadores.ventilador.motivo).toBe("co2_alto");
    sim.estacion.consignas.co2.maximo_ppm = 800;
  });

  it("409 no_preparado si no lleva 3 minutos midiendo sin fallos, y no calibra", async () => {
    await cliente.calibrarCo2(600);
    // Acaba de recalibrar: la cuenta de los 3 minutos empieza otra vez.
    for (let i = 0; i < 10; i++) sim.estacion.paso(1);
    sim.estacion.desviacionCo2_ppm = 77;
    const error = await cliente.calibrarCo2(600).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ErrorEstacion);
    expect(error).toMatchObject({ codigo: "no_preparado", estadoHttp: 409 });
    expect(sim.estacion.desviacionCo2_ppm).toBe(77);
    sim.estacion.desviacionCo2_ppm = 0;

    // Con el sensor caído tampoco, por mucho que lleve.
    for (let i = 0; i < SCD40_ESTABLE_TRAS_S; i++) sim.estacion.paso(1);
    sim.estacion.fallar("scd40", true);
    await expect(cliente.calibrarCo2(600)).rejects.toMatchObject({ codigo: "no_preparado" });
    // Y al volver hay que esperar otra vez.
    sim.estacion.fallar("scd40", false);
    for (let i = 0; i < 10; i++) sim.estacion.paso(1);
    await expect(cliente.calibrarCo2(600)).rejects.toMatchObject({ codigo: "no_preparado" });
  });

  it("422 con la referencia fuera de rango, sin ella, con decimales o con campos de más", async () => {
    for (const referencia of [399, 2001, 0, -5]) {
      const error = await cliente.calibrarCo2(referencia).catch((e: unknown) => e);
      expect(error).toMatchObject({
        codigo: "calibracion_invalida",
        estadoHttp: 422,
        detalles: [{ campo: "referencia_ppm", motivo: "debe estar entre 400 y 2000" }],
      });
    }
    await expect(cliente.calibrarCo2(420.5)).rejects.toMatchObject({
      detalles: [{ campo: "referencia_ppm", motivo: "debe ser un número entero" }],
    });
    const json = { "Content-Type": "application/json" };
    const sin = await fetch(url, { method: "POST", headers: json, body: "{}" });
    expect(sin.status).toBe(422);
    expect((await sin.json()).error.detalles).toEqual([{ campo: "referencia_ppm", motivo: "falta" }]);
    const deMas = await fetch(url, { method: "POST", headers: json, body: '{"referencia_ppm":420,"referencia":1}' });
    expect((await deMas.json()).error.detalles).toEqual([{ campo: "referencia", motivo: "campo desconocido" }]);
    expect(sim.estacion.desviacionCo2_ppm).toBe(0);
  });

  it("405 con Allow: POST, 415 sin Content-Type y 400 si no es un objeto", async () => {
    for (const method of ["GET", "PUT"]) {
      const r = await fetch(url, { method });
      expect(r.status).toBe(405);
      expect(r.headers.get("allow")).toBe("POST");
    }
    expect((await fetch(url, { method: "POST", body: "{}" })).status).toBe(415);
    const r400 = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: "[420]" });
    expect((await r400.json()).error.codigo).toBe("json_invalido");
  });

  it("traduce el rechazo del sensor a calibracion_rechazada", async () => {
    sim.estacion.rechazarCalibracion = true;
    await expect(cliente.calibrarCo2(600)).rejects.toMatchObject({ codigo: "calibracion_rechazada", estadoHttp: 500 });
  });

  it("no envía la calibración a una estación con una API incompatible", async () => {
    const incompatible = new ClienteEstacion(`127.0.0.1:${sim.puerto}`, { versionApi: 99 });
    await expect(incompatible.calibrarCo2(600)).rejects.toMatchObject({ codigo: "api_incompatible" });
  });
});

describe("validación de las respuestas", () => {
  it("comprobarCalibracionCo2 exige los dos números", () => {
    expect(comprobarCalibracionCo2({ referencia_ppm: 480, correccion_ppm: -50, futuro: 1 })).toEqual({
      referencia_ppm: 480,
      correccion_ppm: -50,
    });
    expect(() => comprobarCalibracionCo2({ referencia_ppm: 480 })).toThrow(/correccion_ppm/);
    expect(() => comprobarCalibracionCo2(null)).toThrow(ErrorEstacion);
  });

  it("`configurado` es opcional en /api/estado, pero si viene tiene que ser un booleano", async () => {
    const sim = await arrancarSimulador({ nombre: "caja2", host: "127.0.0.1", reloj: false });
    try {
      const crudo = structuredClone(sim.estacion.estado()) as unknown as { sensores: { scd40: Record<string, unknown> } };
      expect(comprobarEstado(crudo).sensores.scd40.configurado).toBe(true);
      crudo.sensores.scd40.configurado = false;
      expect(comprobarEstado(crudo).sensores.scd40.configurado).toBe(false);
      delete crudo.sensores.scd40.configurado;
      expect("configurado" in comprobarEstado(crudo).sensores.scd40).toBe(false);
      crudo.sensores.scd40.configurado = "si";
      expect(() => comprobarEstado(crudo)).toThrow(/sensores\.scd40\.configurado/);
    } finally {
      await sim.parar();
    }
  });
});
