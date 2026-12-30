// Sensor opcional de nivel del depósito (docs/api.md: `deposito_sensor`, `sensores.deposito`,
// el motivo y el fallo `sin_agua`): el simulador lo reproduce con el agua que ya tiene, el
// cliente lo valida, y la web lo muestra en la tarjeta, en los avisos, en las alertas y en
// el registro. Con un firmware sin la capacidad `deposito` nada cambia.

import type { DatabaseSync } from "node:sqlite";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SeccionInstalacion } from "@/app/componentes/seccion-instalacion";
import { TarjetaEstado } from "@/app/componentes/tarjeta-estado";
import { describirCambiosAjustes, validarFormularioAjustes, valoresAjustesDesde } from "@/lib/ajustes-formulario";
import { AJUSTES_DE_FABRICA, combinarYValidarAjustes, conSensorDeposito, sinSensorDeposito } from "@/lib/api-estacion/ajustes";
import { ClienteEstacion, ErrorEstacion, comprobarAjustes, comprobarEstado } from "@/lib/api-estacion/cliente";
import { CAPACIDADES, depositoSinAgua, nombreOrigenFallo, type Ajustes } from "@/lib/api-estacion/tipos";
import { abrirBaseDeDatos } from "@/lib/db";
import { guardarEstacion, type Estacion } from "@/lib/estaciones";
import { listarEventos } from "@/lib/eventos";
import { Recolector, avisosDe } from "@/lib/recolector";
import {
  DEPOSITO_CON_AGUA_S,
  DEPOSITO_SIN_AGUA_S,
  EstacionSimulada,
  arrancarSimulador,
  type SimuladorEnMarcha,
} from "../simulador/estacion-simulada";

const MENSAJE = "El flotador no detecta agua; los atomizadores quedan apagados hasta rellenarlo";

/** Una estación con el flotador activado, con niebla seguida (sin autoajuste ni reposo), la caja seca (pide niebla) y agua en el depósito. */
function conFlotador(opciones: Partial<ConstructorParameters<typeof EstacionSimulada>[0]> = {}): EstacionSimulada {
  const e = new EstacionSimulada({ nombre: "x", aleatorio: () => 0.5, sensorDeposito: true, ...opciones });
  e.ajustes.atomizadores_autoajuste = false;
  e.rafagaCaja.atomizadores_reposo_s = 0;
  e.humedad_pct = 60;
  return e;
}

function pasos(e: EstacionSimulada, segundos: number) {
  for (let s = 0; s < segundos; s++) e.paso(1);
}

