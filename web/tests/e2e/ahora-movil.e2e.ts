// «Ahora» en el móvil (`npm run test:e2e`): con Chromium de Playwright sobre la web en modo
// demo, la caja1 (ocho salidas: tres atomizadores, ventilador, ventilador interior, calentador,
// luz y bomba) a 390 px, a 320 px y a 1440 px.
//
// - A 390 px, el dibujo de la caja (`EsquemaCaja`) se lee: ningún `<text>` visible mide menos
//   de 11 px de letra en pantalla y no hay dos que se pisen.
// - A 390 px, el dibujo no se toca (sus piezas, a unos 30 px unas de otras, no caben a 44 px) y
//   su pista remite a la lista de salidas, que abre el mismo menú.
// - A 390 px, la lista de las ocho salidas, una línea por salida, mide menos de 500 px con los
//   detalles cerrados; el detalle sigue abriéndose debajo.
// - A 320 px, «Ventilador interior» cabe en su fila: su estado se lee entero.
// - En una tablet táctil de 1024 × 768, el dibujo tampoco se toca (`pointer: coarse`) y la lista
//   abre los menús.
// - A 1440 px, «Ahora» es el de antes: letra del atributo, cada pieza con su menú y la pista de
//   tocar las piezas.
//
// Con SETOPS_E2E_CAPTURAS=<carpeta>, deja capturas del dibujo y de la lista en cada ancho.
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

/** La zona táctil mínima (--toque-min en estilos/variables.css). */
const TOQUE = 44;
const carpeta = mkdtempSync(path.join(os.tmpdir(), "setops-e2e-ahora-movil-"));
const BASE_DEMO = path.join(carpeta, "demo.db");
let e: EntornoE2E;
let caja1 = 0;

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
    caja1 = (db.prepare("SELECT id FROM estaciones WHERE nombre = 'caja1'").get() as { id: number }).id;
  } finally {
    db.close();
  }
});

afterAll(async () => {
  await navegador?.close();
  await e?.parar();
  rmSync(carpeta, { recursive: true, force: true });
});

/** «Ahora» de la caja1 en un móvil (táctil) o en un escritorio de `ancho` px. */
async function abrir(ancho: number, movil: boolean, alto = 2400): Promise<{ p: Page; cerrar: () => Promise<void> }> {
  // Alto de sobra: las capturas no quedan tapadas por la cabecera pegada.
  const ctx = await navegador!.newContext({ viewport: { width: ancho, height: alto }, isMobile: movil, hasTouch: movil, locale: "es-ES" });
  const p = await ctx.newPage();
  await p.goto(`${e.url}/estaciones/${caja1}`, { waitUntil: "load" });
  await p.waitForLoadState("networkidle").catch(() => {});
  return { p, cerrar: () => ctx.close() };
}

interface TextoDibujo {
  texto: string;
  /** Lo que mide su letra en pantalla, en px. */
  px: number;
  /** Su letra en unidades del viewBox (la de CSS) y la del atributo `font-size`. */
  unidades: number;
  atributo: number;
  caja: { x: number; y: number; ancho: number; alto: number };
}

/** Los `<text>` visibles del dibujo de «Ahora», con su letra en pantalla y su caja. */
async function textosDibujo(p: Page): Promise<TextoDibujo[]> {
  return p.locator("[data-ahora-caja] figure[data-esquema-caja] svg").evaluate((svg) => {
    const escala = svg.getBoundingClientRect().width / (svg as SVGSVGElement).viewBox.baseVal.width;
    return [...svg.querySelectorAll("text")]
      .filter((t) => {
        const estilo = getComputedStyle(t);
        const r = t.getBoundingClientRect();
        return estilo.display !== "none" && estilo.visibility !== "hidden" && Number(estilo.opacity) > 0 && r.width > 0;
      })
      .map((t) => {
        const r = t.getBoundingClientRect();
        const unidades = parseFloat(getComputedStyle(t).fontSize);
        return {
          texto: (t.textContent ?? "").trim(),
          px: unidades * escala,
          unidades,
          atributo: Number(t.getAttribute("font-size")),
          caja: { x: r.x, y: r.y, ancho: r.width, alto: r.height },
        };
      });
  });
}

