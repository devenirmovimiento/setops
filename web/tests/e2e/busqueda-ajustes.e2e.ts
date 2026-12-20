// El buscador encuentra los ajustes de cada estación (src/lib/busqueda-ajustes.ts) en un navegador
// de verdad (Chromium de Playwright, `playwright-core`), contra la web compilada y una estación
// simulada: «sonda» en `/buscar` y en la paleta lleva a «Instalación» de la caja, y la sección
// llega abierta (es un `<details>`: lo abre el ancla, `AbrirPlegada`), en escritorio y a 390 px,
// donde «Configuración» es un acordeón. Si no hay Chromium instalado
// (`npx playwright install chromium`), se salta.

import { type Browser, type BrowserContext, type Page } from "playwright-core";
import { abrirNavegador } from "./navegador";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { arrancarEntorno, type EntornoE2E } from "./entorno";

const navegador: Browser | null = await abrirNavegador(import.meta.url);

let e: EntornoE2E;
let estacion = 0;
const contextos: Record<"escritorio" | "movil", BrowserContext | null> = { escritorio: null, movil: null };

beforeAll(async () => {
  if (!navegador) return;
  e = await arrancarEntorno([{ nombre: "caja1" }]);
  estacion = e.estaciones.caja1.id;
  contextos.escritorio = await navegador.newContext({ viewport: { width: 1280, height: 900 }, locale: "es-ES" });
  contextos.movil = await navegador.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, locale: "es-ES" });
});

afterAll(async () => {
  await contextos.escritorio?.close();
  await contextos.movil?.close();
  await navegador?.close();
  await e?.parar();
});

async function abrir(ctx: BrowserContext, ruta: string): Promise<Page> {
  const p = await ctx.newPage();
  await p.goto(`${e.url}${ruta}`);
  await p.waitForLoadState("networkidle");
  return p;
}

/** Ha llegado a «Instalación» de la caja y la sección se ve abierta. */
async function comprobarInstalacionAbierta(p: Page): Promise<void> {
  await p.waitForURL((u) => u.pathname === `/estaciones/${estacion}/configuracion` && u.hash === "#instalacion");
  const plegable = p.locator('details[data-plegable="instalacion"]');
  await expect.poll(() => plegable.evaluate((d) => (d as HTMLDetailsElement).open)).toBe(true);
  // Lo de dentro se ve: el formulario de la instalación.
  await expect.poll(() => p.locator("#instalacion").isVisible()).toBe(true);
}

describe.skipIf(!navegador).each(["escritorio", "movil"] as const)("buscar «sonda» (%s)", (donde) => {
  it("en /buscar, el resultado de «Ajustes» lleva a Instalación con la sección abierta", async () => {
    const p = await abrir(contextos[donde]!, "/buscar?q=sonda");
    const enlace = p.locator('[data-grupo="ajuste"] a').first();
    expect(await enlace.getAttribute("href")).toBe(`/estaciones/${estacion}/configuracion#instalacion`);
    expect(await enlace.textContent()).toContain("Instalación de caja1");
    // «Ajustes» va por encima de «Páginas».
    const grupos = await p.locator("[data-grupo]").evaluateAll((g) => g.map((x) => x.getAttribute("data-grupo")));
    expect(grupos[0]).toBe("ajuste");
    await enlace.click();
    await comprobarInstalacionAbierta(p);
    await p.close();
  });

  it("en la paleta, Intro sobre el resultado lleva a Instalación con la sección abierta", async () => {
    const p = await abrir(contextos[donde]!, "/");
    await p.keyboard.press("Control+k");
    const paleta = p.locator("dialog[data-paleta]");
    await paleta.waitFor();
    await p.keyboard.type("sonda");
    const opcion = paleta.locator('[data-grupo="ajuste"] [role="option"]').first();
    await opcion.waitFor();
    expect(await opcion.getAttribute("href")).toBe(`/estaciones/${estacion}/configuracion#instalacion`);
    // La primera opción, activa: el grupo «Ajustes» es el primero.
    expect(await opcion.getAttribute("aria-selected")).toBe("true");
    await p.keyboard.press("Enter");
    await comprobarInstalacionAbierta(p);
    await p.close();
  });
});
