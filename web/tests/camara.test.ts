// La cámara de una estación: su dirección, sus horas de captura, las fotos automáticas y los
// timelapses (src/lib/camara*.ts, capturas*.ts y timelapse.ts).

import { createServer, type Server } from "node:http";
import { existsSync, mkdtempSync, readFileSync, rmSync, utimesSync } from "node:fs";
import { spawnSync } from "node:child_process";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";
import sharp from "sharp";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { CamaraInvalida, configCamara, guardarCamara, leerUrlCamara, pedirFoto, type FotoCamara } from "@/lib/camara";
import { capturaPendiente, fotosAlDia, leerHora, proximaCaptura, tocaEnMinuto } from "@/lib/camara-horario";
import { hacerCapturas, limpiarArchivos, rutaCaptura, ultimoFallo } from "@/lib/capturas";
import { capturasDeCultivo, encolarTimelapse } from "@/lib/capturas-cultivo";
import { cerrarCultivo, eliminarCultivo } from "@/lib/cultivos";
import { abrirBaseDeDatos } from "@/lib/db";
import { buscarEstacion } from "@/lib/estaciones";
import { ajustarAlDiario, fotografiarCultivo } from "@/lib/foto-camara";
import { fotosDeCultivo } from "@/lib/fotos";
import { MAX_BYTES_FOTO } from "@/lib/fotos-formato";
import { respondeCon401 } from "@/lib/sesion";
import { leerRango } from "@/lib/servir-archivo";
import { armarPendiente, medidasVideo, rutaTimelapse, timelapsesDeCultivo } from "@/lib/timelapse";

const ZONA = "Europe/Madrid";
const MIN = 60;
/** 2026-12-10 00:00 en Madrid. */
const DIA = Date.UTC(2026, 11, 9, 23) / 1000;

let jpeg: Uint8Array;
beforeAll(async () => {
  jpeg = new Uint8Array(await sharp({ create: { width: 320, height: 180, channels: 3, background: "#336699" } }).jpeg().toBuffer());
});

describe("dirección de la cámara", () => {
  it("admite http y https, y vacía es sin cámara", () => {
    expect(leerUrlCamara(" http://192.168.1.50:8095/snapshot ")).toBe("http://192.168.1.50:8095/snapshot");
    expect(leerUrlCamara("https://camara.local/foto.jpg?canal=1#x")).toBe("https://camara.local/foto.jpg?canal=1");
    expect(leerUrlCamara("  ")).toBeNull();
  });
  it("rechaza lo que no se puede pedir y las que llevan contraseña", () => {
    for (const mala of ["192.168.1.50/foto", "rtsp://192.168.1.50/1", "file:///etc/passwd", "http://yo:clave@192.168.1.50/"]) {
      expect(() => leerUrlCamara(mala), mala).toThrow(CamaraInvalida);
    }
  });
});

describe("horario", () => {
  it("cuenta desde la primera hora, hasta la última incluida", () => {
    const h = { periodo_min: 120, desde_min: leerHora("08:30")!, hasta_min: leerHora("20:30")! };
    expect(tocaEnMinuto(h, leerHora("08:30")!)).toBe(true);
    expect(tocaEnMinuto(h, leerHora("20:30")!)).toBe(true);
    expect(tocaEnMinuto(h, leerHora("22:30")!)).toBe(false);
    expect(tocaEnMinuto(h, leerHora("09:30")!)).toBe(false);
    expect(fotosAlDia(h)).toBe(7);
  });
  it("sin última hora va todo el día, y la franja puede pasar de medianoche", () => {
    expect(fotosAlDia({ periodo_min: 60, desde_min: 30, hasta_min: null })).toBe(24);
    expect(fotosAlDia({ periodo_min: 1440, desde_min: 720, hasta_min: null })).toBe(1);
    const noche = { periodo_min: 60, desde_min: leerHora("22:00")!, hasta_min: leerHora("02:00")! };
    expect(tocaEnMinuto(noche, 60)).toBe(true);
    expect(tocaEnMinuto(noche, leerHora("03:00")!)).toBe(false);
  });
  it("la pendiente tiene margen para reintentar, y la próxima es la siguiente", () => {
    const h = { periodo_min: 1440, desde_min: 720, hasta_min: null };
    const doce = DIA + 720 * MIN;
    expect(capturaPendiente(h, doce - 1, ZONA)).toBeNull();
    expect(capturaPendiente(h, doce + 25, ZONA)).toBe(doce);
    expect(capturaPendiente(h, doce + 9 * MIN, ZONA)).toBe(doce);
    expect(capturaPendiente(h, doce + 11 * MIN, ZONA)).toBeNull();
    expect(proximaCaptura(h, doce + 5, ZONA)).toBe(doce + 1440 * MIN);
  });
  it("las horas que no lo son", () => {
    for (const mala of ["", "24:00", "8", "12:60"]) expect(leerHora(mala), mala).toBeNull();
  });
});

