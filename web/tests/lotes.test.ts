// Acciones sobre varias cajas a la vez (src/lib/lotes.ts) contra el simulador: aplicar un perfil,
// poner y quitar la pausa y el firmware escalonado, con una caja que falla en medio del lote.
// Y lo que no hay: ni modo manual ni prueba de salidas por lotes (AGENTS.md).

import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import type { DatabaseSync } from "node:sqlite";
import { renderToStaticMarkup } from "react-dom/server";
import { createElement } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ResultadoLote } from "@/app/componentes/resultado-lote";
import { ACCIONES_LOTE, hrefLote, leerCajas } from "@/lib/acciones-lote";
import { abrirBaseDeDatos } from "@/lib/db";
import { buscarEstacion, claveOtaDe, guardarClaveOta, guardarEstacion, listarEstaciones, ponerOtaAuto } from "@/lib/estaciones";
import { listarEventos } from "@/lib/eventos";
import { ActualizadorAutomatico, firmwareDisponible } from "@/lib/firmware-disponible";
import { actualizarTodas, avisarDeFirmware, descartarAvisoFirmware, firmwareParaTodas, textoActualizarTodas } from "@/lib/actualizar-todas";
import { guardarAjuste } from "@/lib/version-disponible";
import { despliegueEnMarcha, lanzarLote, pararLote, preverLote, type Lote, type OpcionesLote, type OrdenLote } from "@/lib/lotes";
import { buscarPerfil } from "@/lib/perfiles";
import { arrancarSimulador, type SimuladorEnMarcha } from "../simulador/estacion-simulada";

const compartida = vi.hoisted(() => ({ db: null as DatabaseSync | null }));
vi.mock("@/lib/db", async (original) => ({
  ...(await original<typeof import("@/lib/db")>()),
  db: () => compartida.db!,
}));

const CLAVE = "clave-de-prueba-9f3a";
const NUEVA = "9.9.9";
const RAPIDO: OpcionesLote = {
  actualizacion: { esperaCuerpoMs: 50, intervaloVueltaMs: 25, esperaVueltaMs: 5_000 },
  esperaConfirmacionMs: 5_000,
  intervaloConfirmacionMs: 25,
};

/** Imagen de ESP32 de juguete con su versión, como la que acepta el simulador. */
function imagen(version: string): Uint8Array {
  const b = new Uint8Array(4096);
  b[0] = 0xe9;
  b[1] = 1;
  new DataView(b.buffer).setUint32(32, 0xabcd5432, true);
  b.set(new TextEncoder().encode(version), 48);
  return b;
}

let sims: SimuladorEnMarcha[] = [];
let carpeta: string;
let db: DatabaseSync;
let confirmar: ReturnType<typeof setInterval> | null = null;

/** Tres cajas; la segunda, la que se estropea en los tests. */
beforeEach(async () => {
  carpeta = mkdtempSync(path.join(tmpdir(), "setops-lotes-"));
  db = abrirBaseDeDatos(":memory:");
  compartida.db = db;
  (globalThis as { __setopsRecolector?: unknown }).__setopsRecolector = undefined;
  (globalThis as { __setopsLotes?: unknown }).__setopsLotes = undefined;
  sims = await Promise.all(
    ["caja1", "caja2", "caja3"].map((nombre) =>
      arrancarSimulador({ nombre, host: "127.0.0.1", reloj: false, claveOta: CLAVE, reinicioOtaMs: 20, arranqueOtaMs: 60 }),
    ),
  );
  for (const s of sims) guardarEstacion(s.estacion.info(), `127.0.0.1:${s.puerto}`, "manual", db);
});

afterEach(async () => {
  if (confirmar) clearInterval(confirmar);
  confirmar = null;
  vi.unstubAllEnvs();
  await Promise.all(sims.map((s) => s.parar().catch(() => {})));
  db.close();
  rmSync(carpeta, { recursive: true, force: true });
});

