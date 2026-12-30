// El segundo sensor de clima (capacidad `clima_2`, firmware 0.48.0), en un navegador de verdad
// contra la web compilada: «Ahora» enseña lo que mide y cuánto se separa del principal,
// «Histórico» sus líneas, «Placa y composición» deja declararlo (y rechaza el que compartiría
// dirección) y darle su corrección; la caja que no lo lleva no enseña nada de esto. Si no hay
// Chromium instalado, se salta. Con SETOPS_E2E_CAPTURAS=<carpeta>, deja una captura de cada página.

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
      { nombre: "caja1", claveOta: CLAVE, clima2: { modelo: "sht31", sitio: "caja" } },
      { nombre: "caja2", claveOta: CLAVE },
      { nombre: "caja3", claveOta: CLAVE, sinClima2: true },
    ],
    (db, estaciones) => {
      const ahora_s = Math.floor(Date.now() / 60_000) * 60;
      for (const { id, sim } of Object.values(estaciones)) {
        const estado = structuredClone(sim.estacion.estado()) as EstadoEstacion;
        db.exec("BEGIN");
        for (let m = 6 * 60; m > 0; m--) {
          if (estado.sensores.clima_2) {
            const h = (estado.sensores.sht45.humedad_pct ?? 90) - 1.5;
            const t = (estado.sensores.sht45.temperatura_c ?? 21) + 0.2;
            estado.sensores.clima_2 = { ...estado.sensores.clima_2, ok: true, humedad_pct: h, temperatura_c: t, medido: { humedad_pct: h, temperatura_c: t } };
          }
          guardarLectura(id, estado, CONSIGNAS_DE_FABRICA, ahora_s - m * 60, null, db);
        }
        db.exec("COMMIT");
      }
    },
  );
  e.estaciones.caja1.sim.estacion.desviarClima2({ humedad_pct: -1.5, temperatura_c: 0.2 });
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
const abrirPlegables = (p: Page, selector: string) =>
  p.locator(selector).evaluate((s) => {
    for (let d = s.closest("details"); d; d = d.parentElement?.closest("details") ?? null) d.open = true;
  });

