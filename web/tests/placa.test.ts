// La ficha de la placa (`GET /api/placa`): lo que responde el simulador, igual que el
// firmware, y lo que el cliente acepta y rechaza al validarla.

import { afterEach, describe, expect, it } from "vitest";
import { ClienteEstacion, ErrorEstacion, comprobarPlaca } from "@/lib/api-estacion/cliente";
import { CAPACIDADES, IDS_ACTUADOR, IDS_SENSOR_PLACA } from "@/lib/api-estacion/tipos";
import { arrancarSimulador, type OpcionesSimulador, type SimuladorEnMarcha } from "../simulador/estacion-simulada";

let sim: SimuladorEnMarcha | null = null;

async function arrancar(opciones: Partial<OpcionesSimulador> = {}): Promise<ClienteEstacion> {
  sim = await arrancarSimulador({ nombre: "caja1", host: "127.0.0.1", reloj: false, ...opciones });
  return new ClienteEstacion(`127.0.0.1:${sim.puerto}`);
}

afterEach(async () => {
  await sim?.parar();
  sim = null;
});

/** El ejemplo de docs/api.md, tal cual. */
const EJEMPLO = {
  chip: {
    modelo: "ESP32-D0WD-V3",
    revision: 301,
    nucleos: 2,
    frecuencia_mhz: 240,
    flash_bytes: 4194304,
    particion: "app0",
    sdk: "v5.5.1",
  },
  red: { conectada: true, ip: "192.168.1.50", mdns: "setops-caja1.local", ssid: "MiWifi", canal: 6, rssi_dbm: -58 },
  i2c: { sda: 21, scl: 22, frecuencia_hz: 100000, escaneo: { edad_s: 12, completo: true, direcciones: ["0x44", "0x62"] } },
  sensores: {
    sht45: { instalado: true, detectado: true, conexion: "i2c", direccion: "0x44", serie: "0F3A9C21", fallos: 0 },
    scd40: { instalado: true, detectado: true, conexion: "i2c", direccion: "0x62", serie: "F8969F073BBE", fallos: 3 },
    deposito: { instalado: false, detectado: null, conexion: "digital", pin: 32, serie: null, fallos: 0 },
    sustrato: { instalado: false, detectado: null, conexion: "un_hilo", pin: 4, serie: null, fallos: 0 },
  },
  salidas: {
    atomizador_a: { pin: 25, instalado: true, activo_bajo: false, pwm: false, canal: null },
    atomizador_b: { pin: 26, instalado: true, activo_bajo: false, pwm: false, canal: null },
    ventilador: { pin: 27, instalado: true, activo_bajo: false, pwm: true, canal: 0 },
    calentador: { pin: 33, instalado: true, activo_bajo: false, pwm: false, canal: null },
  },
  pines_reservados: [
    { pin: 0, uso: "boton_boot" },
    { pin: 1, uso: "serie_tx" },
    { pin: 2, uso: "led" },
    { pin: 3, uso: "serie_rx" },
    { pin: 6, uso: "flash" },
    { pin: 7, uso: "flash" },
    { pin: 8, uso: "flash" },
    { pin: 9, uso: "flash" },
    { pin: 10, uso: "flash" },
    { pin: 11, uso: "flash" },
  ],
};

/** Una copia del ejemplo con un cambio, para probar qué rechaza el cliente. */
function con(cambio: (ficha: typeof EJEMPLO & Record<string, unknown>) => void): unknown {
  const copia = structuredClone(EJEMPLO) as typeof EJEMPLO & Record<string, unknown>;
  cambio(copia);
  return copia;
}

function rechaza(valor: unknown, trozo: string): void {
  try {
    comprobarPlaca(valor);
  } catch (e) {
    expect(e).toBeInstanceOf(ErrorEstacion);
    expect((e as ErrorEstacion).codigo).toBe("respuesta_invalida");
    expect((e as ErrorEstacion).message).toContain("/api/placa");
    expect((e as ErrorEstacion).message).toContain(trozo);
    return;
  }
  throw new Error(`comprobarPlaca tenía que rechazarlo (${trozo})`);
}

