// Las caídas de la WiFi, los fallos de cada sensor por tipo y las recuperaciones del bus I²C
// en `GET /api/placa` (capacidad `diagnostico_red`, firmware 0.26.0): la validación del
// cliente, lo que cuenta el simulador y los textos de «Chip, red y diagnóstico».

import { afterEach, describe, expect, it } from "vitest";
import { ClienteEstacion, ErrorEstacion, comprobarPlaca } from "@/lib/api-estacion/cliente";
import {
  filasFallosPorTipo,
  pistasDeFallos,
  resumenCaidasRed,
  resumenFallosSensores,
  resumenUltimaLarga,
  textoCaidasRed,
  textoFallosPorTipo,
  tieneDiagnosticoRed,
} from "@/lib/api-estacion/diagnostico-red";
import { CAPACIDADES, type FichaPlaca, type RedPlaca } from "@/lib/api-estacion/tipos";
import { EstacionSimulada, arrancarSimulador, type SimuladorEnMarcha } from "../simulador/estacion-simulada";
import { WIFI_SIN_RESPUESTA } from "../simulador/escenarios";

function avanzar(e: EstacionSimulada, segundos: number): void {
  for (let i = 0; i < segundos; i += 1) e.paso(1);
}

/** La ficha de un firmware anterior al 0.26.0, sacada del simulador. */
function fichaVieja(): FichaPlaca {
  return new EstacionSimulada({ nombre: "caja1", aleatorio: () => 0.5, sinDiagnosticoRed: true }).placa();
}

const CAIDAS = { caidas: 2, ultima_caida_s: 41, sin_red_s: 95, portales_sin_red: 1 };
const POR_TIPO = { sin_respuesta: 8, crc: 3, fuera_de_rango: 1, saturado: 0 };

/** La ficha vieja con los campos nuevos, como la manda el firmware 0.26.0. */
function fichaNueva(): FichaPlaca {
  const ficha = fichaVieja();
  Object.assign(ficha.red, CAIDAS);
  ficha.i2c.recuperaciones = 2;
  ficha.sensores.sht45.fallos = 12;
  ficha.sensores.sht45.fallos_por_tipo = { ...POR_TIPO };
  ficha.sensores.scd40.fallos_por_tipo = { sin_respuesta: 0, crc: 0, fuera_de_rango: 0, saturado: 0 };
  ficha.sensores.sustrato.fallos_por_tipo = { sin_respuesta: 0, crc: 0, fuera_de_rango: 0, saturado: 0 };
  return ficha;
}

function rechaza(valor: unknown, trozo: string): void {
  try {
    comprobarPlaca(valor);
  } catch (e) {
    expect(e).toBeInstanceOf(ErrorEstacion);
    expect((e as ErrorEstacion).codigo).toBe("respuesta_invalida");
    expect((e as ErrorEstacion).message).toContain(trozo);
    return;
  }
  throw new Error(`comprobarPlaca tenía que rechazarlo (${trozo})`);
}

