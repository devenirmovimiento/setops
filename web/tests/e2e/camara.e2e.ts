// La cámara de una caja de extremo a extremo, con una cámara de mentira (un servidor HTTP que da
// un JPEG): se conecta en Configuración, sale en «Ahora», y con diez fotos automáticas ya
// guardadas se crea el timelapse del cultivo, que se ve y se descarga. Sin Chromium se salta el
// recorrido del navegador; sin ffmpeg, el del vídeo.

import { spawnSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import path from "node:path";
import type { DatabaseSync } from "node:sqlite";
import { type Browser } from "playwright-core";
import sharp from "sharp";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { arrancarEntorno, type EntornoE2E } from "./entorno";
import { abrirNavegador } from "./navegador";

const navegador: Browser | null = await abrirNavegador(import.meta.url);
const conFfmpeg = spawnSync("ffmpeg", ["-version"]).status === 0;

let e: EntornoE2E;
let camara: Server;
let urlCamara = "";
let caja = 0;
let cultivo = 0;

/** La base del entorno está en una carpeta temporal: las fotos van a su lado, como en la web. */
function carpetaDe(db: DatabaseSync): string {
  const [{ file }] = db.prepare("PRAGMA database_list").all() as unknown as { file: string }[];
  return path.join(path.dirname(file), "camara");
}

beforeAll(async () => {
  const foto = async (i: number, lado: number) =>
    sharp({ create: { width: lado, height: (lado * 9) / 16, channels: 3, background: { r: 20 * i, g: 120, b: 80 } } }).jpeg().toBuffer();
  const actual = await foto(5, 3840);
  const pasadas = await Promise.all(Array.from({ length: 12 }, (_, i) => foto(i, 640)));
  camara = createServer((p, r) => (p.url === "/snapshot" ? r.end(actual) : r.writeHead(404).end()));
  await new Promise<void>((listo) => camara.listen(0, "127.0.0.1", listo));
  urlCamara = `http://127.0.0.1:${(camara.address() as AddressInfo).port}/snapshot`;
  const luces = [{ id: "luz_fria", funcion: "luz", pin: 13, conmutador: "mosfet", pidePwm: true }] as const;
  e = await arrancarEntorno([{ nombre: "caja2", salidasExtra: [...luces], claveOta: "clave-de-la-caja" }], (db) => {
    const ahora = Math.floor(Date.now() / 1000);
    const inicio = ahora - 86_400;
    caja = Number(
      db
        .prepare("INSERT INTO estaciones (mac, nombre, direccion, origen, creada_en) VALUES ('AA:BB:CC:DD:EE:42', 'caja1', '127.0.0.1:1', 'manual', ?)")
        .run(new Date(inicio * 1000).toISOString()).lastInsertRowid,
    );
    cultivo = Number(db.prepare("INSERT INTO cultivos (estacion_id, nombre, especie, inicio) VALUES (?, 'Bloque', 'girgola', ?)").run(caja, inicio).lastInsertRowid);
    db.prepare("INSERT INTO estancias (cultivo_id, estacion_id, desde) VALUES (?, ?, ?)").run(cultivo, caja, inicio);
    const carpeta = path.join(carpetaDe(db), String(caja));
    mkdirSync(carpeta, { recursive: true });
    pasadas.forEach((datos, i) => {
      const ts = inicio + (i + 1) * 3600;
      writeFileSync(path.join(carpeta, `${ts}.jpg`), datos);
      db.prepare("INSERT INTO capturas (estacion_id, ts, ancho, alto, bytes) VALUES (?, ?, 640, 360, ?)").run(caja, ts, datos.length);
    });
  });
});

afterAll(async () => {
  await navegador?.close();
  await e?.parar();
  camara?.closeAllConnections();
  camara?.close();
});

describe("cámara de una caja", () => {
  it("sin cámara no hay imagen que pedir ni sección en «Ahora»", async () => {
    expect((await e.pedir(`/estaciones/${caja}/camara`)).status).toBe(404);
    expect(await (await e.pedir(`/estaciones/${caja}`)).text()).not.toContain("data-vista-camara");
  });

  it.skipIf(!navegador)("se conecta en Configuración, dice cómo montar una y sale en «Ahora»", async () => {
    const p = await navegador!.newPage({ viewport: { width: 1280, height: 900 }, locale: "es-ES" });
    const errores: string[] = [];
    p.on("console", (m) => m.type() === "error" && errores.push(m.text()));
    await p.goto(`${e.url}/estaciones/${caja}/configuracion#conectar-camara`);
    const seccion = p.locator("#conectar-camara");
    await seccion.getByText("Cómo montar una cámara").click();
    await seccion.getByRole("link", { name: /Referencia › Construir/ }).waitFor();
    // Una dirección que no vale se dice en su campo y no se guarda.
    await seccion.getByLabel("Dirección de la foto").fill("rtsp://camara/1");
    await seccion.getByRole("button", { name: "Guardar la cámara" }).click();
    await seccion.getByText(/go2rtc/).first().waitFor();
    await seccion.getByLabel("Dirección de la foto").fill(urlCamara);
    await seccion.getByLabel("Fotos automáticas").selectOption("60");
    await seccion.getByLabel("Hora de la primera").fill("08:30");
    await seccion.getByRole("button", { name: "Guardar la cámara" }).click();
    await seccion.getByText("la cámara responde, a 3840 × 2160").waitFor();
    await seccion.getByText(/Próxima foto/).waitFor();
    if (process.env.SETOPS_E2E_CAPTURAS) await seccion.screenshot({ path: path.join(process.env.SETOPS_E2E_CAPTURAS, "configuracion.png") });
    await p.goto(`${e.url}/estaciones/${caja}`);
    const img = p.locator("#camara img");
    await img.waitFor();
    expect(await img.evaluate((i: HTMLImageElement) => i.decode().then(() => i.naturalWidth))).toBe(1600);
    if (process.env.SETOPS_E2E_CAPTURAS) await p.locator("#camara").screenshot({ path: path.join(process.env.SETOPS_E2E_CAPTURAS, "ahora.png") });
    // Al tocarla se amplía aquí mismo, a toda resolución, y no en otra pestaña.
    await img.click();
    const visor = p.locator("dialog[data-visor-imagen]");
    const grande = visor.getByRole("img");
    await expect.poll(() => grande.evaluate((i: HTMLImageElement) => i.naturalWidth)).toBe(3840);
    expect(p.context().pages()).toHaveLength(1);
    if (process.env.SETOPS_E2E_CAPTURAS) await p.screenshot({ path: path.join(process.env.SETOPS_E2E_CAPTURAS, "visor.png") });
    const ajustada = (await grande.boundingBox())!.width;
    expect(ajustada).toBeLessThanOrEqual(1280);
    await visor.getByRole("button", { name: "Tamaño real" }).click();
    expect((await grande.boundingBox())!.width).toBe(3840);
    await p.keyboard.press("Escape");
    await visor.waitFor({ state: "detached" });
    // Una foto ahora: queda en el diario del cultivo, tal como la da la cámara.
    await p.locator("#camara").getByRole("button", { name: "Hacer una foto ahora" }).click();
    await p.locator("#camara").getByText("Foto guardada en el diario del cultivo.").waitFor();
    if (process.env.SETOPS_E2E_CAPTURAS) await p.locator("#camara").screenshot({ path: path.join(process.env.SETOPS_E2E_CAPTURAS, "ahora.png") });
    await p.locator("#camara").getByRole("link", { name: "Ver las fotos del cultivo" }).click();
    await p.locator("#galeria [data-foto]").waitFor();
    expect(await p.locator("#galeria [data-foto]").count()).toBe(1);
    await p.getByRole("button", { name: "Hacer una foto con la cámara de la caja" }).click();
    await expect.poll(() => p.locator("#galeria [data-foto]").count()).toBe(2);
    if (process.env.SETOPS_E2E_CAPTURAS) await p.locator("#galeria").screenshot({ path: path.join(process.env.SETOPS_E2E_CAPTURAS, "galeria.png") });
    expect(errores).toEqual([]);
    await p.close();
    const entera = await e.pedir(`/estaciones/${caja}/camara`);
    expect(entera.headers.get("content-type")).toBe("image/jpeg");
    expect((await sharp(Buffer.from(await entera.arrayBuffer())).metadata()).width).toBe(3840);
  });

  it.skipIf(!navegador)("se elige la luz de la foto, también sin JavaScript, y avisa si falta la contraseña", async () => {
    for (const javaScriptEnabled of [true, false]) {
      const contexto = await navegador!.newContext({ viewport: { width: javaScriptEnabled ? 1280 : 390, height: 900 }, locale: "es-ES", javaScriptEnabled });
      const p = await contexto.newPage();
      p.setDefaultTimeout(8000);
      await p.goto(`${e.url}/estaciones/${e.estaciones.caja2.id}/configuracion#conectar-camara`);
      const seccion = p.locator("#conectar-camara");
      const luz = seccion.getByLabel("Encender una luz para la foto");
      expect(await luz.inputValue()).toBe("");
      await seccion.getByText(/fotoperiodo/).waitFor();
      await seccion.getByLabel("Dirección de la foto").fill(urlCamara);
      await luz.selectOption("luz_fria");
      await seccion.getByLabel("Brillo para la foto").fill("60");
      await seccion.getByRole("button", { name: "Guardar la cámara" }).click();
      await seccion.locator("[data-foto-sin-luz]").waitFor();
      expect(await luz.inputValue()).toBe("luz_fria");
      expect(await seccion.getByLabel("Brillo para la foto").inputValue()).toBe("60");
      expect(await p.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
      if (process.env.SETOPS_E2E_CAPTURAS) await seccion.screenshot({ path: path.join(process.env.SETOPS_E2E_CAPTURAS, `luz-${javaScriptEnabled ? 1280 : 390}.png`) });
      await luz.selectOption("");
      await seccion.getByRole("button", { name: "Guardar la cámara" }).click();
      await seccion.locator("[data-foto-sin-luz]").waitFor({ state: "detached" });
      expect(await luz.inputValue()).toBe("");
      await contexto.close();
    }
  }, 60_000);

  it.skipIf(!navegador || !conFfmpeg)("crea el timelapse con las fotos del cultivo, se ve y se descarga", async () => {
    const p = await navegador!.newPage({ viewport: { width: 1280, height: 900 }, locale: "es-ES" });
    await p.goto(`${e.url}/cultivos/${cultivo}/fotos`);
    const seccion = p.locator("#timelapse");
    expect(await seccion.getByRole("img", { name: /^Foto automática/ }).count()).toBe(8);
    // Las automáticas también se abren en el visor, y se pasan.
    await seccion.getByRole("img", { name: /^Foto automática/ }).first().click();
    const visor = p.locator("dialog[data-visor-imagen]");
    const titulo = await visor.getAttribute("aria-label");
    await p.keyboard.press("ArrowRight");
    await expect.poll(() => visor.getAttribute("aria-label")).not.toBe(titulo);
    await visor.getByRole("button", { name: "Cerrar" }).click();
    await seccion.getByLabel("Fotos por segundo").selectOption("5");
    await seccion.getByRole("button", { name: "Crear el timelapse" }).click();
    await seccion.getByText(/^Pedido\./).waitFor();
    // Lo arma el planificador en su vuelta siguiente (20 s) y la página se entera sola.
    const video = seccion.locator('[data-timelapse="listo"] video');
    await video.waitFor({ timeout: 40_000 });
    if (process.env.SETOPS_E2E_CAPTURAS) await seccion.screenshot({ path: path.join(process.env.SETOPS_E2E_CAPTURAS, "timelapse.png") });
    const src = (await video.getAttribute("src"))!;
    await p.close();
    const trozo = await e.pedir(src, { headers: { Range: "bytes=4-7" } });
    expect(trozo.status).toBe(206);
    expect(await trozo.text()).toBe("ftyp");
    const entero = await e.pedir(`${src}?descargar=1`);
    expect(entero.headers.get("content-disposition")).toMatch(/^attachment; filename="setops-timelapse-/);
    expect(Buffer.from(await entero.arrayBuffer()).subarray(4, 8).toString()).toBe("ftyp");
  }, 60_000);
});
