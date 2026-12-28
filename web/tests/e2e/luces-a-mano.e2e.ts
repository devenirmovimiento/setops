// Encender una luz a mano desde «Ahora» y desde su menú (capacidad `luces_a_mano`, firmware 0.46.0), en
// un navegador de verdad. Si no hay Chromium instalado, se salta. Con SETOPS_E2E_CAPTURAS=<carpeta>,
// deja una captura.

import type { Browser, Page } from "playwright-core";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { arrancarEntorno, type EntornoE2E } from "./entorno";
import { abrirNavegador } from "./navegador";

const navegador: Browser | null = await abrirNavegador(import.meta.url);
const carpeta = process.env.SETOPS_E2E_CAPTURAS;
const CLAVE = "clave-de-la-caja";
const LUCES = [
  { id: "luz_azul", funcion: "luz", pin: 13, conmutador: "mosfet", pidePwm: true },
  { id: "luz_roja", funcion: "luz", pin: 16, conmutador: "mosfet", pidePwm: true },
  { id: "luz_calida", funcion: "luz", pin: 17, conmutador: "mosfet", pidePwm: true },
  { id: "luz_fria", funcion: "luz", pin: 18, conmutador: "mosfet" },
] as const;

let e: EntornoE2E;

beforeAll(async () => {
  if (!navegador) return;
  e = await arrancarEntorno([
    { nombre: "caja1", salidasExtra: [...LUCES], claveOta: CLAVE },
    { nombre: "caja2", salidasExtra: [...LUCES], claveOta: CLAVE, sinLucesAMano: true },
  ]);
});
afterAll(async () => {
  await navegador?.close();
  await e?.parar();
});

async function abrir(caja: "caja1" | "caja2", ancho = 1280): Promise<Page> {
  const contexto = await navegador!.newContext({ viewport: { width: ancho, height: 900 }, locale: "es-ES" });
  const p = await contexto.newPage();
  await p.goto(`${e.url}/estaciones/${e.estaciones[caja].id}`, { waitUntil: "networkidle" });
  return p;
}
const luces = () => e.estaciones.caja1.sim.estacion.lucesAMano();

describe.skipIf(!navegador)("luces a mano", () => {
  it("se enciende la que se quiera, con el tiempo y el brillo elegidos, y se devuelven todas a su horario", async () => {
    const p = await abrir("caja1");
    const f = p.locator('form[data-formulario="luces-a-mano"]');
    await f.getByLabel("Durante").selectOption({ label: "1 hora" });
    await f.getByLabel("Brillo").fill("80");
    await f.locator('input[name="clave"]').fill(CLAVE);
    await f.locator('[data-luz-a-mano="luz_azul"] [data-opcion-luz="encendido"]').click();
    await expect.poll(() => luces().luz_azul).toMatchObject({ modo: "encendido", brillo_pct: 80 });
    expect(luces().luz_azul.restante_s).toBeGreaterThan(3500);
    expect(luces().luz_roja.modo).toBe("auto");
    await expect.poll(() => f.locator('[data-luz-a-mano="luz_azul"] [aria-pressed="true"]').textContent()).toBe("Encender");
    await expect.poll(() => f.textContent()).toContain("durante 1 h; después vuelve sola a su horario");
    // La segunda, sin volver a elegir el tiempo ni escribir la contraseña.
    expect(await f.getByLabel("Durante").inputValue()).toBe("3600");
    expect(await f.getByLabel("Brillo").inputValue()).toBe("80");
    await f.locator('[data-luz-a-mano="luz_roja"] [data-opcion-luz="apagado"]').click();
    await expect.poll(() => luces().luz_roja.modo).toBe("apagado");
    await expect.poll(() => f.locator('[data-luz-a-mano="luz_roja"] [aria-pressed="true"]').allTextContents()).toEqual(["Apagar"]);
    await expect.poll(() => p.locator('[data-accion-caja="manual"]').textContent()).toMatch(/encendida a mano \(quedan/);
    if (carpeta) await p.waitForTimeout(600); // la transición de color de los botones
    if (carpeta) await p.screenshot({ path: `${carpeta}/luces-a-mano-1280.png`, fullPage: true });
    await f.locator('[data-luz-a-mano="todas"] [data-opcion-luz="auto"]').click();
    await expect.poll(() => Object.values(luces()).every((l) => l.modo === "auto")).toBe(true);
    await p.context().close();
  });

  it("también desde el menú de una luz, y cabe en el móvil", async () => {
    const p = await abrir("caja1", 390);
    if (carpeta) await p.locator('form[data-formulario="luces-a-mano"]').screenshot({ path: `${carpeta}/luces-a-mano-390.png` });
    await p.locator('[data-abrir-menu-salida="luz_fria"]').click();
    const menu = p.locator('[data-panel-salida="luz_fria"]:popover-open');
    if (carpeta) await menu.screenshot({ path: `${carpeta}/luces-menu-390.png` });
    await menu.locator('[data-opcion-luz="encendido"]').click();
    await expect.poll(() => luces().luz_fria).toMatchObject({ modo: "encendido", brillo_pct: 100 });
    expect(await p.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
    await p.context().close();
  });

  it("con un firmware anterior no sale la tarjeta y el menú dice qué falta", async () => {
    const p = await abrir("caja2");
    expect(await p.locator('form[data-formulario="luces-a-mano"]').count()).toBe(0);
    await p.locator('[data-abrir-menu-salida="luz_fria"]').click();
    expect(await p.locator('[data-panel-salida="luz_fria"]:popover-open').textContent()).toContain("firmware 0.46.0");
    await p.context().close();
  });
});