describe("pedir la foto", () => {
  let servidor: Server;
  let base: string;
  beforeAll(async () => {
    servidor = createServer((p, r) => {
      if (p.url === "/foto") return void r.end(jpeg);
      if (p.url === "/html") return void r.end("<html>");
      if (p.url === "/mudo") return;
      r.statusCode = p.url === "/salto" ? 302 : 503;
      if (p.url === "/salto") r.setHeader("Location", "/foto");
      r.end();
    });
    await new Promise<void>((listo) => servidor.listen(0, "127.0.0.1", listo));
    base = `http://127.0.0.1:${(servidor.address() as AddressInfo).port}`;
  });
  afterAll(() => {
    servidor.closeAllConnections();
    servidor.close();
  });
  it("devuelve la imagen con sus medidas", async () => {
    expect(await pedirFoto(`${base}/foto`)).toMatchObject({ mime: "image/jpeg", ancho: 320, alto: 180 });
  });
  it("lo que no es una foto da un motivo que se puede enseñar", async () => {
    await expect(pedirFoto(`${base}/html`)).rejects.toThrow("no es una foto");
    await expect(pedirFoto(`${base}/error`)).rejects.toThrow("error 503");
    await expect(pedirFoto(`${base}/salto`)).rejects.toThrow("no responde");
    await expect(pedirFoto(`${base}/mudo`, fetch, 100)).rejects.toThrow("no ha acabado");
  });
});