describe.skipIf(!navegador)("segundo sensor de clima", () => {
  it("«Ahora» enseña lo que mide y cuánto se separa del principal, también en un móvil", async () => {
    const id = e.estaciones.caja1.id;
    for (const ancho of [1280, 390, 320]) {
      const p = await abrir(`/estaciones/${id}`, ancho);
      const grupo = p.locator('#ahora [data-medida-clima-2="caja"]');
      await expect.poll(() => grupo.locator('[data-medida="humedad_2"]').textContent(), { timeout: 20_000 }).toMatch(/Humedad, segundo sensor[\s\S]*\d+(,\d)? %\s*\d(,\d)? puntos menos que el principal/);
      expect(await grupo.locator('[data-medida="temperatura_2"]').textContent()).toMatch(/Temperatura, segundo sensor\s*\d+(,\d)? °C\s*(\d(,\d)? °C (más|menos) que|igual que) el principal/);
      await sinDesborde(p);
      await captura(p, `clima-2-ahora-${ancho}`);
      await p.context().close();
    }
  });

  it("«Histórico» dibuja los dos sensores en la humedad y en una gráfica de temperatura", async () => {
    const p = await abrir(`/estaciones/${e.estaciones.caja1.id}/historico`);
    const graficas = p.locator('[data-graficas="historico"]');
    await expect.poll(() => graficas.textContent(), { timeout: 20_000 }).toContain("Temperatura: los dos sensores");
    expect(await graficas.textContent()).toMatch(/Sensor principal \(línea continua\)[\s\S]*Segundo sensor \(raya y punto\)/);
    expect(await graficas.locator('[data-serie="segunda"]').count()).toBeGreaterThanOrEqual(2);
    await sinDesborde(p);
    await captura(p, "clima-2-historico-1280");
    await p.context().close();
  });

  it("«Placa y composición» lo enseña, con su corrección propia", async () => {
    const p = await abrir(`/estaciones/${e.estaciones.caja1.id}/composicion`);
    await expect.poll(() => p.locator("[data-sensores]").textContent(), { timeout: 20_000 }).toMatch(/Segundo sensor de clima[\s\S]*0x45/);
    expect(await p.locator("#composicion-clima-2-modelo").inputValue()).toBe("sht31");
    expect(await p.locator("#composicion-clima-2-sitio").inputValue()).toBe("caja");
    await expect.poll(() => p.locator("main").textContent()).toContain("Corrección del segundo sensor");
    await captura(p, "clima-2-placa-1280");
    await p.context().close();
  });

  it("se declara con la contraseña, y el que compartiría dirección con el principal no se manda", async () => {
    const { id, sim } = e.estaciones.caja2;
    const p = await abrir(`/estaciones/${id}/composicion`, 390);
    const modelo = p.locator("#composicion-clima-2-modelo");
    await modelo.waitFor({ state: "attached", timeout: 20_000 });
    await abrirPlegables(p, "#composicion-clima-2-modelo");
    expect(await modelo.inputValue()).toBe("");
    expect(await p.locator("#composicion-clima-2-sitio").count()).toBe(0);
    // Dos BME280 contestarían en la misma dirección: el error sale junto al campo.
    await p.locator("#composicion-modelo-clima").selectOption("bme280");
    await modelo.selectOption("bme280");
    await expect.poll(() => p.locator("[data-clima-2]").textContent()).toMatch(/compartiría dirección I2C/);
    await p.locator("[data-clima-2]").scrollIntoViewIfNeeded();
    if (carpeta) await p.screenshot({ path: `${carpeta}/clima-2-misma-direccion-390.png` });
    await p.locator("#composicion-modelo-clima").selectOption("sht45");
    await modelo.selectOption("sht31");
    await p.locator("#composicion-clima-2-sitio").selectOption("exterior");
    await sinDesborde(p);
    await p.locator("#composicion-confirmar").check();
    await p.locator("#composicion-clave").fill(CLAVE);
    await captura(p, "clima-2-declarar-390");
    await p.locator("#composicion-clave").press("Enter");
    type Placa = { sensores: { clima_2?: { instalado?: boolean; modelo?: string; sitio?: string } } };
    await expect.poll(() => (sim.estacion.placa() as Placa).sensores.clima_2, { timeout: 25_000 }).toMatchObject({ modelo: "sht31", sitio: "exterior" });
    await p.context().close();
  });

  it("la caja que no lo lleva se ve como antes, y con un firmware anterior ni se ofrece", async () => {
    const sinEl = e.estaciones.caja3.id;
    const ahora = await abrir(`/estaciones/${sinEl}`);
    await ahora.locator("#ahora [data-medidas-caja]").waitFor({ timeout: 20_000 });
    expect(await ahora.locator("[data-medida-clima-2]").count()).toBe(0);
    await captura(ahora, "clima-2-sin-ahora-1280");
    const historico = await abrir(`/estaciones/${sinEl}/historico`);
    await historico.locator('[data-graficas="historico"]').waitFor();
    const texto = await historico.locator('[data-graficas="historico"]').textContent();
    expect(texto).not.toContain("los dos sensores");
    expect(texto).not.toContain("Segundo sensor");
    expect(await historico.locator('[data-serie="segunda"]').count()).toBe(0);
    const placa = await abrir(`/estaciones/${sinEl}/composicion`);
    await expect.poll(() => placa.locator("main").textContent(), { timeout: 20_000 }).toContain("SHT45");
    expect(await placa.locator("#composicion-clima-2-modelo").count()).toBe(0);
    expect(await placa.locator("main").textContent()).not.toContain("Segundo sensor");
    expect(await placa.locator("main").textContent()).not.toContain("segundo sensor");
    await captura(placa, "clima-2-sin-placa-1280");
  });
});
