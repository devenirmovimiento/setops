// El aparato de frío (capacidad `frio`, firmware 0.40.0), en un navegador de verdad contra la web
// compilada: ponerlo en «Configuración» sin poder pasar los límites, verlo enfriar en «Ahora», avisar de
// que no baja la temperatura, declarar si lleva compresor y añadirlo en el configurador. La caja que no lo
// lleva no enseña nada de esto.
// Si no hay Chromium instalado, se salta. Con SETOPS_E2E_CAPTURAS=<carpeta>, deja una captura de cada
// página.

import type { Browser, Page } from "playwright-core";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { arrancarEntorno, type EntornoE2E } from "./entorno";
import { abrirNavegador } from "./navegador";

const navegador: Browser | null = await abrirNavegador(import.meta.url);
const carpeta = process.env.SETOPS_E2E_CAPTURAS;
const CLAVE = "clave-de-pruebas";
const FRIO = [{ id: "nevera", funcion: "frio" as const, pin: 16 }];

let e: EntornoE2E;

beforeAll(async () => {
  if (!navegador) return;
  e = await arrancarEntorno([{ nombre: "caja1", claveOta: CLAVE, salidasExtra: FRIO }, { nombre: "caja2" }]);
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

describe.skipIf(!navegador)("aparato de frío", () => {
  it("se ajusta en «Configuración», sin poder pasar los límites, y avisa si falta la temperatura máxima", async () => {
    const { id, sim } = e.estaciones.caja1;
    const p = await abrir(`/estaciones/${id}/configuracion`, 390);
    const form = p.locator('[data-funcion="frio"]');
    await form.waitFor({ state: "attached", timeout: 20_000 });
    // En el móvil la sección va plegada.
    await form.evaluate((f) => {
      for (let d = f.closest("details"); d; d = d.parentElement?.closest("details") ?? null) d.open = true;
    });
    // De fábrica las consignas no llevan máximo.
    await form.locator("[data-sin-maxima]").waitFor({ timeout: 20_000 });
    await form.locator("#frio-orden").selectOption("solo_enfriar");
    await form.locator("#frio-max").fill("200");
    await expect.poll(() => form.locator("#frio-max").getAttribute("aria-invalid"), { timeout: 10_000 }).toBe("true");
    expect(await form.getByRole("button", { name: /Aplicar/ }).isDisabled()).toBe(true);
    await captura(p, "frio-limite-390");
    await form.locator("#frio-max").fill("45");
    // La barra de «Aplicar» se mueve al salir de un campo: fuera antes de pulsarla con el ratón.
    await form.locator("#frio-max").blur();
    await form.getByRole("button", { name: /Aplicar/ }).click();
    await expect.poll(() => sim.estacion.funciones.frio, { timeout: 20_000 }).toEqual({ orden: "solo_enfriar", max_s: 2700, pausa_s: 600 });
    await expect.poll(() => form.textContent(), { timeout: 20_000 }).toContain("Guardado en");
    await p.waitForTimeout(500);
    expect(await form.locator("#frio-orden").inputValue()).toBe("solo_enfriar");
    await sinDesborde(p);
    await captura(p, "frio-configuracion-390");
    await p.context().close();
  });

  it("«Ahora» dice que enfría y, si no baja, que no lo consigue", async () => {
    const { id, sim } = e.estaciones.caja1;
    const caja = sim.estacion;
    caja.consignas.temperatura.objetivo_c = 22;
    caja.consignas.temperatura.maxima_c = 26;
    caja.exterior = { temperatura_c: 32 };
    caja.frioAveriado = true;
    caja.funciones.frio = { orden: "solo_enfriar", max_s: 300, pausa_s: 180 };
    const correr = (segundos: number) => {
      for (let s = 0; s < segundos; s++) {
        caja.temperatura_c = 30;
        caja.paso(1);
      }
    };
    correr(240);
    for (const ancho of [1280, 390, 320]) {
      const p = await abrir(`/estaciones/${id}`, ancho);
      await expect.poll(() => p.locator("#ahora").textContent(), { timeout: 20_000 }).toMatch(/Enfriando/);
      await sinDesborde(p);
      await captura(p, `frio-ahora-${ancho}`);
      await p.context().close();
    }
    correr(1700);
    const p = await abrir(`/estaciones/${id}`, 390);
    await expect.poll(() => p.locator("#ahora").textContent(), { timeout: 20_000 }).toMatch(/no consigue bajar la temperatura/);
    await sinDesborde(p);
    await captura(p, "frio-sin-efecto-390");
    await p.context().close();
  });

  it("la placa enseña su salida, y el configurador la añade con su relé", async () => {
    const placa = await abrir(`/estaciones/${e.estaciones.caja1.id}/composicion`);
    await expect.poll(() => placa.locator("main").textContent(), { timeout: 20_000 }).toMatch(/[Aa]parato de frío/);
    expect(await placa.locator("#composicion-aparato-nevera").inputValue()).toBe("compresor");
    await captura(placa, "frio-placa-1280");
    await placa.context().close();
    const p = await abrir("/referencia/cableado");
    await p.locator('select[name="nueva"]').selectOption("frio");
    await p.locator('button[value="anadir"]').click();
    await expect.poll(() => p.locator("main").textContent(), { timeout: 20_000 }).toContain("una temperatura máxima en las consignas");
    await captura(p, "frio-cableado-1280");
    await p.context().close();
  });

  it("la caja que no lo lleva no enseña nada", async () => {
    const c = await abrir(`/estaciones/${e.estaciones.caja2.id}/configuracion`);
    await c.locator("#funciones").waitFor({ timeout: 20_000 });
    expect(await c.locator('[data-funcion="frio"]').count()).toBe(0);
    await c.context().close();
  });
});