const cajas = () => listarEstaciones(db);
const idDe = (nombre: string) => cajas().find((e) => e.nombre === nombre)!.id;
const estados = (l: Lote) => Object.fromEntries(l.pasos.map((p) => [p.nombre, p.estado]));
const tipos = (nombre: string) => listarEventos(idDe(nombre), {}, db).eventos.map((e) => e.tipo);

async function hacer(orden: OrdenLote, o: OpcionesLote = {}, ids = cajas().map((e) => e.id)): Promise<Lote> {
  const r = lanzarLote(orden, ids.map((id) => buscarEstacion(id, db)!), o)!;
  await r.fin;
  expect(r.lote.terminado).toBe(true);
  return r.lote;
}

const shiitake = (): OrdenLote => ({ accion: "perfil", perfil: buscarPerfil("predefinido:shiitake", db)! });

describe("aplicar un perfil", () => {
  it("la vista previa dice qué cambia en cada caja y no escribe nada", async () => {
    const antes = sims.map((s) => JSON.stringify(s.estacion.consignas));
    const prevision = await preverLote(shiitake(), cajas());
    expect(prevision.map((p) => p.omitida)).toEqual([null, null, null]);
    expect(prevision[0].cambios).toContain("HR objetivo: 90 → 87 %");
    expect(sims.map((s) => JSON.stringify(s.estacion.consignas))).toEqual(antes);
  });

  it("una caja que no responde no detiene a las demás, y se reintenta sola", async () => {
    const { puerto } = sims[1];
    await sims[1].parar();
    const lote = await hacer(shiitake());
    expect(estados(lote)).toEqual({ caja1: "hecho", caja2: "fallo", caja3: "hecho" });
    expect(sims[0].estacion.consignas.humedad.objetivo_pct).toBe(87);
    expect(sims[2].estacion.consignas.humedad.objetivo_pct).toBe(87);
    // En el registro de cada caja, como a mano; en la que falló, nada.
    expect(tipos("caja1")).toContain("consignas");
    expect(tipos("caja2")).not.toContain("consignas");
    // Los tiempos máximos son de cada caja: un perfil no los toca.
    expect(sims[0].estacion.consignas.tiempos_maximos).toEqual(sims[1].estacion.consignas.tiempos_maximos);

    const html = renderToStaticMarkup(createElement(ResultadoLote, { lote }));
    expect(html).toContain(`href="${hrefLote("perfil", [idDe("caja2")]).replaceAll("&", "&amp;")}"`);

    sims[1] = await arrancarSimulador({ nombre: "caja2", host: "127.0.0.1", puerto, reloj: false, claveOta: CLAVE });
    const otra = await hacer(shiitake(), {}, lote.pasos.filter((p) => p.reintentar).map((p) => p.id));
    expect(estados(otra)).toEqual({ caja2: "hecho" });
    expect(sims[1].estacion.consignas.humedad.objetivo_pct).toBe(87);
  });

  it("el perfil que no vale para una caja la omite con su motivo", async () => {
    // Su ventilador no puede estar tanto encendido como pide la renovación del perfil.
    sims[1].estacion.consignas.tiempos_maximos.ventilador_s = 30;
    const prevision = await preverLote(shiitake(), cajas());
    expect(prevision[1].omitida).toMatch(/El perfil no vale para esta caja: .*ventilador/);
    const lote = await hacer(shiitake());
    expect(estados(lote)).toEqual({ caja1: "hecho", caja2: "omitida", caja3: "hecho" });
    expect(sims[1].estacion.consignas.humedad.objetivo_pct).toBe(90);
  });
});

describe("pausa de mantenimiento", () => {
  it("se pone y se quita en lote; la que no está en pausa se omite al quitarla", async () => {
    const puesta = await hacer({ accion: "pausar", minutos: 20 }, {}, [idDe("caja1"), idDe("caja2")]);
    expect(estados(puesta)).toEqual({ caja1: "hecho", caja2: "hecho" });
    expect(sims.map((s) => s.estacion.pausa().activa)).toEqual([true, true, false]);
    expect(sims[0].estacion.pausa().restante_s).toBe(1200);
    expect(tipos("caja1")).toContain("pausa");

    const quitada = await hacer({ accion: "reanudar" });
    expect(estados(quitada)).toEqual({ caja1: "hecho", caja2: "hecho", caja3: "omitida" });
    expect(sims.map((s) => s.estacion.pausa().activa)).toEqual([false, false, false]);
    expect(tipos("caja2")).toContain("pausa_fin");
  });
});

