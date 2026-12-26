// Humedad del suelo con sondas capacitivas (docs/api.md, capacidad `suelo`, firmware 0.36.0). Solo
// informan: la validación copiada del firmware, el cliente y el simulador, la tierra que se seca, los
// fallos que no tocan el control, el asistente de calibración, lo que la web guarda y enseña, la
// alerta de suelo seco, y su pin en la composición y en el cableado.

import type { DatabaseSync } from "node:sqlite";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SeccionSuelo } from "@/app/componentes/seccion-suelo";
import { MedidaSuelo } from "@/app/componentes/tarjeta-estado";
import { calibrarSondaSuelo, type EstadoAccionSuelo } from "@/app/estaciones/[id]/acciones";
import { MotorAlertas, alertasActivas, configuracionAlertas } from "@/lib/alertas";
import { esReglaCallable } from "@/lib/alertas-calladas";
import { ClienteEstacion, ErrorEstacion, comprobarEstado, comprobarPlaca } from "@/lib/api-estacion/cliente";
import { IDS_PROHIBIDOS, MOTIVO_ADC1 } from "@/lib/api-estacion/composicion";
import { CONSIGNAS_DE_FABRICA } from "@/lib/api-estacion/consignas";
import { combinarCalibraciones, humedadSuelo, lecturaImposible, type CalibracionesSuelo } from "@/lib/api-estacion/suelo";
import { CAPACIDADES, IDS_SENSOR_PLACA, humedadSueloMedida, nombreOrigenFallo, type EstadoEstacion } from "@/lib/api-estacion/tipos";
import { detalleEstacion } from "@/lib/api-v1";
import { leerConfigurador, parametrosDe, validarConfiguracion } from "@/lib/cableado/configurador";
import { configuracionDe, esquemaDe } from "@/lib/cableado/datos";
import { materialesDe } from "@/lib/cableado/materiales";
import { pasosDe } from "@/lib/cableado/pasos";
import { esquemaSvgDe } from "@/lib/cableado/svg";
import { abrirBaseDeDatos } from "@/lib/db";
import { guardarEstacion, type Estacion } from "@/lib/estaciones";
import { listarEventos } from "@/lib/eventos";
import { HORA_S, agregarHoras, guardarLectura, leerAgregadosHora } from "@/lib/historico";
import { filasSensores } from "@/lib/placas";
import { conexionDe, type EstadoVivo } from "@/lib/recolector";
import { leerSalud } from "@/lib/salud";
import { EstacionSimulada, arrancarSimulador, type OpcionesSimulador, type SimuladorEnMarcha } from "../simulador/estacion-simulada";

const compartida = vi.hoisted(() => ({ db: null as DatabaseSync | null }));
vi.mock("@/lib/db", async (original) => ({
  ...(await original<typeof import("@/lib/db")>()),
  db: () => compartida.db!,
}));
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));

const ZONA = "Europe/Madrid";
const AHORA = Date.UTC(2026, 11, 7, 11, 0, 0);
const CLAVE = "clave-de-pruebas";
const PUNTOS = { seco_mv: 2750, mojado_mv: 1300 };
const SIN_ACTIVIDAD = { atomizador_a: 0, atomizador_b: 0, ventilador: 0, calentador: 0 };

function caja(opciones: Partial<OpcionesSimulador> = {}): EstacionSimulada {
  const e = new EstacionSimulada({ nombre: "caja1", aleatorio: () => 0.5, sondasSuelo: { suelo_1: 34, suelo_2: 35 }, ...opciones });
  pasos(e, 60);
  return e;
}
function pasos(e: EstacionSimulada, segundos: number) {
  for (let s = 0; s < segundos; s++) e.paso(1);
}
const estadoDe = (e: EstacionSimulada) => comprobarEstado(structuredClone(e.estado()));
const pct = (e: EstacionSimulada) => humedadSueloMedida(estadoDe(e), "suelo_1");

