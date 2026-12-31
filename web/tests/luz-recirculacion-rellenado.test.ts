// Luz con horario, recirculación del aire y bomba de rellenado (capacidades `luz`,
// `recirculacion` y `rellenado`, docs/api.md): la validación espejo de `/api/funciones`, el
// simulador con la lógica del firmware (horario, pausa, fuera de servicio, flotador roto,
// bloqueo persistente, rearme), el contrato por HTTP, la composición (la bomba exige el
// flotador), la prueba de salidas, las frases de cada salida, las alertas y el formulario.

import type { DatabaseSync } from "node:sqlite";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MotorAlertas, alertasActivas } from "@/lib/alertas";
import { ClienteEstacion, comprobarEstado, comprobarFunciones } from "@/lib/api-estacion/cliente";
import { combinarModelo, modeloDeFabrica } from "@/lib/api-estacion/composicion";
import { CONSIGNAS_DE_FABRICA, sinRafagas } from "@/lib/api-estacion/consignas";
import {
  CICLO_DE_FABRICA,
  FUNCIONES_DE_FABRICA,
  LUZ_REGULABLE_DE_FABRICA,
  combinarFunciones,
  duracionLuzMin,
  leerHoraMinuto,
  luzDentro,
  textoMinuto,
  validarFunciones,
} from "@/lib/api-estacion/funciones";
import { CO2_DE_FABRICA } from "@/lib/api-estacion/co2";
import { FRIO_DE_FABRICA } from "@/lib/api-estacion/frio";
import { horaDeLaWeb } from "@/lib/api-estacion/hora";
import { RIEGO_DE_FABRICA } from "@/lib/api-estacion/riego";
import { SECADO_DE_FABRICA } from "@/lib/api-estacion/secado";
import { pruebaMaxima_s, validarPrueba } from "@/lib/api-estacion/prueba";
import { BombaRellenado } from "@/lib/api-estacion/rellenado";
import type { EstadoActuador, EstadoEstacion, FuncionesEstacion } from "@/lib/api-estacion/tipos";
import { abrirBaseDeDatos } from "@/lib/db";
import { guardarEstacion } from "@/lib/estaciones";
import { contextoDe, explicarActuador } from "@/lib/explicacion";
import { leerGrupoFunciones, mensajeDeDetalleFunciones, valoresFuncionesDe } from "@/lib/funciones-formulario";
import { conexionDe, type EstadoVivo } from "@/lib/recolector";
import {
  EstacionSimulada,
  LLENADO_SIMULADO_S,
  arrancarSimulador,
  type OpcionesSimulador,
  type SimuladorEnMarcha,
} from "../simulador/estacion-simulada";

const MADRID = "Europe/Madrid";
/** 2026-12-07 06:59 UTC: las 07:59 en Madrid. */
const ANTES_DE_LAS_8 = Date.UTC(2026, 11, 7, 6, 59, 0);

const LUZ = { id: "luz_1", funcion: "luz", pin: 13 } as const;
const AIRE = { id: "aire", funcion: "recirculacion", pin: 16 } as const;
const BOMBA = { id: "bomba", funcion: "rellenado", pin: 14 } as const;

function estacion(opciones: Partial<OpcionesSimulador> = {}): EstacionSimulada {
  return new EstacionSimulada({ nombre: "x", aleatorio: () => 0.5, ...opciones });
}

function avanzar(e: EstacionSimulada, segundos: number): void {
  for (let s = 0; s < segundos; s++) e.paso(1);
}

const salida = (e: EstacionSimulada, id: string): EstadoActuador => e.estado().actuadores[id];