describe("firmware escalonado", () => {
  beforeEach(() => {
    vi.stubEnv("SETOPS_FIRMWARE_DIR", carpeta);
    writeFileSync(path.join(carpeta, `setops-firmware-${NUEVA}.bin`), imagen(NUEVA));
    for (const e of cajas()) guardarClaveOta(e.id, CLAVE, db);
  });
  /** El minuto de prueba de las que ya llevan el nuevo, en un momento. */
  const conMinutoDePrueba = () => {
    confirmar = setInterval(() => sims.forEach((s) => s.estacion.version === NUEVA && s.estacion.paso(60)), 50);
  };

  it("las demás esperan a que la primera pase su minuto de prueba", async () => {
    const { lote, fin } = lanzarLote({ accion: "firmware" }, cajas(), RAPIDO)!;
    await vi.waitFor(() => expect(sims[0].estacion.version).toBe(NUEVA), { timeout: 4000 });
    await new Promise((ok) => setTimeout(ok, 300));
    expect(estados(lote)).toEqual({ caja1: "en_curso", caja2: "pendiente", caja3: "pendiente" });
    // Mientras, ni otro despliegue ni la actualización automática se adelantan.
    expect(lanzarLote({ accion: "firmware" }, cajas(), RAPIDO)).toBeNull();
    ponerOtaAuto(idDe("caja3"), true, db);
    const automatico = new ActualizadorAutomatico({ db, disponible: () => firmwareDisponible(carpeta), retenido: () => despliegueEnMarcha() !== null });
    expect(await automatico.vuelta()).toBeNull();
    conMinutoDePrueba();
    await fin;
    expect(estados(lote)).toEqual({ caja1: "hecho", caja2: "hecho", caja3: "hecho" });
    expect(sims.map((s) => s.estacion.version)).toEqual([NUEVA, NUEVA, NUEVA]);
    expect(tipos("caja3")).toContain("firmware_web");
  });

  it("si la primera no lo da por bueno, las demás no se tocan", async () => {
    const lote = await hacer({ accion: "firmware" }, { ...RAPIDO, esperaConfirmacionMs: 200 });
    expect(estados(lote)).toEqual({ caja1: "fallo", caja2: "omitida", caja3: "omitida" });
    expect(lote.pasos[1]).toMatchObject({ reintentar: true, mensaje: expect.stringContaining("«caja1», la primera") });
    expect(sims[1].estacion.version).not.toBe(NUEVA);
  });

  it("si no arranca en la primera, las demás no se tocan, se dice por qué y no se le vuelve a ofrecer a esa", async () => {
    const antes = sims.map((s) => s.estacion.version);
    sims[0].estacion.firmwareNoArranca = "panico";
    const lote = await hacer({ accion: "firmware" }, RAPIDO);
    expect(estados(lote)).toEqual({ caja1: "fallo", caja2: "omitida", caja3: "omitida" });
    expect(lote.pasos[0]).toMatchObject({ reintentar: false, mensaje: expect.stringContaining(`El firmware ${NUEVA} no ha arrancado bien en «caja1» (se ha reiniciado por un error interno)`) });
    expect(lote.pasos[1]).toMatchObject({ reintentar: true, mensaje: expect.stringContaining("«caja1», la primera") });
    expect(sims.map((s) => s.estacion.version)).toEqual(antes);
    expect(sims.slice(1).map((s) => s.estacion.bytesOtaRecibidos)).toEqual([0, 0]);
    const html = renderToStaticMarkup(createElement(ResultadoLote, { lote }));
    expect(html).toContain(`/sistema/errores?estacion=${idDe("caja1")}&amp;`);
    expect(html).toContain("No se ha tocado");

    expect((await preverLote({ accion: "firmware" }, cajas())).map((p) => p.omitida)).toEqual([expect.stringContaining("falló en esta caja"), null, null]);
    expect(firmwareParaTodas()?.cajas.map((e) => e.nombre)).toEqual(["caja2", "caja3"]);
    // La siguiente versión sí se le ofrece.
    writeFileSync(path.join(carpeta, "setops-firmware-9.9.10.bin"), imagen("9.9.10"));
    expect(firmwareParaTodas()).toMatchObject({ version: "9.9.10", cajas: [{ nombre: "caja1" }, { nombre: "caja2" }, { nombre: "caja3" }] });
  });

  it("si la primera vuelve atrás en el minuto de prueba, tampoco se tocan las demás", async () => {
    const { lote, fin } = lanzarLote({ accion: "firmware" }, cajas(), RAPIDO)!;
    await vi.waitFor(() => expect(tipos("caja1")).toContain("firmware_web"), { timeout: 4000 });
    sims[0].estacion.volverAlAnterior("caida_tension");
    await fin;
    expect(estados(lote)).toEqual({ caja1: "fallo", caja2: "omitida", caja3: "omitida" });
    expect(lote.pasos[0].mensaje).toMatch(/ha fallado \(se ha reiniciado por una caída de tensión\) y la caja ha vuelto sola.*Revisa la alimentación/);
    expect(lote.pasos[0].reintentar).toBe(false);
    expect(firmwareParaTodas()?.cajas.map((e) => e.nombre)).toEqual(["caja2", "caja3"]);
  });

  it("la que falla sin llegar a recibir nada no detiene el lote", async () => {
    conMinutoDePrueba();
    guardarClaveOta(idDe("caja1"), "otra-clave-que-no-es", db);
    await sims[1].parar();
    const lote = await hacer({ accion: "firmware" }, RAPIDO);
    expect(estados(lote)).toEqual({ caja1: "fallo", caja2: "fallo", caja3: "hecho" });
    expect(lote.pasos[0].mensaje).toContain("La contraseña de actualización no es correcta");
  });

  it("cada caja con su contraseña: sin ella se omite, y la que vale se recuerda si se pide", async () => {
    conMinutoDePrueba();
    guardarClaveOta(idDe("caja1"), null, db);
    guardarClaveOta(idDe("caja2"), null, db);
    expect((await preverLote({ accion: "firmware" }, cajas())).map((p) => p.pideClave)).toEqual([true, true, false]);
    const lote = await hacer({ accion: "firmware", claves: new Map([[idDe("caja2"), { clave: CLAVE, recordar: true }]]) }, RAPIDO);
    expect(estados(lote)).toEqual({ caja1: "omitida", caja2: "hecho", caja3: "hecho" });
    expect(claveOtaDe(idDe("caja1"), db)).toBeNull();
    expect(claveOtaDe(idDe("caja2"), db)).toBe(CLAVE);
    expect(JSON.stringify(lote)).not.toContain(CLAVE);
  });

  it("no toca las que están en pausa ni las que ya lo tienen, y se puede parar", async () => {
    sims[0].estacion.pausar(600);
    const prevision = await preverLote({ accion: "firmware" }, cajas());
    expect(prevision[0].omitida).toContain("pausa de mantenimiento");
    conMinutoDePrueba();
    const { lote, fin } = lanzarLote({ accion: "firmware" }, cajas(), RAPIDO)!;
    await vi.waitFor(() => expect(estados(lote).caja2).toBe("en_curso"));
    expect(pararLote(lote.id)).toBe(true);
    await fin;
    expect(estados(lote)).toEqual({ caja1: "omitida", caja2: "hecho", caja3: "omitida" });
    expect((await preverLote({ accion: "firmware" }, cajas()))[1].omitida).toBe(`Ya tiene el ${NUEVA}.`);
  });
});

