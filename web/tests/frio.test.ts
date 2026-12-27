// El aparato de frío (docs/api.md, capacidad `frio`, firmware 0.40.0) en la web y en el simulador: los
// límites copiados del firmware, cuándo enfría y cuándo no, los mínimos del compresor, cada salvaguarda
// en la caja simulada, el guardado que entiende un firmware anterior, lo que se explica y se avisa, la
// API, Home Assistant y el cableado.

import type { DatabaseSync } from "node:sqlite";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { FormularioFrio } from "@/app/componentes/formulario-frio";
import { MotorAlertas, alertasActivas } from "@/lib/alertas";
import { ClienteEstacion, comprobarEstado, type ErrorEstacion } from "@/lib/api-estacion/cliente";
import { cambioDeModelo, combinarModelo, leerModeloGuardado, modeloParaGuardar, validarModelo } from "@/lib/api-estacion/composicion";
import { combinarYValidar } from "@/lib/api-estacion/consignas";
import { FRIO_DE_FABRICA, FRIO_MINIMO_ENCENDIDO_S, FRIO_REPOSO_COMPRESOR_S, FRIO_SUELO_C, validarFrio } from "@/lib/api-estacion/frio";
import { validarPrueba } from "@/lib/api-estacion/prueba";
import { FUNCIONES_BASICAS, FUNCIONES_CON_CAPACIDAD, type EstadoEstacion, type ParamFrio } from "@/lib/api-estacion/tipos";
import { detalleEstacion } from "@/lib/api-v1";
import { aplicarAccion, leerConfigurador, parametrosDe, validarConfiguracion } from "@/lib/cableado/configurador";
import { configuracionDe } from "@/lib/cableado/datos";
import { leerFormularioCompleto } from "@/lib/composicion-formulario";
import { abrirBaseDeDatos } from "@/lib/db";
import { esquemaDeEstado } from "@/lib/esquema-caja";
import { guardarEstacion, type Estacion } from "@/lib/estaciones";
import { contextoDe, explicarActuador, motivoBreve } from "@/lib/explicacion";
import { leerGrupoFunciones, valoresFuncionesDe, type ValoresFrio } from "@/lib/funciones-formulario";
import { gruposDeEntidades } from "@/lib/home-assistant";
import { equiposDeEstaciones } from "@/lib/integraciones";
import { impedimentoPrueba, opcionesSalida } from "@/lib/menu-salida";
import { avisosDe, conexionDe, type EstadoVivo } from "@/lib/recolector";
import { EstacionSimulada, arrancarSimulador, type OpcionesSimulador } from "../simulador/estacion-simulada";

const compartida = vi.hoisted(() => ({ db: null as DatabaseSync | null }));
vi.mock("@/lib/db", async (original) => ({
  ...(await original<typeof import("@/lib/db")>()),
  db: () => compartida.db!,
}));
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));

const ZONA = "Europe/Madrid";
const AHORA = Date.UTC(2026, 11, 7, 11, 0, 0);
const CLAVE = "clave-de-pruebas";
const ID = "frio";
const CON_FRIO = { salidasExtra: [{ id: ID, funcion: "frio" as const, pin: 16 }] };
const SIN_COMPRESOR = { salidasExtra: [{ ...CON_FRIO.salidasExtra[0], aparato: "otro" as const }] };
const MAXIMA = 26;
const FUNCIONES = [...FUNCIONES_BASICAS, ...FUNCIONES_CON_CAPACIDAD];