describe("simulador: sensor de nivel del depósito", () => {
  it("anuncia la capacidad y, de fábrica, el ajuste va apagado y no se sabe nada del agua", () => {
    const e = new EstacionSimulada({ nombre: "x", aleatorio: () => 0.5 });
    expect(e.info().capacidades).toContain(CAPACIDADES.deposito);
    expect(e.ajustes.deposito_sensor).toBe(false);
    expect(e.estado().sensores.deposito).toEqual({ instalado: false, ok: null });
  });

  it("con --sensor-deposito arranca activado y con agua todo sigue igual", () => {
    const e = conFlotador();
    expect(e.ajustes.deposito_sensor).toBe(true);
    pasos(e, 60);
    expect(e.estado().sensores.deposito).toEqual({ instalado: true, ok: true });
    expect(e.estado().actuadores.atomizador_a).toMatchObject({ encendido: true, motivo: "bajo_consigna" });
    expect(e.estado().fallos).toEqual([]);
  });

  it(`sin agua ${DEPOSITO_SIN_AGUA_S} s seguidos, los atomizadores se apagan con sin_agua y sale el fallo`, () => {
    const e = conFlotador();
    pasos(e, 20);
    expect(e.actuadores.atomizador_a.encendido).toBe(true);
    e.sinAgua = true;
    const desde = e.uptime_s + 1;
    pasos(e, DEPOSITO_SIN_AGUA_S);
    // Todavía no: son 4 s desde la primera lectura sin agua.
    expect(e.actuadores.atomizador_a.encendido).toBe(true);
    expect(e.estado().sensores.deposito).toEqual({ instalado: true, ok: true });
    e.paso(1);
    const estado = e.estado();
    expect(estado.actuadores.atomizador_a).toMatchObject({ encendido: false, motivo: "sin_agua" });
    expect(estado.actuadores.atomizador_b).toMatchObject({ encendido: false, motivo: "sin_agua" });
    expect(estado.sensores.deposito).toEqual({ instalado: true, ok: false });
    expect(estado.fallos).toEqual([{ sensor: "deposito", codigo: "sin_agua", mensaje: MENSAJE, desde_s: desde }]);
    // Horas sin agua: ni un segundo encendidos y nunca llega a sin_efecto.
    for (let s = 0; s < 3 * 3600; s++) {
      e.paso(1);
      expect(e.actuadores.atomizador_a.encendido).toBe(false);
      expect(e.actuadores.atomizador_a.motivo).toBe("sin_agua");
    }
    expect(e.estado().fallos).toHaveLength(1);
  });

  it(`al rellenar vuelven tras ${DEPOSITO_CON_AGUA_S} s seguidos con agua, y el fallo se quita`, () => {
    const e = conFlotador({ sinAgua: true });
    pasos(e, 100);
    expect(e.actuadores.atomizador_a.motivo).toBe("sin_agua");
    e.rellenar();
    pasos(e, DEPOSITO_CON_AGUA_S);
    expect(e.actuadores.atomizador_a).toMatchObject({ encendido: false, motivo: "sin_agua" });
    expect(e.estado().fallos).toHaveLength(1);
    e.paso(1);
    expect(e.actuadores.atomizador_a).toMatchObject({ encendido: true, motivo: "bajo_consigna" });
    expect(e.estado().fallos).toEqual([]);
    expect(e.estado().sensores.deposito).toEqual({ instalado: true, ok: true });
  });

  it("un parpadeo de 2 s del flotador no apaga nada", () => {
    const e = conFlotador();
    pasos(e, 20);
    e.sinAgua = true;
    pasos(e, 2);
    e.sinAgua = false;
    for (let s = 0; s < 60; s++) {
      e.paso(1);
      expect(e.actuadores.atomizador_a.motivo).not.toBe("sin_agua");
    }
    expect(e.estado().fallos).toEqual([]);
  });

  it("sin agua desde el arranque no nebuliza ni un segundo", () => {
    const e = conFlotador({ sinAgua: true });
    for (let s = 0; s < 600; s++) {
      e.paso(1);
      expect(e.actuadores.atomizador_a.encendido).toBe(false);
      expect(e.actuadores.atomizador_b.encendido).toBe(false);
    }
    expect(e.estado().fallos[0]).toMatchObject({ sensor: "deposito", codigo: "sin_agua", desde_s: 1 });
  });

  it("el depósito que se vacía nebulizando se detecta sin esperar a sin_efecto", () => {
    const e = conFlotador({ depositoMl: 5 });
    let segundos = 0;
    while (e.actuadores.atomizador_a.motivo !== "sin_agua") {
      e.paso(1);
      if (++segundos > 3600) throw new Error("no se detectó el depósito vacío");
    }
    expect(e.estado().fallos.map((f) => `${f.sensor}:${f.codigo}`)).toEqual(["deposito:sin_agua"]);
  });

  it("sin el ajuste, el depósito vacío se sigue notando solo por sin_efecto, como siempre", () => {
    const e = new EstacionSimulada({ nombre: "x", aleatorio: () => 0.5, sinAgua: true });
    e.humedad_pct = 60;
    for (let s = 0; s < 2 * 3600; s++) {
      e.paso(1);
      expect(e.actuadores.atomizador_a.motivo).not.toBe("sin_agua");
    }
    expect(e.estado().fallos.map((f) => f.codigo)).toEqual(["sin_efecto", "sin_efecto"]);
    expect(e.estado().sensores.deposito).toEqual({ instalado: false, ok: null });
  });

  it("activar y desactivar el ajuste en marcha tiene efecto en el siguiente ciclo", () => {
    const e = new EstacionSimulada({ nombre: "x", aleatorio: () => 0.5, sinAgua: true });
    e.humedad_pct = 60;
    pasos(e, 10);
    expect(e.actuadores.atomizador_a.encendido).toBe(true);
    e.aplicarAjustes({ ...e.ajustes, deposito_sensor: true });
    e.paso(1);
    expect(e.actuadores.atomizador_a).toMatchObject({ encendido: false, motivo: "sin_agua" });
    e.aplicarAjustes({ ...e.ajustes, deposito_sensor: false });
    e.paso(1);
    expect(e.actuadores.atomizador_a.motivo).not.toBe("sin_agua");
    expect(e.estado().fallos.some((f) => f.sensor === "deposito")).toBe(false);
  });

  it("la pausa y el fuera de servicio ganan en el motivo, y el fallo del depósito sigue", () => {
    const e = conFlotador({ sinAgua: true });
    pasos(e, 10);
    e.pausar(120);
    expect(e.estado().actuadores.atomizador_a.motivo).toBe("pausa");
    expect(e.estado().fallos.map((f) => f.codigo)).toEqual(["sin_agua"]);
    e.reanudar();
    e.paso(1);
    expect(e.estado().actuadores.atomizador_a.motivo).toBe("sin_agua");
  });

  it("la prueba de salidas no enciende un atomizador sin agua, pero sí lo demás", () => {
    const e = conFlotador({ sinAgua: true });
    pasos(e, 10);
    expect(e.probar("atomizador_a", 5)).toEqual({
      ok: false,
      codigo: "sin_agua",
      mensaje: "El flotador no detecta agua en el depósito; no se ha encendido nada",
    });
    expect(e.probar("atomizador_b", 5)).toMatchObject({ ok: false, codigo: "sin_agua" });
    expect(e.actuadores.atomizador_a.encendido).toBe(false);
    expect(e.probar("calentador", 5)).toMatchObject({ activa: true });
  });

  it("un reinicio olvida el antirrebote: vale la primera lectura", () => {
    const e = conFlotador({ sinAgua: true });
    pasos(e, 50);
    e.rellenar();
    e.reiniciar("reinicio_pedido");
    e.paso(1);
    expect(e.estado().sensores.deposito).toEqual({ instalado: true, ok: true });
    expect(e.estado().fallos).toEqual([]);
  });

  it("sinDeposito imita un firmware anterior: ni capacidad, ni ajuste, ni grupo en el estado", () => {
    const e = new EstacionSimulada({ nombre: "x", aleatorio: () => 0.5, sinDeposito: true, sensorDeposito: true, sinAgua: true });
    e.humedad_pct = 60;
    expect(e.info().capacidades).not.toContain(CAPACIDADES.deposito);
    expect(e.ajustes).toEqual({ calentador_instalado: true, altitud_m: 0, co2_autocalibracion: false });
    pasos(e, 60);
    expect(e.estado().sensores).not.toHaveProperty("deposito");
    expect(e.actuadores.atomizador_a.motivo).not.toBe("sin_agua");
    expect(combinarYValidarAjustes(e.ajustes, { deposito_sensor: true })).toEqual({
      ok: false,
      detalles: [{ campo: "deposito_sensor", motivo: "campo desconocido" }],
    });
  });
});

