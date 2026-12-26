// Sensor de luz BH1750 (docs/api.md, capacidad `bh1750`, firmware 0.35.0). Solo informa: el
// simulador lo reproduce según las luces y su brillo, el cliente lo valida, la web lo guarda, lo
// enseña y lo exporta solo en las cajas que lo llevan, cuenta las horas de luz reales del día y
// avisa si la luz no cuadra con lo que la placa dice que tiene encendido.

import type { DatabaseSync } from "node:sqlite";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MedidaLuz } from "@/app/componentes/tarjeta-estado";
import { MotorAlertas, alertasActivas, configuracionAlertas } from "@/lib/alertas";
import { esReglaCallable } from "@/lib/alertas-calladas";
import { ErrorEstacion, comprobarEstado, comprobarPlaca } from "@/lib/api-estacion/cliente";
import { IDS_PROHIBIDOS } from "@/lib/api-estacion/composicion";
import { CONSIGNAS_DE_FABRICA } from "@/lib/api-estacion/consignas";
import { horaDeLaWeb } from "@/lib/api-estacion/hora";
import { CAPACIDADES, IDS_SENSOR_PLACA, luzMedida, nombreOrigenFallo, type EstadoEstacion } from "@/lib/api-estacion/tipos";
import { detalleEstacion } from "@/lib/api-v1";
import { abrirBaseDeDatos } from "@/lib/db";
import { sensoresVigilados } from "@/lib/entrega";
import { guardarEstacion, type Estacion } from "@/lib/estaciones";
import { HORA_S, agregarHoras, guardarLectura, leerAgregadosHora } from "@/lib/historico";
import { luzDeHoyYAyer, luzFrenteASalidas } from "@/lib/luz-medida";
import { direccionesDesconocidas, filasSensores } from "@/lib/placas";
import { conexionDe, type EstadoVivo } from "@/lib/recolector";
import { leerSalud } from "@/lib/salud";
import { EstacionSimulada, type OpcionesSimulador } from "../simulador/estacion-simulada";

const ZONA = "Europe/Madrid";
const LUZ = { id: "luz_1", funcion: "luz", pin: 13, conmutador: "mosfet", activoBajo: false, pidePwm: true } as const;
/** Mediodía y las 23:00 en Madrid: dentro y fuera del horario de fábrica (08:00 a 20:00). */
const MEDIODIA = Date.UTC(2026, 11, 7, 11, 0, 0);
const NOCHE = Date.UTC(2026, 11, 7, 22, 0, 0);

function caja(opciones: Partial<OpcionesSimulador> = {}, hora = MEDIODIA): EstacionSimulada {
  const e = new EstacionSimulada({ nombre: "caja1", aleatorio: () => 0.5, sensorLuz: true, salidasExtra: [LUZ], ...opciones });
  e.reloj.poner(horaDeLaWeb(hora, ZONA), e.uptime_s);
  pasos(e, 60);
  return e;
}
function pasos(e: EstacionSimulada, segundos: number) {
  for (let s = 0; s < segundos; s++) e.paso(1);
}
const SIN_ACTIVIDAD = { atomizador_a: 0, atomizador_b: 0, ventilador: 0, calentador: 0 };
const lux = (e: EstacionSimulada) => luzMedida(e.estado() as EstadoEstacion);

