// La memoria NVS de la placa (capacidad `nvs`, docs/api.md): el detalle `{campo: "nvs"}` de los
// `500 error_interno` se traduce en el mensaje del cliente para todos los guardados, el grupo
// `nvs` de `GET /api/placa` se valida y se enseña, y el simulador lo imita.

import type { DatabaseSync } from "node:sqlite";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ClienteEstacion, comprobarPlaca } from "@/lib/api-estacion/cliente";
import {
  codigoNvs,
  mensajeConNvs,
  nvsCasiLlena,
  textoEntradasNvs,
  textoErrorNvs,
  textoUltimoErrorNvs,
} from "@/lib/api-estacion/nvs";
import { abrirBaseDeDatos } from "@/lib/db";
import { guardarEstacion, type Estacion } from "@/lib/estaciones";
import { arrancarSimulador, type SimuladorEnMarcha } from "../simulador/estacion-simulada";

const compartida = vi.hoisted(() => ({ db: null as DatabaseSync | null }));
vi.mock("@/lib/db", async (original) => ({
  ...(await original<typeof import("@/lib/db")>()),
  db: () => compartida.db!,
}));
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));

const CLAVE = "clave-de-actualizacion";
const FLASH = "la flash no aceptó la escritura; suele ser la alimentación";

describe("textos de la NVS", () => {
  it("traduce los códigos conocidos y deja los demás tal cual", () => {
    expect(textoErrorNvs("ESP_ERR_NVS_NOT_ENOUGH_SPACE")).toBe("ESP_ERR_NVS_NOT_ENOUGH_SPACE — memoria llena");
    expect(textoErrorNvs("ESP_FAIL")).toBe(`ESP_FAIL — ${FLASH}`);
    expect(textoErrorNvs("ESP_ERR_FLASH_OP_FAIL")).toBe(`ESP_ERR_FLASH_OP_FAIL — ${FLASH}`);
    expect(textoErrorNvs("ESP_ERR_NVS_INVALID_HANDLE")).toBe("ESP_ERR_NVS_INVALID_HANDLE");
  });

  it("añade al mensaje lo que le pasó a la memoria, solo si hay detalle nvs", () => {
    const mensaje = "No se pudo guardar el cambio; la caja sigue como estaba";
    expect(mensajeConNvs(mensaje, [{ campo: "nvs", motivo: "ESP_FAIL" }])).toBe(
      `No se pudo guardar el cambio; la caja sigue como estaba (memoria de la placa: ESP_FAIL — ${FLASH})`,
    );
    // Con punto final, el paréntesis va antes.
    expect(mensajeConNvs(`${mensaje}.`, [{ campo: "nvs", motivo: "ESP_ERR_NVS_NOT_ENOUGH_SPACE" }])).toBe(
      `${mensaje} (memoria de la placa: ESP_ERR_NVS_NOT_ENOUGH_SPACE — memoria llena)`,
    );
    expect(mensajeConNvs(mensaje, [])).toBe(mensaje);
    expect(mensajeConNvs(mensaje, [{ campo: "humedad.banda_pct", motivo: "ESP_FAIL" }])).toBe(mensaje);
    expect(codigoNvs([{ campo: "otro", motivo: "x" }, { campo: "nvs", motivo: "ESP_FAIL" }])).toBe("ESP_FAIL");
  });

  it("cuenta las entradas y el último error", () => {
    const nvs = { entradas_usadas: 113, entradas_libres: 391, entradas_total: 504, ultimo_error: null };
    expect(textoEntradasNvs(nvs)).toBe("113 de 504 entradas usadas (391 libres)");
    expect(textoEntradasNvs({ ...nvs, entradas_libres: null })).toBeNull();
    expect(nvsCasiLlena(nvs)).toBe(false);
    expect(nvsCasiLlena({ ...nvs, entradas_libres: 12 })).toBe(true);
    expect(textoUltimoErrorNvs(null)).toBe("ninguno desde el último arranque");
    expect(textoUltimoErrorNvs({ codigo: "ESP_FAIL", clave: "fuera_serv", hace_s: 42 })).toBe(
      `ESP_FAIL — ${FLASH}, al guardar «fuera_serv», hace 42 s`,
    );
  });
});