/** Una caja con aparato de frío y temperatura máxima, con el compresor ya descansado. */
function caja(frio: Partial<ParamFrio> = {}, opciones: Partial<OpcionesSimulador> = {}, maxima: number | null = MAXIMA): EstacionSimulada {
  const e = new EstacionSimulada({ nombre: "caja1", aleatorio: () => 0.5, ...CON_FRIO, ...opciones });
  e.funciones.frio = { ...FRIO_DE_FABRICA, orden: "solo_enfriar", ...frio };
  e.consignas.temperatura = { ...e.consignas.temperatura, objetivo_c: 21, banda_c: 1.5, maxima_c: maxima };
  // Lo que ventila por su cuenta no entra en estas pruebas.
  e.consignas.renovacion.regular = false;
  aire(e, 22, 200);
  return e;
}
/** Pasa `segundos` con la caja clavada en esa temperatura. Devuelve los que ha estado enfriando. */
function aire(e: EstacionSimulada, temperatura: number, segundos: number, humedad = 90): number {
  let enfriando = 0;
  for (let s = 0; s < segundos; s++) {
    e.temperatura_c = temperatura;
    e.humedad_pct = humedad;
    e.co2_ppm = 500;
    e.paso(1);
    const a = actuadores(e);
    // Lo que no puede pasar nunca, en todos los segundos de todas las pruebas.
    if (a[ID]?.encendido) {
      enfriando++;
      expect(a.calentador.encendido).toBe(false);
      expect(temperatura).toBeGreaterThan(FRIO_SUELO_C);
    }
  }
  return enfriando;
}
const actuadores = (e: EstacionSimulada) => (e.estado() as EstadoEstacion).actuadores;
const estadoDe = (e: EstacionSimulada) => comprobarEstado(structuredClone(e.estado()));
const frio = (e: EstacionSimulada) => estadoDe(e).actuadores[ID];
const fallos = (e: EstacionSimulada) => estadoDe(e).fallos.map((f) => `${f.sensor}:${f.codigo}`);

describe("límites: los mismos que el firmware", () => {
  it("el máximo encendido y la pausa, dentro de sus topes; los mínimos del compresor y el suelo son fijos", () => {
    const campos = (s: Partial<ParamFrio>) => validarFrio({ ...FRIO_DE_FABRICA, ...s }).map((d) => d.campo);
    expect(FRIO_DE_FABRICA).toEqual({ orden: "ventilar_primero", max_s: 3600, pausa_s: 600 });
    expect([FRIO_REPOSO_COMPRESOR_S, FRIO_MINIMO_ENCENDIDO_S, FRIO_SUELO_C]).toEqual([180, 120, 8]);
    expect(campos({})).toEqual([]);
    expect(campos({ max_s: 7200, pausa_s: 180 })).toEqual([]);
    expect(campos({ max_s: 7201 })).toEqual(["frio.max_s"]);
    expect(campos({ max_s: 299 })).toEqual(["frio.max_s"]);
    expect(campos({ pausa_s: 179 })).toEqual(["frio.pausa_s"]);
  });

  it("el formulario no deja pasarlos y manda solo lo tocado", () => {
    const vistos = structuredClone(caja().funciones);
    const leer = (cambio: Partial<ValoresFrio>) => leerGrupoFunciones("frio", { ...valoresFuncionesDe(vistos).frio, ...cambio }, vistos);
    expect(leer({ orden: "a_la_vez", max_min: "30" })).toMatchObject({ ok: true, cambio: { frio: { orden: "a_la_vez", max_s: 1800 } } });
    expect(leer({ max_min: "121" })).toMatchObject({ ok: false, detalles: [{ campo: "frio.max_s" }] });
    expect(leer({ pausa_min: "2" })).toMatchObject({ ok: false, detalles: [{ campo: "frio.pausa_s" }] });
    expect(leer({ orden: "solo_secar" })).toMatchObject({ ok: false, detalles: [{ campo: "frio.orden" }] });
  });

  it("la temperatura máxima deja sitio al calentador: banda muerta validada", () => {
    const { consignas } = caja();
    const poner = (maxima_c: number) => combinarYValidar(consignas, { temperatura: { maxima_c } }).ok;
    expect(poner(21 + 1.5 + 1)).toBe(true);
    expect(poner(21 + 1.5 + 0.9)).toBe(false);
  });
});

