// Segundo sensor de temperatura y humedad (docs/api.md, capacidad `clima_2`, firmware 0.48.0): un
// SHT31 o un BME280 que solo informa, en la caja o fuera. Lo que lee el cliente de la estación, la
// copia web de la validación de la composición y de los ajustes, y el simulador: que el lazo no lo
// mira, y que una caja sin él o con un firmware anterior sigue como antes.

import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { AJUSTES_DE_FABRICA, ajustesDeFabricaComo, combinarYValidarAjustes, sinCorreccionClima2 } from "@/lib/api-estacion/ajustes";
import {
  ClienteEstacion,
  comprobarAjustes,
  comprobarComposicion,
  comprobarEstado,
  comprobarHistorial,
  comprobarPlaca,
} from "@/lib/api-estacion/cliente";
import {
  IDS_PROHIBIDOS,
  MOTIVO_ID,
  cambioDeModelo,
  combinarModelo,
  compartenDireccion,
  direccionesClima2,
  errorClima2,
  idSalidaValido,
  leerModeloGuardado,
  mismoModelo,
  modeloDeEstacion,
  modeloDeFabrica,
  modeloParaGuardar,
  type AlcanceComposicion,
  type ModeloComposicion,
  type SegundoClimaModelo,
} from "@/lib/api-estacion/composicion";
import { CAMPOS_CLIMA_2, CAMPOS_HISTORIAL } from "@/lib/api-estacion/historial";
import { MODELOS_CLIMA, textoDireccionesClima2 } from "@/lib/api-estacion/modelos-sensor";
import {
  CAPACIDADES,
  FUNCIONES_BASICAS,
  MODELOS_CLIMA_2,
  NOMBRES_SITIO_CLIMA,
  SITIOS_CLIMA,
  humedad2Medida,
  nombreOrigenFallo,
  segundoClima,
  temperatura2Medida,
  type ComposicionEstacion,
  type EstadoEstacion,
} from "@/lib/api-estacion/tipos";
import { alcanceDe } from "@/lib/composicion-formulario";
import { direccionesDesconocidas, filasSensores } from "@/lib/placas";
import { EstacionSimulada, arrancarSimulador, type OpcionesSimulador } from "../simulador/estacion-simulada";

const CLAVE = "clave-de-pruebas";
const caja = (o: Partial<OpcionesSimulador> = {}, pasos = 10) => {
  const e = new EstacionSimulada({ nombre: "caja1", aleatorio: () => 0.5, ...o });
  for (let i = 0; i < pasos; i++) e.paso(1);
  return e;
};
const compuesta = (e: EstacionSimulada) => e.composicion() as ComposicionEstacion;
const estadoDe = (e: EstacionSimulada) => comprobarEstado(JSON.parse(JSON.stringify(e.estado())));
const capacidades = (e: EstacionSimulada) => (e.info() as { capacidades: string[] }).capacidades;
const ALCANCE: AlcanceComposicion = {
  pines: true,
  extras: true,
  funciones: FUNCIONES_BASICAS,
  ausentes: true,
  suelo: true,
  riego: true,
  modelos: true,
  clima2: true,
};
const SHT31_REPETIDO =
  "compartiría dirección I2C con el sensor principal: un SHT31 puede contestar en la 0x45, la del segundo. Pon de segundo un BME280";
const BME280_REPETIDO =
  "compartiría dirección I2C con el sensor principal: los dos BME280 contestan en la 0x76 o en la 0x77. Pon de segundo un SHT31 con ADDR a 3V3 (0x45)";

describe("los nombres y las direcciones", () => {
  it("dos modelos, dos sitios y el nombre del origen del fallo", () => {
    expect(CAPACIDADES.clima_2).toBe("clima_2");
    expect(MODELOS_CLIMA_2).toEqual(["sht31", "bme280"]);
    expect(SITIOS_CLIMA).toEqual(["caja", "exterior"]);
    expect(NOMBRES_SITIO_CLIMA).toEqual({ caja: "En la caja", exterior: "Fuera de la caja" });
    expect(nombreOrigenFallo("clima_2")).toBe("Segundo sensor de clima");
  });

  it("el SHT31 de segundo solo vale en la 0x45; el BME280, en sus dos direcciones", () => {
    expect(direccionesClima2("sht31")).toEqual(["0x45"]);
    expect(direccionesClima2("bme280")).toEqual(["0x76", "0x77"]);
    expect(textoDireccionesClima2("sht31")).toBe("0x45");
    expect(textoDireccionesClima2("bme280")).toBe("0x76 ni en 0x77");
  });

  it("de las seis parejas, solo chocan las de dos sensores iguales", () => {
    const parejas = MODELOS_CLIMA.flatMap((p) => MODELOS_CLIMA_2.map((s) => [p, s, compartenDireccion(p, s)] as const));
    expect(parejas).toEqual([
      ["sht45", "sht31", false],
      ["sht45", "bme280", false],
      ["sht31", "sht31", true],
      ["sht31", "bme280", false],
      ["bme280", "sht31", false],
      ["bme280", "bme280", true],
    ]);
  });

  it("`clima_2` no vale de id de salida, y el motivo lo nombra como el firmware", () => {
    expect(IDS_PROHIBIDOS).toContain("clima_2");
    expect(idSalidaValido("clima_2")).toBe(false);
    expect(MOTIVO_ID).toContain("(sht45, scd40, bus, deposito, sustrato, bh1750, clima_2, suelo_1, suelo_2, bandeja, ph, ec, composicion, hora, rellenado, riego ni las columnas del historial)");
  });
});