describe("calibración: la misma cuenta y los mismos motivos que el firmware", () => {
  it("el porcentaje sale de los dos puntos, sin pasarse de 0 ni de 100", () => {
    expect(humedadSuelo(2750, PUNTOS)).toBe(0);
    expect(humedadSuelo(1300, PUNTOS)).toBe(100);
    expect(humedadSuelo(2025, PUNTOS)).toBe(50);
    expect(Object.is(humedadSuelo(2900, PUNTOS), 0)).toBe(true);
    expect(humedadSuelo(1200, PUNTOS)).toBe(100);
  });

  it("lejos de los dos puntos (más de un 25 % de su separación) la lectura es imposible", () => {
    // 1450 mV de separación: 362 de margen.
    expect([lecturaImposible(938, PUNTOS), lecturaImposible(937, PUNTOS)]).toEqual([false, true]);
    const alta = { seco_mv: 2400, mojado_mv: 1400 };
    expect([lecturaImposible(2650, alta), lecturaImposible(2651, alta)]).toEqual([false, true]);
    expect(lecturaImposible(2999, null)).toBe(false);
  });

  it("combina por sonda, todo o nada", () => {
    const antes: CalibracionesSuelo = { suelo_1: PUNTOS, suelo_2: null };
    expect(combinarCalibraciones(antes, { suelo_2: { seco_mv: 2600, mojado_mv: 1200 } })).toEqual({
      ok: true,
      calibraciones: { suelo_1: PUNTOS, suelo_2: { seco_mv: 2600, mojado_mv: 1200 } },
    });
    expect(combinarCalibraciones(antes, { suelo_1: null })).toEqual({ ok: true, calibraciones: { suelo_1: null, suelo_2: null } });
    const campos = (cuerpo: unknown) => {
      const r = combinarCalibraciones(antes, cuerpo);
      return r.ok ? [] : r.detalles.map((d) => d.campo);
    };
    expect(campos({})).toEqual(["suelo_1"]);
    expect(campos({ sustrato: PUNTOS })).toEqual(["sustrato"]);
    expect(campos({ suelo_1: 5 })).toEqual(["suelo_1"]);
    expect(campos({ suelo_1: { seco_mv: 2500 } })).toEqual(["suelo_1.mojado_mv"]);
    expect(campos({ suelo_1: { seco_mv: 3001, mojado_mv: 299 } })).toEqual(["suelo_1.seco_mv", "suelo_1.mojado_mv"]);
    expect(campos({ suelo_1: { seco_mv: 2500.5, mojado_mv: 1200 } })).toEqual(["suelo_1.seco_mv"]);
    expect(campos({ suelo_1: { seco_mv: 2500, mojado_mv: 2201 } })).toEqual(["suelo_1"]);
    expect(campos({ suelo_1: { seco_mv: 1300, mojado_mv: 2750 } })).toEqual(["suelo_1"]);
  });
});

