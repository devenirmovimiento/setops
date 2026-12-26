// El riego por bomba (docs/api.md, capacidad `riego`, firmware 0.37.0) en la web y en el simulador:
// los límites copiados del firmware, cada salvaguarda en la caja simulada, el formulario que no deja
// pasarlos, quitar el bloqueo, las alertas, el umbral por fase de los perfiles, el agua consumida, lo
// que ven la API y Home Assistant, y su cableado.

import type { DatabaseSync } from "node:sqlite";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SeccionRiego } from "@/app/componentes/seccion-riego";
import { desbloquearRiego } from "@/app/estaciones/[id]/acciones";
import { guardarConsumoSalidas } from "@/app/acciones-consumo";
import { aplicarConsignas } from "@/lib/acciones-caja";
import { actividadEstacion, leerConsumo } from "@/lib/actividad-datos";
import { datoDePartida, llevaAgua } from "@/lib/actividad";
import { MotorAlertas, alertasActivas } from "@/lib/alertas";
import { esReglaCallable } from "@/lib/alertas-calladas";
import { ClienteEstacion, ErrorEstacion, comprobarEstado } from "@/lib/api-estacion/cliente";
import { CONSIGNAS_DE_FABRICA } from "@/lib/api-estacion/consignas";
import { validarPrueba } from "@/lib/api-estacion/prueba";
import { horaDeLaWeb } from "@/lib/api-estacion/hora";
import { RIEGO_DE_FABRICA, aplicarRiego, validarRiego } from "@/lib/api-estacion/riego";
import { FUNCIONES_CON_CAPACIDAD, type EstadoEstacion, type ParamRiego } from "@/lib/api-estacion/tipos";
import { detalleEstacion } from "@/lib/api-v1";
import { leerConfigurador, parametrosDe, validarConfiguracion } from "@/lib/cableado/configurador";
import { configuracionDe, esquemaDe } from "@/lib/cableado/datos";
import { crearCultivo } from "@/lib/cultivos";
import { abrirBaseDeDatos } from "@/lib/db";
import { esquemaDeEstado } from "@/lib/esquema-caja";
import { guardarEstacion, type Estacion } from "@/lib/estaciones";
import { listarEventos } from "@/lib/eventos";
import { contextoDe, explicarActuador } from "@/lib/explicacion";
import { leerGrupoFunciones, valoresFuncionesDe, type ValoresRiego } from "@/lib/funciones-formulario";
import { guardarLectura } from "@/lib/historico";
import { gruposDeEntidades } from "@/lib/home-assistant";
import { equiposDeEstaciones } from "@/lib/integraciones";
import { PERFILES_PREDEFINIDOS, guardarPerfil } from "@/lib/perfiles";
import { archivoDePerfiles, importarPerfiles } from "@/lib/perfiles-archivo";
import { Planificador, buscarProgramacion, programar } from "@/lib/programaciones";
import { conexionDe, type EstadoVivo } from "@/lib/recolector";
import { leerCampoUmbral } from "@/lib/umbral-riego";
import { EstacionSimulada, arrancarSimulador, type OpcionesSimulador, type SimuladorEnMarcha } from "../simulador/estacion-simulada";
import { COMPOSICION_DE_RIEGO } from "../simulador/riego";

const compartida = vi.hoisted(() => ({ db: null as DatabaseSync | null }));
vi.mock("@/lib/db", async (original) => ({
  ...(await original<typeof import("@/lib/db")>()),
  db: () => compartida.db!,
}));
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));

const ZONA = "Europe/Madrid";
const AHORA = Date.UTC(2026, 11, 7, 11, 0, 0);
const CLAVE = "clave-de-pruebas";
const CON_RIEGO = { salidasExtra: [{ id: "bomba_riego", funcion: "riego" as const, pin: 16 }], sondasSuelo: COMPOSICION_DE_RIEGO.sondasSuelo };