describe("la composición", () => {
  const de = (clima_2: unknown, modeloClima: "sht45" | "sht31" | "bme280" = "sht45") =>
    combinarModelo({ ...modeloDeFabrica(), modeloClima }, { sensores: { clima_2 } }, ALCANCE);

  it.each([
    ["sht45", "sht31", null],
    ["sht45", "bme280", null],
    ["sht31", "bme280", null],
    ["bme280", "sht31", null],
    ["sht31", "sht31", SHT31_REPETIDO],
    ["bme280", "bme280", BME280_REPETIDO],
  ] as const)("con un %s de principal, un %s de segundo", (principal, modelo, motivo) => {
    const r = de({ instalado: true, modelo }, principal);
    if (motivo === null) {
      expect(r).toMatchObject({ ok: true, modelo: { clima2: { instalado: true, modelo, sitio: "caja" } } });
    } else {
      expect(r).toEqual({ ok: false, detalles: [{ campo: "sensores.clima_2.modelo", motivo }] });
      // Sin instalar no choca con nada: solo se guarda de qué modelo sería.
      expect(de({ instalado: false, modelo }, principal).ok).toBe(true);
    }
  });

  it("cambiar el principal al modelo del segundo ya instalado también se rechaza", () => {
    const actual = { ...modeloDeFabrica(), modeloClima: "sht45" as const, clima2: { instalado: true, modelo: "sht31" as const, sitio: "caja" as const } };
    expect(combinarModelo(actual, { sensores: { sht45: { modelo: "sht31" } } }, ALCANCE)).toEqual({
      ok: false,
      detalles: [{ campo: "sensores.clima_2.modelo", motivo: SHT31_REPETIDO }],
    });
    expect(errorClima2(actual)).toBeNull();
  });

  it("modelo, sitio, instalado y campos que no valen, con los motivos del firmware", () => {
    for (const modelo of ["sht45", "dht22", "SHT31", null, 3]) {
      expect(de({ modelo }), String(modelo)).toEqual({
        ok: false,
        detalles: [{ campo: "sensores.clima_2.modelo", motivo: "debe ser sht31 o bme280" }],
      });
    }
    for (const sitio of ["fuera", "Caja", null, 1]) {
      expect(de({ sitio }), String(sitio)).toEqual({
        ok: false,
        detalles: [{ campo: "sensores.clima_2.sitio", motivo: "debe ser caja o exterior" }],
      });
    }
    expect(de({ instalado: "si" })).toEqual({ ok: false, detalles: [{ campo: "sensores.clima_2.instalado", motivo: "debe ser true o false" }] });
    expect(de({ pin: 4 })).toEqual({ ok: false, detalles: [{ campo: "sensores.clima_2.pin", motivo: "campo desconocido" }] });
    expect(de("sht31")).toEqual({ ok: false, detalles: [{ campo: "sensores.clima_2", motivo: "debe ser un objeto" }] });
  });

  it("es parcial: lo que no se dice se queda como estaba", () => {
    const r = de({ instalado: true, modelo: "bme280", sitio: "exterior" });
    expect(r).toMatchObject({ ok: true, modelo: { clima2: { instalado: true, modelo: "bme280", sitio: "exterior" } } });
    if (!r.ok) throw new Error("no vale");
    const quitado = combinarModelo(r.modelo, { sensores: { clima_2: { instalado: false } } }, ALCANCE);
    expect(quitado).toMatchObject({ ok: true, modelo: { clima2: { instalado: false, modelo: "bme280", sitio: "exterior" } } });
  });

  it("un firmware sin la capacidad lo rechaza como sensor desconocido, y uno con ella lo nombra", () => {
    const fabrica = modeloDeFabrica();
    expect(combinarModelo(fabrica, { sensores: { clima_2: { instalado: true } } }, { ...ALCANCE, clima2: false })).toEqual({
      ok: false,
      detalles: [{ campo: "sensores.clima_2", motivo: "sensor desconocido: deposito, sustrato, sht45, scd40, bandeja, suelo_1 o suelo_2" }],
    });
    expect(combinarModelo(fabrica, { sensores: { otro: { pin: 4 } } }, ALCANCE)).toEqual({
      ok: false,
      detalles: [{ campo: "sensores.otro", motivo: "sensor desconocido: deposito, sustrato, sht45, clima_2, scd40, bandeja, suelo_1 o suelo_2" }],
    });
  });

  it("el cambio mínimo manda solo lo que cambia, y nada si la estación no lo conoce", () => {
    const actual: ModeloComposicion = { ...modeloDeFabrica(), clima2: { instalado: false, modelo: "sht31", sitio: "caja" } };
    const con = (clima2: SegundoClimaModelo): ModeloComposicion => ({ ...actual, clima2 });
    expect(cambioDeModelo(actual, con({ instalado: true, modelo: "sht31", sitio: "caja" }))).toEqual({ sensores: { clima_2: { instalado: true } } });
    expect(cambioDeModelo(actual, con({ instalado: true, modelo: "bme280", sitio: "exterior" }))).toEqual({
      sensores: { clima_2: { instalado: true, modelo: "bme280", sitio: "exterior" } },
    });
    expect(cambioDeModelo(actual, structuredClone(actual))).toBeNull();
    expect(mismoModelo(actual, modeloDeFabrica())).toBe(true);
    expect(mismoModelo(actual, con({ instalado: false, modelo: "sht31", sitio: "exterior" }))).toBe(false);
    // Un modelo sin `clima2` (el de una estación anterior) no manda nada de él.
    expect(cambioDeModelo(actual, modeloDeFabrica())).toBeNull();
  });

  it("se guarda solo si la caja lo lleva, y lo que no se entiende se da por no instalado", () => {
    const m = { ...modeloDeFabrica(), clima2: { instalado: true, modelo: "bme280" as const, sitio: "exterior" as const } };
    expect(modeloParaGuardar(m).sensores).toMatchObject({ clima_2: { modelo: "bme280", sitio: "exterior" } });
    expect(modeloParaGuardar({ ...m, clima2: { ...m.clima2, instalado: false } }).sensores).not.toHaveProperty("clima_2");
    expect(modeloParaGuardar(modeloDeFabrica()).sensores).not.toHaveProperty("clima_2");
    const leer = (v: unknown, conClima2 = true) => leerModeloGuardado(v, [], FUNCIONES_BASICAS, undefined, true, true, true, true, conClima2);
    const guardado = modeloParaGuardar(m);
    expect(leer(guardado)?.clima2).toEqual({ instalado: true, modelo: "bme280", sitio: "exterior" });
    expect(leer(modeloParaGuardar(modeloDeFabrica()))?.clima2).toEqual({ instalado: false, modelo: "sht31", sitio: "caja" });
    // Un firmware anterior ni lo lee.
    expect(leer(guardado, false)).not.toHaveProperty("clima2");
    // Uno de un firmware posterior, o que chocaría con el principal: la caja sigue, sin él.
    const con = (clima_2: unknown, clima?: string) => ({ ...guardado, sensores: { ...guardado.sensores, clima_2, ...(clima ? { clima } : {}) } });
    expect(leer(con({ modelo: "sht85", sitio: "caja" }))?.clima2?.instalado).toBe(false);
    expect(leer(con({ modelo: "sht31", sitio: "tejado" }))?.clima2?.instalado).toBe(false);
    expect(leer(con({ modelo: "bme280", sitio: "caja" }, "bme280"))).toMatchObject({ modeloClima: "bme280", clima2: { instalado: false } });
  });

  it("el cliente lo lee de `/api/composicion`, y sin él todo sigue igual", () => {
    const e = caja({ clima2: { modelo: "bme280", sitio: "exterior" } });
    const leida = comprobarComposicion(JSON.parse(JSON.stringify(compuesta(e))));
    expect(leida.sensores?.clima_2).toEqual({ instalado: true, modelo: "bme280", sitio: "exterior" });
    expect(modeloDeEstacion(leida).clima2).toEqual({ instalado: true, modelo: "bme280", sitio: "exterior" });
    expect(alcanceDe(capacidades(e), leida).clima2).toBe(true);
    // De fábrica viene siempre, sin instalar.
    expect(comprobarComposicion(compuesta(caja())).sensores?.clima_2).toEqual({ instalado: false, modelo: "sht31", sitio: "caja" });
    // Un firmware anterior no lo trae.
    const anterior = comprobarComposicion(compuesta(caja({ sinClima2: true })));
    expect(anterior.sensores).not.toHaveProperty("clima_2");
    expect(modeloDeEstacion(anterior)).not.toHaveProperty("clima2");
    expect(alcanceDe(capacidades(caja({ sinClima2: true })), anterior)).not.toHaveProperty("clima2");
    // Y lo que no vale se rechaza entero.
    const cruda = JSON.parse(JSON.stringify(compuesta(e)));
    cruda.sensores.clima_2.modelo = "sht85";
    expect(() => comprobarComposicion(cruda)).toThrow(/sensores\.clima_2\.modelo/);
  });
});

