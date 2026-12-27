// Pines configurables y salidas añadidas (docs/api.md, «/api/composicion», capacidades
// `composicion_pines` y `salidas_extra`): la validación espejo de la del firmware
// (firmware/lib/setops_core/src/{composicion,pines,funcion}.cpp), el cliente con los campos
// nuevos de /api/composicion, /api/estado, /api/placa y /api/historial, el simulador por HTTP
// con una salida añadida y con la opción que imita un firmware sin ellas, la prueba de una
// salida añadida y `salidasDe`.

import { afterEach, describe, expect, it } from "vitest";
import { ClienteEstacion, comprobarComposicion, comprobarHistorial } from "@/lib/api-estacion/cliente";
import {
  ALCANCE_COMPLETO,
  IDS_PROHIBIDOS,
  MAX_SALIDAS,
  cambioDeModelo,
  combinarModelo,
  funcionesDisponibles,
  idSalidaValido,
  leerModeloGuardado,
  modeloDeEstacion,
  modeloDeFabrica,
  modeloParaGuardar,
  pinesLibres,
  tipoPin,
  validarModelo,
  type ModeloComposicion,
} from "@/lib/api-estacion/composicion";
import { pruebaMaxima_s, validarPrueba } from "@/lib/api-estacion/prueba";
import { salidasDe } from "@/lib/api-estacion/salidas";
import { CAPACIDADES, enMinuscula, nombreOrigenFallo, nombreSalida } from "@/lib/api-estacion/tipos";
import { arrancarSimulador, EstacionSimulada, type SimuladorEnMarcha } from "../simulador/estacion-simulada";

const CLAVE = "clave-de-la-caja";

const conExtra = (m: ModeloComposicion, id: string, funcion: string, pin: number): ModeloComposicion => ({
  ...m,
  salidas: [...m.salidas, { id, funcion, conmutador: "sin_declarar", activoBajo: false, pin, pinPulso: null, instalada: true }],
});

describe("pines de la ESP32 DevKit de 38 pines (copia de pines.cpp)", () => {
  it("clasifica cada GPIO como el firmware", () => {
    for (const p of [4, 13, 14, 16, 17, 18, 19, 21, 22, 23, 25, 26, 27, 32, 33]) expect(tipoPin(p), String(p)).toBe("libre");
    for (const p of [0, 1, 2, 3, 5, 6, 7, 8, 9, 10, 11, 12, 15]) expect(tipoPin(p), String(p)).toBe("reservado");
    for (const p of [34, 35, 36, 39]) expect(tipoPin(p), String(p)).toBe("solo_entrada");
    for (const p of [20, 24, 28, 31, 37, 38, 40, -1]) expect(tipoPin(p), String(p)).toBe("no_existe");
  });

  it("con la composición de fábrica quedan libres 13, 14, 16, 17, 18, 19 y 23", () => {
    expect(pinesLibres(modeloDeFabrica())).toEqual([13, 14, 16, 17, 18, 19, 23]);
    expect(pinesLibres(conExtra(modeloDeFabrica(), "atomizador_c", "humedad", 13))).toEqual([14, 16, 17, 18, 19, 23]);
  });
});

describe("ids de salida añadida", () => {
  it("[a-z][a-z0-9_]{1,15}, ni de las de siempre ni un nombre de la API", () => {
    for (const id of ["ab", "atomizador_c", "ventilador_2", "a234567890123456"]) expect(idSalidaValido(id), id).toBe(true);
    for (const id of ["a", "A1", "1a", "_a", "a-b", "a2345678901234567", "atomizador_a", "ventilador", ...IDS_PROHIBIDOS]) {
      expect(idSalidaValido(id), id).toBe(false);
    }
  });

  it("su nombre para la persona se lee del id", () => {
    expect(nombreSalida("atomizador_c")).toBe("Atomizador C");
    expect(nombreSalida("ventilador_2")).toBe("Ventilador 2");
    expect(nombreSalida("luz_cultivo")).toBe("Luz cultivo");
    expect(nombreSalida("calentador")).toBe("Calentador");
    expect(nombreOrigenFallo("atomizador_c")).toBe("Atomizador C");
    // En mitad de una frase baja solo la inicial: la letra de la salida y las siglas se quedan.
    expect(["atomizador_a", "atomizador_c", "valvula_co2", "ph", "sht45"].map((id) => enMinuscula(nombreOrigenFallo(id)))).toEqual([
      "atomizador A",
      "atomizador C",
      "válvula de CO₂",
      "sonda de pH",
      "SHT45",
    ]);
    expect(nombreOrigenFallo("composicion")).toBe("Composición");
    expect(nombreOrigenFallo("sht45")).toBe("SHT45");
  });
});

