// Regular la humedad por VPD (capacidad `humedad_vpd`, firmware 0.47.0), en un navegador de verdad
// contra la web compilada: la casilla y el campo en las consignas, el aviso por debajo de 0,3 kPa,
// a qué humedad equivale, lo que la caja dice que regula, un perfil por VPD, y una caja de firmware
// anterior, que sigue por humedad relativa y a la que la web se lo dice.
// Si no hay Chromium instalado, se salta. Con SETOPS_E2E_CAPTURAS=<carpeta>, deja capturas.

import type { Browser, Page } from "playwright-core";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { arrancarEntorno, type EntornoE2E } from "./entorno";
import { abrirNavegador } from "./navegador";

const navegador: Browser | null = await abrirNavegador(import.meta.url);
const carpeta = process.env.SETOPS_E2E_CAPTURAS;

let e: EntornoE2E;

beforeAll(async () => {
  if (!navegador) return;
  e = await arrancarEntorno([{ nombre: "caja1" }, { nombre: "caja2", sinHumedadVpd: true }]);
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

describe.skipIf(!navegador)("regular la humedad por VPD", () => {
  it("se elige en las consignas, avisa por debajo de 0,3 kPa y dice a qué humedad equivale", async () => {
    const { id, sim } = e.estaciones.caja1;
    const ruta = `/estaciones/${id}/configuracion`;
    const p = await abrir(ruta);
    const f = p.locator('[data-formulario="aplicar"]');
    expect(await f.locator('[name="humedad.vpd_objetivo_kpa"]').count()).toBe(0);
    await f.getByLabel("Regular la humedad por VPD").first().check();
    const campo = f.locator('[name="humedad.vpd_objetivo_kpa"]');
    await campo.waitFor();
    await campo.fill("0,2");
    await f.locator("[data-vpd-bajo]").first().waitFor();
    expect(await f.locator("[data-vpd-bajo]").first().textContent()).toContain("0,3 kPa");
    await captura(p, "vpd-bajo-1280", '[data-formulario="aplicar"]');
    await campo.fill("0,8");
    await expect.poll(() => f.locator("[data-vpd-bajo]").count()).toBe(0);
    const equivale = (await f.locator("[data-vpd-equivale]").first().textContent()) ?? "";
    expect(equivale).toContain("61 % a 18 °C, 70 % a 22 °C, 78 % a 27 °C");
    expect(equivale).toContain("Es el VPD del aire");
    await captura(p, "vpd-consignas-1280", '[data-formulario="aplicar"]');
    await campo.blur();
    await f.getByRole("button", { name: /Aplicar/ }).click();
    await f.locator('[data-resultado="bien"]').waitFor({ timeout: 20_000 });
    expect(sim.estacion.consignas.humedad).toMatchObject({ modo: "vpd", vpd_objetivo_kpa: 0.8, objetivo_pct: 90 });

    // La web dice con qué humedad regula la caja, y el formulario sigue enseñando la guardada.
    sim.estacion.paso(5);
    const otra = await abrir(ruta, { ancho: 390 });
    await expect.poll(async () => (await otra.locator("[data-objetivo-vpd]").count()) > 0 || ((await otra.reload({ waitUntil: "networkidle" })), false), { timeout: 60_000, interval: 5_000 }).toBe(true);
    expect(await otra.locator("[data-objetivo-vpd]").first().textContent()).toMatch(/Regula por VPD de 0,8 kPa: a [\d,]+ °C equivale a un [\d,]+ % de humedad/);
    const g = otra.locator('[data-formulario="aplicar"]');
    expect(await g.locator('[name="humedad.objetivo_pct"]').inputValue()).toBe("90");
    expect(await g.locator('[name="humedad.vpd_objetivo_kpa"]').inputValue()).toBe("0,8");
    // El resumen del panel, con la guardada y no con la equivalente de ahora.
    expect(await otra.locator("main").textContent()).toContain("VPD 0,8 kPa (HR 90 % de reserva)");
    await sinDesborde(otra);
    await captura(otra, "vpd-consignas-390");
  });

  it("una caja de firmware anterior no lo ofrece", async () => {
    const p = await abrir(`/estaciones/${e.estaciones.caja2.id}/configuracion`);
    const f = p.locator('[data-formulario="aplicar"]');
    await f.locator('[name="humedad.objetivo_pct"]').waitFor();
    expect(await f.locator('input[name$="por_vpd"]').count()).toBe(0);
    expect(await f.locator('[name$="vpd_objetivo_kpa"]').count()).toBe(0);
  });

  it("un perfil por VPD se guarda sin JavaScript, y en la caja que no lo hace pone su humedad y lo dice", async () => {
    const p = await abrir("/perfiles?panel=nuevo-perfil", { javaScriptEnabled: false });
    const nuevo = p.locator('[data-formulario-perfil="nuevo"]').first();
    await nuevo.locator('[name="nombre"]').fill("Tropical por VPD");
    await nuevo.locator('[name="humedad.objetivo_pct"]').fill("75");
    await nuevo.locator('[name="humedad.por_vpd"]').check();
    await nuevo.locator('[name="humedad.vpd_objetivo_kpa"]').fill("0,8");
    await captura(p, "vpd-perfil-1280", '[data-formulario-perfil="nuevo"]');
    await nuevo.getByRole("button", { name: "Crear el perfil" }).click();
    await p.waitForLoadState();
    expect(await p.locator('[data-perfil="Tropical por VPD"]').count()).toBeGreaterThan(0);
    expect(await p.locator('[data-perfil="Tropical por VPD"] [data-valores]').first().textContent()).toContain("VPD 0,8 kPa (HR 75 % de reserva)");
    await captura(p, "vpd-resumen-perfil-1280", '[data-perfil="Tropical por VPD"]');

    const { id, sim } = e.estaciones.caja2;
    const q = await abrir(`/estaciones/${id}/configuracion`);
    const f = q.locator('[data-formulario="aplicar"]');
    await q.locator("#perfil").selectOption({ label: "Tropical por VPD" });
    await expect.poll(() => f.locator('[name="humedad.objetivo_pct"]').inputValue()).toBe("75");
    expect(await q.locator("main").textContent()).toContain("no regula por VPD");
    await captura(q, "vpd-sin-capacidad-1280", '[data-formulario="aplicar"]');
    await f.getByRole("button", { name: /Aplicar/ }).click();
    await f.locator('[data-resultado="bien"]').waitFor({ timeout: 20_000 });
    expect(sim.estacion.consignas.humedad.objetivo_pct).toBe(75);
    expect(sim.estacion.consignas.humedad).not.toHaveProperty("modo");
  });
});