describe("cliente contra el simulador: /api/calibracion/suelo", () => {
  let sim: SimuladorEnMarcha;
  let cliente: ClienteEstacion;
  const arrancar = async (opciones: Partial<OpcionesSimulador> = {}) => {
    sim = await arrancarSimulador({ nombre: "caja1", host: "127.0.0.1", reloj: false, aleatorio: () => 0.5, claveOta: CLAVE, sondasSuelo: { suelo_1: 34 }, sueloSinCalibrar: true, ...opciones });
    cliente = new ClienteEstacion(`127.0.0.1:${sim.puerto}`);
    pasos(sim.estacion, 10);
  };
  afterEach(() => sim.parar());

  it("sin calibrar está bien pero sin porcentaje; calibrada, lo da", async () => {
    await arrancar();
    expect((await cliente.info()).capacidades).toContain(CAPACIDADES.suelo);
    expect(await cliente.calibracionesSuelo()).toEqual({ suelo_1: null, suelo_2: null });
    expect((await cliente.estado()).sensores.suelo_1).toMatchObject({ ok: true, humedad_pct: null, calibrada: false, lectura_mv: 1735 });
    expect(await cliente.calibrarSuelo({ suelo_1: PUNTOS }, CLAVE)).toEqual({ suelo_1: PUNTOS, suelo_2: null });
    expect((await cliente.estado()).sensores.suelo_1).toMatchObject({ ok: true, humedad_pct: 70, calibrada: true });
    // Reiniciar no la olvida.
    sim.estacion.reiniciar("software");
    expect(await cliente.calibracionesSuelo()).toEqual({ suelo_1: PUNTOS, suelo_2: null });
  });

  it("pide siempre la contraseña y rechaza lo que no vale sin cambiar nada", async () => {
    await arrancar();
    const codigo = (p: Promise<unknown>) => p.then(() => "ok", (e: ErrorEstacion) => `${e.estadoHttp} ${e.codigo}`);
    expect(await codigo(cliente.calibrarSuelo({ suelo_1: PUNTOS }, "otra-clave-mala"))).toBe("401 no_autorizado");
    expect(await codigo(cliente.calibrarSuelo({ suelo_1: { seco_mv: 2000, mojado_mv: 1900 } }, CLAVE))).toBe("422 calibracion_invalida");
    expect(await codigo(cliente.calibrarSuelo({ suelo_2: PUNTOS }, CLAVE))).toBe("409 no_instalado");
    sim.estacion.falloAlGuardarSuelo = true;
    expect(await codigo(cliente.calibrarSuelo({ suelo_1: PUNTOS }, CLAVE))).toBe("500 error_interno");
    expect(await cliente.calibracionesSuelo()).toEqual({ suelo_1: null, suelo_2: null });
  });

  it("sin contraseña en la estación no se puede; con un firmware anterior la ruta no existe", async () => {
    await arrancar({ claveOta: undefined });
    await expect(cliente.calibrarSuelo({ suelo_1: PUNTOS }, CLAVE)).rejects.toMatchObject({ codigo: "calibracion_protegida" });
    await sim.parar();
    await arrancar({ sinSuelo: true });
    expect((await cliente.info()).capacidades).not.toContain(CAPACIDADES.suelo);
    await expect(cliente.calibracionesSuelo()).rejects.toMatchObject({ estadoHttp: 404 });
    expect((await cliente.estado()).sensores).not.toHaveProperty("suelo_1");
  });

  it("su pin se declara y se quita en la composición; solo valen los del ADC1", async () => {
    await arrancar();
    expect((await cliente.composicion()).sensores).toMatchObject({ suelo_1: { pin: 34 }, suelo_2: { pin: null } });
    const detalle = await cliente.cambiarComposicion({ sensores: { suelo_2: { pin: 25 } } }, CLAVE).catch((e: ErrorEstacion) => e.detalles);
    expect(detalle).toContainEqual({ campo: "sensores.suelo_2.pin", motivo: MOTIVO_ADC1 });
    await expect(cliente.cambiarComposicion({ sensores: { suelo_2: { pin: 34 } } }, CLAVE)).rejects.toMatchObject({ codigo: "composicion_invalida" });
    // Un pin de solo entrada sigue sin valer para el flotador.
    await expect(cliente.cambiarComposicion({ sensores: { deposito: { pin: 35 } } }, CLAVE)).rejects.toMatchObject({ codigo: "composicion_invalida" });
    await cliente.cambiarComposicion({ sensores: { suelo_1: { pin: null }, suelo_2: { pin: 36 } } }, CLAVE);
    sim.estacion.reiniciar("software");
    pasos(sim.estacion, 5);
    const { sensores } = await cliente.estado();
    expect(sensores).not.toHaveProperty("suelo_1");
    expect(sensores.suelo_2).toMatchObject({ ok: true });
  });
});