describe("PUT /api/composicion completo (copia de combinar_composicion)", () => {
  const fabrica = modeloDeFabrica();
  const motivos = (cuerpo: unknown, actual = fabrica, alcance = ALCANCE_COMPLETO) => {
    const r = combinarModelo(actual, cuerpo, alcance);
    return r.ok ? [] : r.detalles.map((d) => `${d.campo}: ${d.motivo}`);
  };

  it("añade una salida con funcion y pin; lo demás, de fábrica, detrás de las demás", () => {
    const r = combinarModelo(fabrica, { salidas: { atomizador_c: { funcion: "humedad", pin: 13, conmutador: "rele" } } });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.modelo.salidas.map((s) => s.id)).toEqual(["atomizador_a", "atomizador_b", "ventilador", "calentador", "atomizador_c"]);
    expect(r.modelo.salidas[4]).toEqual({
      id: "atomizador_c",
      funcion: "humedad",
      conmutador: "rele",
      activoBajo: false,
      pin: 13,
      pinPulso: null,
      instalada: true,
    });
  });

  it("rechaza pines reservados, de solo entrada, que no existen o repetidos, con el campo que repite", () => {
    expect(motivos({ salidas: { ventilador: { pin: 12 } } })[0]).toMatch(/^salidas\.ventilador\.pin: es un pin reservado/);
    expect(motivos({ salidas: { ventilador: { pin: 34 } } })[0]).toMatch(/^salidas\.ventilador\.pin: los GPIO 34 a 39/);
    expect(motivos({ salidas: { ventilador: { pin: 20 } } })[0]).toMatch(/no está en la ESP32/);
    expect(motivos({ salidas: { ventilador: { pin: 25 } } })).toEqual([
      "salidas.ventilador.pin: el GPIO 25 ya lo usa salidas.atomizador_a.pin",
    ]);
    expect(motivos({ sensores: { deposito: { pin: 21 } } })).toEqual(["i2c.sda: el GPIO 21 ya lo usa sensores.deposito.pin"]);
    expect(motivos({ salidas: { ventilador: { pin: 40 } } })).toEqual(["salidas.ventilador.pin: debe ser un GPIO (0 a 39)"]);
  });

  it("ids nuevos que no valen, falta de funcion o pin, funciones posteriores y pulso fuera de humedad", () => {
    expect(motivos({ salidas: { bus: { funcion: "humedad", pin: 13 } } })[0]).toMatch(/^salidas\.bus: salida desconocida; el id/);
    expect(motivos({ salidas: { atomizador_c: { pin: 13 } } })).toEqual(["salidas.atomizador_c.funcion: falta"]);
    expect(motivos({ salidas: { atomizador_c: { funcion: "humedad" } } })).toEqual(["salidas.atomizador_c.pin: falta"]);
    expect(motivos({ salidas: { luz: { funcion: "luz", pin: 13 } } })).toEqual([
      "salidas.luz.funcion: las salidas de luz llegan en una versión posterior del firmware",
    ]);
    expect(motivos({ salidas: { ventilador: { pin_pulso: 13 } } })).toEqual(["salidas.ventilador.pin_pulso: solo lo llevan las salidas de humedad"]);
    expect(motivos({ salidas: { ventilador: { funcion: "calor" } } })).toEqual([
      "salidas.ventilador.funcion: la función de una salida no cambia: quítala y crea otra",
    ]);
    expect(motivos({ salidas: { calentador: { instalada: false } } })).toEqual([
      "salidas.calentador.instalada: se cambia con calentador_instalado en /api/ajustes",
    ]);
  });

  it("con la capacidad de la función, una salida de luz se admite", () => {
    const alcance = { ...ALCANCE_COMPLETO, funciones: funcionesDisponibles(["salidas_extra", "luz"]) };
    expect(alcance.funciones).toEqual(["humedad", "extraccion", "calor", "luz"]);
    expect(motivos({ salidas: { luz_cultivo: { funcion: "luz", pin: 13 } } }, fabrica, alcance)).toEqual([]);
    // Lo que diga la estación en `funciones` manda sobre las capacidades.
    expect(funcionesDisponibles(["salidas_extra", "luz"], { funciones: ["humedad"] })).toEqual(["humedad"]);
    expect(funcionesDisponibles(["composicion"])).toEqual([]);
  });

  it("null quita una añadida; las de siempre no se quitan", () => {
    const con = conExtra(fabrica, "atomizador_c", "humedad", 13);
    const r = combinarModelo(con, { salidas: { atomizador_c: null } });
    expect(r.ok && r.modelo.salidas.length).toBe(4);
    expect(motivos({ salidas: { calentador: null } })).toEqual(["salidas.calentador: las cuatro salidas de siempre no se quitan"]);
    expect(motivos({ salidas: { nada: null } })).toEqual(["salidas.nada: salida desconocida"]);
  });

  it("como mucho 10 salidas y 4 con PWM", () => {
    let m = fabrica;
    const libres = [13, 14, 16, 17, 18, 19];
    libres.forEach((p, i) => (m = conExtra(m, `extra_${i}`, "calor", p)));
    expect(m.salidas).toHaveLength(MAX_SALIDAS);
    expect(validarModelo(m)).toEqual([]);
    expect(motivos({ salidas: { otra: { funcion: "calor", pin: 23 } } }, m)).toEqual(["salidas.otra: no caben más salidas: como mucho 10"]);

    let v = fabrica;
    [13, 14, 16, 17].forEach((p, i) => (v = conExtra(v, `vent_${i}`, "extraccion", p)));
    const mosfet = { conmutador: "mosfet" };
    expect(motivos({ salidas: { ventilador: mosfet, vent_0: mosfet, vent_1: mosfet, vent_2: mosfet } }, v)).toEqual([]);
    expect(motivos({ salidas: { ventilador: mosfet, vent_0: mosfet, vent_1: mosfet, vent_2: mosfet, vent_3: mosfet } }, v)).toEqual([
      "salidas: como mucho 4 salidas regulables por PWM (ventiladores de renovación con MOSFET activo a nivel alto)",
    ]);
  });

  it("sin composicion_pines ni salidas_extra, rechaza lo nuevo como desconocido (la primera versión)", () => {
    const fase1 = { pines: false, extras: false, funciones: [] };
    expect(motivos({ salidas: { ventilador: { pin: 14 } } }, fabrica, fase1)).toEqual(["salidas.ventilador.pin: campo desconocido"]);
    expect(motivos({ salidas: { atomizador_c: { funcion: "humedad", pin: 13 } } }, fabrica, fase1)).toEqual(["salidas.atomizador_c: salida desconocida"]);
    expect(motivos({ i2c: { sda: 13 } }, fabrica, fase1)).toContain("i2c: campo desconocido");
  });

  it("el cambio mínimo: lo que cambia, las nuevas con su función y pin, las quitadas a null", () => {
    const actual = conExtra(fabrica, "ventilador_2", "extraccion", 14);
    const deseado = conExtra(
      { ...fabrica, deposito: 23, salidas: fabrica.salidas.map((s) => (s.id === "ventilador" ? { ...s, conmutador: "rele" as const } : s)) },
      "atomizador_c",
      "humedad",
      13,
    );
    expect(cambioDeModelo(actual, deseado)).toEqual({
      salidas: { ventilador_2: null, ventilador: { conmutador: "rele" }, atomizador_c: { funcion: "humedad", pin: 13 } },
      sensores: { deposito: { pin: 23 } },
    });
    expect(cambioDeModelo(actual, actual)).toBeNull();
    // Y aplicado, da lo deseado.
    const r = combinarModelo(actual, cambioDeModelo(actual, deseado));
    expect(r.ok && r.modelo).toEqual(deseado);
  });

  it("la guardada (v2) va y vuelve; la v1 toma los pines de fábrica; una que no vale da null", () => {
    const m = conExtra(modeloDeFabrica({ ventilador: "rele" }), "atomizador_c", "humedad", 13);
    expect(leerModeloGuardado(JSON.parse(JSON.stringify(modeloParaGuardar(m))))).toEqual(m);
    expect(leerModeloGuardado({ v: 1, conmutadores: { ventilador: "rele" } })).toEqual(modeloDeFabrica({ ventilador: "rele" }));
    const mala = modeloParaGuardar(m);
    mala.extras[0].pin = 34;
    expect(leerModeloGuardado(mala)).toBeNull();
  });
});