function pasos(e: EstacionSimulada, segundos: number) {
  for (let s = 0; s < segundos; s++) e.paso(1);
}
/** Una caja con su bomba y su sonda, con la tierra al `agua` % y el riego como se diga. */
function caja(riego: Partial<ParamRiego> = {}, opciones: Partial<OpcionesSimulador> = {}, agua = 20): EstacionSimulada {
  const e = new EstacionSimulada({ nombre: "caja1", aleatorio: () => 0.5, ...CON_RIEGO, ...opciones });
  e.funciones.riego = { ...RIEGO_DE_FABRICA, modo: "humedad", ...riego };
  mojar(e, agua);
  return e;
}
function mojar(e: EstacionSimulada, agua: number) {
  e.suelo.sondas.suelo_1.agua_pct = agua;
  e.suelo.revisar(e.uptime_s);
}
const estadoDe = (e: EstacionSimulada) => comprobarEstado(structuredClone(e.estado()));
const bomba = (e: EstacionSimulada) => estadoDe(e).actuadores.bomba_riego;
const riegoDe = (e: EstacionSimulada) => estadoDe(e).riego!;
const fallos = (e: EstacionSimulada) => estadoDe(e).fallos.map((f) => `${f.sensor}:${f.codigo}`);
/** Segundos que la bomba está encendida en `segundos`, y el rato seguido más largo. */
function encendida(e: EstacionSimulada, segundos: number): { total: number; seguido: number } {
  let total = 0;
  let racha = 0;
  let seguido = 0;
  for (let s = 0; s < segundos; s++) {
    e.paso(1);
    const on = (e.estado() as EstadoEstacion).actuadores.bomba_riego.encendido;
    racha = on ? racha + 1 : 0;
    total += on ? 1 : 0;
    seguido = Math.max(seguido, racha);
  }
  return { total, seguido };
}

describe("límites: los mismos que el firmware", () => {
  it("120 s de dosis, 10 min de pausa como poco y 20 min al día como mucho no se pueden pasar", () => {
    const campos = (r: Partial<ParamRiego>) => validarRiego({ ...RIEGO_DE_FABRICA, ...r }).map((d) => d.campo);
    expect(campos({})).toEqual([]);
    expect(RIEGO_DE_FABRICA).toMatchObject({ modo: "apagado", dosis_s: 30, pausa_s: 1800, max_dia_s: 600 });
    expect(campos({ dosis_s: 120, pausa_s: 600, max_dia_s: 1200 })).toEqual([]);
    expect(campos({ dosis_s: 121 })).toEqual(["riego.dosis_s"]);
    expect(campos({ pausa_s: 599 })).toEqual(["riego.pausa_s"]);
    expect(campos({ max_dia_s: 1201 })).toEqual(["riego.max_dia_s"]);
    expect(campos({ dosis_s: 60, max_dia_s: 30 })).toEqual(["riego.max_dia_s"]);
  });

  it("por horario: de una a cuatro horas, separadas al menos la pausa, también cruzando la medianoche", () => {
    const horas = (h: number[]) => validarRiego({ ...RIEGO_DE_FABRICA, modo: "horario", horas_min: h }).map((d) => d.campo);
    expect(horas([])).toEqual(["riego.horas_min"]);
    expect(horas([480, 1200])).toEqual([]);
    expect(horas([480, 500])).toEqual(["riego.horas_min"]);
    expect(horas([10, 1430])).toEqual(["riego.horas_min"]);
    expect(aplicarRiego(structuredClone(RIEGO_DE_FABRICA), { horas_min: [1, 2, 3, 4, 5] })).toHaveLength(1);
  });

  it("el formulario no deja pasarlos y manda solo lo tocado", () => {
    const vistos = { ...structuredClone(caja().funciones) };
    const leer = (cambio: Partial<ValoresRiego>) => leerGrupoFunciones("riego", { ...valoresFuncionesDe(vistos).riego, ...cambio }, vistos);
    expect(leer({ dosis_s: "45", pausa_min: "60" })).toMatchObject({ ok: true, cambio: { riego: { dosis_s: 45, pausa_s: 3600 } } });
    expect(leer({ dosis_s: "200" })).toMatchObject({ ok: false, detalles: [{ campo: "riego.dosis_s" }] });
    expect(leer({ pausa_min: "5" })).toMatchObject({ ok: false, detalles: [{ campo: "riego.pausa_s" }] });
    expect(leer({ dia_min: "21" })).toMatchObject({ ok: false, detalles: [{ campo: "riego.max_dia_s" }] });
    expect(leer({ modo: "horario", hora_1: "20:00", hora_2: "08:00" })).toMatchObject({ ok: true, cambio: { riego: { modo: "horario", horas_min: [480, 1200] } } });
    expect(leer({ modo: "horario" })).toMatchObject({ ok: false, detalles: [{ campo: "riego.horas_min" }] });
  });
});

