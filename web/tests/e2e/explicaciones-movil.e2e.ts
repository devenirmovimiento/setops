// El «?» de las explicaciones y los espacios apretados en un móvil (`npm run test:e2e`): con
// Chromium de Playwright (`playwright-core`) a 390 × 844, táctil (`hasTouch`), sobre la web en
// modo demo (con los espacios apretados de la que era la densidad «compacta», ya la única), en
// cada página de tests/e2e/paginas.ts:
//
// - cada «?» a la vista (el de una sección o un bloque, `Seccion` y `Explicacion` en
//   compartidos.tsx; el único de un grupo o una página, `ayuda-bloque.tsx`; y el de un término,
//   `AyudaTermino`) se toca en 44 × 44 px, abre su texto
//   junto al control, dentro de la pantalla, y se cierra al tocar fuera;
// - el motivo de la columna «Estado» de las salidas, en «Placa y composición», abre su frase
//   dentro de la ficha sin descuadrarla;
// - nada de lo que se toca mide menos de 44 × 44 px (el mismo criterio que movil.e2e.ts, la
//   auditoría del PR #255: el relleno apretado no baja la zona táctil);
// - nada desborda en horizontal: el documento no pasa de 390 px de ancho.
//
// Si no hay Chromium instalado (`npx playwright install chromium`), se salta.

import { mkdtempSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { type Browser, type BrowserContext, type Locator, type Page } from "playwright-core";
import { abrirNavegador } from "./navegador";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { arrancarEntorno, type EntornoE2E } from "./entorno";
import { paginasMovil } from "./paginas";

const navegador: Browser | null = await abrirNavegador(import.meta.url);

const ANCHO = 390;
const ALTO = 844;
/** La zona táctil mínima (--toque-min en estilos/variables.css). */
const TOQUE = 44;
/** Lo más lejos del «?» que puede empezar su texto para estar «junto al control», en px. */
const JUNTO = 2 * TOQUE;
const carpeta = mkdtempSync(path.join(os.tmpdir(), "setops-e2e-explicaciones-"));
const BASE_DEMO = path.join(carpeta, "demo.db");
let e: EntornoE2E;
let contexto: BrowserContext;
let paginas: string[] = [];
let estacion = 0;

beforeAll(async () => {
  if (!navegador) return;
  e = await arrancarEntorno([], undefined, {
    SETOPS_DEMO: "si",
    SETOPS_DEMO_DB: BASE_DEMO,
    SETOPS_DEMO_PUERTO: "0",
    SETOPS_DEMO_DIAS: "3",
    SETOPS_DEMO_REINICIO: "no",
  });
  contexto = await navegador.newContext({ viewport: { width: ANCHO, height: ALTO }, isMobile: true, hasTouch: true, locale: "es-ES" });
  estacion = primerId("SELECT id FROM estaciones ORDER BY id");
  paginas = paginasMovil({
    estacion,
    cultivo: primerId("SELECT id FROM cultivos WHERE fin IS NULL ORDER BY id"),
    insumo: primerId("SELECT id FROM insumos WHERE retirado_en IS NULL ORDER BY id"),
    regla: primerId("SELECT id FROM reglas ORDER BY id"),
  });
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

async function abrir(p: Page, ruta: string) {
  const r = await p.goto(`${e.url}${ruta}`, { waitUntil: "load" });
  expect(r?.status(), `GET ${ruta}`).toBe(200);
  await p.waitForLoadState("networkidle").catch(() => {});
}

/** Lo que se toca y mide menos de `toque` (el mismo criterio que movil.e2e.ts) y el ancho del documento. */
async function medir(p: Page, toque: number): Promise<{ pequenos: string[]; ancho: number; desbordan: string[] }> {
  return p.evaluate((toque) => {
    const visible = (el: Element) => {
      const r = el.getBoundingClientRect();
      if (r.width === 0 || r.height === 0) return false;
      const estilo = getComputedStyle(el);
      if (estilo.visibility === "hidden" || Number(estilo.opacity) === 0) return false;
      if (el.closest("[inert], [aria-hidden='true']")) return false;
      return r.right + scrollX > 0 && r.bottom + scrollY > 0;
    };
    // Un enlace dentro de una frase: la excepción de WCAG para el texto corrido.
    const enFrase = (el: Element) => {
      if (el.tagName !== "A" || !getComputedStyle(el).display.startsWith("inline") || getComputedStyle(el).display === "inline-flex") return false;
      const bloque = el.closest("p, li, dd, td, figcaption, small, [data-tarea-datos]");
      if (!bloque) return false;
      return (bloque.textContent ?? "").trim().length > (el.textContent ?? "").trim().length + 3;
    };
    const marcas = (x: Element) => [x.id ? `#${x.id}` : "", ...[...x.attributes].filter((at) => at.name.startsWith("data-")).map((at) => `[${at.name}]`)].join("");
    const selector = "a[href], button, input:not([type=hidden]), select, textarea, summary, [role=button], [tabindex]:not([tabindex='-1'])";
    const pequenos: string[] = [];
    for (const el of document.querySelectorAll(selector)) {
      if (!visible(el) || enFrase(el)) continue;
      const r = el.getBoundingClientRect();
      if (r.width <= 1 && r.height <= 1) continue;
      if (el.matches("input[type=checkbox], input[type=radio]")) {
        const etiquetas = [...((el as HTMLInputElement).labels ?? [])];
        if (etiquetas.some((l) => visible(l) && l.getBoundingClientRect().height >= toque - 0.5)) continue;
      }
      if (getComputedStyle(el).pointerEvents === "none") continue;
      if (r.height >= toque - 0.5 && r.width >= toque - 0.5) continue;
      const texto = (el.textContent || el.getAttribute("aria-label") || (el as HTMLInputElement).name || "").trim().replace(/\s+/g, " ").slice(0, 40);
      pequenos.push(`${el.tagName.toLowerCase()}${marcas(el)} «${texto}» ${Math.round(r.width)}×${Math.round(r.height)}`);
    }
    // Lo que se sale por la derecha de un padre que sí cabe, fuera de algo que se desplaza o recorta.
    const ventana = document.documentElement.clientWidth;
    const ancho = document.documentElement.scrollWidth;
    const desbordan: string[] = [];
    if (ancho > ventana) {
      const recortado = (el: Element) => {
        for (let x = el.parentElement; x && x !== document.body; x = x.parentElement) if (getComputedStyle(x).overflowX !== "visible") return true;
        return false;
      };
      for (const el of document.querySelectorAll("body *")) {
        const r = el.getBoundingClientRect();
        if (r.width === 0 || r.right <= ventana + 0.5) continue;
        const padre = el.parentElement;
        if (padre && padre !== document.body && padre.getBoundingClientRect().right > ventana + 0.5) continue;
        if (recortado(el)) continue;
        desbordan.push(`${el.tagName.toLowerCase()}${marcas(el)} «${(el.textContent ?? "").trim().slice(0, 40)}» hasta x=${Math.round(r.right)}`);
        if (desbordan.length >= 5) break;
      }
    }
    return { pequenos, ancho, desbordan };
  }, toque);
}

/** Un punto de la página lejos de cualquier control: el margen izquierdo, a media altura del título. */
async function tocarFuera(p: Page) {
  const h1 = await p.locator("main h1").first().boundingBox();
  await p.touchscreen.tap(2, h1 ? h1.y + h1.height / 2 : 2);
}

/** El texto que despliega un «?»: el de su sección, el de su bloque o la ventana de su término. */
function textoDe(interruptor: Locator, tipo: "plegable" | "termino" | "bloque"): Locator {
  // El de un bloque o una página: la ventana abierta (no va a su lado: el título es un `<legend>`).
  if (tipo === "bloque") return interruptor.page().locator("[data-texto-ayuda-bloque]:popover-open");
  if (tipo === "termino") return interruptor.locator("xpath=following-sibling::*[@popover][1]");
  // `Explicacion`: el `.ayuda-plegable` hermano de su `<details>`. `Seccion`: el hijo de la sección.
  const enBloque = "parent::details[parent::*[@data-explicacion]]";
  const enSeccion = "parent::details[not(parent::*[@data-explicacion])]";
  return interruptor.locator(`xpath=${enBloque}/following-sibling::*[1] | ${enSeccion}/ancestor::section[1]/*[@data-ayuda-plegable]`);
}

/**
 * Toca cada «?» a la vista de la página y devuelve lo que falla: que no mida 44 × 44, que su
 * texto no salga, que salga lejos o fuera de la pantalla, o que no se cierre al tocar fuera.
 */
async function probarInterruptores(p: Page): Promise<{ probados: number; fallos: string[] }> {
  const fallos: string[] = [];
  let probados = 0;
  const grupos: { tipo: "plegable" | "termino" | "bloque"; lista: Locator }[] = [
    { tipo: "plegable", lista: p.locator("[data-interruptor-ayuda] > summary") },
    { tipo: "termino", lista: p.locator("[data-ayuda-termino] > button") },
    { tipo: "bloque", lista: p.locator("[data-ayuda-bloque] > button") },
  ];
  for (const { tipo, lista } of grupos) {
    const n = await lista.count();
    for (let i = 0; i < n; i++) {
      const boton = lista.nth(i);
      if (!(await boton.isVisible())) continue;
      const texto = textoDe(boton, tipo);
      // Uno que ya se ve abierto (la vista no pliega): no hay nada que probar.
      if (tipo === "plegable" && (await texto.first().isVisible())) continue;
      const nombre = `«?» ${tipo !== "plegable" ? (await boton.getAttribute("aria-label")) ?? "" : ((await boton.textContent()) ?? "").replace(/^\?/, "").trim()}`;
      probados++;
      await boton.scrollIntoViewIfNeeded();
      const caja = (await boton.boundingBox())!;
      if (caja.width < TOQUE - 0.5 || caja.height < TOQUE - 0.5) fallos.push(`${nombre}: mide ${Math.round(caja.width)}×${Math.round(caja.height)}`);
      await boton.tap();
      try {
        await expect.poll(() => texto.first().isVisible(), { timeout: 2_000 }).toBe(true);
      } catch {
        fallos.push(`${nombre}: al tocarlo no sale su texto`);
        continue;
      }
      const junto = (await boton.boundingBox())!;
      const t = (await texto.first().boundingBox())!;
      if (t.x < -0.5 || t.x + t.width > ANCHO + 0.5) fallos.push(`${nombre}: su texto se sale de la pantalla (x de ${Math.round(t.x)} a ${Math.round(t.x + t.width)})`);
      // Junto al control: empieza justo debajo (o encima) del «?», no en otra parte de la página.
      const distancia = t.y >= junto.y ? t.y - (junto.y + junto.height) : junto.y - (t.y + t.height);
      if (distancia > JUNTO) fallos.push(`${nombre}: su texto sale a ${Math.round(distancia)} px del «?»`);
      await tocarFuera(p);
      try {
        await expect.poll(() => texto.first().isVisible(), { timeout: 2_000 }).toBe(false);
      } catch {
        fallos.push(`${nombre}: no se cierra al tocar fuera`);
      }
    }
  }
  return { probados, fallos };
}

describe("el «?» de las explicaciones y los espacios apretados en un móvil de 390 px", () => {
  it.skipIf(!navegador)("el móvil se emula táctil y la densidad ya no es un atributo", async () => {
    const p = await contexto.newPage();
    try {
      await abrir(p, "/sistema");
      expect(await p.locator("html").getAttribute("data-densidad")).toBeNull();
      expect(await p.evaluate(() => matchMedia("(pointer: coarse)").matches), "el móvil se emula táctil").toBe(true);
    } finally {
      await p.close();
    }
  });

  it.skipIf(!navegador)("en «Placa y composición», el motivo de la columna «Estado» abre en su ficha sin descuadrarla", { timeout: 120_000 }, async () => {
    const p = await contexto.newPage();
    try {
      await abrir(p, `/estaciones/${estacion}/composicion`);
      const porque = p.locator('td[data-titulo="Estado"] [data-motivo-breve] > summary');
      expect(await porque.count(), "alguna salida explica su estado").toBeGreaterThan(0);
      const boton = porque.first();
      await boton.scrollIntoViewIfNeeded();
      const celda = boton.locator("xpath=ancestor::td[1]");
      const fila = boton.locator("xpath=ancestor::tr[1]");
      const filaAntes = (await fila.boundingBox())!;
      await boton.tap();
      const texto = boton.locator("xpath=following-sibling::*");
      await expect.poll(() => texto.first().isVisible()).toBe(true);
      // El texto, dentro de su celda y de su ficha; la ficha solo crece hacia abajo.
      const t = (await texto.first().boundingBox())!;
      const c = (await celda.boundingBox())!;
      const filaDespues = (await fila.boundingBox())!;
      expect(t.x).toBeGreaterThanOrEqual(c.x - 0.5);
      expect(t.x + t.width).toBeLessThanOrEqual(c.x + c.width + 0.5);
      expect(Math.abs(filaDespues.x - filaAntes.x)).toBeLessThan(1);
      expect(Math.abs(filaDespues.width - filaAntes.width)).toBeLessThan(1);
      expect(Math.abs(filaDespues.y - filaAntes.y)).toBeLessThan(1);
      expect(filaDespues.x + filaDespues.width).toBeLessThanOrEqual(ANCHO + 0.5);
      expect((await medir(p, TOQUE)).ancho).toBeLessThanOrEqual(ANCHO);
      await boton.tap();
      await expect.poll(() => texto.first().isVisible()).toBe(false);
    } finally {
      await p.close();
    }
  });

  it.skipIf(!navegador)("cada «?» abre su texto junto al control y se cierra al tocar fuera; todo se toca en 44 px y nada desborda", { timeout: 900_000 }, async () => {
    const informe: string[] = [];
    let probados = 0;
    const p = await contexto.newPage();
    try {
      for (const ruta of paginas) {
        await abrir(p, ruta);
        const m = await medir(p, TOQUE);
        const fallos: string[] = [];
        if (m.pequenos.length) fallos.push(`${m.pequenos.length} controles de menos de ${TOQUE} px:\n      ${m.pequenos.join("\n      ")}`);
        if (m.ancho > ANCHO) fallos.push(`desborda: ${m.ancho} px de ancho\n      ${m.desbordan.join("\n      ")}`);
        const r = await probarInterruptores(p);
        probados += r.probados;
        fallos.push(...r.fallos);
        // Con las explicaciones abiertas y cerradas, tampoco desborda.
        const tras = await medir(p, TOQUE);
        if (m.ancho <= ANCHO && tras.ancho > ANCHO) fallos.push(`desborda tras abrir y cerrar los «?»: ${tras.ancho} px\n      ${tras.desbordan.join("\n      ")}`);
        if (process.env.SETOPS_E2E_INFORME) console.log(`${ruta}: ${r.probados} «?», ${m.pequenos.length} pequeños, ${m.ancho} px`);
        if (fallos.length) informe.push(`${ruta}:\n    ${fallos.join("\n    ")}`);
      }
    } finally {
      await p.close();
    }
    expect(informe.join("\n"), "el «?» y los espacios apretados en el móvil").toBe("");
    // Que la prueba no pase en vacío: la demo trae explicaciones plegadas en muchas páginas.
    expect(probados).toBeGreaterThan(10);
  });
});
