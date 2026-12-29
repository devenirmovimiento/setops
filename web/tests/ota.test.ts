// Actualizar el firmware desde el panel: POST /api/ota del simulador, el envío con
// Expect: 100-continue, las comprobaciones previas, la espera a que la estación vuelva,
// el evento y que la contraseña no se guarda en ningún sitio.

import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import type { DatabaseSync } from "node:sqlite";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ClienteEstacion } from "@/lib/api-estacion/cliente";
import { enviarFirmware, md5Hex, TAMANO_MAXIMO_FIRMWARE } from "@/lib/api-estacion/ota";
import { abrirBaseDeDatos } from "@/lib/db";
import { buscarEstacion, guardarEstacion, type Estacion } from "@/lib/estaciones";
import { anotarEvento, listarEventos } from "@/lib/eventos";
import { eventoNoArranca, firmwareFallido, versionDeImagen, versionDelArchivo } from "@/lib/firmware-fallido";
import { actualizarFirmware, comprobarArchivoFirmware, type OpcionesActualizacion } from "@/lib/ota";
import type { Recolector } from "@/lib/recolector";
import {
  arrancarSimulador,
  siguienteVersion,
  type SimuladorEnMarcha,
} from "../simulador/estacion-simulada";

const compartida = vi.hoisted(() => ({ db: null as DatabaseSync | null }));
vi.mock("@/lib/db", async (original) => ({
  ...(await original<typeof import("@/lib/db")>()),
  db: () => compartida.db!,
}));
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));

const CLAVE = "clave-de-prueba-9f3a";
const CLAVE_MALA = "otra-clave-que-no-es";

/** Imagen de ESP32 de juguete: cabecera, primer segmento y `esp_app_desc_t` con su versión. */
function imagen(version: string | null, tamano = 4096): Uint8Array {
  const b = new Uint8Array(tamano);
  b[0] = 0xe9;
  b[1] = 1;
  if (version !== null) {
    new DataView(b.buffer).setUint32(32, 0xabcd5432, true);
    b.set(new TextEncoder().encode(version), 48);
  }
  for (let i = 128; i < tamano; i++) b[i] = (i * 31) & 0xff;
  return b;
}

/** Todo lo que hay en la base, como texto, para buscar la contraseña. */
function volcadoDeLaBase(db: DatabaseSync): string {
  const tablas = db
    .prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'")
    .all() as { name: string }[];
  return tablas
    .map(({ name }) => `${name}: ${JSON.stringify(db.prepare(`SELECT * FROM "${name}"`).all())}`)
    .join("\n");
}

const RAPIDO: OpcionesActualizacion = { esperaCuerpoMs: 100, intervaloVueltaMs: 25, esperaVueltaMs: 5_000 };

let sim: SimuladorEnMarcha | null = null;
let db: DatabaseSync;
let estacion: Estacion;

async function arrancar(opciones: { claveOta?: string | null } = {}) {
  const s = await arrancarSimulador({
    nombre: "caja1",
    host: "127.0.0.1",
    reloj: false,
    claveOta: "claveOta" in opciones ? opciones.claveOta : CLAVE,
    reinicioOtaMs: 20,
    arranqueOtaMs: 60,
  });
  sim = s;
  db = abrirBaseDeDatos(":memory:");
  compartida.db = db;
  estacion = guardarEstacion(s.estacion.info(), `127.0.0.1:${s.puerto}`, "manual", db).estacion;
}

afterEach(async () => {
  vi.restoreAllMocks();
  if (!sim) return;
  await sim.parar();
  sim = null;
  db.close();
});

