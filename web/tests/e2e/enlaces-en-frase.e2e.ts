// Los enlaces de dentro de una frase en el móvil (`npm run test:e2e`): con Chromium a 390 × 844,
// táctil, sobre la web en modo demo, en cada página de tests/e2e/paginas.ts:
//
// - en un párrafo (o en la segunda línea de una tarea o de un insumo) con enlaces dentro del
//   texto, la distancia entre renglones es siempre la misma: el enlace no estira el suyo;
// - la zona táctil de esos enlaces no pisa la de otro enlace ni la de un botón o un desplegable
//   vecinos.
//
// El tamaño de lo que se toca y no va en una frase lo mide movil.e2e.ts. Si no hay Chromium
// instalado (`npx playwright install chromium`), se salta.

import { mkdtempSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { type Browser, type BrowserContext, type Page } from "playwright-core";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { arrancarEntorno, type EntornoE2E } from "./entorno";
import { abrirNavegador } from "./navegador";
import { paginasMovil } from "./paginas";

const navegador: Browser | null = await abrirNavegador(import.meta.url);

/** Páginas que se miden a la vez, cada una en su pestaña. */
const PESTANAS = 4;
const carpeta = mkdtempSync(path.join(os.tmpdir(), "setops-e2e-frases-"));
const BASE_DEMO = path.join(carpeta, "demo.db");
let e: EntornoE2E;
let contexto: BrowserContext;
let paginas: string[] = [];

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
  contexto = await navegador.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, locale: "es-ES" });
  const db = new DatabaseSync(BASE_DEMO, { readOnly: true });
  try {
    const primerId = (consulta: string) => (db.prepare(consulta).get() as { id: number }).id;
    paginas = paginasMovil({
      estacion: primerId("SELECT id FROM estaciones ORDER BY id"),
      cultivo: primerId("SELECT id FROM cultivos WHERE fin IS NULL ORDER BY id"),
      insumo: primerId("SELECT id FROM insumos WHERE retirado_en IS NULL ORDER BY id"),
      regla: primerId("SELECT id FROM reglas ORDER BY id"),
    });
  } finally {
    db.close();
  }
});

afterAll(async () => {
  await contexto?.close();
  await navegador?.close();
  await e?.parar();
  rmSync(carpeta, { recursive: true, force: true });
});

interface Medida {
  /** Frases con enlaces que ocupan más de un renglón. */
  variosRenglones: number;
  /** Enlaces dentro de una frase. */
  enlaces: number;
  desiguales: string[];
  pisados: string[];
}

