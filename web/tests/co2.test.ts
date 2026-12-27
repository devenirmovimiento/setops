// El CO₂ para plantas (docs/api.md, capacidad `co2`, firmware 0.41.0) en la web y en el simulador: los
// límites copiados del firmware, cada corte en la caja simulada, el aviso que hay que aceptar, quitar el
// bloqueo, la alerta de 2000 ppm que no se puede callar, lo que ven la API y Home Assistant y el cableado.

import type { DatabaseSync } from "node:sqlite";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { FormularioCo2 } from "@/app/componentes/formulario-co2";
import { SeccionCo2 } from "@/app/componentes/seccion-co2";
import { cambiarConsignas, desbloquearCo2, probarSalida } from "@/app/estaciones/[id]/acciones";
import { aplicarConsignas } from "@/lib/acciones-caja";
import { MotorAlertas, alertasActivas } from "@/lib/alertas";
import { esReglaCallable } from "@/lib/alertas-calladas";
import { ClienteEstacion, comprobarEstado, type ErrorEstacion } from "@/lib/api-estacion/cliente";
import { CO2_DE_FABRICA, CO2_PULSOS_SIN_SUBIDA, CO2_TECHO_PPM, MENSAJE_FALTA_ACEPTAR_CO2, litrosCo2 } from "@/lib/api-estacion/co2";
import { combinarModelo, validarModelo } from "@/lib/api-estacion/composicion";
import { cambioParaCaja, combinarYValidar, minimoCo2 } from "@/lib/api-estacion/consignas";
import { combinarFunciones } from "@/lib/api-estacion/funciones";
import { horaDeLaWeb } from "@/lib/api-estacion/hora";
import { validarPrueba } from "@/lib/api-estacion/prueba";
import { FUNCIONES_BASICAS, FUNCIONES_CON_CAPACIDAD, type EstadoEstacion, type ParamCo2 } from "@/lib/api-estacion/tipos";
import { detalleEstacion } from "@/lib/api-v1";
import { aplicarAccion, leerConfigurador, parametrosDe, validarConfiguracion } from "@/lib/cableado/configurador";
import { configuracionDe } from "@/lib/cableado/datos";
import { materialesDe } from "@/lib/cableado/materiales";
import { posponerAlerta } from "@/lib/centro-alertas";
import { montaCo2 } from "@/lib/composicion-formulario";
import { camposDe, valoresDesde } from "@/lib/consignas-formulario";
import { abrirBaseDeDatos } from "@/lib/db";
import { esquemaDeEstado } from "@/lib/esquema-caja";
import { guardarEstacion, type Estacion } from "@/lib/estaciones";
import { listarEventos } from "@/lib/eventos";
import { contextoDe, explicarActuador, motivoBreve } from "@/lib/explicacion";
import { leerGrupoFunciones, valoresFuncionesDe, type ValoresCo2 } from "@/lib/funciones-formulario";
import { gruposDeEntidades } from "@/lib/home-assistant";
import { equiposDeEstaciones } from "@/lib/integraciones";
import { impedimentoPrueba, opcionesSalida } from "@/lib/menu-salida";
import { PERFILES_PREDEFINIDOS } from "@/lib/perfiles";
import { conexionDe, type EstadoVivo } from "@/lib/recolector";
import { COMPOSICION_DE_CO2 } from "../simulador/co2";
import { EstacionSimulada, arrancarSimulador, type OpcionesSimulador, type SimuladorEnMarcha } from "../simulador/estacion-simulada";

const compartida = vi.hoisted(() => ({ db: null as DatabaseSync | null }));
vi.mock("@/lib/db", async (original) => ({
  ...(await original<typeof import("@/lib/db")>()),
  db: () => compartida.db!,
}));
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));

const ZONA = "Europe/Madrid";
/** Las 12:00 en Madrid: con la luz de las cajas de prueba, encendida. */
const AHORA = Date.UTC(2026, 11, 7, 11, 0, 0);
const CLAVE = "clave-de-pruebas";
const ID = "valvula_co2";
const MINIMO = 900;
const FUNCIONES = [...FUNCIONES_BASICAS, ...FUNCIONES_CON_CAPACIDAD];
const CON_CO2 = { salidasExtra: COMPOSICION_DE_CO2.map((s) => ({ ...s, funcion: s.funcion as "luz" | "co2" })) };