describe("validación de los campos de diagnostico_red", () => {
  it("una ficha sin ellos (firmware anterior) vale y sale sin ellos", () => {
    const ficha = comprobarPlaca(fichaVieja());
    expect(ficha.red).not.toHaveProperty("caidas");
    expect(ficha.red).not.toHaveProperty("sin_red_s");
    expect(ficha.i2c).not.toHaveProperty("recuperaciones");
    expect(ficha.sensores.sht45).not.toHaveProperty("fallos_por_tipo");
    expect(tieneDiagnosticoRed(ficha)).toBe(false);
  });

  it("acepta los campos nuevos y los devuelve igual", () => {
    const ficha = comprobarPlaca(fichaNueva());
    expect(ficha.red).toMatchObject(CAIDAS);
    expect(ficha.i2c.recuperaciones).toBe(2);
    expect(ficha.sensores.sht45.fallos_por_tipo).toEqual(POR_TIPO);
    expect(ficha.sensores.deposito).not.toHaveProperty("fallos_por_tipo");
    expect(tieneDiagnosticoRed(ficha)).toBe(true);
  });

  it("sin ninguna caída, ultima_caida_s es null", () => {
    const cruda = fichaNueva();
    Object.assign(cruda.red, { caidas: 0, ultima_caida_s: null, sin_red_s: 3, portales_sin_red: 0 });
    expect(comprobarPlaca(cruda).red.ultima_caida_s).toBeNull();
  });

  it("rechaza las caídas a medias o que no son enteros, diciendo qué campo", () => {
    type Cruda = { red: Record<string, unknown>; i2c: Record<string, unknown> };
    const con = (cambio: (f: Cruda) => void) => {
      const f = fichaNueva();
      cambio(f as unknown as Cruda);
      return f;
    };
    rechaza(con((f) => delete f.red.sin_red_s), "falta red.sin_red_s");
    rechaza(con((f) => delete f.red.ultima_caida_s), "falta red.ultima_caida_s");
    rechaza(con((f) => delete f.red.portales_sin_red), "falta red.portales_sin_red");
    rechaza(con((f) => (f.red.caidas = -1)), "red.caidas");
    rechaza(con((f) => (f.red.caidas = "2")), "red.caidas");
    rechaza(con((f) => (f.red.ultima_caida_s = 1.5)), "red.ultima_caida_s");
    rechaza(con((f) => (f.red.sin_red_s = null)), "red.sin_red_s");
    rechaza(con((f) => (f.i2c.recuperaciones = "muchas")), "i2c.recuperaciones");
    rechaza(con((f) => (f.i2c.recuperaciones = -1)), "i2c.recuperaciones");
  });

  it("rechaza un desglose de fallos incompleto o que no es de enteros", () => {
    const con = (porTipo: unknown) => {
      const f = fichaNueva();
      (f.sensores.sht45 as unknown as Record<string, unknown>).fallos_por_tipo = porTipo;
      return f;
    };
    rechaza(con({ sin_respuesta: 1, crc: 0, fuera_de_rango: 0 }), "falta sensores.sht45.fallos_por_tipo.saturado");
    rechaza(con({ ...POR_TIPO, crc: -3 }), "sensores.sht45.fallos_por_tipo.crc");
    rechaza(con("ninguno"), "sensores.sht45.fallos_por_tipo no es un objeto");
    // Un tipo de fallo que la web no conoce se ignora, como cualquier campo de más.
    expect(comprobarPlaca(con({ ...POR_TIPO, magnetico: 4 })).sensores.sht45.fallos_por_tipo).toEqual(POR_TIPO);
  });
});