describe("simulador: POST /api/ota", () => {
  beforeEach(() => arrancar());

  it("anuncia la capacidad y el estado de la actualización en /api/info", async () => {
    const info = await new ClienteEstacion(`127.0.0.1:${sim!.puerto}`).info();
    expect(info.capacidades).toContain("ota");
    expect(info.ota).toEqual({ habilitado: true, particion: "app0", confirmado: true });
  });

  it("acepta un firmware, se reinicia con la versión de la imagen en la otra partición y a prueba", async () => {
    const firmware = imagen("0.9.0");
    const r = await enviarFirmware(`127.0.0.1:${sim!.puerto}`, firmware, CLAVE, { esperaCuerpoMs: 50 });
    expect(r).toEqual({ ok: true, bytes: firmware.length, md5: md5Hex(firmware), reinicio_s: 0 });
    await vi.waitFor(() => expect(sim!.estacion.version).toBe("0.9.0"), { timeout: 2000, interval: 10 });
    expect(sim!.estacion.info().ota).toEqual({ habilitado: true, particion: "app1", confirmado: false });
    expect(sim!.estacion.motivoReinicio).toBe("reinicio_pedido");
    // A prueba no admite otra actualización; a los 60 s se confirma.
    await expect(enviarFirmware(`127.0.0.1:${sim!.puerto}`, firmware, CLAVE, { esperaCuerpoMs: 50 })).rejects.toMatchObject({
      codigo: "ocupado",
      estadoHttp: 503,
    });
    sim!.estacion.paso(60);
    expect(sim!.estacion.info().ota?.confirmado).toBe(true);
  });

  it("rechaza la contraseña incorrecta sin leer el firmware", async () => {
    await expect(enviarFirmware(`127.0.0.1:${sim!.puerto}`, imagen("0.9.0"), CLAVE_MALA)).rejects.toMatchObject({
      codigo: "no_autorizado",
      estadoHttp: 401,
    });
    expect(sim!.estacion.bytesOtaRecibidos).toBe(0);
  });

  it("422 firmware_invalido si no empieza por 0xE9, y sigue con el de siempre", async () => {
    const malo = imagen("0.9.0");
    malo[0] = 0x00;
    const version = sim!.estacion.version;
    await expect(enviarFirmware(`127.0.0.1:${sim!.puerto}`, malo, CLAVE, { esperaCuerpoMs: 50 })).rejects.toMatchObject({
      codigo: "firmware_invalido",
      estadoHttp: 422,
    });
    await new Promise((ok) => setTimeout(ok, 150));
    expect(sim!.estacion.version).toBe(version);
    expect(sim!.estacion.reiniciando).toBe(false);
  });

  it("403 ota_desactivado sin contraseña configurada", async () => {
    sim!.estacion.claveOta = null;
    expect(sim!.estacion.info().ota?.habilitado).toBe(false);
    await expect(enviarFirmware(`127.0.0.1:${sim!.puerto}`, imagen("0.9.0"), CLAVE)).rejects.toMatchObject({
      codigo: "ota_desactivado",
      estadoHttp: 403,
    });
  });

  it("lee la versión de la imagen, o sube la de parche si no la lleva", () => {
    expect(versionDeImagen(imagen("1.2.3"))).toBe("1.2.3");
    expect(versionDeImagen(imagen(null))).toBeNull();
    expect(siguienteVersion("0.4.0-sim")).toBe("0.4.1-sim");
  });
});

describe("comprobar el archivo antes de enviarlo", () => {
  it("vacío, demasiado grande o sin el byte mágico", () => {
    expect(comprobarArchivoFirmware({ nombre: "a.bin", bytes: new Uint8Array() })).toMatch(/Elige/);
    expect(comprobarArchivoFirmware({ nombre: "a.bin", bytes: imagen(null, TAMANO_MAXIMO_FIRMWARE + 1) })).toMatch(
      /caben como mucho/,
    );
    const texto = new TextEncoder().encode("<!doctype html><html>…no es un firmware…</html>");
    expect(comprobarArchivoFirmware({ nombre: "a.bin", bytes: texto })).toMatch(/0xE9/);
    expect(comprobarArchivoFirmware({ nombre: "a.bin", bytes: imagen("1.0.0") })).toBeNull();
  });
});

