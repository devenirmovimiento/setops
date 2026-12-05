// Al trasladar un cultivo a una caja en la que va a mandar, las consignas de la caja de
// origen pasan a la de destino (src/lib/traslado-consignas.ts), contra dos simuladores.

import type { DatabaseSync } from "node:sqlite";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { ClienteEstacion } from "@/lib/api-estacion/cliente";
import { abrirBaseDeDatos } from "@/lib/db";
import { guardarEstacion, type Estacion } from "@/lib/estaciones";
import { consignasQueViajan, llevarConsignas } from "@/lib/traslado-consignas";
import { arrancarSimulador, type SimuladorEnMarcha } from "../simulador/estacion-simulada";

let db: DatabaseSync;
let sims: SimuladorEnMarcha[] = [];
let origen: Estacion;
let destino: Estacion;

async function caja(nombre: string, opciones: { sinRafagas?: boolean } = {}): Promise<Estacion> {
  // Cada simulador saca su MAC de su nombre.
  const sim = await arrancarSimulador({ nombre, host: "127.0.0.1", reloj: false, ...opciones });
  sims.push(sim);
  return guardarEstacion(sim.estacion.info(), `127.0.0.1:${sim.puerto}`, "manual", db).estacion;
}
const cliente = (e: Estacion) => new ClienteEstacion(e.direccion);

beforeEach(async () => {
  db = abrirBaseDeDatos(":memory:");
  origen = await caja("caja1");
  destino = await caja("caja2");
  // La de origen, con el clima del cultivo: distinto del de fábrica en los cuatro grupos.
  await cliente(origen).cambiarConsignas({
    humedad: { objetivo_pct: 82, banda_pct: 4 },
    co2: { maximo_ppm: 1500 },
    temperatura: { objetivo_c: 17, banda_c: 1 },
    renovacion: { periodo_s: 1200, duracion_s: 90 },
    tiempos_maximos: { atomizadores_s: 60 },
  });
});
afterEach(async () => {
  await Promise.all(sims.map((s) => s.parar()));
  sims = [];
  db.close();
});

describe("llevar las consignas a la caja de destino", () => {
  it("copia humedad, CO₂, temperatura y renovación, y no toca los tiempos máximos", async () => {
    const antes = await cliente(destino).consignas();
    const r = await llevarConsignas(origen, destino, null, {}, db);
    expect(r).toMatchObject({ ok: true, deMemoria: false, anteriores: antes });
    const despues = await cliente(destino).consignas();
    const deOrigen = await cliente(origen).consignas();
    expect(despues.humedad).toEqual(deOrigen.humedad);
    expect(despues.co2).toEqual(deOrigen.co2);
    expect(despues.temperatura).toEqual(deOrigen.temperatura);
    expect(despues.renovacion).toEqual(deOrigen.renovacion);
    expect(despues.tiempos_maximos).toEqual(antes.tiempos_maximos);
    expect(deOrigen.tiempos_maximos.atomizadores_s).toBe(60);
  });

  it("si la caja de origen no responde (avería), usa las últimas consignas que leyó la web", async () => {
    const enMemoria = await cliente(origen).consignas();
    await sims[0].parar();
    const r = await llevarConsignas(origen, destino, enMemoria, { timeoutMs: 500 }, db);
    expect(r).toMatchObject({ ok: true, deMemoria: true });
    expect((await cliente(destino).consignas()).humedad).toEqual(enMemoria.humedad);
    // Sin nada en memoria no hay qué llevar, y el destino no se toca.
    const sin = await llevarConsignas(origen, destino, null, { timeoutMs: 500 }, db);
    expect(sin).toEqual({ ok: false, motivo: "«caja1» no responde y la web no tiene guardadas sus consignas" });
  });

  it("si la de destino no responde, lo dice y no se ha cambiado nada", async () => {
    await sims[1].parar();
    const r = await llevarConsignas(origen, destino, null, { timeoutMs: 500 }, db);
    expect(r.ok).toBe(false);
    expect(!r.ok && r.motivo).toMatch(/«caja2» no ha aceptado el cambio/);
  });

  it("a un firmware sin ráfagas no le manda los campos que no conoce", async () => {
    const vieja = await caja("caja3", { sinRafagas: true });
    const deOrigen = await cliente(origen).consignas();
    const deVieja = await cliente(vieja).consignas();
    expect(Object.keys(consignasQueViajan(deOrigen, deVieja).humedad ?? {})).toEqual(["objetivo_pct", "banda_pct"]);
    expect(await llevarConsignas(origen, vieja, null, {}, db)).toMatchObject({ ok: true });
    expect((await cliente(vieja).consignas()).humedad).toEqual({ objetivo_pct: 82, banda_pct: 4 });
  });
});