describe("simulador y cliente", () => {
  it("mide según el horario y el brillo", () => {
    expect(lux(caja())).toBe(12_002.5);
    expect(lux(caja({}, NOCHE))).toBe(2.5);
    const media = caja();
    media.funciones.luz.brillo_pct = 40;
    pasos(media, 5);
    expect(lux(media)).toBe(4802.5);
    media.focoFundido = true;
    expect(lux(media)).toBe(2.5);
    media.luzDeFuera_lux = 90_000;
    expect(lux(media)).toBe(54_612.5);
  });

  it("sin el sensor, o con un firmware anterior, no sale en ningún sitio ni da fallo", () => {
    for (const opciones of [{ sensorLuz: false }, { sinBh1750: true }, { sinLuzRegulable: true }]) {
      const e = caja(opciones);
      const estado = comprobarEstado(structuredClone(e.estado()));
      expect(estado.sensores).not.toHaveProperty("bh1750");
      expect(estado.fallos).toEqual([]);
      expect(luzMedida(estado)).toBeNull();
      const placa = comprobarPlaca(structuredClone(e.placa()));
      expect(Object.keys(placa.sensores)).toEqual([...IDS_SENSOR_PLACA]);
      expect(filasSensores(placa, { estado, ultimaRespuesta: 0 }, true)).toHaveLength(4);
      expect(sensoresVigilados(estado)).not.toContain("sensor de luz");
    }
    // El firmware anuncia que lo conoce aunque no haya ninguno conectado.
    expect(caja({ sensorLuz: false }).info().capacidades).toContain(CAPACIDADES.bh1750);
    expect(caja({ sinBh1750: true }).info().capacidades).not.toContain(CAPACIDADES.bh1750);
  });

  it("caído, sale en los fallos y no cambia ninguna salida; la ficha cuenta sus fallos", () => {
    const bien = caja();
    const mal = caja();
    mal.fallarLuz(true);
    for (let s = 0; s < 300; s++) {
      bien.paso(1);
      mal.paso(1);
      expect(mal.estado().actuadores).toEqual(bien.estado().actuadores);
    }
    const estado = comprobarEstado(structuredClone(mal.estado()));
    expect(estado.control).toEqual(bien.estado().control);
    expect(estado.sensores.bh1750).toEqual({ ok: false, luz_lux: null, edad_s: 300 });
    expect(estado.fallos).toEqual([{ sensor: "bh1750", codigo: "sin_respuesta", mensaje: "El BH1750 no responde en 0x23", desde_s: 60 }]);
    expect(nombreOrigenFallo("bh1750")).toBe("Sensor de luz");
    const placa = comprobarPlaca(structuredClone(mal.placa()));
    expect(placa.sensores.bh1750).toMatchObject({ instalado: true, detectado: false, direccion: "0x23", serie: null, fallos: 61 });
    mal.fallarLuz(false);
    expect(mal.estado().fallos).toEqual([]);
    expect(lux(mal)).toBe(12_002.5);
  });

  it("su dirección no es la de un aparato desconocido y tiene su fila en la placa", () => {
    const e = caja();
    const placa = comprobarPlaca(structuredClone(e.placa()));
    expect(placa.i2c.escaneo.direcciones).toEqual(["0x23", "0x44", "0x62"]);
    expect(direccionesDesconocidas(placa)).toEqual([]);
    const fila = filasSensores(placa, { estado: e.estado() as EstadoEstacion, ultimaRespuesta: 0 }, true).at(-1)!;
    expect(fila).toMatchObject({ id: "bh1750", conexion: "I²C 0x23", instalado: true, responde: true });
    expect(fila.lectura).toMatch(/lx$/);
  });

  it("el cliente rechaza una medida que no es un número", () => {
    const malo = structuredClone(caja().estado()) as unknown as { sensores: { bh1750: Record<string, unknown> } };
    malo.sensores.bh1750.luz_lux = "mucha";
    expect(() => comprobarEstado(malo)).toThrow(ErrorEstacion);
  });

  it("ninguna salida puede llamarse como el sensor", () => {
    expect(IDS_PROHIBIDOS).toContain("bh1750");
  });
});