describe("lo que se ofrece por lotes", () => {
  it("ni el modo manual ni la prueba de salidas", () => {
    expect(ACCIONES_LOTE.map((a) => a.id)).toEqual(["perfil", "pausar", "reanudar", "firmware"]);
  });

  it("las cajas se leen de una lista o de casillas repetidas", () => {
    expect(leerCajas("1,2,2,x,-3")).toEqual([1, 2]);
    expect(leerCajas(["4", "5"])).toEqual([4, 5]);
    expect(leerCajas(undefined)).toEqual([]);
  });
});

describe("actualizar todas con un botón", () => {
  /** La última release publicada que recuerda la web. */
  const publicar = (version: string) =>
    guardarAjuste("version_disponible", JSON.stringify({ web: null, firmware: { version, url: "u", archivos: [], publicada: null }, comprobado_en: 1, error: null, etag: null }), db, 1);
  const bajar = async (version: string) => {
    writeFileSync(path.join(carpeta, `setops-firmware-${version}.bin`), imagen(version));
    return { ok: true, mensaje: "Descargado." };
  };
  beforeEach(() => {
    vi.stubEnv("SETOPS_FIRMWARE_DIR", carpeta);
    vi.stubEnv("SETOPS_BUSCAR_VERSIONES", "");
    confirmar = setInterval(() => sims.forEach((s) => s.estacion.version === NUEVA && s.estacion.paso(60)), 25);
  });

  it("baja el firmware publicado y lo pone en todas", async () => {
    for (const { id } of cajas()) guardarClaveOta(id, CLAVE, db);
    publicar(NUEVA);
    const nuevo = firmwareParaTodas()!;
    expect(nuevo).toMatchObject({ version: NUEVA, descargar: true });
    expect(textoActualizarTodas(nuevo)).toBe(`Actualizar las 3 cajas al ${NUEVA}`);
    const descargar = vi.fn(bajar);
    const r = await actualizarTodas({ descargar, lote: RAPIDO });
    if (r.tipo !== "lote") throw new Error(r.tipo);
    expect(avisarDeFirmware()).toBeNull();
    // Pulsar otra vez lleva al mismo, sin bajar ni empezar nada.
    expect(await actualizarTodas({ descargar })).toMatchObject({ tipo: "lote", lote: r.lote });
    await r.fin;
    expect(descargar).toHaveBeenCalledTimes(1);
    expect(sims.map((s) => s.estacion.version)).toEqual([NUEVA, NUEVA, NUEVA]);
    expect(firmwareParaTodas()).toBeNull();
    expect(await actualizarTodas({ descargar })).toMatchObject({ tipo: "nada", error: false });
  });

  it("si falta la contraseña de alguna, se piden antes de tocar ninguna", async () => {
    guardarClaveOta(idDe("caja1"), CLAVE, db);
    await bajar(NUEVA);
    expect(await actualizarTodas()).toEqual({ tipo: "claves", cajas: cajas().map((e) => e.id) });
    expect(despliegueEnMarcha()).toBeNull();
  });

  it("si no se puede bajar, no toca ninguna aunque haya otro anterior en la carpeta", async () => {
    for (const { id } of cajas()) guardarClaveOta(id, CLAVE, db);
    await bajar("9.9.8");
    publicar(NUEVA);
    const r = await actualizarTodas({ descargar: async () => ({ ok: false, mensaje: "Sin red." }) });
    expect(r).toEqual({ tipo: "nada", mensaje: "No se ha actualizado ninguna caja. Sin red.", error: true });
    expect(despliegueEnMarcha()).toBeNull();
  });

  it("no cuenta lo publicado con la búsqueda apagada, y el aviso cerrado vuelve con otro firmware", async () => {
    publicar(NUEVA);
    vi.stubEnv("SETOPS_BUSCAR_VERSIONES", "no");
    expect(firmwareParaTodas()).toBeNull();
    vi.stubEnv("SETOPS_BUSCAR_VERSIONES", "");
    expect(avisarDeFirmware()?.version).toBe(NUEVA);
    descartarAvisoFirmware(NUEVA);
    expect(avisarDeFirmware()).toBeNull();
    expect(firmwareParaTodas()?.version).toBe(NUEVA);
    publicar("9.9.10");
    expect(avisarDeFirmware()?.version).toBe("9.9.10");
    vi.stubEnv("SETOPS_FIRMWARE_DIR", "");
    expect(firmwareParaTodas()).toBeNull();
  });
});