describe("la tierra simulada y los fallos", () => {
  it("se seca con el tiempo, más deprisa con calor y con luz, y regarla la moja", () => {
    const trasUnDia = (temperatura: number, luz: number) => {
      const { suelo } = caja();
      const antes = suelo.sondas.suelo_1.agua_pct;
      suelo.secar(86_400, temperatura, luz);
      return antes - suelo.sondas.suelo_1.agua_pct;
    };
    expect(trasUnDia(20, 0)).toBeCloseTo(10, 5);
    expect(trasUnDia(30, 0)).toBeCloseTo(20, 5);
    expect(trasUnDia(20, 100)).toBeCloseTo(30, 5);
    const e = caja();
    const antes = pct(e)!;
    pasos(e, 6 * 3600);
    expect(pct(e)!).toBeLessThan(antes);
    e.suelo.regar();
    expect(pct(e)).toBe(90);
  });

  it("suelta o en corto sale como fallo de esa sonda, y el control y las salidas siguen igual", () => {
    const bien = caja();
    const mal = caja();
    mal.suelo.averiar("suelo_1", "sin_respuesta");
    mal.suelo.averiar("suelo_2", "fuera_de_rango");
    for (let s = 0; s < 600; s++) {
      bien.paso(1);
      mal.paso(1);
      expect(mal.estado().actuadores).toEqual(bien.estado().actuadores);
    }
    const estado = estadoDe(mal);
    expect(estado.control).toEqual(estadoDe(bien).control);
    expect(estado.fallos.map((f) => [f.sensor, f.codigo])).toEqual([
      ["suelo_1", "sin_respuesta"],
      ["suelo_2", "fuera_de_rango"],
    ]);
    // Nunca el último valor bueno.
    expect(estado.sensores.suelo_1).toMatchObject({ ok: false, humedad_pct: null, lectura_mv: 0 });
    expect(nombreOrigenFallo("suelo_1")).toBe("Sonda de humedad del suelo 1");
    const placa = comprobarPlaca(structuredClone(mal.placa()));
    expect(placa.sensores.suelo_1).toMatchObject({ detectado: false, conexion: "analogica", pin: 34, serie: null });
    expect(placa.sensores.suelo_1!.fallos).toBeGreaterThan(100);
    mal.suelo.averiar("suelo_1", null);
    mal.suelo.averiar("suelo_2", null);
    mal.paso(1);
    expect(estadoDe(mal).fallos).toEqual([]);
    expect(pct(mal)).not.toBeNull();
  });

  it("con la calibración de otra sonda la lectura queda fuera de rango, no un porcentaje falso", () => {
    const e = caja();
    e.calibrarSuelo({ suelo_1: { seco_mv: 1200, mojado_mv: 800 }, suelo_2: PUNTOS });
    expect(estadoDe(e).fallos).toMatchObject([{ sensor: "suelo_1", codigo: "fuera_de_rango" }]);
    expect(pct(e)).toBeNull();
  });

  it("sin sondas, o con un firmware anterior, no sale en ningún sitio", () => {
    for (const opciones of [{ sondasSuelo: undefined }, { sinSuelo: true }, { sinBh1750: true }]) {
      const e = caja(opciones);
      const estado = estadoDe(e);
      expect(Object.keys(estado.sensores).filter((k) => k.startsWith("suelo"))).toEqual([]);
      const placa = comprobarPlaca(structuredClone(e.placa()));
      expect(Object.keys(placa.sensores)).toEqual([...IDS_SENSOR_PLACA]);
      expect(renderToStaticMarkup(createElement(MedidaSuelo, { estado }))).toBe("");
    }
    expect(IDS_PROHIBIDOS).toEqual(expect.arrayContaining(["suelo_1", "suelo_2"]));
  });

  it("el cliente rechaza una medida que no es un número", () => {
    const malo = structuredClone(caja().estado()) as unknown as { sensores: { suelo_1: Record<string, unknown> } };
    malo.sensores.suelo_1.humedad_pct = "mucha";
    expect(() => comprobarEstado(malo)).toThrow(ErrorEstacion);
  });
});

describe("se guarda y se enseña solo donde la hay", () => {
  let db: DatabaseSync;
  let con: Estacion;
  beforeEach(() => {
    db = abrirBaseDeDatos(":memory:");
    con = guardarEstacion(caja().info(), "10.0.0.1", "manual", db).estacion;
  });
  afterEach(() => db.close());

  it("por minutos y resumida por horas; con la sonda en fallo, un hueco", () => {
    const hora = Math.floor(AHORA / 1000);
    [40, 44, null, 48].forEach((v, i) => {
      const e = structuredClone(caja({ sondasSuelo: { suelo_1: 34 } }).estado()) as EstadoEstacion;
      e.sensores.suelo_1 = { ...e.sensores.suelo_1!, ok: v !== null, humedad_pct: v };
      guardarLectura(con.id, e, CONSIGNAS_DE_FABRICA, hora + i * 60, SIN_ACTIVIDAD, db);
    });
    agregarHoras(con.id, hora, hora + HORA_S, hora + HORA_S, db);
    expect(leerAgregadosHora(con.id, 0, hora + HORA_S, db)[0]).toMatchObject({
      suelo_1_pct_media: 44,
      suelo_1_pct_min: 40,
      suelo_1_pct_max: 48,
      suelo_1_pct_n: 3,
      suelo_2_pct_media: null,
      suelo_2_pct_n: 0,
    });
    // La salud cuenta el hueco de la que lleva, y no saca la otra.
    const { sensores } = leerSalud(con.id, { ahora_s: hora + 240, db });
    expect(sensores.at(-1)).toMatchObject({ id: "suelo_1", lecturas: 4, validas: 3 });
  });

  it("en /api/v1 va en su grupo, y `null` la que no lleva", () => {
    const e = caja({ sondasSuelo: { suelo_1: 34 } });
    const vivo = { vivo: () => ({ estado: e.estado() }) as unknown as EstadoVivo };
    const detalle = detalleEstacion(con.id, vivo, AHORA, db, ZONA)!;
    expect(detalle.suelo_1).toEqual({ ok: true, calibrada: true, humedad_pct: 70 });
    expect(detalle.suelo_2).toBeNull();
  });

  it("la tarjeta de «Ahora» y la fila de la placa: midiendo, sin calibrar y en fallo", () => {
    const pintar = (e: EstacionSimulada) => renderToStaticMarkup(createElement(MedidaSuelo, { estado: estadoDe(e) }));
    expect(pintar(caja())).toMatch(/Humedad del suelo.*Humedad del suelo 2/s);
    expect(pintar(caja({ sueloSinCalibrar: true }))).toContain("sonda sin calibrar");
    const e = caja();
    e.suelo.averiar("suelo_1", "sin_respuesta");
    pasos(e, 1);
    expect(pintar(e)).toContain("sonda sin lectura");
    const placa = comprobarPlaca(structuredClone(e.placa()));
    const filas = filasSensores(placa, { estado: estadoDe(e), ultimaRespuesta: 0 }, true).slice(-2);
    expect(filas).toMatchObject([
      { id: "suelo_1", conexion: "GPIO 34 (analógica)", responde: false },
      { id: "suelo_2", conexion: "GPIO 35 (analógica)", responde: true },
    ]);
  });
});

