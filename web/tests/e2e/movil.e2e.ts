// Las páginas principales en un móvil (`npm run test:e2e`): con Chromium de Playwright
// (`playwright-core`) a 390 × 844, táctil, sobre la web en modo demo, en cada página de la
// barra (y en la estación y el cultivo de la demo):
//
// - nada de lo que se toca mide menos de 44 px de alto o de ancho (--toque-min, WCAG 2.5.5),
//   salvo un enlace dentro de una frase (la excepción de WCAG para el texto corrido) y una
//   casilla cuya etiqueta ya es la zona táctil;
// - la cabecera de la sección ocupa como mucho dos filas: la del título (con su estado y el
//   menú «⋯») y la de las pestañas;
// - con la vista por defecto, la página no pasa de seis pantallas de alto, salvo las listas que
//   se paginan (`PAGINABLES`): su alto depende de lo que haya en la página que se ve.
//
// Si no hay Chromium instalado (`npx playwright install chromium`), se salta.

import { mkdtempSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { chromium, type Browser, type BrowserContext, type Page } from "playwright-core";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { arrancarEntorno, type EntornoE2E } from "./entorno";

const navegador: Browser | null = await chromium.launch().catch(() => null);

const ANCHO = 390;
const ALTO = 844;
/** La zona táctil mínima (--toque-min en estilos/variables.css). */
const TOQUE = 44;
/** El tope de alto de una página, en pantallas. */
const PANTALLAS = 6;
/**
 * Las listas paginables, sin tope de alto: el calendario va por meses (o semanas) con «Mes
 * anterior» y «Mes siguiente», y en un mes cargado su agenda es tan larga como lo que tenga.
 */
const PAGINABLES = new Set(["/calendario"]);
const carpeta = mkdtempSync(path.join(os.tmpdir(), "setops-e2e-movil-"));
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
  });
  contexto = await navegador.newContext({ viewport: { width: ANCHO, height: ALTO }, isMobile: true, hasTouch: true, locale: "es-ES" });
  const estacion = primerId("SELECT id FROM estaciones ORDER BY id");
  const cultivo = primerId("SELECT id FROM cultivos WHERE fin IS NULL ORDER BY id");
  // Las de la barra (src/lib/navegacion.ts), la estación y el cultivo de la demo.
  paginas = [
    "/inicio",
    "/actividad",
    "/actividad/alertas",
    "/tareas",
    "/calendario",
    "/cultivos",
    `/cultivos/${cultivo}`,
    "/rendimiento",
    `/estaciones/${estacion}`,
    "/graficas",
    "/reglas",
    "/inventario",
    "/informes",
    "/sistema",
    "/referencia/ayuda",
    "/referencia/novedades",
  ];
});

afterAll(async () => {
  await contexto?.close();
  await navegador?.close();
  await e?.parar();
  rmSync(carpeta, { recursive: true, force: true });
});

/** El primer id de una consulta sobre la base de la demo. */
function primerId(consulta: string): number {
  const db = new DatabaseSync(BASE_DEMO, { readOnly: true });
  try {
    return (db.prepare(consulta).get() as { id: number }).id;
  } finally {
    db.close();
  }
}

interface Medida {
  pequenos: string[];
  filasCabecera: number;
  alto: number;
}