describe("la caja simulada", () => {
  it("riega su dosis al secarse la tierra, espera la pausa y la sonda lo nota", () => {
    const e = caja();
    expect(encendida(e, 1800)).toEqual({ total: 30, seguido: 30 });
    expect(riegoDe(e)).toMatchObject({ estado: "reposo", segundos_hoy: 30, riegos_sin_subida: 0 });
    expect(estadoDe(e).sensores.suelo_1!.humedad_pct!).toBeGreaterThan(30);
    // Apagado de fábrica, o con la tierra húmeda, nada.
    expect(encendida(caja({ modo: "apagado" }), 900).total).toBe(0);
    expect(encendida(caja({}, {}, 60), 900).total).toBe(0);
  });

  it("dos riegos sin que suba la humedad lo bloquean, y un reinicio no lo quita", () => {
    for (const escenario of ["riego-sin-agua", "sonda-fuera-de-la-maceta"] as const) {
      const e = new EstacionSimulada({ nombre: "caja1", aleatorio: () => 0.5, escenario });
      const { total } = encendida(e, 3 * 3600);
      expect(total, escenario).toBe(60);
      expect(riegoDe(e), escenario).toMatchObject({ estado: "bloqueado", causa: "sin_efecto" });
      expect(fallos(e), escenario).toContain("riego:sin_efecto");
      e.reiniciar("software");
      expect(encendida(e, 7200).total, escenario).toBe(0);
      expect(riegoDe(e).estado, escenario).toBe("bloqueado");
      e.desbloquearRiego();
      expect(riegoDe(e), escenario).toMatchObject({ estado: "reposo", segundos_hoy: 60 });
    }
  });

  it("al llegar al tope del día no riega más, y lo dice", () => {
    const e = caja({ max_dia_s: 70, pausa_s: 600 });
    // La tierra se vuelve a secar tras cada riego: sin tope regaría cada diez minutos.
    let total = 0;
    for (let i = 0; i < 12; i++) {
      total += encendida(e, 700).total;
      mojar(e, 45);
      pasos(e, 1);
      mojar(e, 20);
    }
    expect(total).toBe(60);
    expect(riegoDe(e)).toMatchObject({ estado: "reposo", tope_diario: true, segundos_hoy: 60 });
    expect(bomba(e).motivo).toBe("tope_diario");
    expect(fallos(e)).toContain("riego:tope_diario");
  });

  it("sin agua en el depósito, con la sonda en fallo o con agua en la bandeja no riega, y sigue solo al arreglarse", () => {
    const seco = caja({}, { sensorDeposito: true });
    seco.sinAgua = true;
    pasos(seco, 30);
    expect(encendida(seco, 600).total).toBe(0);
    expect(bomba(seco).motivo).toBe("sin_agua");

    const suelta = caja();
    suelta.suelo.averiar("suelo_1", "sin_respuesta");
    expect(encendida(suelta, 600).total).toBe(0);
    expect(bomba(suelta).motivo).toBe("fallo_sensor");
    suelta.suelo.averiar("suelo_1", null);
    expect(encendida(suelta, 600).total).toBe(30);

    const rebosa = caja({}, { bandeja: 17 });
    rebosa.aguaEnBandeja = true;
    pasos(rebosa, 10);
    const antes = riegoDe(rebosa).segundos_hoy;
    expect(encendida(rebosa, 3600).total).toBe(0);
    expect(antes).toBeLessThanOrEqual(10);
    expect(estadoDe(rebosa).sensores.bandeja).toEqual({ instalado: true, ok: false });
    expect(bomba(rebosa).motivo).toBe("bandeja_con_agua");
    rebosa.aguaEnBandeja = false;
    expect(encendida(rebosa, 600).total).toBe(30);
  });

  it("nada en pausa de mantenimiento ni fuera de servicio", () => {
    const pausada = caja();
    pausada.pausar(3600);
    expect(encendida(pausada, 1800).total).toBe(0);
    const fuera = caja();
    fuera.cambiarServicio(true);
    expect(encendida(fuera, 1800).total).toBe(0);
    // El paso en el que vuelve a estar en servicio ya riega: se mira lo que ha contado la caja.
    fuera.cambiarServicio(false);
    encendida(fuera, 600);
    expect(riegoDe(fuera).segundos_hoy).toBe(30);
  });

  it("por horario riega a su hora sin sonda; sin hora válida, no", () => {
    // Las 12:00 en Madrid: a las 12:05 toca.
    const e = caja({ modo: "horario", horas_min: [12 * 60 + 5] }, { sondasSuelo: undefined });
    expect(encendida(e, 900).total).toBe(0);
    expect(bomba(e).motivo).toBe("sin_hora");
    e.reloj.poner(horaDeLaWeb(AHORA, ZONA), e.uptime_s);
    expect(encendida(e, 240).total).toBe(0);
    expect(bomba(e).motivo).toBe("fuera_de_horario");
    expect(encendida(e, 6 * 3600)).toEqual({ total: 30, seguido: 30 });
  });

  it("la prueba de salida son 5 s como mucho, suma al tope y no se admite bloqueado", () => {
    const e = caja({ modo: "apagado" });
    const pedir = (duracion_s: number) => validarPrueba({ actuador: "bomba_riego", duracion_s }, e.salidasProbables()).ok;
    expect([pedir(5), pedir(6)]).toEqual([true, false]);
    expect(e.probar("bomba_riego", 5)).not.toHaveProperty("codigo");
    pasos(e, 20);
    expect(bomba(e).encendido).toBe(false);
    expect(riegoDe(e).segundos_hoy).toBe(5);
    e.riego.causa = "sin_efecto";
    expect(e.probar("bomba_riego", 5)).toMatchObject({ codigo: "riego_bloqueado" });
  });

  it("un firmware anterior no lo tiene", () => {
    const e = new EstacionSimulada({ nombre: "vieja", aleatorio: () => 0.5, sinRiego: true, sondasSuelo: { suelo_1: 34 } });
    pasos(e, 5);
    expect((e.info() as { capacidades: string[] }).capacidades).not.toContain("riego");
    expect(estadoDe(e).riego).toBeUndefined();
    expect(e.funciones.riego).toBeUndefined();
    expect(FUNCIONES_CON_CAPACIDAD).toContain("riego");
  });
});

