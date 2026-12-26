// El sensor de luz BH1750 (capacidad `bh1750`, firmware 0.35.0), en un navegador de verdad contra
// la web compilada: «Ahora» enseña la luz medida y las horas de luz, «Histórico» su gráfica y la
// placa su fila, y la caja que no lo lleva no enseña nada de esto. Si no hay Chromium instalado, se
// salta. Con SETOPS_E2E_CAPTURAS=<carpeta>, deja una captura de cada página.

import type { Browser, Page } from "playwright-core";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { CONSIGNAS_DE_FABRICA } from "@/lib/api-estacion/consignas";
import type { EstadoEstacion } from "@/lib/api-estacion/tipos";
import { guardarLectura } from "@/lib/historico";
import { arrancarEntorno, type EntornoE2E } from "./entorno";
import { abrirNavegador } from "./navegador";

const navegador: Browser | null = await abrirNavegador(import.meta.url);
const carpeta = process.env.SETOPS_E2E_CAPTURAS;
const LUZ = { id: "luz_1", funcion: "luz", pin: 13, conmutador: "mosfet", pidePwm: true } as const;

let e: EntornoE2E;

beforeAll(async () => {
  if (!navegador) return;
  e = await arrancarEntorno(
    [
      { nombre: "caja1", salidasExtra: [LUZ], sensorLuz: true },
      { nombre: "caja2", salidasExtra: [LUZ] },
    ],
    (db, estaciones) => {
      const ahora_s = Math.floor(Date.now() / 60_000) * 60;
      for (const { id, sim } of Object.values(estaciones)) {
        const { luz } = sim.estacion.funciones;
        // Encendida casi todo el día, para que lo esté a cualquier hora a la que corra la prueba.
        Object.assign(luz, { encender_min: 0, apagar_min: 1439 });
        const estado = structuredClone(sim.estacion.estado()) as EstadoEstacion;
        db.exec("BEGIN");
        for (let m = 24 * 60; m > 0; m--) {
          // Seis horas de luz seguidas, que acaban hace seis.
          const encendida = m > 6 * 60 && m <= 12 * 60;
          if (estado.sensores.bh1750) estado.sensores.bh1750 = { ok: true, luz_lux: encendida ? 9000 : 2, edad_s: 1 };
          guardarLectura(id, estado, CONSIGNAS_DE_FABRICA, ahora_s - m * 60, { atomizador_a: 0, atomizador_b: 0, ventilador: 0, calentador: 0, extras: { luz_1: { funcion: "luz", fraccion: encendida ? 1 : 0, carga: null } } }, db);
        }
        db.exec("COMMIT");
      }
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

describe.skipIf(!navegador)("luz medida", () => {
  it("«Ahora» enseña la luz y las horas de luz, también en un móvil", async () => {
    const id = e.estaciones.caja1.id;
    for (const ancho of [1280, 390, 320]) {
      const p = await abrir(`/estaciones/${id}`, ancho);
      const luz = p.locator("#ahora [data-medida-luz]");
      await expect.poll(() => luz.locator('[data-medida="luz"]').textContent(), { timeout: 20_000 }).toMatch(/Luz medida\s*12\.003 lx/);
      expect(await luz.locator('[data-medida="horas-luz"]').textContent()).toMatch(/Horas de luz hoy\s*\d+,\d h/);
      await sinDesborde(p);
      await captura(p, `luz-ahora-${ancho}`);
      await p.context().close();
    }
  });

  it("«Histórico» tiene su gráfica con la franja de la luz, y la placa su fila", async () => {
    const id = e.estaciones.caja1.id;
    const p = await abrir(`/estaciones/${id}/historico`);
    await expect.poll(() => p.locator('[data-graficas="historico"]').textContent()).toContain("Luz medida");
    await captura(p, "luz-historico-1280");
    const placa = await abrir(`/estaciones/${id}/composicion`);
    await expect.poll(() => placa.locator("[data-sensores]").textContent(), { timeout: 20_000 }).toMatch(/BH1750.*I²C 0x23/s);
    await captura(placa, "luz-placa-1280");
  });

  it("la caja sin sensor no enseña nada de luz medida", async () => {
    const id = e.estaciones.caja2.id;
    const ahora = await abrir(`/estaciones/${id}`);
    await ahora.locator("#ahora [data-medidas-caja]").waitFor({ timeout: 20_000 });
    expect(await ahora.locator("[data-medida-luz]").count()).toBe(0);
    const historico = await abrir(`/estaciones/${id}/historico`);
    await historico.locator('[data-graficas="historico"]').waitFor();
    expect(await historico.locator('[data-graficas="historico"]').textContent()).not.toContain("Luz medida");
    const placa = await abrir(`/estaciones/${id}/composicion`);
    expect(await placa.locator("[data-sensores]").textContent()).not.toContain("BH1750");
  });
});
