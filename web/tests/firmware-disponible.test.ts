// Firmware disponible y actualización con un clic o sola (src/lib/firmware-disponible.ts):
// la carpeta de binarios, qué estación tiene una versión pendiente, la contraseña de
// actualización guardada y el actualizador automático, contra el simulador.

import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import type { DatabaseSync } from "node:sqlite";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { abrirBaseDeDatos } from "@/lib/db";
import { buscarEstacion, claveOtaDe, guardarClaveOta, guardarEstacion, ponerOtaAuto, type Estacion } from "@/lib/estaciones";
import { listarEventos } from "@/lib/eventos";
import {
  ActualizadorAutomatico,
  ESPERA_REINTENTO_MS,
  actualizacionOfrecida,
  actualizacionPara,
  actualizarAlDisponible,
  carpetaFirmware,
  compararVersiones,
  firmwareDisponible,
  partesVersion,
} from "@/lib/firmware-disponible";
import type { OpcionesActualizacion } from "@/lib/ota";
import type { Recolector } from "@/lib/recolector";
import { arrancarSimulador, type SimuladorEnMarcha } from "../simulador/estacion-simulada";

const compartida = vi.hoisted(() => ({ db: null as DatabaseSync | null }));
vi.mock("@/lib/db", async (original) => ({
  ...(await original<typeof import("@/lib/db")>()),
  db: () => compartida.db!,
}));

const CLAVE = "clave-de-prueba-9f3a";
const RAPIDO: OpcionesActualizacion = { esperaCuerpoMs: 100, intervaloVueltaMs: 25, esperaVueltaMs: 5_000 };

/** Imagen de ESP32 de juguete con su versión en `esp_app_desc_t`, como la que acepta el simulador. */
function imagen(version: string, tamano = 4096): Uint8Array {
  const b = new Uint8Array(tamano);
  b[0] = 0xe9;
  b[1] = 1;
  new DataView(b.buffer).setUint32(32, 0xabcd5432, true);
  b.set(new TextEncoder().encode(version), 48);
  for (let i = 128; i < tamano; i++) b[i] = (i * 31) & 0xff;
  return b;
}

let carpeta: string;
let sim: SimuladorEnMarcha | null = null;
let db: DatabaseSync;
let estacion: Estacion;

beforeEach(async () => {
  carpeta = mkdtempSync(path.join(tmpdir(), "setops-firmware-"));
  sim = await arrancarSimulador({ nombre: "caja1", host: "127.0.0.1", reloj: false, claveOta: CLAVE, reinicioOtaMs: 20, arranqueOtaMs: 60 });
  db = abrirBaseDeDatos(":memory:");
  compartida.db = db;
  estacion = guardarEstacion(sim.estacion.info(), `127.0.0.1:${sim.puerto}`, "manual", db).estacion;
});
afterEach(async () => {
  rmSync(carpeta, { recursive: true, force: true });
  await sim?.parar();
  sim = null;
  db.close();
});

const dejar = (version: string, nombre = `setops-firmware-${version}.bin`) => writeFileSync(path.join(carpeta, nombre), imagen(version));

describe("versiones", () => {
  it("se comparan por sus tres números, sin lo que venga detrás", () => {
    expect(partesVersion("0.17.0")).toEqual([0, 17, 0]);
    expect(partesVersion("0.17.0-sim")).toEqual([0, 17, 0]);
    for (const mala of ["", "0.17", "v1.2.3", null, undefined]) expect(partesVersion(mala)).toBeNull();
    expect(compararVersiones("0.9.0", "0.10.0")).toBeLessThan(0);
    expect(compararVersiones("1.0.0", "0.99.99")).toBeGreaterThan(0);
    expect(compararVersiones("0.17.0-sim", "0.17.0")).toBe(0);
    expect(compararVersiones("0.17.0", "nada")).toBeNull();
  });
});

