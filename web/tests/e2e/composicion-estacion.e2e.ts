// «Placa y composición» de una estación en el móvil (`npm run test:e2e`): con Chromium de
// Playwright sobre la web en modo demo.
//
// - a 390 px, cada sección es un panel del acordeón con su resumen junto al título («Salidas» y
//   «Sensores», abiertas), la página mide menos de 6 000 px al cargar, los atajos «Más abajo:»
//   no salen y cada ficha de salida deja lo secundario tras «Más datos»;
// - a 390 px, `#correccion` carga con «Corrección del SHT45» abierta, y un enlace a un ancla de
//   dentro abre su panel;
// - a 1440 px, como antes: todas las secciones abiertas con su título, sin resúmenes ni «Más datos».
//
// Si no hay Chromium instalado (`npx playwright install chromium`), se salta.

import { mkdtempSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { type Browser, type Page } from "playwright-core";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { abrirNavegador } from "./navegador";
import { arrancarEntorno, type EntornoE2E } from "./entorno";

const navegador: Browser | null = await abrirNavegador(import.meta.url);

const carpeta = mkdtempSync(path.join(os.tmpdir(), "setops-e2e-composicion-"));
const BASE_DEMO = path.join(carpeta, "demo.db");
let e: EntornoE2E;
let estacion = 0;

const SECCIONES = ["salidas", "sensores", "piezas", "esquema", "cambios", "correccion", "consumo"];

beforeAll(async () => {
  if (!navegador) return;
  e = await arrancarEntorno([], undefined, {
    SETOPS_DEMO: "si",
    SETOPS_DEMO_DB: BASE_DEMO,
    SETOPS_DEMO_PUERTO: "0",
    SETOPS_DEMO_DIAS: "3",
    SETOPS_DEMO_REINICIO: "no",
  });
  const db = new DatabaseSync(BASE_DEMO, { readOnly: true });
  try {
    estacion = (db.prepare("SELECT id FROM estaciones ORDER BY id").get() as { id: number }).id;
  } finally {
    db.close();
  }
}, 600_000);

afterAll(async () => {
  await navegador?.close();
  await e?.parar();
  rmSync(carpeta, { recursive: true, force: true });
});

async function conVentana<T>(ancho: number, alto: number, hacer: (p: Page) => Promise<T>, movil = false): Promise<T> {
  const contexto = await navegador!.newContext({ viewport: { width: ancho, height: alto }, isMobile: movil, hasTouch: movil, locale: "es-ES" });
  contexto.setDefaultTimeout(15_000);
  try {
    return await hacer(await contexto.newPage());
  } finally {
    await contexto.close();
  }
}

const ruta = (ancla = "") => `${e.url}/estaciones/${estacion}/composicion${ancla}`;
const abierto = (p: Page, id: string) => p.locator(`details[data-plegable="${id}"]`).evaluate((d) => (d as HTMLDetailsElement).open);

describe("Placa y composición de una estación", () => {
  it.skipIf(!navegador)("a 390 px, un acordeón con su resumen en cada panel y menos de 6 000 px de alto", { timeout: 120_000 }, async () => {
    await conVentana(
      390,
      844,
      async (p) => {
        await p.goto(ruta(), { waitUntil: "networkidle" });
        const paneles = p.locator("details[data-plegable][data-solo-estrecho]");
        expect(await paneles.evaluateAll((l) => l.map((d) => d.getAttribute("data-plegable")))).toEqual(SECCIONES);
        for (const id of SECCIONES) {
          const resumen = p.locator(`details[data-plegable="${id}"] > summary [data-resumen-plegable]`);
          expect(await resumen.isVisible(), id).toBe(true);
          expect((await resumen.textContent())?.trim(), id).toBeTruthy();
          expect(await abierto(p, id), id).toBe(id === "salidas" || id === "sensores");
        }
        const alto = await p.evaluate(() => document.documentElement.scrollHeight);
        expect(alto).toBeLessThan(6000);
        // Los atajos «Más abajo:» sobran con el acordeón.
        expect(await p.locator("[data-atajos-plegadas]").isVisible()).toBe(false);

        // Cada ficha de salida: función, pin y estado a la vista; lo demás, tras «Más datos».
        const ficha = p.locator("table[data-salidas] tbody tr").first();
        expect(await ficha.locator('td[data-titulo="Pin"]').isVisible()).toBe(true);
        expect(await ficha.locator('td[data-titulo="Estado"]').isVisible()).toBe(true);
        const secundarias = ficha.locator("td[data-secundario]");
        expect(await secundarias.count()).toBeGreaterThan(0);
        expect(await secundarias.first().isVisible()).toBe(false);
        await ficha.locator("[data-mas-datos] summary").click();
        await expect.poll(() => secundarias.first().isVisible()).toBe(true);
        expect(await p.locator("table[data-salidas] tbody tr").nth(1).locator("td[data-secundario]").first().isVisible()).toBe(false);
      },
      true,
    );
  });

  it.skipIf(!navegador)("a 390 px, `#correccion` carga con su panel abierto y un enlace de dentro abre el suyo", { timeout: 120_000 }, async () => {
    await conVentana(
      390,
      844,
      async (p) => {
        await p.goto(ruta("#correccion"), { waitUntil: "networkidle" });
        await expect.poll(() => abierto(p, "correccion")).toBe(true);
        expect(await p.locator("section#correccion").isVisible()).toBe(true);
        // Otro ancla, como el «Cambiar la composición» de la ayuda de «Salidas» o el buscador.
        expect(await abierto(p, "consumo")).toBe(false);
        await p.evaluate(() => {
          window.location.hash = "consumo";
        });
        await expect.poll(() => abierto(p, "consumo")).toBe(true);
        expect(await p.locator("section#consumo").isVisible()).toBe(true);
      },
      true,
    );
  });

  it.skipIf(!navegador)("a 1440 px, todo abierto como siempre, sin resúmenes ni «Más datos»", { timeout: 120_000 }, async () => {
    await conVentana(1440, 900, async (p) => {
      await p.goto(ruta(), { waitUntil: "networkidle" });
      for (const id of SECCIONES) {
        const seccion = p.locator(`section#${id}`);
        await seccion.scrollIntoViewIfNeeded();
        expect(await seccion.locator("h2").first().isVisible(), id).toBe(true);
        expect(await p.locator(`details[data-plegable="${id}"] > summary`).isVisible(), id).toBe(false);
      }
      const ficha = p.locator("table[data-salidas] tbody tr").first();
      expect(await ficha.locator("td[data-secundario]").first().isVisible()).toBe(true);
      expect(await ficha.locator("[data-mas-datos]").isVisible()).toBe(false);
    });
  });
});
