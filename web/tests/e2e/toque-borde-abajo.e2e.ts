// En el móvil, con un campo enfocado la navegación de abajo se oculta (acciones-rapidas.css). Tocar
// un botón que está en el borde de abajo le quita el foco al campo antes de levantar el dedo: la
// navegación no puede volver en ese momento, ni «Aplicar a la estación» moverse, porque el toque se
// perdería. Con ratón, con una pulsación larga y con el dedo. Si no hay Chromium, se salta.

import type { Browser, Locator, Page } from "playwright-core";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { arrancarEntorno, type EntornoE2E } from "./entorno";
import { abrirNavegador } from "./navegador";

const navegador: Browser | null = await abrirNavegador(import.meta.url);
const LUCES = [
  { id: "luz_azul", funcion: "luz", pin: 13, conmutador: "mosfet", pidePwm: true },
  { id: "luz_roja", funcion: "luz", pin: 16, conmutador: "mosfet", pidePwm: true },
] as const;
const ALTO = 900;

let e: EntornoE2E;

beforeAll(async () => {
  if (!navegador) return;
  e = await arrancarEntorno([{ nombre: "caja1", salidasExtra: [...LUCES], claveOta: "clave-de-la-caja" }]);
});
afterAll(async () => {
  await navegador?.close();
  await e?.parar();
});

async function abrir(ruta: string, reducedMotion: "reduce" | "no-preference" = "no-preference"): Promise<Page> {
  const contexto = await navegador!.newContext({ viewport: { width: 390, height: ALTO }, hasTouch: true, locale: "es-ES", reducedMotion });
  const p = await contexto.newPage();
  p.setDefaultTimeout(8000);
  await p.goto(`${e.url}/estaciones/${e.estaciones.caja1.id}${ruta}`, { waitUntil: "networkidle" });
  return p;
}

const PULSAR = {
  "con ratón": (p: Page, x: number, y: number) => p.mouse.click(x, y),
  "con una pulsación larga": (p: Page, x: number, y: number) => p.mouse.click(x, y, { delay: 900 }),
  "con el dedo": (p: Page, x: number, y: number) => p.touchscreen.tap(x, y),
};
const FORMAS = Object.keys(PULSAR) as (keyof typeof PULSAR)[];

const navegacion = (p: Page) => p.locator('nav[aria-label="Principal"]');

/** Un punto del botón junto a su borde de abajo, que tiene que caer en la franja de la navegación y estar a la vista. */
async function puntoEnElBorde(boton: Locator): Promise<[number, number]> {
  const r = (await boton.boundingBox())!;
  const [x, y] = [r.x + r.width / 2, r.y + r.height - 6];
  expect(y).toBeGreaterThan(ALTO - 56);
  expect(y).toBeLessThan(ALTO);
  expect(await boton.evaluate((b, [x, y]) => b.contains(document.elementFromPoint(x, y)), [x, y] as const)).toBe(true);
  return [x, y];
}

describe.skipIf(!navegador)("tocar un botón del borde de abajo con un campo enfocado, a 390 px", () => {
  it.each(FORMAS)("«Encender» una luz se envía al primer toque, %s", async (forma) => {
    const p = await abrir("");
    const f = p.locator('form[data-formulario="luces-a-mano"]');
    await f.locator("summary").first().click();
    await f.getByLabel("Brillo").fill("35");
    await expect.poll(() => navegacion(p).isVisible()).toBe(false);
    const boton = f.locator('[data-luz-a-mano="luz_roja"] [data-opcion-luz="encendido"]');
    await boton.evaluate((b) => window.scrollBy({ top: b.getBoundingClientRect().bottom - window.innerHeight + 4, behavior: "instant" }));
    await PULSAR[forma](p, ...(await puntoEnElBorde(boton)));
    // La orden llegó: pide la contraseña para esa luz.
    await f.locator('input[name="clave"]').waitFor();
    expect(await f.locator("[data-repetir-orden]").textContent()).toBe("Encender luz roja");
    await p.context().close();
  });

  it.each(FORMAS)("«Deshacer cambios» de la barra de aplicar no se va de debajo, %s", async (forma) => {
    const p = await abrir("/configuracion");
    const f = p.locator('form[data-formulario="aplicar"]').first();
    const campo = f.locator('input[inputmode="decimal"]').first();
    await campo.evaluate((c) => c.scrollIntoView({ block: "start", behavior: "instant" }));
    const antes = await campo.inputValue();
    await campo.fill(String(Number(antes.replace(",", ".")) - 1));
    const barra = f.locator("[data-barra-aplicar]");
    await expect.poll(() => barra.getAttribute("data-pendiente")).not.toBeNull();
    await PULSAR[forma](p, ...(await puntoEnElBorde(barra.getByRole("button", { name: "Deshacer cambios" }))));
    await expect.poll(() => campo.inputValue()).toBe(antes);
    await p.context().close();
  });

  it.each(["no-preference", "reduce"] as const)("la navegación vuelve sola al soltar y sigue funcionando (movimiento: %s)", async (movimiento) => {
    const p = await abrir("", movimiento);
    const f = p.locator('form[data-formulario="luces-a-mano"]');
    await f.locator("summary").first().click();
    await f.getByLabel("Brillo").focus();
    await expect.poll(() => navegacion(p).isVisible()).toBe(false);
    // Una pulsación en un sitio cualquiera, sostenida: no vuelve hasta que se suelta.
    await p.mouse.move(195, 300);
    await p.evaluate(() => (document.activeElement as HTMLElement).blur());
    await p.mouse.down();
    await p.waitForTimeout(600);
    expect(await navegacion(p).isVisible()).toBe(false);
    await p.mouse.up();
    await expect.poll(() => navegacion(p).isVisible()).toBe(true);
    // Con la navegación a la vista, pulsar no la esconde, y sus enlaces van al primer toque.
    const tareas = navegacion(p).locator('[data-destino="tareas"]');
    const r = (await tareas.boundingBox())!;
    await p.mouse.move(r.x + r.width / 2, r.y + r.height / 2);
    await p.mouse.down();
    await p.waitForTimeout(600);
    expect(await navegacion(p).isVisible()).toBe(true);
    await p.mouse.up();
    await p.waitForURL(/\/tareas/);
    await p.context().close();
  });
});