describe("fotos automáticas y timelapse", () => {
  let carpeta: string;
  let db: ReturnType<typeof abrirBaseDeDatos>;
  const pedir = async (): Promise<FotoCamara> => ({ mime: "image/jpeg", ancho: 320, alto: 180, datos: jpeg });
  const capturar = (ahora_s: number, extra: object = {}) =>
    hacerCapturas({ db, carpeta, zona: ZONA, ahora_s, pedir, libre: () => 1e12, ...extra });

  beforeEach(() => {
    carpeta = mkdtempSync(path.join(tmpdir(), "setops-camara-"));
    db = abrirBaseDeDatos(":memory:");
    db.exec(`INSERT INTO estaciones (id, mac, nombre, direccion, origen, creada_en, actualizada_en) VALUES (1, 'AA:BB:CC:DD:EE:FF', 'caja1', '10.0.0.1', 'manual', '', '');
             INSERT INTO cultivos (id, estacion_id, nombre, especie, inicio) VALUES (1, 1, 'uno', 'girgola', ${DIA});
             INSERT INTO estancias (cultivo_id, estacion_id, desde) VALUES (1, 1, ${DIA});`);
    guardarCamara(1, { url: "http://camara/foto", periodo_min: 60, desde_min: 0, hasta_min: null }, db);
    return () => {
      db.close();
      rmSync(carpeta, { recursive: true, force: true });
    };
  });

  it("la dirección no sale en la estación, solo que la tiene", () => {
    const e = buscarEstacion(1, db)!;
    expect(e.tiene_camara).toBe(true);
    expect(JSON.stringify(e)).not.toContain("http://camara");
    guardarCamara(1, { url: null, periodo_min: 60, desde_min: 0, hasta_min: null }, db);
    expect(buscarEstacion(1, db)!.tiene_camara).toBe(false);
    expect(configCamara(1, db)!.horario).toBeNull();
  });

  it("hace cada foto una vez, a su hora, y solo con un cultivo en la caja", async () => {
    expect(await capturar(DIA + 30 * MIN)).toBe(0);
    expect(await capturar(DIA + 60 * MIN + 5)).toBe(1);
    expect(await capturar(DIA + 60 * MIN + 25)).toBe(0);
    expect(capturasDeCultivo(1, db)).toMatchObject([{ ts: DIA + 60 * MIN, ancho: 320, alto: 180, bytes: jpeg.length }]);
    expect(readFileSync(rutaCaptura(1, DIA + 60 * MIN, carpeta)).length).toBe(jpeg.length);
    cerrarCultivo(1, DIA + 90 * MIN, db);
    expect(await capturar(DIA + 120 * MIN)).toBe(0);
  });

  it("si la cámara falla lo apunta y reintenta; con el disco lleno no guarda", async () => {
    const t = DIA + 60 * MIN;
    expect(await capturar(t, { pedir: () => Promise.reject(new Error("no va")) })).toBe(0);
    expect(ultimoFallo(1)).toEqual({ ts: t, error: "no va" });
    expect(await capturar(t + 20, { libre: () => 1000 })).toBe(0);
    expect(ultimoFallo(1)?.error).toContain("1 GB");
    expect(await capturar(t + 40)).toBe(1);
    expect(ultimoFallo(1)).toBeNull();
  });

  it("al borrar un cultivo se olvidan sus fotos, menos las del que compartía la caja, y luego sus archivos", async () => {
    await capturar(DIA + 60 * MIN);
    await capturar(DIA + 120 * MIN);
    db.exec(`INSERT INTO cultivos (id, estacion_id, nombre, especie, inicio) VALUES (2, 1, 'dos', 'girgola', ${DIA + 90 * MIN});
             INSERT INTO estancias (cultivo_id, estacion_id, desde) VALUES (2, 1, ${DIA + 90 * MIN});`);
    eliminarCultivo(1, db);
    expect(db.prepare("SELECT ts FROM capturas").all().map((f) => f.ts)).toEqual([DIA + 120 * MIN]);
    // Un archivo recién escrito se respeta: puede estar esperando su fila.
    expect(limpiarArchivos({ db, carpeta })).toEqual([]);
    for (const h of [60, 120]) utimesSync(rutaCaptura(1, DIA + h * MIN, carpeta), 1, 1);
    expect(limpiarArchivos({ db, carpeta })).toEqual([`${DIA + 60 * MIN}.jpg`]);
    expect(existsSync(rutaCaptura(1, DIA + 120 * MIN, carpeta))).toBe(true);
  });

  it("al cerrar el cultivo con fotos bastantes, su timelapse queda pedido", async () => {
    for (let h = 1; h <= 10; h++) await capturar(DIA + h * 60 * MIN);
    cerrarCultivo(1, DIA + 11 * 60 * MIN, db);
    expect(timelapsesDeCultivo(1, db)).toMatchObject([{ estado: "pendiente", fps: 15, alto: 1080 }]);
  });

  it("sin ffmpeg, o con pocas fotos, el vídeo dice por qué no sale", async () => {
    encolarTimelapse(1, { fps: 10, alto: 720 }, db);
    await armarPendiente({ db, carpeta });
    expect(timelapsesDeCultivo(1, db)[0]).toMatchObject({ estado: "error", error: "Hacen falta al menos 10 fotos." });
    for (let h = 1; h <= 10; h++) await capturar(DIA + h * 60 * MIN);
    encolarTimelapse(1, { fps: 10, alto: 720 }, db);
    await armarPendiente({ db, carpeta, ejecutable: "ffmpeg-que-no-existe" });
    expect(timelapsesDeCultivo(1, db)[0]).toMatchObject({ estado: "error" });
    expect(timelapsesDeCultivo(1, db)[0].error).toContain("Falta ffmpeg");
  });

  // La máquina de la CI puede no tener ffmpeg; la imagen de Docker sí lo lleva.
  it.skipIf(spawnSync("ffmpeg", ["-version"]).status !== 0)("arma el vídeo, saltándose la foto que falte", async () => {
    for (let h = 1; h <= 12; h++) await capturar(DIA + h * 60 * MIN);
    rmSync(rutaCaptura(1, DIA + 3 * 60 * MIN, carpeta));
    const id = encolarTimelapse(1, { fps: 5, alto: 1080 }, db);
    await armarPendiente({ db, carpeta });
    const [t] = timelapsesDeCultivo(1, db);
    expect(t).toMatchObject({ estado: "listo", fotos: 11, error: null });
    const video = readFileSync(rutaTimelapse(id, carpeta));
    expect(video.length).toBe(t.bytes);
    expect(video.subarray(4, 8).toString()).toBe("ftyp");
  });

  it("no amplía la foto y da medidas pares", () => {
    expect(medidasVideo({ ancho: 3840, alto: 2160 }, 1080)).toEqual({ ancho: 1920, alto: 1080 });
    expect(medidasVideo({ ancho: 4000, alto: 3000 }, 1080)).toEqual({ ancho: 1440, alto: 1080 });
    expect(medidasVideo({ ancho: 641, alto: 361 }, 2160)).toEqual({ ancho: 642, alto: 362 });
  });
});