describe("la composición", () => {
  const modelo = () => structuredClone(caja({}, { salidasExtra: [...CON_FRIO.salidasExtra, { id: "luz", funcion: "luz", pin: 17 }] }).modelo);
  const alcance = { pines: true, extras: true, funciones: FUNCIONES, regulables: true };

  it("uno por caja, y el tipo de aparato solo en él y con uno de sus dos valores", () => {
    const m = modelo();
    expect(validarModelo(m, FUNCIONES)).toEqual([]);
    const poner = (salidas: object) => combinarModelo(m, { salidas }, alcance);
    expect(poner({ frio: { aparato: "otro" } })).toMatchObject({ ok: true });
    const motivo = (salidas: object) => {
      const r = poner(salidas);
      return r.ok ? null : r.detalles.map((d) => `${d.campo}: ${d.motivo}`).join();
    };
    expect(motivo({ frio: { aparato: "peltier" } })).toBe("salidas.frio.aparato: debe ser compresor u otro");
    expect(motivo({ luz: { aparato: "compresor" } })).toBe("salidas.luz.aparato: solo lo llevan las salidas de frio");
    expect(motivo({ nevera: { funcion: "frio", pin: 18 } })).toBe("salidas.nevera.funcion: como mucho una salida de frio");
    // Un firmware sin la función no conoce el campo.
    const viejo = combinarModelo(modelo(), { salidas: { luz: { aparato: "otro" } } }, { ...alcance, funciones: FUNCIONES.filter((f) => f !== "frio") });
    expect(viejo).toMatchObject({ ok: false, detalles: [{ motivo: "campo desconocido" }] });
  });

  it("se guarda, y un firmware anterior conserva todo lo demás", () => {
    const m = modelo();
    m.salidas.find((s) => s.id === ID)!.aparato = "otro";
    const guardado = JSON.parse(JSON.stringify(modeloParaGuardar(m)));
    const leer = (funciones: readonly string[], v: unknown = guardado) => leerModeloGuardado(v, [], funciones)!.salidas.slice(4);
    expect(leer(FUNCIONES).map((s) => [s.id, s.aparato])).toEqual([[ID, "otro"], ["luz", undefined]]);
    expect(guardado.extras.map((s: { funcion: string }) => s.funcion)).toEqual(["luz"]);
    expect(leer(FUNCIONES.filter((f) => f !== "frio")).map((s) => s.id)).toEqual(["luz"]);
    // Un aparato que no se entiende se trata como un compresor.
    guardado.extras_nuevas[0].aparato = "absorcion";
    expect(leer(FUNCIONES)[0].aparato).toBe("compresor");
  });

  it("el formulario manda el cambio de aparato, y solo él", () => {
    const m = modelo();
    const datos = new FormData();
    const leido = (aparato: string) => {
      datos.set(`aparato_${ID}`, aparato);
      return cambioDeModelo(m, leerFormularioCompleto(datos, m)!.modelo);
    };
    expect(leido("otro")).toEqual({ salidas: { frio: { aparato: "otro" } } });
    expect(leido("compresor")).toBeNull();
  });
});