describe("cliente: lo nuevo de /api/composicion, /api/historial y la prueba", () => {
  it("acepta el ejemplo completo de docs/api.md, con la añadida detrás", () => {
    const c = comprobarComposicion({
      salidas: {
        atomizador_a: { conmutador: "rele", activo_bajo: false, admite_pwm: false, pwm: false, pin: 25, instalada: true, funcion: "humedad", fija: true, pin_pulso: null },
        atomizador_b: { conmutador: "rele", activo_bajo: false, admite_pwm: false, pwm: false, pin: 26, instalada: true, funcion: "humedad", fija: true, pin_pulso: null },
        ventilador: { conmutador: "rele", activo_bajo: false, admite_pwm: false, pwm: false, pin: 27, instalada: true, funcion: "extraccion", fija: true },
        calentador: { conmutador: "rele", activo_bajo: false, admite_pwm: false, pwm: false, pin: 33, instalada: true, funcion: "calor", fija: true },
        atomizador_c: { conmutador: "rele", activo_bajo: false, admite_pwm: false, pwm: false, pin: 13, instalada: true, funcion: "humedad", fija: false, pin_pulso: null },
      },
      sensores: { deposito: { pin: 32 }, sustrato: { pin: 4 } },
      i2c: { sda: 21, scl: 22 },
      limites: { salidas: 10, pwm: 4 },
      funciones: ["humedad", "extraccion", "calor"],
    });
    expect(Object.keys(c.salidas)).toEqual(["atomizador_a", "atomizador_b", "ventilador", "calentador", "atomizador_c"]);
    expect(c.salidas.atomizador_c).toMatchObject({ funcion: "humedad", fija: false, pin_pulso: null, pin: 13 });
    expect(c).toMatchObject({ sensores: { deposito: { pin: 32 } }, i2c: { sda: 21 }, limites: { salidas: 10, pwm: 4 } });
    const m = modeloDeEstacion(c);
    expect(m.salidas.map((s) => s.funcion)).toEqual(["humedad", "humedad", "extraccion", "calor", "humedad"]);
  });

  it("el historial lee las columnas de las añadidas y no se rompe con columnas que no conoce", () => {
    const h = comprobarHistorial({
      uptime_s: 200,
      periodo_s: 60,
      campos: ["uptime_s", "temperatura_c", "humedad_pct", "co2_ppm", "atomizador_a", "atomizador_b", "ventilador", "calentador", "atomizador_c", "Raro"],
      muestras: [[120, 20, 90, 800, 0.5, 0, 1, 0, 0.25, "x"]],
      siguiente_s: null,
    });
    expect(h.muestras[0].extras).toEqual({ atomizador_c: 0.25 });
    expect(h.muestras[0].actuadores.ventilador).toBe(1);
  });

  it("la prueba admite las añadidas con el máximo de su función", () => {
    const salidas = [
      { id: "atomizador_a", funcion: "humedad" },
      { id: "ventilador_2", funcion: "extraccion" },
      { id: "atomizador_c", funcion: "humedad" },
    ];
    expect(validarPrueba({ actuador: "ventilador_2", duracion_s: 10 }, salidas).ok).toBe(true);
    expect(validarPrueba({ actuador: "atomizador_c", duracion_s: 6 }, salidas)).toEqual({
      ok: false,
      detalles: [{ campo: "duracion_s", motivo: "debe estar entre 1 y 5" }],
    });
    expect(validarPrueba({ actuador: "otro", duracion_s: 1 }, salidas)).toEqual({
      ok: false,
      detalles: [{ campo: "actuador", motivo: "debe ser atomizador_a, atomizador_b, ventilador, ventilador_2, atomizador_c o calentador" }],
    });
    expect(pruebaMaxima_s("ventilador")).toBe(10);
    expect(pruebaMaxima_s("luz_1", "luz")).toBe(10);
    expect(pruebaMaxima_s("bomba", "rellenado")).toBe(5);
  });
});

