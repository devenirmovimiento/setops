// /api/ajustes: validación compartida, cliente contra el simulador y persistencia.
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { AJUSTES_DE_FABRICA, RAFAGA_CAJA_DE_FABRICA, combinarYValidarAjustes } from "@/lib/api-estacion/ajustes";
import { ClienteEstacion, ErrorEstacion, comprobarAjustes } from "@/lib/api-estacion/cliente";
import { CAPACIDADES } from "@/lib/api-estacion/tipos";
import { EstacionSimulada, arrancarSimulador, type SimuladorEnMarcha } from "../simulador/estacion-simulada";

const carpetas: string[] = [];
function carpetaTemporal(): string {
  const dir = mkdtempSync(path.join(process.env.TMPDIR ?? tmpdir(), "setops-"));
  carpetas.push(dir);
  return dir;
}
afterEach(() => {
  for (const c of carpetas.splice(0)) rmSync(c, { recursive: true, force: true });
});

describe("validación de ajustes (copia de la del firmware)", () => {
  it("de fábrica: con calentador, altitud 0, sin autocalibración y sin sensor de nivel", () => {
    expect(AJUSTES_DE_FABRICA).toEqual({ calentador_instalado: true, altitud_m: 0, co2_autocalibracion: false, deposito_sensor: false, sonda_sustrato: false, ventilador_potencia_pct: 100, atomizadores_autoajuste: true, correccion_humedad_pct: 0, correccion_temperatura_c: 0, correccion_sustrato_c: 0, correccion_humedad_2_pct: 0, correccion_temperatura_2_c: 0, sonda_sustrato_en: "sustrato", salidas_activas_bajo: [] });
  });

  it("combina un cambio parcial", () => {
    const r = combinarYValidarAjustes(AJUSTES_DE_FABRICA, { altitud_m: 3000 });
    expect(r).toEqual({ ok: true, ajustes: { ...AJUSTES_DE_FABRICA, altitud_m: 3000 } });
  });

  it("rechaza todo si algo no vale, con los mismos motivos que el firmware", () => {
    const r = combinarYValidarAjustes(AJUSTES_DE_FABRICA, {
      calentador_instalado: false,
      altitud_m: 3001,
      co2_autocalibracion: 1,
      altitud: 5,
    });
    expect(r).toEqual({
      ok: false,
      detalles: [
        { campo: "altitud_m", motivo: "debe estar entre 0 y 3000" },
        { campo: "co2_autocalibracion", motivo: "debe ser true o false" },
        { campo: "altitud", motivo: "campo desconocido" },
      ],
    });
    expect(combinarYValidarAjustes(AJUSTES_DE_FABRICA, { altitud_m: 12.5 })).toMatchObject({
      ok: false,
      detalles: [{ campo: "altitud_m", motivo: "debe ser un número entero" }],
    });
    expect(combinarYValidarAjustes(AJUSTES_DE_FABRICA, { altitud_m: "300" }).ok).toBe(false);
    expect(combinarYValidarAjustes(AJUSTES_DE_FABRICA, { altitud_m: -1 }).ok).toBe(false);
    expect(combinarYValidarAjustes(AJUSTES_DE_FABRICA, [true]).ok).toBe(false);
  });

  it("comprobarAjustes exige los tres campos con su tipo e ignora los desconocidos", () => {
    expect(comprobarAjustes({ ...AJUSTES_DE_FABRICA, futuro: 1 })).toEqual(AJUSTES_DE_FABRICA);
    expect(() => comprobarAjustes({ calentador_instalado: true, altitud_m: 0 })).toThrow(/co2_autocalibracion/);
    expect(() => comprobarAjustes({ ...AJUSTES_DE_FABRICA, calentador_instalado: "si" })).toThrow(ErrorEstacion);
  });
});

