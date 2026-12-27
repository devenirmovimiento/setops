// El deshumidificador (docs/api.md, capacidad `secado`, firmware 0.39.0) en la web y en el simulador:
// los límites copiados del firmware, cuándo seca y cuándo no, cada salvaguarda en la caja simulada, el
// guardado que entiende un firmware anterior, lo que se explica y se avisa, la API, Home Assistant y
// el cableado.

import type { DatabaseSync } from "node:sqlite";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { FormularioSecado } from "@/app/componentes/formulario-secado";
import { MotorAlertas, alertasActivas } from "@/lib/alertas";
import { ClienteEstacion, comprobarEstado, type ErrorEstacion } from "@/lib/api-estacion/cliente";
import { leerModeloGuardado, modeloParaGuardar, validarModelo } from "@/lib/api-estacion/composicion";
import { combinarYValidar } from "@/lib/api-estacion/consignas";
import { validarPrueba } from "@/lib/api-estacion/prueba";
import { SECADO_DE_FABRICA, validarSecado } from "@/lib/api-estacion/secado";
import { FUNCIONES_BASICAS, FUNCIONES_CON_CAPACIDAD, type EstadoEstacion, type ParamSecado } from "@/lib/api-estacion/tipos";
import { detalleEstacion } from "@/lib/api-v1";
import { aplicarAccion, leerConfigurador, parametrosDe, validarConfiguracion } from "@/lib/cableado/configurador";
import { configuracionDe } from "@/lib/cableado/datos";
import { abrirBaseDeDatos } from "@/lib/db";
import { esquemaDeEstado } from "@/lib/esquema-caja";
import { guardarEstacion, type Estacion } from "@/lib/estaciones";
import { contextoDe, explicarActuador, motivoBreve } from "@/lib/explicacion";
import { leerGrupoFunciones, valoresFuncionesDe, type ValoresSecado } from "@/lib/funciones-formulario";
import { gruposDeEntidades } from "@/lib/home-assistant";
import { equiposDeEstaciones } from "@/lib/integraciones";
import { impedimentoPrueba, opcionesSalida } from "@/lib/menu-salida";
import { conexionDe, type EstadoVivo } from "@/lib/recolector";
import { EstacionSimulada, arrancarSimulador, type OpcionesSimulador } from "../simulador/estacion-simulada";
import { COMPOSICION_DE_SECADO } from "../simulador/secado";

const compartida = vi.hoisted(() => ({ db: null as DatabaseSync | null }));
vi.mock("@/lib/db", async (original) => ({
  ...(await original<typeof import("@/lib/db")>()),
  db: () => compartida.db!,
}));
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));

const ZONA = "Europe/Madrid";
const AHORA = Date.UTC(2026, 11, 7, 11, 0, 0);
const CLAVE = "clave-de-pruebas";
const ID = "deshumidificador";
const CON_SECADO = { salidasExtra: [{ id: ID, funcion: "secado" as const, pin: 16 }] };
const MAXIMA = 92;

/** Una caja con deshumidificador y humedad máxima, con el compresor ya descansado. */
function caja(secado: Partial<ParamSecado> = {}, opciones: Partial<OpcionesSimulador> = {}, maxima: number | null = MAXIMA): EstacionSimulada {
  const e = new EstacionSimulada({ nombre: "caja1", aleatorio: () => 0.5, ...CON_SECADO, ...opciones });
  e.funciones.secado = { ...SECADO_DE_FABRICA, orden: "solo_secar", ...secado };
  e.consignas.humedad.maxima_pct = maxima;
  // Lo que ventila por su cuenta no entra en estas pruebas.
  e.consignas.renovacion.regular = false;
  aire(e, 90, 200);
  return e;
}
/** Pasa `segundos` con la caja clavada en esa humedad (y, si se da, esa temperatura). Devuelve los que ha estado secando. */
function aire(e: EstacionSimulada, humedad: number, segundos: number, temperatura = 20): number {
  let secando = 0;
  for (let s = 0; s < segundos; s++) {
    e.humedad_pct = humedad;
    e.temperatura_c = temperatura;
    e.co2_ppm = 500;
    e.paso(1);
    secando += actuadores(e)[ID]?.encendido ? 1 : 0;
  }
  return secando;
}
const actuadores = (e: EstacionSimulada) => (e.estado() as EstadoEstacion).actuadores;
const estadoDe = (e: EstacionSimulada) => comprobarEstado(structuredClone(e.estado()));
const secador = (e: EstacionSimulada) => estadoDe(e).actuadores[ID];
const fallos = (e: EstacionSimulada) => estadoDe(e).fallos.map((f) => `${f.sensor}:${f.codigo}`);