describe("validación de GET /api/placa", () => {
  it("acepta el ejemplo del contrato y lo devuelve igual", () => {
    expect(comprobarPlaca(EJEMPLO)).toEqual(EJEMPLO);
  });

  it("acepta la red sin conexión y la ficha sin escaneo, con sus null", () => {
    const ficha = comprobarPlaca(
      con((f) => {
        Object.assign(f.red, { conectada: false, ip: null, mdns: null, ssid: null, canal: null, rssi_dbm: null });
        Object.assign(f.i2c.escaneo, { edad_s: null, completo: false, direcciones: [] });
        Object.assign(f.sensores.sht45, { detectado: null, serie: null });
        Object.assign(f.chip, { particion: null });
      }),
    );
    expect(ficha.red).toEqual({ conectada: false, ip: null, mdns: null, ssid: null, canal: null, rssi_dbm: null });
    expect(ficha.i2c.escaneo).toEqual({ edad_s: null, completo: false, direcciones: [] });
    expect(ficha.sensores.sht45.detectado).toBeNull();
    expect(ficha.chip.particion).toBeNull();
  });

  it("ignora lo que no conoce: campos, sensores y salidas de más, usos de pin y conexiones nuevas", () => {
    const ficha = comprobarPlaca(
      con((f) => {
        f.algo_nuevo = { x: 1 };
        (f.chip as Record<string, unknown>).psram_bytes = 0;
        (f.sensores as Record<string, unknown>).luz = { instalado: true };
        (f.salidas as Record<string, unknown>).luces = { pin: 13 };
        f.pines_reservados.push({ pin: 12, uso: "arranque" });
        Object.assign(f.sensores.deposito, { conexion: "analogico", pin: 34 });
      }),
    );
    expect(Object.keys(ficha)).toEqual(["chip", "red", "i2c", "sensores", "salidas", "pines_reservados"]);
    expect(Object.keys(ficha.sensores)).toEqual([...IDS_SENSOR_PLACA]);
    expect(Object.keys(ficha.salidas)).toEqual([...IDS_ACTUADOR]);
    expect(ficha.chip).not.toHaveProperty("psram_bytes");
    expect(ficha.pines_reservados.at(-1)).toEqual({ pin: 12, uso: "arranque" });
    expect(ficha.sensores.deposito).toMatchObject({ conexion: "analogico", pin: 34 });
  });

  it("un sensor I2C lleva dirección y los demás, pin", () => {
    const ficha = comprobarPlaca(EJEMPLO);
    expect(ficha.sensores.sht45).not.toHaveProperty("pin");
    expect(ficha.sensores.sustrato).not.toHaveProperty("direccion");
    rechaza(con((f) => delete (f.sensores.scd40 as Record<string, unknown>).direccion), "falta sensores.scd40.direccion");
    rechaza(con((f) => delete (f.sensores.sustrato as Record<string, unknown>).pin), "falta sensores.sustrato.pin");
  });

  it("rechaza lo que falta o no es del tipo esperado, diciendo qué campo", () => {
    rechaza(null, "no es un objeto");
    rechaza([], "no es un objeto");
    rechaza(con((f) => delete (f as Record<string, unknown>).chip), "falta chip");
    rechaza(con((f) => delete (f.sensores as Record<string, unknown>).sustrato), "falta sensores.sustrato");
    rechaza(con((f) => delete (f.salidas as Record<string, unknown>).calentador), "falta salidas.calentador");
    rechaza(con((f) => Object.assign(f.chip, { modelo: 32 })), "chip.modelo no es un texto");
    rechaza(con((f) => Object.assign(f.chip, { flash_bytes: -1 })), "chip.flash_bytes");
    rechaza(con((f) => Object.assign(f.red, { conectada: "sí" })), "red.conectada");
    rechaza(con((f) => Object.assign(f.red, { ssid: 7 })), "red.ssid no es un texto ni null");
    rechaza(con((f) => Object.assign(f.i2c, { sda: 40 })), "i2c.sda no es un GPIO");
    rechaza(con((f) => Object.assign(f.i2c.escaneo, { direcciones: "0x44" })), "i2c.escaneo.direcciones no es una lista");
    rechaza(con((f) => Object.assign(f.i2c.escaneo, { direcciones: ["0x44", "68"] })), "i2c.escaneo.direcciones[1]");
    rechaza(con((f) => Object.assign(f.i2c.escaneo, { edad_s: 1.5 })), "i2c.escaneo.edad_s");
    rechaza(con((f) => Object.assign(f.sensores.sht45, { detectado: "si" })), "sensores.sht45.detectado");
    rechaza(con((f) => Object.assign(f.sensores.sht45, { direccion: "44" })), "sensores.sht45.direccion");
    rechaza(con((f) => Object.assign(f.sensores.scd40, { fallos: null })), "sensores.scd40.fallos");
    rechaza(con((f) => Object.assign(f.sensores.deposito, { pin: 3.5 })), "sensores.deposito.pin no es un GPIO");
    rechaza(con((f) => Object.assign(f.salidas.ventilador, { canal: "0" })), "salidas.ventilador.canal");
    rechaza(con((f) => Object.assign(f.salidas.calentador, { activo_bajo: 0 })), "salidas.calentador.activo_bajo");
    rechaza(con((f) => Object.assign(f, { pines_reservados: {} })), "pines_reservados no es una lista");
    rechaza(con((f) => f.pines_reservados.push({ pin: -1, uso: "led" })), "pines_reservados[10].pin");
    rechaza(con((f) => (f.pines_reservados[0] = { pin: 0 } as never)), "falta pines_reservados[0].uso");
  });
});

