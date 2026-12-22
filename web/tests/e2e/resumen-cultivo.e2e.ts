// El resumen de un cultivo (`/cultivos/<id>`, `npm run test:e2e`): con Chromium de Playwright
// sobre la web en modo demo, un cultivo en curso.
//
// - A 390 px, lo que cambia cada día va antes que la ficha: «Cómo va» (`#estado`) empieza antes
//   de los 900 px y el orden es resumen, «Cómo va», «Tareas», ficha y «Caja».
// - A 390 px la ficha (insumos y coste, origen y linaje) va plegada, con su resumen en el
//   título, y sigue en el HTML; sin JavaScript se abre con un toque.
// - Un enlace a un ancla de dentro (`#linaje`) abre su plegable.
// - A 1440 px la ficha se ve abierta, sin el resumen del plegable y con su título de siempre.
//
// Con SETOPS_E2E_CAPTURAS=<carpeta>, deja una captura de la página en cada ancho.
// Si no hay Chromium instalado (`npx playwright install chromium`), se salta.

import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { type Browser, type Page } from "playwright-core";
import { abrirNavegador } from "./navegador";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { arrancarEntorno, type EntornoE2E } from "./entorno";

const navegador: Browser | null = await abrirNavegador(import.meta.url);

const carpeta = mkdtempSync(path.join(os.tmpdir(), "setops-e2e-resumen-cultivo-"));
const BASE_DEMO = path.join(carpeta, "demo.db");
const CAPTURAS = process.env.SETOPS_E2E_CAPTURAS;
let e: EntornoE2E;
/** Un cultivo en curso de la demo que ha gastado insumos y dice su origen. */
let cultivo = 0;

beforeAll(async () => {
  if (!navegador) return;
  e = await arrancarEntorno([], undefined, {
    SETOPS_DEMO: "si",
    SETOPS_DEMO_DB: BASE_DEMO,
    SETOPS_DEMO_PUERTO: "0",
    SETOPS_DEMO_DIAS: "7",
    SETOPS_DEMO_REINICIO: "no",
  });
  const db = new DatabaseSync(BASE_DEMO, { readOnly: true });
  try {
    const fila = db
      .prepare(
        `SELECT c.id FROM cultivos c
         WHERE c.fin IS NULL AND EXISTS (SELECT 1 FROM movimientos_insumo m WHERE m.cultivo_id = c.id)
         ORDER BY (c.origen_cultivo_id IS NOT NULL OR c.lote_proveedor <> '') DESC, c.id LIMIT 1`,
      )
      .get() as { id: number } | undefined;
    cultivo = fila?.id ?? 0;
  } finally {
    db.close();
  }
});

afterAll(async () => {
  await navegador?.close();
  await e?.parar();
  rmSync(carpeta, { recursive: true, force: true });
});