describe("parámetros de /api/funciones", () => {
  it("de fábrica valen, y el tramo de luz puede cruzar la medianoche", () => {
    expect(validarFunciones(FUNCIONES_DE_FABRICA, 600)).toEqual([]);
    const noche = { encender_min: 20 * 60, apagar_min: 8 * 60 };
    expect(duracionLuzMin(noche)).toBe(12 * 60);
    expect(luzDentro(noche, 23 * 60)).toBe(true);
    expect(luzDentro(noche, 7 * 60 + 59)).toBe(true);
    expect(luzDentro(noche, 8 * 60)).toBe(false);
    expect(luzDentro(FUNCIONES_DE_FABRICA.luz, 8 * 60)).toBe(true);
    expect(textoMinuto(8 * 60 + 5)).toBe("08:05");
    expect(leerHoraMinuto("8:05")).toBe(485);
    expect(leerHoraMinuto("24:00")).toBeNull();
  });

  it("combina como el firmware: parcial, todo o nada, rangos y reglas entre campos", () => {
    const ok = combinarFunciones(FUNCIONES_DE_FABRICA, { luz: { apagar_min: 21 * 60 } }, 600);
    expect(ok).toEqual({ ok: true, funciones: { ...FUNCIONES_DE_FABRICA, luz: { encender_min: 480, apagar_min: 1260 } } });
    const motivos = (c: unknown, max = 600) => {
      const r = combinarFunciones(FUNCIONES_DE_FABRICA, c, max);
      return r.ok ? [] : r.detalles.map((d) => `${d.campo}: ${d.motivo}`);
    };
    expect(motivos({ luz: { encender_min: 0, apagar_min: 0 } })).toEqual(["luz.apagar_min: la luz debe estar encendida entre 1 min y 20 h al día"]);
    expect(motivos({ luz: { encender_min: 0, apagar_min: 21 * 60 } })).toHaveLength(1);
    expect(motivos({ recirculacion: { periodo_s: 60, duracion_s: 60 } })).toEqual(["recirculacion.duracion_s: debe ser menor que periodo_s"]);
    expect(motivos({ recirculacion: { duracion_s: 300 } }, 240)).toEqual([
      "recirculacion.duracion_s: no puede pasar de tiempos_maximos.ventilador_s (240)",
    ]);
    expect(motivos({ rellenado: { max_s: 301 } })).toEqual(["rellenado.max_s: debe estar entre 5 y 300"]);
    expect(motivos({ rellenado: { rellenados_dia_max: 2.5 } })).toEqual(["rellenado.rellenados_dia_max: debe ser un número entero"]);
    expect(motivos({ recirculacion: { con_niebla: "si" } })).toEqual(["recirculacion.con_niebla: debe ser true o false"]);
    expect(motivos({ luz: { brillo: 3 }, riego: {} })).toEqual(["luz.brillo: campo desconocido", "riego: grupo desconocido"]);
  });

  it("el validador del cliente lee los tres grupos e ignora lo que no conoce", () => {
    expect(comprobarFunciones({ ...FUNCIONES_DE_FABRICA, otro: 1 })).toEqual(FUNCIONES_DE_FABRICA);
    expect(() => comprobarFunciones({ luz: FUNCIONES_DE_FABRICA.luz })).toThrow(/recirculacion/);
  });
});

describe("simulador: luz con horario", () => {
  it("sin hora queda apagada con sin_hora y el fallo hora; con hora, a su hora", () => {
    const e = estacion({ salidasExtra: [LUZ] });
    e.paso(1);
    expect(salida(e, "luz_1")).toMatchObject({ encendido: false, motivo: "sin_hora", funcion: "luz" });
    expect(e.estado().fallos).toContainEqual(expect.objectContaining({ sensor: "hora", codigo: "sin_hora", desde_s: 0 }));
    expect(e.estado().hora).toMatchObject({ valida: false, epoch_s: null });
    e.reloj.poner(horaDeLaWeb(ANTES_DE_LAS_8, MADRID), e.uptime_s);
    e.paso(1);
    expect(salida(e, "luz_1")).toMatchObject({ encendido: false, motivo: "fuera_de_horario" });
    expect(e.estado().fallos.some((f) => f.sensor === "hora")).toBe(false);
    avanzar(e, 60);
    expect(salida(e, "luz_1")).toMatchObject({ encendido: true, motivo: "horario" });
  });

  it("sigue encendida en la pausa de mantenimiento; fuera de servicio se apaga", () => {
    const e = estacion({ salidasExtra: [LUZ] });
    e.reloj.poner(horaDeLaWeb(ANTES_DE_LAS_8 + 2 * 3600_000, MADRID), 0);
    e.paso(1);
    expect(salida(e, "luz_1").encendido).toBe(true);
    e.pausar(600);
    e.paso(1);
    expect(salida(e, "luz_1")).toMatchObject({ encendido: true, motivo: "horario" });
    expect(salida(e, "atomizador_a").motivo).toBe("pausa");
    e.reanudar();
    e.cambiarServicio(true);
    e.paso(1);
    expect(salida(e, "luz_1")).toMatchObject({ encendido: false, motivo: "fuera_de_servicio" });
  });

  it("un reinicio pierde la hora y la apaga; un horario que cruza la medianoche se cumple", () => {
    const e = estacion({ salidasExtra: [LUZ] });
    e.funciones.luz = { encender_min: 20 * 60, apagar_min: 8 * 60 };
    e.reloj.poner(horaDeLaWeb(ANTES_DE_LAS_8, MADRID), 0);
    e.paso(1);
    expect(salida(e, "luz_1").motivo).toBe("horario");
    avanzar(e, 60);
    expect(salida(e, "luz_1").motivo).toBe("fuera_de_horario");
    e.reiniciar("caida_tension");
    e.paso(1);
    expect(salida(e, "luz_1").motivo).toBe("sin_hora");
  });
});