describe("asistente de calibración", () => {
  let sim: SimuladorEnMarcha;
  let estacion: Estacion;
  beforeEach(async () => {
    compartida.db = abrirBaseDeDatos(":memory:");
    sim = await arrancarSimulador({ nombre: "caja1", host: "127.0.0.1", reloj: false, aleatorio: () => 0.5, claveOta: CLAVE, sondasSuelo: { suelo_1: 34 }, sueloSinCalibrar: true });
    pasos(sim.estacion, 10);
    estacion = guardarEstacion(sim.estacion.info(), `127.0.0.1:${sim.puerto}`, "manual", compartida.db).estacion;
  });
  afterEach(async () => {
    await sim.parar();
    compartida.db!.close();
    compartida.db = null;
  });

  function paso(cual: string, previo: EstadoAccionSuelo | null, extra: Record<string, string> = {}) {
    const datos = new FormData();
    datos.set("estacion_id", String(estacion.id));
    datos.set("sonda", "suelo_1");
    if (previo?.seco_mv) datos.set("seco_mv", String(previo.seco_mv));
    if (previo?.mojado_mv) datos.set("mojado_mv", String(previo.mojado_mv));
    datos.set("paso", cual);
    for (const [k, v] of Object.entries(extra)) datos.set(k, v);
    return calibrarSondaSuelo(previo, datos);
  }

  it("al aire, en agua y guardar: hasta el final no toca la placa, y queda anotado sin la contraseña", async () => {
    sim.estacion.suelo.poner("aire");
    const seco = await paso("seco", null);
    expect(seco).toMatchObject({ ok: true, seco_mv: 2750, mojado_mv: null });
    // Sin meterla en el agua no deja seguir.
    const igual = await paso("mojado", seco);
    expect(igual).toMatchObject({ ok: false, seco_mv: 2750, mojado_mv: null });
    expect(igual.mensaje).toContain("casi lo mismo que al aire");
    sim.estacion.suelo.poner("agua");
    const mojado = await paso("mojado", seco);
    expect(mojado).toMatchObject({ ok: true, seco_mv: 2750, mojado_mv: 1300 });
    expect(sim.estacion.suelo.calibraciones.suelo_1).toBeNull();

    expect(await paso("guardar", mojado)).toMatchObject({ ok: false, seco_mv: 2750, mojado_mv: 1300 });
    const mala = await paso("guardar", mojado, { clave: "otra-clave-mala" });
    expect(mala).toMatchObject({ ok: false, mojado_mv: 1300 });
    expect(mala.mensaje).not.toContain("otra-clave-mala");
    expect(sim.estacion.suelo.calibraciones.suelo_1).toBeNull();

    const hecha = await paso("guardar", mojado, { clave: CLAVE });
    expect(hecha).toMatchObject({ ok: true, seco_mv: null, mojado_mv: null });
    expect(sim.estacion.suelo.calibraciones.suelo_1).toEqual(PUNTOS);
    const evento = listarEventos(estacion.id, {}, compartida.db!).eventos.find((e) => e.tipo === "calibracion_suelo")!;
    expect(evento.mensaje).toContain("2750 mV al aire y 1300 mV en agua");
    expect(JSON.stringify(evento)).not.toContain(CLAVE);
  });

  it("con la sonda suelta no toma el punto, y se puede empezar de nuevo", async () => {
    sim.estacion.suelo.averiar("suelo_1", "sin_respuesta");
    pasos(sim.estacion, 1);
    expect((await paso("seco", null)).mensaje).toContain("revisa su cable");
    expect(await paso("empezar", { ok: true, mensaje: "", seco_mv: 2750, mojado_mv: 1300, marca: 1 })).toMatchObject({ ok: true, seco_mv: null, mojado_mv: null });
  });

  it("la sección enseña cada sonda y su asistente en el primer paso", () => {
    const html = renderToStaticMarkup(createElement(SeccionSuelo, { estacionId: estacion.id, estado: estadoDe(sim.estacion), guardada: false }));
    expect(html).toMatch(/data-calibrar-suelo="suelo_1" data-paso="seco"/);
    expect(html).toContain("sin calibrar (1735");
    expect(html).not.toContain("suelo_2");
  });
});