async function abrir(ancho: number, opciones: { js?: boolean; ancla?: string } = {}): Promise<{ p: Page; cerrar: () => Promise<void> }> {
  const movil = ancho < 600;
  const ctx = await navegador!.newContext({
    viewport: { width: ancho, height: 900 },
    isMobile: movil,
    hasTouch: movil,
    locale: "es-ES",
    javaScriptEnabled: opciones.js ?? true,
  });
  const p = await ctx.newPage();
  await p.goto(`${e.url}/cultivos/${cultivo}${opciones.ancla ? `#${opciones.ancla}` : ""}`, { waitUntil: "load" });
  await p.waitForLoadState("networkidle").catch(() => {});
  return { p, cerrar: () => ctx.close() };
}

async function capturar(p: Page, nombre: string): Promise<void> {
  if (!CAPTURAS) return;
  mkdirSync(CAPTURAS, { recursive: true });
  await p.screenshot({ path: path.join(CAPTURAS, `${nombre}.png`), fullPage: true });
}

/** Dónde empieza un elemento, en px desde el principio de la página. */
const arriba = (p: Page, selector: string) => p.locator(selector).evaluate((el) => el.getBoundingClientRect().top + window.scrollY);

/** Se ve lo de dentro de un plegable (abierto, o abierto por la hoja con `::details-content`). */
const seVe = (p: Page, selector: string) => p.locator(selector).evaluate((el) => el.checkVisibility());

describe.skipIf(!navegador)("resumen de un cultivo: lo que cambia cada día va antes que la ficha", () => {
  it("la demo tiene un cultivo en curso con insumos", () => {
    expect(cultivo).toBeGreaterThan(0);
  });

  it("a 390 px, «Cómo va» empieza antes de los 900 px y el orden es resumen, cómo va, tareas, ficha y caja", async () => {
    const { p, cerrar } = await abrir(390);
    try {
      await capturar(p, "resumen-cultivo-390");
      expect(await arriba(p, "#estado")).toBeLessThan(900);
      const orden = await p.locator("main section[id]").evaluateAll((ss) => ss.map((s) => s.id).filter((id) => ["resumen", "estado", "tareas", "ficha", "caja"].includes(id)));
      expect(orden).toEqual(["resumen", "estado", "tareas", "ficha", "caja"]);
      const tops = await Promise.all(orden.map((id) => arriba(p, `#${id}`)));
      expect([...tops].sort((a, b) => a - b)).toEqual(tops);
      // Los tres números siguen arriba, en el resumen.
      expect(await p.locator("#resumen dt").allTextContents()).toEqual(expect.arrayContaining(["Día", "Cosechado"]));
      expect(await p.locator("#resumen [data-foco-cultivo]").count()).toBe(1);
    } finally {
      await cerrar();
    }
  });

  it("a 390 px la ficha va plegada, con su resumen en el título, y sin JavaScript se abre con un toque", async () => {
    const { p, cerrar } = await abrir(390, { js: false });
    try {
      for (const bloque of ["coste", "linaje"]) {
        const plegable = p.locator(`#ficha details[data-plegable="${bloque}"]`);
        expect(await plegable.count(), bloque).toBe(1);
        expect(await plegable.evaluate((d) => (d as HTMLDetailsElement).open), bloque).toBe(false);
        expect(await seVe(p, `#${bloque}`), bloque).toBe(false);
        expect((await plegable.locator("summary [data-resumen-plegable]").textContent())?.trim(), bloque).toBeTruthy();
      }
      // Los datos siguen en el HTML aunque no se vean.
      expect(await p.locator("#coste dt").allTextContents()).toContain("Insumos");
      expect(await p.locator("#linaje [data-enlace-etiqueta]").count()).toBe(1);
      expect(await p.locator('#ficha details[data-plegable="coste"] summary').textContent()).toMatch(/^Insumos y coste/);
      expect(await p.locator('#ficha details[data-plegable="linaje"] summary').textContent()).toMatch(/^Origen y linaje/);
      await p.locator('#ficha details[data-plegable="coste"] summary').click();
      expect(await seVe(p, "#coste")).toBe(true);
      await p.locator('#ficha details[data-plegable="linaje"] summary').click();
      expect(await seVe(p, "#linaje")).toBe(true);
      expect(await p.locator("#linaje [data-enlace-etiqueta]").isVisible()).toBe(true);
    } finally {
      await cerrar();
    }
  });

  it("a 390 px, un enlace al ancla de dentro (#linaje) abre su plegable y deja cerrado el otro", async () => {
    const { p, cerrar } = await abrir(390, { ancla: "linaje" });
    try {
      await expect.poll(() => p.locator('#ficha details[data-plegable="linaje"]').evaluate((d) => (d as HTMLDetailsElement).open)).toBe(true);
      expect(await seVe(p, "#linaje")).toBe(true);
      expect(await p.locator('#ficha details[data-plegable="coste"]').evaluate((d) => (d as HTMLDetailsElement).open)).toBe(false);
      // Y al cambiar el ancla sin recargar.
      await p.evaluate(() => {
        window.location.hash = "coste";
      });
      await expect.poll(() => seVe(p, "#coste")).toBe(true);
    } finally {
      await cerrar();
    }
  });

  it("a 1440 px la ficha se ve abierta, sin el resumen del plegable y con su título", async () => {
    const { p, cerrar } = await abrir(1440, { js: false });
    try {
      await capturar(p, "resumen-cultivo-1440");
      for (const bloque of ["coste", "linaje"]) {
        expect(await seVe(p, `#${bloque}`), bloque).toBe(true);
        expect(await p.locator(`#ficha details[data-plegable="${bloque}"] > summary`).isVisible(), bloque).toBe(false);
        expect(await p.locator(`#${bloque} > h3`).isVisible(), bloque).toBe(true);
      }
      expect(await arriba(p, "#estado")).toBeLessThan(await arriba(p, "#ficha"));
    } finally {
      await cerrar();
    }
  });
});