describe("validación de deposito_sensor (copia de la del firmware)", () => {
  it("solo true o false, y conserva lo demás", () => {
    expect(combinarYValidarAjustes(AJUSTES_DE_FABRICA, { deposito_sensor: true })).toEqual({
      ok: true,
      ajustes: { ...AJUSTES_DE_FABRICA, deposito_sensor: true },
    });
    for (const malo of [1, "true", null, [true]]) {
      expect(combinarYValidarAjustes(AJUSTES_DE_FABRICA, { deposito_sensor: malo })).toEqual({
        ok: false,
        detalles: [{ campo: "deposito_sensor", motivo: "debe ser true o false" }],
      });
    }
  });

  it("sinSensorDeposito y conSensorDeposito distinguen los dos firmwares", () => {
    expect(conSensorDeposito(AJUSTES_DE_FABRICA)).toBe(true);
    const viejo = sinSensorDeposito(AJUSTES_DE_FABRICA);
    // Solo quita su campo: la sonda del sustrato y la potencia del ventilador son otras capacidades.
    expect(viejo).toEqual({ calentador_instalado: true, altitud_m: 0, co2_autocalibracion: false, sonda_sustrato: false, ventilador_potencia_pct: 100, atomizadores_autoajuste: true, correccion_humedad_pct: 0, correccion_temperatura_c: 0, correccion_sustrato_c: 0, correccion_humedad_2_pct: 0, correccion_temperatura_2_c: 0, sonda_sustrato_en: "sustrato", salidas_activas_bajo: [] });
    expect(conSensorDeposito(viejo)).toBe(false);
  });

  it("el cliente valida el ajuste y el grupo del estado, y los acepta ausentes", () => {
    const base = { calentador_instalado: true, altitud_m: 0, co2_autocalibracion: false };
    expect(comprobarAjustes(base)).toEqual(base);
    expect(comprobarAjustes({ ...base, deposito_sensor: true })).toEqual({ ...base, deposito_sensor: true });
    expect(() => comprobarAjustes({ ...base, deposito_sensor: "si" })).toThrow(ErrorEstacion);

    const estado = new EstacionSimulada({ nombre: "x", aleatorio: () => 0.5 }).estado();
    const con = (deposito: unknown) => comprobarEstado({ ...estado, sensores: { ...estado.sensores, deposito } });
    expect(con({ instalado: true, ok: false }).sensores.deposito).toEqual({ instalado: true, ok: false });
    expect(con({ instalado: false, ok: null }).sensores.deposito).toEqual({ instalado: false, ok: null });
    expect(() => con({ instalado: true, ok: "no" })).toThrow(/sensores\.deposito\.ok/);
    expect(() => con({ ok: true })).toThrow(ErrorEstacion);
    const { deposito: _sin, ...sensores } = estado.sensores;
    void _sin;
    expect(comprobarEstado({ ...estado, sensores }).sensores).not.toHaveProperty("deposito");
  });

  it("depositoSinAgua solo es cierto con sensor y sin agua", () => {
    const estado = new EstacionSimulada({ nombre: "x", aleatorio: () => 0.5 }).estado();
    const con = (deposito?: { instalado: boolean; ok: boolean | null }) => ({
      sensores: { sht45: estado.sensores.sht45, scd40: estado.sensores.scd40, ...(deposito ? { deposito } : {}) },
    });
    expect(depositoSinAgua(con({ instalado: true, ok: false }))).toBe(true);
    expect(depositoSinAgua(con({ instalado: true, ok: true }))).toBe(false);
    expect(depositoSinAgua(con({ instalado: false, ok: null }))).toBe(false);
    expect(depositoSinAgua(con())).toBe(false);
    expect(depositoSinAgua(null)).toBe(false);
  });
});