describe("los ajustes", () => {
  it("las dos correcciones, con los límites de las del SHT45", () => {
    expect(AJUSTES_DE_FABRICA).toMatchObject({ correccion_humedad_2_pct: 0, correccion_temperatura_2_c: 0 });
    const con = (cambio: unknown) => combinarYValidarAjustes(AJUSTES_DE_FABRICA, cambio);
    expect(con({ correccion_humedad_2_pct: -10, correccion_temperatura_2_c: 3 })).toMatchObject({
      ok: true,
      ajustes: { correccion_humedad_2_pct: -10, correccion_temperatura_2_c: 3, correccion_humedad_pct: 0, correccion_temperatura_c: 0 },
    });
    expect(con({ correccion_humedad_2_pct: 10.1, correccion_temperatura_2_c: -3.1 })).toEqual({
      ok: false,
      detalles: [
        { campo: "correccion_humedad_2_pct", motivo: "debe estar entre -10 y 10" },
        { campo: "correccion_temperatura_2_c", motivo: "debe estar entre -3 y 3" },
      ],
    });
    expect(con({ correccion_humedad_2_pct: 1.25 })).toEqual({
      ok: false,
      detalles: [{ campo: "correccion_humedad_2_pct", motivo: "debe tener un decimal como mucho" }],
    });
    expect(con({ correccion_temperatura_2_c: "1" })).toEqual({
      ok: false,
      detalles: [{ campo: "correccion_temperatura_2_c", motivo: "debe ser un número" }],
    });
  });

  it("un firmware sin la capacidad no las trae ni las admite", () => {
    const anterior = sinCorreccionClima2(AJUSTES_DE_FABRICA);
    expect(anterior).not.toHaveProperty("correccion_humedad_2_pct");
    expect(combinarYValidarAjustes(anterior, { correccion_humedad_2_pct: 1 })).toEqual({
      ok: false,
      detalles: [{ campo: "correccion_humedad_2_pct", motivo: "campo desconocido" }],
    });
    expect(ajustesDeFabricaComo(anterior)).toEqual(anterior);
    expect(ajustesDeFabricaComo(AJUSTES_DE_FABRICA)).toEqual(AJUSTES_DE_FABRICA);
    const e = caja({ sinClima2: true });
    expect(capacidades(e)).not.toContain("clima_2");
    expect(e.ajustesJson()).not.toHaveProperty("correccion_humedad_2_pct");
    expect(comprobarAjustes(e.ajustesJson())).not.toHaveProperty("correccion_temperatura_2_c");
  });

  it("el cliente las lee, y exige que sean números", () => {
    const e = caja();
    expect(capacidades(e).at(-1)).toBe("clima_2");
    expect(comprobarAjustes(e.ajustesJson())).toMatchObject({ correccion_humedad_2_pct: 0, correccion_temperatura_2_c: 0 });
    expect(() => comprobarAjustes({ ...e.ajustesJson(), correccion_humedad_2_pct: "0" })).toThrow(/correccion_humedad_2_pct/);
  });
});

