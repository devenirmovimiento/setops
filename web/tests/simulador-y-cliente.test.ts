import type { DatabaseSync } from "node:sqlite";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { ClienteEstacion, ErrorEstacion } from "@/lib/api-estacion/cliente";
import { abrirBaseDeDatos } from "@/lib/db";
import { darDeAltaPorDireccion, guardarEstacion, listarEstaciones } from "@/lib/estaciones";
import { EstacionSimulada, arrancarSimulador, macDeNombre, type SimuladorEnMarcha } from "../simulador/estacion-simulada";

let sim: SimuladorEnMarcha;
let cliente: ClienteEstacion;
let db: DatabaseSync;

// Simulador y base nuevos en cada prueba: no dependen del orden (vitest --sequence.shuffle).
beforeEach(async () => {
  sim = await arrancarSimulador({ nombre: "caja1", host: "127.0.0.1", reloj: false });
  cliente = new ClienteEstacion(`127.0.0.1:${sim.puerto}`);
  db = abrirBaseDeDatos(":memory:");
});
afterEach(async () => {
  await sim.parar();
  db.close();
});

describe("cliente contra el simulador", () => {
  it("cierra la conexión tras cada respuesta, como la placa, también en los errores", async () => {
    for (const ruta of ["/api/info", "/api/no-existe"]) {
      const r = await fetch(`http://127.0.0.1:${sim.puerto}${ruta}`);
      await r.text();
      expect(r.headers.get("connection")).toBe("close");
    }
  });

  it("al volver a arrancar en el mismo puerto, la primera petición ya llega al simulador nuevo", async () => {
    // Varias a la vez: con conexiones reutilizables quedarían varias muertas, no solo una.
    await Promise.all([cliente.info(), cliente.estado(), cliente.consignas()]);
    const { puerto } = sim;
    await sim.parar();
    sim = await arrancarSimulador({ nombre: "caja2", host: "127.0.0.1", reloj: false, puerto });
    expect((await cliente.info()).nombre).toBe("caja2");
  });

  it("lee la info con la MAC estable", async () => {
    const info = await cliente.info();
    expect(info).toMatchObject({ nombre: "caja1", mac: macDeNombre("caja1"), api: 1 });
  });

  it("cierra la conexión tras cada respuesta, como el firmware: tras un reinicio no queda ninguna vieja", async () => {
    let conexiones = 0;
    sim.servidor.on("connection", () => conexiones++);
    await cliente.info();
    await cliente.cambiarConsignas({ humedad: { objetivo_pct: 92 } });
    await expect(cliente.cambiarConsignas({ humedad: { objetivo_pct: 500 } })).rejects.toMatchObject({ codigo: "consigna_invalida" });
    await cliente.estado();
    expect(conexiones).toBe(4);
    const respuesta = await fetch(`http://127.0.0.1:${sim.puerto}/api/info`);
    await respuesta.text();
    expect(respuesta.headers.get("connection")).toBe("close");
  });

  it("lee qué conmuta cada salida, y la ficha de la placa dice lo mismo que usan los pines", async () => {
    const composicion = await cliente.composicion();
    const ficha = await cliente.placa();
    for (const id of ["atomizador_a", "atomizador_b", "ventilador", "calentador"] as const) {
      expect(ficha.salidas[id].conmutador).toBe(composicion.salidas[id].conmutador);
      expect(ficha.salidas[id].pwm).toBe(composicion.salidas[id].pwm);
      expect(ficha.salidas[id].pin).toBe(composicion.salidas[id].pin);
    }
  });

  it("anuncia sus capacidades en la info y su MAC en el estado", async () => {
    const info = await cliente.info();
    expect(info.capacidades).toEqual(["consignas", "ota", "diagnostico", "ajustes", "calibracion_co2", "pausa", "prueba", "fuera_de_servicio", "rafagas_caja", "historial", "nombre", "registro", "deposito", "sustrato", "ventilador_pwm", "polaridad", "prueba_fuera_de_servicio", "placa", "correccion_sht45", "composicion", "composicion_pines", "salidas_extra", "hora", "luz", "recirculacion", "rellenado", "manual", "nvs", "autoajuste_rafaga", "diagnostico_red", "ciclo", "correccion_sustrato", "cambiar_clave", "piezas_ausentes", "lazos_apagables", "maximos_clima", "luz_regulable", "potencia_propia", "bh1750", "suelo", "riego", "modelos_sensor", "secado", "frio", "co2", "ph_ec", "luz_apagada", "luz_por_canal", "recuperacion_red", "luces_a_mano", "humedad_vpd", "clima_2", "aire_exterior", "desacuerdo_clima", "recirculacion_continua", "tramos"]);
    const estado = await cliente.estado();
    expect(estado.mac).toBe(info.mac);
  });

  it("acepta una info sin capacidades (firmware anterior) y la deja vacía", async () => {
    const respuesta = { nombre: "vieja", mac: "24:6f:28:a1:b2:c3", version: "0.3.0", api: 1, hardware: "esp32-devkit-38", auth: "ninguna" };
    const falso = (async () =>
      new Response(JSON.stringify(respuesta), { status: 200, headers: { "Content-Type": "application/json" } })) as typeof fetch;
    const info = await new ClienteEstacion("10.0.0.9", { fetch: falso }).info();
    expect(info.capacidades).toEqual([]);
    expect(info.mac).toBe("24:6F:28:A1:B2:C3");
  });

  it("descarta las capacidades que no son cadenas", async () => {
    const respuesta = { nombre: "rara", mac: "24:6F:28:A1:B2:C3", version: "0.4.0", api: 1, capacidades: ["consignas", 7, null, "ota"] };
    const falso = (async () => new Response(JSON.stringify(respuesta), { status: 200 })) as typeof fetch;
    const info = await new ClienteEstacion("10.0.0.9", { fetch: falso }).info();
    expect(info.capacidades).toEqual(["consignas", "ota"]);
  });

  it("lee el estado con lecturas y los cuatro actuadores", async () => {
    const estado = await cliente.estado();
    expect(estado.nombre).toBe("caja1");
    expect(estado.sensores.sht45.ok).toBe(true);
    expect(typeof estado.control.humedad_pct).toBe("number");
    expect(typeof estado.control.co2_ppm).toBe("number");
    expect(Object.keys(estado.actuadores).sort()).toEqual(["atomizador_a", "atomizador_b", "calentador", "ventilador"]);
    expect(estado.actuadores.ventilador.potencia_pct).toBeTypeOf("number");
    expect(estado.fallos).toEqual([]);
  });

  it("cambia consignas parcialmente y devuelve las completas", async () => {
    const nuevas = await cliente.cambiarConsignas({ humedad: { objetivo_pct: 92 } });
    expect(nuevas.humedad).toEqual({ objetivo_pct: 92, banda_pct: 5, regular: true, maxima_pct: null, vpd_objetivo_kpa: null, modo: "humedad" });
    expect((await cliente.consignas()).humedad.objetivo_pct).toBe(92);
  });

  it("traduce un 422 a ErrorEstacion con detalles y no cambia nada", async () => {
    const error = await cliente
      .cambiarConsignas({ tiempos_maximos: { calentador_s: 3600 } })
      .catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ErrorEstacion);
    expect(error).toMatchObject({ codigo: "consigna_invalida", estadoHttp: 422 });
    expect((error as ErrorEstacion).detalles[0].campo).toBe("tiempos_maximos.calentador_s");
    expect((await cliente.consignas()).tiempos_maximos.calentador_s).toBe(600);
  });

  it("responde 405 con Allow y 415 sin Content-Type", async () => {
    const base = `http://127.0.0.1:${sim.puerto}`;
    const r405 = await fetch(`${base}/api/estado`, { method: "POST" });
    expect(r405.status).toBe(405);
    expect(r405.headers.get("allow")).toBe("GET");
    const r415 = await fetch(`${base}/api/consignas`, { method: "PUT", body: "{}" });
    expect(r415.status).toBe(415);
    expect((await r415.json()).error.codigo).toBe("tipo_no_soportado");
  });

  it("da sin_conexion si no hay nada escuchando", async () => {
    const error = await new ClienteEstacion("127.0.0.1:1").info().catch((e: unknown) => e);
    expect(error).toMatchObject({ codigo: "sin_conexion" });
  });
});