describe("la caja simulada", () => {
  it("enfría al pasar de la máxima y para una banda por debajo; sin máxima, nunca", () => {
    const e = caja();
    expect(aire(e, MAXIMA, 60)).toBe(0);
    expect(frio(e).motivo).toBe("en_consigna");
    expect(aire(e, MAXIMA + 1, 60)).toBeGreaterThan(55);
    expect(frio(e)).toMatchObject({ encendido: true, motivo: "temperatura_alta" });
    expect(aire(e, 25, 120)).toBe(120);
    aire(e, 24.2, 5);
    expect(frio(e).encendido).toBe(false);

    const sin = caja({}, {}, null);
    expect(aire(sin, 35, 600)).toBe(0);
    expect(frio(sin).motivo).toBe("sin_regular");
  });

  it("con compresor: 3 min apagado, 2 min encendido como poco, y lo mismo tras un reinicio", () => {
    const e = caja();
    aire(e, 28, 30);
    // Ya ha bajado, pero cumple sus dos minutos.
    const resto = aire(e, 22, 200);
    expect(resto + 30).toBeGreaterThanOrEqual(FRIO_MINIMO_ENCENDIDO_S - 2);
    expect(resto + 30).toBeLessThanOrEqual(FRIO_MINIMO_ENCENDIDO_S + 2);
    aire(e, 28, 170);
    aire(e, 28, 200);
    expect(frio(e).encendido).toBe(true);
    aire(e, 22, 2);
    expect(aire(e, 28, 170)).toBe(0);
    expect(frio(e).motivo).toBe("reposo");
    expect(frio(e).bloqueo_restante_s).toBeGreaterThan(0);
    expect(aire(e, 28, 30)).toBeGreaterThan(0);
    e.reiniciar("software");
    expect(aire(e, 28, 175)).toBe(0);
    expect(aire(e, 28, 30)).toBeGreaterThan(0);
  });

  it("en un vaivén, cada tramo cumple los dos mínimos", () => {
    const e = caja({ orden: "a_la_vez", max_s: 700 });
    let desde = -1;
    let antes = false;
    let tramos = 0;
    for (let s = 0; s < 4 * 3600; s++) {
      aire(e, Math.floor(s / (7 + Math.floor(s / 1500) * 23)) % 2 === 0 ? 27 : 24, 1);
      const ahora = actuadores(e)[ID].encendido;
      if (ahora === antes) continue;
      if (desde >= 0) expect(s - desde, `${s}`).toBeGreaterThanOrEqual(antes ? FRIO_MINIMO_ENCENDIDO_S : FRIO_REPOSO_COMPRESOR_S);
      desde = s;
      antes = ahora;
      tramos++;
    }
    expect(tramos).toBeGreaterThan(20);
  });

  it("sin compresor no lleva esos mínimos", () => {
    const e = caja({}, SIN_COMPRESOR);
    expect(aire(e, 28, 10)).toBe(10);
    expect(aire(e, 22, 10)).toBe(0);
    expect(aire(e, 28, 10)).toBe(10);
  });

  it("agota su tiempo máximo y hace la pausa; a la tercera sin bajar deja de insistir media hora y avisa", () => {
    const e = caja({ max_s: 300, pausa_s: 200 });
    expect(aire(e, 28, 320)).toBeLessThanOrEqual(301);
    expect(frio(e)).toMatchObject({ encendido: false, motivo: "tiempo_maximo" });
    aire(e, 28, 1300);
    expect(frio(e)).toMatchObject({ encendido: false, motivo: "sin_efecto" });
    expect(frio(e).bloqueo_restante_s).toBeGreaterThan(1200);
    expect(fallos(e)).toContain(`${ID}:sin_efecto`);
    expect(aire(e, 28, 900)).toBe(0);
    // Al bajar del todo la temperatura, se olvida.
    aire(e, 22, 2400);
    expect(fallos(e)).not.toContain(`${ID}:sin_efecto`);
  });

  it("los tres órdenes: primero ventilar, solo enfriar y a la vez", () => {
    const primero = caja({ orden: "ventilar_primero" });
    aire(primero, 28, 20);
    expect(actuadores(primero).ventilador).toMatchObject({ encendido: true, motivo: "temperatura_alta" });
    expect(frio(primero)).toMatchObject({ encendido: false, motivo: "ventilando" });
    expect(aire(primero, 28, 2 * primero.consignas.tiempos_maximos.ventilador_s + 700)).toBeGreaterThan(0);
    expect(actuadores(primero).ventilador.encendido).toBe(false);

    const solo = caja({ orden: "solo_enfriar" });
    aire(solo, 28, 20);
    expect([actuadores(solo).ventilador.encendido, frio(solo).encendido]).toEqual([false, true]);

    const juntos = caja({ orden: "a_la_vez" });
    aire(juntos, 28, 20);
    expect([actuadores(juntos).ventilador.encendido, frio(juntos).encendido]).toEqual([true, true]);

    // Sin ventilador no hay a quién esperar.
    const sinVentilador = caja({ orden: "ventilar_primero" }, { sinVentilador: true });
    aire(sinVentilador, 28, 20);
    expect(frio(sinVentilador).encendido).toBe(true);
  });

  it("nunca a la vez que el calentador: ni por el lazo, ni a mano, ni en prueba", () => {
    const e = caja();
    let calienta = 0;
    let enfria = 0;
    for (let s = 0; s < 3 * 3600; s++) {
      // Un vaivén que cruza el objetivo y la máxima; `aire` comprueba que no coinciden.
      enfria += aire(e, 22 + 7 * Math.sin(s / 400), 1);
      calienta += actuadores(e).calentador.encendido ? 1 : 0;
    }
    expect(Math.min(calienta, enfria)).toBeGreaterThan(300);
    aire(e, 22, 400);
    aire(e, 28, 30);
    expect(frio(e).encendido).toBe(true);
    e.cambiarManual({ calentador: "encendido" });
    aire(e, 28, 2);
    expect(actuadores(e).calentador.encendido).toBe(true);
    expect(frio(e)).toMatchObject({ encendido: false, motivo: "calentando" });
    expect(e.probar(ID, 3)).toMatchObject({ codigo: "con_calor" });
  });

  it("el calentador del lazo espera a que el compresor cumpla su mínimo", () => {
    const e = caja();
    aire(e, 28, 20);
    // Un cambio de consignas pide calor con el compresor recién arrancado.
    Object.assign(e.consignas.temperatura, { objetivo_c: 30, maxima_c: 35 });
    aire(e, 27, 60);
    expect([frio(e).motivo, actuadores(e).calentador.encendido]).toEqual(["minimo_compresor", false]);
    aire(e, 27, 60);
    expect([frio(e).encendido, actuadores(e).calentador.encendido]).toEqual([false, true]);
  });

  it("no enfría a 8 °C o menos aunque lo pida la consigna", () => {
    const e = caja();
    Object.assign(e.consignas.temperatura, { objetivo_c: 5, banda_c: 1, maxima_c: 8 });
    aire(e, 9, 10);
    expect(frio(e).encendido).toBe(true);
    expect(aire(e, 8, 5)).toBe(0);
    expect(frio(e).motivo).toBe("temperatura_minima");
    expect(aire(e, 8.4, 600)).toBe(0);
    expect(aire(e, 9, 10)).toBe(10);
  });

  it("apagado con el SHT45 caído, en pausa y fuera de servicio, sin esperar al mínimo", () => {
    const enfriando = () => {
      const e = caja();
      aire(e, 28, 30);
      expect(frio(e).encendido).toBe(true);
      return e;
    };
    const roto = enfriando();
    roto.fallar("sht45", true);
    aire(roto, 28, 60);
    expect(frio(roto)).toMatchObject({ encendido: false, motivo: "fallo_sensor" });
    const pausada = enfriando();
    pausada.pausar(3600);
    expect(aire(pausada, 28, 600)).toBe(0);
    const fuera = enfriando();
    fuera.cambiarServicio(true);
    expect(aire(fuera, 28, 600)).toBe(0);
  });

  it("la prueba son 5 s, de una sola vez y con el compresor descansado", () => {
    const e = caja();
    const pedir = (duracion_s: number, repeticiones: number) => validarPrueba({ actuador: ID, duracion_s, repeticiones }, e.salidasProbables()).ok;
    expect([pedir(5, 1), pedir(6, 1), pedir(1, 2)]).toEqual([true, false, false]);
    expect(e.probar(ID, 5)).not.toHaveProperty("codigo");
    expect(aire(e, 22, 20)).toBeLessThanOrEqual(5);
    expect(e.probar(ID, 5)).toMatchObject({ codigo: "bloqueado" });
    aire(e, 22, 180);
    expect(e.probar(ID, 5)).not.toHaveProperty("codigo");
  });

  it("el escenario del exterior caluroso enfría y devuelve la caja bajo la máxima; averiado, acaba avisando", () => {
    for (const fisica of ["juguete", "realista"] as const) {
      const e = new EstacionSimulada({ nombre: "caja1", aleatorio: () => 0.5, escenario: "exterior-caluroso", fisica });
      let enfria = 0;
      let bien = 0;
      for (let s = 0; s < 6 * 3600; s++) {
        e.paso(1);
        enfria += actuadores(e)[ID].encendido ? 1 : 0;
        bien += e.temperatura_c < MAXIMA ? 1 : 0;
      }
      expect(enfria, fisica).toBeGreaterThan(600);
      // Sin él, la caja pasa de la máxima en minutos y se queda en los 32 °C de fuera.
      expect(bien, fisica).toBeGreaterThan(1800);
      expect(fallos(e), fisica).toEqual([]);
      e.frioAveriado = true;
      let avisa = false;
      for (let s = 0; s < 8 * 3600 && !avisa; s++) {
        e.paso(1);
        if (s % 60 === 0) avisa = fallos(e).includes(`${ID}:sin_efecto`);
      }
      expect(avisa, fisica).toBe(true);
    }
  });

  it("un firmware anterior no lo tiene", () => {
    for (const opciones of [{ sinFrio: true }, { sinSecado: true }]) {
      const e = new EstacionSimulada({ nombre: "vieja", aleatorio: () => 0.5, ...opciones });
      expect((e.info() as { capacidades: string[] }).capacidades).not.toContain("frio");
      expect(e.funciones.frio).toBeUndefined();
      expect(e.funcionesSoportadas()).not.toContain("frio");
    }
  });

  it("por la red: el aparato, los límites y ningún modo manual", async () => {
    const sim = await arrancarSimulador({ nombre: "caja1", host: "127.0.0.1", reloj: false, aleatorio: () => 0.5, claveOta: CLAVE, ...SIN_COMPRESOR });
    try {
      const cliente = new ClienteEstacion(`127.0.0.1:${sim.puerto}`, { versionApi: 1 });
      const codigo = (p: Promise<unknown>) => p.then(() => "ok", (e: ErrorEstacion) => `${e.estadoHttp}`);
      expect(await codigo(cliente.cambiarManual({ [ID]: "encendido" } as never, CLAVE))).toBe("422");
      expect(await codigo(cliente.cambiarFunciones({ frio: { max_s: 7201 } }))).toBe("422");
      expect(await codigo(cliente.cambiarFunciones({ frio: { pausa_s: 60 } }))).toBe("422");
      expect((await cliente.funciones()).frio).toEqual(FRIO_DE_FABRICA);
      expect((await cliente.cambiarFunciones({ frio: { orden: "a_la_vez" } })).frio).toEqual({ ...FRIO_DE_FABRICA, orden: "a_la_vez" });
      expect((await cliente.composicion()).salidas[ID]).toMatchObject({ funcion: "frio", pin: 16, aparato: "otro" });
    } finally {
      await sim.parar();
    }
  });
});

