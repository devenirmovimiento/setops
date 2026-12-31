// Dos sensores de clima en desacuerdo (docs/api.md, capacidad `desacuerdo_clima`, firmware 0.50.0):
// lo que lee el cliente, el simulador (que decide como el firmware: solo quita encendidos a la
// niebla y al calor), lo que se explica en la estación y la alerta grave del motor.

import type { DatabaseSync } from "node:sqlite";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MedidaClima2 } from "@/app/componentes/tarjeta-estado";
import { MotorAlertas, alertasActivas } from "@/lib/alertas";
import { esReglaCallable } from "@/lib/alertas-calladas";
import { comprobarEstado, type ErrorEstacion } from "@/lib/api-estacion/cliente";
import { CONSIGNAS_DE_FABRICA } from "@/lib/api-estacion/consignas";
import { CAPACIDADES, MOTIVO_SENSORES_EN_DESACUERDO, type EstadoEstacion } from "@/lib/api-estacion/tipos";
import { abrirBaseDeDatos } from "@/lib/db";
import { guardarEstacion, type Estacion } from "@/lib/estaciones";
import { contextoDe, explicarActuador, motivoBreve } from "@/lib/explicacion";
import { guardarLectura } from "@/lib/historico";
import { conexionDe, type EstadoVivo } from "@/lib/recolector";
import { DesacuerdoClima, ESPERA_DESACUERDO_S, ESPERA_VUELTA_S } from "../simulador/desacuerdo-clima";
import { DERIVA_MAXIMA_PCT, ESCENARIOS } from "../simulador/escenarios";
import { EstacionSimulada, type OpcionesSimulador } from "../simulador/estacion-simulada";

const DENTRO = { modelo: "sht31", sitio: "caja" } as const;
const MODELOS = { principal: "sht45", segundo: "sht31" } as const;

/** Una caja con el segundo sensor dentro, consignas de 90 ± 5 % y 21 ± 1,5 °C, y sin renovación. */
function caja(opciones: Partial<OpcionesSimulador> = {}): EstacionSimulada {
  const e = new EstacionSimulada({ nombre: "caja1", aleatorio: () => 0.5, clima2: DENTRO, ...opciones });
  e.consignas.renovacion.regular = false;
  return e;
}
/** Pasa `segundos` con la caja clavada en ese aire. */
function aire(e: EstacionSimulada, humedad: number, temperatura: number, segundos: number): void {
  for (let s = 0; s < segundos; s++) {
    e.humedad_pct = humedad;
    e.temperatura_c = temperatura;
    e.co2_ppm = 500;
    e.paso(1);
  }
}
/**
 * Sigue con ese aire hasta que el desacuerdo frena esa salida: pasada la espera, puede estar todavía
 * en la pausa de su tiempo máximo, que manda en el motivo.
 */
function hastaFrenar(e: EstacionSimulada, humedad: number, temperatura: number, id: "atomizador_a" | "calentador" = "atomizador_a"): void {
  aire(e, humedad, temperatura, ESPERA_DESACUERDO_S + 1);
  for (let s = 0; s < 1800 && e.actuadores[id].motivo !== MOTIVO_SENSORES_EN_DESACUERDO; s++) aire(e, humedad, temperatura, 1);
  expect(e.actuadores[id].motivo).toBe(MOTIVO_SENSORES_EN_DESACUERDO);
}
const estadoDe = (e: EstacionSimulada) => comprobarEstado(structuredClone(e.estado()));
const capacidades = (e: EstacionSimulada) => (e.info() as { capacidades: string[] }).capacidades;
const NULOS = {
  ok: false,
  humedad: { en_desacuerdo: null, diferencia_pct: null, umbral_pct: null, frena: null },
  temperatura: { en_desacuerdo: null, diferencia_c: null, umbral_c: null, frena: null },
};

