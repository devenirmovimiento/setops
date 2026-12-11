// El tablero de cultivos por fase (/flujo) en un navegador de verdad (Chromium de Playwright),
// contra la web compilada: cambiar de fase arrastrando la tarjeta a otra columna, con el
// teclado («Pasar a…» y el modal de confirmación) y sin JavaScript (el formulario va directo a
// la acción). En los tres casos el cultivo acaba en la columna nueva y en la fase de su receta
// que cae en ella, igual que desde su página. Si no hay Chromium instalado
// (`npx playwright install chromium`), se salta.

import { type Browser, type Page } from "playwright-core";
import { abrirNavegador } from "./navegador";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { crearCultivoConReceta } from "../../src/lib/recetas";
import { arrancarEntorno, type EntornoE2E } from "./entorno";

const navegador: Browser | null = await abrirNavegador(import.meta.url);
const GIRGOLA = "predefinida:girgola";
const ZONA = "Europe/Madrid";

let e: EntornoE2E;
const ids: Record<string, number> = {};

beforeAll(async () => {
  if (!navegador) return;
  e = await arrancarEntorno([{ nombre: "caja1" }, { nombre: "caja2" }, { nombre: "caja3" }], (db, estaciones) => {
    const ahora = Math.floor(Date.now() / 1000);
    // Tres cultivos en incubación, cada uno en su caja (todos mandan en sus consignas).
    for (const [nombre, caja] of [
      ["Arrastrado", "caja1"],
      ["Con teclado", "caja2"],
      ["Sin JavaScript", "caja3"],
    ] as const) {
      ids[nombre] = crearCultivoConReceta(estaciones[caja].id, { nombre, inicio: ahora - 86_400 }, GIRGOLA, ZONA, ahora, db).cultivo.id;
    }
  });
});

afterAll(async () => {
  await navegador?.close();
  await e?.parar();
});

/** La columna en la que está la tarjeta de un cultivo, leída del HTML del servidor. */
async function columnaDe(nombre: string): Promise<string | null> {
  const html = await (await e.pedir("/flujo")).text();
  for (const m of html.matchAll(/<section [^>]*data-columna="([^"]+)"[^>]*>([\s\S]*?)<\/section>/g)) {
    if (m[2].includes(`data-cultivo="${nombre}"`)) return m[1];
  }
  return null;
}

async function abrir(javaScript = true): Promise<Page> {
  const contexto = await navegador!.newContext({ viewport: { width: 1280, height: 900 }, locale: "es-ES", javaScriptEnabled: javaScript });
  const p = await contexto.newPage();
  await p.goto(`${e.url}/flujo`);
  if (javaScript) await p.waitForLoadState("networkidle");
  return p;
}

describe.skipIf(!navegador)("tablero de cultivos por fase", () => {
  it("los tres empiezan en incubación", async () => {
    expect(await columnaDe("Arrastrado")).toBe("incubacion");
    expect(await columnaDe("Con teclado")).toBe("incubacion");
    expect(await columnaDe("Sin JavaScript")).toBe("incubacion");
  });

  it("arrastrando la tarjeta a otra columna, con la confirmación de siempre", { timeout: 60_000 }, async () => {
    const p = await abrir();
    const tarjeta = p.locator('li[data-cultivo="Arrastrado"]');
    await tarjeta.dragTo(p.locator('section[data-soltar-columna="fructificacion"]'));
    const dialogo = p.locator("dialog[data-dialogo-confirmar]");
    await expect.poll(() => dialogo.isVisible()).toBe(true);
    expect(await dialogo.locator("h2").textContent()).toBe("¿Pasar «Arrastrado» a la fase «Fructificación»?");
    await dialogo.locator("[data-confirmar]").click();
    const resultado = p.locator("[data-resultado-arrastre]");
    await expect.poll(() => resultado.textContent(), { timeout: 15_000 }).toContain("Pasa a «Fructificación»");
    expect(await columnaDe("Arrastrado")).toBe("fructificacion");
    await p.context().close();
  });

  it("con el teclado: «Pasar a…», elegir la fase y confirmar en el modal", { timeout: 60_000 }, async () => {
    const p = await abrir();
    const tarjeta = p.locator('li[data-cultivo="Con teclado"]');
    await tarjeta.locator("summary").focus();
    await p.keyboard.press("Enter");
    const select = tarjeta.locator('select[name="destino"]');
    await select.focus();
    await select.selectOption(`${GIRGOLA}#1`);
    await p.keyboard.press("Tab");
    await p.keyboard.press("Enter");
    const dialogo = p.locator("dialog[data-dialogo-confirmar]");
    await expect.poll(() => dialogo.isVisible()).toBe(true);
    expect(await dialogo.locator("h2").textContent()).toBe("¿Pasar «Con teclado» a la fase «Fructificación»?");
    // Cancelar tiene el foco: Tab lleva a confirmar.
    await p.keyboard.press("Tab");
    await p.keyboard.press("Enter");
    const resultado = p.locator("[data-resultado-arrastre]");
    await expect.poll(() => resultado.textContent(), { timeout: 15_000 }).toContain("Pasa a «Fructificación»");
    expect(await columnaDe("Con teclado")).toBe("fructificacion");
    await p.context().close();
  });

  it("sin JavaScript: el «Pasar a…» envía el formulario y la página vuelve con el cultivo en su columna nueva", { timeout: 60_000 }, async () => {
    const p = await abrir(false);
    const tarjeta = p.locator('li[data-cultivo="Sin JavaScript"]');
    await tarjeta.locator("summary").click();
    await tarjeta.locator('select[name="destino"]').selectOption(`${GIRGOLA}#1`);
    await Promise.all([p.waitForLoadState("load"), tarjeta.locator('button[type="submit"]').click()]);
    await expect.poll(() => columnaDe("Sin JavaScript"), { timeout: 15_000 }).toBe("fructificacion");
    await p.context().close();
  });
});