describe("GET /api/placa contra el simulador", () => {
  it("anuncia la capacidad y responde una ficha que el cliente valida", async () => {
    // Con el ventilador en un MOSFET declarado, como el ejemplo (que va por PWM).
    const cliente = await arrancar({ conmutadores: { ventilador: "mosfet" } });
    expect((await cliente.info()).capacidades).toContain(CAPACIDADES.placa);
    const ficha = await cliente.placa();
    // Los mismos pines que el ejemplo del contrato (firmware/include/config.h).
    expect(ficha.i2c).toMatchObject({ sda: 21, scl: 22, frecuencia_hz: 100000 });
    expect(ficha.i2c.escaneo).toEqual({ edad_s: 0, completo: true, direcciones: ["0x44", "0x62"] });
    // Con la capacidad `composicion`, cada salida dice además qué la conmuta; con
    // `salidas_extra`, qué hace; y con `composicion_pines`, qué pines quedan libres.
    expect(ficha.salidas).toEqual({
      atomizador_a: { ...EJEMPLO.salidas.atomizador_a, conmutador: "sin_declarar", funcion: "humedad" },
      atomizador_b: { ...EJEMPLO.salidas.atomizador_b, conmutador: "sin_declarar", funcion: "humedad" },
      ventilador: { ...EJEMPLO.salidas.ventilador, conmutador: "mosfet", funcion: "extraccion" },
      calentador: { ...EJEMPLO.salidas.calentador, conmutador: "sin_declarar", funcion: "calor" },
    });
    expect(ficha.pines).toEqual({ libres_salida: [13, 14, 16, 17, 18, 19, 23], solo_entrada: [34, 35, 36, 39] });
    expect(ficha.pines_reservados).toEqual(EJEMPLO.pines_reservados);
    expect(ficha.red).toMatchObject({ conectada: true, mdns: "setops-caja1.local" });
    expect(ficha.sensores.sht45).toMatchObject({ instalado: true, detectado: true, conexion: "i2c", direccion: "0x44", fallos: 0 });
    expect(ficha.sensores.sht45.serie).toMatch(/^[0-9A-F]{8}$/);
    expect(ficha.sensores.scd40.serie).toMatch(/^[0-9A-F]{12}$/);
    expect(ficha.sensores.deposito).toEqual(EJEMPLO.sensores.deposito);
    // El simulador de ahora trae además el desglose de los fallos (capacidad `diagnostico_red`).
    expect(ficha.sensores.sustrato).toEqual({
      ...EJEMPLO.sensores.sustrato,
      fallos_por_tipo: { sin_respuesta: 0, crc: 0, fuera_de_rango: 0, saturado: 0 },
    });
    // Los pines de las salidas son los mismos que da /api/estado.
    const estado = await cliente.estado();
    for (const id of IDS_ACTUADOR) expect(ficha.salidas[id].pin).toBe(estado.actuadores[id].salida?.pin);
  });

  it("es una lectura: no pide token y solo admite GET", async () => {
    const cliente = await arrancar({ claveOta: "clave-de-prueba", tokenEnEscrituras: true });
    expect((await cliente.info()).auth).toBe("token");
    await expect(cliente.placa()).resolves.toMatchObject({ chip: { nucleos: 2 } });
    const respuesta = await fetch(`http://127.0.0.1:${sim!.puerto}/api/placa`, { method: "POST" });
    expect(respuesta.status).toBe(405);
    expect(respuesta.headers.get("allow")).toBe("GET");
    // Ni la contraseña ni nada que se le parezca viaja en la ficha.
    const cuerpo = await (await fetch(`http://127.0.0.1:${sim!.puerto}/api/placa`)).text();
    expect(cuerpo).not.toContain("clave-de-prueba");
  });

  it("el escaneo del bus se repite como mucho una vez por minuto", async () => {
    const cliente = await arrancar();
    expect((await cliente.placa()).i2c.escaneo.edad_s).toBe(0);
    sim!.estacion.fallar("scd40", true);
    sim!.estacion.paso(59);
    // Aún vale el escaneo de hace 59 s (el sensor sale en él), aunque su serie ya se ha olvidado...
    let ficha = await cliente.placa();
    expect(ficha.i2c.escaneo).toEqual({ edad_s: 59, completo: true, direcciones: ["0x44", "0x62"] });
    expect(ficha.sensores.scd40.serie).toBeNull();
    sim!.estacion.paso(1);
    // ...y al minuto se escanea otra vez y ya no contesta.
    ficha = await cliente.placa();
    expect(ficha.i2c.escaneo).toEqual({ edad_s: 0, completo: true, direcciones: ["0x44"] });
    expect(ficha.sensores.scd40).toMatchObject({ instalado: true, detectado: false, serie: null });
    expect(ficha.sensores.scd40.fallos).toBeGreaterThan(0);
    expect(ficha.sensores.sht45).toMatchObject({ detectado: true, fallos: 0 });
  });

  it("cuenta los fallos de cada sensor desde el arranque, también los de rachas ya pasadas", async () => {
    const cliente = await arrancar();
    sim!.estacion.fallar("sht45", true);
    sim!.estacion.paso(10);
    const durante = (await cliente.placa()).sensores.sht45.fallos;
    expect(durante).toBe(6); // una lectura cada 2 s: en 0, 2, 4, 6, 8 y 10
    sim!.estacion.fallar("sht45", false);
    sim!.estacion.paso(30);
    expect((await cliente.placa()).sensores.sht45.fallos).toBe(durante);
    sim!.estacion.fallar("sht45", true);
    expect((await cliente.placa()).sensores.sht45.fallos).toBe(durante + 1);
    // Un reinicio pone la cuenta a cero.
    sim!.estacion.fallar("sht45", false);
    sim!.estacion.reiniciar("reinicio_pedido");
    expect((await cliente.placa()).sensores.sht45.fallos).toBe(0);
  });

  it("con el bus averiado el escaneo no se completa y no se sabe qué hay conectado", async () => {
    const cliente = await arrancar({ bus: "bus_sda_bajo" });
    const ficha = await cliente.placa();
    expect(ficha.i2c.escaneo).toEqual({ edad_s: 0, completo: false, direcciones: [] });
    expect(ficha.sensores.sht45).toMatchObject({ detectado: null, serie: null });
    expect(ficha.sensores.scd40).toMatchObject({ detectado: null, serie: null });
  });

  it("cuenta los sensores opcionales según sus ajustes", async () => {
    const cliente = await arrancar({ sensorDeposito: true, sondaSustrato: true, sinAgua: true });
    sim!.estacion.paso(2);
    let ficha = await cliente.placa();
    expect(ficha.sensores.deposito).toEqual({ instalado: true, detectado: null, conexion: "digital", pin: 32, serie: null, fallos: 1 });
    expect(ficha.sensores.sustrato).toMatchObject({ instalado: true, detectado: true, conexion: "un_hilo", pin: 4, fallos: 0 });
    expect(ficha.sensores.sustrato.serie).toMatch(/^28[0-9A-F]{14}$/);
    // La sonda suelta: instalada, pero no detectada y sin serie.
    sim!.estacion.fallarSustrato(true);
    ficha = await cliente.placa();
    expect(ficha.sensores.sustrato).toMatchObject({ instalado: true, detectado: false, serie: null, fallos: 1 });
  });

  it("cuenta el calentador que no hay, los relés activos a nivel bajo y el ventilador sin PWM", async () => {
    const cliente = await arrancar({ conCalentador: false, salidasActivasBajo: ["ventilador", "calentador"] });
    const { salidas } = await cliente.placa();
    // Lo activo a nivel bajo pasa a relé en el primer arranque con composición.
    expect(salidas.calentador).toEqual({ pin: 33, instalado: false, activo_bajo: true, pwm: false, canal: null, conmutador: "rele", funcion: "calor" });
    // En un relé no hay PWM.
    expect(salidas.ventilador).toEqual({ pin: 27, instalado: true, activo_bajo: true, pwm: false, canal: null, conmutador: "rele", funcion: "extraccion" });
    expect(salidas.atomizador_a.activo_bajo).toBe(false);
  });

  it("un relé activo a nivel alto (KY-019) no va por PWM aunque la potencia baje del 100 %", async () => {
    const cliente = await arrancar({ conmutadores: { ventilador: "rele" } });
    sim!.estacion.aplicarAjustes({ ...sim!.estacion.ajustes, ventilador_potencia_pct: 50 });
    const { salidas } = await cliente.placa();
    expect(salidas.ventilador).toEqual({ pin: 27, instalado: true, activo_bajo: false, pwm: false, canal: null, conmutador: "rele", funcion: "extraccion" });
  });

  it("sin la capacidad composicion la ficha no trae conmutador y vale la regla de antes", async () => {
    const cliente = await arrancar({ sinComposicion: true });
    const { salidas } = await cliente.placa();
    expect(salidas.ventilador).toEqual(EJEMPLO.salidas.ventilador);
    expect("conmutador" in salidas.atomizador_a).toBe(false);
  });

  it("el cliente rechaza un conmutador que no conoce y acepta la ficha sin él", () => {
    const ficha = structuredClone(EJEMPLO) as unknown as { salidas: Record<string, Record<string, unknown>> };
    expect(comprobarPlaca(ficha).salidas.ventilador.conmutador).toBeUndefined();
    ficha.salidas.ventilador.conmutador = "rele";
    expect(comprobarPlaca(ficha).salidas.ventilador.conmutador).toBe("rele");
    ficha.salidas.ventilador.conmutador = "triac";
    expect(() => comprobarPlaca(ficha)).toThrow(/salidas\.ventilador\.conmutador/);
  });

  it("con --sin-placa imita un firmware anterior: ni la capacidad ni la ruta", async () => {
    const cliente = await arrancar({ sinPlaca: true });
    expect((await cliente.info()).capacidades).not.toContain(CAPACIDADES.placa);
    await expect(cliente.placa()).rejects.toMatchObject({ codigo: "no_encontrado", estadoHttp: 404 });
  });
});