/** Lo que se toca y es pequeño, las filas de la cabecera de la sección y el alto de la página. */
async function medir(p: Page, toque: number, detalle = false): Promise<Medida> {
  return p.evaluate(([toque, detalle]) => {
    const visible = (el: Element) => {
      const r = el.getBoundingClientRect();
      if (r.width === 0 || r.height === 0) return false;
      const estilo = getComputedStyle(el);
      if (estilo.visibility === "hidden" || Number(estilo.opacity) === 0) return false;
      if (el.closest("[inert], [aria-hidden='true']")) return false;
      // Fuera de la página (el enlace «Saltar al contenido» hasta que recibe el foco).
      return r.right + scrollX > 0 && r.bottom + scrollY > 0;
    };
    // Un enlace dentro de una frase: en línea y con más texto alrededor en su bloque.
    const enFrase = (el: Element) => {
      if (el.tagName !== "A" || !getComputedStyle(el).display.startsWith("inline") || getComputedStyle(el).display === "inline-flex") return false;
      const bloque = el.closest("p, li, dd, td, figcaption, small");
      if (!bloque) return false;
      return (bloque.textContent ?? "").trim().length > (el.textContent ?? "").trim().length + 3;
    };
    const selector = [
      "a[href]",
      "button",
      "input:not([type=hidden])",
      "select",
      "textarea",
      "summary",
      "[role=button]",
      "[tabindex]:not([tabindex='-1'])",
    ].join(", ");
    const pequenos: string[] = [];
    for (const el of document.querySelectorAll(selector)) {
      if (!visible(el) || enFrase(el)) continue;
      // Escondida a la vista (`.solo-lector`, la casilla del menú): se toca su etiqueta.
      if (el.getBoundingClientRect().width <= 1 && el.getBoundingClientRect().height <= 1) continue;
      // Una casilla o una opción con su etiqueta: la etiqueta es la zona táctil.
      if (el.matches("input[type=checkbox], input[type=radio]")) {
        const etiquetas = [...((el as HTMLInputElement).labels ?? [])];
        if (etiquetas.some((l) => visible(l) && l.getBoundingClientRect().height >= toque - 0.5)) continue;
      }
      // Lo que no recibe el dedo (el deslizador del teclado de una gráfica, que la cubre): no es una zona táctil.
      if (getComputedStyle(el).pointerEvents === "none") continue;
      const r = el.getBoundingClientRect();
      if (r.height >= toque - 0.5 && r.width >= toque - 0.5) continue;
      const marcas = [el.id ? `#${el.id}` : "", ...[...el.attributes].filter((at) => at.name.startsWith("data-")).map((at) => `[${at.name}]`)].join("");
      const texto = (el.textContent || el.getAttribute("aria-label") || (el as HTMLInputElement).name || "").trim().replace(/\s+/g, " ").slice(0, 40);
      // Con SETOPS_E2E_INFORME, también sus antepasados con su id y sus data-* (para buscarlo en el código).
      const marcasDe = (x: Element) => [x.id ? `#${x.id}` : "", ...[...x.attributes].filter((at) => at.name.startsWith("data-")).map((at) => `[${at.name}]`)].join("");
      const ruta = (x: Element | null, n: number): string => (!x || n === 0 ? "" : `${ruta(x.parentElement, n - 1)} ${x.tagName.toLowerCase()}${marcasDe(x)}`);
      const donde = detalle ? ` ‹${ruta(el.parentElement, 4)}›` : "";
      pequenos.push(`${el.tagName.toLowerCase()}${marcas} «${texto}» ${Math.round(r.width)}×${Math.round(r.height)}${donde}`);
    }
    // Filas de la cabecera: los bloques visibles que la forman, agrupados por su posición vertical.
    const cabecera = document.querySelector("main [data-cabecera-seccion]:not([data-pegada='no'])");
    let filasCabecera = 0;
    if (cabecera) {
      // De arriba abajo: cada fila empieza en lo más alto que aún no cabe en la anterior, y mide la zona táctil.
      const tops = [...cabecera.querySelectorAll("h1, a, button, summary, p, span, [data-pestanas] li")]
        // Lo escondido a la vista (`.solo-lector`, 1 × 1 px) no ocupa fila.
        .filter((h) => visible(h) && h.getBoundingClientRect().width > 1)
        .map((h) => h.getBoundingClientRect().top)
        .sort((a, b) => a - b);
      const filas: number[] = [];
      for (const t of tops) if (!filas.length || t >= filas[filas.length - 1] + toque - 1) filas.push(t);
      filasCabecera = filas.length;
    }
    return { pequenos, filasCabecera, alto: document.documentElement.scrollHeight };
  }, [toque, detalle] as const);
}

describe("las páginas principales en un móvil de 390 px", () => {
  it.skipIf(!navegador)("zonas táctiles de 44 px, cabecera de dos filas y como mucho seis pantallas de alto", { timeout: 600_000 }, async () => {
    const informe: string[] = [];
    const p = await contexto.newPage();
    try {
      for (const ruta of paginas) {
        const r = await p.goto(`${e.url}${ruta}`, { waitUntil: "load" });
        expect(r?.status(), `GET ${ruta}`).toBe(200);
        await p.waitForLoadState("networkidle").catch(() => {});
        const m = await medir(p, TOQUE, Boolean(process.env.SETOPS_E2E_INFORME));
        const fallos: string[] = [];
        if (m.pequenos.length) fallos.push(`${m.pequenos.length} controles de menos de ${TOQUE} px:\n      ${m.pequenos.join("\n      ")}`);
        if (m.filasCabecera > 2) fallos.push(`la cabecera ocupa ${m.filasCabecera} filas`);
        if (m.alto > PANTALLAS * ALTO && !PAGINABLES.has(ruta)) fallos.push(`mide ${m.alto} px de alto (${(m.alto / ALTO).toFixed(1)} pantallas)`);
        if (process.env.SETOPS_E2E_INFORME) console.log(`${ruta}: ${m.pequenos.length} pequeños, ${m.filasCabecera} filas, ${(m.alto / ALTO).toFixed(1)} pantallas`);
        if (fallos.length) informe.push(`${ruta}:\n    ${fallos.join("\n    ")}`);
      }
    } finally {
      await p.close();
    }
    expect(informe.join("\n"), "páginas que no caben bien en el móvil").toBe("");
  });
});