const actuadores = (e: EstacionSimulada) => (e.estado() as EstadoEstacion).actuadores;
const estadoDe = (e: EstacionSimulada) => comprobarEstado(structuredClone(e.estado()));
const valvula = (e: EstacionSimulada) => estadoDe(e).actuadores[ID];
const co2De = (e: EstacionSimulada) => estadoDe(e).co2!;
const fallos = (e: EstacionSimulada) => estadoDe(e).fallos.map((f) => `${f.sensor}:${f.codigo}`);

/** Pasa `segundos` con la caja clavada en ese CO₂ (o a su aire, con `null`). Devuelve los que ha estado abierta la válvula. */
function aire(e: EstacionSimulada, ppm: number | null, segundos: number): number {
  let abierta = 0;
  let racha = 0;
  for (let s = 0; s < segundos; s++) {
    if (ppm !== null) e.co2_ppm = ppm;
    const antes_ppm = e.co2_ppm;
    e.paso(1);
    if (ppm !== null) e.co2_ppm = ppm;
    const a = actuadores(e);
    racha = a[ID]?.encendido ? racha + 1 : 0;
    if (racha === 0) continue;
    abierta++;
    // Lo que no puede pasar nunca, en todos los segundos de todas las pruebas.
    expect(racha).toBeLessThanOrEqual(10);
    expect(antes_ppm).toBeLessThan(CO2_TECHO_PPM + 200);
    expect(a.ventilador.encendido).toBe(false);
  }
  return abierta;
}

/** Una caja con luz, válvula y CO₂ mínimo, en hora, con la pausa del arranque ya cumplida y sin renovación. */
function caja(co2: Partial<ParamCo2> = {}, opciones: Partial<OpcionesSimulador> = {}, minimo: number | null = MINIMO, enHora = true): EstacionSimulada {
  const e = new EstacionSimulada({ nombre: "caja1", aleatorio: () => 0.5, carga: "plantas", ...CON_CO2, ...opciones });
  e.funciones.co2 = { ...CO2_DE_FABRICA, ...co2 };
  Object.assign(e.funciones.luz, { encender_min: 8 * 60, apagar_min: 20 * 60 });
  e.consignas.co2 = { maximo_ppm: 1200, minimo_ppm: minimo, regular: true };
  e.consignas.renovacion.regular = false;
  if (enHora) e.reloj.poner(horaDeLaWeb(AHORA, ZONA), 0);
  aire(e, 1000, 200);
  return e;
}

describe("límites: los mismos que el firmware", () => {
  it("pulso de 10 s, pausa de 2 min y 30 min al día no se pueden pasar", () => {
    const { funciones } = caja();
    const campos = (co2: Partial<ParamCo2>) => {
      const r = combinarFunciones(funciones, { co2 }, 900);
      return r.ok ? [] : r.detalles.map((d) => d.campo);
    };
    expect(CO2_DE_FABRICA).toEqual({ pulso_s: 2, pausa_s: 180, max_dia_s: 600, caudal_l_h: 0 });
    expect(campos({ pulso_s: 10, pausa_s: 120, max_dia_s: 1800 })).toEqual([]);
    expect(campos({ pulso_s: 11 })).toEqual(["co2.pulso_s"]);
    expect(campos({ pausa_s: 119 })).toEqual(["co2.pausa_s"]);
    expect(campos({ max_dia_s: 1801 })).toEqual(["co2.max_dia_s"]);
  });

  it("el CO₂ mínimo va de 600 a 1200 ppm y queda 200 por debajo del máximo", () => {
    const { consignas } = caja({}, {}, null);
    const poner = (minimo_ppm: number | null, maximo_ppm = 1400) => {
      const r = combinarYValidar(consignas, { co2: { minimo_ppm, maximo_ppm } });
      return r.ok ? null : r.detalles[0].campo;
    };
    expect([poner(600), poner(1200), poner(null), poner(800, 1000)]).toEqual([null, null, null, null]);
    expect([poner(599), poner(1201, 2000), poner(801, 1000)]).toEqual(["co2.minimo_ppm", "co2.minimo_ppm", "co2.minimo_ppm"]);
  });

  it("el formulario no deja pasarlos y manda solo lo tocado", () => {
    const vistos = structuredClone(caja().funciones);
    const leer = (cambio: Partial<ValoresCo2>) => leerGrupoFunciones("co2", { ...valoresFuncionesDe(vistos).co2, ...cambio }, vistos);
    expect(leer({ pulso_s: "3", pausa_min: "5", caudal: "30" })).toMatchObject({ ok: true, cambio: { co2: { pulso_s: 3, pausa_s: 300, caudal_l_h: 30 } } });
    expect(leer({ pulso_s: "11" })).toMatchObject({ ok: false, detalles: [{ campo: "co2.pulso_s" }] });
    expect(leer({ pausa_min: "1" })).toMatchObject({ ok: false, detalles: [{ campo: "co2.pausa_s" }] });
    expect(leer({ dia_min: "31" })).toMatchObject({ ok: false, detalles: [{ campo: "co2.max_dia_s" }] });
  });

  it("el gas gastado sale del caudal, y sin él no se estima", () => {
    expect(litrosCo2(60, 30)).toBe(0.5);
    expect(litrosCo2(60, 0)).toBeNull();
  });
});