describe("simulador: recirculación", () => {
  it("un ciclo al arrancar, después mientras nebuliza y, sin con_niebla, parada entre ciclos", () => {
    const e = estacion({ salidasExtra: [AIRE] });
    e.ajustes.atomizadores_autoajuste = false; // niebla seguida
    e.paso(1);
    expect(salida(e, "aire")).toMatchObject({ encendido: true, motivo: "recirculacion", funcion: "recirculacion" });
    avanzar(e, 120);
    e.humedad_pct = 60;
    e.paso(1);
    // La humedad está por debajo de la consigna: los atomizadores nebulizan.
    expect(salida(e, "atomizador_a").encendido).toBe(true);
    expect(salida(e, "aire")).toMatchObject({ encendido: true, motivo: "niebla" });
    e.funciones.recirculacion.con_niebla = false;
    e.paso(1);
    expect(salida(e, "aire")).toMatchObject({ encendido: false, motivo: "en_consigna" });
  });

  it("no depende de los sensores y se apaga en la pausa", () => {
    const e = estacion({ salidasExtra: [AIRE], fallos: ["sht45", "scd40"] });
    e.paso(1);
    expect(salida(e, "aire").motivo).toBe("recirculacion");
    e.pausar(300);
    e.paso(1);
    expect(salida(e, "aire")).toMatchObject({ encendido: false, motivo: "pausa" });
  });
});

describe("recirculación continua", () => {
  const conContinua = (opciones: Partial<OpcionesSimulador> = {}) => {
    const e = estacion({ salidasExtra: [AIRE], ...opciones });
    e.funciones.recirculacion.continua = true;
    return e;
  };

  it("no para en 24 h y, al quitarla, vuelve a sus ciclos sin bloqueo", () => {
    const e = conContinua();
    let parada = 0;
    let ventiladorSeguido_s = 0;
    for (let s = 0; s < 86_400; s++) {
      e.paso(1);
      const a = salida(e, "aire");
      if (!a.encendido || a.motivo !== "continua" || a.bloqueo_restante_s !== 0) parada++;
      ventiladorSeguido_s = Math.max(ventiladorSeguido_s, salida(e, "ventilador").encendido_s);
    }
    expect(parada).toBe(0);
    // El ventilador de extracción sigue con el suyo.
    expect(ventiladorSeguido_s).toBeLessThanOrEqual(CONSIGNAS_DE_FABRICA.tiempos_maximos.ventilador_s);
    e.funciones.recirculacion.continua = false;
    e.paso(1);
    expect(salida(e, "aire")).toMatchObject({ encendido: true, motivo: "recirculacion", encendido_s: 0 });
    e.funciones.recirculacion.con_niebla = false;
    avanzar(e, 121);
    expect(salida(e, "aire")).toMatchObject({ encendido: false, motivo: "en_consigna", bloqueo_restante_s: 0 });
  });

  it("se apaga en la pausa y fuera de servicio, y su prueba no choca con el tiempo que llevaba", () => {
    const e = conContinua({ claveOta: "clave-de-prueba-1" });
    avanzar(e, 5000);
    e.probar("aire", 3);
    e.paso(1);
    expect(salida(e, "aire")).toMatchObject({ encendido: true, motivo: "prueba" });
    avanzar(e, 5);
    expect(salida(e, "aire")).toMatchObject({ encendido: true, motivo: "continua" });
    e.pausar(300);
    e.paso(1);
    expect(salida(e, "aire")).toMatchObject({ encendido: false, motivo: "pausa" });
    e.reanudar();
    e.paso(1);
    expect(salida(e, "aire").motivo).toBe("continua");
    e.cambiarServicio(true);
    e.paso(1);
    expect(salida(e, "aire")).toMatchObject({ encendido: false, motivo: "fuera_de_servicio" });
  });

  it("solo con la capacidad: un firmware anterior no la trae ni la admite", () => {
    const nueva = estacion();
    expect(nueva.info().capacidades).toContain("recirculacion_continua");
    expect(comprobarFunciones(nueva.funciones).recirculacion.continua).toBe(false);
    for (const opciones of [{ sinRecirculacionContinua: true }, { sinDesacuerdoClima: true }]) {
      const vieja = estacion(opciones);
      expect(vieja.info().capacidades).not.toContain("recirculacion_continua");
      expect(comprobarFunciones(vieja.funciones).recirculacion).not.toHaveProperty("continua");
      expect(combinarFunciones(vieja.funciones, { recirculacion: { continua: true } }, 600)).toMatchObject({
        ok: false,
        detalles: [{ campo: "recirculacion.continua", motivo: "campo desconocido" }],
      });
      // El formulario tampoco la manda.
      const v = valoresFuncionesDe(vieja.funciones).recirculacion;
      expect(leerGrupoFunciones("recirculacion", { ...v, continua: true }, vieja.funciones)).toMatchObject({ ok: true, cambio: {} });
    }
    expect(combinarFunciones(nueva.funciones, { recirculacion: { continua: "si" } }, 600)).toMatchObject({ ok: false });
    const v = valoresFuncionesDe(nueva.funciones).recirculacion;
    expect(leerGrupoFunciones("recirculacion", { ...v, continua: true }, nueva.funciones)).toMatchObject({
      ok: true,
      cambio: { recirculacion: { continua: true } },
    });
  });

  it("se explica sin alarma y con su potencia", () => {
    const e = conContinua();
    avanzar(e, 7201);
    const ctx = contextoDe(e.estado(), CONSIGNAS_DE_FABRICA, e.funciones);
    expect(explicarActuador("aire", { ...salida(e, "aire"), potencia_pct: 40 }, ctx)).toEqual({
      frase: expect.stringMatching(/^Recirculando el aire desde hace 2 h.*«siempre encendida», al 40 %$/),
      tono: "activo",
    });
  });
});

