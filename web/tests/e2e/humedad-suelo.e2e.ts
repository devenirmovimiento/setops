// Las sondas de humedad del suelo (capacidad `suelo`, firmware 0.36.0), en un navegador de verdad
// contra la web compilada: «Ahora» enseña lo que miden, «Histórico» su gráfica, «Mantenimiento»
// el asistente de calibración de principio a fin, y «Placa y composición» y el configurador, su pin.
// La caja que no lleva ninguna no enseña nada de esto. Si no hay Chromium instalado, se salta. Con
// SETOPS_E2E_CAPTURAS=<carpeta>, deja una captura de cada página.

import type { Browser, Page } from "playwright-core";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { CONSIGNAS_DE_FABRICA } from "@/lib/api-estacion/consignas";
import type { EstadoEstacion } from "@/lib/api-estacion/tipos";
import { guardarLectura } from "@/lib/historico";
import { arrancarEntorno, type EntornoE2E } from "./entorno";
import { abrirNavegador } from "./navegador";

const navegador: Browser | null = await abrirNavegador(import.meta.url);
const carpeta = process.env.SETOPS_E2E_CAPTURAS;
const CLAVE = "clave-de-pruebas";

let e: EntornoE2E;

beforeAll(async () => {
  if (!navegador) return;
  e = await arrancarEntorno(
    [
      { nombre: "caja1", claveOta: CLAVE, sondasSuelo: { suelo_1: 34, suelo_2: 35 } },
      { nombre: "caja2", claveOta: CLAVE, sondasSuelo: { suelo_1: 34 }, sueloSinCalibrar: true },
      { nombre: "caja3" },
    ],
    (db, estaciones) => {
      const ahora_s = Math.floor(Date.now() / 60_000) * 60;
      const { id, sim } = estaciones.caja1;
      const estado = structuredClone(sim.estacion.estado()) as EstadoEstacion;
      db.exec("BEGIN");
      for (let m = 24 * 60; m > 0; m--) {
        estado.sensores.suelo_1!.humedad_pct = 60 + m / 100;
        estado.sensores.suelo_2!.humedad_pct = 45 + m / 200;
        guardarLectura(id, estado, CONSIGNAS_DE_FABRICA, ahora_s - m * 60, { atomizador_a: 0, atomizador_b: 0, ventilador: 0, calentador: 0 }, db);
      }
      db.exec("COMMIT");
    },
  );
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

describe.skipIf(!navegador)("humedad del suelo", () => {
  it("«Ahora» enseña las dos sondas, también en un móvil", async () => {
    for (const ancho of [1280, 390, 320]) {
      const p = await abrir(`/estaciones/${e.estaciones.caja1.id}`, ancho);
      const suelo = p.locator("#ahora [data-medida-suelo]");
      await expect.poll(() => suelo.textContent(), { timeout: 20_000 }).toMatch(/Humedad del suelo\s*70.*Humedad del suelo 2\s*5[45]/s);
      await sinDesborde(p);
      await captura(p, `suelo-ahora-${ancho}`);
      await p.context().close();
    }
  });

  it("«Histórico» tiene su gráfica con las dos sondas, y la placa sus filas y sus pines", async () => {
    const { id } = e.estaciones.caja1;
    const p = await abrir(`/estaciones/${id}/historico`);
    await expect.poll(() => p.locator('[data-graficas="historico"]').textContent()).toMatch(/Humedad del suelo.*Sonda 2/s);
    await captura(p, "suelo-historico-1280");
    const placa = await abrir(`/estaciones/${id}/composicion`);
    await expect.poll(() => placa.locator("[data-sensores]").textContent(), { timeout: 20_000 }).toMatch(/GPIO 34 \(analógica\).*GPIO 35 \(analógica\)/s);
    expect(await placa.locator("#composicion-pin-suelo_1").inputValue()).toBe("34");
    expect(await placa.locator("#composicion-pin-suelo_1 option").allTextContents()).toContain("No la lleva");
    await captura(placa, "suelo-placa-1280");
  });

  it("el asistente calibra una sonda: al aire, en agua y guardar", async () => {
    const { id, sim } = e.estaciones.caja2;
    const { suelo } = sim.estacion;
    const p = await abrir(`/estaciones/${id}/mantenimiento`, 390);
    const form = p.locator('[data-calibrar-suelo="suelo_1"]');
    await expect.poll(() => p.locator('[data-sonda-suelo="suelo_1"]').textContent(), { timeout: 20_000 }).toContain("sin calibrar");
    suelo.poner("aire");
    await form.getByRole("button", { name: "Medir al aire" }).click();
    await expect.poll(() => form.getAttribute("data-paso"), { timeout: 20_000 }).toBe("mojado");
    suelo.poner("agua");
    await form.getByRole("button", { name: "Medir en agua" }).click();
    await expect.poll(() => form.getAttribute("data-paso"), { timeout: 20_000 }).toBe("guardar");
    expect(await form.locator("[data-puntos-suelo]").textContent()).toMatch(/2\.?750 mV.*1\.?300 mV/s);
    expect(suelo.calibraciones.suelo_1).toBeNull();
    await sinDesborde(p);
    await captura(p, "suelo-asistente-390");
    await form.locator('input[name="clave"]').fill(CLAVE);
    await form.getByRole("button", { name: "Guardar la calibración" }).click();
    await expect.poll(() => form.textContent(), { timeout: 20_000 }).toContain("calibrada: 2750 mV al aire y 1300 mV en agua");
    expect(suelo.calibraciones.suelo_1).toEqual({ seco_mv: 2750, mojado_mv: 1300 });
    suelo.poner("tierra");
    await expect.poll(() => p.locator('[data-sonda-suelo="suelo_1"]').textContent(), { timeout: 20_000 }).toMatch(/\d %/);
    await captura(p, "suelo-calibrada-390");
  });

  it("el configurador dibuja cada sonda en el pin elegido", async () => {
    const p = await abrir("/referencia/cableado");
    await p.locator('select[name="s1"]').selectOption("34");
    await captura(p, "suelo-configurador-1280");
    await p.locator('select[name="s1"]').evaluate((s: HTMLSelectElement) => s.form!.requestSubmit());
    await expect.poll(() => p.url(), { timeout: 20_000 }).toContain("s1=34");
    await expect.poll(() => p.locator("main").textContent(), { timeout: 20_000 }).toContain("GPIO 34 (ADC1)");
    await captura(p, "suelo-cableado-1280");
  });

  it("la caja sin sondas no enseña nada de humedad del suelo", async () => {
    const { id } = e.estaciones.caja3;
    const ahora = await abrir(`/estaciones/${id}`);
    await ahora.locator("#ahora [data-medidas-caja]").waitFor({ timeout: 20_000 });
    expect(await ahora.locator("[data-medida-suelo]").count()).toBe(0);
    const mantenimiento = await abrir(`/estaciones/${id}/mantenimiento`);
    expect(await mantenimiento.locator("#suelo").count()).toBe(0);
    const historico = await abrir(`/estaciones/${id}/historico`);
    await historico.locator('[data-graficas="historico"]').waitFor();
    expect(await historico.locator('[data-graficas="historico"]').textContent()).not.toContain("Humedad del suelo");
  });
});
