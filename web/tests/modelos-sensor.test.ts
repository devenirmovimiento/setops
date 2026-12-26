// Otros modelos de sensor (docs/api.md, capacidad `modelos_sensor`, firmware 0.38.0): SHT31 o BME280
// en lugar del SHT45 y SCD41 en lugar del SCD40. Lo que dice la placa simulada, declararlo desde la
// web, dónde se ve cada modelo, y que una caja sin la capacidad sigue como antes.

import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { ClienteEstacion, comprobarPlaca } from "@/lib/api-estacion/cliente";
import {
  cambioDeModelo,
  combinarModelo,
  leerModeloGuardado,
  mismoModelo,
  modeloDeEstacion,
  modeloDeFabrica,
  modeloParaGuardar,
  type AlcanceComposicion,
} from "@/lib/api-estacion/composicion";
import { FUNCIONES_BASICAS, type ComposicionEstacion, type EstadoEstacion } from "@/lib/api-estacion/tipos";
import { configuracionDeEstacion, leerConfigurador, parametrosDe } from "@/lib/cableado/configurador";
import { configuracionDe, esquemaDe } from "@/lib/cableado/datos";
import { materialesDe } from "@/lib/cableado/materiales";
import { pasosDe } from "@/lib/cableado/pasos";
import { describirDiferencia, diferencias, fotoDe, guardarFotoVista } from "@/lib/composicion";
import { alcanceDe, erroresDeValores, leerFormularioCompleto, modeloDeValores, textoDetalle, valoresCompletosDesde } from "@/lib/composicion-formulario";
import { abrirBaseDeDatos } from "@/lib/db";
import { claveDePieza, montadoEn, nombresSensoresDelBus, recalcularEquipo } from "@/lib/equipo";
import { esquemaDePlaca } from "@/lib/esquema-caja";
import { guardarEstacion } from "@/lib/estaciones";
import { conComposicionVista, direccionesDesconocidas, filasSensores } from "@/lib/placas";
import { EstacionSimulada, arrancarSimulador, type OpcionesSimulador } from "../simulador/estacion-simulada";

const CLAVE = "clave-de-pruebas";
const caja = (o: Partial<OpcionesSimulador> = {}) => {
  const e = new EstacionSimulada({ nombre: "caja1", aleatorio: () => 0.5, ...o });
  for (let i = 0; i < 10; i++) e.paso(1);
  return e;
};
const compuesta = (e: EstacionSimulada) => e.composicion() as ComposicionEstacion;
const estadoDe = (e: EstacionSimulada) => e.estado() as EstadoEstacion;
const ALCANCE: AlcanceComposicion = { pines: true, extras: true, funciones: FUNCIONES_BASICAS, ausentes: true, suelo: true, riego: true, modelos: true };