describe("simulador: bomba de rellenado", () => {
  const conBomba = (opciones: Partial<OpcionesSimulador> = {}) =>
    estacion({ salidasExtra: [BOMBA], sensorDeposito: true, sinAgua: true, ...opciones });

  it("llena con el depósito vacío y para cuando el flotador detecta agua 2 s seguidos", () => {
    const e = conBomba();
    e.paso(1);
    expect(salida(e, "bomba")).toMatchObject({ encendido: true, motivo: "rellenando", funcion: "rellenado" });
    expect(e.estado().rellenado).toMatchObject({ estado: "llenando", llenados_24h: 1 });
    avanzar(e, LLENADO_SIMULADO_S + 3);
    expect(salida(e, "bomba").encendido).toBe(false);
    expect(e.estado().rellenado).toMatchObject({ estado: "reposo", causa: null, llenados_24h: 1 });
    // Hasta que el filtro de siempre da el depósito por lleno (30 s), espera su pausa.
    expect(salida(e, "bomba").motivo).toBe("reposo");
    avanzar(e, 40);
    expect(salida(e, "bomba").motivo).toBe("en_consigna");
  });

  it("con el flotador roto agota su tiempo y se bloquea; sigue bloqueada tras reiniciar; no se prueba; el rearme la suelta", () => {
    const e = conBomba({ flotadorRoto: true, claveOta: "clave-de-prueba-1" });
    avanzar(e, 40);
    expect(e.estado().rellenado).toMatchObject({ estado: "bloqueada", causa: "sin_nivel", llenando_s: 0, espera_s: 0 });
    expect(salida(e, "bomba")).toMatchObject({ encendido: false, motivo: "sin_efecto", bloqueo_restante_s: 0 });
    expect(e.estado().fallos).toContainEqual(expect.objectContaining({ sensor: "rellenado", codigo: "sin_efecto" }));
    e.reiniciar("perro_guardian");
    avanzar(e, 5);
    expect(e.estado().rellenado?.estado).toBe("bloqueada");
    expect(e.probar("bomba", 2)).toMatchObject({ ok: false, codigo: "rellenado_bloqueado" });
    e.rearmarBomba();
    e.paso(1);
    expect(e.estado().rellenado).toMatchObject({ estado: "reposo", causa: null, llenados_24h: 0 });
  });

  it("reiniciada a medio llenado queda bloqueada por reinicio; un reinicio pedido la para sin bloquearla", () => {
    const e = conBomba();
    avanzar(e, 3);
    e.reiniciar("caida_tension");
    expect(e.estado().rellenado).toMatchObject({ estado: "bloqueada", causa: "reinicio" });
    const f = conBomba();
    avanzar(f, 3);
    f.reiniciar("reinicio_pedido");
    expect(f.estado().rellenado?.estado).not.toBe("bloqueada");
  });

  it("pasar del límite de llenados en 24 h la bloquea", () => {
    const e = conBomba();
    e.funciones.rellenado = { max_s: 30, pausa_s: 60, rellenados_dia_max: 1 };
    avanzar(e, LLENADO_SIMULADO_S + 3);
    expect(e.estado().rellenado?.llenados_24h).toBe(1);
    avanzar(e, 90);
    e.sinAgua = true;
    avanzar(e, 10);
    expect(e.estado().rellenado).toMatchObject({ estado: "bloqueada", causa: "limite_diario" });
  });

  it("sin el flotador activado no se enciende nunca y lo dice", () => {
    const e = conBomba({ sensorDeposito: false });
    avanzar(e, 10);
    expect(salida(e, "bomba")).toMatchObject({ encendido: false, motivo: "fallo_sensor" });
    expect(e.estado().fallos).toContainEqual(expect.objectContaining({ sensor: "rellenado", codigo: "sin_flotador" }));
  });

  it("apagada en pausa y fuera de servicio", () => {
    const e = conBomba();
    e.pausar(300);
    e.paso(1);
    expect(salida(e, "bomba")).toMatchObject({ encendido: false, motivo: "pausa" });
    e.reanudar();
    e.cambiarServicio(true);
    e.paso(1);
    expect(salida(e, "bomba")).toMatchObject({ encendido: false, motivo: "fuera_de_servicio" });
  });

  it("la clase del firmware: bloqueo por tiempo, espera entre llenados y rearme", () => {
    const b = new BombaRellenado();
    const e = { ahora_s: 0, sensor: true, sinAgua: true, aguaConfirmada: false, permiso: true, max_s: 10, pausa_s: 60, diaMax: 4 };
    expect(b.actualizar(e)).toBe(true);
    expect(b.actualizar({ ...e, ahora_s: 5, aguaConfirmada: true })).toBe(false);
    expect(b.json(5, 60)).toMatchObject({ estado: "reposo", espera_s: 60 });
    expect(b.actualizar({ ...e, ahora_s: 30 })).toBe(false);
    expect(b.actualizar({ ...e, ahora_s: 70 })).toBe(true);
    expect(b.actualizar({ ...e, ahora_s: 80 })).toBe(false);
    expect(b.json(80, 60)).toMatchObject({ estado: "bloqueada", causa: "sin_nivel" });
    b.rearmar();
    expect(b.json(80, 60)).toMatchObject({ estado: "reposo", llenados_24h: 0, espera_s: 60 });
  });
});