describe("lo que se ve", () => {
  const explicacion = (e: EstacionSimulada) => {
    const estado = estadoDe(e);
    return explicarActuador("bomba_riego", estado.actuadores.bomba_riego, contextoDe(estado, CONSIGNAS_DE_FABRICA, e.funciones));
  };

  it("cada motivo, dicho para la persona", () => {
    const e = caja();
    pasos(e, 3);
    expect(explicacion(e)).toMatchObject({ frase: expect.stringContaining("Regando"), tono: "activo" });
    pasos(e, 60);
    mojar(e, 20);
    pasos(e, 1);
    expect(explicacion(e).frase).toContain("En pausa entre dos riegos");
    const bloqueada = new EstacionSimulada({ nombre: "caja1", aleatorio: () => 0.5, escenario: "riego-sin-agua" });
    pasos(bloqueada, 2 * 3600);
    expect(explicacion(bloqueada)).toMatchObject({ frase: expect.stringContaining("Bloqueado hasta que alguien lo quite"), tono: "alerta" });
  });

  it("el dibujo de la caja lleva la bomba y el depósito", () => {
    const e = caja();
    pasos(e, 5);
    const estado = estadoDe(e);
    const esquema = esquemaDeEstado(estado, contextoDe(estado, CONSIGNAS_DE_FABRICA, e.funciones));
    expect(esquema.piezas.find((p) => p.id === "bomba_riego")).toMatchObject({ clase: "riego", estado: "encendido" });
    expect(esquema.deposito).not.toBeNull();
    expect(esquema.resumen).toContain("una bomba de riego");
  });

  it("«Mantenimiento»: el estado, el aviso de que falta la bandeja y el botón solo si está bloqueado", () => {
    const pintar = (e: EstacionSimulada) => renderToStaticMarkup(createElement(SeccionRiego, { estacionId: 1, estado: estadoDe(e), guardada: false }));
    const e = caja({}, {}, 60);
    pasos(e, 5);
    expect(pintar(e)).toContain("sin flotador: la caja no sabe si rebosa");
    expect(pintar(e)).not.toContain("data-riego-bloqueado");
    e.riego.causa = "sin_efecto";
    expect(pintar(e)).toContain('data-riego-bloqueado="sin_efecto"');
    expect(renderToStaticMarkup(createElement(SeccionRiego, { estacionId: 1, estado: null, guardada: false }))).toBe("");
  });
});