describe("lo que dice la placa simulada", () => {
  it("en la caja lee lo del principal; con desvío, lo que se le diga, y la corrección se suma aparte", () => {
    const e = caja({ clima2: { modelo: "sht31" } });
    const antes = estadoDe(e);
    const s = segundoClima(antes)!;
    expect(s).toMatchObject({ modelo: "sht31", sitio: "caja", ok: true });
    expect(s.edad_s).toBeGreaterThanOrEqual(0);
    expect(s.edad_s).toBeLessThan(5);
    // Mismo aire: como mucho, el ruido de la lectura del principal.
    expect(Math.abs(s.temperatura_c! - antes.sensores.sht45.temperatura_c!)).toBeLessThanOrEqual(0.2);
    expect(Math.abs(s.humedad_pct! - antes.sensores.sht45.humedad_pct!)).toBeLessThanOrEqual(0.5);
    expect(s.medido).toEqual({ temperatura_c: s.temperatura_c, humedad_pct: s.humedad_pct });
    expect(temperatura2Medida(antes)).toBe(s.temperatura_c);
    expect(humedad2Medida(antes)).toBe(s.humedad_pct);

    e.desviarClima2({ humedad_pct: -8, temperatura_c: 1.5 });
    const desviado = segundoClima(estadoDe(e))!;
    expect(desviado.humedad_pct).toBeCloseTo(s.humedad_pct! - 8, 5);
    expect(desviado.temperatura_c).toBeCloseTo(s.temperatura_c! + 1.5, 5);
    // Lo que no se dice se queda como estaba.
    e.desviarClima2({ temperatura_c: 0 });
    expect(segundoClima(estadoDe(e))).toMatchObject({ humedad_pct: desviado.humedad_pct, temperatura_c: s.temperatura_c });

    e.aplicarAjustes({ ...e.ajustes, correccion_humedad_2_pct: 3, correccion_temperatura_2_c: -0.5 });
    const corregido = segundoClima(estadoDe(e))!;
    expect(corregido.medido).toEqual({ temperatura_c: s.temperatura_c, humedad_pct: desviado.humedad_pct });
    expect(corregido.humedad_pct).toBeCloseTo(desviado.humedad_pct! + 3, 5);
    expect(corregido.temperatura_c).toBeCloseTo(s.temperatura_c! - 0.5, 5);
    // La corrección del segundo no toca la lectura del principal.
    expect(estadoDe(e).sensores.sht45.medido).toEqual(antes.sensores.sht45.medido);
  });

  it("fuera de la caja lee el aire de la habitación", () => {
    const e = caja({ clima2: { modelo: "bme280", sitio: "exterior" }, exterior: { temperatura_c: 19.5, humedad_pct: 48 } }, 600);
    const estado = estadoDe(e);
    expect(segundoClima(estado)).toMatchObject({ modelo: "bme280", sitio: "exterior", ok: true, temperatura_c: 19.5, humedad_pct: 48 });
    // La caja, con su niebla, no está como la habitación.
    expect(estado.sensores.sht45.humedad_pct!).toBeGreaterThan(60);
  });

  it("suelto: sin lecturas, con su fallo y sin que la ficha lo detecte", () => {
    const e = caja({ clima2: { modelo: "bme280" } });
    expect(comprobarPlaca(e.placa()).sensores.clima_2).toEqual({
      instalado: true,
      modelo: "bme280",
      detectado: true,
      conexion: "i2c",
      direccion: "0x76",
      serie: null,
      fallos: 0,
      fallos_por_tipo: { sin_respuesta: 0, crc: 0, fuera_de_rango: 0, saturado: 0 },
      sitio: "caja",
    });
    e.soltarClima2(true);
    for (let i = 0; i < 61; i++) e.paso(1);
    const estado = estadoDe(e);
    expect(segundoClima(estado)).toMatchObject({
      modelo: "bme280",
      ok: false,
      temperatura_c: null,
      humedad_pct: null,
      medido: { temperatura_c: null, humedad_pct: null },
      edad_s: 61,
    });
    expect(temperatura2Medida(estado)).toBeNull();
    expect(humedad2Medida(estado)).toBeNull();
    expect(estado.fallos).toEqual([
      { sensor: "clima_2", codigo: "sin_respuesta", mensaje: "El segundo sensor de clima (BME280) no responde en 0x76 ni en 0x77", desde_s: 10 },
    ]);
    const placa = comprobarPlaca(e.placa());
    expect(placa.sensores.clima_2).toMatchObject({ detectado: false, fallos: 13, sitio: "caja" });
    expect(placa.i2c.escaneo.direcciones).not.toContain("0x76");
    e.soltarClima2(false);
    expect(estadoDe(e).fallos).toEqual([]);
    expect(segundoClima(estadoDe(e))?.ok).toBe(true);
    expect(e.placa().sensores.clima_2?.fallos).toBe(13);
  });

  it("el SHT31 de segundo está en la 0x45, y la web no lo toma por un aparato desconocido", () => {
    const e = caja({ clima2: { modelo: "sht31" } });
    e.soltarClima2(true);
    expect(estadoDe(e).fallos[0]).toMatchObject({ sensor: "clima_2", mensaje: "El segundo sensor de clima (SHT31) no responde en 0x45" });
    e.soltarClima2(false);
    const placa = comprobarPlaca(e.placa());
    expect(placa.sensores.clima_2).toMatchObject({ modelo: "sht31", direccion: "0x45" });
    expect(placa.i2c.escaneo.direcciones).toEqual(["0x44", "0x45", "0x62"]);
    expect(direccionesDesconocidas(placa)).toEqual([]);
    const fila = filasSensores(placa, { estado: e.estado() as EstadoEstacion, ultimaRespuesta: 0 }, true).find((f) => f.id === "clima_2");
    expect(fila).toMatchObject({ nombre: "Segundo sensor de clima", conexion: "I²C 0x45", responde: true });
    expect(fila?.lectura).toMatch(/^\d+,\d °C · \d+,\d %$/);
  });

  it("no se monta uno que chocaría con el principal", () => {
    expect(() => caja({ sensorClima: "sht31", clima2: { modelo: "sht31" } })).toThrow(/compartiría dirección I2C/);
    expect(() => caja({ sensorClima: "bme280", clima2: { modelo: "bme280" } })).toThrow(/compartiría dirección I2C/);
    expect(segundoClima(estadoDe(caja({ sensorClima: "sht31", clima2: { modelo: "bme280" } })))?.ok).toBe(true);
  });

  it("sin declararlo, o con un firmware anterior, el estado y la ficha no lo traen", () => {
    for (const e of [caja(), caja({ sinClima2: true, clima2: { modelo: "sht31" } })]) {
      const estado = estadoDe(e);
      expect(estado.sensores).not.toHaveProperty("clima_2");
      expect(segundoClima(estado)).toBeUndefined();
      expect(temperatura2Medida(estado)).toBeNull();
      expect(humedad2Medida(estado)).toBeNull();
      expect(comprobarPlaca(e.placa()).sensores).not.toHaveProperty("clima_2");
      e.soltarClima2(true);
      expect(estadoDe(e).fallos).toEqual([]);
    }
    expect(segundoClima(null)).toBeUndefined();
    expect(temperatura2Medida(undefined)).toBeNull();
  });

  it("el cliente rechaza un grupo a medias e ignora el de un modelo o un sitio que no conoce", () => {
    const crudo = JSON.parse(JSON.stringify(caja({ clima2: { modelo: "sht31" } }).estado()));
    expect(comprobarEstado(structuredClone(crudo)).sensores.clima_2?.modelo).toBe("sht31");
    const sin = (campo: string) => {
      const copia = structuredClone(crudo);
      delete copia.sensores.clima_2[campo];
      return () => comprobarEstado(copia);
    };
    for (const campo of ["ok", "temperatura_c", "humedad_pct", "edad_s", "medido"]) {
      expect(sin(campo), campo).toThrow(new RegExp(`sensores\\.clima_2\\.${campo}`));
    }
    // Solo informa: de un modelo o en un sitio que esta web no conoce (un firmware posterior), el
    // grupo se ignora y el resto de la respuesta de la caja sigue valiendo.
    for (const campo of ["modelo", "sitio"]) expect(sin(campo)().sensores.clima_2, campo).toBeUndefined();
    const raro = structuredClone(crudo);
    raro.sensores.clima_2.sitio = "tejado";
    expect(comprobarEstado(raro).sensores.clima_2).toBeUndefined();
    expect(comprobarEstado(raro).sensores.sht45.ok).toBe(true);
  });
});

