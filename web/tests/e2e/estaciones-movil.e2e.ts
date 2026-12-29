// Las estaciones en el móvil (`npm run test:e2e`): con Chromium de Playwright sobre la web en
// modo demo (cuatro cajas) y sin JavaScript.
//
// - A 390 px la página mide menos de 3000 px, cada aviso ocupa un renglón, las tres medidas de
//   una caja quedan alineadas entre sí, con la flecha de la tendencia junto al estado, y las
//   salidas van resumidas en una línea que se despliega. A 320 px nada se sale.
// - Toda la cabecera de la tarjeta lleva a la caja, sin tapar lo demás que se pulsa.
// - A 1280 px las tarjetas enseñan todas las salidas, sin el resumen.
//
// Con SETOPS_E2E_CAPTURAS=<carpeta>, deja una captura de cada vista.
// Si no hay Chromium instalado (`npx playwright install chromium`), se salta.

import { mkdtempSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { type Browser, type Page } from "playwright-core";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { arrancarEntorno, type EntornoE2E } from "./entorno";
import { abrirNavegador } from "./navegador";

const navegador: Browser | null = await abrirNavegador(import.meta.url);

const carpeta = mkdtempSync(path.join(os.tmpdir(), "setops-e2e-estaciones-"));
let e: EntornoE2E;

beforeAll(async () => {
  if (!navegador) return;
  e = await arrancarEntorno([], undefined, {
    SETOPS_DEMO: "si",
    SETOPS_DEMO_DB: path.join(carpeta, "demo.db"),
    SETOPS_DEMO_PUERTO: "0",
    SETOPS_DEMO_DIAS: "7",
    SETOPS_DEMO_REINICIO: "no",
  });
});

afterAll(async () => {
  await navegador?.close();
  await e?.parar();
  rmSync(carpeta, { recursive: true, force: true });
});

async function abrir(ancho: number): Promise<{ p: Page; cerrar: () => Promise<void> }> {
  const movil = ancho < 640;
  const ctx = await navegador!.newContext({ viewport: { width: ancho, height: 844 }, isMobile: movil, hasTouch: movil, javaScriptEnabled: false, locale: "es-ES" });
  const p = await ctx.newPage();
  await p.goto(`${e.url}/estaciones?ver=tarjetas`, { waitUntil: "load" });
  const destino = process.env.SETOPS_E2E_CAPTURAS;
  if (destino) await p.screenshot({ path: path.join(destino, `estaciones-${ancho}.png`), fullPage: true });
  return { p, cerrar: () => ctx.close() };
}

/** Lo que rompe la alineación de cada caja: rótulos, cifras, estados o minigráficas a distinta altura. */
async function desalineadas(p: Page): Promise<string[]> {
  return p.locator("li[data-estacion]").evaluateAll((cajas) =>
    cajas.flatMap((caja) => {
      const medidas = [...caja.querySelectorAll("[data-medidas] > [data-medida]")];
      const fallos: string[] = [];
      for (const [que, selector] of [["rótulo", "dt"], ["cifra", "dt + dd"], ["renglón del estado", "dt + dd + dd"], ["minigráfica", "dd:last-child"]]) {
        const arribas = medidas.map((m) => Math.round(m.querySelector(selector)!.getBoundingClientRect().top));
        if (Math.max(...arribas) - Math.min(...arribas) > 1) fallos.push(`${caja.getAttribute("data-estacion")}: ${que} a ${arribas.join(", ")}`);
      }
      return fallos;
    }),
  );
}

/** Las flechas de tendencia que caen en un renglón más abajo que el texto que las precede. */
async function flechasSolas(p: Page): Promise<string[]> {
  return p.locator("li[data-estacion] [data-tendencia] [data-forma]").evaluateAll((flechas) =>
    flechas.flatMap((flecha) => {
      const dd = flecha.closest("dd")!;
      const texto = [...dd.childNodes].filter((n) => n.nodeType === Node.TEXT_NODE && n.textContent!.trim()).pop();
      if (!texto) return [`sin texto al lado: ${dd.textContent}`];
      const rango = document.createRange();
      rango.selectNodeContents(texto);
      const ultimo = [...rango.getClientRects()].pop()!;
      const r = flecha.getBoundingClientRect();
      return r.top < ultimo.bottom - 2 && r.left >= ultimo.right - 1 ? [] : [`sola: ${dd.textContent}`];
    }),
  );
}

describe("en el móvil, sin JavaScript", () => {
  it.skipIf(!navegador)("a 390 px, las cuatro cajas en menos de 3000 px, con las medidas alineadas", { timeout: 120_000 }, async () => {
    const { p, cerrar } = await abrir(390);
    try {
      expect(await p.locator("li[data-estacion]").count()).toBe(4);
      expect(await p.evaluate(() => document.documentElement.scrollHeight)).toBeLessThan(3000);
      expect(await p.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
      expect(await desalineadas(p)).toEqual([]);
      expect(await flechasSolas(p)).toEqual([]);
    } finally {
      await cerrar();
    }
  });

  it.skipIf(!navegador)("a 320 px nada se sale y ninguna flecha se queda sola", { timeout: 120_000 }, async () => {
    const { p, cerrar } = await abrir(320);
    try {
      expect(await p.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
      expect(await flechasSolas(p)).toEqual([]);
    } finally {
      await cerrar();
    }
  });

  it.skipIf(!navegador)("cada aviso, en un renglón con desde cuándo", { timeout: 120_000 }, async () => {
    const { p, cerrar } = await abrir(390);
    try {
      const avisos = p.locator("li[data-estacion] [data-regla]");
      expect(await avisos.count()).toBeGreaterThan(0);
      for (const aviso of await avisos.all()) {
        expect((await aviso.boundingBox())!.height).toBeLessThan(44);
        expect(await aviso.innerText()).toMatch(/hace \d+/);
      }
    } finally {
      await cerrar();
    }
  });

  it.skipIf(!navegador)("las salidas van resumidas y se despliegan todas al tocar", { timeout: 120_000 }, async () => {
    const { p, cerrar } = await abrir(390);
    try {
      for (const caja of await p.locator("li[data-estacion]").all()) {
        const resumen = caja.locator("[data-salidas-plegadas] > summary");
        const filas = caja.locator("[data-fila-salida]");
        expect(await resumen.innerText()).toMatch(/encendido/i);
        expect((await resumen.boundingBox())!.height).toBeGreaterThanOrEqual(44);
        expect(await filas.first().isVisible()).toBe(false);
        await resumen.click();
        for (const fila of await filas.all()) expect(await fila.isVisible()).toBe(true);
      }
      expect(await p.locator('[data-fila-salida][data-estado-salida="apagado"]').count()).toBeGreaterThan(0);
    } finally {
      await cerrar();
    }
  });

  it.skipIf(!navegador)("toda la cabecera de la tarjeta lleva a la caja, sin tapar el botón del estado", { timeout: 120_000 }, async () => {
    const { p, cerrar } = await abrir(390);
    try {
      const boton = p.locator("li[data-estacion] [data-abrir-estado-general]").first();
      await boton.click();
      await expect.poll(() => p.locator("[data-lista-estado-general]").first().isVisible()).toBe(true);
      await p.keyboard.press("Escape");
      expect(new URL(p.url()).pathname).toBe("/estaciones");
      // En la insignia de la conexión, en la otra punta del nombre.
      const conexion = (await p.locator("li[data-estacion] [data-conexion]").first().boundingBox())!;
      await p.mouse.click(conexion.x + conexion.width / 2, conexion.y + conexion.height / 2);
      await expect.poll(() => new URL(p.url()).pathname).toMatch(/^\/estaciones\/\d+$/);
    } finally {
      await cerrar();
    }
  });
});

describe("a 1280 px", () => {
  it.skipIf(!navegador)("las tarjetas enseñan todas las salidas y el aviso entero, sin resumen", { timeout: 120_000 }, async () => {
    const { p, cerrar } = await abrir(1280);
    try {
      const filas = await p.locator("li[data-estacion] [data-fila-salida]").all();
      expect(filas.length).toBeGreaterThanOrEqual(8);
      for (const fila of filas) expect(await fila.isVisible()).toBe(true);
      for (const resumen of await p.locator("[data-salidas-plegadas] > summary").all()) expect(await resumen.isVisible()).toBe(false);
      expect(await p.locator("li[data-estacion] [data-regla]").first().innerText()).toMatch(/Alerta: [\s\S]* · desde hace/);
      expect(await p.locator("#comparar [data-grafica-cajas]").first().isVisible()).toBe(true);
    } finally {
      await cerrar();
    }
  });
});