describe("alta de estaciones", () => {
  it("da de alta por dirección y no duplica la misma MAC", async () => {
    const primera = await darDeAltaPorDireccion(`http://127.0.0.1:${sim.puerto}/`, "manual", { db });
    expect(primera.nueva).toBe(true);
    expect(primera.estacion).toMatchObject({ nombre: "caja1", direccion: `127.0.0.1:${sim.puerto}`, origen: "manual" });
    const segunda = await darDeAltaPorDireccion(`127.0.0.1:${sim.puerto}`, "mdns", { db });
    expect(segunda.nueva).toBe(false);
    expect(listarEstaciones(db)).toHaveLength(1);
    expect(listarEstaciones(db)[0].origen).toBe("manual");
  });

  it("mDNS actualiza la IP pero respeta un nombre .local dado a mano", () => {
    const info = new EstacionSimulada({ nombre: "caja2" }).info();
    guardarEstacion(info, "setops-caja2.local", "manual", db);
    const { estacion } = guardarEstacion(info, "192.168.1.50", "mdns", db);
    expect(estacion.direccion).toBe("setops-caja2.local");

    const info3 = new EstacionSimulada({ nombre: "caja3" }).info();
    guardarEstacion(info3, "192.168.1.60", "mdns", db);
    expect(guardarEstacion(info3, "192.168.1.61", "mdns", db).estacion.direccion).toBe("192.168.1.61");
  });
});