describe("la comparación, como en el firmware", () => {
  it("pide que la diferencia sea sostenida y hacia el mismo lado, y sale con histéresis y espera", () => {
    const d = new DesacuerdoClima();
    expect(d.json()).toEqual(NULOS);
    let t = 0;
    const pasar = (segundos: number, principal: number, segundo: number) => {
      for (let i = 0; i < segundos; i++) d.comparar({ humedad_pct: principal, temperatura_c: 21 }, { humedad_pct: segundo, temperatura_c: 21.3 }, MODELOS, t++);
    };
    // Un pico de menos de diez minutos no basta, ni una diferencia que cambia de lado.
    pasar(ESPERA_DESACUERDO_S - 1, 60, 70);
    pasar(1, 60, 61);
    pasar(ESPERA_DESACUERDO_S, 60, 70);
    expect(d.humedadEnDesacuerdo).toBe(false);
    pasar(1, 60, 70);
    expect(d.humedadEnDesacuerdo).toBe(true);
    expect(d.temperaturaEnDesacuerdo).toBe(false);
    expect(d.json()).toMatchObject({ ok: true, humedad: { en_desacuerdo: true, diferencia_pct: 10, umbral_pct: 4.5, frena: false }, temperatura: { en_desacuerdo: false, diferencia_c: 0.3, umbral_c: 1 } });
    // Dentro del umbral (4,5) pero no la histéresis (1) por debajo: sigue.
    pasar(600, 60, 64);
    expect(d.humedadEnDesacuerdo).toBe(true);
    pasar(ESPERA_VUELTA_S, 60, 63);
    expect(d.humedadEnDesacuerdo).toBe(true);
    pasar(1, 60, 63);
    expect(d.humedadEnDesacuerdo).toBe(false);
    // Sin lecturas de uno de los dos se olvida todo.
    pasar(ESPERA_DESACUERDO_S + 1, 60, 50);
    expect(d.humedadEnDesacuerdo).toBe(true);
    d.comparar({ humedad_pct: 60, temperatura_c: 21 }, null, MODELOS, t++);
    expect(d.json()).toEqual(NULOS);
  });

  it("en desacuerdo frena si el segundo no está por debajo del objetivo, hasta que baja de él", () => {
    const d = new DesacuerdoClima();
    let t = 0;
    const ciclo = (segundo: number) => {
      d.comparar({ humedad_pct: 50, temperatura_c: 21 }, { humedad_pct: segundo, temperatura_c: 21 }, MODELOS, t++);
      return d.frenarNiebla(true, 60, 65);
    };
    // Sin desacuerdo sostenido no frena aunque el segundo no pida.
    for (let i = 0; i < ESPERA_DESACUERDO_S; i++) expect(ciclo(70)).toBe(false);
    expect(ciclo(70)).toBe(true);
    expect(d.json().humedad.frena).toBe(true);
    // Los dos por debajo del objetivo: enciende, y sigue hasta que el segundo llega al punto de apagado.
    expect(ciclo(58)).toBe(false);
    expect(ciclo(64.9)).toBe(false);
    expect(ciclo(65)).toBe(true);
    expect(ciclo(61)).toBe(true);
    expect(ciclo(59.9)).toBe(false);
    // Si el principal no pide, no hay nada que frenar.
    d.comparar({ humedad_pct: 50, temperatura_c: 21 }, { humedad_pct: 70, temperatura_c: 21 }, MODELOS, t++);
    expect(d.frenarNiebla(false, 60, 65)).toBe(false);
    expect(d.json().humedad.frena).toBe(false);
  });
});