/** Los pares de textos cuyas cajas se pisan (con un píxel de tolerancia por el interlineado). */
function solapados(textos: TextoDibujo[]): string[] {
  const pares: string[] = [];
  const margen = 1;
  for (let i = 0; i < textos.length; i++) {
    for (let j = i + 1; j < textos.length; j++) {
      const a = textos[i].caja;
      const b = textos[j].caja;
      const ancho = Math.min(a.x + a.ancho, b.x + b.ancho) - Math.max(a.x, b.x);
      const alto = Math.min(a.y + a.alto, b.y + b.alto) - Math.max(a.y, b.y);
      if (ancho > margen && alto > margen) pares.push(`«${textos[i].texto}» y «${textos[j].texto}»`);
    }
  }
  return pares;
}

async function capturar(p: Page, nombre: string) {
  const destino = process.env.SETOPS_E2E_CAPTURAS;
  if (!destino) return;
  await p.locator("[data-ahora-caja] figure[data-esquema-caja]").screenshot({ path: path.join(destino, `esquema-${nombre}.png`) });
  await p.locator("#lista-salidas").screenshot({ path: path.join(destino, `salidas-${nombre}.png`) });
}

describe("«Ahora» en un móvil de 390 px", () => {
  it.skipIf(!navegador)("el dibujo se lee: letra de 11 px o más en pantalla y sin rótulos pisados", { timeout: 120_000 }, async () => {
    const { p, cerrar } = await abrir(390, true);
    try {
      await capturar(p, "390");
      const textos = await textosDibujo(p);
      // Las ocho piezas con su rótulo, los sensores, el depósito y la pista.
      expect(textos.map((t) => t.texto)).toEqual(expect.arrayContaining(["Ventilador interior", "Calentador", "Depósito", "SHT45", "A", "B", "C"]));
      const pequenos = textos.filter((t) => t.px < 11).map((t) => `«${t.texto}» a ${t.px.toFixed(1)} px`);
      expect(pequenos, "textos del dibujo de menos de 11 px").toEqual([]);
      expect(solapados(textos), "rótulos del dibujo que se pisan").toEqual([]);
    } finally {
      await cerrar();
    }
  });

  it.skipIf(!navegador)("el dibujo no se toca y su pista remite a la lista, que abre el menú de cada salida", { timeout: 120_000 }, async () => {
    const { p, cerrar } = await abrir(390, true);
    try {
      const figura = p.locator("[data-ahora-caja] figure[data-esquema-caja]");
      // Ningún botón del dibujo a la vista (ni, por tanto, en el árbol de accesibilidad).
      const botones = figura.locator("[data-abrir-menu-pieza]");
      expect(await botones.count()).toBe(8);
      for (const b of await botones.all()) expect(await b.isVisible()).toBe(false);
      expect(await figura.getByRole("button").count()).toBe(0);
      expect(await figura.locator('[data-pista-esquema="lista"]').isVisible()).toBe(true);
      expect(await figura.locator('[data-pista-esquema="lista"]').textContent()).toBe("Toca una salida en la lista de abajo");
      expect(await figura.locator('[data-pista-esquema="dibujo"]').isVisible()).toBe(false);
      // La lista sí: cada salida con su menú, de 44 px.
      const nombres = p.locator("#lista-salidas [data-abrir-menu-salida]");
      expect(await nombres.count()).toBe(8);
      for (const b of await nombres.all()) {
        const r = (await b.boundingBox())!;
        expect(r.height).toBeGreaterThanOrEqual(TOQUE - 0.5);
        expect(r.width).toBeGreaterThanOrEqual(TOQUE - 0.5);
      }
      await p.locator('#lista-salidas [data-abrir-menu-salida="ventilador_int"]').tap();
      await expect.poll(() => p.locator('#lista-salidas [data-panel-salida="ventilador_int"]').isVisible()).toBe(true);
    } finally {
      await cerrar();
    }
  });

  it.skipIf(!navegador)("las ocho salidas, una línea cada una, miden menos de 500 px; el detalle se abre debajo", { timeout: 120_000 }, async () => {
    const { p, cerrar } = await abrir(390, true);
    try {
      const lista = p.locator("#lista-salidas");
      expect(await lista.locator("> li").count()).toBe(8);
      expect(await lista.locator("details[open]").count()).toBe(0);
      const alto = (await lista.boundingBox())!.height;
      expect(alto, `la lista mide ${alto} px`).toBeLessThan(500);
      // Una línea: el icono, el nombre, el motivo y el estado a la misma altura, y nada se sale de la fila.
      const filas = await lista.locator("> li").evaluateAll((lis) =>
        lis.map((li) => {
          const centro = (el: Element | null) => {
            const r = el!.getBoundingClientRect();
            return r.top + r.height / 2;
          };
          const centros = ["[data-icono-salida]", "[data-menu-salida]", "[data-motivo-breve] > summary", "[data-estado-texto]"].map((s) => centro(li.querySelector(s)));
          return { salida: li.getAttribute("data-salida"), desvio: Math.max(...centros) - Math.min(...centros), desborda: li.scrollWidth > li.clientWidth + 1 };
        }),
      );
      for (const f of filas) {
        expect(f.desvio, `${f.salida}: todo en una línea`).toBeLessThan(6);
        expect(f.desborda, `${f.salida}: no se sale de su fila`).toBe(false);
      }
      // El detalle de una salida se abre debajo, a lo ancho de la fila, con la frase entera.
      const fila = lista.locator('> li[data-salida="ventilador_int"]');
      const antes = (await fila.boundingBox())!;
      await fila.locator("[data-motivo-breve] > summary").tap();
      const detalle = fila.locator("[data-detalle-salida]");
      await expect.poll(() => detalle.isVisible()).toBe(true);
      const caja = (await detalle.boundingBox())!;
      expect(caja.y).toBeGreaterThan(antes.y + antes.height - 2);
      expect(caja.width).toBeGreaterThan(antes.width / 2);
    } finally {
      await cerrar();
    }
  });
});