describe("por HTTP", () => {
  let sim: SimuladorEnMarcha;
  let cliente: ClienteEstacion;
  afterEach(async () => {
    await sim?.parar();
  });

  async function arrancar(opciones: Partial<OpcionesSimulador> = {}) {
    sim = await arrancarSimulador({ nombre: "caja1", host: "127.0.0.1", reloj: false, ...opciones });
    cliente = new ClienteEstacion(`127.0.0.1:${sim.puerto}`);
  }

  it("anuncia las capacidades, lee y cambia las funciones y rechaza lo que no vale", async () => {
    await arrancar();
    expect((await cliente.info()).capacidades).toEqual(expect.arrayContaining(["hora", "luz", "recirculacion", "rellenado"]));
    expect(await cliente.funciones()).toEqual({
      ...FUNCIONES_DE_FABRICA,
      recirculacion: { ...FUNCIONES_DE_FABRICA.recirculacion, continua: false },
      luz: { ...FUNCIONES_DE_FABRICA.luz, ...LUZ_REGULABLE_DE_FABRICA, apagada: false },
      ciclo: { ...CICLO_DE_FABRICA, noche: sinRafagas(CICLO_DE_FABRICA.noche), tramos: [] },
      potencias: {},
      luces: {},
      riego: RIEGO_DE_FABRICA,
      secado: SECADO_DE_FABRICA,
      frio: FRIO_DE_FABRICA,
      co2: CO2_DE_FABRICA,
    });
    const nuevas = await cliente.cambiarFunciones({ luz: { encender_min: 420 }, rellenado: { max_s: 20 } });
    expect(nuevas.luz.encender_min).toBe(420);
    expect(nuevas.rellenado.max_s).toBe(20);
    await expect(cliente.cambiarFunciones({ recirculacion: { duracion_s: 3600 } })).rejects.toMatchObject({
      codigo: "funcion_invalida",
      estadoHttp: 422,
    });
    expect((await cliente.funciones()).recirculacion.duracion_s).toBe(120);
  });

  it("rearme: 409 sin bomba montada, 422 con campos y 200 con la bomba", async () => {
    await arrancar();
    await expect(cliente.rearmarRellenado()).rejects.toMatchObject({ codigo: "sin_rellenado", estadoHttp: 409 });
    await sim.parar();
    await arrancar({ salidasExtra: [BOMBA], sensorDeposito: true, flotadorRoto: true });
    for (let i = 0; i < 40; i++) sim.estacion.paso(1);
    const estado = await cliente.estado();
    expect(estado.rellenado).toMatchObject({ estado: "bloqueada", causa: "sin_nivel" });
    expect(estado.actuadores.bomba).toMatchObject({ motivo: "sin_efecto", funcion: "rellenado" });
    const r = await fetch(`http://127.0.0.1:${sim.puerto}/api/rellenado/rearmar`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ya: true }),
    });
    expect(r.status).toBe(422);
    // Sin cuerpo también vale.
    const sinCuerpo = await fetch(`http://127.0.0.1:${sim.puerto}/api/rellenado/rearmar`, { method: "POST" });
    expect(sinCuerpo.status).toBe(200);
    expect(await cliente.rearmarRellenado()).toMatchObject({ estado: "reposo", causa: null });
  });

  it("las escrituras nuevas piden el token como las demás", async () => {
    await arrancar({ claveOta: "clave-de-prueba-1", tokenEnEscrituras: true, salidasExtra: [BOMBA], sensorDeposito: true });
    await expect(cliente.cambiarFunciones({ luz: { encender_min: 420 } })).rejects.toMatchObject({ codigo: "no_autorizado" });
    await expect(cliente.rearmarRellenado()).rejects.toMatchObject({ codigo: "no_autorizado" });
    const conToken = new ClienteEstacion(`127.0.0.1:${sim.puerto}`, { token: "clave-de-prueba-1" });
    expect((await conToken.cambiarFunciones({ luz: { encender_min: 420 } })).luz.encender_min).toBe(420);
    expect((await conToken.rearmarRellenado()).estado).toBe("reposo");
  });

  it("--sin-hora: ni capacidades, ni rutas, ni grupos, ni salidas de esas funciones", async () => {
    await arrancar({ sinHora: true });
    const info = await cliente.info();
    for (const c of ["hora", "luz", "recirculacion", "rellenado"]) expect(info.capacidades).not.toContain(c);
    await expect(cliente.funciones()).rejects.toMatchObject({ estadoHttp: 404 });
    await expect(cliente.hora()).rejects.toMatchObject({ estadoHttp: 404 });
    const estado = await cliente.estado();
    expect(estado.hora).toBeUndefined();
    expect(estado.rellenado).toBeUndefined();
    expect((await cliente.composicion()).funciones).toEqual(["humedad", "extraccion", "calor"]);
  });

  it("composición: la bomba exige el flotador y solo cabe una", async () => {
    await arrancar({ claveOta: "clave-de-prueba-1" });
    const clave = "clave-de-prueba-1";
    await expect(cliente.cambiarComposicion({ salidas: { bomba: { funcion: "rellenado", pin: 14 } } }, clave)).rejects.toMatchObject({
      codigo: "composicion_invalida",
      detalles: [expect.objectContaining({ campo: "salidas.bomba.funcion", motivo: expect.stringMatching(/flotador/) })],
    });
    await cliente.cambiarAjustes({ deposito_sensor: true });
    const c = await cliente.cambiarComposicion({ salidas: { bomba: { funcion: "rellenado", pin: 14 }, luz_1: { funcion: "luz", pin: 13 } } }, clave);
    expect(c.salidas.bomba.funcion).toBe("rellenado");
    expect(c.salidas.luz_1.funcion).toBe("luz");
    await expect(cliente.cambiarComposicion({ salidas: { bomba_2: { funcion: "rellenado", pin: 16 } } }, clave)).rejects.toMatchObject({
      codigo: "composicion_invalida",
    });
  });
});