describe("lo que dice la placa", () => {
  it("un BME280 y un SCD41: modelo, dirección y presión", () => {
    const e = caja({ sensorClima: "bme280", sensorCo2: "scd41" });
    expect(e.info()).toMatchObject({ sensores: { sht45: { modelo: "bme280" }, scd40: { modelo: "scd41" } } });
    const placa = comprobarPlaca(e.placa());
    expect(placa.sensores.sht45).toMatchObject({ modelo: "bme280", direccion: "0x76", detectado: true, serie: null, presion_hpa: 949.2 });
    expect(placa.sensores.scd40).toMatchObject({ modelo: "scd41", direccion: "0x62" });
    expect(placa.i2c.escaneo.direcciones).toEqual(["0x62", "0x76"]);
    expect(direccionesDesconocidas(placa)).toEqual([]);
    const filas = filasSensores(placa, { estado: estadoDe(e), ultimaRespuesta: 0 }, true);
    expect(filas[0]).toMatchObject({ nombre: "BME280", mide: "temperatura, humedad y presión", conexion: "I²C 0x76", responde: true });
    expect(filas[0].lectura).toMatch(/ · 949 hPa$/);
    expect(filas[1]).toMatchObject({ nombre: "SCD41", mide: "CO₂" });
    // El dibujo de la caja usa los mismos nombres.
    expect(esquemaDePlaca({ salidas: [], sensores: filas }).sensores.map((s) => s.nombre)).toEqual(["BME280", "SCD41"]);
  });

  it.each([
    ["sht31", "El SHT31 no responde en 0x44 ni en 0x45"],
    ["bme280", "El BME280 no responde en 0x76 ni en 0x77"],
  ] as const)("con el %s caído no hay niebla ni calor, y el fallo lo nombra", (sensorClima, mensaje) => {
    const e = caja({ sensorClima });
    e.fallar("sht45", true);
    for (let i = 0; i < 60; i++) e.paso(1);
    const estado = estadoDe(e);
    expect(estado.fallos).toContainEqual(expect.objectContaining({ sensor: "sht45", codigo: "sin_respuesta", mensaje }));
    for (const id of ["atomizador_a", "atomizador_b"]) expect(estado.actuadores[id]).toMatchObject({ encendido: false, motivo: "fallo_sensor" });
    expect(e.placa().sensores.sht45.detectado).toBe(false);
  });

  it("un firmware anterior no dice modelos y todo se llama como siempre", () => {
    const e = caja({ sinModelosSensor: true, sensorClima: "sht31", sensorCo2: "scd41" });
    expect(e.info()).not.toHaveProperty("sensores");
    expect((e.info() as { capacidades: string[] }).capacidades).not.toContain("modelos_sensor");
    expect(compuesta(e).sensores).not.toHaveProperty("sht45");
    const placa = comprobarPlaca(e.placa());
    expect(placa.sensores.sht45).not.toHaveProperty("modelo");
    expect(filasSensores(placa, { estado: estadoDe(e), ultimaRespuesta: 0 }, true).slice(0, 2).map((f) => f.nombre)).toEqual(["SHT45", "SCD40"]);
    expect(modeloDeEstacion(compuesta(e))).not.toHaveProperty("modeloClima");
    expect(valoresCompletosDesde(compuesta(e))).not.toHaveProperty("modeloClima");
  });

  it("sin contestar, el nombre es el del último modelo visto", () => {
    const foto = fotoDe({ ...modeloDeFabrica(), modeloClima: "sht31" });
    const { sensores } = conComposicionVista([], filasSensores(null, { estado: null, ultimaRespuesta: null }, false), foto);
    expect(sensores[0].nombre).toBe("SHT31");
  });
});