describe("límites: los mismos que el firmware", () => {
  it("el máximo encendido y la pausa, dentro de sus topes; nunca menos de 3 min de reposo", () => {
    const campos = (s: Partial<ParamSecado>) => validarSecado({ ...SECADO_DE_FABRICA, ...s }).map((d) => d.campo);
    expect(SECADO_DE_FABRICA).toEqual({ orden: "ventilar_primero", max_s: 3600, pausa_s: 600 });
    expect(campos({})).toEqual([]);
    expect(campos({ max_s: 7200, pausa_s: 180 })).toEqual([]);
    expect(campos({ max_s: 7201 })).toEqual(["secado.max_s"]);
    expect(campos({ max_s: 299 })).toEqual(["secado.max_s"]);
    expect(campos({ pausa_s: 179 })).toEqual(["secado.pausa_s"]);
  });

  it("el formulario no deja pasarlos y manda solo lo tocado", () => {
    const vistos = structuredClone(caja().funciones);
    const leer = (cambio: Partial<ValoresSecado>) => leerGrupoFunciones("secado", { ...valoresFuncionesDe(vistos).secado, ...cambio }, vistos);
    expect(leer({ orden: "a_la_vez", max_min: "30" })).toMatchObject({ ok: true, cambio: { secado: { orden: "a_la_vez", max_s: 1800 } } });
    expect(leer({ max_min: "121" })).toMatchObject({ ok: false, detalles: [{ campo: "secado.max_s" }] });
    expect(leer({ pausa_min: "2" })).toMatchObject({ ok: false, detalles: [{ campo: "secado.pausa_s" }] });
    expect(leer({ orden: "otra" })).toMatchObject({ ok: false, detalles: [{ campo: "secado.orden" }] });
  });

  it("la humedad máxima deja sitio a los atomizadores: banda muerta validada", () => {
    const { consignas } = caja();
    const { objetivo_pct, banda_pct } = consignas.humedad;
    const poner = (maxima_pct: number) => combinarYValidar(consignas, { humedad: { maxima_pct } }).ok;
    expect(poner(objetivo_pct + banda_pct + 2)).toBe(true);
    expect(poner(objetivo_pct + banda_pct + 1)).toBe(false);
  });

  it("como mucho uno por caja, y un firmware anterior conserva todo lo demás", () => {
    const modelo = structuredClone(caja({}, { salidasExtra: [...CON_SECADO.salidasExtra, { id: "luz", funcion: "luz", pin: 17 }] }).modelo);
    const funciones = [...FUNCIONES_BASICAS, ...FUNCIONES_CON_CAPACIDAD];
    expect(validarModelo(modelo, funciones)).toEqual([]);
    const doble = structuredClone(modelo);
    doble.salidas.push({ ...structuredClone(doble.salidas[4]), id: "otro", pin: 18 });
    expect(validarModelo(doble, funciones).map((d) => d.motivo)).toContain("como mucho una salida de secado");

    const guardado = JSON.parse(JSON.stringify(modeloParaGuardar(modelo)));
    const ids = (m: ReturnType<typeof leerModeloGuardado>) => m!.salidas.slice(4).map((s) => s.id);
    expect(ids(leerModeloGuardado(guardado, [], funciones))).toEqual([ID, "luz"]);
    // El anterior no mira `extras_nuevas`; uno que sí, pero sin la función, pierde solo esa salida.
    expect(guardado.extras.map((s: { funcion: string }) => s.funcion)).toEqual(["luz"]);
    expect(ids(leerModeloGuardado(guardado, [], funciones.filter((f) => f !== "secado")))).toEqual(["luz"]);
  });
});