describe("validación espejo de la composición", () => {
  it("una bomba nueva sin flotador se rechaza; la que ya estaba montada no", () => {
    const actual = modeloDeFabrica();
    const alcance = { pines: true, extras: true, funciones: ["humedad", "extraccion", "calor", "luz", "recirculacion", "rellenado"] };
    const nueva = { salidas: { bomba: { funcion: "rellenado", pin: 14 } } };
    expect(combinarModelo(actual, nueva, { ...alcance, depositoSensor: false })).toMatchObject({ ok: false });
    expect(combinarModelo(actual, nueva, { ...alcance, depositoSensor: true })).toMatchObject({ ok: true });
    expect(combinarModelo(actual, nueva, alcance)).toMatchObject({ ok: true });
    const conBomba = combinarModelo(actual, nueva, alcance);
    if (!conBomba.ok) throw new Error("no vale");
    expect(combinarModelo(conBomba.modelo, { salidas: { bomba: { conmutador: "rele" } } }, { ...alcance, depositoSensor: false })).toMatchObject({ ok: true });
  });
});

describe("prueba de salidas", () => {
  it("10 s la luz y la recirculación, 5 s la bomba", () => {
    expect(pruebaMaxima_s("luz_1", "luz")).toBe(10);
    expect(pruebaMaxima_s("aire", "recirculacion")).toBe(10);
    expect(pruebaMaxima_s("bomba", "rellenado")).toBe(5);
    const salidas = [
      { id: "luz_1", funcion: "luz" },
      { id: "bomba", funcion: "rellenado" },
    ];
    expect(validarPrueba({ actuador: "luz_1", duracion_s: 10 }, salidas)).toMatchObject({ ok: true });
    expect(validarPrueba({ actuador: "bomba", duracion_s: 6 }, salidas)).toMatchObject({ ok: false });
    expect(validarPrueba({ actuador: "bomba", duracion_s: 2, repeticiones: 3 }, salidas)).toMatchObject({ ok: false });
  });

  it("la prueba enciende la bomba con el depósito lleno, sin contar como llenado, y se apaga sola", () => {
    const e = estacion({ salidasExtra: [BOMBA], sensorDeposito: true, claveOta: "clave-de-prueba-1" });
    e.paso(1);
    expect(e.probar("bomba", 3)).toMatchObject({ activa: true, actuador: "bomba" });
    e.paso(1);
    expect(salida(e, "bomba")).toMatchObject({ encendido: true, motivo: "prueba" });
    avanzar(e, 3);
    expect(salida(e, "bomba")).toMatchObject({ encendido: false, motivo: "en_consigna" });
    expect(e.estado().rellenado).toMatchObject({ estado: "reposo", llenados_24h: 0 });
  });
});