describe("salidasDe", () => {
  it("las cuatro de siempre primero, aunque falten, y detrás las de la composición y las del estado", () => {
    const actuador = (instalado: boolean, funcion?: string) => ({
      instalado,
      encendido: false,
      motivo: "en_consigna",
      encendido_s: 0,
      bloqueo_restante_s: 0,
      ...(funcion ? { funcion } : {}),
    });
    const estado = {
      actuadores: {
        atomizador_a: actuador(true),
        atomizador_b: actuador(true),
        ventilador: actuador(true),
        calentador: actuador(false),
        ventilador_2: actuador(true, "extraccion"),
      },
    };
    const lista = salidasDe(estado, null);
    expect(lista.map((s) => [s.id, s.nombre, s.funcion, s.fija, s.instalada])).toEqual([
      ["atomizador_a", "Atomizador A", "humedad", true, true],
      ["atomizador_b", "Atomizador B", "humedad", true, true],
      ["ventilador", "Ventilador", "extraccion", true, true],
      ["calentador", "Calentador", "calor", true, false],
      ["ventilador_2", "Ventilador 2", "extraccion", false, true],
    ]);
    expect(salidasDe(null).map((s) => s.id)).toEqual(["atomizador_a", "atomizador_b", "ventilador", "calentador"]);
  });
});

