// Encender una luz mientras la cámara hace la foto (src/lib/foto-con-luz.ts), contra el simulador.

import { mkdtempSync, rmSync } from "node:fs";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";
import type { DatabaseSync } from "node:sqlite";
import sharp from "sharp";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { FotoCamara } from "@/lib/camara";
import { CamaraInvalida, configCamara, guardarCamara } from "@/lib/camara";
import { hacerCapturas, olvidarFallo } from "@/lib/capturas";
import { abrirBaseDeDatos } from "@/lib/db";
import { buscarEstacion, guardarClaveOta, guardarEstacion, type Estacion } from "@/lib/estaciones";
import { listarEventos } from "@/lib/eventos";
import { DURACION_LUZ_FOTO_S, conLuzDeFoto, fotoDeEstacionConLuz } from "@/lib/foto-con-luz";
import { recolector } from "@/lib/recolector";
import { arrancarSimulador, type SimuladorEnMarcha } from "../simulador/estacion-simulada";

const compartida = vi.hoisted(() => ({ db: null as DatabaseSync | null }));
vi.mock("@/lib/db", async (original) => ({ ...(await original<typeof import("@/lib/db")>()), db: () => compartida.db! }));
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));

const CLAVE = "clave-de-actualizacion";
const LUZ = { id: "luz_fria", brillo_pct: 70 };
const HORA = Math.floor(Date.UTC(2026, 11, 10, 10) / 1000);

let jpeg: Uint8Array;
let camara: Server;
let url: string;
let alPedir: () => void = () => {};
beforeAll(async () => {
  jpeg = new Uint8Array(await sharp({ create: { width: 32, height: 18, channels: 3, background: "#336699" } }).jpeg().toBuffer());
  camara = createServer((_, r) => {
    alPedir();
    r.end(jpeg);
  });
  await new Promise<void>((listo) => camara.listen(0, "127.0.0.1", listo));
  url = `http://127.0.0.1:${(camara.address() as AddressInfo).port}/foto`;
});
afterAll(() => {
  camara.closeAllConnections();
  camara.close();
});

let db: DatabaseSync;
let sim: SimuladorEnMarcha;
let caja: Estacion;
let carpeta: string;
const luz = () => sim.estacion.lucesAMano().luz_fria;
const eventos = (tipo: string) => listarEventos(caja.id, {}, db).eventos.filter((e) => e.tipo === tipo);
const configurar = (l: typeof LUZ | null) => guardarCamara(caja.id, { url, periodo_min: 60, desde_min: 0, hasta_min: null, luz: l }, db);
const conLuz = <T,>(hacer: () => Promise<T>) => conLuzDeFoto(caja.id, LUZ, hacer, { db, espera_ms: 0 });
const foto = (): FotoCamara => ({ mime: "image/jpeg", ancho: 32, alto: 18, datos: jpeg });
const capturar = (hora: number, pedir: () => Promise<FotoCamara>) =>
  hacerCapturas({ db, carpeta, zona: "Europe/Madrid", ahora_s: HORA + hora * 3600, pedir, libre: () => 1e12, luz: { espera_ms: 0 } });

beforeEach(async () => {
  db = compartida.db = abrirBaseDeDatos(":memory:");
  carpeta = mkdtempSync(path.join(tmpdir(), "setops-foto-luz-"));
  sim = await arrancarSimulador({
    nombre: "caja1",
    host: "127.0.0.1",
    reloj: false,
    claveOta: CLAVE,
    salidasExtra: [
      { id: "luz_fria", funcion: "luz", pin: 13, conmutador: "mosfet", pidePwm: true },
      { id: "luz_roja", funcion: "luz", pin: 16 },
    ],
  });
  caja = guardarEstacion(sim.estacion.info(), `127.0.0.1:${sim.puerto}`, "manual", db).estacion;
  guardarClaveOta(caja.id, CLAVE, db);
  db.prepare("INSERT INTO cultivos (id, estacion_id, nombre, especie, inicio) VALUES (1, ?, 'uno', 'girgola', ?)").run(caja.id, HORA - 86_400);
  db.prepare("INSERT INTO estancias (cultivo_id, estacion_id, desde) VALUES (1, ?, ?)").run(caja.id, HORA - 86_400);
  configurar(LUZ);
  olvidarFallo(caja.id);
  alPedir = () => {};
});
afterEach(async () => {
  await sim.parar();
  db.close();
  rmSync(carpeta, { recursive: true, force: true });
});