describe("el lazo no lo mira", () => {
  // Dos cajas gemelas, con la misma secuencia: lo que haga el segundo sensor no cambia nada.
  const gemelas = () => {
    const opciones = { semilla: 7, sondaSustrato: true } satisfies Partial<OpcionesSimulador>;
    return [caja(opciones, 0), caja({ ...opciones, clima2: { modelo: "sht31" } }, 0)] as const;
  };
  const loQueRegula = (e: EstacionSimulada) => {
    const { control, actuadores, sensores } = e.estado() as EstadoEstacion;
    return { control, actuadores, sht45: sensores.sht45, scd40: sensores.scd40 };
  };

  it("con él, desviado o suelto, los actuadores y `control` son los de una caja sin él", () => {
    const [sin, con] = gemelas();
    const avanzar = (pasos: number) => {
      for (let i = 0; i < pasos; i++) {
        sin.paso(1);
        con.paso(1);
        if (i % 30 === 0) expect(loQueRegula(con), `paso ${i}`).toEqual(loQueRegula(sin));
      }
      expect(loQueRegula(con)).toEqual(loQueRegula(sin));
    };
    avanzar(600);
    con.desviarClima2({ humedad_pct: -25, temperatura_c: 6 });
    avanzar(600);
    expect(segundoClima(con.estado() as EstadoEstacion)!.humedad_pct).toBeLessThan((con.estado() as EstadoEstacion).control.humedad_pct! - 20);
    con.soltarClima2(true);
    avanzar(600);
    const estado = con.estado() as EstadoEstacion;
    expect(estado.fallos.map((f) => f.sensor)).toEqual(["clima_2"]);
    expect(Object.values(estado.actuadores).map((a) => a.motivo)).not.toContain("fallo_sensor");
    expect(estado.control.humedad_pct).not.toBeNull();
    // Y lo que guarda el historial del principal y de las salidas, igual.
    const principal = (e: EstacionSimulada) => e.historial(0, 240).muestras.map((m) => ({ ...m, clima_2: undefined }));
    expect(principal(con)).toEqual(principal(sin));
    expect(principal(con).length).toBeGreaterThan(20);
  });
});