describe("el «⋯» de la cabecera en el móvil", () => {
  it.skipIf(!navegador)("abre las acciones de la sección (y «Editar vista») y se cierra con Escape", async () => {
    const estacion = primerId("SELECT id FROM estaciones ORDER BY id");
    const p = await contexto.newPage();
    try {
      await p.goto(`${e.url}/estaciones/${estacion}`, { waitUntil: "load" });
      const acciones = p.locator("[data-cabecera-acciones]");
      expect(await acciones.isVisible()).toBe(false);
      await p.locator("[data-mas-cabecera]").click();
      await expect.poll(() => acciones.isVisible()).toBe(true);
      expect(await acciones.locator("[data-botones-panel] a").allTextContents()).toEqual(["Consignas", "Instalación", "Mantenimiento"]);
      expect(await acciones.locator("[data-editar-vista]").isVisible()).toBe(true);
      await p.keyboard.press("Escape");
      await expect.poll(() => acciones.isVisible()).toBe(false);
    } finally {
      await p.close();
    }
  });
});

describe("el selector de caja en la cabecera del móvil", () => {
  /** Las dos cajas de la demo, en orden. */
  const cajas = () => {
    const db = new DatabaseSync(BASE_DEMO, { readOnly: true });
    try {
      return (db.prepare("SELECT id FROM estaciones ORDER BY id").all() as { id: number }[]).map((f) => f.id);
    } finally {
      db.close();
    }
  };

  /** Del «Histórico» de una caja al de la otra con el ▾: dos toques, sin abrir «Más». */
  async function cambiarDeCaja(p: Page) {
    const [a, b] = cajas();
    await p.goto(`${e.url}/estaciones/${a}/historico`, { waitUntil: "load" });
    const boton = p.locator("[data-selector-caja]");
    expect(await boton.getAttribute("aria-label")).toMatch(/^Cambiar de caja \(estás en .+\)$/);
    const lista = p.locator("[data-lista-selector-caja]");
    expect(await lista.isVisible()).toBe(false);
    await boton.click();
    await expect.poll(() => lista.isVisible()).toBe(true);
    // Solo las demás cajas, cada una a su «Histórico».
    expect(await lista.locator("a").evaluateAll((as) => as.map((x) => new URL((x as HTMLAnchorElement).href).pathname))).toEqual([`/estaciones/${b}/historico`]);
    await Promise.all([p.waitForURL(`**/estaciones/${b}/historico`), lista.locator(`[data-caja-selector="${b}"]`).click()]);
    expect(new URL(p.url()).pathname).toBe(`/estaciones/${b}/historico`);
  }

  it.skipIf(!navegador)("de /estaciones/<a>/historico a /estaciones/<b>/historico en dos toques; el ▾ mide 44 px", { timeout: 120_000 }, async () => {
    const p = await contexto.newPage();
    try {
      await cambiarDeCaja(p);
      const r = await p.locator("[data-selector-caja]").boundingBox();
      expect(r!.width).toBeGreaterThanOrEqual(TOQUE - 0.5);
      expect(r!.height).toBeGreaterThanOrEqual(TOQUE - 0.5);
      // Los enlaces de la lista, también.
      await p.locator("[data-selector-caja]").click();
      const enlaces = await p.locator("[data-lista-selector-caja] a").evaluateAll((as) => as.map((x) => x.getBoundingClientRect().height));
      for (const h of enlaces) expect(h).toBeGreaterThanOrEqual(TOQUE - 0.5);
    } finally {
      await p.close();
    }
  });

  it.skipIf(!navegador)("funciona sin JavaScript", { timeout: 120_000 }, async () => {
    const sinJs = await navegador!.newContext({ viewport: { width: ANCHO, height: ALTO }, isMobile: true, hasTouch: true, locale: "es-ES", javaScriptEnabled: false });
    try {
      await cambiarDeCaja(await sinJs.newPage());
    } finally {
      await sinJs.close();
    }
  });

  it.skipIf(!navegador)("con la barra lateral a la vista (escritorio) no sale", async () => {
    const escritorio = await navegador!.newContext({ viewport: { width: 1440, height: 900 }, locale: "es-ES" });
    try {
      const p = await escritorio.newPage();
      await p.goto(`${e.url}/estaciones/${cajas()[0]}`, { waitUntil: "load" });
      expect(await p.locator("[data-selector-caja]").count()).toBe(1);
      expect(await p.locator("[data-selector-caja]").isVisible()).toBe(false);
    } finally {
      await escritorio.close();
    }
  });
});

