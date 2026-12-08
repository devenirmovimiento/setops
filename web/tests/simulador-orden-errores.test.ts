// Cuando una petición falla por varias cosas a la vez, el simulador da el mismo error que
// el firmware (la referencia): el orden de `leer_objeto_json` y `probar_salida` en
// firmware/lib/setops_core/src/api.cpp y el de las cabeceras en ota.cpp.

import { connect } from "node:net";
import { afterEach, describe, expect, it } from "vitest";
import { ClienteEstacion, ErrorEstacion } from "@/lib/api-estacion/cliente";
import { EstacionSimulada, TAMANO_MAXIMO_OTA, arrancarSimulador, type SimuladorEnMarcha } from "../simulador/estacion-simulada";

const CLAVE = "clave-de-prueba-9f3a";
const MD5 = "0123456789abcdef0123456789abcdef";

let sim: SimuladorEnMarcha | null = null;
afterEach(async () => {
  await sim?.parar();
  sim = null;
});

async function arrancar(): Promise<SimuladorEnMarcha> {
  sim = await arrancarSimulador({ nombre: "caja1", host: "127.0.0.1", reloj: false, aleatorio: () => 0.5, claveOta: CLAVE });
  return sim;
}

/**
 * Manda la cabecera de una petición tal cual, con el cuerpo que se le dé (que puede medir
 * menos de lo que dice Content-Length), y devuelve el estado y el JSON de la respuesta.
 */
function peticionCruda(
  puerto: number,
  linea: string,
  cabeceras: Record<string, string>,
  cuerpo = "",
): Promise<{ estado: number; json: { error: { codigo: string; mensaje: string } } }> {
  return new Promise((resolve, reject) => {
    const socket = connect(puerto, "127.0.0.1");
    const trozos: Buffer[] = [];
    socket.on("data", (t: Buffer) => {
      trozos.push(t);
      const texto = Buffer.concat(trozos).toString("utf8");
      const separador = texto.indexOf("\r\n\r\n");
      if (separador < 0) return;
      const largo = /content-length: *(\d+)/i.exec(texto.slice(0, separador));
      const cuerpoRespuesta = texto.slice(separador + 4);
      if (largo && Buffer.byteLength(cuerpoRespuesta) >= Number(largo[1])) {
        socket.destroy();
        resolve({ estado: Number(texto.split(" ")[1]), json: JSON.parse(cuerpoRespuesta) });
      }
    });
    socket.on("error", reject);
    const cabecera = Object.entries({ Host: "127.0.0.1", ...cabeceras })
      .map(([k, v]) => `${k}: ${v}\r\n`)
      .join("");
    socket.write(`${linea} HTTP/1.1\r\n${cabecera}\r\n${cuerpo}`);
  });
}

describe("simulador: 413 antes que 415 en las escrituras con JSON", () => {
  it("un cuerpo de más de 2 KiB sin Content-Type da 413, no 415", async () => {
    const { puerto } = await arrancar();
    const grande = "x".repeat(3000);
    const r = await fetch(`http://127.0.0.1:${puerto}/api/consignas`, { method: "PUT", body: grande });
    expect(r.status).toBe(413);
    expect((await r.json()).error.codigo).toBe("cuerpo_demasiado_grande");
  });

  it("con un tipo que no es JSON y Content-Length de más, 413 sin esperar al cuerpo", async () => {
    const { puerto } = await arrancar();
    const r = await peticionCruda(puerto, "PUT /api/consignas", {
      "Content-Type": "text/plain",
      "Content-Length": "5000",
    });
    expect(r.estado).toBe(413);
    expect(r.json.error.codigo).toBe("cuerpo_demasiado_grande");
  });

  it("un cuerpo pequeño sin tipo sigue dando 415", async () => {
    const { puerto } = await arrancar();
    const r = await fetch(`http://127.0.0.1:${puerto}/api/consignas`, { method: "PUT", body: "{}" });
    expect(r.status).toBe(415);
    expect((await r.json()).error.codigo).toBe("tipo_no_soportado");
  });
});