describe("la caja simulada", () => {
  it("seca al pasar de la máxima y para una banda por debajo; sin máxima, nunca", () => {
    const e = caja();
    expect(aire(e, MAXIMA, 60)).toBe(0);
    expect(secador(e).motivo).toBe("en_consigna");
    expect(aire(e, MAXIMA + 1, 60)).toBeGreaterThan(55);
    expect(secador(e)).toMatchObject({ encendido: true, motivo: "humedad_alta" });
    const { objetivo_pct, banda_pct } = e.consignas.humedad;
    const vuelta = Math.max(MAXIMA - banda_pct, objetivo_pct);
    expect(aire(e, vuelta + 0.6, 30)).toBe(30);
    aire(e, vuelta - 0.5, 5);
    expect(secador(e).encendido).toBe(false);

    const sin = caja({}, {}, null);
    expect(aire(sin, 99, 600)).toBe(0);
    expect(secador(sin).motivo).toBe("sin_regular");
  });

  it("tras apagarse descansa 180 s, también después de arrancar la placa", () => {
    const e = caja();
    aire(e, 95, 60);
    aire(e, 80, 5);
    expect(aire(e, 95, 170)).toBe(0);
    expect(secador(e)).toMatchObject({ motivo: "reposo" });
    expect(secador(e).bloqueo_restante_s).toBeGreaterThan(0);
    expect(aire(e, 95, 30)).toBeGreaterThan(0);
    e.reiniciar("software");
    expect(aire(e, 95, 175)).toBe(0);
    expect(aire(e, 95, 30)).toBeGreaterThan(0);
  });

  it("agota su tiempo máximo y hace la pausa; a la tercera sin bajar deja de insistir media hora y avisa", () => {
    const e = caja({ max_s: 300, pausa_s: 200 });
    expect(aire(e, 95, 320)).toBeLessThanOrEqual(301);
    expect(secador(e)).toMatchObject({ encendido: false, motivo: "tiempo_maximo" });
    aire(e, 95, 1300);
    expect(secador(e)).toMatchObject({ encendido: false, motivo: "sin_efecto" });
    expect(secador(e).bloqueo_restante_s).toBeGreaterThan(1200);
    expect(fallos(e)).toContain(`${ID}:sin_efecto`);
    expect(aire(e, 95, 900)).toBe(0);
    // Al bajar del todo la humedad, se olvida.
    aire(e, 80, 2400);
    expect(fallos(e)).not.toContain(`${ID}:sin_efecto`);
  });

  it("los tres órdenes: primero ventilar, solo secar y a la vez", () => {
    const primero = caja({ orden: "ventilar_primero" });
    aire(primero, 95, 20);
    expect(actuadores(primero).ventilador).toMatchObject({ encendido: true, motivo: "humedad_alta" });
    expect(secador(primero)).toMatchObject({ encendido: false, motivo: "ventilando" });
    expect(aire(primero, 95, 2 * primero.consignas.tiempos_maximos.ventilador_s + 700)).toBeGreaterThan(0);
    expect(actuadores(primero).ventilador.encendido).toBe(false);

    const solo = caja({ orden: "solo_secar" });
    aire(solo, 95, 20);
    expect([actuadores(solo).ventilador.encendido, secador(solo).encendido]).toEqual([false, true]);

    const juntos = caja({ orden: "a_la_vez" });
    aire(juntos, 95, 20);
    expect([actuadores(juntos).ventilador.encendido, secador(juntos).encendido]).toEqual([true, true]);

    // Sin ventilador no hay a quién esperar.
    const sinVentilador = caja({ orden: "ventilar_primero" }, { sinVentilador: true });
    aire(sinVentilador, 95, 20);
    expect(secador(sinVentilador).encendido).toBe(true);
  });

  it("nunca a la vez que un atomizador: ni por el lazo, ni a mano, ni en prueba", () => {
    const e = caja();
    for (let s = 0; s < 3 * 3600; s++) {
      // Un vaivén que cruza el objetivo y la máxima.
      aire(e, 88 + 9 * Math.sin(s / 400), 1);
      const a = actuadores(e);
      expect(a[ID].encendido && (a.atomizador_a.encendido || a.atomizador_b.encendido), `${s}`).toBe(false);
    }
    aire(e, 80, 200);
    aire(e, 95, 200);
    expect(secador(e).encendido).toBe(true);
    e.cambiarManual({ atomizador_a: "encendido" });
    aire(e, 95, 2);
    expect(actuadores(e).atomizador_a.encendido).toBe(true);
    expect(secador(e)).toMatchObject({ encendido: false, motivo: "niebla" });
    expect(e.probar(ID, 3)).toMatchObject({ codigo: "con_niebla" });
  });

  it("apagado con el SHT45 caído, con la temperatura pasada, en pausa y fuera de servicio", () => {
    const secando = () => {
      const e = caja();
      aire(e, 95, 60);
      expect(secador(e).encendido).toBe(true);
      return e;
    };
    const roto = secando();
    roto.fallar("sht45", true);
    aire(roto, 95, 60);
    expect(secador(roto)).toMatchObject({ encendido: false, motivo: "fallo_sensor" });

    const caliente = secando();
    aire(caliente, 95, 5, 35.6);
    expect(secador(caliente)).toMatchObject({ encendido: false, motivo: "sobretemperatura" });
    expect(aire(caliente, 95, 400, 34.5)).toBe(0);
    expect(aire(caliente, 95, 400, 33)).toBeGreaterThan(0);

    const conMaxima = secando();
    conMaxima.consignas.temperatura.maxima_c = 28;
    aire(conMaxima, 95, 5, 29);
    expect(secador(conMaxima)).toMatchObject({ encendido: false, motivo: "sobretemperatura" });

    const pausada = secando();
    pausada.pausar(3600);
    expect(aire(pausada, 95, 600)).toBe(0);
    const fuera = secando();
    fuera.cambiarServicio(true);
    expect(aire(fuera, 95, 600)).toBe(0);
  });

  it("la prueba son 5 s, de una sola vez y con el compresor descansado", () => {
    const e = caja();
    const pedir = (duracion_s: number, repeticiones: number) => validarPrueba({ actuador: ID, duracion_s, repeticiones }, e.salidasProbables()).ok;
    expect([pedir(5, 1), pedir(6, 1), pedir(1, 2)]).toEqual([true, false, false]);
    expect(e.probar(ID, 5)).not.toHaveProperty("codigo");
    expect(aire(e, 90, 20)).toBeLessThanOrEqual(5);
    expect(secador(e).encendido).toBe(false);
    expect(e.probar(ID, 5)).toMatchObject({ codigo: "bloqueado" });
    aire(e, 90, 180);
    expect(e.probar(ID, 5)).not.toHaveProperty("codigo");
  });

  it("el escenario del depósito lleno acaba avisando, y uno que seca baja la humedad", () => {
    const lleno = new EstacionSimulada({ nombre: "caja1", aleatorio: () => 0.5, escenario: "deshumidificador-lleno" });
    let avisa = false;
    for (let s = 0; s < 4 * 3600 && !avisa; s++) {
      lleno.paso(1);
      if (s % 60 === 0) avisa = fallos(lleno).includes(`${COMPOSICION_DE_SECADO[0].id}:sin_efecto`);
    }
    expect(avisa).toBe(true);

    for (const fisica of ["juguete", "realista"] as const) {
      const e = caja({}, { fisica, exterior: { humedad_pct: 97, temperatura_c: 20 } });
      e.humedad_pct = 97;
      let minima = 100;
      for (let s = 0; s < 1800; s++) {
        e.paso(1);
        minima = Math.min(minima, e.humedad_pct);
      }
      expect(minima, fisica).toBeLessThan(MAXIMA);
      expect(fallos(e), fisica).toEqual([]);
    }
  });

  it("un firmware anterior no lo tiene", () => {
    const e = new EstacionSimulada({ nombre: "vieja", aleatorio: () => 0.5, sinSecado: true });
    expect((e.info() as { capacidades: string[] }).capacidades).not.toContain("secado");
    expect(e.funciones.secado).toBeUndefined();
    expect(e.funcionesSoportadas()).not.toContain("secado");
  });

  it("por la red: ni el modo manual ni un límite pasado", async () => {
    const sim = await arrancarSimulador({ nombre: "caja1", host: "127.0.0.1", reloj: false, aleatorio: () => 0.5, claveOta: CLAVE, ...CON_SECADO });
    try {
      const cliente = new ClienteEstacion(`127.0.0.1:${sim.puerto}`, { versionApi: 1 });
      const codigo = (p: Promise<unknown>) => p.then(() => "ok", (e: ErrorEstacion) => `${e.estadoHttp}`);
      expect(await codigo(cliente.cambiarManual({ [ID]: "encendido" } as never, CLAVE))).toBe("422");
      expect(await codigo(cliente.cambiarFunciones({ secado: { max_s: 7201 } }))).toBe("422");
      expect(await codigo(cliente.cambiarFunciones({ secado: { pausa_s: 60 } }))).toBe("422");
      expect((await cliente.funciones()).secado).toEqual(SECADO_DE_FABRICA);
      expect((await cliente.cambiarFunciones({ secado: { orden: "a_la_vez" } })).secado).toEqual({ ...SECADO_DE_FABRICA, orden: "a_la_vez" });
      expect((await cliente.composicion()).salidas[ID]).toMatchObject({ funcion: "secado", pin: 16 });
    } finally {
      await sim.parar();
    }
  });
});