describe("«Ahora» en un móvil de 320 px", () => {
  it.skipIf(!navegador)("«Ventilador interior» cabe en su fila: el estado se lee entero y el dibujo sigue a 11 px o más", { timeout: 120_000 }, async () => {
    const { p, cerrar } = await abrir(320, true);
    try {
      await capturar(p, "320");
      const fila = p.locator('#lista-salidas > li[data-salida="ventilador_int"]');
      const medida = await fila.evaluate((li) => {
        const estado = li.querySelector("[data-estado-texto]")!;
        const r = estado.getBoundingClientRect();
        const f = li.getBoundingClientRect();
        return { cortado: estado.scrollWidth > estado.clientWidth + 1, dentro: r.right <= f.right + 1, desborda: li.scrollWidth > li.clientWidth + 1 };
      });
      expect(medida).toEqual({ cortado: false, dentro: true, desborda: false });
      expect(await p.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
      const pequenos = (await textosDibujo(p)).filter((t) => t.px < 11).map((t) => t.texto);
      expect(pequenos).toEqual([]);
    } finally {
      await cerrar();
    }
  });
});

describe("«Ahora» en una tablet táctil de 1024 × 768", () => {
  it.skipIf(!navegador)("el dibujo no se toca y su pista remite a la lista, que abre el menú de cada salida", { timeout: 120_000 }, async () => {
    const { p, cerrar } = await abrir(1024, true, 768);
    try {
      await capturar(p, "1024-tactil");
      expect(await p.evaluate(() => matchMedia("(pointer: coarse)").matches)).toBe(true);
      const figura = p.locator("[data-ahora-caja] figure[data-esquema-caja]");
      // El contenido es ancho: no vale la regla del móvil, sino la de pantalla táctil.
      expect(await p.locator("main").evaluate((m) => m.clientWidth / parseFloat(getComputedStyle(document.documentElement).fontSize))).toBeGreaterThan(40);
      const botones = figura.locator("[data-abrir-menu-pieza]");
      expect(await botones.count()).toBe(8);
      for (const b of await botones.all()) expect(await b.isVisible()).toBe(false);
      expect(await figura.getByRole("button").count()).toBe(0);
      expect(await figura.locator('[data-pista-esquema="dibujo"]').isVisible()).toBe(false);
      const pista = figura.locator('[data-pista-esquema="lista"]');
      expect(await pista.isVisible()).toBe(true);
      expect(await pista.locator("tspan").evaluate((t) => getComputedStyle(t).display)).toBe("none");
      // Tocar una pieza no abre nada ni quita la pista.
      await figura.locator('[data-pieza="luz"] > circle').tap();
      expect(await p.locator("[data-panel-salida]:popover-open").count()).toBe(0);
      expect(await pista.evaluate((t) => getComputedStyle(t).opacity)).toBe("1");
      // La lista sí: cada salida con su menú, de 44 px y sin pisar la vecina.
      const zonas = [];
      for (const b of await p.locator("#lista-salidas [data-abrir-menu-salida]").all()) zonas.push((await b.boundingBox())!);
      expect(zonas.length).toBe(8);
      for (const [i, a] of zonas.entries()) {
        expect(a.height).toBeGreaterThanOrEqual(TOQUE - 0.5);
        expect(a.width).toBeGreaterThanOrEqual(TOQUE - 0.5);
        for (const b of zonas.slice(i + 1)) {
          const ancho = Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x);
          const alto = Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y);
          expect(ancho > 0.5 && alto > 0.5, "dos zonas de la lista se pisan").toBe(false);
        }
      }
      await p.locator('#lista-salidas [data-abrir-menu-salida="ventilador_int"]').tap();
      await expect.poll(() => p.locator('#lista-salidas [data-panel-salida="ventilador_int"]').isVisible()).toBe(true);
    } finally {
      await cerrar();
    }
  });
});