describe("actualizar el firmware desde la web", () => {
  beforeEach(() => arrancar());

  it("sube el firmware, espera a que vuelva, guarda la versión nueva y anota el evento", async () => {
    const pausas: string[] = [];
    const recolector = {
      pausar: (id: number) => pausas.push(`pausar ${id}`),
      reanudar: (id: number) => pausas.push(`reanudar ${id}`),
    } as unknown as Recolector;
    const anterior = sim!.estacion.version;
    const r = await actualizarFirmware(estacion, { nombre: "setops-firmware-0.9.0.bin", bytes: imagen("0.9.0") }, CLAVE, {
      ...RAPIDO,
      db,
      recolector,
    });
    expect(r).toMatchObject({ ok: true, enviado: true, versionAnterior: anterior, versionNueva: "0.9.0" });
    expect(r.mensaje).toContain("0.9.0");
    expect(buscarEstacion(estacion.id, db)?.version_firmware).toBe("0.9.0");
    expect(pausas).toEqual([`pausar ${estacion.id}`, `reanudar ${estacion.id}`]);

    const [evento] = listarEventos(estacion.id, {}, db).eventos.filter((e) => e.tipo === "firmware_web");
    expect(evento).toMatchObject({ gravedad: "info" });
    expect(evento.mensaje).toContain(`${anterior} → 0.9.0`);
    expect(evento.datos).toMatchObject({ resultado: "actualizada", anterior, nuevo: "0.9.0", archivo: "setops-firmware-0.9.0.bin" });
  });

  const enviar = (version: string | null, nombre = `setops-firmware-${version}.bin`) =>
    actualizarFirmware(estacion, { nombre, bytes: imagen(version) }, CLAVE, { ...RAPIDO, db });
  const ultimo = () => listarEventos(estacion.id, {}, db).eventos.filter((e) => e.tipo === "firmware_web")[0];

  it("si el archivo era la misma versión lo dice, y no cuenta como fallo", async () => {
    const actual = sim!.estacion.version;
    const r = await enviar(actual, "mismo.bin");
    expect(r).toMatchObject({ ok: false, enviado: true, versionNueva: actual });
    expect(r.noArranca).toBeUndefined();
    expect(r.mensaje).toContain("era la misma versión");
    expect(r.mensaje).toContain(`sigue con el firmware ${actual}`);
    expect(ultimo()).toMatchObject({ gravedad: "aviso", datos: { resultado: "misma_version", version: actual } });
    expect(firmwareFallido(estacion.id, actual, db)).toBeNull();
  });

  it.each([
    ["panico", "(se ha reiniciado por un error interno)", ""],
    ["perro_guardian", "(se ha quedado colgado y se ha reiniciado)", ""],
    ["caida_tension", "(se ha reiniciado por una caída de tensión)", "Revisa la alimentación"],
  ] as const)("si el nuevo no arranca (%s), dice cuál, por qué y que la caja sigue con el anterior", async (motivo, porque, consejo) => {
    const anterior = sim!.estacion.version;
    sim!.estacion.firmwareNoArranca = motivo;
    const r = await enviar("9.9.0");
    expect(r).toMatchObject({ ok: false, enviado: true, noArranca: true, versionNueva: anterior });
    expect(r.mensaje).toContain(
      `El firmware 9.9.0 no ha arrancado bien en «caja1» ${porque} y la caja ha vuelto sola al ${anterior}. La caja funciona con normalidad.`,
    );
    expect(r.mensaje).toContain(consejo);
    expect(r.mensaje.includes("alimentación")).toBe(motivo === "caida_tension");
    expect(sim!.estacion.info().ota).toEqual({ habilitado: true, particion: "app0", confirmado: true });
    expect(sim!.estacion.registroArranques().reinicios.slice(-2).map((x) => x.motivo)).toEqual(["reinicio_pedido", motivo]);
    expect(ultimo().datos).toMatchObject({ resultado: "no_arranca", version: "9.9.0", motivo, anterior });
    expect(firmwareFallido(estacion.id, "9.9.0", db)).toMatchObject({ version: "9.9.0", motivo });
    expect(firmwareFallido(estacion.id, "9.9.1", db)).toBeNull();
    // Si otro intento sale bien, deja de contar.
    sim!.estacion.firmwareNoArranca = null;
    // El reloj simulado está parado: que se note cuándo se reinicia otra vez.
    sim!.estacion.paso(60);
    expect((await enviar("9.9.0")).ok).toBe(true);
    expect(firmwareFallido(estacion.id, "9.9.0", db)).toBeNull();
  });

  it("sin la capacidad registro no dice el motivo, pero sí qué ha pasado", async () => {
    const anterior = sim!.estacion.version;
    sim!.estacion.conRegistro = false;
    sim!.estacion.firmwareNoArranca = "panico";
    const r = await enviar("9.9.0");
    expect(r.mensaje).toBe(
      `El firmware 9.9.0 no ha arrancado bien en «caja1» y la caja ha vuelto sola al ${anterior}. La caja funciona con normalidad.`,
    );
    expect(firmwareFallido(estacion.id, "9.9.0", db)).toMatchObject({ motivo: null });
    sim!.estacion.paso(60);
    expect((await enviar(anterior, "mismo.bin")).mensaje).toContain("era la misma versión");
    // Ni registro ni versión en el archivo: no se puede distinguir, y se dicen los dos casos.
    sim!.estacion.paso(60);
    const dudoso = await enviar(null, "firmware.bin");
    expect(dudoso.mensaje).toMatch(/o el archivo era esa misma versión, o el firmware nuevo no ha arrancado/);
  });

  it("de un archivo sin versión que entra en pánico se dice el nombre del archivo", async () => {
    sim!.estacion.firmwareNoArranca = "panico";
    const r = await enviar(null, "firmware.bin");
    expect(r.mensaje).toContain("El firmware de firmware.bin no ha arrancado bien");
    expect(ultimo().datos).toMatchObject({ resultado: "no_arranca", version: null });
  });

  it("la versión sale del texto del binario, si no del nombre y si no de la cabecera", () => {
    const conTexto = imagen("v4.4.7-dirty");
    conTexto.set(new TextEncoder().encode("[setops] Firmware 0.46.0\0"), 1000);
    expect(versionDelArchivo({ nombre: "setops-firmware-0.1.0.bin", bytes: conTexto })).toBe("0.46.0");
    expect(versionDelArchivo({ nombre: "setops-firmware-0.45.0.bin", bytes: imagen("v4.4.7") })).toBe("0.45.0");
    expect(versionDelArchivo({ nombre: "firmware.bin", bytes: imagen("0.45.0") })).toBe("0.45.0");
    expect(versionDelArchivo({ nombre: "firmware.bin", bytes: imagen("v4.4.7") })).toBeNull();
  });

  it("recuerda también lo anotado antes de distinguir los casos y la vuelta atrás del minuto de prueba", () => {
    const anotar = (tipo: string, datos: Record<string, unknown>, ts: number) =>
      anotarEvento(estacion.id, { tipo, gravedad: "info", mensaje: "x", datos }, ts, db);
    anotar("firmware_web", { archivo: "setops-firmware-0.46.0.bin", resultado: "misma_version", anterior: "0.45.0", nuevo: "0.45.0" }, 1000);
    anotar("firmware_web", { archivo: "setops-firmware-0.45.0.bin", resultado: "misma_version", anterior: "0.45.0", nuevo: "0.45.0" }, 1100);
    expect(firmwareFallido(estacion.id, "0.46.0", db)).toMatchObject({ ts: 1000 });
    expect(firmwareFallido(estacion.id, "0.45.0", db)).toBeNull();

    anotar("firmware_web", { resultado: "actualizada", anterior: "0.45.0", nuevo: "0.47.0" }, 2000);
    anotar("firmware", { anterior: "0.45.0", nuevo: "0.47.0" }, 2001);
    expect(firmwareFallido(estacion.id, "0.47.0", db)).toBeNull();
    anotar("firmware", { anterior: "0.47.0", nuevo: "0.45.0" }, 2060);
    expect(firmwareFallido(estacion.id, "0.47.0", db)).toMatchObject({ ts: 2060 });

    // Poner a propósito una anterior desde la web no es un fallo de la que había.
    anotar("firmware_web", { resultado: "actualizada", anterior: "0.45.0", nuevo: "0.48.0" }, 3000);
    anotar("firmware_web", { resultado: "actualizada", anterior: "0.48.0", nuevo: "0.45.0" }, 3100);
    anotar("firmware", { anterior: "0.48.0", nuevo: "0.45.0" }, 3101);
    expect(firmwareFallido(estacion.id, "0.48.0", db)).toBeNull();
  });

  it("contraseña incorrecta: mensaje claro, no se manda el firmware y no cambia nada", async () => {
    const version = sim!.estacion.version;
    const r = await actualizarFirmware(estacion, { nombre: "f.bin", bytes: imagen("0.9.0") }, CLAVE_MALA, { ...RAPIDO, db });
    expect(r.ok).toBe(false);
    expect(r.mensaje).toMatch(/contraseña de actualización no es correcta/);
    expect(r.mensaje).toMatch(/No se ha cambiado nada/);
    expect(sim!.estacion.bytesOtaRecibidos).toBe(0);
    await new Promise((ok) => setTimeout(ok, 150));
    expect(sim!.estacion.version).toBe(version);
    expect(buscarEstacion(estacion.id, db)?.version_firmware).toBe(version);
    const [evento] = listarEventos(estacion.id, {}, db).eventos.filter((e) => e.tipo === "firmware_web");
    expect(evento.datos).toMatchObject({ resultado: "rechazada", codigo: "no_autorizado" });
  });

  it("archivo que no es una imagen: mensaje claro y no pregunta ni manda nada", async () => {
    const texto = new TextEncoder().encode("esto no es un firmware, es un texto cualquiera de prueba");
    const r = await actualizarFirmware(estacion, { nombre: "notas.txt", bytes: texto }, CLAVE, { ...RAPIDO, db });
    expect(r).toMatchObject({ ok: false, enviado: false });
    expect(r.mensaje).toMatch(/no parece un firmware de ESP32/);
    expect(sim!.estacion.bytesOtaRecibidos).toBe(0);
    expect(listarEventos(estacion.id, {}, db).eventos.filter((e) => e.tipo === "firmware_web")).toEqual([]);
  });

  it("estación sin la capacidad ota (firmware anterior al 0.3.0): mensaje claro y no manda nada", async () => {
    sim!.estacion.conOta = false;
    // Con la fila al día (sin `ota`) ni siquiera le pregunta.
    db.prepare("UPDATE estaciones SET capacidades = ? WHERE id = ?").run(JSON.stringify(["consignas"]), estacion.id);
    const r1 = await actualizarFirmware(buscarEstacion(estacion.id, db)!, { nombre: "f.bin", bytes: imagen("0.9.0") }, CLAVE, {
      ...RAPIDO,
      db,
    });
    expect(r1).toMatchObject({ ok: false, enviado: false });
    expect(r1.mensaje).toMatch(/no admite la actualización por WiFi/);
    expect(r1.mensaje).toMatch(/USB/);

    // Con la fila desfasada (aún dice `ota`), lo descubre en su /api/info.
    const r2 = await actualizarFirmware(estacion, { nombre: "f.bin", bytes: imagen("0.9.0") }, CLAVE, { ...RAPIDO, db });
    expect(r2).toMatchObject({ ok: false, enviado: false });
    expect(r2.mensaje).toMatch(/no admite la actualización por WiFi/);
    expect(sim!.estacion.bytesOtaRecibidos).toBe(0);
  });

  it("estación sin contraseña de actualización: lo dice antes de mandar nada", async () => {
    sim!.estacion.claveOta = null;
    const r = await actualizarFirmware(estacion, { nombre: "f.bin", bytes: imagen("0.9.0") }, CLAVE, { ...RAPIDO, db });
    expect(r).toMatchObject({ ok: false, enviado: false });
    expect(r.mensaje).toMatch(/no tiene contraseña de actualización/);
    expect(sim!.estacion.bytesOtaRecibidos).toBe(0);
  });

  it("contraseña con forma imposible o vacía: no se pregunta a la estación", async () => {
    for (const clave of ["", "corta", "con espacios dentro"]) {
      const r = await actualizarFirmware(estacion, { nombre: "f.bin", bytes: imagen("0.9.0") }, clave, { ...RAPIDO, db });
      expect(r).toMatchObject({ ok: false, enviado: false });
      expect(r.mensaje).toMatch(/contraseña/);
    }
    expect(sim!.estacion.bytesOtaRecibidos).toBe(0);
  });
});