describe("textos del diagnóstico de la red", () => {
  const red = (cambio: Partial<RedPlaca> = {}): RedPlaca => ({ ...fichaNueva().red, ...cambio });

  it("las caídas, con lo que duró la última", () => {
    expect(textoCaidasRed(red())).toBe("2 desde el último arranque; la última duró 41 s");
    expect(textoCaidasRed(red({ caidas: 1, ultima_caida_s: 90 }))).toBe("1 desde el último arranque; duró 1 min 30 s");
    expect(textoCaidasRed(red({ caidas: 0, ultima_caida_s: null }))).toBe("ninguna desde el último arranque");
    // La ficha de una placa que sigue sin WiFi (leída por el portal): la caída no ha acabado.
    expect(textoCaidasRed(red({ conectada: false, caidas: 3, ultima_caida_s: 120 }))).toBe(
      "3 desde el último arranque; la última dura ya 2 min",
    );
  });

  it("el resumen de la red: el total sin WiFi y la red de configuración, solo si hay algo que decir", () => {
    expect(resumenCaidasRed(red())).toBe(
      "2 desde el último arranque; la última duró 41 s · 1 min 35 s sin WiFi en total · red de configuración abierta 1 vez",
    );
    expect(resumenCaidasRed(red({ portales_sin_red: 0 }))).toBe(
      "2 desde el último arranque; la última duró 41 s · 1 min 35 s sin WiFi en total",
    );
    // Sin caídas, los segundos que tardó en conectar al arrancar no se cuentan…
    expect(resumenCaidasRed(red({ caidas: 0, ultima_caida_s: null, sin_red_s: 4, portales_sin_red: 0 }))).toBe(
      "ninguna desde el último arranque",
    );
    // … salvo que fuera un buen rato (el router apagado al encender la caja).
    expect(resumenCaidasRed(red({ caidas: 0, ultima_caida_s: null, sin_red_s: 600, portales_sin_red: 3 }))).toBe(
      "ninguna desde el último arranque · 10 min sin WiFi en total · red de configuración abierta 3 veces",
    );
  });

  it("la última caída larga: cómo volvió, qué hizo la placa y el error, también uno que no se conoce", () => {
    const larga = { sin_red_s: 2400, reintentos: 1, reinicios_radio: 8, reinicios_placa: 1, clientes_portal: 2, ultimo_error: { codigo: 77, clase: "otro" }, resuelta_con: "arranque" };
    const con = (ultima_larga: typeof larga | null) => red({ recuperacion: { reintentos: 3, reinicios_radio: 0, clientes_portal: 0, ultimo_error: { codigo: 202, clase: "clave_rechazada" }, ultima_larga } });
    expect(resumenUltimaLarga(con(larga))).toBe(
      "40 min sin WiFi; volvió al encender la placa otra vez · 1 reintento · WiFi reiniciada 8 veces · la placa se reinició 1 vez · 2 aparatos en la red de configuración · último error: error 77",
    );
    expect(resumenUltimaLarga(con(null))).toBeNull();
    expect(resumenUltimaLarga(red())).toBeNull();
    expect(resumenCaidasRed(con(null))).toContain("3 reintentos · último error: el router rechazó la contraseña o no contestó a tiempo (error 202)");
    const mala = fichaNueva();
    Object.assign(mala.red, { recuperacion: { reintentos: -1, reinicios_radio: 0, clientes_portal: 0, ultimo_error: null, ultima_larga: null } });
    rechaza(mala, "red.recuperacion.reintentos");
  });

  it("el resumen de los sensores: solo los que han fallado y el bus si se liberó", () => {
    const ficha = fichaNueva();
    expect(resumenFallosSensores(ficha)).toBe(
      "SHT45: 12 (8 sin respuesta, 3 de CRC, 1 fuera de rango) · bus I²C liberado 2 veces",
    );
    ficha.i2c.recuperaciones = 0;
    ficha.sensores.sht45.fallos_por_tipo = { sin_respuesta: 0, crc: 0, fuera_de_rango: 0, saturado: 0 };
    expect(resumenFallosSensores(ficha)).toBe("ninguno desde el último arranque");
    ficha.i2c.recuperaciones = 1;
    expect(resumenFallosSensores(ficha)).toBe("bus I²C liberado 1 vez");
  });

  it("sin los campos (firmware anterior) no hay texto", () => {
    const vieja = fichaVieja();
    expect(textoCaidasRed(vieja.red)).toBeNull();
    expect(resumenCaidasRed(vieja.red)).toBeNull();
    expect(resumenFallosSensores(vieja)).toBeNull();
  });

  it("los fallos por tipo: el total y solo los tipos que ha habido", () => {
    expect(textoFallosPorTipo(POR_TIPO)).toBe("12: 8 sin respuesta, 3 de CRC, 1 fuera de rango");
    expect(textoFallosPorTipo({ sin_respuesta: 0, crc: 0, fuera_de_rango: 0, saturado: 2 })).toBe("2: 2 por saturación");
    expect(textoFallosPorTipo({ sin_respuesta: 0, crc: 0, fuera_de_rango: 0, saturado: 0 })).toBe("ninguno");
  });

  it("una fila por sensor montado con desglose, y la pista de cada tipo visto", () => {
    const ficha = fichaNueva();
    // La sonda del sustrato no está montada: no sale aunque traiga su desglose.
    expect(filasFallosPorTipo(ficha).map((f) => [f.id, f.texto])).toEqual([
      ["sht45", "12: 8 sin respuesta, 3 de CRC, 1 fuera de rango"],
      ["scd40", "ninguno"],
    ]);
    const pistas = pistasDeFallos(ficha);
    expect(pistas).toHaveLength(3);
    expect(pistas[0]).toMatch(/Sin respuesta.*cable suelto.*alimentación/);
    expect(pistas[1]).toMatch(/CRC.*ruido.*cable demasiado largo/);
    expect(pistasDeFallos(fichaVieja())).toEqual([]);
    ficha.sensores.sustrato.instalado = true;
    expect(filasFallosPorTipo(ficha).map((f) => f.id)).toEqual(["sht45", "scd40", "sustrato"]);
  });
});