describe("carpeta de firmwares", () => {
  it("sin SETOPS_FIRMWARE_DIR no hay nada que ofrecer", () => {
    expect(carpetaFirmware({})).toBeNull();
    expect(carpetaFirmware({ SETOPS_FIRMWARE_DIR: "  " })).toBeNull();
    expect(carpetaFirmware({ SETOPS_FIRMWARE_DIR: " /data/firmware " })).toBe("/data/firmware");
    expect(firmwareDisponible(null)).toBeNull();
    expect(firmwareDisponible(path.join(carpeta, "no-existe"))).toBeNull();
    expect(firmwareDisponible(carpeta)).toBeNull();
  });

  it("ofrece el más nuevo de los setops-firmware-X.Y.Z.bin e ignora lo demás", () => {
    dejar("0.9.0");
    dejar("0.10.2");
    dejar("0.10.1");
    writeFileSync(path.join(carpeta, "firmware-completo.bin"), imagen("9.9.9"));
    writeFileSync(path.join(carpeta, "setops-firmware-9.9.9.bin.tmp"), imagen("9.9.9"));
    writeFileSync(path.join(carpeta, "setops-firmware-8.0.0.bin"), new Uint8Array(0));
    expect(firmwareDisponible(carpeta)).toMatchObject({ version: "0.10.2", archivo: "setops-firmware-0.10.2.bin", bytes: 4096 });
  });

  it("una estación tiene actualización si su versión es anterior a la disponible", () => {
    dejar("0.10.0");
    const disponible = firmwareDisponible(carpeta);
    expect(actualizacionPara({ version_firmware: "0.9.3" }, disponible)?.version).toBe("0.10.0");
    expect(actualizacionPara({ version_firmware: "0.10.0" }, disponible)).toBeNull();
    expect(actualizacionPara({ version_firmware: "0.11.0-sim" }, disponible)).toBeNull();
    // Sin saber su versión no se ofrece nada.
    expect(actualizacionPara({ version_firmware: null }, disponible)).toBeNull();
    expect(actualizacionPara({ version_firmware: "0.1.0" }, null)).toBeNull();
  });
});

describe("contraseña de actualización guardada", () => {
  it("se guarda aparte, no sale en la estación que ven las páginas, y sin ella no hay automática", () => {
    expect(estacion).toMatchObject({ tiene_clave_ota: false, ota_auto: false });
    // Sin contraseña no se puede activar la automática.
    expect(ponerOtaAuto(estacion.id, true, db)).toBe(false);
    expect(guardarClaveOta(estacion.id, CLAVE, db)).toBe(true);
    expect(ponerOtaAuto(estacion.id, true, db)).toBe(true);
    const guardada = buscarEstacion(estacion.id, db)!;
    expect(guardada).toMatchObject({ tiene_clave_ota: true, ota_auto: true });
    expect(JSON.stringify(guardada)).not.toContain(CLAVE);
    expect(claveOtaDe(estacion.id, db)).toBe(CLAVE);
    // Olvidarla apaga también la automática.
    guardarClaveOta(estacion.id, null, db);
    expect(buscarEstacion(estacion.id, db)).toMatchObject({ tiene_clave_ota: false, ota_auto: false });
    expect(claveOtaDe(estacion.id, db)).toBeNull();
    expect(guardarClaveOta(9999, CLAVE, db)).toBe(false);
  });
});

describe("actualizar al firmware disponible", () => {
  it("con la contraseña guardada basta pedirlo: la estación queda con la versión nueva", async () => {
    dejar("9.9.0");
    guardarClaveOta(estacion.id, CLAVE, db);
    const r = await actualizarAlDisponible(buscarEstacion(estacion.id, db)!, null, { ...RAPIDO, db }, firmwareDisponible(carpeta));
    expect(r).toMatchObject({ ok: true, enviado: true, versionNueva: "9.9.0" });
    expect(sim!.estacion.version).toBe("9.9.0");
    expect(buscarEstacion(estacion.id, db)!.version_firmware).toBe("9.9.0");
  });

  it("sin contraseña, sin firmware o ya al día no envía nada y dice por qué", async () => {
    const pedir = (clave: string | null, disponible = firmwareDisponible(carpeta)) =>
      actualizarAlDisponible(buscarEstacion(estacion.id, db)!, clave, { ...RAPIDO, db }, disponible);
    expect(await pedir(CLAVE)).toMatchObject({ ok: false, enviado: false, mensaje: expect.stringContaining("ningún firmware disponible") });
    dejar("9.9.0");
    expect(await pedir(null)).toMatchObject({ ok: false, enviado: false, mensaje: expect.stringContaining("Falta la contraseña") });
    // Con la contraseña escrita (sin guardar) también vale.
    expect(await pedir(CLAVE)).toMatchObject({ ok: true, versionNueva: "9.9.0" });
    expect(claveOtaDe(estacion.id, db)).toBeNull();
    expect(await pedir(CLAVE)).toMatchObject({ ok: false, enviado: false, mensaje: expect.stringContaining("no hay nada que actualizar") });
    expect(sim!.estacion.version).toBe("9.9.0");
  });
});