describe("la contraseña no se guarda en ningún sitio", () => {
  beforeEach(() => arrancar());

  it("ni en la base (estaciones, eventos, ninguna tabla) ni en el registro del servidor, desde la acción del panel", async () => {
    const registro: string[] = [];
    for (const nivel of ["log", "info", "warn", "error", "debug"] as const) {
      vi.spyOn(console, nivel).mockImplementation((...args: unknown[]) => {
        registro.push(args.map(String).join(" "));
      });
    }
    const { actualizarFirmwareEstacion } = await import("@/app/estaciones/[id]/acciones");

    const formulario = (clave: string, bytes: Uint8Array) => {
      const f = new FormData();
      f.set("estacion_id", String(estacion.id));
      f.set("clave", clave);
      f.set("firmware", new File([bytes as Uint8Array<ArrayBuffer>], "setops-firmware-0.9.0.bin"));
      return f;
    };

    const mala = await actualizarFirmwareEstacion(null, formulario(CLAVE_MALA, imagen("0.9.0")));
    expect(mala.ok).toBe(false);
    const buena = await actualizarFirmwareEstacion(null, formulario(CLAVE, imagen("0.9.0")));
    expect(buena).toMatchObject({ ok: true });
    expect(buscarEstacion(estacion.id, db)?.version_firmware).toBe("0.9.0");

    const volcado = volcadoDeLaBase(db);
    expect(volcado).toContain("firmware_web");
    expect(volcado).not.toContain(CLAVE);
    expect(volcado).not.toContain(CLAVE_MALA);
    for (const linea of registro) {
      expect(linea).not.toContain(CLAVE);
      expect(linea).not.toContain(CLAVE_MALA);
    }
    expect(mala.mensaje).not.toContain(CLAVE_MALA);
    expect(buena.mensaje).not.toContain(CLAVE);
  }, 20_000);
});