describe("alerta de suelo seco", () => {
  const MIN = 60_000;
  let db: DatabaseSync;
  let estacion: Estacion;
  let reloj: number;
  beforeEach(() => {
    db = abrirBaseDeDatos(":memory:");
    estacion = guardarEstacion(caja().info(), "10.0.0.9", "manual", db).estacion;
    reloj = AHORA;
    vi.spyOn(console, "error").mockImplementation(() => {});
  });
  afterEach(() => {
    db.close();
    vi.restoreAllMocks();
  });
  function durante(motor: MotorAlertas, min: number, sim: EstacionSimulada, cambios: Partial<EstadoEstacion> = {}) {
    for (let t = 0; t < min * MIN; t += 30_000) {
      reloj += 30_000;
      const estado = { ...(sim.estado() as EstadoEstacion), ...cambios };
      estado.control = { humedad_pct: CONSIGNAS_DE_FABRICA.humedad.objetivo_pct, temperatura_c: CONSIGNAS_DE_FABRICA.temperatura.objetivo_c, co2_ppm: 600 };
      const vivo = {
        estacionId: estacion.id,
        estado,
        consignas: structuredClone(CONSIGNAS_DE_FABRICA),
        ultimaRespuesta: reloj,
        consignasLeidas: reloj,
        ultimoIntento: reloj,
        error: null,
        avisoGrave: null,
      } as EstadoVivo;
      motor.evaluar([{ estacion, vivo, conexion: conexionDe(vivo, reloj) }], reloj);
    }
  }
  const motorCon = (env: Record<string, string> = {}) => new MotorAlertas({ db, ahora: () => reloj, env });
  const reglas = () => alertasActivas(estacion.id, db).map((a) => (a.clave ? `${a.regla}:${a.clave}` : a.regla)).sort();
  const conAgua = (e: EstacionSimulada, agua: number) => {
    e.suelo.sondas.suelo_1.agua_pct = agua;
    e.suelo.revisar(e.uptime_s);
  };

  it("salta a los 30 min por debajo del 30 % y se resuelve al regar, con 3 puntos de margen", () => {
    const motor = motorCon();
    const e = caja();
    durante(motor, 40, e);
    expect(reglas()).toEqual([]);
    conAgua(e, 25);
    durante(motor, 29, e);
    expect(reglas()).toEqual([]);
    durante(motor, 3, e);
    expect(reglas()).toEqual(["suelo_seco:suelo_1"]);
    expect(alertasActivas(estacion.id, db)[0]).toMatchObject({ gravedad: "aviso", titulo: "suelo seco de la sonda 1: toca regar" });
    expect(alertasActivas(estacion.id, db)[0].mensaje).toContain("25 %, por debajo del 30 %: riega a mano");
    conAgua(e, 32);
    durante(motor, 5, e);
    expect(reglas()).toEqual(["suelo_seco:suelo_1"]);
    conAgua(e, 60);
    durante(motor, 1, e);
    expect(reglas()).toEqual([]);
  });

  it("con la sonda en fallo avisa de la sonda, sin dar el suelo por regado; fuera de servicio o sin sonda se resuelve", () => {
    const motor = motorCon();
    const e = caja();
    conAgua(e, 25);
    durante(motor, 32, e);
    e.suelo.averiar("suelo_1", "sin_respuesta");
    pasos(e, 360);
    durante(motor, 1, e);
    expect(reglas()).toEqual(["fallo_sensor:suelo_1", "suelo_seco:suelo_1"]);
    expect(alertasActivas(estacion.id, db).find((a) => a.regla === "fallo_sensor")).toMatchObject({
      gravedad: "aviso",
      titulo: "fallo de la sonda de humedad del suelo 1",
    });
    durante(motor, 1, caja({ sondasSuelo: undefined }));
    expect(reglas()).toEqual([]);
    e.suelo.averiar("suelo_1", null);
    e.paso(1);
    durante(motor, 32, e);
    expect(reglas()).toEqual(["suelo_seco:suelo_1"]);
    durante(motor, 1, e, { fuera_de_servicio: true });
    expect(reglas()).toEqual([]);
  });

  it("una sonda suelta con el suelo húmedo no es suelo seco; umbral y espera son configurables y la regla se puede callar", () => {
    const e = caja();
    e.suelo.averiar("suelo_1", "sin_respuesta");
    pasos(e, 1);
    durante(motorCon({ SETOPS_ALERTA_SENSOR_MIN: "no" }), 60, e);
    expect(reglas()).toEqual([]);
    expect(configuracionAlertas({ SETOPS_ALERTA_SUELO_PCT: "45", SETOPS_ALERTA_SUELO_MIN: "5" }).config).toMatchObject({ sueloPct: 45, sueloMs: 5 * MIN });
    const seca = caja();
    conAgua(seca, 10);
    durante(motorCon({ SETOPS_ALERTA_SUELO_MIN: "no" }), 60, seca);
    expect(reglas()).toEqual([]);
    expect(esReglaCallable("suelo_seco")).toBe(true);
  });
});