describe("luz para la foto", () => {
  it("de fábrica no enciende nada", async () => {
    guardarCamara(caja.id, { url, periodo_min: 60, desde_min: 0, hasta_min: null }, db);
    expect(configCamara(caja.id, db)!.luz).toBeNull();
    const cambiar = vi.spyOn(sim.estacion, "cambiarLuces");
    expect(await capturar(0, async () => foto())).toBe(1);
    expect(await fotoDeEstacionConLuz(caja.id, { db })).toMatchObject({ ancho: 32 });
    expect(cambiar).not.toHaveBeenCalled();
  });

  it("está encendida durante la captura automática y la hecha a mano, y vuelve a su horario sin dejar eventos", async () => {
    let durante = luz();
    expect(await capturar(0, async () => ((durante = luz()), foto()))).toBe(1);
    expect(durante).toEqual({ modo: "encendido", restante_s: DURACION_LUZ_FOTO_S, brillo_pct: 70 });
    expect(luz().modo).toBe("auto");
    alPedir = () => (durante = luz());
    durante = luz();
    expect(await fotoDeEstacionConLuz(caja.id, { db, espera_ms: 0 })).toMatchObject({ ancho: 32 });
    expect(durante.modo).toBe("encendido");
    expect(luz().modo).toBe("auto");
    expect([...eventos("manual"), ...eventos("foto_sin_luz")]).toEqual([]);
  });

  it("vuelve a su horario también si la cámara falla, y los reintentos no la encienden", async () => {
    const cambiar = vi.spyOn(sim.estacion, "cambiarLuces");
    const falla = () => Promise.reject(new Error("no va"));
    expect(await capturar(0, falla)).toBe(0);
    expect(luz().modo).toBe("auto");
    expect(cambiar).toHaveBeenCalledTimes(2);
    expect(await capturar(0, falla)).toBe(0);
    expect(cambiar).toHaveBeenCalledTimes(2);
    let durante = luz();
    expect(await capturar(0, async () => ((durante = luz()), foto()))).toBe(1);
    expect(durante.modo).toBe("encendido");
  });

  it.each(["encendido", "apagado"] as const)("si ya estaba a mano (%s) no se toca", async (modo) => {
    sim.estacion.cambiarLuces({ luz_fria: { modo, duracion_s: 900 } });
    guardarClaveOta(caja.id, null, db);
    const antes = luz();
    const cambiar = vi.spyOn(sim.estacion, "cambiarLuces");
    expect(await conLuz(async () => luz())).toEqual(antes);
    expect(luz()).toEqual(antes);
    expect(cambiar).not.toHaveBeenCalled();
    expect(eventos("foto_sin_luz")).toEqual([]);
  });

  it("si alguien la pone a mano durante la foto, se queda como la ha puesto", async () => {
    await conLuz(async () => sim.estacion.cambiarLuces({ luz_fria: { modo: "encendido", duracion_s: 900, brillo_pct: 70 } }));
    expect(luz()).toMatchObject({ modo: "encendido", restante_s: 900 });
  });

  it.each([
    ["falta la contraseña", () => void guardarClaveOta(caja.id, null, db), "no recuerda la contraseña"],
    ["la placa la rechaza", () => void guardarClaveOta(caja.id, "otra-clave-distinta", db), "no ha aceptado la contraseña"],
    ["la placa no responde", () => sim.parar(), ""],
  ])("si %s, la foto se hace igual y se avisa una sola vez", async (_, romper, porque) => {
    await romper();
    for (let h = 0; h < 3; h++) expect(await capturar(h, async () => foto())).toBe(1);
    expect(luz().modo).toBe("auto");
    expect(eventos("foto_sin_luz")).toHaveLength(1);
    expect(eventos("foto_sin_luz")[0].mensaje).toContain(porque);
    expect(eventos("foto_sin_luz")[0].mensaje).not.toContain("otra-clave-distinta");
    expect(configCamara(caja.id, db)!.luz_fallo).toContain(porque);
  });

  it("al volver a funcionar olvida el fallo, y uno nuevo se avisa otra vez", async () => {
    guardarClaveOta(caja.id, null, db);
    await conLuz(async () => {});
    guardarClaveOta(caja.id, CLAVE, db);
    await conLuz(async () => {});
    expect(configCamara(caja.id, db)!.luz_fallo).toBeNull();
    guardarClaveOta(caja.id, null, db);
    await conLuz(async () => {});
    expect(eventos("foto_sin_luz")).toHaveLength(2);
  });

  it("si la web se corta a mitad, la placa la devuelve sola en menos de un minuto", async () => {
    let encendida = () => {};
    const yaEncendida = new Promise<void>((ok) => (encendida = ok));
    // No acaba mientras se mira: es como si la web hubiera muerto con la luz encendida.
    let soltar = () => {};
    const aMedias = conLuz(() => (encendida(), new Promise<void>((ok) => (soltar = ok))));
    await yaEncendida;
    expect(luz().modo).toBe("encendido");
    for (let s = 0; s < 59; s++) sim.estacion.paso(1);
    expect(luz().modo).toBe("auto");
    soltar();
    await aMedias;
  });

  it("varias a la vez en la misma caja van de una en una, todas con luz", async () => {
    let dentro = 0;
    const una = () =>
      conLuz(async () => {
        dentro++;
        const visto = { modo: luz().modo, dentro };
        await new Promise((ok) => setTimeout(ok, 20));
        dentro--;
        return visto;
      });
    expect(await Promise.all([una(), una(), una()])).toEqual(Array(3).fill({ modo: "encendido", dentro: 1 }));
    expect(luz().modo).toBe("auto");
  });
});