describe("el simulador", () => {
  it("anuncia la capacidad y trae el grupo solo con el segundo sensor dentro de la caja", () => {
    const e = caja();
    expect(capacidades(e)).toContain(CAPACIDADES.desacuerdo_clima);
    aire(e, 88, 21, 5);
    expect(estadoDe(e).desacuerdo_clima).toMatchObject({ ok: true, humedad: { en_desacuerdo: false, frena: false }, temperatura: { en_desacuerdo: false, frena: false } });
    const fuera = caja({ clima2: { modelo: "bme280", sitio: "exterior" } });
    aire(fuera, 88, 21, 5);
    expect(estadoDe(fuera).desacuerdo_clima).toBeUndefined();
    const sin = caja({ clima2: undefined });
    aire(sin, 88, 21, 5);
    expect(estadoDe(sin).desacuerdo_clima).toBeUndefined();
  });

  it("un pico no frena; sostenido, la niebla solo enciende si los dos la piden, y el calor sigue", () => {
    const e = caja();
    e.desviarClima2({ humedad_pct: 12 });
    // El principal mide 80 % (pide niebla, 90 ± 5) y 18 °C (pide calor); el segundo, 92 % y 18 °C.
    aire(e, 80, 18, ESPERA_DESACUERDO_S - 5);
    expect(estadoDe(e).desacuerdo_clima?.humedad).toMatchObject({ en_desacuerdo: false, frena: false, diferencia_pct: 12, umbral_pct: 4.5 });
    // El pico se acaba antes de la espera.
    e.desviarClima2({ humedad_pct: 1 });
    aire(e, 80, 18, 10);
    e.desviarClima2({ humedad_pct: 12 });
    let nebulizado = 0;
    for (let s = 0; s < ESPERA_DESACUERDO_S - 5; s++) {
      aire(e, 80, 18, 1);
      nebulizado += e.actuadores.atomizador_a.encendido ? 1 : 0;
    }
    expect(nebulizado).toBeGreaterThan(60);
    expect(estadoDe(e).desacuerdo_clima?.humedad.en_desacuerdo).toBe(false);
    // Sostenido: frenada, con su motivo, sin bloqueo ni fallo.
    hastaFrenar(e, 80, 18);
    for (let s = 0; s < 3600; s++) {
      aire(e, 80, 18, 1);
      expect(e.actuadores.atomizador_a.encendido, `segundo ${s}`).toBe(false);
      expect(e.actuadores.atomizador_b.encendido).toBe(false);
    }
    const estado = estadoDe(e);
    expect(estado.actuadores.atomizador_a).toMatchObject({ encendido: false, motivo: MOTIVO_SENSORES_EN_DESACUERDO, bloqueo_restante_s: 0 });
    expect(estado.actuadores.atomizador_b.motivo).toBe(MOTIVO_SENSORES_EN_DESACUERDO);
    expect(estado.desacuerdo_clima).toMatchObject({ ok: true, humedad: { en_desacuerdo: true, frena: true }, temperatura: { en_desacuerdo: false, frena: false } });
    expect(estado.fallos.filter((f) => f.codigo === "sin_efecto" && f.sensor.startsWith("atomizador"))).toEqual([]);
    // El desacuerdo de humedad no frena el calentador.
    // (clavado en 18 °C, acaba descansando por su tiempo máximo o por no tener efecto: como siempre).
    expect(["bajo_consigna", "tiempo_maximo", "sin_efecto"]).toContain(estado.actuadores.calentador.motivo);
    expect(estado.desacuerdo_clima?.temperatura.frena).toBe(false);
    // Si el segundo también baja del objetivo, nebuliza aunque sigan sin coincidir (80 y 88).
    e.desviarClima2({ humedad_pct: 8 });
    nebulizado = 0;
    for (let s = 0; s < 300; s++) {
      aire(e, 80, 18, 1);
      nebulizado += e.actuadores.atomizador_a.encendido ? 1 : 0;
    }
    expect(nebulizado).toBeGreaterThan(30);
    expect(estadoDe(e).desacuerdo_clima?.humedad).toMatchObject({ en_desacuerdo: true });
  });

  it("el desacuerdo de temperatura frena el calentador y no la niebla", () => {
    const e = caja();
    e.desviarClima2({ temperatura_c: 5 });
    hastaFrenar(e, 80, 18, "calentador");
    const estado = estadoDe(e);
    expect(estado.actuadores.calentador).toMatchObject({ encendido: false, motivo: MOTIVO_SENSORES_EN_DESACUERDO });
    expect(estado.desacuerdo_clima).toMatchObject({ temperatura: { en_desacuerdo: true, frena: true, diferencia_c: 5, umbral_c: 1 }, humedad: { en_desacuerdo: false, frena: false } });
    let nebulizado = 0;
    for (let s = 0; s < 300; s++) {
      aire(e, 80, 18, 1);
      nebulizado += e.actuadores.atomizador_a.encendido ? 1 : 0;
      expect(e.actuadores.calentador.encendido).toBe(false);
    }
    expect(nebulizado).toBeGreaterThan(30);
  });

  it("nunca enciende más que la misma caja sin segundo sensor, y frenar no es «sin efecto»", () => {
    // Sin ráfagas ni tiempos cortos, para que lo encendido sea lo pedido y las dos cajas no se desfasen.
    const preparar = (opciones: Partial<OpcionesSimulador>) => {
      const e = caja(opciones);
      e.rafagaCaja = { atomizadores_rafaga_s: 30, atomizadores_reposo_s: 0 };
      e.consignas.tiempos_maximos.atomizadores_s = 900;
      e.consignas.tiempos_maximos.calentador_s = 3600;
      return e;
    };
    const con = preparar({});
    const sin = preparar({ sinDesacuerdoClima: true });
    expect(capacidades(sin)).not.toContain(CAPACIDADES.desacuerdo_clima);
    let frenos = 0;
    for (let s = 0; s < 3 * 3600; s++) {
      // El aire sube y baja alrededor de las consignas; el segundo se va desviando a un lado y a otro.
      const humedad = 88 + 8 * Math.sin(s / 400);
      const temperatura = 21 + 3 * Math.sin(s / 700);
      const desvio = { humedad_pct: 12 * Math.sin(s / 2500), temperatura_c: 4 * Math.sin(s / 3100 + 1) };
      for (const e of [con, sin]) {
        e.desviarClima2(desvio);
        aire(e, humedad, temperatura, 1);
      }
      for (const id of ["atomizador_a", "atomizador_b", "calentador"] as const) {
        const [a, b] = [con.actuadores[id], sin.actuadores[id]];
        expect(a.encendido && !b.encendido, `segundo ${s}, ${id}`).toBe(false);
        if (b.encendido && !a.encendido) {
          frenos++;
          expect(a.motivo).toBe(MOTIVO_SENSORES_EN_DESACUERDO);
        }
        expect(a.motivo).not.toBe("sin_efecto");
      }
    }
    expect(frenos).toBeGreaterThan(100);
    expect(estadoDe(sin).desacuerdo_clima).toBeUndefined();
  });

  it("con el segundo caído, fuera de la caja o en un firmware anterior, decide igual que sin él", () => {
    const sin = caja({ clima2: undefined });
    const caido = caja();
    caido.desviarClima2({ humedad_pct: 15, temperatura_c: 5 });
    caido.soltarClima2(true);
    const fuera = caja({ clima2: { modelo: "bme280", sitio: "exterior" } });
    const anterior = caja({ sinDesacuerdoClima: true });
    anterior.desviarClima2({ humedad_pct: 15, temperatura_c: 5 });
    for (let s = 0; s < 2 * 3600; s++) {
      const humedad = 88 + 8 * Math.sin(s / 400);
      const temperatura = 21 + 3 * Math.sin(s / 700);
      const [a, b, c, d] = [sin, caido, fuera, anterior].map((e) => {
        aire(e, humedad, temperatura, 1);
        return (["atomizador_a", "atomizador_b", "calentador"] as const).map((id) => `${e.actuadores[id].encendido}:${e.actuadores[id].motivo}`).join(" ");
      });
      expect([b, c, d], `segundo ${s}`).toEqual([a, a, a]);
    }
    expect(estadoDe(caido).desacuerdo_clima).toEqual(NULOS);
  });

  it("si el segundo se suelta deja de frenar en el acto, y a mano no se frena", () => {
    const e = caja();
    e.desviarClima2({ humedad_pct: 12 });
    hastaFrenar(e, 80, 21);
    // A mano lo pide una persona.
    e.manual.atomizador_a = "encendido";
    aire(e, 80, 21, 2);
    expect(e.actuadores.atomizador_a).toMatchObject({ encendido: true, motivo: "manual" });
    expect(e.actuadores.atomizador_b.motivo).toBe(MOTIVO_SENSORES_EN_DESACUERDO);
    e.manual.atomizador_a = "auto";
    aire(e, 80, 21, 2);
    expect(e.actuadores.atomizador_a.motivo).toBe(MOTIVO_SENSORES_EN_DESACUERDO);
    e.soltarClima2(true);
    aire(e, 80, 21, 2);
    expect(e.actuadores.atomizador_a).toMatchObject({ encendido: true, motivo: "bajo_consigna" });
  });

  it("el escenario del sensor que deriva acaba en desacuerdo y frenando la niebla", () => {
    expect(Object.keys(ESCENARIOS)).toContain("sensor-deriva");
    const e = new EstacionSimulada({ nombre: "caja1", aleatorio: () => 0.5, escenario: "sensor-deriva" });
    expect(estadoDe(e).sensores.clima_2).toMatchObject({ modelo: "sht31", sitio: "caja" });
    const motivos = new Set<string>();
    let enDesacuerdo = false;
    for (let s = 0; s < 3 * 3600; s++) {
      e.paso(1);
      motivos.add(e.actuadores.atomizador_a.motivo);
      enDesacuerdo ||= e.estado().desacuerdo_clima?.humedad.en_desacuerdo === true;
    }
    const estado = estadoDe(e);
    expect(estado.sensores.clima_2!.humedad_pct! - estado.sensores.sht45.humedad_pct!).toBeGreaterThan(DERIVA_MAXIMA_PCT - 3);
    expect(enDesacuerdo).toBe(true);
    expect(motivos).toContain(MOTIVO_SENSORES_EN_DESACUERDO);
    // Con un principal SHT31, el segundo es un BME280: no pueden compartir dirección.
    const otra = new EstacionSimulada({ nombre: "caja2", aleatorio: () => 0.5, escenario: "sensor-deriva", sensorClima: "sht31" });
    expect(estadoDe(otra).sensores.clima_2).toMatchObject({ modelo: "bme280", sitio: "caja" });
  });
});