describe("la composición", () => {
  const modelo = () => structuredClone(caja().modelo);
  const alcance = { pines: true, extras: true, funciones: FUNCIONES, regulables: true, ausentes: true };

  it("una por caja y con una extracción montada", () => {
    const m = modelo();
    expect(validarModelo(m, FUNCIONES)).toEqual([]);
    const motivo = (salidas: object) => {
      const r = combinarModelo(m, { salidas }, alcance);
      return r.ok ? null : r.detalles.map((d) => `${d.campo}: ${d.motivo}`).join();
    };
    expect(motivo({ otra_valvula: { funcion: "co2", pin: 18 } })).toContain("como mucho una");
    expect(motivo({ ventilador: { instalada: false } })).toContain("extracción instalado");
  });

  it("añadirla o declararla montada pide el aviso; tocar otra cosa, no", () => {
    const con = modelo();
    const sin = { ...con, salidas: con.salidas.filter((s) => s.id !== ID) };
    const desmontada = { ...con, salidas: con.salidas.map((s) => (s.id === ID ? { ...s, instalada: false } : s)) };
    expect([montaCo2(sin, con), montaCo2(desmontada, con), montaCo2(con, con), montaCo2(con, sin)]).toEqual([true, true, false, false]);
  });
});

describe("la caja simulada", () => {
  it("dosifica en pulsos por debajo del mínimo, con su pausa, y sin mínimo nunca", () => {
    const e = caja();
    expect(aire(e, 1000, 60)).toBe(0);
    expect(valvula(e).motivo).toBe("en_consigna");
    // A su aire, el gas sube la caja y no se bloquea.
    e.co2_ppm = 700;
    const abierta = aire(e, null, 3600);
    expect(abierta).toBeGreaterThanOrEqual(4);
    expect(abierta).toBeLessThanOrEqual(2 * 21);
    expect(co2De(e)).toMatchObject({ causa: null, segundos_hoy: abierta, pulsos_sin_subida: 0, litros_hoy: null });
    expect(e.co2_ppm).toBeGreaterThan(800);

    const sin = caja({}, {}, null);
    expect(aire(sin, 600, 900)).toBe(0);
    expect(valvula(sin).motivo).toBe("sin_regular");
  });

  it("nunca abre a partir de 1500 ppm, y ventila aunque el máximo sea mayor o el lazo no regule", () => {
    for (const co2 of [{ maximo_ppm: 5000, regular: true }, { maximo_ppm: 1200, regular: false }]) {
      const e = caja();
      Object.assign(e.consignas.co2, co2);
      expect(aire(e, CO2_TECHO_PPM + 50, 600)).toBe(0);
      expect(valvula(e).motivo).toBe("co2_alto");
      expect(actuadores(e).ventilador).toMatchObject({ encendido: true, motivo: "co2_alto" });
    }
  });

  it("cerrada con el sensor caído, con la autocalibración, sin luz, sin hora, en pausa y fuera de servicio", () => {
    const casos: [string, string, (e: EstacionSimulada) => void][] = [
      ["sensor caído", "fallo_sensor", (e) => e.fallar("scd40", true)],
      ["autocalibración", "lectura_dudosa", (e) => (e.ajustes.co2_autocalibracion = true)],
      ["luz apagada", "sin_luz", (e) => Object.assign(e.funciones.luz, { encender_min: 0, apagar_min: 60 })],
      ["en pausa", "pausa", (e) => e.pausar(3600)],
      ["fuera de servicio", "fuera_de_servicio", (e) => e.cambiarServicio(true)],
    ];
    for (const [caso, motivo, romper] of casos) {
      const e = caja();
      romper(e);
      aire(e, 1000, 20);
      expect(aire(e, 700, 600), caso).toBe(0);
      expect(valvula(e).motivo, caso).toBe(motivo);
    }
    const sinHora = caja({}, {}, MINIMO, false);
    expect(aire(sinHora, 700, 600)).toBe(0);
    expect(valvula(sinHora).motivo).toBe("sin_hora");
    expect(estadoDe(sinHora).fallos.find((f) => f.sensor === "hora")!.mensaje).toBe(
      "La placa no tiene hora: la luz queda apagada y no se dosifica CO₂ hasta que la web se la ponga",
    );
    const sinSensor = caja({}, { sinScd40: true });
    expect(aire(sinSensor, 700, 600)).toBe(0);
    expect(fallos(sinSensor)).toContain(`${ID}:sin_sensor`);
  });

  it("nunca con la extracción encendida: ni en la renovación, ni a mano", () => {
    const e = caja();
    e.cambiarManual({ ventilador: "encendido" });
    expect(aire(e, 700, 600)).toBe(0);
    expect(valvula(e).motivo).toBe("ventilando");
    const renueva = caja();
    Object.assign(renueva.consignas.renovacion, { regular: true, periodo_s: 600, duracion_s: 300 });
    // `aire` comprueba en cada segundo que no coinciden.
    aire(renueva, 700, 3 * 3600);
  });

  it("cinco pulsos sin que suba el CO₂ la bloquean; un reinicio no lo quita y una persona sí", () => {
    const e = caja();
    e.botellaVacia = true;
    expect(aire(e, 700, 2 * 3600)).toBe(CO2_PULSOS_SIN_SUBIDA * 2);
    expect(co2De(e)).toMatchObject({ estado: "bloqueado", causa: "sin_efecto", segundos_hoy: 10 });
    expect(fallos(e)).toContain(`${ID}:sin_efecto`);
    e.reiniciar("software");
    e.reloj.poner(horaDeLaWeb(AHORA, ZONA), 0);
    expect(aire(e, 700, 3600)).toBe(0);
    expect(co2De(e).estado).toBe("bloqueado");
    e.desbloquearCo2();
    expect(co2De(e)).toMatchObject({ estado: "reposo", segundos_hoy: 10 });
  });

  it("en el tope del día no abre más, y tras un reinicio arranca cerrada con la pausa entera", () => {
    const e = caja({ pulso_s: 5, max_dia_s: 10 });
    let total = 0;
    for (let i = 0; i < 5; i++) {
      total += aire(e, 700, 190);
      aire(e, 1000, 10);
    }
    expect(total).toBe(10);
    expect(co2De(e)).toMatchObject({ tope_diario: true, segundos_hoy: 10 });
    expect(valvula(e).motivo).toBe("tope_diario");
    expect(fallos(e)).toContain(`${ID}:tope_diario`);

    const otra = caja();
    aire(otra, 700, 1);
    expect(valvula(otra).encendido).toBe(true);
    otra.reiniciar("software");
    otra.reloj.poner(horaDeLaWeb(AHORA, ZONA), 0);
    expect(valvula(otra).encendido).toBe(false);
    expect(aire(otra, 700, 175)).toBe(0);
    expect(aire(otra, 700, 30)).toBe(2);
  });

  it("la prueba son 2 s, una sola vez, y nunca bloqueada, por encima del techo ni ventilando", () => {
    const e = caja();
    const pedir = (duracion_s: number, repeticiones = 1) => validarPrueba({ actuador: ID, duracion_s, repeticiones }, e.salidasProbables()).ok;
    expect([pedir(2), pedir(3), pedir(1, 2)]).toEqual([true, false, false]);
    expect(e.probar(ID, 2)).not.toHaveProperty("codigo");
    expect(aire(e, 1000, 20)).toBeLessThanOrEqual(2);
    expect(co2De(e).segundos_hoy).toBe(2);
    expect(e.probar(ID, 2)).toMatchObject({ codigo: "bloqueado" });
    aire(e, 1000, 200);
    e.co2_ppm = 1600;
    expect(e.probar(ID, 2)).toMatchObject({ codigo: "co2_alto" });
    e.co2_ppm = 1000;
    e.cambiarManual({ ventilador: "encendido" });
    expect(e.probar(ID, 2)).toMatchObject({ codigo: "ventilando" });
    e.co2.causa = "sin_efecto";
    expect(e.probar(ID, 2)).toMatchObject({ codigo: "co2_bloqueado" });
  });

  it("los escenarios: enriquece, se bloquea con la botella vacía y avisa del peligro con una fuga", () => {
    const correr = (escenario: "enriquecer-co2" | "botella-vacia" | "fuga-co2", segundos: number) => {
      const e = new EstacionSimulada({ nombre: "caja1", aleatorio: () => 0.5, escenario });
      e.reloj.poner(horaDeLaWeb(AHORA, ZONA), 0);
      let peligro = false;
      for (let s = 0; s < segundos; s++) {
        e.paso(1);
        peligro ||= e.co2.peligro;
      }
      return { e, peligro };
    };
    const bien = correr("enriquecer-co2", 3 * 3600);
    expect(bien.peligro).toBe(false);
    expect(co2De(bien.e)).toMatchObject({ causa: null });
    expect(co2De(bien.e).segundos_hoy).toBeGreaterThan(5);
    expect(co2De(bien.e).litros_hoy).toBeGreaterThan(0);
    expect(co2De(correr("botella-vacia", 3 * 3600).e).estado).toBe("bloqueado");
    expect(correr("fuga-co2", 1000).peligro).toBe(true);
  });

  it("un firmware anterior no lo tiene", () => {
    for (const opciones of [{ sinCo2: true }, { sinFrio: true }]) {
      const e = new EstacionSimulada({ nombre: "vieja", aleatorio: () => 0.5, ...opciones });
      expect((e.info() as { capacidades: string[] }).capacidades).not.toContain("co2");
      expect(e.funciones.co2).toBeUndefined();
      expect(e.funcionesSoportadas()).not.toContain("co2");
      expect(e.consignas.co2).not.toHaveProperty("minimo_ppm");
    }
  });
});

