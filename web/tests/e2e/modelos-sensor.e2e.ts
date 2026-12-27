// Los sensores de otros modelos (capacidad `modelos_sensor`, firmware 0.38.0), en un navegador de verdad
// contra la web compilada: el modelo de cada uno en «Placa y composición», declararlo con la contraseña y
// verlo en el configurador de cableado. Si no hay Chromium instalado, se salta. Con
// SETOPS_E2E_CAPTURAS=<carpeta>, deja una captura de cada página.

import type { Browser, Page } from "playwright-core";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { arrancarEntorno, type EntornoE2E } from "./entorno";
import { abrirNavegador } from "./navegador";

const navegador: Browser | null = await abrirNavegador(import.meta.url);
const carpeta = process.env.SETOPS_E2E_CAPTURAS;
const CLAVE = "clave-de-pruebas";

let e: EntornoE2E;

beforeAll(async () => {
  if (!navegador) return;
  e = await arrancarEntorno([
    { nombre: "caja1", claveOta: CLAVE, sensorClima: "bme280", sensorCo2: "scd41" },
    { nombre: "caja2", claveOta: CLAVE },
    { nombre: "caja3", claveOta: CLAVE, sinModelosSensor: true },
  ]);
});
afterAll(async () => {
  await navegador?.close();
  await e?.parar();
});

async function abrir(ruta: string, ancho = 1280): Promise<Page> {
  const contexto = await navegador!.newContext({ viewport: { width: ancho, height: 900 }, locale: "es-ES" });
  const p = await contexto.newPage();
  await p.goto(`${e.url}${ruta}`, { waitUntil: "networkidle" });
  return p;
}
async function captura(p: Page, nombre: string): Promise<void> {
  if (carpeta) await p.screenshot({ path: `${carpeta}/${nombre}.png`, fullPage: true });
}
const sinDesborde = async (p: Page) =>
  expect(await p.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);

describe.skipIf(!navegador)("modelos de sensor", () => {
  it("«Placa y composición» dice el modelo de cada uno", async () => {
    for (const ancho of [1280, 390, 320]) {
      const p = await abrir(`/estaciones/${e.estaciones.caja1.id}/composicion`, ancho);
      await expect.poll(() => p.locator("main").textContent(), { timeout: 20_000 }).toMatch(/BME280[\s\S]*SCD41/);
      expect(await p.locator("#composicion-modelo-clima").inputValue()).toBe("bme280");
      await sinDesborde(p);
      await captura(p, `modelos-placa-${ancho}`);
      await p.context().close();
    }
  });

  it("se declara un SHT31 con la contraseña, y el BME280 avisa de que no es para setas", async () => {
    const { id, sim } = e.estaciones.caja2;
    const p = await abrir(`/estaciones/${id}/composicion`, 390);
    const modelo = p.locator("#composicion-modelo-clima");
    await modelo.waitFor({ state: "attached", timeout: 20_000 });
    await modelo.evaluate((s) => {
      for (let d = s.closest("details"); d; d = d.parentElement?.closest("details") ?? null) d.open = true;
    });
    expect(await p.locator("[data-aviso-bme280]").count()).toBe(0);
    await modelo.selectOption("bme280");
    await p.locator("[data-aviso-bme280]").waitFor();
    await p.locator("[data-modelos-sensor]").scrollIntoViewIfNeeded();
    if (carpeta) await p.screenshot({ path: `${carpeta}/modelos-aviso-390.png` });
    await modelo.selectOption("sht31");
    await p.locator("#composicion-confirmar").check();
    await p.locator("#composicion-clave").fill(CLAVE);
    await captura(p, "modelos-guardar-390");
    await p.locator("#composicion-clave").press("Enter");
    await expect
      .poll(() => (sim.estacion.placa() as { sensores: { sht45: { modelo?: string } } }).sensores.sht45.modelo, { timeout: 25_000 })
      .toBe("sht31");
    await p.context().close();
  });

  it("con un firmware anterior no se ofrece elegirlo", async () => {
    const p = await abrir(`/estaciones/${e.estaciones.caja3.id}/composicion`);
    await expect.poll(() => p.locator("main").textContent(), { timeout: 20_000 }).toContain("SHT45");
    expect(await p.locator("#composicion-modelo-clima").count()).toBe(0);
    await p.context().close();
  });

  it("el configurador de cableado los lleva a la lista y a los pasos", async () => {
    for (const ancho of [1280, 390]) {
      const p = await abrir("/referencia/cableado", ancho);
      await p.locator('select[name="mc"]').selectOption("bme280");
      await p.locator('select[name="mo"]').selectOption("scd41");
      await p.locator('select[name="mc"]').evaluate((s: HTMLSelectElement) => s.form!.requestSubmit());
      await expect.poll(() => p.url(), { timeout: 20_000 }).toMatch(/mc=bme280.*mo=scd41|mo=scd41.*mc=bme280/);
      // En el dibujo y en las conexiones, no solo en la ayuda del formulario.
      await expect.poll(() => p.locator("main").textContent(), { timeout: 20_000 }).toContain("BME280 · SDA");
      expect(await p.locator("main").textContent()).toContain("SCD41 · SDA");
      expect(await p.locator("main").textContent()).not.toContain("SHT45 · SDA");
      await sinDesborde(p);
      await captura(p, `modelos-cableado-${ancho}`);
      await p.context().close();
    }
  });
});