describe("comparar cajas en Estaciones", () => {
  /** Dónde está cada columna de la comparación: su borde izquierdo y su alto de arriba y abajo. */
  async function columnas(p: Page): Promise<{ x: number; arriba: number; abajo: number }[]> {
    return p.locator("#comparar [data-caja-comparada]").evaluateAll((cs) =>
      cs.map((c) => {
        const r = c.getBoundingClientRect();
        return { x: Math.round(r.left), arriba: Math.round(r.top), abajo: Math.round(r.bottom) };
      }),
    );
  }

  it.skipIf(!navegador)("en el móvil, las cajas apiladas con sus gráficas y sin desbordar; en escritorio, lado a lado", { timeout: 120_000 }, async () => {
    const p = await contexto.newPage();
    try {
      await p.goto(`${e.url}/estaciones`, { waitUntil: "load" });
      await p.waitForLoadState("networkidle").catch(() => {});
      const movil = await columnas(p);
      expect(movil).toHaveLength(2);
      expect(movil[1].x).toBe(movil[0].x);
      expect(movil[1].arriba).toBeGreaterThanOrEqual(movil[0].abajo);
      expect(await p.locator("#comparar [data-grafica-cajas]").count()).toBe(3);
      expect(await p.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(ANCHO);
      const m = await medir(p, TOQUE, true);
      expect(m.pequenos).toEqual([]);
    } finally {
      await p.close();
    }
    const escritorio = await navegador!.newContext({ viewport: { width: 1440, height: 900 }, locale: "es-ES" });
    try {
      const p = await escritorio.newPage();
      await p.goto(`${e.url}/estaciones`, { waitUntil: "load" });
      const ancho = await columnas(p);
      expect(ancho).toHaveLength(2);
      expect(ancho[1].x).toBeGreaterThan(ancho[0].x);
      expect(ancho[1].arriba).toBe(ancho[0].arriba);
    } finally {
      await escritorio.close();
    }
  });
});

describe("una tablet táctil de 1024 px", () => {
  it.skipIf(!navegador)("la zona táctil sale por ser táctil (`pointer: coarse`), no solo por el ancho", { timeout: 300_000 }, async () => {
    const tablet = await navegador!.newContext({ viewport: { width: 1024, height: 768 }, hasTouch: true, locale: "es-ES" });
    const informe: string[] = [];
    try {
      const p = await tablet.newPage();
      for (const ruta of ["/inicio", "/tareas", "/inventario", "/sistema"]) {
        await p.goto(`${e.url}${ruta}`, { waitUntil: "load" });
        await p.waitForLoadState("networkidle").catch(() => {});
        expect(await p.evaluate(() => matchMedia("(pointer: coarse)").matches), "la tablet se emula táctil").toBe(true);
        // Con sitio, las acciones van en la fila del título y el «⋯» no sale.
        expect(await p.locator("[data-mas-cabecera]").isVisible(), `«⋯» en ${ruta}`).toBe(false);
        const m = await medir(p, TOQUE, Boolean(process.env.SETOPS_E2E_INFORME));
        if (process.env.SETOPS_E2E_INFORME) console.log(`tablet ${ruta}: ${m.pequenos.length} pequeños`);
        if (m.pequenos.length) informe.push(`${ruta}: ${m.pequenos.length} controles de menos de ${TOQUE} px:\n    ${m.pequenos.join("\n    ")}`);
      }
    } finally {
      await tablet.close();
    }
    expect(informe.join("\n"), "controles pequeños en una tablet táctil").toBe("");
  });
});