describe("declararlo en la composición", () => {
  const de = (modelo: unknown) => combinarModelo(modeloDeFabrica(), { sensores: { sht45: { modelo } } }, ALCANCE);

  it("acepta los tres y rechaza lo demás con los motivos del firmware", () => {
    for (const m of ["sht45", "sht31", "bme280"]) expect(de(m), m).toMatchObject({ ok: true, modelo: { modeloClima: m } });
    for (const m of ["dht22", "SHT31", null, 3]) {
      expect(de(m)).toEqual({ ok: false, detalles: [{ campo: "sensores.sht45.modelo", motivo: "debe ser sht45, sht31 o bme280" }] });
    }
    // Es obligatorio: no se puede declarar sin instalar.
    expect(combinarModelo(modeloDeFabrica(), { sensores: { sht45: { instalado: false } } }, ALCANCE)).toEqual({
      ok: false,
      detalles: [{ campo: "sensores.sht45.instalado", motivo: "campo desconocido" }],
    });
    expect(combinarModelo(modeloDeFabrica(), { sensores: { sht45: { modelo: "sht31" } } }, { ...ALCANCE, modelos: false }).ok).toBe(false);
    expect(textoDetalle({ campo: "sensores.sht45.modelo", motivo: "no vale" })).toBe("Modelo del sensor de temperatura y humedad: no vale");
  });

  it("se guarda solo si no es un SHT45, y uno desconocido no vale", () => {
    const m = { ...modeloDeFabrica(), modeloClima: "bme280" as const };
    expect(modeloParaGuardar(m).sensores).toMatchObject({ clima: "bme280" });
    expect(modeloParaGuardar({ ...m, modeloClima: "sht45" }).sensores).not.toHaveProperty("clima");
    const leer = (v: unknown) => leerModeloGuardado(v, [], FUNCIONES_BASICAS, undefined, true, true, true, true);
    expect(leer(modeloParaGuardar(m))?.modeloClima).toBe("bme280");
    expect(leer(modeloParaGuardar(modeloDeFabrica()))?.modeloClima).toBe("sht45");
    const otro = modeloParaGuardar(m);
    expect(leer({ ...otro, sensores: { ...otro.sensores, clima: "dht22" } })).toBeNull();
  });

  it("el formulario lo lee, manda solo eso y no toca nada si no cambia", () => {
    const c = compuesta(caja());
    const actual = modeloDeEstacion(c);
    const datos = new FormData();
    expect(mismoModelo(actual, leerFormularioCompleto(datos, actual)!.modelo)).toBe(true);
    datos.set("modelo_clima", "sht45");
    expect(cambioDeModelo(actual, leerFormularioCompleto(datos, actual)!.modelo)).toBeNull();
    datos.set("modelo_clima", "sht31");
    const { modelo } = leerFormularioCompleto(datos, actual)!;
    expect(cambioDeModelo(actual, modelo)).toEqual({ sensores: { sht45: { modelo: "sht31" } } });
    datos.set("modelo_clima", "dht22");
    expect(leerFormularioCompleto(datos, actual)).toBeNull();
    const valores = { ...valoresCompletosDesde(c), modeloClima: "bme280" as const };
    expect(modeloDeValores(valores).modeloClima).toBe("bme280");
    const alcance = alcanceDe(["composicion_pines", "salidas_extra"], c);
    expect(alcance.modelos).toBe(true);
    expect(erroresDeValores(actual, valores, alcance)).toEqual([]);
  });

  it("un modelo que esta web no conoce no se ofrece ni se cambia", () => {
    const c = compuesta(caja());
    c.sensores!.sht45 = { modelo: "sht85" };
    expect(modeloDeEstacion(c)).not.toHaveProperty("modeloClima");
    expect(alcanceDe([], c).modelos).toBeUndefined();
  });

  it("de punta a punta: pide la contraseña, reinicia la placa y sobrevive a otro arranque", async () => {
    const dir = mkdtempSync(join(tmpdir(), "setops-modelos-"));
    const archivoComposicion = join(dir, "composicion.json");
    const sim = await arrancarSimulador({ nombre: "caja1", host: "127.0.0.1", reloj: false, claveOta: CLAVE, archivoComposicion });
    try {
      const cliente = new ClienteEstacion(`127.0.0.1:${sim.puerto}`);
      const cambio = { sensores: { sht45: { modelo: "sht31" } } };
      await expect(cliente.cambiarComposicion(cambio, "otra")).rejects.toMatchObject({ estadoHttp: 401 });
      const nueva = await cliente.cambiarComposicion(cambio, CLAVE);
      expect(nueva).toMatchObject({ reinicio: true, sensores: { sht45: { modelo: "sht31" } } });
    } finally {
      await sim.parar();
    }
    const otra = caja({ archivoComposicion });
    expect(compuesta(otra).sensores?.sht45).toEqual({ modelo: "sht31" });
    expect(otra.placa().sensores.sht45).toMatchObject({ modelo: "sht31", direccion: "0x44" });
    rmSync(dir, { recursive: true });
  });
});

