// El riego por bomba (capacidad `riego`, firmware 0.37.0), en un navegador de verdad contra la web
// compilada: ponerlo en «Configuración» sin poder pasar los límites, verlo en «Ahora», quitar el
// bloqueo desde «Mantenimiento» con la contraseña y declarar la bandeja en el configurador. La caja sin
// bomba no enseña nada de esto. Si no hay Chromium instalado, se salta. Con
// SETOPS_E2E_CAPTURAS=<carpeta>, deja una captura de cada página.

import type { Browser, Page } from "playwright-core";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { arrancarEntorno, type EntornoE2E } from "./entorno";
import { abrirNavegador } from "./navegador";

const navegador: Browser | null = await abrirNavegador(import.meta.url);
const carpeta = process.env.SETOPS_E2E_CAPTURAS;
const CLAVE = "clave-de-pruebas";
const BOMBA = [{ id: "bomba_riego", funcion: "riego" as const, pin: 16 }];

let e: EntornoE2E;

beforeAll(async () => {
  if (!navegador) return;
  e = await arrancarEntorno([
    { nombre: "caja1", claveOta: CLAVE, salidasExtra: BOMBA, sondasSuelo: { suelo_1: 34 }, bandeja: 17 },
    { nombre: "caja2", claveOta: CLAVE, salidasExtra: BOMBA },
    { nombre: "caja3" },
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

describe.skipIf(!navegador)("riego", () => {
  it("se pone por humedad en «Configuración», sin poder pasar los límites", async () => {
    const { id, sim } = e.estaciones.caja1;
    const p = await abrir(`/estaciones/${id}/configuracion`, 390);
    const form = p.locator('[data-funcion="riego"]');
    await form.waitFor({ state: "attached", timeout: 20_000 });
    // En el móvil la sección va plegada.
    await form.evaluate((f) => {
      for (let d = f.closest("details"); d; d = d.parentElement?.closest("details") ?? null) d.open = true;
    });
    await form.locator("#riego-modo").selectOption("humedad");
    await form.locator("#riego-dosis").fill("200");
    // Fuera del tope: lo dice en el campo y no deja aplicarlo.
    await expect.poll(() => form.locator("#riego-dosis").getAttribute("aria-invalid"), { timeout: 10_000 }).toBe("true");
    expect(await form.getByRole("button", { name: /Aplicar/ }).isDisabled()).toBe(true);
    await captura(p, "riego-limite-390");
    expect(sim.estacion.funciones.riego).toMatchObject({ modo: "apagado", dosis_s: 30 });
    await form.locator("#riego-dosis").fill("45");
    await form.locator("#riego-umbral").fill("35");
    // La barra de «Aplicar» se mueve al salir de un campo: fuera antes de pulsarla con el ratón.
    await form.locator("#riego-umbral").blur();
    await form.getByRole("button", { name: /Aplicar/ }).click();
    await expect.poll(() => sim.estacion.funciones.riego, { timeout: 20_000 }).toMatchObject({ modo: "humedad", umbral_pct: 35, dosis_s: 45 });
    // Tras guardar, el desplegable sigue en lo guardado: el siguiente envío no apaga el riego.
    await expect.poll(() => form.textContent(), { timeout: 20_000 }).toContain("Guardado en");
    await p.waitForTimeout(500);
    expect(await form.locator("#riego-modo").inputValue()).toBe("humedad");
    // Lleva sonda y bandeja: ningún aviso de que falten.
    expect(await form.locator("[data-riego-sin-sonda], [data-riego-sin-bandeja], [data-riego-necesita-sonda]").count()).toBe(0);
    await sinDesborde(p);
    await captura(p, "riego-configuracion-390");
    await p.context().close();
  });

  it("por horario y sin sonda ni bandeja, avisa de lo que no podrá saber", async () => {
    const p = await abrir(`/estaciones/${e.estaciones.caja2.id}/configuracion`);
    const form = p.locator('[data-funcion="riego"]');
    await form.waitFor({ timeout: 20_000 });
    await form.locator("#riego-modo").selectOption("horario");
    await form.locator("[data-riego-sin-sonda]").waitFor();
    await form.locator("[data-riego-sin-bandeja]").waitFor();
    await form.locator("#riego-hora_1").fill("08:00");
    await captura(p, "riego-horario-1280");
    await p.context().close();
  });

  it("«Ahora» dice por qué no riega, y «Mantenimiento» quita el bloqueo con la contraseña", async () => {
    const { id, sim } = e.estaciones.caja1;
    sim.estacion.riego.causa = "sin_efecto";
    for (const ancho of [1280, 390, 320]) {
      const ahora = await abrir(`/estaciones/${id}`, ancho);
      await expect.poll(() => ahora.locator("#ahora").textContent(), { timeout: 20_000 }).toMatch(/[Bb]loqueado/);
      await sinDesborde(ahora);
      await captura(ahora, `riego-ahora-${ancho}`);
      await ahora.context().close();
    }
    const p = await abrir(`/estaciones/${id}/mantenimiento`, 390);
    const riego = p.locator("#riego");
    await riego.locator('[data-riego-bloqueado="sin_efecto"]').waitFor({ timeout: 20_000 });
    await captura(p, "riego-bloqueado-390");
    await riego.getByRole("button", { name: "Quitar el bloqueo" }).click();
    await p.locator("#riego-clave").fill(CLAVE);
    await captura(p, "riego-dialogo-390");
    await p.getByRole("button", { name: "Sí, lo he revisado: quitar" }).click();
    await expect.poll(() => sim.estacion.riego.causa, { timeout: 20_000 }).toBeNull();
    await expect.poll(() => riego.locator("[data-riego-bloqueado]").count(), { timeout: 20_000 }).toBe(0);
    await sinDesborde(p);
    await p.context().close();
  });

  it("la placa enseña la bomba y la bandeja, y el configurador la dibuja en su pin", async () => {
    const placa = await abrir(`/estaciones/${e.estaciones.caja1.id}/composicion`);
    await expect.poll(() => placa.locator("main").textContent(), { timeout: 20_000 }).toContain("Bandeja del riego");
    expect(await placa.locator("#composicion-pin-bandeja").inputValue()).toBe("17");
    await captura(placa, "riego-placa-1280");
    await placa.context().close();
    const p = await abrir("/referencia/cableado");
    await p.locator('select[name="ba"]').selectOption("17");
    await p.locator('select[name="ba"]').evaluate((s: HTMLSelectElement) => s.form!.requestSubmit());
    await expect.poll(() => p.url(), { timeout: 20_000 }).toContain("ba=17");
    await expect.poll(() => p.locator("main").textContent(), { timeout: 20_000 }).toMatch(/bandeja/i);
    await captura(p, "riego-cableado-1280");
    await p.context().close();
  });

  it("la caja sin bomba no enseña nada del riego", async () => {
    const { id } = e.estaciones.caja3;
    const p = await abrir(`/estaciones/${id}/mantenimiento`);
    expect(await p.locator("#riego").count()).toBe(0);
    const c = await abrir(`/estaciones/${id}/configuracion`);
    await c.locator("#funciones").waitFor({ timeout: 20_000 });
    expect(await c.locator('[data-funcion="riego"]').count()).toBe(0);
  });
});
