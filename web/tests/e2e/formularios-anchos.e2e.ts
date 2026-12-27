// Formularios y ajustes en pantallas anchas (web/README.md, «Estilos»: `rejilla-secciones`), en un
// navegador de verdad (Chromium de Playwright) contra la web compilada en modo demo. A 2560 px los
// grupos de consignas, los ajustes de `/sistema`, las tablas de `/inventario` y las cajas del
// informe semanal van lado a lado; los campos no se estiran; en el portátil y en el móvil sigue
// todo en una columna; y el índice lateral marca el grupo al que se salta aunque comparta fila.
// Si no hay Chromium instalado, se salta.

import { mkdtempSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { type Browser, type BrowserContext, type Page } from "playwright-core";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { arrancarEntorno, type EntornoE2E } from "./entorno";
import { abrirNavegador } from "./navegador";

const navegador: Browser | null = await abrirNavegador(import.meta.url);

const carpeta = mkdtempSync(path.join(os.tmpdir(), "setops-e2e-formularios-anchos-"));
let e: EntornoE2E;
const contextos: BrowserContext[] = [];

beforeAll(async () => {
  if (!navegador) return;
  e = await arrancarEntorno([], undefined, {
    SETOPS_DEMO: "si",
    SETOPS_DEMO_DB: path.join(carpeta, "demo.db"),
    SETOPS_DEMO_PUERTO: "0",
    SETOPS_DEMO_DIAS: "3",
    SETOPS_DEMO_REINICIO: "no",
  });
});

afterAll(async () => {
  for (const c of contextos) await c.close();
  await navegador?.close();
  await e?.parar();
  rmSync(carpeta, { recursive: true, force: true });
});

async function abrir(ancho: number, ruta: string): Promise<Page> {
  const contexto = await navegador!.newContext({ viewport: { width: ancho, height: ancho < 500 ? 844 : 1200 }, locale: "es-ES" });
  contextos.push(contexto);
  const p = await contexto.newPage();
  await p.goto(e.url + ruta, { waitUntil: "networkidle" });
  return p;
}

/** Cuántos elementos visibles de `selector` hay en cada fila, de arriba abajo, y si la página desborda. */
async function filas(p: Page, selector: string): Promise<{ filas: number[]; desborda: boolean }> {
  return p.evaluate((sel) => {
    const porFila = new Map<number, number>();
    for (const el of document.querySelectorAll(sel)) {
      const r = el.getBoundingClientRect();
      if (r.width === 0) continue;
      const y = Math.round(r.top + window.scrollY);
      porFila.set(y, (porFila.get(y) ?? 0) + 1);
    }
    return {
      filas: [...porFila.entries()].sort((a, b) => a[0] - b[0]).map(([, n]) => n),
      desborda: document.documentElement.scrollWidth > window.innerWidth,
    };
  }, selector);
}

/** El enlace del índice lateral que está marcado. */
const marcado = (p: Page) => p.evaluate(() => (document.querySelector("a[data-indice][aria-current]") as HTMLElement | null)?.dataset.indice ?? null);

const CONSIGNAS = "[data-grupos-consignas] > fieldset";
const AJUSTES = "[data-secciones-sistema] [data-plegable]";

describe.skipIf(!navegador)("formularios y ajustes en pantallas anchas", () => {
  it("Configuración a 2560 px: los grupos de consignas, de dos en dos o más, sin campos estirados", async () => {
    const p = await abrir(2560, "/estaciones/1/configuracion");
    const grupos = await filas(p, CONSIGNAS);
    expect(grupos.desborda).toBe(false);
    expect(grupos.filas[0]).toBeGreaterThanOrEqual(2);
    // Un número sigue siendo un campo corto (24rem como mucho) y el desplegable de perfiles no pasa del ancho de lectura.
    const anchos = await p.evaluate(() => ({
      campo: Math.max(...[...document.querySelectorAll("[data-grupos-consignas] input")].map((i) => i.getBoundingClientRect().width)),
      perfil: document.querySelector("#perfil")!.getBoundingClientRect().width,
    }));
    expect(anchos.campo).toBeLessThanOrEqual(384);
    expect(anchos.perfil).toBeLessThanOrEqual(672);
    // Luz, aire y bomba, y las secciones cortas (plazas, alertas, nombre…), también lado a lado.
    expect((await filas(p, "[data-bloques-funciones] > *")).filas[0]).toBeGreaterThanOrEqual(2);
    expect(Math.max(...(await filas(p, "[data-plegable][data-en-columna]")).filas)).toBeGreaterThanOrEqual(2);
  });

  it("Configuración: el índice marca la sección a la que se salta, aunque sea corta o comparta fila", async () => {
    for (const ancho of [2560, 1280]) {
      const p = await abrir(ancho, "/estaciones/1/configuracion");
      for (const id of ["plazas", "alertas-caja", "nombre", "consignas"]) {
        await p.click(`a[data-indice="${id}"]`);
        await expect.poll(() => marcado(p), { message: `${id} a ${ancho} px` }).toBe(id);
      }
    }
  });

  it("/sistema a 2560 px: los ajustes en columnas, y el índice marca cada uno", async () => {
    const p = await abrir(2560, "/sistema");
    const ajustes = await filas(p, AJUSTES);
    expect(ajustes.desborda).toBe(false);
    expect(ajustes.filas[0]).toBeGreaterThanOrEqual(2);
    for (const id of ["consumo", "alertas", "acceso", "estaciones"]) {
      await p.click(`a[data-indice="${id}"]`);
      await expect.poll(() => marcado(p), { message: id }).toBe(id);
    }
  });

  it("/inventario a 2560 px: insumos y equipo lado a lado, con sus tablas enteras", async () => {
    const p = await abrir(2560, "/inventario");
    const tablas = await filas(p, "[data-reparto-inventario] > *");
    expect(tablas.desborda).toBe(false);
    expect(tablas.filas[0]).toBeGreaterThanOrEqual(2);
    const cortadas = await p.evaluate(() =>
      [...document.querySelectorAll("[data-reparto-inventario] table")].filter((t) => {
        // Ninguna caja de las que envuelven la tabla tiene que desplazarse para enseñarla entera.
        for (let caja = t.parentElement; caja && !caja.hasAttribute("data-reparto-inventario"); caja = caja.parentElement) {
          if (caja.scrollWidth > caja.clientWidth + 1) return true;
        }
        return false;
      }).length,
    );
    expect(cortadas).toBe(0);
  });

  it("/informes a 2560 px: las cajas, lado a lado", async () => {
    const p = await abrir(2560, "/informes");
    const cajas = await filas(p, "[data-informes] > [data-informe-estacion]");
    expect(cajas.desborda).toBe(false);
    // Las cuatro cajas de la demo: tres en la primera fila y la otra debajo.
    expect(cajas.filas).toEqual([3, 1]);
  });

  it("en el portátil y en el móvil, una columna y sin desbordar", async () => {
    for (const ancho of [1280, 390]) {
      for (const [ruta, selector] of [
        ["/estaciones/1/configuracion", CONSIGNAS],
        ["/sistema", AJUSTES],
        ["/inventario", "[data-reparto-inventario] > *"],
        ["/informes", "[data-informes] > [data-informe-estacion]"],
      ] as const) {
        const p = await abrir(ancho, ruta);
        const r = await filas(p, selector);
        expect(r.desborda, `${ruta} a ${ancho} px`).toBe(false);
        expect(Math.max(...r.filas), `${ruta} a ${ancho} px`).toBe(1);
        await p.context().close();
      }
    }
  });
});
