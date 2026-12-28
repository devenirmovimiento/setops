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
});
