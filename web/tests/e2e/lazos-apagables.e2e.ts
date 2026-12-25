// Dejar un lazo sin regular desde «Cambiar consignas» (capacidad `lazos_apagables`, firmware
// 0.32.0), en un navegador de verdad contra la web compilada: en la caja nueva la casilla se
// marca, se aplica y la medida queda «sin regular»; en la de un firmware anterior no hay casillas
// y los rangos son los de antes; y un perfil lo guarda sin JavaScript. Si no hay Chromium
// instalado, se salta. Con SETOPS_E2E_CAPTURAS=<carpeta>, deja una captura de cada página.

import type { Browser, Page } from "playwright-core";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { arrancarEntorno, type EntornoE2E } from "./entorno";
import { abrirNavegador } from "./navegador";

const navegador: Browser | null = await abrirNavegador(import.meta.url);
const carpeta = process.env.SETOPS_E2E_CAPTURAS;

let e: EntornoE2E;

beforeAll(async () => {
  if (!navegador) return;
  e = await arrancarEntorno([{ nombre: "caja1" }, { nombre: "caja2", sinLazosApagables: true }]);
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

describe.skipIf(!navegador)("dejar un lazo sin regular", () => {
  it("se apaga desde las consignas y la medida queda como informativa", async () => {
    const ruta = `/estaciones/${e.estaciones.caja1.id}/configuracion`;
    const p = await abrir(ruta);
    const f = p.locator('[data-formulario="aplicar"]');
    await f.getByLabel("No regular la humedad").check();
    await f.getByLabel("HR objetivo").fill("50");
    expect(await f.locator("[data-pendientes] li").allTextContents()).toEqual(["Humedad relativa: sin regular", "HR objetivo: 90 → 50 %"]);
    await captura(p, "consignas-1280", '[data-formulario="aplicar"]');
    await f.getByRole("button", { name: /Aplicar/ }).click();
    await f.locator('[data-resultado="bien"]').waitFor();
    expect(await f.getByLabel("No regular la humedad").isChecked()).toBe(true);

    const ahora = await abrir(`/estaciones/${e.estaciones.caja1.id}`);
    const humedad = ahora.locator('[data-medida="humedad"]').first();
    await expect.poll(async () => (await humedad.textContent()) ?? "", { timeout: 20_000 }).toContain("sin regular");
    expect(await humedad.getAttribute("data-frente")).toBeNull();
    expect(await ahora.locator('[data-medida="temperatura"]').first().getAttribute("data-frente")).not.toBeNull();
    await captura(ahora, "ahora-1280");
    const movil = await abrir(ruta, { ancho: 390 });
    await captura(movil, "consignas-390", '[data-formulario="aplicar"]');
    expect(await movil.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
  });

  it("con un firmware anterior no se ofrece nada nuevo", async () => {
    const p = await abrir(`/estaciones/${e.estaciones.caja2.id}/configuracion`);
    const f = p.locator('[data-formulario="aplicar"]');
    expect(await f.locator('input[name$=".no_regular"]').count()).toBe(0);
    expect(await f.textContent()).toContain("60–98 %");
  });

  it("un perfil lo guarda de día y de noche, sin JavaScript", async () => {
    const p = await abrir("/perfiles?panel=nuevo-perfil", { javaScriptEnabled: false });
    const f = p.locator('[data-formulario-perfil="nuevo"]').first();
    await f.locator('[name="nombre"]').fill("Plantas");
    await f.locator('[name="humedad.objetivo_pct"]').fill("50");
    await f.locator('[name="co2.no_regular"]').check();
    await captura(p, "perfil-1280", '[data-formulario-perfil="nuevo"]');
    await f.getByRole("button", { name: "Crear el perfil" }).click();
    await p.waitForLoadState();
    expect(await p.locator("main").textContent()).toContain("HR 50 ± 5 % · CO₂ sin límite");
    await captura(p, "perfiles-1280");
  });
});