describe("explicación de cada salida", () => {
  const estado = (): EstadoEstacion => {
    const e = estacion({ salidasExtra: [LUZ, AIRE, BOMBA], sensorDeposito: true, flotadorRoto: true });
    e.reloj.poner(horaDeLaWeb(ANTES_DE_LAS_8 + 3600_000, MADRID), 0);
    avanzar(e, 40);
    return e.estado();
  };

  it("cita el horario, el ciclo y la causa del bloqueo", () => {
    const s = estado();
    const ctx = contextoDe(s, CONSIGNAS_DE_FABRICA, FUNCIONES_DE_FABRICA);
    expect(explicarActuador("luz_1", s.actuadores.luz_1, ctx)).toEqual({
      frase: expect.stringMatching(/dentro de su horario de 08:00 a 20:00/),
      tono: "activo",
    });
    expect(explicarActuador("bomba", s.actuadores.bomba, ctx)).toEqual({
      frase: expect.stringMatching(/^Bloqueada hasta que la rearmes: agotó su tiempo máximo sin que el flotador/),
      tono: "alerta",
    });
    const sinHora = { ...s.actuadores.luz_1, encendido: false, motivo: "sin_hora", encendido_s: 0 };
    expect(explicarActuador("luz_1", sinHora, ctx)).toMatchObject({ tono: "alerta", frase: expect.stringMatching(/no tiene hora/) });
    const esperando = { ...s.actuadores.bomba, motivo: "reposo" };
    expect(explicarActuador("bomba", esperando, { ...ctx, rellenado: { ...s.rellenado!, estado: "reposo", espera_s: 600 } }).frase).toMatch(
      /faltan 10 min/,
    );
    expect(explicarActuador("aire", { ...s.actuadores.aire, encendido: false, motivo: "en_consigna" }, ctx).frase).toMatch(/2 min cada 30 min/);
    // La pausa y el tiempo máximo se explican como en las demás salidas.
    expect(explicarActuador("aire", { ...s.actuadores.aire, encendido: false, motivo: "pausa" }, ctx).tono).toBe("detenido");
    expect(explicarActuador("luz_1", { ...s.actuadores.luz_1, encendido: false, motivo: "tiempo_maximo", bloqueo_restante_s: 60 }, ctx).frase).toMatch(
      /20 h/,
    );
  });
});

describe("alertas", () => {
  let db: DatabaseSync;
  let reloj: number;
  beforeEach(() => {
    db = abrirBaseDeDatos(":memory:");
    reloj = Date.UTC(2026, 11, 1, 10);
    vi.spyOn(console, "error").mockImplementation(() => {});
  });
  afterEach(() => {
    db.close();
    vi.restoreAllMocks();
  });

  async function evaluar(sim: EstacionSimulada, minutos: number) {
    const estacion = guardarEstacion(sim.info(), "10.0.0.9", "manual", db).estacion;
    const motor = new MotorAlertas({ db, ahora: () => reloj, env: {} });
    const vivo: EstadoVivo = {
      estacionId: estacion.id,
      estado: null,
      consignas: structuredClone(CONSIGNAS_DE_FABRICA),
      ultimaRespuesta: null,
      consignasLeidas: null,
      ultimoIntento: null,
      error: null,
    };
    for (let t = 0; t <= minutos * 60; t += 10) {
      reloj += 10_000;
      sim.paso(10);
      vivo.estado = sim.estado();
      vivo.ultimaRespuesta = vivo.ultimoIntento = reloj;
      motor.evaluar([{ estacion, vivo, conexion: conexionDe(vivo, reloj) }], reloj);
    }
    return alertasActivas(estacion.id, db);
  }

  it("la bomba bloqueada da una alerta grave enseguida, con la causa, y no un fallo de sensor", async () => {
    const sim = estacion({ salidasExtra: [BOMBA], sensorDeposito: true, flotadorRoto: true });
    const activas = await evaluar(sim, 2);
    const bomba = activas.find((a) => a.regla === "bomba_bloqueada");
    expect(bomba).toMatchObject({ gravedad: "grave", titulo: "bomba de rellenado bloqueada" });
    expect(bomba?.mensaje).toMatch(/flotador/);
    expect(activas.some((a) => a.regla === "fallo_sensor" && a.clave === "rellenado")).toBe(false);
  });

  it("la recirculación continua no da ningún aviso por sus horas de uso", async () => {
    const avisos = async (continua: boolean) => {
      db.close();
      db = abrirBaseDeDatos(":memory:");
      const sim = estacion({ salidasExtra: [AIRE] });
      sim.funciones.recirculacion.continua = continua;
      return (await evaluar(sim, 24 * 60)).map((a) => `${a.regla}|${a.clave}`);
    };
    const con = await avisos(true);
    expect(con.filter((a) => a.includes("aire") || a.startsWith("tiempo_maximo"))).toEqual([]);
    expect(con).toEqual(await avisos(false));
  }, 60_000);

  it("sin hora y con luces montadas avisa a los 15 min; sin luces, no", async () => {
    const conLuz = await evaluar(estacion({ salidasExtra: [LUZ] }), 20);
    expect(conLuz.map((a) => a.regla)).toContain("sin_hora");
    expect(conLuz.some((a) => a.clave === "hora")).toBe(false);
    db.close();
    db = abrirBaseDeDatos(":memory:");
    const sinLuz = await evaluar(estacion(), 20);
    expect(sinLuz.map((a) => a.regla)).not.toContain("sin_hora");
  });
});