describe("contra una caja por la red", () => {
  let sim: SimuladorEnMarcha;
  let estacion: Estacion;
  let cliente: ClienteEstacion;
  let db: DatabaseSync;
  beforeEach(async () => {
    db = compartida.db = abrirBaseDeDatos(":memory:");
    (globalThis as { __setopsRecolector?: unknown }).__setopsRecolector = undefined;
    sim = await arrancarSimulador({ nombre: "caja1", host: "127.0.0.1", reloj: false, aleatorio: () => 0.5, claveOta: CLAVE, ...CON_CO2 });
    sim.estacion.consignas.co2.maximo_ppm = 1200;
    for (let s = 0; s < 5; s++) sim.estacion.paso(1);
    estacion = guardarEstacion(sim.estacion.info(), `127.0.0.1:${sim.puerto}`, "manual", db).estacion;
    cliente = new ClienteEstacion(estacion.direccion, { versionApi: 1 });
  });
  afterEach(async () => {
    await sim.parar();
    db.close();
  });
  const formulario = (campos: Record<string, string>) => {
    const datos = new FormData();
    datos.set("estacion_id", String(estacion.id));
    for (const [k, v] of Object.entries(campos)) datos.set(k, v);
    return datos;
  };

  it("ni el modo manual ni un límite pasado: la estación los rechaza", async () => {
    const codigo = (p: Promise<unknown>) => p.then(() => "ok", (e: ErrorEstacion) => `${e.estadoHttp}`);
    expect(await codigo(cliente.cambiarManual({ [ID]: "encendido" } as never, CLAVE))).toBe("422");
    expect(await codigo(cliente.probarSalida({ actuador: ID, duracion_s: 3 }, CLAVE))).toBe("422");
    expect(await codigo(cliente.cambiarFunciones({ co2: { pulso_s: 11 } }))).toBe("422");
    expect(await codigo(cliente.cambiarConsignas({ co2: { minimo_ppm: 1100 } }))).toBe("422");
    expect((await cliente.estado()).actuadores[ID].encendido).toBe(false);
    expect((await cliente.funciones()).co2).toEqual(CO2_DE_FABRICA);
  });

  it("«Encender» desde el menú son 2 s", async () => {
    aire(sim.estacion, 1000, 200);
    const r = await probarSalida(null, formulario({ prueba: `${ID}:encender`, clave: CLAVE }));
    expect(r.ok, r.mensaje).toBe(true);
    expect(aire(sim.estacion, 1000, 30)).toBeLessThanOrEqual(2);
    expect(co2De(sim.estacion).segundos_hoy).toBe(2);
  });

  it("empezar a enriquecer exige aceptar el aviso; cambiarlo o quitarlo, no", async () => {
    const guardar = async (minimo: string, acepta = false) => {
      const actuales = await cliente.consignas();
      const valores = valoresDesde(actuales);
      const campos = Object.fromEntries(camposDe(actuales, valores, true).map((c) => [c.ruta, valores[c.ruta]]));
      const datos = formulario({ original: JSON.stringify(actuales), ...campos, "co2.minimo_ppm": minimo });
      if (acepta) datos.set("acepta_co2", "si");
      return cambiarConsignas(null, datos);
    };
    const minimo = async () => minimoCo2(await cliente.consignas());
    expect(await guardar("900")).toMatchObject({ ok: false, mensaje: MENSAJE_FALTA_ACEPTAR_CO2 });
    expect(await minimo()).toBeNull();
    expect(await guardar("900", true)).toMatchObject({ ok: true });
    expect(await minimo()).toBe(900);
    expect(await guardar("800")).toMatchObject({ ok: true });
    expect(await guardar("")).toMatchObject({ ok: true });
    expect(await minimo()).toBeNull();
  });

  it("un perfil no pone ni toca el CO₂ mínimo, salvo quitarlo si su máximo no deja margen", async () => {
    await cliente.cambiarConsignas({ co2: { minimo_ppm: 900 } });
    const actuales = await cliente.consignas();
    expect(cambioParaCaja(actuales, { co2: { maximo_ppm: 1100 } }).co2).not.toHaveProperty("minimo_ppm");
    expect(cambioParaCaja(actuales, { co2: { maximo_ppm: 1000 } }).co2).toMatchObject({ minimo_ppm: null });
    expect(PERFILES_PREDEFINIDOS.every((p) => p.consignas.co2.minimo_ppm == null)).toBe(true);
    expect(await aplicarConsignas(estacion, cambioParaCaja(actuales, { co2: { maximo_ppm: 1000 } }))).toMatchObject({ ok: true });
    expect(minimoCo2(await cliente.consignas())).toBeNull();
  });

  it("quitar el bloqueo pide la contraseña y queda en el registro, sin ella", async () => {
    sim.estacion.co2.causa = "sin_efecto";
    const pedir = (clave: string) => desbloquearCo2(null, formulario({ clave }));
    const eventos = () => listarEventos(estacion.id, {}, db).eventos.filter((e) => e.tipo === "co2_desbloqueo");
    expect(await pedir("")).toMatchObject({ ok: false, mensaje: expect.stringContaining("contraseña") });
    const mala = await pedir("otra-clave-mala");
    expect(mala.ok).toBe(false);
    expect(mala.mensaje).not.toContain("otra-clave-mala");
    sim.estacion.falloAlGuardarCo2 = true;
    expect((await pedir(CLAVE)).ok).toBe(false);
    expect(sim.estacion.co2.causa).toBe("sin_efecto");
    expect(eventos()).toEqual([]);
    sim.estacion.falloAlGuardarCo2 = false;
    expect(await pedir(CLAVE)).toMatchObject({ ok: true });
    expect(sim.estacion.co2.causa).toBeNull();
    expect(eventos()).toHaveLength(1);
    expect(JSON.stringify(eventos())).not.toContain(CLAVE);
    expect((await pedir(CLAVE)).mensaje).toContain("no está bloqueada");
  });
});