describe("se guarda y se enseña solo donde la hay", () => {
  let db: DatabaseSync;
  let con: Estacion;
  let sin: Estacion;
  beforeEach(() => {
    db = abrirBaseDeDatos(":memory:");
    con = guardarEstacion(caja().info(), "10.0.0.1", "manual", db).estacion;
    sin = guardarEstacion({ ...caja({ sensorLuz: false }).info(), mac: "24:6f:28:00:00:02", nombre: "caja2" }, "10.0.0.2", "manual", db).estacion;
  });
  afterEach(() => db.close());

  /** Una lectura con esos lux; `null`, el sensor caído. */
  function leer(id: number, ts: number, luz_lux: number | null) {
    const e = structuredClone(caja().estado()) as EstadoEstacion;
    e.sensores.bh1750 = { ok: luz_lux !== null, luz_lux, edad_s: 1 };
    guardarLectura(id, e, CONSIGNAS_DE_FABRICA, ts, SIN_ACTIVIDAD, db);
  }

  it("por minutos y resumida por horas", () => {
    const hora = Math.floor(MEDIODIA / 1000);
    [100, 300, null, 500].forEach((v, i) => leer(con.id, hora + i * 60, v));
    guardarLectura(sin.id, caja({ sensorLuz: false }).estado() as EstadoEstacion, CONSIGNAS_DE_FABRICA, hora, SIN_ACTIVIDAD, db);
    agregarHoras(con.id, hora, hora + HORA_S, hora + HORA_S, db);
    agregarHoras(sin.id, hora, hora + HORA_S, hora + HORA_S, db);
    expect(leerAgregadosHora(con.id, 0, hora + HORA_S, db)[0]).toMatchObject({
      luz_lux_media: 300,
      luz_lux_min: 100,
      luz_lux_max: 500,
      luz_lux_n: 3,
    });
    expect(leerAgregadosHora(sin.id, 0, hora + HORA_S, db)[0]).toMatchObject({ luz_lux_media: null, luz_lux_n: 0 });
    // La salud del sensor sale solo en la que lo lleva, con el hueco contado.
    const ahora_s = hora + 240;
    expect(leerSalud(con.id, { ahora_s, db, luzInstalado: true }).sensores.at(-1)).toMatchObject({ id: "bh1750", lecturas: 4, validas: 3 });
    expect(leerSalud(sin.id, { ahora_s, db }).sensores.map((s) => s.id)).not.toContain("bh1750");
  });

  it("en /api/v1 va en su grupo, y `null` en la caja sin sensor", () => {
    const vivo = (e: EstacionSimulada) => ({ vivo: () => ({ estado: e.estado() }) as unknown as EstadoVivo });
    expect(detalleEstacion(con.id, vivo(caja()), MEDIODIA, db, ZONA)!.luz).toEqual({ ok: true, luz_lux: 12_003 });
    expect(detalleEstacion(sin.id, vivo(caja({ sensorLuz: false })), MEDIODIA, db, ZONA)!.luz).toBeNull();
  });

  it("horas de luz reales de hoy y de ayer, por el día local", () => {
    // Medianoche del 7 de diciembre en Madrid.
    const hoy = Date.UTC(2026, 11, 6, 23, 0, 0) / 1000;
    for (let m = 0; m < 90; m++) leer(con.id, hoy + 8 * HORA_S + m * 60, 6000);
    leer(con.id, hoy + 1, 99);
    for (let m = 0; m < 30; m++) leer(con.id, hoy - HORA_S + m * 60, 1000);
    const r = luzDeHoyYAyer(con.id, hoy + 12 * HORA_S, ZONA, 100, db);
    expect(r.hoy).toMatchObject({ con_luz_s: 90 * 60, minutos: 91 });
    expect(r.hoy!.lux_h).toBeCloseTo(9000, -1);
    expect(r.ayer).toEqual({ con_luz_s: 30 * 60, lux_h: 500, minutos: 30 });
    expect(luzDeHoyYAyer(sin.id, hoy, ZONA, 100, db)).toEqual({ hoy: null, ayer: null });
  });

  it("la tarjeta de «Ahora»: con el sensor, caído y sin él", () => {
    const pintar = (estado: EstadoEstacion) =>
      renderToStaticMarkup(
        createElement(MedidaLuz, {
          estado,
          dias: { hoy: { con_luz_s: 5 * 3600, lux_h: 1, minutos: 300 }, ayer: { con_luz_s: 41_400, lux_h: 1, minutos: 1440 } },
        }),
      );
    const bien = pintar(caja().estado() as EstadoEstacion);
    expect(bien).toMatch(/12\.003.*lx/);
    expect(bien).toContain("ayer, 11,5 h");
    const e = caja();
    e.fallarLuz(true);
    expect(pintar(e.estado() as EstadoEstacion)).toContain("sensor sin lectura");
    expect(pintar(caja({ sensorLuz: false }).estado() as EstadoEstacion)).toBe("");
  });
});

describe("la luz medida frente a la salida", () => {
  it("sin sensor o sin luz no aplica; con poco brillo o en pausa, no se sabe", () => {
    const estado = (e: EstacionSimulada) => e.estado() as EstadoEstacion;
    expect(luzFrenteASalidas(estado(caja({ sensorLuz: false })))).toBe("no_aplica");
    expect(luzFrenteASalidas(estado(caja({ salidasExtra: [] })))).toBe("no_aplica");
    const tenue = estado(caja());
    tenue.sensores.bh1750!.luz_lux = 20;
    expect(luzFrenteASalidas(tenue)).toMatchObject({ regla: "luz_no_medida", discrepa: true, salidas: ["luz_1"] });
    tenue.actuadores.luz_1.potencia_pct = 5;
    expect(luzFrenteASalidas(tenue)).toBeNull();
    const enPausa = estado(caja({}, NOCHE));
    enPausa.sensores.bh1750!.luz_lux = 400;
    expect(luzFrenteASalidas(enPausa)).toMatchObject({ regla: "luz_inesperada", discrepa: true });
    enPausa.pausa = { ...enPausa.pausa!, activa: true };
    expect(luzFrenteASalidas(enPausa)).toBeNull();
  });
});