describe("lo que se ve", () => {
  const contexto = (e: EstacionSimulada) => contextoDe(estadoDe(e), e.consignas, e.funciones);
  const explicacion = (e: EstacionSimulada) => explicarActuador(ID, frio(e), contexto(e));

  it("cada motivo, dicho para la persona", () => {
    const e = caja();
    expect(explicacion(e).frase).toBe("Parado: enfría cuando la temperatura (22 °C) pasa de su máximo de 26 °C");
    expect(motivoBreve(ID, frio(e))).toBe("por debajo del máximo");
    // Con «solo enfriar», el ventilador ya no habla de la temperatura máxima.
    expect(explicarActuador("ventilador", estadoDe(e).actuadores.ventilador, contexto(e)).frase).not.toContain("26 °C");
    aire(e, 28, 30);
    expect(explicacion(e)).toMatchObject({ frase: expect.stringContaining("Enfriando"), tono: "activo" });
    aire(e, 22, 5);
    expect(explicacion(e).frase).toContain("su compresor gira al menos 2 min");
    aire(e, 22, 120);
    aire(e, 28, 5);
    expect(explicacion(e).frase).toContain("su compresor descansa");
    const primero = caja({ orden: "ventilar_primero" });
    aire(primero, 28, 20);
    expect(explicacion(primero).frase).toContain("primero se ventila");
    const terco = caja({ max_s: 300, pausa_s: 180 });
    aire(terco, 28, 1700);
    expect(explicacion(terco)).toMatchObject({ frase: expect.stringContaining("no consigue bajar la temperatura"), tono: "alerta" });
  });

  it("está en el dibujo de la caja, y el menú no ofrece el parpadeo", () => {
    const e = caja();
    aire(e, 28, 10);
    const esquema = esquemaDeEstado(estadoDe(e), contexto(e));
    expect(esquema.piezas.find((p) => p.id === ID)).toMatchObject({ clase: "frio", nombre: "Frío", estado: "encendido" });
    const estacion = { capacidades: (e.info() as { capacidades: string[] }).capacidades } as Parameters<typeof opcionesSalida>[0];
    expect(opcionesSalida(estacion, estadoDe(e), "conectada", ID)).toMatchObject({ manual: null, prueba: { sinParpadeo: true } });
    e.cambiarManual({ calentador: "encendido" });
    aire(e, 22, 3);
    expect(impedimentoPrueba(estadoDe(e), ID, true)).toBe("hay un calentador encendido");
  });

  it("el formulario avisa si las consignas no tienen temperatura máxima", () => {
    const pintar = (maxima_c: number | null, conVentilador = true) =>
      renderToStaticMarkup(createElement(FormularioFrio, { estacionId: 1, funciones: caja({ orden: "ventilar_primero" }).funciones, maxima_c, conVentilador }));
    expect(pintar(null)).toContain("data-sin-maxima");
    expect(pintar(26)).toContain("26 °C");
    expect(pintar(26)).not.toContain("data-sin-maxima");
    expect(pintar(26, false)).toContain("no lleva ventilador de extracción");
  });
});

