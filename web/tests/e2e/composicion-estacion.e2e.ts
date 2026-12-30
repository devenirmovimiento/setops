// «Placa y composición» de una estación, en el móvil y en escritorio (`npm run test:e2e`): con Chromium de
// Playwright sobre la web en modo demo.
//
// - a 390 px, cada sección es un panel del acordeón con su resumen junto al título («Salidas» y
//   «Sensores», abiertas), la página mide menos de 6 000 px al cargar, el índice
//   lateral no sale y cada ficha de salida deja lo secundario tras «Más datos»;
// - a 390 px, `#correccion` carga con «Corrección del SHT45» abierta, y un enlace a un ancla de
//   dentro abre su panel;
// - a 1440 px, el índice lateral marca la sección a la vista, la página mide menos de 5 000 px al
//   cargar, el esquema, los cambios, la corrección y el consumo van plegados con su resumen, un
//   enlace a su ancla (el índice, la paleta) los abre, y la tabla de salidas cabe entera.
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

const PLEGADAS = ["esquema", "cambios", "correccion", "consumo", "lamparas"];
const SECCIONES = ["salidas", "sensores", "piezas", ...PLEGADAS];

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
        const paneles = p.locator("details[data-plegable]");
        expect(await paneles.evaluateAll((l) => l.map((d) => d.getAttribute("data-plegable")))).toEqual(SECCIONES);
        for (const id of SECCIONES) {
          const resumen = p.locator(`details[data-plegable="${id}"] > summary [data-resumen-plegable]`);
          expect(await resumen.isVisible(), id).toBe(true);
          expect((await resumen.textContent())?.trim(), id).toBeTruthy();
          expect(await abierto(p, id), id).toBe(id === "salidas" || id === "sensores");
        }
        const alto = await p.evaluate(() => document.documentElement.scrollHeight);
        expect(alto).toBeLessThan(6000);
        // Con el acordeón, el índice lateral no se pinta.
        expect(await p.locator("[data-indice-lateral]").isVisible()).toBe(false);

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

  it.skipIf(!navegador)("a 1440 px, índice lateral, lo de consulta rara plegado con su resumen y menos de 5 000 px de alto", { timeout: 120_000 }, async () => {
    await conVentana(1440, 900, async (p) => {
      await p.goto(ruta(), { waitUntil: "networkidle" });
      expect(await p.evaluate(() => document.documentElement.scrollHeight)).toBeLessThan(5000);
      for (const id of SECCIONES) {
        const plegada = PLEGADAS.includes(id);
        const resumen = p.locator(`details[data-plegable="${id}"] > summary`);
        expect(await resumen.isVisible(), id).toBe(plegada);
        expect(await p.locator(`section#${id}`).isVisible(), id).toBe(!plegada);
        if (plegada) expect((await resumen.locator("[data-resumen-plegable]").textContent())?.trim(), id).toBeTruthy();
        else expect(await p.locator(`section#${id} h2`).first().isVisible(), id).toBe(true);
      }
      const ficha = p.locator("table[data-salidas] tbody tr").first();
      expect(await ficha.locator("td[data-secundario]").first().isVisible()).toBe(true);
      expect(await ficha.locator("[data-mas-datos]").isVisible()).toBe(false);
      // Con el índice al lado, la tabla sigue cabiendo entera: su última columna es el estado.
      expect(await p.locator("table[data-salidas]").evaluate((t) => t.parentElement!.scrollWidth - t.parentElement!.clientWidth)).toBeLessThanOrEqual(0);
      // El motivo breve despliega la frase entera.
      const motivo = ficha.locator("[data-motivo-breve]");
      expect(await motivo.locator("[data-detalle-salida]").isVisible()).toBe(false);
      await motivo.locator("summary").click();
      await expect.poll(() => motivo.locator("[data-detalle-salida]").isVisible()).toBe(true);
    });
  });

  it.skipIf(!navegador)("a 1440 px, el índice marca la sección a la vista, y él y la paleta abren una plegada", { timeout: 120_000 }, async () => {
    await conVentana(1440, 900, async (p) => {
      await p.goto(ruta(), { waitUntil: "networkidle" });
      const marcada = () => p.locator("[data-indice-lateral] [aria-current]").getAttribute("data-indice");
      await expect.poll(marcada).toBe("salidas");
      await p.evaluate(() => window.scrollTo(0, document.getElementById("piezas")!.getBoundingClientRect().top + window.scrollY - 150));
      await expect.poll(marcada).toBe("piezas");
      await p.locator('[data-indice="esquema"]').click();
      await expect.poll(() => abierto(p, "esquema")).toBe(true);
      await expect.poll(marcada).toBe("esquema");
      expect(await p.locator("section#esquema").isVisible()).toBe(true);

      // El buscador, desde la misma página.
      expect(await abierto(p, "correccion")).toBe(false);
      await p.keyboard.press("Control+k");
      await p.locator("dialog[data-paleta]").waitFor();
      await p.keyboard.type("corregir");
      await p.locator(`dialog[data-paleta] a[href="/estaciones/${estacion}/composicion#correccion"]`).first().click();
      await expect.poll(() => abierto(p, "correccion")).toBe(true);
      expect(await p.locator("section#correccion").isVisible()).toBe(true);
    });
  });
});