describe("«Ahora» a 1440 px", () => {
  it.skipIf(!navegador)("no cambia: la letra del atributo, cada pieza con su menú tocable y la pista de tocar las piezas", { timeout: 120_000 }, async () => {
    const { p, cerrar } = await abrir(1440, false);
    try {
      await capturar(p, "1440");
      const textos = await textosDibujo(p);
      const distintos = textos.filter((t) => t.atributo > 0 && Math.abs(t.unidades - t.atributo) > 0.01).map((t) => `«${t.texto}» a ${t.unidades}`);
      expect(distintos, "textos con otra letra que la del atributo").toEqual([]);
      const figura = p.locator("[data-ahora-caja] figure[data-esquema-caja]");
      expect(await figura.locator('[data-pista-esquema="dibujo"]').isVisible()).toBe(true);
      expect(await figura.locator('[data-pista-esquema="lista"]').isVisible()).toBe(false);
      const botones = figura.locator("[data-abrir-menu-pieza]");
      expect(await botones.count()).toBe(8);
      for (const b of await botones.all()) expect(await b.isVisible()).toBe(true);
      // «Luz» sigue bajo su pieza y «Depósito» dentro del vaso.
      const luz = await figura.locator('[data-pieza="luz"]').evaluate((g) => {
        const circulo = g.querySelector(":scope > circle")!.getBoundingClientRect();
        const rotulo = g.querySelector("[data-rotulo-pieza]")!.getBoundingClientRect();
        return rotulo.top >= circulo.bottom - 1;
      });
      expect(luz).toBe(true);
      const deposito = await figura.locator("[data-deposito]").evaluate((g) => {
        const vaso = g.querySelector(":scope > rect")!.getBoundingClientRect();
        const rotulo = g.querySelector("[data-rotulo-deposito]")!.getBoundingClientRect();
        return rotulo.bottom <= vaso.bottom + 1;
      });
      expect(deposito).toBe(true);
      // La lista, una línea por salida, como antes.
      expect((await p.locator("#lista-salidas").boundingBox())!.height).toBeLessThan(400);
    } finally {
      await cerrar();
    }
  });
});