describe("guardar la luz", () => {
  it("el formulario admite solo las de la caja; sin el campo se queda la que había, y sin cámara se quita", async () => {
    const { guardarCamaraDeEstacion } = await import("@/app/acciones-camara");
    await recolector().sondearDeNuevo(buscarEstacion(caja.id, db)!);
    const enviar = (campos: Record<string, string>) => {
      const f = new FormData();
      for (const [k, v] of Object.entries({ estacion_id: String(caja.id), url, periodo: "60", desde: "08:00", hasta: "20:00", ...campos })) f.set(k, v);
      return guardarCamaraDeEstacion(null, f);
    };
    const guardada = () => configCamara(caja.id, db)!.luz;
    expect((await enviar({ luz: "luz_roja", luz_brillo_pct: "40" })).ok).toBe(true);
    expect(guardada()).toEqual({ id: "luz_roja", brillo_pct: 40 });
    expect((await enviar({ luz: "calentador" })).errores).toMatchObject([{ campo: "luz" }]);
    expect((await enviar({ luz: "luz_roja", luz_brillo_pct: "0" })).errores).toMatchObject([{ campo: "luz_brillo_pct" }]);
    expect((await enviar({})).ok).toBe(true);
    expect(guardada()).toEqual({ id: "luz_roja", brillo_pct: 40 });
    await enviar({ luz: "" });
    expect(guardada()).toBeNull();
    expect(() => guardarCamara(caja.id, { url, periodo_min: 60, desde_min: 0, hasta_min: null, luz: { id: "Luz rara", brillo_pct: 50 } }, db)).toThrow(CamaraInvalida);
    configurar(LUZ);
    await enviar({ url: "", luz: "luz_fria" });
    expect(guardada()).toBeNull();
  });
});