describe("simulador: 422 de consignas", () => {
  it("lleva el mismo mensaje que el firmware", async () => {
    const { puerto } = await arrancar();
    const error = await new ClienteEstacion(`127.0.0.1:${puerto}`)
      .cambiarConsignas({ tiempos_maximos: { calentador_s: 3600 } })
      .catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ErrorEstacion);
    expect(error).toMatchObject({
      estadoHttp: 422,
      codigo: "consigna_invalida",
      message: expect.stringContaining("Hay consignas que no valen; no se ha cambiado nada"),
    });
  });
});

describe("simulador: orden de los 409 de la prueba de salidas", () => {
  function sinAgua(): EstacionSimulada {
    const e = new EstacionSimulada({ nombre: "x", aleatorio: () => 0.5, sensorDeposito: true, sinAgua: true });
    for (let s = 0; s < 10; s++) e.paso(1);
    expect(e.depositoSinAgua()).toBe(true);
    return e;
  }

  it("sin agua gana a una prueba en curso", () => {
    const e = sinAgua();
    expect(e.probar("calentador", 5)).toMatchObject({ activa: true });
    expect(e.probar("atomizador_a", 5)).toMatchObject({ ok: false, codigo: "sin_agua" });
    // Para lo que no moja, la prueba en curso sigue mandando.
    expect(e.probar("ventilador", 5)).toMatchObject({ ok: false, codigo: "prueba_en_curso" });
  });

  it("sin agua gana a la pausa de mantenimiento", () => {
    const e = sinAgua();
    e.pausar(120);
    expect(e.probar("atomizador_a", 5)).toMatchObject({ ok: false, codigo: "sin_agua" });
    expect(e.probar("calentador", 5)).toMatchObject({ ok: false, codigo: "en_pausa" });
  });

  it("sin agua gana a un atomizador no instalado", () => {
    const e = sinAgua();
    e.actuadores.atomizador_b.instalado = false;
    expect(e.probar("atomizador_b", 5)).toMatchObject({ ok: false, codigo: "sin_agua" });
  });

  it("por HTTP también responde 409 sin_agua con una prueba en marcha", async () => {
    const { puerto, estacion } = await arrancar();
    estacion.ajustes.deposito_sensor = true;
    estacion.sinAgua = true;
    for (let s = 0; s < 10; s++) estacion.paso(1);
    const probar = (actuador: string) =>
      fetch(`http://127.0.0.1:${puerto}/api/prueba`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${CLAVE}` },
        body: JSON.stringify({ actuador, duracion_s: 5 }),
      });
    expect((await probar("calentador")).status).toBe(200);
    const r = await probar("atomizador_a");
    expect(r.status).toBe(409);
    expect((await r.json()).error.codigo).toBe("sin_agua");
  });
});

describe("simulador: OTA mira X-MD5 antes que el tamaño", () => {
  const base = { Authorization: `Bearer ${CLAVE}`, "Content-Type": "application/octet-stream" };

  it("un firmware que no cabe y sin X-MD5 da 400 por la cabecera", async () => {
    const { puerto } = await arrancar();
    const r = await peticionCruda(puerto, "POST /api/ota", { ...base, "Content-Length": String(TAMANO_MAXIMO_OTA + 1) });
    expect(r.estado).toBe(400);
    expect(r.json.error.codigo).toBe("cabecera_invalida");
  });

  it("con X-MD5 válido, el que no cabe da 413", async () => {
    const { puerto } = await arrancar();
    const r = await peticionCruda(puerto, "POST /api/ota", {
      ...base,
      "Content-Length": String(TAMANO_MAXIMO_OTA + 1),
      "X-MD5": MD5,
    });
    expect(r.estado).toBe(413);
    expect(r.json.error.codigo).toBe("cuerpo_demasiado_grande");
  });
});