describe("formulario de ajustes con el sensor de nivel", () => {
  it("marcar la casilla manda solo deposito_sensor", () => {
    const r = validarFormularioAjustes(AJUSTES_DE_FABRICA, { ...valoresAjustesDesde(AJUSTES_DE_FABRICA), deposito_sensor: true });
    expect(r).toEqual({ ok: true, cambio: { deposito_sensor: true }, ajustes: { ...AJUSTES_DE_FABRICA, deposito_sensor: true } });
    expect(describirCambiosAjustes(AJUSTES_DE_FABRICA, { ...AJUSTES_DE_FABRICA, deposito_sensor: true })).toEqual([
      "Sensor de nivel del depósito no instalado → instalado",
    ]);
  });

  it("con un firmware que no lo trae, ni se compara ni se envía", () => {
    const viejo = sinSensorDeposito(AJUSTES_DE_FABRICA);
    expect(valoresAjustesDesde(viejo)).not.toHaveProperty("deposito_sensor");
    const r = validarFormularioAjustes(viejo, { ...valoresAjustesDesde(viejo), altitud_m: "300", deposito_sensor: true });
    expect(r).toEqual({ ok: true, cambio: { altitud_m: 300 }, ajustes: { ...viejo, altitud_m: 300 } });
  });

  const render = (ajustes: Ajustes) =>
    renderToStaticMarkup(
      createElement(SeccionInstalacion, {
        estacion: { id: 1, capacidades: [CAPACIDADES.ajustes, CAPACIDADES.calibracion_co2, CAPACIDADES.deposito], version_api: 1 },
        ajustes,
        errorAjustes: null,
      }),
    );

  it("la casilla sale si el firmware trae el ajuste, marcada según su valor", () => {
    const apagado = render(AJUSTES_DE_FABRICA);
    expect(apagado).toContain("El depósito lleva sensor de nivel (flotador)");
    const casilla = apagado.match(/<input id="ajuste-deposito"[^>]*>/)?.[0] ?? "";
    expect(casilla).toContain('type="checkbox"');
    expect(casilla).toContain('name="deposito_sensor"');
    expect(casilla).not.toContain("checked");
    expect(apagado).toMatch(/GPIO 32/);
    expect(render({ ...AJUSTES_DE_FABRICA, deposito_sensor: true })).toMatch(/<input id="ajuste-deposito"[^>]* checked=""/);
  });

  it("con un firmware anterior no hay casilla", () => {
    const html = render(sinSensorDeposito(AJUSTES_DE_FABRICA));
    expect(html).toContain("Esta caja lleva calentador");
    expect(html).not.toContain("deposito_sensor");
    expect(html).not.toContain("flotador");
  });
});