describe("el simulador cuenta las caídas como el firmware", () => {
  it("anuncia la capacidad y, sin caídas, lo cuenta todo a cero", () => {
    const e = new EstacionSimulada({ nombre: "caja1", aleatorio: () => 0.5 });
    expect(e.info().capacidades).toContain(CAPACIDADES.diagnostico_red);
    avanzar(e, 30);
    const ficha = comprobarPlaca(e.placa());
    // El primer segundo tras arrancar es lo que tarda en conectar: tiempo sin red, no una caída.
    expect(ficha.red).toMatchObject({ caidas: 0, ultima_caida_s: null, sin_red_s: 1, portales_sin_red: 0 });
    expect(ficha.i2c.recuperaciones).toBe(0);
    expect(ficha.sensores.sht45.fallos_por_tipo).toEqual({ sin_respuesta: 0, crc: 0, fuera_de_rango: 0, saturado: 0 });
    expect(ficha.sensores.deposito).not.toHaveProperty("fallos_por_tipo");
  });

  it("wifi-inestable: tres caídas por vuelta del guion, y el portal solo con la de 90 s", () => {
    const e = new EstacionSimulada({ nombre: "caja1", aleatorio: () => 0.5, escenario: "wifi-inestable" });
    // Hasta pasada la primera caída, de 15 s.
    avanzar(e, 200);
    expect(e.placa().red).toMatchObject({ caidas: 1, ultima_caida_s: 15, sin_red_s: 16, portales_sin_red: 0 });
    // A media caída (la segunda, de 45 s): la última es lo que lleva.
    avanzar(e, 120);
    expect(e.sinRed).toBe(true);
    expect(e.placa().red).toMatchObject({ caidas: 2, ultima_caida_s: 20, portales_sin_red: 0 });
    // La vuelta entera: 15 + 45 + 90 s sin red, y la de 90 s abre sola la red de configuración.
    avanzar(e, WIFI_SIN_RESPUESTA.periodo_s - 320);
    const red = comprobarPlaca(e.placa()).red;
    expect(red).toMatchObject({ caidas: 3, ultima_caida_s: 90, sin_red_s: 151, portales_sin_red: 1 });
    expect(textoCaidasRed(red)).toBe("3 desde el último arranque; la última duró 1 min 30 s");
  });

  it("una caída larga: reinicia la radio a los 3 min, y lo que hizo sobrevive a un reinicio", () => {
    const e = new EstacionSimulada({ nombre: "caja1", aleatorio: () => 0.5 });
    avanzar(e, 5);
    expect(comprobarPlaca(e.placa()).red.recuperacion).toEqual({ reintentos: 0, reinicios_radio: 0, clientes_portal: 0, ultimo_error: null, ultima_larga: null });
    e.sinRed = true;
    avanzar(e, 150);
    expect(e.placa().red.recuperacion).toMatchObject({ reintentos: 4, reinicios_radio: 0, ultima_larga: null });
    avanzar(e, 60);
    expect(resumenUltimaLarga(e.placa().red)).toContain("sin WiFi; sigue sin ella");
    e.sinRed = false;
    avanzar(e, 2);
    e.reiniciar("reinicio_pedido");
    avanzar(e, 5);
    const red = comprobarPlaca(e.placa()).red;
    expect(red.recuperacion).toMatchObject({ reintentos: 0, reinicios_radio: 0, ultima_larga: { reinicios_radio: 1, resuelta_con: "reintento" } });
    expect(resumenUltimaLarga(red)).toMatch(/^3 min 30 s sin WiFi; volvió al reintentar · \d reintentos · WiFi reiniciada 1 vez · último error: no veía la red \(error 201\)$/);
  });

  it("un reinicio lo pone todo a cero, y su arranque no cuenta como caída", () => {
    const e = new EstacionSimulada({ nombre: "caja1", aleatorio: () => 0.5, escenario: "wifi-inestable" });
    avanzar(e, 200);
    expect(e.placa().red.caidas).toBe(1);
    e.reiniciar("reinicio_pedido");
    avanzar(e, 5);
    expect(e.placa().red).toMatchObject({ caidas: 0, ultima_caida_s: null, sin_red_s: 1, portales_sin_red: 0 });
  });

  it("el escenario reinicios no cuenta caídas: la placa se reinicia, no pierde la WiFi", () => {
    const e = new EstacionSimulada({ nombre: "caja1", aleatorio: () => 0.5, escenario: "reinicios" });
    avanzar(e, 700);
    const red = e.placa().red;
    expect(red.caidas).toBe(0);
    expect(red.ultima_caida_s).toBeNull();
    // Los 5 s que tarda en volver a responder son tiempo sin red tras el arranque.
    expect(red.sin_red_s).toBeLessThanOrEqual(6);
  });

  it("el bus averiado suma recuperaciones y fallos sin respuesta, y siguen contados al arreglarlo", () => {
    const e = new EstacionSimulada({ nombre: "caja1", aleatorio: () => 0.5 });
    avanzar(e, 10);
    e.fallarBus("bus_scl_sin_subida");
    avanzar(e, 65);
    let ficha = comprobarPlaca(e.placa());
    expect(ficha.i2c.recuperaciones).toBe(3);
    expect(ficha.sensores.sht45.fallos_por_tipo?.sin_respuesta).toBe(ficha.sensores.sht45.fallos);
    expect(ficha.sensores.sht45.fallos).toBeGreaterThan(0);
    e.fallarBus(null);
    avanzar(e, 120);
    ficha = comprobarPlaca(e.placa());
    expect(ficha.i2c.recuperaciones).toBe(3);
    expect(pistasDeFallos(ficha)).toHaveLength(1);
    e.fallarBus("bus_bajo");
    expect(e.placa().i2c.recuperaciones).toBe(4);
  });
});

