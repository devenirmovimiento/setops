// «Actualizar las N cajas» (src/lib/actualizar-todas.ts) en un navegador de verdad: desde el aviso
// de arriba, un clic las actualiza todas; con una contraseña por escribir, antes la pide. Si no hay
// Chromium instalado, se salta. Con SETOPS_E2E_CAPTURAS=<carpeta>, deja capturas.

import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import type { Browser, Page } from "playwright-core";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { guardarClaveOta } from "@/lib/estaciones";
import { arrancarEntorno, type EntornoE2E } from "./entorno";
import { abrirNavegador } from "./navegador";

const navegador: Browser | null = await abrirNavegador(import.meta.url);
const carpeta = process.env.SETOPS_E2E_CAPTURAS;
const CLAVE = "clave-de-prueba-9f3a";

let e: EntornoE2E;
let firmwares: string;

/** Imagen de ESP32 de juguete con su versión, como la que acepta el simulador. */
function imagen(version: string): Uint8Array {
  const b = new Uint8Array(4096);
  b[0] = 0xe9;
  b[1] = 1;
  new DataView(b.buffer).setUint32(32, 0xabcd5432, true);
  b.set(new TextEncoder().encode(version), 48);
  return b;
}

const ofrecer = (version: string) => writeFileSync(path.join(firmwares, `setops-firmware-${version}.bin`), imagen(version));

beforeAll(async () => {
  if (!navegador) return;
  firmwares = mkdtempSync(path.join(os.tmpdir(), "setops-e2e-todas-"));
  ofrecer("9.9.8");
  e = await arrancarEntorno(
    ["caja1", "caja2"].map((nombre) => ({ nombre, claveOta: CLAVE, reinicioOtaMs: 50, arranqueOtaMs: 200 })),
    (db, cajas) => guardarClaveOta(cajas.caja1.id, CLAVE, db),
    { SETOPS_FIRMWARE_DIR: firmwares, SETOPS_OTA_AUTO: "no", SETOPS_BUSCAR_VERSIONES: "no" },
  );
});
afterAll(async () => {
  await navegador?.close();
  await e?.parar();
  if (firmwares) rmSync(firmwares, { recursive: true, force: true });
});

async function mirar(p: Page, nombre: string): Promise<void> {
  for (const ancho of [1280, 390]) {
    await p.setViewportSize({ width: ancho, height: 900 });
    expect(await p.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), `${nombre} a ${ancho}`).toBeLessThanOrEqual(0);
    if (carpeta) await p.screenshot({ path: `${carpeta}/${nombre}-${ancho}.png` });
  }
  await p.setViewportSize({ width: 1280, height: 900 });
}

const versiones = () => Object.values(e.estaciones).map((x) => x.sim.estacion.version);

/** Espera al final del lote adelantando el minuto de prueba de las que ya llevan `version`. */
async function terminar(p: Page, version: string): Promise<void> {
  const reloj = setInterval(() => {
    for (const { sim } of Object.values(e.estaciones)) if (sim.estacion.version === version) sim.estacion.paso(60);
  }, 500);
  try {
    await p.locator('[data-lote-terminado="si"]').waitFor({ timeout: 45_000 });
  } finally {
    clearInterval(reloj);
  }
}

describe.skipIf(!navegador)("actualizar todas las cajas", () => {
  it("la primera vez pide la contraseña que falta y la recuerda", { timeout: 60_000 }, async () => {
    const p = await (await navegador!.newContext({ locale: "es-ES", viewport: { width: 1280, height: 900 } })).newPage();
    await p.goto(`${e.url}/sistema/firmware`);
    await mirar(p, "todas-firmware");
    await p.locator("[data-actualizar-todas]").getByRole("button", { name: "Actualizar las 2 cajas al 9.9.8" }).click();
    await p.getByLabel("Contraseña de actualización de caja2").fill(CLAVE);
    await p.locator("[data-empezar-lote]").click();
    await p.locator("[data-lote]").waitFor();
    await terminar(p, "9.9.8");
    expect(versiones()).toEqual(["9.9.8", "9.9.8"]);
  });

  it("después, un solo clic en el aviso de arriba; y «Ahora no» lo cierra", { timeout: 60_000 }, async () => {
    ofrecer("9.9.9");
    const p = await (await navegador!.newContext({ locale: "es-ES", viewport: { width: 1280, height: 900 } })).newPage();
    await p.goto(e.url);
    const aviso = p.locator("[data-aviso-firmware]");
    await mirar(p, "todas-aviso");
    await aviso.getByRole("button", { name: "Actualizar las 2 cajas al 9.9.9" }).click();
    await p.locator("[data-lote]").waitFor();
    await terminar(p, "9.9.9");
    expect(versiones()).toEqual(["9.9.9", "9.9.9"]);
    await p.goto(e.url);
    expect(await aviso.count()).toBe(0);

    ofrecer("9.9.10");
    await p.goto(e.url);
    await aviso.getByRole("button", { name: /Ahora no/ }).click();
    await aviso.waitFor({ state: "detached" });
  });
  it("si el firmware no arranca, lo dice y no insiste; sin JavaScript también", { timeout: 90_000 }, async () => {
    const { sim, id } = e.estaciones.caja1;
    sim.estacion.paso(120);
    sim.estacion.firmwareNoArranca = "panico";
    const contexto = await navegador!.newContext({ locale: "es-ES", viewport: { width: 1280, height: 900 } });
    const p = await contexto.newPage();
    await p.goto(`${e.url}/estaciones/${id}/mantenimiento`);
    const bloque = p.locator('[data-actualizacion="9.9.10"]');
    await bloque.getByRole("button", { name: "Actualizar a la 9.9.10" }).click();
    // El mensaje se queda aunque la página se repinte ya con la versión fallida.
    await bloque.locator('[data-resultado="mal"]').getByText("El firmware 9.9.10 no ha arrancado bien en «caja1» (se ha reiniciado por un error interno)").waitFor({ timeout: 30_000 });
    await bloque.getByRole("heading", { name: "El firmware 9.9.10 falló en esta caja" }).waitFor();
    await bloque.getByRole("button", { name: "Intentarlo otra vez" }).waitFor();
    await mirar(p, "firmware-fallido");
    if (carpeta) {
      await p.setViewportSize({ width: 390, height: 900 });
      await bloque.screenshot({ path: `${carpeta}/firmware-fallido-bloque-390.png` });
      await p.setViewportSize({ width: 1280, height: 900 });
    }

    const sinJs = await (await navegador!.newContext({ locale: "es-ES", javaScriptEnabled: false })).newPage();
    await sinJs.goto(`${e.url}/estaciones/${id}`);
    expect(await sinJs.locator("[data-firmware-fallido]").innerText()).toContain("El firmware 9.9.10 falló en esta caja; se ofrecerá la siguiente versión.");
    await sinJs.goto(`${e.url}/estaciones/${id}/mantenimiento`);
    await sinJs.locator("[data-registro-errores]").first().click();
    await sinJs.waitForURL(/\/sistema\/errores\?estacion=/);
    expect(await sinJs.locator('select[name="estacion"]').inputValue()).toBe(String(id));
    expect(await sinJs.locator("main").innerText()).toContain("El firmware 9.9.10 no ha arrancado bien");

    // La siguiente versión sí se ofrece.
    ofrecer("9.9.11");
    await p.goto(`${e.url}/estaciones/${id}/mantenimiento`);
    await p.getByRole("button", { name: "Actualizar a la 9.9.11" }).waitFor();
  });
});