describe("el historial", () => {
  const pagina = async (sim: { puerto: number }) => {
    const r = await fetch(`http://127.0.0.1:${sim.puerto}/api/historial`);
    return (await r.json()) as { campos: string[]; muestras: (number | null)[][] };
  };

  it("los nombres de las dos columnas no valen de id de salida: una web anterior las ignora", () => {
    expect(CAMPOS_CLIMA_2).toEqual(["clima_2_temperatura_c", "clima_2_humedad_pct"]);
    for (const nombre of CAMPOS_CLIMA_2) expect(idSalidaValido(nombre), nombre).toBe(false);
    // Así las leía la web de antes: por nombre de salida, y solo las fracciones.
    const respuesta = {
      uptime_s: 130,
      periodo_s: 60,
      campos: [...CAMPOS_HISTORIAL, "luz_1", ...CAMPOS_CLIMA_2],
      muestras: [
        [60, 21.5, 90, 800, 0.2, 0.2, 0, 0, 1, 0.9, 0.5],
        [120, 21.6, 91, 810, 0.1, 0.1, 0, 0, 1, null, null],
      ],
      siguiente_s: null,
    };
    const leida = comprobarHistorial(respuesta);
    expect(leida.muestras.map((m) => m.extras)).toEqual([{ luz_1: 1 }, { luz_1: 1 }]);
    expect(leida.muestras.map((m) => m.clima_2)).toEqual([
      { temperatura_c: 0.9, humedad_pct: 0.5 },
      { temperatura_c: null, humedad_pct: null },
    ]);
  });

  it("sin las dos columnas la muestra no trae `clima_2`; con una sola, tampoco; y un valor que no es número se rechaza", () => {
    const base = { uptime_s: 70, periodo_s: 60, siguiente_s: null };
    const fila = [60, 21.5, 90, 800, 0, 0, 0, 0];
    expect(comprobarHistorial({ ...base, campos: [...CAMPOS_HISTORIAL], muestras: [fila] }).muestras[0]).not.toHaveProperty("clima_2");
    expect(
      comprobarHistorial({ ...base, campos: [...CAMPOS_HISTORIAL, "clima_2_humedad_pct"], muestras: [[...fila, 80]] }).muestras[0],
    ).not.toHaveProperty("clima_2");
    expect(() =>
      comprobarHistorial({ ...base, campos: [...CAMPOS_HISTORIAL, ...CAMPOS_CLIMA_2], muestras: [[...fila, "21", 80]] }),
    ).toThrow(/muestras\[0\]\.clima_2_temperatura_c no es un número ni null/);
  });

  it("la placa simulada las manda al final, con null en los minutos sin lecturas, y el cliente las lee", async () => {
    const sim = await arrancarSimulador({
      nombre: "caja1",
      host: "127.0.0.1",
      reloj: false,
      semilla: 3,
      clima2: { modelo: "sht31" },
      salidasExtra: [{ id: "luz_1", funcion: "luz", pin: 16 }],
    });
    try {
      const e = sim.estacion;
      e.desviarClima2({ humedad_pct: -5 });
      for (let i = 0; i < 125; i++) e.paso(1);
      e.soltarClima2(true);
      for (let i = 0; i < 120; i++) e.paso(1);
      const cruda = await pagina(sim);
      expect(cruda.campos).toEqual([...CAMPOS_HISTORIAL, "luz_1", "clima_2_temperatura_c", "clima_2_humedad_pct"]);
      expect(cruda.muestras.every((m) => m.length === cruda.campos.length)).toBe(true);
      const { muestras } = await new ClienteEstacion(`127.0.0.1:${sim.puerto}`).historial();
      expect(muestras.length).toBeGreaterThanOrEqual(4);
      // El último minuto en el que contestó, ya con el desvío puesto.
      const leido = muestras.findLast((m) => m.clima_2?.humedad_pct != null)!;
      expect(leido.clima_2!.temperatura_c).toBeCloseTo(leido.temperatura_c!, 0);
      expect(leido.clima_2!.humedad_pct! - leido.humedad_pct!).toBeCloseTo(-5, 0);
      // El minuto entero suelto: sin media; el principal sigue.
      expect(muestras.at(-1)!.clima_2).toEqual({ temperatura_c: null, humedad_pct: null });
      expect(muestras.at(-1)!.humedad_pct).not.toBeNull();
    } finally {
      await sim.parar();
    }
  });

  it("sin segundo sensor, las columnas de siempre", async () => {
    const sim = await arrancarSimulador({ nombre: "caja1", host: "127.0.0.1", reloj: false });
    try {
      for (let i = 0; i < 61; i++) sim.estacion.paso(1);
      expect((await pagina(sim)).campos).toEqual([...CAMPOS_HISTORIAL]);
      expect((await new ClienteEstacion(`127.0.0.1:${sim.puerto}`).historial()).muestras[0]).not.toHaveProperty("clima_2");
    } finally {
      await sim.parar();
    }
  });
});