describe("contra el simulador por HTTP", () => {
  let sim: SimuladorEnMarcha | null = null;
  afterEach(async () => {
    await sim?.parar();
    sim = null;
  });

  it("el cliente valida la ficha con los contadores", async () => {
    sim = await arrancarSimulador({ nombre: "caja1", host: "127.0.0.1", reloj: false, escenario: "wifi-inestable" });
    // Arranca al empezar el primer rato sin red: 15 s después vuelve a contestar.
    avanzar(sim.estacion, 15);
    const cliente = new ClienteEstacion(`127.0.0.1:${sim.puerto}`);
    expect((await cliente.info()).capacidades).toContain(CAPACIDADES.diagnostico_red);
    const ficha = await cliente.placa();
    expect(ficha.red.caidas).toBe(1);
    expect(ficha.red.ultima_caida_s).toBe(15);
    expect(ficha.i2c.recuperaciones).toBe(0);
  });

  it("con --sin-diagnostico-red imita un firmware anterior: ni la capacidad ni los campos", async () => {
    for (const opciones of [{ sinDiagnosticoRed: true }, { sinAutoajuste: true }]) {
      sim = await arrancarSimulador({ nombre: "caja1", host: "127.0.0.1", reloj: false, ...opciones });
      const cliente = new ClienteEstacion(`127.0.0.1:${sim.puerto}`);
      expect((await cliente.info()).capacidades).not.toContain(CAPACIDADES.diagnostico_red);
      const cruda = (await (await fetch(`http://127.0.0.1:${sim.puerto}/api/placa`)).json()) as FichaPlaca;
      expect(cruda.red).not.toHaveProperty("caidas");
      expect(cruda.i2c).not.toHaveProperty("recuperaciones");
      expect(cruda.sensores.sht45).not.toHaveProperty("fallos_por_tipo");
      expect(tieneDiagnosticoRed(await cliente.placa())).toBe(false);
      await sim.parar();
      sim = null;
    }
  });
});