describe("lo que se ve", () => {
  const contexto = (e: EstacionSimulada) => contextoDe(estadoDe(e), e.consignas, e.funciones);
  const explicacion = (e: EstacionSimulada) => explicarActuador(ID, secador(e), contexto(e));

  it("cada motivo, dicho para la persona", () => {
    const e = caja();
    expect(explicacion(e).frase).toBe("Parado: seca cuando la humedad (90 %) pasa de su máximo de 92 %");
    expect(motivoBreve(ID, secador(e))).toBe("por debajo del máximo");
    aire(e, 95, 30);
    expect(explicacion(e)).toMatchObject({ frase: expect.stringContaining("Secando"), tono: "activo" });
    aire(e, 80, 5);
    aire(e, 95, 5);
    expect(explicacion(e).frase).toContain("su compresor descansa");
    const primero = caja({ orden: "ventilar_primero" });
    aire(primero, 95, 20);
    expect(explicacion(primero).frase).toContain("primero se ventila");
    const terco = caja({ max_s: 300, pausa_s: 180 });
    aire(terco, 95, 1700);
    expect(explicacion(terco)).toMatchObject({ frase: expect.stringContaining("no consigue bajar la humedad"), tono: "alerta" });
  });

  it("está en el dibujo de la caja, y el menú no ofrece el parpadeo", () => {
    const e = caja();
    aire(e, 95, 10);
    const esquema = esquemaDeEstado(estadoDe(e), contexto(e));
    expect(esquema.piezas.find((p) => p.id === ID)).toMatchObject({ clase: "secado", estado: "encendido" });
    const estacion = { capacidades: (e.info() as { capacidades: string[] }).capacidades } as Parameters<typeof opcionesSalida>[0];
    expect(opcionesSalida(estacion, estadoDe(e), "conectada", ID)).toMatchObject({ manual: null, prueba: { sinParpadeo: true } });
    aire(e, 80, 3);
    expect(impedimentoPrueba(estadoDe(e), ID, true)).toMatch(/atomizador encendido|compresor descansa/);
  });

  it("el formulario avisa si las consignas no tienen humedad máxima", () => {
    const pintar = (maxima_pct: number | null, conVentilador = true) =>
      renderToStaticMarkup(createElement(FormularioSecado, { estacionId: 1, funciones: caja({ orden: "ventilar_primero" }).funciones, maxima_pct, conVentilador }));
    expect(pintar(null)).toContain("data-sin-maxima");
    expect(pintar(92)).toContain("92 %");
    expect(pintar(92)).not.toContain("data-sin-maxima");
    expect(pintar(92, false)).toContain("no lleva ventilador de extracción");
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
  const vivoDe = (e: EstacionSimulada) =>
    ({
      estacionId: estacion.id,
      estado: estadoDe(e),
      consignas: structuredClone(e.consignas),
      funciones: e.funciones,
      ultimaRespuesta: reloj,
      consignasLeidas: reloj,
      ultimoIntento: reloj,
      error: null,
      avisoGrave: null,
    }) as EstadoVivo;

  it("avisa de que no consigue bajar la humedad, sin darlo por grave, y se resuelve sola", () => {
    const motor = new MotorAlertas({ db, ahora: () => reloj, env: {} });
    const evaluar = (e: EstacionSimulada) => {
      reloj += 30_000;
      const vivo = vivoDe(e);
      motor.evaluar([{ estacion, vivo, conexion: conexionDe(vivo, reloj) }], reloj);
      return alertasActivas(estacion.id, db).filter((a) => a.regla === "fallo_sensor" && a.clave === ID);
    };
    const e = caja({ max_s: 300, pausa_s: 180 });
    expect(evaluar(e)).toEqual([]);
    aire(e, 95, 1700);
    expect(evaluar(e)).toMatchObject([{ gravedad: "aviso", titulo: expect.stringContaining("no consigue bajar la humedad") }]);
    aire(e, 80, 2400);
    evaluar(e);
    expect(evaluar(e)).toEqual([]);
  });

  it("/api/v1 y las entidades de Home Assistant, solo en la caja que lo lleva", () => {
    const fuente = (x: EstacionSimulada) => ({ vivo: () => vivoDe(x) });
    const claves = (x: EstacionSimulada) =>
      gruposDeEntidades(equiposDeEstaciones(fuente(x), db))[0].entidades.map((s) => s.unique_id.replace(/^setops_[0-9a-f]+_/, "")).filter((c) => /secado|deshum/.test(c));
    const e = caja({ max_s: 300, pausa_s: 180 });
    expect(detalleEstacion(estacion.id, fuente(e), AHORA, db, ZONA)!.secado).toEqual({ encendido: false, motivo: "en_consigna", sin_efecto: false });
    aire(e, 95, 1700);
    expect(detalleEstacion(estacion.id, fuente(e), AHORA, db, ZONA)!.secado).toMatchObject({ sin_efecto: true });
    expect(claves(e)).toEqual([ID, "secado_sin_efecto"]);
    const sin = new EstacionSimulada({ nombre: "caja1", aleatorio: () => 0.5 });
    sin.paso(5);
    expect(claves(sin)).toEqual([]);
    expect(detalleEstacion(estacion.id, fuente(sin), AHORA, db, ZONA)!.secado).toBeNull();
  });
});

describe("cableado", () => {
  it("se añade con su relé, uno como mucho, y avisa del firmware y de la humedad máxima", () => {
    const base = parametrosDe(configuracionDe("base"));
    const leer = (s: string) => leerConfigurador(Object.fromEntries(new URLSearchParams(s)));
    const anadir = (s: string) => aplicarAccion(leer(s).configuracion, { accion: "anadir", nueva: "secado" })!;
    const configuracion = anadir(`${base}`);
    const { avisos } = leer(`${parametrosDe(configuracion)}`);
    expect(configuracion.salidas.at(-1)).toMatchObject({ id: ID, funcion: "secado", pwm: false });
    expect(validarConfiguracion(configuracion)).toEqual([]);
    expect(avisos.join(" ")).toMatch(/0\.39\.0.*humedad máxima/);
    expect(validarConfiguracion(anadir(`${parametrosDe(configuracion)}`))).toMatchObject([
      { campo: "n", mensaje: "Como mucho un deshumidificador por caja." },
    ]);
  });
});