describe("cliente contra el simulador", () => {
  let sim: SimuladorEnMarcha;
  let cliente: ClienteEstacion;

  beforeEach(async () => {
    sim = await arrancarSimulador({ nombre: "caja1", host: "127.0.0.1", reloj: false, aleatorio: () => 0.5, claveOta: CLAVE });
    cliente = new ClienteEstacion(`127.0.0.1:${sim.puerto}`);
  });
  afterEach(() => sim.parar());

  it("la ficha trae la NVS sin errores al arrancar", async () => {
    expect((await cliente.placa()).nvs).toEqual({ entradas_usadas: 113, entradas_libres: 391, entradas_total: 504, ultimo_error: null });
  });

  it("un guardado que falla trae el código en el mensaje, en los detalles y en la ficha", async () => {
    sim.estacion.falloAlGuardarServicio = true;
    const error = await cliente.cambiarServicio(true).catch((e: unknown) => e);
    expect(error).toMatchObject({ codigo: "error_interno", estadoHttp: 500, detalles: [{ campo: "nvs", motivo: "ESP_FAIL" }] });
    expect((error as Error).message).toBe(
      `No se pudo guardar el cambio; la caja sigue como estaba (memoria de la placa: ESP_FAIL — ${FLASH})`,
    );
    sim.estacion.paso(5);
    expect((await cliente.placa()).nvs?.ultimo_error).toEqual({ codigo: "ESP_FAIL", clave: "fuera_serv", hace_s: 5 });
  });

  it("vale para cualquier guardado: también el nombre, y con la memoria llena", async () => {
    sim.estacion.falloAlGuardarNombre = true;
    sim.estacion.codigoFalloNvs = "ESP_ERR_NVS_NOT_ENOUGH_SPACE";
    await expect(cliente.cambiarNombre("caja9")).rejects.toThrow(
      "No se pudo guardar el nombre; la estación sigue con el que tenía (memoria de la placa: ESP_ERR_NVS_NOT_ENOUGH_SPACE — memoria llena)",
    );
  });

  it("un reinicio olvida el último error", async () => {
    sim.estacion.falloAlGuardarServicio = true;
    await cliente.cambiarServicio(true).catch(() => {});
    sim.estacion.reiniciar("perro_guardian");
    expect((await cliente.placa()).nvs?.ultimo_error).toBeNull();
  });

  it("un firmware anterior al 0.22.0 no da el detalle ni el grupo, y el mensaje queda como estaba", async () => {
    const viejo = await arrancarSimulador({ nombre: "caja2", host: "127.0.0.1", reloj: false, sinManual: true, claveOta: CLAVE });
    try {
      viejo.estacion.falloAlGuardarServicio = true;
      const c = new ClienteEstacion(`127.0.0.1:${viejo.puerto}`);
      await expect(c.cambiarServicio(true)).rejects.toMatchObject({
        message: "No se pudo guardar el cambio; la caja sigue como estaba",
        detalles: [],
      });
      expect(await c.placa()).not.toHaveProperty("nvs");
    } finally {
      await viejo.parar();
    }
  });

  it("valida la forma del grupo nvs", () => {
    const ficha = sim.estacion.placa();
    expect(comprobarPlaca({ ...ficha, nvs: { entradas_usadas: null, entradas_libres: null, entradas_total: null, ultimo_error: null } }).nvs).toEqual({
      entradas_usadas: null,
      entradas_libres: null,
      entradas_total: null,
      ultimo_error: null,
    });
    expect(() => comprobarPlaca({ ...ficha, nvs: { ...ficha.nvs, entradas_libres: -1 } })).toThrow(/nvs\.entradas_libres/);
    expect(() => comprobarPlaca({ ...ficha, nvs: { ...ficha.nvs, ultimo_error: { codigo: "ESP_FAIL", clave: "x" } } })).toThrow(
      /nvs\.ultimo_error\.hace_s/,
    );
  });
});

describe("panel: el error de guardado dice qué le pasó a la memoria", () => {
  let sim: SimuladorEnMarcha;
  let db: DatabaseSync;
  let estacion: Estacion;

  beforeEach(async () => {
    sim = await arrancarSimulador({ nombre: "caja1", host: "127.0.0.1", reloj: false, aleatorio: () => 0.5, claveOta: CLAVE });
    db = abrirBaseDeDatos(":memory:");
    compartida.db = db;
    estacion = guardarEstacion(sim.estacion.info(), `127.0.0.1:${sim.puerto}`, "manual", db).estacion;
    delete (globalThis as { __setopsRecolector?: unknown }).__setopsRecolector;
  });
  afterEach(async () => {
    await sim.parar();
    db.close();
    compartida.db = null;
    delete (globalThis as { __setopsRecolector?: unknown }).__setopsRecolector;
  });

  it("poner en servicio con la NVS que no acepta escrituras", async () => {
    const { cambiarServicio } = await import("@/app/estaciones/[id]/acciones");
    sim.estacion.cambiarServicio(true);
    sim.estacion.falloAlGuardarServicio = true;
    const datos = new FormData();
    datos.set("estacion_id", String(estacion.id));
    datos.set("fuera", "0");
    const r = await cambiarServicio(null, datos);
    expect(r).toMatchObject({ ok: false });
    expect(r.mensaje).toBe(
      `No se ha podido cambiar: No se pudo guardar el cambio; la caja sigue como estaba (memoria de la placa: ESP_FAIL — ${FLASH}). La caja sigue fuera de servicio.`,
    );
  });
});