describe("lo que se ve", () => {
  const contexto = (e: EstacionSimulada) => contextoDe(estadoDe(e), e.consignas, e.funciones);
  const explicacion = (e: EstacionSimulada) => explicarActuador(ID, valvula(e), contexto(e));

  it("cada motivo, dicho para la persona", () => {
    const e = caja();
    expect(explicacion(e)).toMatchObject({ frase: "Cerrada: el CO₂ (1000 ppm) no baja de su mínimo (900 ppm)", tono: "normal" });
    aire(e, 700, 1);
    expect(explicacion(e)).toMatchObject({ frase: expect.stringContaining("Dosificando"), tono: "activo" });
    aire(e, 700, 10);
    expect(explicacion(e).frase).toContain("Cerrada entre dos pulsos");
    expect(motivoBreve(ID, valvula(e))).toBe("pausa entre pulsos");
    aire(e, 1600, 30);
    expect(explicacion(e)).toMatchObject({ frase: expect.stringContaining("techo de 1500 ppm"), tono: "alerta" });
    e.co2.causa = "sin_efecto";
    aire(e, 700, 1);
    expect(explicacion(e)).toMatchObject({ frase: expect.stringContaining("Bloqueada hasta que alguien lo quite"), tono: "alerta" });
    // El ventilador habla del techo cuando el máximo es mayor.
    const alto = caja();
    alto.consignas.co2.maximo_ppm = 3000;
    aire(alto, 1000, 5);
    expect(explicarActuador("ventilador", actuadores(alto).ventilador, contexto(alto)).frase).toContain("su techo (1500 ppm)");
  });

  it("está en el dibujo, no entra en el modo manual y el menú dice por qué no se puede probar", () => {
    const e = caja();
    aire(e, 700, 1);
    expect(esquemaDeEstado(estadoDe(e), contexto(e)).piezas.find((p) => p.id === ID)).toMatchObject({ clase: "co2", estado: "encendido" });
    const estacion = { capacidades: (e.info() as { capacidades: string[] }).capacidades } as Parameters<typeof opcionesSalida>[0];
    expect(opcionesSalida(estacion, estadoDe(e), "conectada", ID)).toMatchObject({ manual: null, prueba: { sinParpadeo: true, segundos: 2 } });
    aire(e, 1600, 20);
    expect(impedimentoPrueba(estadoDe(e), ID, true)).toContain("1500 ppm");
    e.co2.causa = "sin_efecto";
    expect(impedimentoPrueba(estadoDe(e), ID, true)).toContain("bloqueada");
  });

  it("el formulario enseña los límites y avisa sin mínimo; «Mantenimiento», el botón solo si está bloqueada", () => {
    const pintar = (minimo_ppm: number | null) => renderToStaticMarkup(createElement(FormularioCo2, { estacionId: 1, funciones: caja().funciones, minimo_ppm }));
    expect(pintar(null)).toContain("data-sin-minimo");
    expect(pintar(900)).toContain("data-limites-co2");
    const e = caja({ caudal_l_h: 30 });
    const seccion = () => renderToStaticMarkup(createElement(SeccionCo2, { estacionId: 1, estado: estadoDe(e), guardada: false }));
    expect(seccion()).not.toContain("data-co2-bloqueado");
    expect(seccion()).toContain("unos 0 L");
    e.co2.causa = "sin_efecto";
    expect(seccion()).toContain('data-co2-bloqueado="sin_efecto"');
  });
});

