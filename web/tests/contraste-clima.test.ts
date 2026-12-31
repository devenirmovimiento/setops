// Contraste entre el sensor de clima principal y el segundo (src/lib/contraste-clima.ts) y la
// regla `clima_discrepa` del motor de alertas: avisa de una discrepancia sostenida y no de un
// pico, solo con el segundo en la caja, y una caja sin segundo sensor no se entera.

import type { DatabaseSync } from "node:sqlite";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MotorAlertas, alertasActivas, alertasResueltas, configuracionAlertas } from "@/lib/alertas";
import { callarRegla, esReglaCallable } from "@/lib/alertas-calladas";
import { CONSIGNAS_DE_FABRICA } from "@/lib/api-estacion/consignas";
import type { EstadoEstacion } from "@/lib/api-estacion/tipos";
import { contrastar, umbralHumedadDe, umbralesContraste, type ParContraste } from "@/lib/contraste-clima";
import { abrirBaseDeDatos } from "@/lib/db";
import { guardarEstacion, type Estacion } from "@/lib/estaciones";
import { guardarLectura } from "@/lib/historico";
import { conexionDe, type EstadoVivo } from "@/lib/recolector";
import { EstacionSimulada } from "../simulador/estacion-simulada";

const MIN = 60_000;

describe("umbrales del contraste", () => {
  it("salen de la exactitud de los dos modelos, con la deriva sumada por encima del 80 %", () => {
    expect(umbralesContraste("sht45", "sht31")).toEqual({ humedad_pct: 4.5, humedad_alta_pct: 7.5, temperatura_c: 1 });
    expect(umbralesContraste("sht45", "bme280")).toEqual({ humedad_pct: 5, humedad_alta_pct: 8, temperatura_c: 1.7 });
    expect(umbralesContraste("bme280", "sht31")).toEqual({ humedad_pct: 5.5, humedad_alta_pct: 8.5, temperatura_c: 1.8 });
    const de = umbralHumedadDe(umbralesContraste("sht45", "sht31"));
    expect(de({ principal: 60, segundo: 66 })).toBe(4.5);
    expect(de({ principal: 92, segundo: 97 })).toBe(7.5);
    // Con uno solo de los dos en la zona húmeda no se suma la deriva.
    expect(de({ principal: 79, segundo: 86 })).toBe(4.5);
  });
});

describe("contrastar", () => {
  const serie = (n: number, de: (i: number) => [number | null, number | null]): ParContraste[] =>
    Array.from({ length: n }, (_, i) => ({ principal: de(i)[0], segundo: de(i)[1] }));
  const fijo = () => 4.5;

  it("discrepan si casi toda la ventana se pasa del umbral hacia el mismo lado", () => {
    const v = contrastar(serie(30, () => [60, 66]), 30, fijo);
    expect(v).toMatchObject({ discrepan: true, diferencia: 6, principal: 60, segundo: 66, umbral: 4.5 });
    expect(contrastar(serie(30, () => [66, 60]), 30, fijo).discrepan).toBe(true);
    // Justo en el umbral no es discrepancia.
    expect(contrastar(serie(30, () => [60, 64.5]), 30, fijo).discrepan).toBe(false);
  });

  it("un pico no cuenta, por grande que sea, ni una diferencia que cambia de lado", () => {
    // Diez minutos con 30 puntos de diferencia (la niebla le da a uno): la media sale altísima.
    const pico = contrastar(serie(30, (i) => [60, i >= 10 && i < 20 ? 90 : 60.5]), 30, fijo);
    expect(pico.discrepan).toBe(false);
    expect(pico.diferencia).toBeGreaterThan(9);
    expect(contrastar(serie(30, (i) => [60, i % 2 ? 66 : 54]), 30, fijo).discrepan).toBe(false);
  });

  it("sin parejas suficientes no dice nada", () => {
    expect(contrastar([], 30, fijo)).toEqual({ discrepan: null, diferencia: null, principal: null, segundo: null, umbral: null });
    expect(contrastar(serie(30, (i) => [60, i < 20 ? null : 70]), 30, fijo).discrepan).toBeNull();
    expect(contrastar(serie(20, () => [60, 70]), 30, fijo).discrepan).toBeNull();
    // Con 27 de 30 (el 90 %) ya vale.
    expect(contrastar(serie(27, () => [60, 70]), 30, fijo).discrepan).toBe(true);
  });
});

// La caja que solo avisa: un firmware anterior al 0.50.0, sin la capacidad `desacuerdo_clima`. La que
// además frena da la alerta grave `clima_en_desacuerdo` (tests/desacuerdo-clima.test.ts).
const SOLO_AVISA = { sinDesacuerdoClima: true } as const;