describe("simulador: pines y salidas añadidas", () => {
  let sim: SimuladorEnMarcha | null = null;
  afterEach(async () => {
    await sim?.parar();
    sim = null;
  });
  const arrancar = async (opciones: Partial<ConstructorParameters<typeof EstacionSimulada>[0]> = {}) => {
    sim = await arrancarSimulador({ nombre: "caja1", host: "127.0.0.1", reloj: false, aleatorio: () => 0.5, claveOta: CLAVE, ...opciones });
    return new ClienteEstacion(`127.0.0.1:${sim.puerto}`);
  };

  it("añade un atomizador por HTTP: reinicia y sale en el estado, la ficha, el historial y la prueba", async () => {
    const cliente = await arrancar();
    expect((await cliente.info()).capacidades).toEqual(expect.arrayContaining([CAPACIDADES.composicion_pines, CAPACIDADES.salidas_extra]));
    const nueva = await cliente.cambiarComposicion({ salidas: { atomizador_c: { funcion: "humedad", pin: 13, conmutador: "rele" } } }, CLAVE);
    expect(nueva.reinicio).toBe(true);
    expect(Object.keys(nueva.salidas).at(-1)).toBe("atomizador_c");

    const estado = await cliente.estado();
    expect(Object.keys(estado.actuadores)).toEqual(["atomizador_a", "atomizador_b", "ventilador", "calentador", "atomizador_c"]);
    expect(estado.actuadores.atomizador_c).toMatchObject({ funcion: "humedad", salida: { pin: 13, activo_bajo: false } });
    expect(estado.actuadores.ventilador.funcion).toBe("extraccion");

    const ficha = await cliente.placa();
    expect(ficha.salidas.atomizador_c).toMatchObject({ pin: 13, funcion: "humedad", conmutador: "rele", pwm: false });
    expect(ficha.pines?.libres_salida).toEqual([14, 16, 17, 18, 19, 23]);

    for (let i = 0; i < 61; i++) sim!.estacion.paso(1);
    const h = await cliente.historial();
    expect(h.muestras.at(-1)?.extras).toHaveProperty("atomizador_c");

    const prueba = await cliente.probarSalida({ actuador: "atomizador_c", duracion_s: 2 }, CLAVE);
    expect(prueba).toMatchObject({ activa: true, actuador: "atomizador_c" });
    expect((await cliente.estado()).actuadores.atomizador_c).toMatchObject({ encendido: true, motivo: "prueba" });

    // Y se quita con null.
    await cliente.cambiarComposicion({ salidas: { atomizador_c: null } }, CLAVE);
    expect(Object.keys((await cliente.estado()).actuadores)).toHaveLength(4);
  });

  it("una añadida de humedad nebuliza con las de siempre y lleva su propio tiempo máximo", async () => {
    await arrancar({ salidasExtra: [{ id: "atomizador_c", funcion: "humedad", pin: 13 }] });
    const e = sim!.estacion;
    // Si pilla a los atomizadores en el reposo de una ráfaga, hasta que empiece la siguiente.
    do {
      e.humedad_pct = 50;
      e.paso(1);
    } while (e.actuadores.atomizador_a.motivo === "reposo");
    expect(e.estado().actuadores.atomizador_c).toMatchObject({ encendido: true, motivo: "bajo_consigna" });
    expect(e.estado().actuadores.atomizador_c.encendido).toBe(e.estado().actuadores.atomizador_a.encendido);
  });

  it("mueve un pin, valida antes de pedir la contraseña y pide la contraseña para cambiar", async () => {
    const cliente = await arrancar();
    await expect(cliente.cambiarComposicion({ salidas: { ventilador: { pin: 25 } } }, CLAVE)).rejects.toMatchObject({
      codigo: "composicion_invalida",
    });
    await expect(cliente.cambiarComposicion({ salidas: { ventilador: { pin: 14 } } }, "otra-clave")).rejects.toMatchObject({
      codigo: "no_autorizado",
    });
    await cliente.cambiarComposicion({ salidas: { ventilador: { pin: 14 } } }, CLAVE);
    expect((await cliente.estado()).actuadores.ventilador.salida?.pin).toBe(14);
  });

  it("sinSalidasExtra imita la primera versión: sin las capacidades, sin funcion ni pines, y rechaza pin", async () => {
    const cliente = await arrancar({ sinSalidasExtra: true });
    const info = await cliente.info();
    expect(info.capacidades).toContain(CAPACIDADES.composicion);
    expect(info.capacidades).not.toContain(CAPACIDADES.salidas_extra);
    expect(info.capacidades).not.toContain(CAPACIDADES.composicion_pines);
    const c = await cliente.composicion();
    expect(c.salidas.ventilador.funcion).toBeUndefined();
    expect(c.sensores).toBeUndefined();
    expect((await cliente.estado()).actuadores.ventilador.funcion).toBeUndefined();
    expect((await cliente.placa()).pines).toBeUndefined();
    await expect(cliente.cambiarComposicion({ salidas: { ventilador: { pin: 14 } } }, CLAVE)).rejects.toMatchObject({
      codigo: "composicion_invalida",
    });
  });

  it("una composición guardada que no vale: arranca con la de fábrica y lo dice en fallos", async () => {
    const { mkdtempSync, writeFileSync, rmSync } = await import("node:fs");
    const { join } = await import("node:path");
    const { tmpdir } = await import("node:os");
    const dir = mkdtempSync(join(tmpdir(), "setops-compos-"));
    try {
      const archivoComposicion = join(dir, "c.json");
      writeFileSync(archivoComposicion, JSON.stringify({ v: 2, conmutadores: {}, extras: [{ id: "x", funcion: "humedad" }] }));
      const e = new EstacionSimulada({ nombre: "caja1", archivoComposicion });
      expect(e.estado().fallos).toContainEqual(expect.objectContaining({ sensor: "composicion", codigo: "invalida" }));
      expect(Object.keys(e.estado().actuadores)).toHaveLength(4);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