// Las acciones usan la conexión compartida: en los tests, la base de cada test.
const compartida = vi.hoisted(() => ({ db: null as DatabaseSync | null }));
vi.mock("@/lib/db", async (original) => ({
  ...(await original<typeof import("@/lib/db")>()),
  db: () => compartida.db!,
}));
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));

describe("la web ante el depósito sin agua (contra el simulador)", () => {
  const INICIO = Date.UTC(2026, 11, 1, 10, 0, 0);
  let sim: SimuladorEnMarcha;
  let db: DatabaseSync;
  let reloj: number;
  let recolector: Recolector;
  let estacion: Estacion;

  async function arrancar(opciones: Partial<Parameters<typeof arrancarSimulador>[0]> = {}) {
    sim = await arrancarSimulador({ nombre: "caja1", host: "127.0.0.1", reloj: false, aleatorio: () => 0.5, sensorDeposito: true, ...opciones });
    sim.estacion.humedad_pct = 60;
    estacion = guardarEstacion(sim.estacion.info(), `127.0.0.1:${sim.puerto}`, "manual", db).estacion;
    recolector = new Recolector({ db, ahora: () => reloj });
  }

  beforeEach(() => {
    db = abrirBaseDeDatos(":memory:");
    compartida.db = db;
    reloj = INICIO;
  });
  afterEach(async () => {
    await sim.parar();
    db.close();
    compartida.db = null;
  });

  /** Pasan `segundos` en la estación y en la web, y la web sondea. */
  async function pasar(segundos: number) {
    pasos(sim.estacion, segundos);
    reloj += segundos * 1000;
    await recolector.vuelta();
  }

  const avisos = () => avisosDe(recolector.vivo(estacion.id), reloj);

  it("el aviso aparece al quedarse sin agua y desaparece al rellenar", async () => {
    await arrancar();
    await pasar(20);
    expect(avisos()).toEqual([]);

    sim.estacion.sinAgua = true;
    await pasar(3);
    // Aún dentro del antirrebote: nada que avisar.
    expect(avisos()).toEqual([]);
    await pasar(10);
    expect(avisos()).toEqual([
      {
        tipo: "fallo_sensor",
        clave: "fallo_sensor:deposito:sin_agua",
        mensaje: `Depósito: ${MENSAJE} (desde hace 12 s)`,
      },
    ]);
    expect(depositoSinAgua(recolector.vivo(estacion.id)?.estado)).toBe(true);

    sim.estacion.rellenar();
    await pasar(20);
    // 20 s con agua no bastan.
    expect(avisos()).toHaveLength(1);
    await pasar(15);
    expect(avisos()).toEqual([]);
    expect(depositoSinAgua(recolector.vivo(estacion.id)?.estado)).toBe(false);
  });

  it("no da el depósito por «sin lectura» cuando la caja no lleva flotador", async () => {
    await arrancar({ sensorDeposito: false });
    await pasar(60);
    expect(recolector.vivo(estacion.id)?.estado?.sensores.deposito).toEqual({ instalado: false, ok: null });
    expect(avisos()).toEqual([]);
  });

  it("la tarjeta marca los atomizadores como alerta y dice qué hacer", async () => {
    await arrancar({ sinAgua: true });
    pasos(sim.estacion, 30);
    const estado = await new ClienteEstacion(`127.0.0.1:${sim.puerto}`).estado();
    expect(estado.actuadores.atomizador_a.motivo).toBe("sin_agua");
    const html = renderToStaticMarkup(createElement(TarjetaEstado, { estado }));
    expect(html).toMatch(/<li[^>]*data-tono="alerta"[^>]*><svg[^>]*data-icono-salida="atomizador"[\s\S]*?<\/svg><span[^>]*>Atomizador A<\/span>/);
    expect(html).toContain("Apagado: el flotador no detecta agua en el depósito; al rellenarlo vuelve solo en medio minuto");
  });

  it("anota en el registro cuándo falta el agua y cuándo vuelve", async () => {
    await arrancar();
    await pasar(20);
    sim.estacion.sinAgua = true;
    await pasar(10);
    sim.estacion.rellenar();
    await pasar(40);
    const eventos = listarEventos(estacion.id, { porPagina: 1000 }, db)
      .eventos.filter((e) => e.tipo.startsWith("fallo_sensor"))
      .reverse();
    expect(eventos.map((e) => e.tipo)).toEqual(["fallo_sensor_inicio", "fallo_sensor_fin"]);
    expect(eventos[0]).toMatchObject({ gravedad: "aviso", mensaje: `Depósito: ${MENSAJE}`, datos: { sensor: "deposito", codigo: "sin_agua" } });
    expect(eventos[1].mensaje).toBe("Depósito: vuelve a tener agua tras 40 s");
    expect(nombreOrigenFallo("deposito")).toBe("Depósito");
  });

  it("la casilla del panel activa el sensor en la estación y deja un evento", async () => {
    await arrancar({ sensorDeposito: false });
    const { cambiarAjustes } = await import("@/app/estaciones/[id]/acciones");
    const original = sim.estacion.ajustes;
    const datos = new FormData();
    datos.set("estacion_id", String(estacion.id));
    datos.set("original", JSON.stringify(original));
    datos.set("calentador_instalado", "on");
    datos.set("altitud_m", "0");
    datos.set("deposito_sensor", "on");
    datos.set("atomizadores_autoajuste", "on");
    const r = await cambiarAjustes(null, datos);
    expect(r).toMatchObject({ ok: true, ajustes: { ...original, deposito_sensor: true } });
    expect(r.mensaje).toMatch(/Sensor de nivel del depósito no instalado → instalado/);
    expect(sim.estacion.ajustes.deposito_sensor).toBe(true);
    const [e] = listarEventos(estacion.id, { porPagina: 10 }, db).eventos.filter((x) => x.tipo === "ajustes");
    expect(e.datos).toEqual({ anterior: { deposito_sensor: false }, nuevo: { deposito_sensor: true } });
  });

  it("con un firmware sin la capacidad, el formulario no manda el ajuste y todo sigue como antes", async () => {
    await arrancar({ sinDeposito: true, sensorDeposito: false });
    const { cambiarAjustes } = await import("@/app/estaciones/[id]/acciones");
    const original = sim.estacion.ajustes;
    expect(original).not.toHaveProperty("deposito_sensor");
    const datos = new FormData();
    datos.set("estacion_id", String(estacion.id));
    datos.set("original", JSON.stringify(original));
    datos.set("calentador_instalado", "on");
    datos.set("altitud_m", "450");
    const r = await cambiarAjustes(null, datos);
    expect(r).toMatchObject({ ok: true, ajustes: { calentador_instalado: true, altitud_m: 450, co2_autocalibracion: false } });
    expect(r.ajustes).not.toHaveProperty("deposito_sensor");
    // Y si alguien lo manda igualmente, la estación lo rechaza como campo desconocido.
    const error = await new ClienteEstacion(`127.0.0.1:${sim.puerto}`).cambiarAjustes({ deposito_sensor: true }).catch((x: unknown) => x);
    expect(error).toBeInstanceOf(ErrorEstacion);
    expect((error as ErrorEstacion).detalles).toEqual([{ campo: "deposito_sensor", motivo: "campo desconocido" }]);
    await pasar(30);
    expect(avisos()).toEqual([]);
  });
});