describe("salvaguardas del simulador", () => {
  it("apaga atomizadores y calentador si falla el SHT45", () => {
    const e = new EstacionSimulada({ nombre: "x", aleatorio: () => 0.5 });
    e.humedad_pct = 60;
    e.temperatura_c = 15;
    e.paso(1);
    expect(e.actuadores.atomizador_a.encendido).toBe(true);
    expect(e.actuadores.calentador.encendido).toBe(true);
    e.fallar("sht45", true);
    e.paso(1);
    const estado = e.estado();
    expect(estado.actuadores.atomizador_a).toMatchObject({ encendido: false, motivo: "fallo_sensor" });
    expect(estado.actuadores.calentador).toMatchObject({ encendido: false, motivo: "fallo_sensor" });
    expect(estado.control.humedad_pct).toBeNull();
    expect(estado.fallos[0]).toMatchObject({ sensor: "sht45", codigo: "sin_respuesta" });
  });

  it("corta el calentador al llegar al tiempo máximo y lo bloquea la pausa", () => {
    const e = new EstacionSimulada({ nombre: "x", aleatorio: () => 0.5 });
    e.consignas.temperatura.objetivo_c = 30;
    e.temperatura_c = 10;
    for (let i = 0; i < e.consignas.tiempos_maximos.calentador_s + 1; i++) e.paso(1);
    expect(e.actuadores.calentador).toMatchObject({ encendido: false, motivo: "tiempo_maximo" });
    expect(e.actuadores.calentador.bloqueo_restante_s).toBeGreaterThan(0);
  });

  it("una caja sin calentador lo da como no instalado", () => {
    const e = new EstacionSimulada({ nombre: "x", conCalentador: false });
    e.temperatura_c = 10;
    e.paso(1);
    expect(e.estado().actuadores.calentador).toMatchObject({ instalado: false, encendido: false, motivo: "no_instalado" });
  });
});
