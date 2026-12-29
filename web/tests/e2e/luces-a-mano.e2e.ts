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
    { nombre: "caja3", salidasExtra: [LUCES[3]], claveOta: CLAVE },
    { nombre: "caja4", salidasExtra: [...LUCES], claveOta: CLAVE },
  ]);
});
afterAll(async () => {
  await navegador?.close();
  await e?.parar();
});

type Caja = "caja1" | "caja2" | "caja3" | "caja4";
async function abrir(caja: Caja, ancho = 1280, javaScriptEnabled = true): Promise<Page> {
  const contexto = await navegador!.newContext({ viewport: { width: ancho, height: 900 }, locale: "es-ES", javaScriptEnabled });
  const p = await contexto.newPage();
  p.setDefaultTimeout(8000);
  await p.goto(`${e.url}/estaciones/${e.estaciones[caja].id}`, { waitUntil: "networkidle" });
  return p;
}
const luces = (caja: Caja = "caja1") => e.estaciones[caja].sim.estacion.lucesAMano();

describe.skipIf(!navegador)("luces a mano", () => {
  it("se enciende la que se quiera, con el tiempo y el brillo elegidos, y se devuelven todas a su horario", async () => {
    const p = await abrir("caja1");
    const f = p.locator('form[data-formulario="luces-a-mano"]');
    // Plegada, en una línea.
    expect(await f.locator("[data-resumen-luces]").textContent()).toBe("Todas siguen su horario");
    expect(await f.getByLabel("Durante").isVisible()).toBe(false);
    if (carpeta) await p.locator("#luces-a-mano").screenshot({ path: `${carpeta}/luces-plegada-1280.png` });
    await f.locator("summary").first().click();
    await f.getByLabel("Durante").selectOption({ label: "1 hora" });
    await f.getByLabel("Brillo").fill("80");
    expect(await f.textContent()).toContain("Solo en las que se regulan");
    // La contraseña, al pulsar; Intro repite esa orden, con lo elegido.
    expect(await f.locator('input[name="clave"]').count()).toBe(0);
    await f.locator('[data-luz-a-mano="luz_azul"] [data-opcion-luz="encendido"]').click();
    const clave = f.locator('input[name="clave"]');
    await clave.waitFor();
    expect(luces().luz_azul.modo).toBe("auto");
    expect(await f.locator("[data-repetir-orden]").textContent()).toBe("Encender luz azul");
    expect(await f.locator('[data-resultado="mal"]').count()).toBe(0);
    await expect.poll(() => clave.evaluate((c) => c === document.activeElement)).toBe(true);
    expect((await clave.boundingBox())!.width).toBeLessThan(400);
    // El foco la deja a la vista, no debajo de la cabecera fija.
    expect(
      await clave.evaluate((c) => {
        const r = c.getBoundingClientRect();
        return document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2) === c;
      }),
    ).toBe(true);
    if (carpeta) await p.locator("#luces-a-mano").screenshot({ path: `${carpeta}/luces-clave-1280.png` });
    await clave.fill("no-es-esta-clave");
    await clave.press("Enter");
    await expect.poll(() => f.locator('[data-resultado="mal"]').count()).toBe(1);
    expect(await f.getByLabel("Durante").inputValue()).toBe("3600");
    await clave.fill(CLAVE);
    await clave.press("Enter");
    await expect.poll(() => luces().luz_azul).toMatchObject({ modo: "encendido", brillo_pct: 80 });
    expect(luces().luz_azul.restante_s).toBeGreaterThan(3500);
    expect(luces().luz_roja.modo).toBe("auto");
    await expect.poll(() => f.locator('[data-luz-a-mano="luz_azul"] [aria-pressed="true"]').textContent()).toBe("Encender");
    await expect.poll(() => f.textContent()).toContain("durante 1 h; después vuelve sola a su horario");
    expect(await f.locator("[data-resumen-luces]").textContent()).toBe("Luz azul encendida, quedan 1 h");
    expect(await f.locator('[data-clave="pedida"]').count()).toBe(0);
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
    const tarjeta = p.locator("#luces-a-mano");
    if (carpeta) await tarjeta.screenshot({ path: `${carpeta}/luces-a-mano-390.png` });
    // Plegada: el título y su resumen, en la misma línea.
    const [titulo, resumen] = [await tarjeta.locator("h3").boundingBox(), await tarjeta.locator("[data-resumen-luces]").boundingBox()];
    expect(Math.abs(titulo!.y - resumen!.y)).toBeLessThan(10);
    await p.locator('[data-abrir-menu-salida="luz_fria"]').click();
    const menu = p.locator('[data-panel-salida="luz_fria"]:popover-open');
    if (carpeta) await menu.screenshot({ path: `${carpeta}/luces-menu-390.png` });
    await menu.locator('[data-opcion-luz="encendido"]').click();
    await expect.poll(() => luces().luz_fria).toMatchObject({ modo: "encendido", brillo_pct: 100 });
    expect(await p.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
    await p.context().close();
  });

  it("sin JavaScript: pide la contraseña al pulsar y conserva lo elegido, hasta encenderla y devolverla", async () => {
    const p = await abrir("caja4", 390, false);
    const f = p.locator('form[data-formulario="luces-a-mano"]');
    await f.locator("summary").first().click();
    await f.getByLabel("Durante").selectOption({ label: "2 horas" });
    await f.getByLabel("Brillo").fill("35");
    await f.getByLabel("Brillo").blur(); // con el foco en un campo no está la barra de abajo, y al volver taparía el botón
    expect(await f.locator('input[name="clave"]').count()).toBe(0);
    await f.locator('[data-luz-a-mano="luz_roja"] [data-opcion-luz="encendido"]').click();
    await f.locator('input[name="clave"]').waitFor();
    expect(luces("caja4").luz_roja.modo).toBe("auto");
    expect(await f.getByLabel("Durante").inputValue()).toBe("7200");
    expect(await f.getByLabel("Brillo").inputValue()).toBe("35");
    if (carpeta) await p.locator("#luces-a-mano").screenshot({ path: `${carpeta}/luces-sin-js-390.png` });
    await f.locator('input[name="clave"]').fill(CLAVE);
    await f.locator('input[name="clave"]').press("Enter");
    await expect.poll(() => luces("caja4").luz_roja).toMatchObject({ modo: "encendido", brillo_pct: 35 });
    expect(luces("caja4").luz_roja.restante_s).toBeGreaterThan(7000);
    // Vuelve abierta, con el resultado, y ya no pide la contraseña.
    await expect.poll(() => f.locator("[data-resumen-luces]").textContent()).toBe("Luz roja encendida, quedan 2 h");
    expect(await f.locator('[data-resultado="bien"]').textContent()).toContain("durante 2 h");
    expect(await f.locator('[data-clave="pedida"]').count()).toBe(0);
    await f.locator('[data-luz-a-mano="luz_roja"] [data-opcion-luz="auto"]').click();
    await expect.poll(() => luces("caja4").luz_roja.modo).toBe("auto");
    await p.context().close();
  });

  it("con una sola luz, los botones a la vista y lo demás en «Opciones»; sin brillo si no se regula", async () => {
    for (const ancho of [390, 1280]) {
      const p = await abrir("caja3", ancho);
      const f = p.locator('form[data-formulario="luces-a-mano"]');
      expect(await f.locator('[data-opcion-luz="encendido"]').isVisible()).toBe(true);
      expect(await f.getByLabel("Durante").isVisible()).toBe(false);
      expect(await f.locator('input[name="brillo_pct"]').count()).toBe(0);
      if (carpeta) await p.locator("#luces-a-mano").screenshot({ path: `${carpeta}/luces-unica-${ancho}.png` });
      await f.locator("[data-opciones-luz] > summary").click();
      expect(await f.getByLabel("Durante").inputValue()).toBe("900");
      if (carpeta) await p.locator("#luces-a-mano").screenshot({ path: `${carpeta}/luces-unica-abierta-${ancho}.png` });
      expect(await p.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
      await p.context().close();
    }
  });

  it("el menú de una salida también pide la contraseña al pulsar; sin JavaScript, la enseña desde el principio", async () => {
    const p = await abrir("caja3", 390);
    await p.locator('[data-abrir-menu-salida="ventilador"]').click();
    const menu = p.locator('[data-panel-salida="ventilador"]:popover-open');
    expect(await menu.locator('input[name="clave"]').count()).toBe(0);
    await menu.locator('[data-opcion-manual="encendido"]').click();
    await menu.locator('input[name="clave"]').fill(CLAVE);
    if (carpeta) await menu.screenshot({ path: `${carpeta}/luces-menu-clave-390.png` });
    await menu.locator('input[name="recordar"]').uncheck();
    expect(await menu.locator("[data-repetir-orden]").textContent()).toBe("Ponerlo en «Encendido»");
    const caja = (await menu.boundingBox())!;
    expect(caja.y).toBeGreaterThanOrEqual(0);
    expect(caja.y + caja.height).toBeLessThanOrEqual(900);
    await menu.locator("[data-repetir-orden]").click();
    await expect.poll(() => e.estaciones.caja3.sim.estacion.estado().manual?.ventilador).toBe("encendido");
    await p.context().close();

    const s = await abrir("caja3", 1280, false);
    await s.locator('[data-abrir-menu-salida="ventilador"]').click();
    const sin = s.locator('[data-panel-salida="ventilador"]:popover-open');
    await sin.locator('input[name="clave"]').fill(CLAVE);
    await sin.locator('[data-opcion-manual="auto"]').click();
    await expect.poll(() => e.estaciones.caja3.sim.estacion.estado().manual?.ventilador).toBe("auto");
    await s.context().close();
  });

  it("con un firmware anterior no sale la tarjeta y el menú dice qué falta", async () => {
    const p = await abrir("caja2");
    expect(await p.locator('form[data-formulario="luces-a-mano"]').count()).toBe(0);
    await p.locator('[data-abrir-menu-salida="luz_fria"]').click();
    expect(await p.locator('[data-panel-salida="luz_fria"]:popover-open').textContent()).toContain("firmware 0.46.0");
    await p.context().close();
  });
});