describe("avisos, alertas, API y Home Assistant", () => {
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

  it("avisa si la caja se acerca a su punto de rocío, antes que en una sin aparato de frío", () => {
    const condensacion = (e: EstacionSimulada) => avisosDe(vivoDe(e), reloj).find((a) => a.tipo === "condensacion")?.mensaje;
    const e = caja();
    aire(e, 22, 5, 91); // rocío ≈ 20,5 °C: a 1,5 °C
    expect(condensacion(e)).toContain("punto de rocío");
    aire(e, 22, 5, 70);
    expect(condensacion(e)).toBeUndefined();
    const sin = new EstacionSimulada({ nombre: "caja1", aleatorio: () => 0.5 });
    aire(sin, 22, 5, 91);
    expect(condensacion(sin)).toBeUndefined();
  });

  it("avisa de que no consigue bajar la temperatura, sin darlo por grave, y se resuelve sola", () => {
    const motor = new MotorAlertas({ db, ahora: () => reloj, env: {} });
    const evaluar = (e: EstacionSimulada) => {
      reloj += 30_000;
      const vivo = vivoDe(e);
      motor.evaluar([{ estacion, vivo, conexion: conexionDe(vivo, reloj) }], reloj);
      return alertasActivas(estacion.id, db).filter((a) => a.regla === "fallo_sensor" && a.clave === ID);
    };
    const e = caja({ max_s: 300, pausa_s: 180 });
    expect(evaluar(e)).toEqual([]);
    aire(e, 28, 1700);
    expect(evaluar(e)).toMatchObject([{ gravedad: "aviso", titulo: expect.stringContaining("no consigue bajar la temperatura") }]);
    aire(e, 22, 2400);
    evaluar(e);
    expect(evaluar(e)).toEqual([]);
  });

  it("/api/v1 y las entidades de Home Assistant, solo en la caja que lo lleva", () => {
    const fuente = (x: EstacionSimulada) => ({ vivo: () => vivoDe(x) });
    const claves = (x: EstacionSimulada) =>
      gruposDeEntidades(equiposDeEstaciones(fuente(x), db))[0].entidades.map((s) => s.unique_id.replace(/^setops_[0-9a-f]+_/, "")).filter((c) => /frio/.test(c));
    const e = caja({ max_s: 300, pausa_s: 180 });
    expect(detalleEstacion(estacion.id, fuente(e), AHORA, db, ZONA)!.frio).toEqual({ encendido: false, motivo: "en_consigna", sin_efecto: false });
    aire(e, 28, 1700);
    expect(detalleEstacion(estacion.id, fuente(e), AHORA, db, ZONA)!.frio).toMatchObject({ sin_efecto: true });
    expect(claves(e)).toEqual([ID, "frio_sin_efecto"]);
    const sin = new EstacionSimulada({ nombre: "caja1", aleatorio: () => 0.5 });
    sin.paso(5);
    expect(claves(sin)).toEqual([]);
    expect(detalleEstacion(estacion.id, fuente(sin), AHORA, db, ZONA)!.frio).toBeNull();
  });
});

describe("cableado", () => {
  it("se añade con su enchufe con contactor, uno como mucho, y avisa del firmware y de la temperatura máxima", () => {
    const base = parametrosDe(configuracionDe("base"));
    const leer = (s: string) => leerConfigurador(Object.fromEntries(new URLSearchParams(s)));
    const anadir = (s: string) => aplicarAccion(leer(s).configuracion, { accion: "anadir", nueva: "frio" })!;
    const configuracion = anadir(`${base}`);
    const { avisos } = leer(`${parametrosDe(configuracion)}`);
    expect(configuracion.salidas.at(-1)).toMatchObject({ id: ID, funcion: "frio", pwm: false, carga: "enchufe-frio" });
    expect(validarConfiguracion(configuracion)).toEqual([]);
    expect(avisos.join(" ")).toMatch(/0\.40\.0.*temperatura máxima/);
    expect(validarConfiguracion(anadir(`${parametrosDe(configuracion)}`))).toMatchObject([
      { campo: "n", mensaje: "Como mucho un aparato de frío por caja." },
    ]);
  });
});