describe("actualizador automático", () => {
  /** Un recolector de mentira: solo lo que mira el actualizador. */
  function recolector(estado: { pausa?: boolean; prueba?: boolean; sinDatos?: boolean } = {}): () => Recolector {
    const falso = {
      vivo: () => (estado.sinDatos ? { estado: null } : { estado: { pausa: { activa: estado.pausa ?? false }, prueba: { activa: estado.prueba ?? false } } }),
      pausar: () => {},
      reanudar: () => {},
    };
    return () => falso as unknown as Recolector;
  }
  const actualizador = (extra: ConstructorParameters<typeof ActualizadorAutomatico>[0] = {}) =>
    new ActualizadorAutomatico({ db, disponible: () => firmwareDisponible(carpeta), actualizacion: RAPIDO, recolector: recolector(), ...extra });

  it("solo actualiza las estaciones que lo tienen pedido, y deja de hacerlo cuando están al día", async () => {
    dejar("9.9.0");
    // Con la contraseña guardada pero sin pedirlo, no se toca.
    guardarClaveOta(estacion.id, CLAVE, db);
    expect(await actualizador().vuelta()).toBeNull();
    expect(sim!.estacion.version).not.toBe("9.9.0");

    ponerOtaAuto(estacion.id, true, db);
    const a = actualizador();
    const hecho = await a.vuelta();
    expect(hecho?.resultado).toMatchObject({ ok: true, versionNueva: "9.9.0" });
    expect(sim!.estacion.version).toBe("9.9.0");
    expect(await a.vuelta()).toBeNull();
    // Sin firmware en la carpeta, nada.
    expect(await new ActualizadorAutomatico({ db, disponible: () => null }).vuelta()).toBeNull();
  });

  it("no actualiza una caja en pausa, con una prueba en marcha o de la que no hay datos", async () => {
    dejar("9.9.0");
    guardarClaveOta(estacion.id, CLAVE, db);
    ponerOtaAuto(estacion.id, true, db);
    for (const estado of [{ pausa: true }, { prueba: true }, { sinDatos: true }]) {
      expect(await actualizador({ recolector: recolector(estado) }).vuelta(), JSON.stringify(estado)).toBeNull();
    }
    expect(sim!.estacion.version).not.toBe("9.9.0");
  });

  it("si falla, lo anota como aviso y no lo reintenta con esa versión hasta pasadas 6 h", async () => {
    dejar("9.9.0");
    guardarClaveOta(estacion.id, "otra-clave-que-no-es", db);
    ponerOtaAuto(estacion.id, true, db);
    let ahora = 1_000_000;
    const a = actualizador({ ahora: () => ahora });
    expect((await a.vuelta())?.resultado.ok).toBe(false);
    const avisos = () => listarEventos(estacion.id, {}, db).eventos.filter((e) => e.tipo === "firmware_auto_fallido");
    expect(avisos()).toHaveLength(1);
    expect(avisos()[0]).toMatchObject({ gravedad: "aviso", datos: { version: "9.9.0" } });
    expect(avisos()[0].mensaje).not.toContain("otra-clave-que-no-es");
    ahora += ESPERA_REINTENTO_MS - 1;
    expect(await a.vuelta()).toBeNull();
    // Pasadas las 6 h lo vuelve a intentar (y vuelve a fallar: la contraseña sigue mal).
    ahora += 2;
    expect((await a.vuelta())?.resultado.ok).toBe(false);
    expect(avisos()).toHaveLength(2);
    // Una versión más nueva no espera a nada: con la contraseña ya corregida, sale.
    guardarClaveOta(estacion.id, CLAVE, db);
    dejar("9.10.0");
    expect((await a.vuelta())?.resultado).toMatchObject({ ok: true, versionNueva: "9.10.0" });
    expect(sim!.estacion.version).toBe("9.10.0");
  });

  it("una versión que no arranca no se vuelve a poner sola, ni pasadas las 6 h; la siguiente, sí", async () => {
    dejar("9.9.0");
    guardarClaveOta(estacion.id, CLAVE, db);
    ponerOtaAuto(estacion.id, true, db);
    let ahora = 1_000_000;
    const a = actualizador({ ahora: () => ahora });
    sim!.estacion.firmwareNoArranca = "panico";
    expect((await a.vuelta())?.resultado).toMatchObject({ ok: false, noArranca: true });
    const [aviso] = listarEventos(estacion.id, {}, db).eventos.filter((e) => e.tipo === "firmware_auto_fallido");
    expect(aviso.mensaje).toContain("No se volverá a intentar con esa versión");
    ahora += 2 * ESPERA_REINTENTO_MS;
    expect(await a.vuelta()).toBeNull();
    expect(await actualizador().vuelta()).toBeNull();
    expect(actualizacionOfrecida(buscarEstacion(estacion.id, db)!, firmwareDisponible(carpeta), db)).toBeNull();
    sim!.estacion.firmwareNoArranca = null;
    // El reloj simulado está parado: que se note cuándo se reinicia otra vez.
    sim!.estacion.paso(60);
    dejar("9.9.1");
    expect(actualizacionOfrecida(buscarEstacion(estacion.id, db)!, firmwareDisponible(carpeta), db)?.version).toBe("9.9.1");
    expect((await a.vuelta())?.resultado).toMatchObject({ ok: true, versionNueva: "9.9.1" });
  });
});