describe("contra una caja por la red", () => {
  let sim: SimuladorEnMarcha;
  let estacion: Estacion;
  let cliente: ClienteEstacion;
  let db: DatabaseSync;
  async function arrancar(opciones: Partial<OpcionesSimulador> = {}) {
    sim = await arrancarSimulador({ nombre: "caja1", host: "127.0.0.1", reloj: false, aleatorio: () => 0.5, claveOta: CLAVE, ...CON_RIEGO, ...opciones });
    pasos(sim.estacion, 5);
    estacion = guardarEstacion(sim.estacion.info(), `127.0.0.1:${sim.puerto}`, "manual", db).estacion;
    cliente = new ClienteEstacion(estacion.direccion, { versionApi: 1 });
  }
  beforeEach(() => {
    db = compartida.db = abrirBaseDeDatos(":memory:");
    (globalThis as { __setopsRecolector?: unknown }).__setopsRecolector = undefined;
  });
  afterEach(async () => {
    await sim.parar();
    db.close();
  });
  const eventos = (tipo: string) => listarEventos(estacion.id, {}, db).eventos.filter((e) => e.tipo === tipo);

  it("ni el modo manual ni un límite pasado: la estación los rechaza y sigue como estaba", async () => {
    await arrancar();
    const codigo = (p: Promise<unknown>) => p.then(() => "ok", (e: ErrorEstacion) => `${e.estadoHttp}`);
    expect(await codigo(cliente.cambiarManual({ bomba_riego: "encendido" } as never, CLAVE))).toBe("422");
    expect((await cliente.estado()).actuadores.bomba_riego.encendido).toBe(false);
    expect(await codigo(cliente.cambiarFunciones({ riego: { dosis_s: 121 } }))).toBe("422");
    expect(await codigo(cliente.cambiarFunciones({ riego: { pausa_s: 60 } }))).toBe("422");
    expect(await codigo(cliente.cambiarFunciones({ riego: { max_dia_s: 1201 } }))).toBe("422");
    expect((await cliente.funciones()).riego).toEqual(RIEGO_DE_FABRICA);
    expect((await cliente.cambiarFunciones({ riego: { modo: "humedad", umbral_pct: 40 } })).riego).toMatchObject({ modo: "humedad", umbral_pct: 40, dosis_s: 30 });
  });

  it("quitar el bloqueo pide la contraseña y queda en el registro, sin ella", async () => {
    await arrancar();
    sim.estacion.riego.causa = "sin_efecto";
    const pedir = (clave: string) => {
      const datos = new FormData();
      datos.set("estacion_id", String(estacion.id));
      datos.set("clave", clave);
      return desbloquearRiego(null, datos);
    };
    expect(await pedir("")).toMatchObject({ ok: false, mensaje: expect.stringContaining("contraseña") });
    const mala = await pedir("otra-clave-mala");
    expect(mala.ok).toBe(false);
    expect(mala.mensaje).not.toContain("otra-clave-mala");
    expect(sim.estacion.riego.causa).toBe("sin_efecto");
    expect(eventos("riego_desbloqueo")).toEqual([]);

    expect(await pedir(CLAVE)).toMatchObject({ ok: true });
    expect(sim.estacion.riego.causa).toBeNull();
    expect(eventos("riego_desbloqueo")).toHaveLength(1);
    expect(JSON.stringify(eventos("riego_desbloqueo"))).not.toContain(CLAVE);
    // Sin bloqueo no hay nada que quitar.
    expect((await pedir(CLAVE)).mensaje).toContain("no está bloqueado");
  });

  const CONSIGNAS = { ...PERFILES_PREDEFINIDOS[1].consignas, co2: { maximo_ppm: 1111 } };
  const perfil = (umbral: number | null) => guardarPerfil(`Umbral ${umbral}`, CONSIGNAS, db, null, null, umbral).perfil;

  it("un perfil con umbral lo pone en la caja, sin encender el riego ni tocar lo demás", async () => {
    await arrancar();
    const cultivo = crearCultivo(estacion.id, { nombre: "Albahaca", inicio: AHORA / 1000 }, db).id;
    const p = programar(cultivo, { perfil: perfil(45).id, cuando: AHORA / 1000 }, AHORA / 1000, db);
    const alPonerLuz = vi.fn();
    await new Planificador({ db, ahora: () => AHORA / 1000 + 30, timeoutMs: 1000, alPonerLuz }).vuelta();
    expect(buscarProgramacion(p.id, db)).toMatchObject({ estado: "aplicada", detalle: "" });
    expect(sim.estacion.funciones.riego).toEqual({ ...RIEGO_DE_FABRICA, umbral_pct: 45 });
    expect(eventos("funciones")[0].mensaje).toBe("Umbral de riego del perfil «Umbral 45»: riego por debajo del 45 % de humedad del suelo (antes, 30 %)");
    expect(alPonerLuz).toHaveBeenCalledOnce();

    // A mano, igual; y sin umbral no lo toca.
    expect(await aplicarConsignas(estacion, {}, perfil(50))).toMatchObject({ ok: true, mensaje: expect.stringContaining("ahora no riega por humedad") });
    await aplicarConsignas(estacion, {}, perfil(null));
    expect(sim.estacion.funciones.riego!.umbral_pct).toBe(50);
  });

  it("una caja sin riego recibe las consignas y lo dice", async () => {
    await arrancar({ salidasExtra: undefined });
    const r = await aplicarConsignas(estacion, { co2: { maximo_ppm: 1111 } }, perfil(45));
    expect(r).toMatchObject({ ok: true, mensaje: expect.stringContaining("no lleva bomba de riego") });
    expect((await cliente.consignas()).co2.maximo_ppm).toBe(1111);
  });

  it("el caudal de la bomba se pone en ml/min y se guarda en ml/h", async () => {
    await arrancar();
    const datos = new FormData();
    datos.set("estacion_id", String(estacion.id));
    datos.append("extra", "bomba_riego");
    datos.set("funcion_bomba_riego", "riego");
    datos.set("caudal_bomba_riego", "600");
    expect(await guardarConsumoSalidas(null, datos)).toMatchObject({ ok: true });
    expect(leerConsumo(estacion.id, db).bomba_riego).toEqual({ potencia_w: null, caudal_ml_h: 36_000 });
    expect(datoDePartida("bomba_riego", { potencia_w: null, caudal_ml_h: 36_000 }, "agua", "riego")).toBe("a 600 ml/min");
    expect(llevaAgua("bomba", "rellenado")).toBe(false);
    // Un minuto entero de bomba: 600 ml.
    const t0 = AHORA / 1000;
    const estado = estadoDe(sim.estacion);
    guardarLectura(estacion.id, estado, null, t0, { atomizador_a: 0, atomizador_b: 0, ventilador: 0, calentador: 0, ventilador_carga: 0, extras: { bomba_riego: { funcion: "riego", fraccion: 1, carga: null } } }, db);
    const a = actividadEstacion(estacion.id, t0, t0 + 60, { db, zona: ZONA });
    expect(a.total.agua_l).toBeCloseTo(0.6, 5);
  });
});