async function medir(p: Page): Promise<Medida> {
  return p.evaluate(() => {
    const corto = (el: Element) => (el.textContent || el.getAttribute("aria-label") || "").trim().replace(/\s+/g, " ").slice(0, 60);
    const visible = (el: Element) => {
      const r = el.getBoundingClientRect();
      return r.width > 1 && r.height > 1 && el.checkVisibility({ visibilityProperty: true, opacityProperty: true });
    };
    // El bloque de texto en el que va un enlace, si va en línea con más texto alrededor.
    const fraseDe = (a: Element): Element | null => {
      if (!visible(a) || getComputedStyle(a).position === "absolute") return null;
      let bloque = a.parentElement!;
      while (getComputedStyle(bloque).display === "inline") bloque = bloque.parentElement!;
      const frase = bloque.matches("p") ? bloque : a.closest("[data-tarea-datos], [data-cajas-insumo]");
      if (!frase || /flex|grid/.test(getComputedStyle(frase).display)) return null;
      return corto(frase).length > corto(a).length + 3 ? frase : null;
    };
    const enlaces = [...document.querySelectorAll("main a[href]")].filter((a) => !a.matches("[data-slot=button]") && fraseDe(a));
    const frases = [...new Set(enlaces.map((a) => fraseDe(a)!))];

    const desiguales: string[] = [];
    let variosRenglones = 0;
    for (const frase of frases) {
      // El centro de cada renglón, por los trozos de texto que lo forman.
      const centros: number[] = [];
      const textos = document.createTreeWalker(frase, NodeFilter.SHOW_TEXT);
      while (textos.nextNode()) {
        const nodo = textos.currentNode;
        if (!nodo.textContent!.trim()) continue;
        const trozo = document.createRange();
        trozo.selectNodeContents(nodo);
        // Lo escondido a la vista (1 × 1 px) no ocupa renglón.
        for (const r of trozo.getClientRects()) if (r.width > 1) centros.push((r.top + r.bottom) / 2);
      }
      const renglones: number[] = [];
      for (const c of centros.sort((a, b) => a - b)) if (!renglones.length || c - renglones[renglones.length - 1] > 6) renglones.push(c);
      const saltos = renglones.slice(1).map((c, i) => c - renglones[i]);
      if (saltos.length) variosRenglones++;
      // El alto del renglón es el del texto, también si la frase solo tiene uno.
      const estilo = getComputedStyle(frase);
      const renglon = parseFloat(estilo.lineHeight);
      const alto = frase.getBoundingClientRect().height - parseFloat(estilo.paddingTop) - parseFloat(estilo.paddingBottom);
      const estirado = estilo.display !== "inline" && alto > renglones.length * renglon + 2;
      if (estirado || saltos.some((s) => Math.abs(s - renglon) > 1.5)) {
        desiguales.push(`«${corto(frase)}»: renglón de ${renglon} px, saltos de ${saltos.map((s) => s.toFixed(1)).join(", ") || "—"} y ${alto.toFixed(1)} px de alto`);
      }
    }

    const pisados: string[] = [];
    const tocables = [...document.querySelectorAll("main :is(a[href], button, summary, select, input:not([type=hidden]), textarea)")].filter(visible);
    for (const a of enlaces) {
      for (const otro of tocables) {
        if (otro === a || (enlaces.includes(otro) && enlaces.indexOf(otro) < enlaces.indexOf(a))) continue;
        // Lo fijo o pegado (la cabecera, la barra de guardar) pasa por encima al desplazar.
        let fijo: Element | null = otro;
        while (fijo && !/fixed|sticky/.test(getComputedStyle(fijo).position)) fijo = fijo.parentElement;
        if (fijo) continue;
        const pisa = [...a.getClientRects()].some((r) =>
          [...otro.getClientRects()].some(
            (q) => Math.min(r.right, q.right) - Math.max(r.left, q.left) > 0.5 && Math.min(r.bottom, q.bottom) - Math.max(r.top, q.top) > 0.5,
          ),
        );
        if (pisa) pisados.push(`«${corto(a)}» y «${corto(otro)}»`);
      }
    }
    return { variosRenglones, enlaces: enlaces.length, desiguales, pisados };
  });
}

describe("los enlaces dentro de una frase, a 390 px", () => {
  it.skipIf(!navegador)("no separan los renglones ni pisan lo que se toca al lado", { timeout: 300_000 }, async () => {
    const fallos: string[] = [];
    let variosRenglones = 0;
    let enlaces = 0;
    const cola = [...paginas];
    await Promise.all(
      Array.from({ length: PESTANAS }, async () => {
        const p = await contexto.newPage();
        try {
          for (let ruta = cola.shift(); ruta; ruta = cola.shift()) {
            const r = await p.goto(`${e.url}${ruta}`, { waitUntil: "load" });
            expect(r?.status(), `GET ${ruta}`).toBe(200);
            await p.waitForLoadState("networkidle").catch(() => {});
            const m = await medir(p);
            variosRenglones += m.variosRenglones;
            enlaces += m.enlaces;
            for (const d of m.desiguales) fallos.push(`${ruta}: renglones desiguales en ${d}`);
            for (const d of m.pisados) fallos.push(`${ruta}: se pisan ${d}`);
          }
        } finally {
          await p.close();
        }
      }),
    );
    expect(fallos.sort().join("\n")).toBe("");
    // Que la prueba haya encontrado frases que medir.
    expect(enlaces).toBeGreaterThan(20);
    expect(variosRenglones).toBeGreaterThan(5);
  });
});