describe("de punta a punta", () => {
  it("se declara por PUT con la contraseña, reinicia la placa, se corrige en los ajustes y sobrevive a otro arranque", async () => {
    const dir = mkdtempSync(join(tmpdir(), "setops-clima-2-"));
    const archivoComposicion = join(dir, "composicion.json");
    const sim = await arrancarSimulador({ nombre: "caja1", host: "127.0.0.1", reloj: false, claveOta: CLAVE, archivoComposicion });
    try {
      const e = sim.estacion;
      for (let i = 0; i < 30; i++) e.paso(1);
      const cliente = new ClienteEstacion(`127.0.0.1:${sim.puerto}`);
      expect((await cliente.composicion()).sensores?.clima_2).toEqual({ instalado: false, modelo: "sht31", sitio: "caja" });
      expect((await cliente.estado()).sensores).not.toHaveProperty("clima_2");

      const cambio = { sensores: { clima_2: { instalado: true, modelo: "bme280", sitio: "exterior" } } } as const;
      await expect(cliente.cambiarComposicion(cambio, "otra")).rejects.toMatchObject({ estadoHttp: 401 });
      await expect(cliente.cambiarComposicion({ sensores: { clima_2: { instalado: true, modelo: "sht45" as never } } }, CLAVE)).rejects.toMatchObject({
        estadoHttp: 422,
        detalles: [{ campo: "sensores.clima_2.modelo", motivo: "debe ser sht31 o bme280" }],
      });
      const nueva = await cliente.cambiarComposicion(cambio, CLAVE);
      expect(nueva).toMatchObject({ reinicio: true, sensores: { clima_2: { instalado: true, modelo: "bme280", sitio: "exterior" } } });
      // Ha reiniciado: el reloj de la placa vuelve a empezar y ya lo lee.
      expect(e.uptime_s).toBe(0);
      e.paso(1);
      const estado = await cliente.estado();
      expect(estado.sensores.clima_2).toMatchObject({ modelo: "bme280", sitio: "exterior", ok: true });
      expect((await cliente.placa()).sensores.clima_2).toMatchObject({ modelo: "bme280", direccion: "0x76", sitio: "exterior", detectado: true });
      // Repetir lo que ya hay no pide la contraseña ni reinicia.
      expect(await cliente.cambiarComposicion(cambio, "")).not.toHaveProperty("reinicio");

      // Un BME280 de principal chocaría con él.
      await expect(cliente.cambiarComposicion({ sensores: { sht45: { modelo: "bme280" } } }, CLAVE)).rejects.toMatchObject({
        estadoHttp: 422,
        detalles: [{ campo: "sensores.clima_2.modelo", motivo: BME280_REPETIDO }],
      });

      const ajustes = await cliente.cambiarAjustes({ correccion_humedad_2_pct: 2.5 });
      expect(ajustes).toMatchObject({ correccion_humedad_2_pct: 2.5, correccion_temperatura_2_c: 0 });
      const corregido = (await cliente.estado()).sensores.clima_2!;
      expect(corregido.humedad_pct).toBeCloseTo(corregido.medido.humedad_pct! + 2.5, 5);
      await expect(cliente.cambiarAjustes({ correccion_temperatura_2_c: 3.5 })).rejects.toMatchObject({ estadoHttp: 422 });
    } finally {
      await sim.parar();
    }
    const otra = caja({ archivoComposicion });
    expect(compuesta(otra).sensores?.clima_2).toEqual({ instalado: true, modelo: "bme280", sitio: "exterior" });
    expect(segundoClima(estadoDe(otra))).toMatchObject({ modelo: "bme280", sitio: "exterior", ok: true });
    // Un firmware anterior con esa misma memoria arranca, sin él.
    const anterior = caja({ archivoComposicion, sinClima2: true });
    expect(compuesta(anterior).sensores).not.toHaveProperty("clima_2");
    expect(estadoDe(anterior).sensores).not.toHaveProperty("clima_2");
    expect(estadoDe(anterior).fallos).toEqual([]);
    rmSync(dir, { recursive: true });
  });

  it("un firmware anterior rechaza declararlo", async () => {
    const sim = await arrancarSimulador({ nombre: "caja1", host: "127.0.0.1", reloj: false, claveOta: CLAVE, sinClima2: true });
    try {
      const cliente = new ClienteEstacion(`127.0.0.1:${sim.puerto}`);
      await expect(cliente.cambiarComposicion({ sensores: { clima_2: { instalado: true } } }, CLAVE)).rejects.toMatchObject({
        estadoHttp: 422,
        detalles: [{ campo: "sensores.clima_2", motivo: "sensor desconocido: deposito, sustrato, sht45, scd40, bandeja, suelo_1 o suelo_2" }],
      });
    } finally {
      await sim.parar();
    }
  });
});