describe("el umbral en los perfiles", () => {
  it("de 5 a 80 %, vacío no lo toca, y viaja en el archivo de perfiles", () => {
    expect(leerCampoUmbral(" ")).toEqual({ ok: true, umbral: null });
    expect(leerCampoUmbral("35")).toEqual({ ok: true, umbral: 35 });
    for (const malo of ["4", "81", "35,5", "mucho"]) expect(leerCampoUmbral(malo).ok, malo).toBe(false);
    const db = abrirBaseDeDatos(":memory:");
    const otra = abrirBaseDeDatos(":memory:");
    const consignas = PERFILES_PREDEFINIDOS[1].consignas;
    const { perfil } = guardarPerfil("Tomate", consignas, db, null, null, 35);
    expect(perfil.riego_umbral_pct).toBe(35);
    // Un formulario sin el campo conserva el que tuviera.
    expect(guardarPerfil("Tomate", consignas, db).perfil.riego_umbral_pct).toBe(35);
    expect(() => guardarPerfil("Malo", consignas, db, null, null, 90)).toThrow();
    const archivo = archivoDePerfiles([perfil]);
    expect(importarPerfiles(JSON.stringify(archivo), {}, otra)[0].hecho).toBe("creado");
    expect(importarPerfiles(JSON.stringify(archivo), {}, otra)[0].hecho).toBe("omitido");
    db.close();
    otra.close();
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
      consignas: structuredClone(CONSIGNAS_DE_FABRICA),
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
    return alertasActivas(estacion.id, db).filter((a) => a.regla.startsWith("riego_"));
  }

  it("bloqueado avisa como grave y no se puede callar; en el tope, como aviso; fuera de servicio, nada", () => {
    const motor = new MotorAlertas({ db, ahora: () => reloj, env: {} });
    const e = caja({ modo: "apagado" });
    pasos(e, 5);
    expect(evaluar(motor, e)).toEqual([]);
    e.riego.causa = "sin_efecto";
    expect(evaluar(motor, e)).toMatchObject([{ regla: "riego_bloqueado", gravedad: "grave", mensaje: expect.stringContaining("«Mantenimiento»") }]);
    expect(evaluar(motor, e, { fuera_de_servicio: true })).toEqual([]);
    e.desbloquearRiego();
    const lleno = caja({ dosis_s: 60, max_dia_s: 60 });
    pasos(lleno, 120);
    expect(evaluar(motor, lleno)).toMatchObject([{ regla: "riego_tope", gravedad: "aviso" }]);
    expect([esReglaCallable("riego_bloqueado"), esReglaCallable("riego_tope")]).toEqual([false, true]);
  });

  it("/api/v1 y las entidades de Home Assistant, solo en la caja que lo lleva", () => {
    const e = caja({}, { bandeja: 17 }, 60);
    pasos(e, 5);
    const fuente = (x: EstacionSimulada) => ({ vivo: () => vivoDe(x) });
    const detalle = detalleEstacion(estacion.id, fuente(e), AHORA, db, ZONA)!;
    expect(detalle.riego).toMatchObject({ estado: "reposo", modo: "humedad", bloqueado: false, segundos_hoy: 0, tope_diario: false });
    expect(detalle.bandeja).toEqual({ ok: true, con_agua: false });
    const claves = (x: EstacionSimulada) =>
      gruposDeEntidades(equiposDeEstaciones(fuente(x), db))[0].entidades.map((s) => s.unique_id.replace(/^setops_[0-9a-f]+_/, "")).filter((c) => /riego|bandeja/.test(c));
    expect(claves(e)).toEqual(["bomba_riego", "riego_estado", "riego_hoy", "riego_bloqueado", "riego_tope_diario", "bandeja_con_agua"]);
    const sin = new EstacionSimulada({ nombre: "caja1", aleatorio: () => 0.5 });
    pasos(sin, 5);
    expect(claves(sin)).toEqual([]);
    expect(detalleEstacion(estacion.id, fuente(sin), AHORA, db, ZONA)).toMatchObject({ riego: null, bandeja: null });
  });
});

describe("cableado", () => {
  it("`ba` pone el flotador de la bandeja; sin él, o sin la sonda, el configurador avisa", () => {
    const e = caja({}, { bandeja: 17 });
    pasos(e, 1);
    const base = parametrosDe(configuracionDe("base"));
    const leer = (s: string) => leerConfigurador(Object.fromEntries(new URLSearchParams(s)));
    const { configuracion } = leer(`${base}&ba=17`);
    expect(configuracion.bandeja).toBe(17);
    expect(validarConfiguracion(configuracion)).toEqual([]);
    expect(parametrosDe(configuracion).get("ba")).toBe("17");
    expect(esquemaDe(configuracion).conexiones.some((c) => c.de === "esp32.bandeja" && c.a === "flotador_bandeja.c1")).toBe(true);
    // Un pin de solo entrada no tiene resistencia interna: no vale.
    expect(validarConfiguracion(leer(`${base}&ba=35`).configuracion)).toMatchObject([{ campo: "ba" }]);
  });
});