describe("alertas, API y Home Assistant", () => {
  let db: DatabaseSync;
  let estacion: Estacion;
  let reloj: number;
  beforeEach(() => {
    db = compartida.db = abrirBaseDeDatos(":memory:");
    estacion = guardarEstacion(caja().info(), "10.0.0.9", "manual", db).estacion;
    reloj = AHORA;
  });
  afterEach(() => db.close());
  const vivoDe = (e: EstacionSimulada, cambios: Partial<EstadoEstacion> = {}) =>
    ({
      estacionId: estacion.id,
      estado: { ...estadoDe(e), ...cambios },
      consignas: structuredClone(e.consignas),
      funciones: e.funciones,
      ultimaRespuesta: reloj,
      consignasLeidas: reloj,
      ultimoIntento: reloj,
      error: null,
      avisoGrave: null,
    }) as EstadoVivo;
  function evaluar(motor: MotorAlertas, e: EstacionSimulada, cambios: Partial<EstadoEstacion> = {}) {
    reloj += 30_000;
    const vivo = vivoDe(e, cambios);
    motor.evaluar([{ estacion, vivo, conexion: conexionDe(vivo, reloj) }], reloj);
    return alertasActivas(estacion.id, db).filter((a) => a.regla.startsWith("co2_"));
  }

  it("más de 2000 ppm: grave, siempre activa, ni se calla ni se pospone, también apagando las demás y fuera de servicio", () => {
    const motor = new MotorAlertas({ db, ahora: () => reloj, env: { SETOPS_ALERTA_CO2_VALVULA_MIN: "no" } });
    const e = caja();
    expect(evaluar(motor, e)).toEqual([]);
    e.co2.causa = "sin_efecto";
    e.cambiarServicio(true);
    aire(e, 2100, 5);
    const [alerta, ...otras] = evaluar(motor, e);
    expect(otras).toEqual([]);
    expect(alerta).toMatchObject({ regla: "co2_peligroso", gravedad: "grave", titulo: "demasiado CO₂: ventila la habitación" });
    expect(esReglaCallable("co2_peligroso")).toBe(false);
    expect(posponerAlerta(alerta.id, reloj / 1000 + 3600, { ahora_s: reloj / 1000, db })).toBeNull();
    aire(e, 1950, 5);
    expect(evaluar(motor, e)).toHaveLength(1);
    aire(e, 1800, 5);
    evaluar(motor, e);
    expect(evaluar(motor, e)).toEqual([]);
  });

  it("bloqueada, grave; en su tope diario, un aviso que se puede callar", () => {
    const motor = new MotorAlertas({ db, ahora: () => reloj, env: {} });
    const e = caja();
    e.co2.causa = "sin_efecto";
    expect(evaluar(motor, e)).toMatchObject([{ regla: "co2_bloqueado", gravedad: "grave", mensaje: expect.stringContaining("«Mantenimiento»") }]);
    e.desbloquearCo2();
    const llena = caja({ pulso_s: 10, max_dia_s: 10 });
    aire(llena, 700, 20);
    expect(evaluar(motor, llena)).toMatchObject([{ regla: "co2_tope", gravedad: "aviso" }]);
    expect([esReglaCallable("co2_bloqueado"), esReglaCallable("co2_tope")]).toEqual([false, true]);
  });

  it("/api/v1 y las entidades de Home Assistant, solo en la caja que la lleva", () => {
    const fuente = (x: EstacionSimulada) => ({ vivo: () => vivoDe(x) });
    const claves = (x: EstacionSimulada) =>
      gruposDeEntidades(equiposDeEstaciones(fuente(x), db))[0].entidades.map((s) => s.unique_id.replace(/^setops_[0-9a-f]+_/, "")).filter((c) => /^co2_|valvula/.test(c));
    const e = caja({ caudal_l_h: 30 });
    expect(detalleEstacion(estacion.id, fuente(e), AHORA, db, ZONA)!.valvula_co2).toEqual({
      estado: "reposo", bloqueada: false, causa: null, segundos_hoy: 0, max_dia_s: 600, tope_diario: false, litros_hoy: 0, peligro: false,
    });
    expect(claves(e)).toEqual(expect.arrayContaining([ID, "co2_estado", "co2_abierta_hoy", "co2_gas_hoy", "co2_bloqueado", "co2_tope_diario", "co2_peligroso"]));
    const sin = new EstacionSimulada({ nombre: "caja1", aleatorio: () => 0.5 });
    sin.paso(5);
    expect(claves(sin)).toEqual([]);
    expect(detalleEstacion(estacion.id, fuente(sin), AHORA, db, ZONA)!.valvula_co2).toBeNull();
  });
});