describe("formulario de «Luz, aire y bomba»", () => {
  const vistos: FuncionesEstacion = structuredClone(FUNCIONES_DE_FABRICA);

  it("solo manda lo tocado, en las unidades de la API", () => {
    const v = valoresFuncionesDe(vistos);
    expect(v.luz).toEqual({ encender: "08:00", apagar: "20:00" });
    expect(leerGrupoFunciones("luz", { ...v.luz, apagar: "22:30" }, vistos)).toMatchObject({ ok: true, cambio: { luz: { apagar_min: 1350 } } });
    expect(leerGrupoFunciones("luz", v.luz, vistos)).toMatchObject({ ok: true, cambio: {} });
    expect(leerGrupoFunciones("rellenado", { ...v.rellenado, pausa_min: "15" }, vistos)).toMatchObject({
      ok: true,
      cambio: { rellenado: { pausa_s: 900 } },
    });
    expect(leerGrupoFunciones("recirculacion", { ...v.recirculacion, con_niebla: false }, vistos)).toMatchObject({
      ok: true,
      cambio: { recirculacion: { con_niebla: false } },
    });
    // Una pausa que no son minutos enteros no se reescribe si no se toca.
    const raros = { ...vistos, rellenado: { ...vistos.rellenado, pausa_s: 90 } };
    expect(valoresFuncionesDe(raros).rellenado.pausa_min).toBe("1,5");
    expect(leerGrupoFunciones("rellenado", { ...valoresFuncionesDe(raros).rellenado, max_s: "40" }, raros)).toMatchObject({
      ok: true,
      cambio: { rellenado: { max_s: 40 } },
    });
  });

  it("valida como la estación y lo dice para la persona", () => {
    const v = valoresFuncionesDe(vistos);
    const luz = leerGrupoFunciones("luz", { encender: "06:00", apagar: "03:00" }, vistos);
    expect(luz).toMatchObject({ ok: false, detalles: [{ campo: "luz.apagar_min" }] });
    expect(leerGrupoFunciones("luz", { ...v.luz, encender: "25:00" }, vistos)).toMatchObject({ ok: false });
    const larga = leerGrupoFunciones("recirculacion", { ...v.recirculacion, duracion_s: "700" }, vistos, 600);
    expect(larga.ok).toBe(false);
    if (!larga.ok) expect(mensajeDeDetalleFunciones(larga.detalles[0])).toBe("Durante: no puede pasar del tiempo máximo encendido del ventilador (10 min), que se cambia en Consignas");
    expect(leerGrupoFunciones("rellenado", { ...v.rellenado, max_s: "4" }, vistos)).toMatchObject({ ok: false });
  });
});

describe("estado por HTTP con el validador", () => {
  it("lee la bomba y la hora del estado del simulador", () => {
    const e = estacion({ salidasExtra: [BOMBA], sensorDeposito: true, sinAgua: true });
    e.paso(1);
    const leido = comprobarEstado(JSON.parse(JSON.stringify(e.estado())));
    expect(leido.rellenado).toMatchObject({ estado: "llenando" });
    expect(leido.hora).toMatchObject({ valida: false });
    expect(() => comprobarEstado({ ...JSON.parse(JSON.stringify(e.estado())), rellenado: { estado: "reposo" } })).toThrow(/rellenado\.causa/);
  });
});
