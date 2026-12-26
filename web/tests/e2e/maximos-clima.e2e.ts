// Los máximos de humedad y temperatura que ventilan (capacidad `maximos_clima`, firmware 0.33.0),
// en un navegador de verdad contra la web compilada: se ponen en las consignas, «Ahora» dice por
// qué ventila, la franja lleva el máximo dibujado y, si ventilar no baja la humedad, lo cuenta; en
// una caja de firmware anterior no se ofrecen; y un perfil los guarda sin JavaScript. Si no hay
// Chromium instalado, se salta. Con SETOPS_E2E_CAPTURAS=<carpeta>, deja una captura de cada página.

import type { Browser, Page } from "playwright-core";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { arrancarEntorno, type EntornoE2E } from "./entorno";
import { abrirNavegador } from "./navegador";

const navegador: Browser | null = await abrirNavegador(import.meta.url);
const carpeta = process.env.SETOPS_E2E_CAPTURAS;

let e: EntornoE2E;

beforeAll(async () => {
  if (!navegador) return;
  e = await arrancarEntorno([{ nombre: "caja1", exterior: { humedad_pct: 99 } }, { nombre: "caja2", sinMaximosClima: true }]);
});
afterAll(async () => {
  await navegador?.close();
  await e?.parar();
});

async function abrir(ruta: string, opciones: { ancho?: number; javaScriptEnabled?: boolean } = {}): Promise<Page> {
  const { ancho = 1280, javaScriptEnabled = true } = opciones;
  const contexto = await navegador!.newContext({ viewport: { width: ancho, height: 900 }, locale: "es-ES", javaScriptEnabled });
  const p = await contexto.newPage();
  await p.goto(`${e.url}${ruta}`, { waitUntil: "networkidle" });
  return p;
}
async function captura(p: Page, nombre: string, selector?: string): Promise<void> {
  if (!carpeta) return;
  await (selector ? p.locator(selector).first() : p).screenshot({ path: `${carpeta}/${nombre}.png` });
}
const sinDesborde = async (p: Page) =>
  expect(await p.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);

describe.skipIf(!navegador)("máximos que ventilan", () => {
  it("se pone en las consignas; la franja lo dibuja y «Ahora» dice por qué ventila y por qué lo deja", async () => {
    const id = e.estaciones.caja1.id;
    const p = await abrir(`/estaciones/${id}/configuracion`);
    const f = p.locator('[data-formulario="aplicar"]');
    await f.getByLabel("HR máxima").fill("95");
    await expect.poll(() => f.textContent()).toContain("97");
    expect(await f.locator('[name="humedad.maxima_pct"]').getAttribute("aria-invalid")).toBe("true");
    await f.getByLabel("HR máxima").fill("97");
    expect(await f.locator("[data-pendientes] li").allTextContents()).toEqual(["HR máxima: sin máximo → 97 %"]);
    await captura(p, "maximos-consignas-1280", '[data-formulario="aplicar"]');
    await f.getByRole("button", { name: /Aplicar/ }).click();
    await f.locator('[data-resultado="bien"]').waitFor();

    const estacion = e.estaciones.caja1.sim.estacion;
    const avanzar = (s: number) => {
      for (let i = 0; i < s; i++) estacion.paso(1);
    };
    estacion.humedad_pct = 99;
    avanzar(20);
    expect(estacion.estado().actuadores.ventilador.motivo).toBe("humedad_alta");
    const ahora = await abrir(`/estaciones/${id}`);
    await expect.poll(async () => (await ahora.locator("main").textContent()) ?? "", { timeout: 20_000 }).toContain("pasa del máximo de 97 %");
    expect(await ahora.locator('[data-medida="humedad"] [data-maximo-ventila]').first().isVisible()).toBe(true);
    await captura(ahora, "maximos-ahora-1280");
    await sinDesborde(ahora);

    // Con el aire de fuera al 99 %, a los tres ciclos deja de insistir.
    avanzar(3600);
    expect(estacion.estado().fallos.map((x) => x.sensor)).toContain("humedad_maxima");
    const movil = await abrir(`/estaciones/${id}`, { ancho: 390 });
    await expect.poll(async () => (await movil.locator("main").textContent()) ?? "", { timeout: 20_000 }).toMatch(/entilar no baja la humedad/);
    await captura(movil, "maximos-sin-efecto-390");
    await sinDesborde(movil);
  });

  it("con un firmware anterior no se ofrecen", async () => {
    const p = await abrir(`/estaciones/${e.estaciones.caja2.id}/configuracion`);
    expect(await p.locator('[data-formulario="aplicar"] input[name*="maxima_"]').count()).toBe(0);
  });

  it("un perfil los guarda de día y de noche, sin JavaScript", async () => {
    const p = await abrir("/perfiles?panel=nuevo-perfil", { javaScriptEnabled: false });
    const f = p.locator('[data-formulario-perfil="nuevo"]').first();
    await f.locator('[name="nombre"]').fill("Ventilado");
    await f.locator('[name="humedad.maxima_pct"]').fill("97");
    await f.locator('[name="temperatura.maxima_c"]').fill("26");
    await captura(p, "maximos-perfil-1280", '[data-formulario-perfil="nuevo"]');
    await f.getByRole("button", { name: "Crear el perfil" }).click();
    await p.waitForLoadState();
    expect(await p.locator("main").textContent()).toMatch(/máx\. 97 %|máxima 97 %/);
    await captura(p, "maximos-perfiles-1280");
  });
});