describe("la sección «Firmware» del panel", () => {
  beforeEach(() => arrancar());
  let carpeta: string;
  const anterior = process.env.SETOPS_FIRMWARE_DIR;
  beforeEach(() => {
    carpeta = mkdtempSync(path.join(tmpdir(), "setops-firmware-"));
  });
  afterEach(() => {
    rmSync(carpeta, { recursive: true, force: true });
    if (anterior === undefined) delete process.env.SETOPS_FIRMWARE_DIR;
    else process.env.SETOPS_FIRMWARE_DIR = anterior;
  });

  const pintar = async (version: string) => {
    const { SeccionFirmware } = await import("@/app/estaciones/[id]/secciones/mantenimiento");
    const ctx = {
      estacion: { id: 1, capacidades: ["ota"], version_firmware: version, tiene_clave_ota: false, ota_auto: false },
      vivo: { estado: null },
    } as unknown as Parameters<typeof SeccionFirmware>[0]["ctx"];
    return renderToStaticMarkup(SeccionFirmware({ ctx }));
  };
  /** Sin el plegable de la subida a mano, que se pinta cerrado. */
  const sinSubida = (html: string) => html.replace(/<details[^>]*>(?:(?!<\/details>)[\s\S])*?Subir un archivo de firmware a mano[\s\S]*?<\/details>/, "");
  const avisosAmbar = (html: string) => html.match(/<div[^>]*data-tono="aviso"/g) ?? [];

  it("sin nada que actualizar, ni el aviso ámbar (solo dentro del plegable de la subida)", async () => {
    delete process.env.SETOPS_FIRMWARE_DIR;
    const sinCarpeta = await pintar("0.28.0");
    expect(sinCarpeta).toContain("data-sin-carpeta");
    expect(avisosAmbar(sinSubida(sinCarpeta))).toEqual([]);
    expect(sinCarpeta).toContain("Subir un archivo de firmware a mano");
    // Dentro del plegable de la subida, sí: ahí se actualiza.
    expect(avisosAmbar(sinCarpeta)).toHaveLength(1);

    process.env.SETOPS_FIRMWARE_DIR = carpeta;
    writeFileSync(path.join(carpeta, "setops-firmware-0.28.0.bin"), imagen("0.28.0"));
    const alDia = await pintar("0.28.0");
    expect(alDia).toContain("data-al-dia");
    expect(avisosAmbar(sinSubida(alDia))).toEqual([]);
  });

  it("con una versión pendiente, el aviso va junto al botón de actualizar", async () => {
    process.env.SETOPS_FIRMWARE_DIR = carpeta;
    writeFileSync(path.join(carpeta, "setops-firmware-0.29.0.bin"), imagen("0.29.0"));
    const html = sinSubida(await pintar("0.28.0"));
    const bloque = /<div data-actualizacion="0\.29\.0">[\s\S]*$/.exec(html)?.[0] ?? "";
    expect(bloque).toMatch(/<div[^>]*data-tono="aviso"[^>]*data-aviso-actualizar/);
    expect(bloque).toContain("Mientras se actualiza, la caja no regula");
    expect(avisosAmbar(html)).toHaveLength(1);
  });
  it("la versión que falló no se ofrece: lo dice, con el registro de errores y «Intentarlo otra vez»; la siguiente, sí", async () => {
    process.env.SETOPS_FIRMWARE_DIR = carpeta;
    writeFileSync(path.join(carpeta, "setops-firmware-0.46.0.bin"), imagen("0.46.0"));
    anotarEvento(
      estacion.id,
      eventoNoArranca({ version: "0.46.0", vuelveA: "0.45.0", motivo: "panico", archivo: "setops-firmware-0.46.0.bin" }),
      undefined,
      db,
    );
    const html = await pintar("0.45.0");
    expect(html).toContain("El firmware 0.46.0 falló en esta caja");
    expect(html).toContain("(se ha reiniciado por un error interno) y la caja ha vuelto sola al 0.45.0");
    expect(html).toContain("Intentarlo otra vez");
    expect(html).not.toContain("Actualizar a la 0.46.0");
    expect(html).toMatch(new RegExp(`/sistema/errores\\?estacion=${estacion.id}&amp;desde=\\d{4}-\\d\\d-\\d\\d&amp;hasta=\\d{4}-\\d\\d-\\d\\d`));

    writeFileSync(path.join(carpeta, "setops-firmware-0.46.1.bin"), imagen("0.46.1"));
    const siguiente = await pintar("0.45.0");
    expect(siguiente).toContain("Hay una versión nueva: 0.46.1");
    expect(siguiente).not.toContain("falló en esta caja");
  });
});