describe("la regla clima_discrepa", () => {
  let db: DatabaseSync;
  let reloj: number;
  let estacion: Estacion;
  let sim: EstacionSimulada;
  let vivo: EstadoVivo;

  function preparar(opciones: Partial<ConstructorParameters<typeof EstacionSimulada>[0]> = {}) {
    sim = new EstacionSimulada({ nombre: "caja1", aleatorio: () => 0.5, ...opciones });
    estacion = guardarEstacion(sim.info(), "10.0.0.9", "manual", db).estacion;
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
  }

  beforeEach(() => {
    db = abrirBaseDeDatos(":memory:");
    reloj = Date.UTC(2026, 11, 1, 10, 0, 0);
    vi.spyOn(console, "error").mockImplementation(() => {});
  });
  afterEach(() => {
    db.close();
    vi.restoreAllMocks();
  });

  const motorCon = (opciones: ConstructorParameters<typeof MotorAlertas>[0] = {}) =>
    new MotorAlertas({ db, ahora: () => reloj, env: {}, ...opciones, config: { agruparMs: 0, ...opciones.config } });

  /** Un estado sin fallos y en consigna, con lo que dicen el principal y el segundo. */
  function estadoCon(principal: { h: number; t: number }, segundo: { h: number; t: number } | null): EstadoEstacion {
    const e = sim.estado();
    e.uptime_s = 86_400;
    e.fallos = [];
    e.control = { humedad_pct: principal.h, temperatura_c: principal.t, co2_ppm: 700 };
    e.sensores.sht45 = { ...e.sensores.sht45, ok: true, humedad_pct: principal.h, temperatura_c: principal.t };
    if (e.sensores.clima_2) {
      e.sensores.clima_2 =
        segundo === null
          ? { ...e.sensores.clima_2, ok: false, humedad_pct: null, temperatura_c: null }
          : { ...e.sensores.clima_2, ok: true, humedad_pct: segundo.h, temperatura_c: segundo.t };
    }
    return e;
  }

  /** Pasan `cuantos` minutos: en cada uno se guarda la lectura, como el recolector, y el motor da una vuelta. */
  async function minutos(motor: MotorAlertas, cuantos: number, de: (i: number) => EstadoEstacion) {
    for (let i = 0; i < cuantos; i++) {
      reloj += MIN;
      const estado = de(i);
      guardarLectura(estacion.id, estado, null, reloj / 1000, null, db);
      vivo.estado = estado;
      vivo.ultimaRespuesta = reloj;
      vivo.ultimoIntento = reloj;
      motor.evaluar([{ estacion, vivo, conexion: conexionDe(vivo, reloj) }], reloj);
      await motor.despachar(reloj);
    }
  }

  /** Solo las del contraste: una humedad lejos de la consigna da además la alerta de consigna, que aquí no se mira. */
  const delContraste = () => alertasActivas(estacion.id, db).filter((a) => a.regla === "clima_discrepa");
  const reglas = () => delContraste().map((a) => `${a.regla}:${a.clave}`);

  it("avisa de una discrepancia sostenida de humedad y no de un pico", async () => {
    preparar({ clima2: { modelo: "sht31", sitio: "caja" }, ...SOLO_AVISA });
    const motor = motorCon();
    // Los dos coinciden dentro de lo que admiten (4,5 puntos por debajo del 80 %).
    await minutos(motor, 40, (i) => estadoCon({ h: 70, t: 21 }, { h: 72 + (i % 2), t: 21.2 }));
    expect(reglas()).toEqual([]);
    // Un pico de diez minutos, de 25 puntos: nada.
    await minutos(motor, 10, () => estadoCon({ h: 70, t: 21 }, { h: 95, t: 21.2 }));
    await minutos(motor, 35, () => estadoCon({ h: 70, t: 21 }, { h: 72, t: 21.2 }));
    expect(reglas()).toEqual([]);
    // Seis puntos de diferencia, sostenidos: a los 26 minutos todavía no; con la ventana casi entera, sí.
    await minutos(motor, 26, () => estadoCon({ h: 70, t: 21 }, { h: 76, t: 21.2 }));
    expect(reglas()).toEqual([]);
    await minutos(motor, 2, () => estadoCon({ h: 70, t: 21 }, { h: 76, t: 21.2 }));
    expect(reglas()).toEqual(["clima_discrepa:humedad"]);
    const alerta = delContraste()[0];
    expect(alerta).toMatchObject({ gravedad: "aviso", titulo: "los dos sensores de clima no coinciden en la humedad" });
    expect(alerta.mensaje).toMatch(/principal \(SHT45\) y el segundo \(SHT31\) llevan 30 min sin coincidir: de media 70 % y 75,6 %, 5,6 puntos de diferencia, más de los 4,5 que admiten/);
    expect(alerta.mensaje).toMatch(/la caja sigue regulando con el principal/);
    // Con el segundo caído no hay con qué comparar: ni se resuelve ni salta nada más por la comparación.
    await minutos(motor, 10, () => estadoCon({ h: 70, t: 21 }, null));
    expect(reglas()).toEqual(["clima_discrepa:humedad"]);
    // Vuelven a coincidir: se resuelve cuando la ventana vuelve a tener parejas suficientes para decirlo.
    await minutos(motor, 10, () => estadoCon({ h: 70, t: 21 }, { h: 71, t: 21.2 }));
    expect(reglas()).toEqual(["clima_discrepa:humedad"]);
    await minutos(motor, 18, () => estadoCon({ h: 70, t: 21 }, { h: 71, t: 21.2 }));
    expect(reglas()).toEqual([]);
    expect(alertasResueltas(estacion.id, 10, db).filter((a) => a.regla === "clima_discrepa")).toMatchObject([{ regla: "clima_discrepa", clave: "humedad", estado: "resuelta" }]);
  });

  it("por encima del 80 % admite además la deriva de la humedad alta, y la temperatura tiene su umbral", async () => {
    preparar({ clima2: { modelo: "sht31", sitio: "caja" }, ...SOLO_AVISA });
    const motor = motorCon();
    // Seis puntos al 90 %: dentro de los 7,5 (4,5 + 3 de deriva).
    await minutos(motor, 40, () => estadoCon({ h: 92, t: 21 }, { h: 86, t: 21.3 }));
    expect(reglas()).toEqual([]);
    // Nueve puntos, no.
    await minutos(motor, 30, () => estadoCon({ h: 95, t: 21 }, { h: 86, t: 21.3 }));
    expect(reglas()).toEqual(["clima_discrepa:humedad"]);
    expect(delContraste()[0].mensaje).toMatch(/más de los 7,5 que admiten los dos juntos por encima del 80 %/);
    // La temperatura: más de 1 °C entre un SHT45 y un SHT31.
    await minutos(motor, 30, () => estadoCon({ h: 90, t: 21 }, { h: 90, t: 22.6 }));
    expect(reglas()).toEqual(["clima_discrepa:temperatura"]);
  });

  it("no compara un segundo sensor que está fuera de la caja, ni avisa en una caja sin él", async () => {
    preparar({ clima2: { modelo: "bme280", sitio: "exterior" } });
    const motor = motorCon();
    await minutos(motor, 40, () => estadoCon({ h: 92, t: 21 }, { h: 45, t: 17 }));
    expect(reglas()).toEqual([]);
    expect(db.prepare("SELECT COUNT(humedad_2_pct) AS n FROM lecturas").get()).toEqual({ n: 40 });

    preparar({ nombre: "caja2" });
    expect(sim.estado().sensores.clima_2).toBeUndefined();
    await minutos(motorCon(), 40, () => estadoCon({ h: 92, t: 21 }, null));
    expect(reglas()).toEqual([]);
    expect(db.prepare("SELECT COUNT(humedad_2_pct) AS n FROM lecturas WHERE estacion_id = ?").get(estacion.id)).toEqual({ n: 0 });
  });

  it("se apaga con SETOPS_ALERTA_CONTRASTE_MIN=no y se puede callar en una caja", async () => {
    expect(configuracionAlertas({ SETOPS_ALERTA_CONTRASTE_MIN: "no" }).config.contrasteMs).toBeNull();
    expect(configuracionAlertas({ SETOPS_ALERTA_CONTRASTE_MIN: "60" }).config.contrasteMs).toBe(60 * MIN);
    expect(esReglaCallable("clima_discrepa")).toBe(true);
    preparar({ clima2: { modelo: "sht31", sitio: "caja" }, ...SOLO_AVISA });
    const discrepa = () => estadoCon({ h: 70, t: 21 }, { h: 80, t: 21 });
    await minutos(motorCon({ env: { SETOPS_ALERTA_CONTRASTE_MIN: "no" } }), 40, discrepa);
    expect(reglas()).toEqual([]);
    const motor = motorCon();
    await minutos(motor, 2, discrepa);
    expect(reglas()).toEqual(["clima_discrepa:humedad"]);
    expect(callarRegla(estacion.id, "clima_discrepa", { ahora_s: reloj / 1000, db }).ok).toBe(true);
    await minutos(motor, 2, discrepa);
    expect(reglas()).toEqual([]);
  });

  it("el fallo del segundo sensor es un aviso, no una alerta grave", async () => {
    preparar({ clima2: { modelo: "sht31", sitio: "caja" }, ...SOLO_AVISA });
    sim.soltarClima2(true);
    sim.paso(120);
    const estado = sim.estado();
    expect(estado.fallos.map((f) => f.sensor)).toContain("clima_2");
    const motor = motorCon({ config: { sensorMs: 0 } });
    reloj += MIN;
    vivo.estado = estado;
    vivo.ultimaRespuesta = reloj;
    vivo.ultimoIntento = reloj;
    motor.evaluar([{ estacion, vivo, conexion: conexionDe(vivo, reloj) }], reloj);
    const fallo = alertasActivas(estacion.id, db).find((a) => a.regla === "fallo_sensor" && a.clave === "clima_2");
    expect(fallo).toMatchObject({ gravedad: "aviso", titulo: "fallo del segundo sensor de clima" });
  });
});