describe("cableado", () => {
  const con = (s: string) => leerConfigurador(Object.fromEntries(new URLSearchParams(s)));
  const base = parametrosDe(configuracionDe("base"));

  it("`s1` y `s2` ponen las sondas con su pin, su resistencia de 1 MΩ, su paso y su dibujo", () => {
    const { configuracion } = con(`${base}&s1=34&s2=35`);
    expect(configuracion.suelo).toEqual({ suelo_1: 34, suelo_2: 35 });
    expect(validarConfiguracion(configuracion)).toEqual([]);
    expect(parametrosDe(configuracion).get("s2")).toBe("35");
    const esquema = esquemaDe(configuracion);
    const cable = (de: string, a: string) => esquema.conexiones.some((c) => c.de === de && c.a === a);
    expect(cable("esp32.suelo_1", "suelo_1.aout")).toBe(true);
    expect(cable("esp32.gnd_suelo_2", "resistencia_suelo_2.r2")).toBe(true);
    // Nunca a 5 V.
    expect(esquema.conexiones.filter((c) => c.a.startsWith("suelo_") && c.a.endsWith(".vcc")).map((c) => c.red)).toEqual(["3v3", "3v3"]);
    expect(materialesDe(configuracion).lineas.find((m) => m.clave === "resistencia-1m")?.cantidad).toBe(2);
    expect(pasosDe(configuracion).find((p) => p.id === "suelo")?.cables).toHaveLength(10);
    expect(esquemaSvgDe(esquema, { id: "x", titulo: "Caja", rotulo: "Caja", descripcion: "" })).toContain("GPIO 34 (ADC1)");
  });

  it("un pin que no es del ADC1, o el de otra cosa, no vale; sin ellas no cambia nada", () => {
    expect(validarConfiguracion(con(`${base}&s1=13`).configuracion)).toMatchObject([{ campo: "s1" }]);
    expect(validarConfiguracion(con(`${base}&s1=34&s2=34`).configuracion).length).toBeGreaterThan(0);
    const sin = con(String(base)).configuracion;
    expect(sin.suelo).toBeUndefined();
    expect(pasosDe(sin).some((p) => p.id === "suelo")).toBe(false);
  });
});