describe("alertas", () => {
  const MIN = 60_000;
  let db: DatabaseSync;
  let estacion: Estacion;
  let reloj: number;
  beforeEach(() => {
    db = abrirBaseDeDatos(":memory:");
    estacion = guardarEstacion(caja().info(), "10.0.0.9", "manual", db).estacion;
    reloj = MEDIODIA;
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
      const { objetivo_pct: humedad_pct } = CONSIGNAS_DE_FABRICA.humedad;
      estado.control = { humedad_pct, temperatura_c: CONSIGNAS_DE_FABRICA.temperatura.objetivo_c, co2_ppm: 600 };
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
  const reglas = () => alertasActivas(estacion.id, db).map((a) => (a.clave ? `${a.regla}:${a.clave}` : a.regla));

  it("la luz debía estar encendida y no se mide: salta a los 15 min, sigue de noche y se va al volver la luz", () => {
    const motor = motorCon();
    const dia = caja();
    durante(motor, 30, dia);
    expect(reglas()).toEqual([]);
    dia.focoFundido = true;
    durante(motor, 14, dia);
    expect(reglas()).toEqual([]);
    durante(motor, 3, dia);
    expect(reglas()).toEqual(["luz_no_medida"]);
    expect(alertasActivas(estacion.id, db)[0]).toMatchObject({ gravedad: "aviso", titulo: "la luz está encendida y no se mide luz" });
    expect(alertasActivas(estacion.id, db)[0].mensaje).toMatch(/debería estar encendida \(.+\) y el sensor solo mide 3 lx/);
    durante(motor, 60, caja({}, NOCHE));
    expect(reglas()).toEqual(["luz_no_medida"]);
    dia.focoFundido = false;
    durante(motor, 1, dia);
    expect(reglas()).toEqual([]);
  });

  it("la contraria: apagada por horario y se mide luz", () => {
    const motor = motorCon();
    const noche = caja({}, NOCHE);
    durante(motor, 30, noche);
    expect(reglas()).toEqual([]);
    noche.luzDeFuera_lux = 400;
    durante(motor, 16, noche);
    expect(reglas()).toEqual(["luz_inesperada"]);
    expect(alertasActivas(estacion.id, db)[0].mensaje).toMatch(/debería estar apagada \(.+\) y el sensor mide 403 lx/);
    noche.luzDeFuera_lux = 0;
    durante(motor, 1, noche);
    expect(reglas()).toEqual([]);
  });

  it("con el sensor caído avisa del sensor, sin resolver la de la luz; sin sensor o fuera de servicio se resuelve", () => {
    const motor = motorCon();
    const dia = caja();
    dia.focoFundido = true;
    durante(motor, 16, dia);
    dia.fallarLuz(true);
    pasos(dia, 360);
    durante(motor, 1, dia);
    expect(reglas().sort()).toEqual(["fallo_sensor:bh1750", "luz_no_medida"]);
    expect(alertasActivas(estacion.id, db).find((a) => a.regla === "fallo_sensor")).toMatchObject({ gravedad: "aviso", titulo: "fallo del sensor de luz" });
    durante(motor, 1, caja({ sensorLuz: false }));
    expect(reglas()).toEqual([]);
    dia.fallarLuz(false);
    durante(motor, 16, dia);
    expect(reglas()).toEqual(["luz_no_medida"]);
    durante(motor, 1, dia, { fuera_de_servicio: true });
    expect(reglas()).toEqual([]);
  });

  it("espera y umbral salen de sus variables, y se pueden callar en una caja", () => {
    expect(configuracionAlertas({ SETOPS_ALERTA_LUZ_LUX: "250", SETOPS_ALERTA_LUZ_MEDIDA_MIN: "5" }).config).toMatchObject({ luzLux: 250, luzMedidaMs: 5 * MIN });
    const apagada = motorCon({ SETOPS_ALERTA_LUZ_MEDIDA_MIN: "no" });
    const dia = caja();
    dia.focoFundido = true;
    durante(apagada, 30, dia);
    expect(reglas()).toEqual([]);
    expect([esReglaCallable("luz_no_medida"), esReglaCallable("luz_inesperada")]).toEqual([true, true]);
  });
});
