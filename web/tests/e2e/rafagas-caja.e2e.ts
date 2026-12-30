// La ráfaga y el reposo de la niebla en «Ajustes de la instalación» (capacidad `rafagas_caja`,
// firmware 0.29.0) en un navegador de verdad contra la web compilada: con el firmware nuevo se
// editan ahí y no en las consignas, y un reposo que no cabe en la pausa de seguridad sale en su
// campo diciendo dónde se cambia la pausa; con uno anterior (`--sin-rafagas-caja`), todo como
// antes. Con y sin JavaScript. Si no hay Chromium instalado, se salta.

import { type Browser, type BrowserContext, type Page } from "playwright-core";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { abrirNavegador } from "./navegador";
import { arrancarEntorno, type EntornoE2E } from "./entorno";

const navegador: Browser | null = await abrirNavegador(import.meta.url);

let e: EntornoE2E;
let contexto: BrowserContext;

beforeAll(async () => {
  if (!navegador) return;
  e = await arrancarEntorno([
    { nombre: "nueva", conRafagasCaja: true },
    { nombre: "vieja", conRafagasCaja: false },
  ]);
  contexto = await navegador.newContext({ viewport: { width: 1280, height: 900 }, locale: "es-ES" });
});

afterAll(async () => {
  await contexto?.close();
  await navegador?.close();
  await e?.parar();
});

const configuracion = (nombre: string) => `/estaciones/${e.estaciones[nombre].id}/configuracion`;

async function abrir(ruta: string, en: BrowserContext = contexto): Promise<Page> {
  const p = await en.newPage();
  await p.goto(`${e.url}${ruta}`);
  await p.waitForLoadState("networkidle");
  return p;
}

/** El formulario de «Ajustes de la instalación»: el que lleva la altitud. */
const formularioInstalacion = (p: Page) => p.locator("form").filter({ has: p.locator("#ajuste-altitud") });

describe.skipIf(!navegador)("la ráfaga y el reposo de la caja en la web", () => {
  it("con rafagas_caja se editan en la instalación y no en las consignas, y se guardan en los ajustes", { timeout: 60_000 }, async () => {
    const p = await abrir(configuracion("nueva"));
    expect(await p.locator('form[data-formulario="aplicar"] [name="humedad.reposo_s"]').count()).toBe(0);
    expect(await p.locator('form[data-formulario="aplicar"] [name="humedad.rafaga_s"]').count()).toBe(0);
    const f = formularioInstalacion(p);
    expect(await f.locator("#ajuste-rafaga").inputValue()).toBe("30");
    expect(await f.locator("#ajuste-reposo").inputValue()).toBe("90");

    // Un reposo que no cabe en la pausa: lo rechaza la estación y sale en su campo.
    await f.locator("#ajuste-reposo").fill("300");
    await f.getByRole("button", { name: "Aplicar a la estación" }).click();
    const error = p.locator("#ajuste-reposo-error");
    await expect.poll(() => error.count(), { timeout: 10_000 }).toBe(1);
    expect(await error.textContent()).toContain("debe ser menor que la pausa de seguridad (300 s de día y de noche)");
    expect(await error.textContent()).toContain("«Salvaguardas: tiempos máximos»");
    expect(e.estaciones.nueva.sim.estacion.rafagaCaja.atomizadores_reposo_s).toBe(90);

    // Al corregirlo, el error de la estación se va y el cambio se guarda en los ajustes.
    await f.locator("#ajuste-reposo").fill("45");
    expect(await error.count()).toBe(0);
    await f.getByRole("button", { name: "Aplicar a la estación" }).click();
    await expect.poll(() => f.locator('[data-resultado="bien"]').count(), { timeout: 10_000 }).toBe(1);
    expect(e.estaciones.nueva.sim.estacion.rafagaCaja).toEqual({ atomizadores_rafaga_s: 30, atomizadores_reposo_s: 45 });
    expect(e.estaciones.nueva.sim.estacion.consignas.humedad).toEqual({ objetivo_pct: 90, banda_pct: 5, regular: true, maxima_pct: null, modo: "humedad", vpd_objetivo_kpa: null });
    await p.close();
  });

  it("con un firmware anterior siguen en las consignas y no salen en la instalación", { timeout: 60_000 }, async () => {
    const p = await abrir(configuracion("vieja"));
    expect(await p.locator('form[data-formulario="aplicar"] [name="humedad.reposo_s"]').count()).toBe(1);
    expect(await p.locator('form[data-formulario="aplicar"] [name="humedad.rafaga_s"]').count()).toBe(1);
    expect(await formularioInstalacion(p).locator("#ajuste-altitud").count()).toBe(1);
    expect(await p.locator("#ajuste-rafaga, #ajuste-reposo").count()).toBe(0);
    await p.close();
  });

  it("sin JavaScript también se cambian, y el error de la estación sale en su campo", { timeout: 60_000 }, async () => {
    const sinJs = await navegador!.newContext({ javaScriptEnabled: false, locale: "es-ES" });
    const p = await sinJs.newPage();
    await p.goto(`${e.url}${configuracion("nueva")}`);
    await formularioInstalacion(p).locator("#ajuste-reposo").fill("400");
    await formularioInstalacion(p).getByRole("button", { name: "Aplicar a la estación" }).click();
    await p.waitForLoadState("load");
    await expect.poll(() => p.locator("#ajuste-reposo-error").count(), { timeout: 10_000 }).toBe(1);
    expect(await p.locator("#ajuste-reposo-error").textContent()).toContain("pausa de seguridad");

    await p.goto(`${e.url}${configuracion("nueva")}`);
    await formularioInstalacion(p).locator("#ajuste-rafaga").fill("20");
    await formularioInstalacion(p).getByRole("button", { name: "Aplicar a la estación" }).click();
    await p.waitForLoadState("load");
    await expect.poll(() => e.estaciones.nueva.sim.estacion.rafagaCaja.atomizadores_rafaga_s, { timeout: 10_000 }).toBe(20);
    await sinJs.close();
  });
});