describe("el cliente de la estación", () => {
  const base = () => {
    const e = caja();
    aire(e, 88, 21, 5);
    return structuredClone(e.estado()) as unknown as Record<string, unknown>;
  };

  it("lee el grupo, admite que falte y rechaza el que no es lo que dice el contrato", () => {
    expect(comprobarEstado(base()).desacuerdo_clima).toMatchObject({ ok: true, humedad: { en_desacuerdo: false, umbral_pct: 7.5 } });
    const sin = base();
    delete sin.desacuerdo_clima;
    expect(comprobarEstado(sin).desacuerdo_clima).toBeUndefined();
    const nulos = base();
    nulos.desacuerdo_clima = structuredClone(NULOS);
    expect(comprobarEstado(nulos).desacuerdo_clima).toEqual(NULOS);
    const mal = base();
    (mal.desacuerdo_clima as { humedad: Record<string, unknown> }).humedad.frena = "sí";
    let error: ErrorEstacion | null = null;
    try {
      comprobarEstado(mal);
    } catch (e) {
      error = e as ErrorEstacion;
    }
    expect(error?.message).toMatch(/desacuerdo_clima\.humedad\.frena/);
  });
});

describe("lo que se explica en la estación", () => {
  function frenada(): EstadoEstacion {
    const e = caja();
    e.desviarClima2({ humedad_pct: 12, temperatura_c: 5 });
    hastaFrenar(e, 80, 18);
    hastaFrenar(e, 80, 18, "calentador");
    expect(e.actuadores.atomizador_a.motivo).toBe(MOTIVO_SENSORES_EN_DESACUERDO);
    return estadoDe(e);
  }

  it("dice las dos lecturas, por qué no enciende y qué hacer", () => {
    const estado = frenada();
    const ctx = contextoDe(estado, CONSIGNAS_DE_FABRICA);
    const niebla = explicarActuador("atomizador_a", estado.actuadores.atomizador_a, ctx);
    expect(niebla.tono).toBe("alerta");
    expect(niebla.frase).toBe(
      "Frenado: los dos sensores de clima no coinciden. El principal mide 80 % y pide niebla; el segundo mide 92 % y no la pide. Uno de los dos miente y la caja no sabe cuál: mientras no coincidan solo nebuliza si los dos dicen que falta humedad. Contrasta los dos con la prueba de la sal",
    );
    const calor = explicarActuador("calentador", estado.actuadores.calentador, ctx);
    expect(calor.frase).toMatch(/El principal mide 18 °C y pide calor; el segundo mide 23 °C y no lo pide.*solo calienta si los dos dicen que hace frío/);
    expect(motivoBreve("atomizador_a", estado.actuadores.atomizador_a)).toBe("sensores en desacuerdo");
    // Sin la lectura del segundo, la frase no inventa cifras.
    const sinCifras = explicarActuador("atomizador_a", estado.actuadores.atomizador_a, { ...ctx, segundoEnCaja: undefined });
    expect(sinCifras.frase).toMatch(/El principal pide niebla y el segundo no\./);
  });

  it("«Ahora» lo dice junto a la lectura del segundo sensor", () => {
    const html = renderToStaticMarkup(createElement(MedidaClima2, { estado: frenada() }));
    expect(html).toContain("12 puntos más que el principal: en desacuerdo, la niebla solo enciende si los dos la piden");
    expect(html).toContain("5 °C más que el principal: en desacuerdo, el calor solo enciende si los dos lo piden");
    const e = caja();
    aire(e, 88, 21, 5);
    expect(renderToStaticMarkup(createElement(MedidaClima2, { estado: estadoDe(e) }))).not.toContain("en desacuerdo");
  });
});

