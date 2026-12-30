// El aire de fuera (capacidad `aire_exterior`, firmware 0.49.0), en un navegador de verdad contra
// la web compilada: con el segundo sensor fuera de la caja y más agua en el aire de fuera que en
// el de dentro, «Ahora» dice con las cifras por qué no ventila y lo enseña junto a la lectura de
// fuera, también en un móvil. Si no hay Chromium instalado, se salta. Con
// SETOPS_E2E_CAPTURAS=<carpeta>, deja una captura de cada ancho.

import type { Browser, Page } from "playwright-core";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { MOTIVO_EXTERIOR_NO_AYUDA } from "@/lib/api-estacion/tipos";
import { arrancarEntorno, type EntornoE2E } from "./entorno";
import { abrirNavegador } from "./navegador";

const navegador: Browser | null = await abrirNavegador(import.meta.url);
const carpeta = process.env.SETOPS_E2E_CAPTURAS;

let e: EntornoE2E;

beforeAll(async () => {
  if (!navegador) return;
  // Fuera, 30 °C y 70 %: 21 g/m³, más agua que dentro aunque su humedad relativa sea menor.
  e = await arrancarEntorno([{ nombre: "caja1", clima2: { modelo: "bme280", sitio: "exterior" }, exterior: { temperatura_c: 30, humedad_pct: 70 } }]);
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
const sinDesborde = async (p: Page) =>
  expect(await p.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);

describe.skipIf(!navegador)("aire de fuera", () => {
  it("«Ahora» dice con las cifras por qué no ventila, y lo enseña junto a la lectura de fuera", async () => {
    const { id, sim } = e.estaciones.caja1;
    const estacion = sim.estacion;
    estacion.consignas.humedad.maxima_pct = 92;
    estacion.consignas.renovacion.regular = false;
    // Clavada por encima del máximo mientras se mira: el simulador sigue andando por su cuenta.
    const clavar = setInterval(() => {
      estacion.humedad_pct = 96;
      estacion.temperatura_c = 22;
      estacion.co2_ppm = 500;
    }, 100);
    try {
      await expect.poll(() => estacion.estado().actuadores.ventilador.motivo, { timeout: 20_000 }).toBe(MOTIVO_EXTERIOR_NO_AYUDA);
      for (const ancho of [1280, 390, 320]) {
        const p = await abrir(`/estaciones/${id}`, ancho);
        const fuera = p.locator('#ahora [data-medida-clima-2="exterior"]');
        await expect.poll(() => fuera.textContent(), { timeout: 20_000 }).toMatch(/\d+(,\d)? g\/m³ de agua; dentro, \d+(,\d)?: ventilar no secaría/);
        await expect.poll(async () => (await p.locator("main").textContent()) ?? "", { timeout: 20_000 }).toMatch(
          /pasa de su máximo de 92 %: fuera hay \d+(,\d)? g\/m³ de agua en el aire y dentro \d+(,\d)?/,
        );
        await sinDesborde(p);
        if (carpeta) await p.screenshot({ path: `${carpeta}/aire-exterior-ahora-${ancho}.png`, fullPage: true });
        await p.context().close();
      }
    } finally {
      clearInterval(clavar);
    }
  });
});