describe("hacer una foto ahora", () => {
  const db = abrirBaseDeDatos(":memory:");
  afterAll(() => db.close());
  it("la guarda en el diario del cultivo en curso; cerrado o sin cámara, no", async () => {
    db.exec(`INSERT INTO estaciones (id, mac, nombre, direccion, origen, creada_en, actualizada_en) VALUES (1, 'AA:BB:CC:DD:EE:FF', 'caja1', '10.0.0.1', 'manual', '', '');
             INSERT INTO cultivos (id, estacion_id, nombre, especie, inicio) VALUES (1, 1, 'uno', 'girgola', ${DIA});
             INSERT INTO estancias (cultivo_id, estacion_id, desde) VALUES (1, 1, ${DIA});`);
    await expect(fotografiarCultivo(1, db)).rejects.toThrow("no tiene cámara");
    const pedir = async (): Promise<FotoCamara> => ({ mime: "image/jpeg", ancho: 320, alto: 180, datos: jpeg });
    expect(await fotografiarCultivo(1, db, pedir)).toMatchObject({ cultivo_id: 1, tipo: "nota", estacion_id: 1 });
    expect([...fotosDeCultivo(1, db).values()].flat()).toMatchObject([{ ancho: 320, alto: 180 }]);
    // No es del timelapse.
    expect(capturasDeCultivo(1, db)).toEqual([]);
    cerrarCultivo(1, undefined, db);
    await expect(fotografiarCultivo(1, db, pedir)).rejects.toThrow("cerrado");
  });
  it("si pesa más de lo que admite el diario, la reduce", async () => {
    const ruido = new Uint8Array(await sharp({ create: { width: 3000, height: 2000, channels: 3, background: "#000", noise: { type: "gaussian", mean: 128, sigma: 60 } } }).jpeg({ quality: 95 }).toBuffer());
    expect(ruido.length).toBeGreaterThan(MAX_BYTES_FOTO);
    expect((await ajustarAlDiario(ruido)).length).toBeLessThanOrEqual(MAX_BYTES_FOTO);
    expect(await ajustarAlDiario(jpeg)).toBe(jpeg);
  });
});

describe("servir", () => {
  it("lee el trozo que pide el reproductor", () => {
    expect(leerRango(null, 100)).toBeNull();
    expect(leerRango("bytes=0-", 100)).toEqual({ desde: 0, hasta: 99 });
    expect(leerRango("bytes=10-500", 100)).toEqual({ desde: 10, hasta: 99 });
    expect(leerRango("bytes=-20", 100)).toEqual({ desde: 80, hasta: 99 });
    expect(leerRango("bytes=100-", 100)).toBe("no-vale");
  });
  it("sin sesión, las imágenes y los vídeos dan 401 y no la página de entrar", () => {
    for (const r of ["/estaciones/2/camara", "/cultivos/capturas/5", "/cultivos/timelapses/1"]) expect(respondeCon401(r, "GET"), r).toBe(true);
    expect(respondeCon401("/estaciones/2", "GET")).toBe(false);
  });
});