describe("la alerta grave clima_en_desacuerdo", () => {
  const MIN = 60_000;
  let db: DatabaseSync;
  let reloj: number;
  let estacion: Estacion;
  let sim: EstacionSimulada;
  let vivo: EstadoVivo;

  beforeEach(() => {
    db = abrirBaseDeDatos(":memory:");
    reloj = Date.UTC(2026, 11, 1, 10, 0, 0);
    vi.spyOn(console, "error").mockImplementation(() => {});
    sim = caja();
    estacion = guardarEstacion(sim.info(), "10.0.0.9", "manual", db).estacion;
    vivo = { estacionId: estacion.id, estado: null, consignas: structuredClone(CONSIGNAS_DE_FABRICA), ultimaRespuesta: null, consignasLeidas: null, ultimoIntento: null, error: null, avisoGrave: null };
  });
  afterEach(() => {
    db.close();
    vi.restoreAllMocks();
  });

  const motorCon = (env: Record<string, string> = {}) => new MotorAlertas({ db, ahora: () => reloj, env, config: { agruparMs: 0 } });
  /** Pasan `cuantos` minutos de caja simulada en ese aire: cada uno se guarda la lectura y el motor da una vuelta. */
  async function minutos(motor: MotorAlertas, cuantos: number, humedad = 80, temperatura = 21) {
    for (let i = 0; i < cuantos; i++) {
      aire(sim, humedad, temperatura, 60);
      reloj += MIN;
      const estado = estadoDe(sim);
      guardarLectura(estacion.id, estado, null, reloj / 1000, null, db);
      vivo.estado = estado;
      vivo.ultimaRespuesta = reloj;
      vivo.ultimoIntento = reloj;
      motor.evaluar([{ estacion, vivo, conexion: conexionDe(vivo, reloj) }], reloj);
      await motor.despachar(reloj);
    }
  }
  const delContraste = () => alertasActivas(estacion.id, db).filter((a) => a.regla === "clima_discrepa" || a.regla === "clima_en_desacuerdo");
  const reglas = () => delContraste().map((a) => `${a.regla}:${a.clave}:${a.gravedad}`);

  it("es grave, dice las dos lecturas y lo que se frena, y sustituye al aviso", async () => {
    const motor = motorCon();
    await minutos(motor, 20);
    expect(reglas()).toEqual([]);
    // El segundo pasa a leer 12 puntos más: a los diez minutos la placa lo da por sostenido y frena.
    sim.desviarClima2({ humedad_pct: 12 });
    await minutos(motor, 9);
    expect(reglas()).toEqual([]);
    await minutos(motor, 3);
    expect(reglas()).toEqual(["clima_en_desacuerdo:humedad:grave"]);
    const alerta = delContraste()[0];
    expect(alerta.titulo).toBe("sensores en desacuerdo en la humedad: la niebla solo enciende si los dos la piden");
    expect(alerta.mensaje).toMatch(/principal \(SHT45\) y el segundo \(SHT31\) no coinciden en la humedad: 80 % el principal y 92 % el segundo, 12 puntos de diferencia, más de los 4,5 que admiten los dos juntos/);
    expect(alerta.mensaje).toMatch(/Ahora mismo está frenando la niebla \(Atomizador A, Atomizador B\): el principal la pide y el segundo no/);
    expect(alerta.mensaje).toMatch(/Contrasta los dos con la prueba de la sal/);
    // No es de las que se pueden callar en una caja.
    expect(esReglaCallable("clima_en_desacuerdo")).toBe(false);
    // Sigue activa con la ventana de la web llena, y se resuelve cuando vuelven a coincidir.
    await minutos(motor, 40);
    expect(reglas()).toEqual(["clima_en_desacuerdo:humedad:grave"]);
    sim.desviarClima2({ humedad_pct: 1 });
    await minutos(motor, 45);
    expect(reglas()).toEqual([]);
  });

  it("con la regla apagada no hay alerta, y con el segundo caído no hay veredicto", async () => {
    sim.desviarClima2({ temperatura_c: 5 });
    await minutos(motorCon({ SETOPS_ALERTA_CONTRASTE_MIN: "no" }), 40, 88, 18);
    expect(reglas()).toEqual([]);
    const motor = motorCon();
    await minutos(motor, 15, 88, 18);
    expect(reglas()).toEqual(["clima_en_desacuerdo:temperatura:grave"]);
    expect(delContraste()[0].mensaje).toMatch(/18 °C el principal y 23 °C el segundo.*Ahora mismo está frenando el calor \(Calentador\): el principal lo pide y el segundo no/);
    // Suelto: ni se resuelve ni salta nada más por la comparación (su fallo es otra regla).
    sim.soltarClima2(true);
    await minutos(motor, 5, 88, 18);
    expect(reglas()).toEqual(["clima_en_desacuerdo:temperatura:grave"]);
  });
});
