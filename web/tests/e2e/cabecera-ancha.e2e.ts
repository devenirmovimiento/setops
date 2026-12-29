// La cabecera de una estación en escritorio (1440 px) y en tableta (820 px), sobre la web en modo
// demo (`npm run test:e2e`):
//
// - ocupa como mucho tres filas y ningún enlace suyo repite el destino de una pestaña;
// - desde «Ahora» se llega a las consignas en un clic («Cambiar consignas», bajo las medidas);
// - «Editar vista» y «Pausar la actualización» van en el «⋯», que se abre con el ratón, con el
//   teclado y, la primera, sin JavaScript; el estado, la conexión y la hora siguen a la vista.
//
// Con SETOPS_E2E_CAPTURAS=<carpeta>, deja capturas de la cabecera y del menú en cada ancho.
// Si no hay Chromium instalado (`npx playwright install chromium`), se salta.

import { mkdtempSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { type Browser, type Page } from "playwright-core";
import { abrirNavegador } from "./navegador";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { arrancarEntorno, type EntornoE2E } from "./entorno";

const navegador: Browser | null = await abrirNavegador(import.meta.url);

const carpeta = mkdtempSync(path.join(os.tmpdir(), "setops-e2e-cabecera-"));
const BASE_DEMO = path.join(carpeta, "demo.db");
const CAPTURAS = process.env.SETOPS_E2E_CAPTURAS;
let e: EntornoE2E;
let cajas: number[] = [];

beforeAll(async () => {
  if (!navegador) return;
  e = await arrancarEntorno([], undefined, {
    SETOPS_DEMO: "si",
    SETOPS_DEMO_DB: BASE_DEMO,
    SETOPS_DEMO_PUERTO: "0",
    SETOPS_DEMO_DIAS: "7",
    SETOPS_DEMO_REINICIO: "no",
    SETOPS_DEMO_CONGELADA: "si",
  });
  const db = new DatabaseSync(BASE_DEMO, { readOnly: true });
  try {
    cajas = (db.prepare("SELECT id FROM estaciones ORDER BY id").all() as { id: number }[]).map((f) => f.id);
  } finally {
    db.close();
  }
});

afterAll(async () => {
  await navegador?.close();
  await e?.parar();
  rmSync(carpeta, { recursive: true, force: true });
});

async function conPagina(ancho: number, opciones: { tactil?: boolean; sinJs?: boolean }, hacer: (p: Page) => Promise<void>) {
  const ctx = await navegador!.newContext({
    viewport: { width: ancho, height: 1100 },
    hasTouch: opciones.tactil,
    javaScriptEnabled: !opciones.sinJs,
    locale: "es-ES",
  });
  try {
    await hacer(await ctx.newPage());
  } finally {
    await ctx.close();
  }
}

/** Las filas de la cabecera: los controles y textos a la vista que no se solapan en vertical. */
function filas(p: Page): Promise<number> {
  return p.locator("[data-cabecera-seccion]").evaluate((cabecera) => {
    const cajas = [...cabecera.querySelectorAll("h1, a, button, [data-refresco], [data-conexion], [data-estado-general]")]
      .map((el) => el.getBoundingClientRect())
      .filter((r) => r.width > 1 && r.height > 1)
      .sort((a, b) => a.top - b.top);
    let cuantas = 0;
    let fondo = -Infinity;
    for (const r of cajas) {
      if (r.top >= fondo - 2) {
        cuantas++;
        fondo = r.bottom;
      } else fondo = Math.max(fondo, r.bottom);
    }
    return cuantas;
  });
}

for (const [ancho, tactil] of [[1440, false], [820, true]] as const) {
  describe(`la cabecera de una estación a ${ancho} px`, () => {
    it.skipIf(!navegador)("tres filas como mucho, sin repetir pestañas, con el estado y la hora a la vista", { timeout: 120_000 }, async () => {
      await conPagina(ancho, { tactil }, async (p) => {
        for (const caja of cajas) {
          for (const sub of ["", "/historico"]) {
            await p.goto(`${e.url}/estaciones/${caja}${sub}`, { waitUntil: "load" });
            const donde = `${caja}${sub}`;
            expect(await filas(p), donde).toBeLessThanOrEqual(3);
            const cabecera = p.locator("[data-cabecera-seccion]");
            expect(await cabecera.locator("[data-abre-panel]").count(), donde).toBe(0);
            // Lo que explica la insignia de estado, en su popover, no cuenta: lleva a lo que señala.
            const { pestanas, otros } = await cabecera.evaluate((c) => {
              const ruta = (a: HTMLAnchorElement) => new URL(a.href).pathname;
              const enlaces = [...c.querySelectorAll<HTMLAnchorElement>("a[href]")].filter((a) => !a.closest("[data-editar-vista], [data-lista-estado-general]"));
              return { pestanas: enlaces.filter((a) => a.closest("nav")).map(ruta), otros: enlaces.filter((a) => !a.closest("nav")).map(ruta) };
            });
            expect(otros.filter((r) => pestanas.includes(r)), donde).toEqual([]);
            expect(await cabecera.locator("[data-refresco]").isVisible(), donde).toBe(true);
            expect(await cabecera.locator("[data-conexion]").isVisible(), donde).toBe(true);
            expect(await p.evaluate(() => document.documentElement.scrollWidth), donde).toBeLessThanOrEqual(ancho);
          }
        }
        if (CAPTURAS) {
          await p.goto(`${e.url}/estaciones/${cajas[0]}`, { waitUntil: "networkidle" });
          await p.screenshot({ path: path.join(CAPTURAS, `ahora-${ancho}.png`) });
          await p.locator("[data-abre-menu-cabecera]").click();
          await p.screenshot({ path: path.join(CAPTURAS, `menu-${ancho}.png`) });
          await p.goto(`${e.url}/inicio`, { waitUntil: "networkidle" });
          await p.locator("[data-abre-menu-cabecera]").click();
          await p.screenshot({ path: path.join(CAPTURAS, `inicio-${ancho}.png`) });
        }
      });
    });

    it.skipIf(!navegador)("las consignas se abren en un clic desde «Ahora»", async () => {
      await conPagina(ancho, { tactil }, async (p) => {
        await p.goto(`${e.url}/estaciones/${cajas[0]}`, { waitUntil: "load" });
        await p.getByRole("link", { name: "Cambiar consignas" }).click();
        await p.locator('aside[data-panel="consignas"]').waitFor();
      });
    });

    for (const ruta of ["/estaciones/{caja}", "/inicio"]) {
      it.skipIf(!navegador)(`en ${ruta} se pausa desde el «⋯», también con el teclado, y se reanuda a la vista`, async () => {
        await conPagina(ancho, { tactil }, async (p) => {
          await p.goto(`${e.url}${ruta.replace("{caja}", String(cajas[0]))}`, { waitUntil: "load" });
          const mas = p.locator("[data-abre-menu-cabecera]");
          const menu = p.locator("[data-menu-cabecera]");
          const pausar = menu.locator("button", { hasText: "Pausar la actualización" });
          const reanudar = p.locator("[data-cabecera-seccion]").getByRole("button", { name: "Reanudar la actualización" });
          // Fuera del menú no hay botón de pausa. El del menú sale al hidratarse la página.
          await expect.poll(() => pausar.count()).toBe(1);
          expect(await menu.isVisible()).toBe(false);
          expect(await p.getByRole("button", { name: "Pausar la actualización" }).count()).toBe(0);

          await mas.click();
          await expect.poll(() => menu.isVisible()).toBe(true);
          const boton = (await mas.boundingBox())!;
          const hoja = (await menu.boundingBox())!;
          expect(hoja.y, "debajo del «⋯»").toBeGreaterThanOrEqual(boton.y + boton.height - 0.5);
          expect(hoja.x).toBeGreaterThanOrEqual(0);
          expect(hoja.x + hoja.width).toBeLessThanOrEqual(ancho);
          expect(await menu.locator("[data-editar-vista]").isVisible()).toBe(true);
          await p.keyboard.press("Escape");
          await expect.poll(() => menu.isVisible()).toBe(false);

          // Con el teclado: Intro abre el menú y el tabulador entra en él.
          await mas.focus();
          await p.keyboard.press("Enter");
          await expect.poll(() => menu.isVisible()).toBe(true);
          await p.keyboard.press("Tab");
          expect(await p.evaluate(() => document.activeElement?.hasAttribute("data-editar-vista"))).toBe(true);
          await p.keyboard.press("Tab");
          expect(await p.evaluate(() => document.activeElement?.textContent)).toBe("Pausar la actualización");
          await p.keyboard.press("Enter");
          await expect.poll(() => menu.isVisible()).toBe(false);
          expect(await reanudar.count()).toBe(1);
          expect(await reanudar.isVisible()).toBe(true);
          await reanudar.click();
          await expect.poll(() => reanudar.count()).toBe(0);
        });
      });
    }

    it.skipIf(!navegador)("«Editar vista» funciona desde el «⋯» con JavaScript y sin él, y el menú no se queda abierto", async () => {
      for (const sinJs of [false, true]) {
        await conPagina(ancho, { tactil, sinJs }, async (p) => {
          await p.goto(`${e.url}/estaciones/${cajas[0]}`, { waitUntil: "load" });
          await p.locator("[data-abre-menu-cabecera]").click();
          await p.locator("[data-editar-vista]").click();
          await p.waitForURL(/editar-vista=1/);
          await p.locator("[data-franja-vista]").waitFor();
          await expect.poll(() => p.locator("[data-menu-cabecera]").isVisible(), { message: sinJs ? "sin JavaScript" : "con JavaScript" }).toBe(false);
        });
      }
    });
  });
}