describe("cambios y equipo", () => {
  it("estrenar el firmware no apunta ningún cambio; cambiar de modelo, sí", () => {
    const antes = fotoDe(modeloDeFabrica());
    const estrena = fotoDe({ ...modeloDeFabrica(), modeloClima: "sht45" });
    expect(diferencias(antes, estrena)).toEqual([]);
    const sht31 = fotoDe({ ...modeloDeFabrica(), modeloClima: "sht31" });
    const bme280 = fotoDe({ ...modeloDeFabrica(), modeloClima: "bme280" });
    const textos = (a: typeof antes, b: typeof antes) => diferencias(a, b).map(describirDiferencia);
    expect(textos(antes, sht31)).toEqual(["Sensor de temperatura y humedad: SHT45 → SHT31"]);
    expect(textos(sht31, bme280)).toEqual(["Sensor de temperatura y humedad: SHT31 → BME280"]);
    expect(textos(bme280, antes)).toEqual(["Sensor de temperatura y humedad: BME280 → SHT45"]);
  });

  it("el inventario cuenta el sensor que lleva la caja", () => {
    const db = abrirBaseDeDatos(":memory:");
    const { id } = guardarEstacion(caja().info(), "caja1.local", "manual", db).estacion;
    expect(nombresSensoresDelBus(id, db)).toEqual({ sht45: "SHT45", scd40: "SCD40" });
    guardarFotoVista(id, fotoDe({ ...modeloDeFabrica(), modeloClima: "bme280" }), 1000, db);
    recalcularEquipo(id, { modeloCo2: "scd41" }, 1000, db);
    // El recolector no sabe el modelo del de CO₂: se queda el que dijo la placa.
    recalcularEquipo(id, {}, 1060, db);
    const montado = montadoEn(id, db);
    expect(["sht45", "bme280", "scd40", "scd41"].map((p) => montado.get(claveDePieza(p)) ?? 0)).toEqual([0, 1, 0, 1]);
    expect(nombresSensoresDelBus(id, db)).toEqual({ sht45: "BME280", scd40: "SCD41" });
    db.close();
  });
});

describe("cableado", () => {
  it("la URL dice el modelo, y el esquema, los materiales y los pasos lo llevan", () => {
    const q = parametrosDe({ ...configuracionDe("base"), modeloClima: "bme280", modeloCo2: "scd41" });
    expect([q.get("mc"), q.get("mo")]).toEqual(["bme280", "scd41"]);
    const { configuracion: c, errores, avisos } = leerConfigurador(Object.fromEntries(q));
    expect(errores).toEqual([]);
    expect(c).toMatchObject({ modeloClima: "bme280", modeloCo2: "scd41" });
    expect(avisos.join("\n")).toMatch(/BME280 pide el firmware 0\.38\.0[\s\S]*No recomendado para setas/);
    const sensores = esquemaDe(c).componentes.filter((x) => x.tipo === "sensor").map((x) => `${x.nombre} ${x.detalle}`);
    expect(sensores.slice(0, 2)).toEqual(["BME280 I²C 0x76", "SCD41 I²C 0x62"]);
    const piezas = materialesDe(c).lineas.map((m) => m.pieza);
    expect(piezas).toEqual(expect.arrayContaining(["bme280", "scd41"]));
    expect(piezas).not.toContain("sht45");
    expect(piezas).not.toContain("scd40");
    const pasos = pasosDe(c);
    expect(pasos.find((p) => p.id === "sensores")?.titulo).toBe("Sensores BME280 y SCD41 (bus I²C)");
    expect(JSON.stringify(pasos)).toContain("pon «Sensor de temperatura y humedad» en BME280");
  });

  it("con los de fábrica no cambia nada, y un modelo inventado es el de fábrica", () => {
    expect(parametrosDe(configuracionDe("base")).has("mc")).toBe(false);
    const base = Object.fromEntries(parametrosDe(configuracionDe("base")));
    const { configuracion, preajuste } = leerConfigurador({ ...base, mc: "dht22", mo: "scd40" });
    expect(configuracion).not.toHaveProperty("modeloClima");
    expect(preajuste).toBe("base");
  });

  it("parte del modelo de la estación", () => {
    const e = caja({ sensorClima: "sht31" });
    const r = configuracionDeEstacion({ ajustes: null, composicion: compuesta(e), modeloCo2: "scd41" })!;
    expect(r.configuracion).toMatchObject({ modeloClima: "sht31", modeloCo2: "scd41" });
  });
});