describe("cliente contra el simulador: /api/ajustes", () => {
  let sim: SimuladorEnMarcha;
  let cliente: ClienteEstacion;
  // Un simulador nuevo en cada prueba: no dependen del orden (vitest --sequence.shuffle).
  beforeEach(async () => {
    sim = await arrancarSimulador({ nombre: "caja1", host: "127.0.0.1", reloj: false });
    cliente = new ClienteEstacion(`127.0.0.1:${sim.puerto}`);
  });
  afterEach(async () => {
    await sim.parar();
  });

  it("anuncia la capacidad", async () => {
    expect((await cliente.info()).capacidades).toContain(CAPACIDADES.ajustes);
  });

  it("lee los de fábrica", async () => {
    expect(await cliente.ajustes()).toEqual({ ...AJUSTES_DE_FABRICA, ...RAFAGA_CAJA_DE_FABRICA });
  });

  it("cambia parcialmente y devuelve los completos", async () => {
    const nuevos = await cliente.cambiarAjustes({ altitud_m: 620, co2_autocalibracion: true });
    expect(nuevos).toEqual({ calentador_instalado: true, altitud_m: 620, co2_autocalibracion: true, deposito_sensor: false, sonda_sustrato: false, ventilador_potencia_pct: 100, atomizadores_autoajuste: true, atomizadores_rafaga_s: 30, atomizadores_reposo_s: 90, correccion_humedad_pct: 0, correccion_temperatura_c: 0, correccion_sustrato_c: 0, correccion_humedad_2_pct: 0, correccion_temperatura_2_c: 0, sonda_sustrato_en: "sustrato", salidas_activas_bajo: [] });
    expect(await cliente.ajustes()).toEqual(nuevos);
  });

  it("traduce un 422 a ErrorEstacion con detalles y no cambia nada", async () => {
    const antes = await cliente.ajustes();
    const error = await cliente.cambiarAjustes({ altitud_m: 5000, calentador_instalado: false }).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ErrorEstacion);
    expect(error).toMatchObject({ codigo: "ajuste_invalido", estadoHttp: 422 });
    expect((error as ErrorEstacion).detalles).toEqual([{ campo: "altitud_m", motivo: "debe estar entre 0 y 3000" }]);
    const desconocido = await cliente
      .cambiarAjustes({ calentador: false } as unknown as Parameters<ClienteEstacion["cambiarAjustes"]>[0])
      .catch((e: unknown) => e);
    expect(desconocido).toMatchObject({ codigo: "ajuste_invalido", detalles: [{ campo: "calentador", motivo: "campo desconocido" }] });
    expect(await cliente.ajustes()).toEqual(antes);
  });

  it("405 con Allow, 415 sin Content-Type, 400 si no es un objeto y 413 si es enorme", async () => {
    const url = `http://127.0.0.1:${sim.puerto}/api/ajustes`;
    const r405 = await fetch(url, { method: "POST" });
    expect(r405.status).toBe(405);
    expect(r405.headers.get("allow")).toBe("GET, PUT");
    const r415 = await fetch(url, { method: "PUT", body: "{}" });
    expect(r415.status).toBe(415);
    const json = { "Content-Type": "application/json" };
    const r400 = await fetch(url, { method: "PUT", headers: json, body: "[true]" });
    expect((await r400.json()).error.codigo).toBe("json_invalido");
    const r413 = await fetch(url, { method: "PUT", headers: json, body: `{"altitud_m":1${" ".repeat(3000)}}` });
    expect(r413.status).toBe(413);
  });

  it("no envía cambios a una estación con una API incompatible", async () => {
    const incompatible = new ClienteEstacion(`127.0.0.1:${sim.puerto}`, { versionApi: 99 });
    await expect(incompatible.cambiarAjustes({ altitud_m: 1 })).rejects.toMatchObject({ codigo: "api_incompatible" });
  });

  it("quitar el calentador encendido lo apaga, y ponerlo lo deja decidir", async () => {
    sim.estacion.consignas.temperatura.objetivo_c = 30;
    sim.estacion.temperatura_c = 10;
    sim.estacion.paso(1);
    expect((await cliente.estado()).actuadores.calentador).toMatchObject({ instalado: true, encendido: true });

    await cliente.cambiarAjustes({ calentador_instalado: false });
    sim.estacion.paso(1);
    expect((await cliente.estado()).actuadores.calentador).toMatchObject({
      instalado: false,
      encendido: false,
      motivo: "no_instalado",
    });

    await cliente.cambiarAjustes({ calentador_instalado: true });
    sim.estacion.paso(1);
    expect((await cliente.estado()).actuadores.calentador).toMatchObject({ instalado: true, encendido: true, motivo: "bajo_consigna" });
  });
});

describe("simulador: los ajustes persisten como en la NVS", () => {
  it("un cambio sobrevive a reiniciar el simulador y manda sobre conCalentador", async () => {
    const archivo = path.join(carpetaTemporal(), "nvs", "caja2.ajustes.json");
    const opciones = { nombre: "caja2", host: "127.0.0.1", reloj: false, conCalentador: false, archivoAjustes: archivo };
    const sim = await arrancarSimulador(opciones);
    const cliente = new ClienteEstacion(`127.0.0.1:${sim.puerto}`);
    expect(await cliente.ajustes()).toEqual({ ...AJUSTES_DE_FABRICA, ...RAFAGA_CAJA_DE_FABRICA, calentador_instalado: false });
    await cliente.cambiarAjustes({ calentador_instalado: true, altitud_m: 850 });
    await cliente.cambiarAjustes({ altitud_m: -3 }).catch(() => null); // rechazado: no toca lo guardado
    await sim.parar();
    expect(JSON.parse(readFileSync(archivo, "utf8"))).toEqual({ calentador_instalado: true, altitud_m: 850, co2_autocalibracion: false, deposito_sensor: false, sonda_sustrato: false, ventilador_potencia_pct: 100, atomizadores_autoajuste: true, atomizadores_rafaga_s: 30, atomizadores_reposo_s: 90, correccion_humedad_pct: 0, correccion_temperatura_c: 0, correccion_sustrato_c: 0, correccion_humedad_2_pct: 0, correccion_temperatura_2_c: 0, sonda_sustrato_en: "sustrato", salidas_activas_bajo: [] });

    const otra = await arrancarSimulador(opciones);
    expect(await new ClienteEstacion(`127.0.0.1:${otra.puerto}`).ajustes()).toMatchObject({ calentador_instalado: true, altitud_m: 850 });
    expect(otra.estacion.actuadores.calentador.instalado).toBe(true);
    await otra.parar();
  });

  it("con un archivo roto arranca con los de fábrica", () => {
    const archivo = path.join(carpetaTemporal(), "caja3.ajustes.json");
    writeFileSync(archivo, "{ no es json");
    const e = new EstacionSimulada({ nombre: "caja3", archivoAjustes: archivo });
    expect(e.ajustes).toEqual(AJUSTES_DE_FABRICA);
    writeFileSync(archivo, JSON.stringify({ altitud_m: 99999 }));
    expect(new EstacionSimulada({ nombre: "caja3", archivoAjustes: archivo }).ajustes).toEqual(AJUSTES_DE_FABRICA);
  });
});