describe("cableado", () => {
  it("se añade con su electroválvula, una y con extracción, avisa del gas y lista lo de seguridad", () => {
    const leer = (s: string) => leerConfigurador(Object.fromEntries(new URLSearchParams(s)));
    const anadir = (s: string) => aplicarAccion(leer(s).configuracion, { accion: "anadir", nueva: "co2" })!;
    const configuracion = anadir(`${parametrosDe(configuracionDe("base"))}`);
    expect(configuracion.salidas.at(-1)).toMatchObject({ id: ID, funcion: "co2", pwm: false, carga: "electrovalvula-co2-12v" });
    expect(validarConfiguracion(configuracion)).toEqual([]);
    expect(leer(`${parametrosDe(configuracion)}`).avisos.join(" ")).toMatch(/asfixiante.*0\.41\.0/);
    expect(validarConfiguracion(anadir(`${parametrosDe(configuracion)}`))).toMatchObject([{ campo: "n", mensaje: expect.stringContaining("Como mucho una válvula de CO₂") }]);
    const sinExtraccion = { ...configuracion, salidas: configuracion.salidas.map((s) => (s.funcion === "extraccion" ? { ...s, instalada: false } : s)) };
    expect(validarConfiguracion(sinExtraccion).map((e) => e.mensaje).join()).toContain("exige un ventilador de extracción");
    expect(materialesDe(configuracion).lineas.map((m) => m.clave)).toEqual(expect.arrayContaining(["botella-co2", "antirretorno-co2", "detector-co2"]));
  });
});
