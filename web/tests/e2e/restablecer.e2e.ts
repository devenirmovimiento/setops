// Sistema de extremo a extremo: el registro de errores (se prepara, se descarga y se abre el
// correo) y restablecer la instalación (elegir, confirmar con la palabra, y la copia de antes).
// Y la cámara de la caja en el Panel, en grande. Sin Chromium se salta el recorrido.

import { readFileSync } from "node:fs";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { type Browser } from "playwright-core";
import sharp from "sharp";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { arrancarEntorno, type EntornoE2E } from "./entorno";
import { abrirNavegador } from "./navegador";

const navegador: Browser | null = await abrirNavegador(import.meta.url);
const captura = (nombre: string) => (process.env.SETOPS_E2E_CAPTURAS ? path.join(process.env.SETOPS_E2E_CAPTURAS, nombre) : undefined);

let e: EntornoE2E;
let camara: Server;

beforeAll(async () => {
  const foto = await sharp({ create: { width: 1920, height: 1080, channels: 3, background: { r: 90, g: 120, b: 80 } } }).jpeg().toBuffer();
  camara = createServer((_, r) => r.end(foto));
  await new Promise<void>((listo) => camara.listen(0, "127.0.0.1", listo));
  const url = `http://127.0.0.1:${(camara.address() as AddressInfo).port}/snapshot`;
  e = await arrancarEntorno([], (db) => {
    const ahora = Math.floor(Date.now() / 1000);
    db.prepare("INSERT INTO estaciones (id, mac, nombre, direccion, origen, camara_url) VALUES (7, 'AA:BB:CC:DD:EE:42', 'caja1', '127.0.0.1:1', 'manual', ?)").run(url);
    db.prepare("INSERT INTO cultivos (id, estacion_id, nombre, especie, inicio) VALUES (3, 7, 'Bloque', 'girgola', ?)").run(ahora - 86_400);
    db.prepare("INSERT INTO estancias (cultivo_id, estacion_id, desde) VALUES (3, 7, ?)").run(ahora - 86_400);
    db.prepare("INSERT INTO eventos (estacion_id, ts, tipo, gravedad, mensaje) VALUES (7, ?, 'tiempo_maximo', 'aviso', 'Calentador al máximo en 192.168.7.7')").run(ahora - 60);
    db.prepare("INSERT INTO lecturas (estacion_id, ts, temperatura_c) VALUES (7, ?, 20)").run(ahora - 60);
  });
});

afterAll(async () => {
  await navegador?.close();
  await e?.parar();
  camara?.closeAllConnections();
  camara?.close();
});

describe.skipIf(!navegador)("Panel, registro de errores y restablecer", () => {
  it("la cámara sale grande en el Panel y se amplía al tocarla", async () => {
    const p = await navegador!.newPage({ viewport: { width: 1280, height: 900 }, locale: "es-ES" });
    await p.goto(e.url);
    const img = p.locator('[data-caja="caja1"] [data-vista-camara] img');
    await img.waitFor();
    expect((await img.boundingBox())!.width).toBeGreaterThan(400);
    await p.locator('[data-caja="caja1"]').screenshot({ path: captura("panel.png") });
    await img.click();
    await p.locator("dialog[data-visor-imagen]").waitFor();
    await p.keyboard.press("Escape");
    await p.setViewportSize({ width: 390, height: 800 });
    expect((await img.boundingBox())!.width).toBeGreaterThan(280);
    await p.locator('[data-caja="caja1"]').screenshot({ path: captura("panel-movil.png") });
    await p.close();
  });

  it("el registro de errores se prepara para una caja, se descarga y abre el correo", async () => {
    const p = await navegador!.newPage({ viewport: { width: 1280, height: 900 }, locale: "es-ES" });
    await p.goto(`${e.url}/sistema/errores`);
    await p.getByLabel("Caja").selectOption({ label: "caja1" });
    await p.getByLabel("¿Qué ha pasado?").fill("El calentador no para");
    await p.getByRole("button", { name: "Preparar el registro" }).click();
    await p.waitForURL(/estacion=7/);
    const texto = p.getByLabel("El registro que se envía");
    await expect.poll(() => texto.innerText()).toMatch(/El calentador no para[\s\S]*Calentador al máximo en \[IP\]/);
    const correo = (await p.getByRole("link", { name: "Abrir el correo" }).getAttribute("href"))!;
    expect(correo.startsWith("mailto:info@devenirmovimiento.es?subject=")).toBe(true);
    expect(decodeURIComponent(correo)).toContain("Calentador al máximo");
    const [bajada] = await Promise.all([p.waitForEvent("download"), p.getByRole("link", { name: "Descargar el registro" }).click()]);
    expect(bajada.suggestedFilename()).toMatch(/^setops-errores-caja1-.*\.txt$/);
    expect(readFileSync((await bajada.path())!, "utf8")).toContain("== Detalle de caja1 ==");
    await p.screenshot({ path: captura("errores.png"), fullPage: true });
    await p.close();
  });

  it("restablecer pide la palabra, borra solo lo elegido y deja la copia para descargar", async () => {
    const p = await navegador!.newPage({ viewport: { width: 1280, height: 900 }, locale: "es-ES" });
    await p.goto(`${e.url}/sistema`);
    await p.getByRole("link", { name: "Elegir qué borrar" }).click();
    await p.waitForURL(/restablecer/);
    await p.screenshot({ path: captura("restablecer.png"), fullPage: true });
    expect(await p.getByLabel("Conexión con las cajas").isChecked()).toBe(false);
    await p.getByRole("checkbox", { name: "Cultivos y tareas" }).uncheck();
    await p.getByRole("button", { name: "Seguir" }).click();
    await p.waitForURL(/paso=confirmar/);
    await p.getByText("Histórico de las cajas: 1 lectura").waitFor();
    await p.screenshot({ path: captura("confirmar.png"), fullPage: true });
    const boton = p.getByRole("button", { name: "Restablecer la instalación" });
    const palabra = p.getByLabel(/Escribe BORRAR/);
    await palabra.fill("no");
    await boton.click();
    await p.getByText(/No se ha borrado nada/).waitFor();
    await palabra.fill("borrar");
    await boton.click();
    await p.getByText("Instalación restablecida").first().waitFor();
    // La caja y el cultivo siguen; las lecturas, no.
    const base = new DatabaseSync(e.base, { readOnly: true });
    const contar = (tabla: string) => Number((base.prepare(`SELECT COUNT(*) AS n FROM ${tabla}`).get() as { n: number }).n);
    expect([contar("lecturas"), contar("estaciones"), contar("cultivos")]).toEqual([0, 1, 1]);
    base.close();
    const copia = p.getByRole("link", { name: /^setops-antes-de-restablecer-/ });
    const [bajada] = await Promise.all([p.waitForEvent("download"), copia.click()]);
    expect(readFileSync((await bajada.path())!).subarray(0, 15).toString()).toBe("SQLite format 3");
    await p.screenshot({ path: captura("hecho.png"), fullPage: true });
    await p.close();
  });
});
