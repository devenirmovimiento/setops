// Las páginas principales en un móvil (`npm run test:e2e`): con Chromium de Playwright
// (`playwright-core`) a 390 × 844, táctil, sobre la web en modo demo, en cada página de
// tests/e2e/paginas.ts (con la estación, el cultivo, el insumo y la regla de la demo):
//
// - nada de lo que se toca mide menos de 44 px de alto o de ancho (--toque-min, WCAG 2.5.5),
//   salvo un enlace dentro de una frase (la excepción de WCAG para el texto corrido) y una
//   casilla cuya etiqueta ya es la zona táctil;
// - la cabecera de la sección ocupa como mucho dos filas: la del título (con su estado y el
//   menú «⋯») y la de las pestañas;
// - con la vista por defecto, la página no pasa de seis pantallas de alto, salvo las listas que
//   se paginan y los documentos largos (`SIN_TOPE_DE_ALTO` en paginas.ts, cada una con su porqué).
//
// Si no hay Chromium instalado (`npx playwright install chromium`), se salta.

import { mkdtempSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { type Browser, type BrowserContext, type Page } from "playwright-core";
import { abrirNavegador } from "./navegador";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { arrancarEntorno, type EntornoE2E } from "./entorno";
import { SIN_TOPE_DE_ALTO, paginaDe, paginasMovil } from "./paginas";

const navegador: Browser | null = await abrirNavegador(import.meta.url);

const ANCHO = 390;
const ALTO = 844;
/** La zona táctil mínima (--toque-min en estilos/variables.css). */
const TOQUE = 44;
/** El tope de alto de una página, en pantallas. */
const PANTALLAS = 6;
/** Las que crecen con cada caja (o cultivo en curso) llevan más: la demo trae cuatro cajas. */
const PANTALLAS_CON_CUATRO_CAJAS = 7.5;
const CRECEN_CON_LAS_CAJAS = ["/inicio", "/estaciones", "/cultivos/diario", "/informes"];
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
    // Sin que avancen las cajas: al pasar la ráfaga saldría a ratos el aviso de condensación.
    SETOPS_DEMO_CONGELADA: "si",
  });
  contexto = await navegador.newContext({ viewport: { width: ANCHO, height: ALTO }, isMobile: true, hasTouch: true, locale: "es-ES" });
  // Todas las de tests/e2e/paginas.ts, con la estación, el cultivo, el insumo y la regla de la demo.
  paginas = paginasMovil({
    estacion: primerId("SELECT id FROM estaciones ORDER BY id"),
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
      const bloque = el.closest("p, li, dd, td, figcaption, small, [data-tarea-datos]");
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
        const tope = paginaDe(ruta, CRECEN_CON_LAS_CAJAS) === null ? PANTALLAS : PANTALLAS_CON_CUATRO_CAJAS;
        if (m.alto > tope * ALTO && paginaDe(ruta, Object.keys(SIN_TOPE_DE_ALTO)) === null) fallos.push(`mide ${m.alto} px de alto (${(m.alto / ALTO).toFixed(1)} pantallas)`);
        if (process.env.SETOPS_E2E_INFORME) console.log(`${ruta}: ${m.pequenos.length} pequeños, ${m.filasCabecera} filas, ${(m.alto / ALTO).toFixed(1)} pantallas`);
        if (fallos.length) informe.push(`${ruta}:\n    ${fallos.join("\n    ")}`);
      }
    } finally {
      await p.close();
    }
    expect(informe.join("\n"), "páginas que no caben bien en el móvil").toBe("");
  });
});

describe("las tareas en el móvil", () => {
  // Con «Mañana» dentro del menú y el «⋯» en una fila propia bajo cada tarea medía más de 30 px más
  // por tarea. Con las tareas de las cuatro cajas de la demo mide unos 3670 px.
  it.skipIf(!navegador)("/tareas de la demo no se alarga, y «Mañana» y «⋯» van en la fila del título", { timeout: 120_000 }, async () => {
    const p = await contexto.newPage();
    try {
      await p.goto(`${e.url}/tareas`, { waitUntil: "load" });
      const medidas = await p.evaluate(() => ({
        alto: document.documentElement.scrollHeight,
        ancho: document.documentElement.scrollWidth,
        filas: [...document.querySelectorAll("li[data-tarea]:not([data-urgencia='hecha'])")].map((li) => {
          const titulo = li.querySelector("[data-tarea-titulo]")!.getBoundingClientRect();
          return [...li.querySelectorAll("[data-posponer], [data-menu-acciones] > summary")].map((boton) => {
            const r = boton.getBoundingClientRect();
            return r.left >= titulo.right - 0.5 && r.top < titulo.bottom && r.bottom > titulo.top;
          });
        }),
      }));
      expect(medidas.filas.length).toBeGreaterThan(0);
      expect(medidas.filas).toEqual(medidas.filas.map(() => [true, true]));
      expect(medidas.ancho).toBeLessThanOrEqual(ANCHO);
      expect(medidas.alto).toBeLessThanOrEqual(3800);
    } finally {
      await p.close();
    }
  });
});

describe("ordenar la barra con el dedo", () => {
  it.skipIf(!navegador)("«Ordenar» pone «Subir» y «Bajar» de 44 px; el orden se guarda y sigue al recargar", { timeout: 120_000 }, async () => {
    // Un contexto propio: la cookie del orden no llega a las demás pruebas.
    const tactil = await navegador!.newContext({ viewport: { width: ANCHO, height: ALTO }, isMobile: true, hasTouch: true, locale: "es-ES" });
    try {
      const p = await tactil.newPage();
      await p.goto(`${e.url}/tareas`, { waitUntil: "load" });
      const dia = () => p.locator('[data-grupo-nav="dia"] a[data-entrada]').evaluateAll((as) => as.map((a) => a.getAttribute("data-entrada")));
      const antes = await dia();
      expect(antes.slice(0, 2)).toEqual(["panel", "actividad"]);
      await p.locator('label[for="menu-abierto"]').first().tap();
      const ordenar = p.locator("[data-ordenar-nav]");
      await ordenar.scrollIntoViewIfNeeded();
      await ordenar.tap();
      const bajar = p.locator('[data-mover-nav="entrada:panel"] [data-sentido="bajar"]');
      await bajar.scrollIntoViewIfNeeded();
      for (const boton of await p.locator('[data-mover-nav="entrada:panel"] button').all()) {
        const r = (await boton.boundingBox())!;
        expect(r.width).toBeGreaterThanOrEqual(TOQUE - 0.5);
        expect(r.height).toBeGreaterThanOrEqual(TOQUE - 0.5);
      }
      // «Panel», el primero de su grupo, no sube.
      expect(await p.locator('[data-mover-nav="entrada:panel"] [data-sentido="subir"]').isDisabled()).toBe(true);
      await bajar.tap();
      const despues = [antes[1], antes[0], ...antes.slice(2)];
      await expect.poll(dia).toEqual(despues);
      await expect.poll(() => p.locator("[data-anuncio-nav]").textContent()).toMatch(/«Panel»: puesto 2 de \d+ en «Día a día»/);
      await p.reload({ waitUntil: "load" });
      expect(await dia()).toEqual(despues);
      // Al recargar, el modo «Ordenar» se ha cerrado: no queda ningún botón de mover.
      expect(await p.locator("[data-mover-nav]").count()).toBe(0);
    } finally {
      await tactil.close();
    }
  });
});

describe("«En orden · 1 mantenimiento»: la caja de la demo con el depósito por rellenar", () => {
  /** La caja de la demo con un mantenimiento vencido y nada más pendiente (caja1, el depósito). */
  const conMantenimiento = () =>
    primerId(
      `SELECT e.id FROM estaciones e
        WHERE EXISTS (SELECT 1 FROM alertas a WHERE a.estacion_id = e.id AND a.estado = 'activa' AND a.regla = 'mantenimiento')
          AND NOT EXISTS (SELECT 1 FROM alertas a WHERE a.estacion_id = e.id AND a.estado = 'activa' AND a.regla <> 'mantenimiento')
        ORDER BY e.id`,
    );

  it.skipIf(!navegador)("a 390 px, el chip se pinta en corto, se abre con «Apuntarlo» y la fila del título no se parte", async () => {
    const estacion = conMantenimiento();
    const p = await contexto.newPage();
    try {
      await p.goto(`${e.url}/estaciones/${estacion}`, { waitUntil: "load" });
      const chip = p.locator("[data-cabecera-seccion] [data-estado-general][data-mantenimientos]");
      expect(await chip.isVisible()).toBe(true);
      expect(await chip.getAttribute("data-estado-general")).toBe("bien");
      // Lo que se ve, en corto; el lector sigue leyendo el largo y el motivo.
      expect(await chip.locator("[data-texto-estado=corto]").isVisible()).toBe(true);
      expect((await chip.locator("[data-texto-estado=corto]").innerText()).trim()).toBe("1 mant.");
      expect((await chip.locator("[data-texto-estado=largo]").boundingBox())!.width).toBeLessThanOrEqual(1);
      expect(await p.getByRole("button", { name: /En orden · 1 mantenimiento ?: Toca rellenar el depósito/ }).count()).toBe(1);
      // El nombre de la caja se lee entero: el chip no lo recorta.
      const h1 = p.locator("[data-cabecera-seccion] h1");
      expect(await h1.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
      if (process.env.SETOPS_E2E_CAPTURAS) await p.screenshot({ path: path.join(process.env.SETOPS_E2E_CAPTURAS, "cabecera-390.png") });
      // La fila del título: el nombre y el chip a la misma altura.
      const titulo = await p.locator("[data-cabecera-seccion] h1").boundingBox();
      const caja = await chip.boundingBox();
      expect(Math.abs(titulo!.y + titulo!.height / 2 - (caja!.y + caja!.height / 2))).toBeLessThan(TOQUE / 2);
      expect((await medir(p, TOQUE)).filasCabecera).toBeLessThanOrEqual(2);

      await p.locator("[data-cabecera-seccion] [data-abrir-estado-general]").tap();
      const lista = p.locator("[data-cabecera-seccion] [data-lista-estado-general]");
      await expect.poll(() => lista.isVisible()).toBe(true);
      expect(await lista.locator("li").count()).toBe(1);
      expect(await lista.locator("a", { hasText: "Apuntarlo" }).getAttribute("href")).toMatch(new RegExp(`/estaciones/${estacion}/mantenimiento#mantenimiento$`));
    } finally {
      await p.close();
    }
  });

  it.skipIf(!navegador)("en ancho, «En orden · 1 mantenimiento» en la cabecera y en «Estaciones»; la tesela del inicio, sin tinte de aviso", { timeout: 120_000 }, async () => {
    const estacion = conMantenimiento();
    const ancho = await navegador!.newContext({ viewport: { width: 1280, height: 900 }, locale: "es-ES" });
    try {
      const p = await ancho.newPage();
      for (const [ruta, donde] of [
        [`/estaciones/${estacion}`, "[data-cabecera-seccion]"],
        ["/estaciones", `li[data-estacion]:has(a[href$="/estaciones/${estacion}"])`],
      ] as const) {
        await p.goto(`${e.url}${ruta}`, { waitUntil: "load" });
        const zona = p.locator(donde).first();
        const chip = zona.locator("[data-estado-general][data-mantenimientos]");
        expect((await chip.innerText()).replace(/\s+/g, " ").trim(), ruta).toMatch(/^✓? ?En orden · 1 mantenimiento : Toca rellenar el depósito$/);
        await zona.locator("[data-abrir-estado-general]").click();
        const lista = zona.locator("[data-lista-estado-general]");
        await expect.poll(() => lista.isVisible(), { message: ruta }).toBe(true);
        expect(await lista.locator("a", { hasText: "Apuntarlo" }).count(), ruta).toBe(1);
        if (process.env.SETOPS_E2E_CAPTURAS) await p.screenshot({ path: path.join(process.env.SETOPS_E2E_CAPTURAS, `ancho-${ruta.replaceAll("/", "_")}.png`) });
        await p.keyboard.press("Escape");
      }
      // En la demo, «/» es la promoción y el panel de inicio está en «/inicio».
      await p.goto(`${e.url}/inicio`, { waitUntil: "load" });
      const tesela = p.locator(`[data-tesela="${estacion}"]`);
      expect(await tesela.getAttribute("data-nivel")).toBe("bien");
      // Sin variante de aviso ni de peligro (`varianteTesela` mira el nivel, que sigue «bien»).
      expect(await tesela.getAttribute("class")).not.toMatch(/aviso|peligro/);
      expect(await tesela.locator("[data-estado-general]").innerText()).toContain("1 mantenimiento");
    } finally {
      await ancho.close();
    }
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
      // Nada que repita una pestaña, y un solo «⋯»: el del menú de escritorio no sale aquí.
      expect(await acciones.locator("a").allTextContents()).toEqual(["Editar vista"]);
      expect(await p.locator("[data-abre-menu-cabecera]").isVisible()).toBe(false);
      expect(await acciones.locator("[data-editar-vista]").isVisible()).toBe(true);
      await p.keyboard.press("Escape");
      await expect.poll(() => acciones.isVisible()).toBe(false);
    } finally {
      await p.close();
    }
  });
});

describe("la pausa de la actualización en el móvil", () => {
  for (const [nombre, ruta] of [
    ["una estación", () => `/estaciones/${primerId("SELECT id FROM estaciones ORDER BY id")}`],
    ["Estaciones", () => "/estaciones"],
    ["Actividad", () => "/actividad"],
    ["el inicio", () => "/inicio"],
  ] as const) {
    it.skipIf(!navegador)(`en ${nombre} se pausa desde el «⋯» y se reanuda junto al título, con texto`, async () => {
      // Un contexto propio: la pausa se guarda en localStorage y no debe quedar para las demás.
      const propio = await navegador!.newContext({ viewport: { width: ANCHO, height: ALTO }, hasTouch: true, isMobile: true });
      const p = await propio.newPage();
      try {
        await p.goto(`${e.url}${ruta()}`, { waitUntil: "load" });
        const titulo = p.locator("[data-cabecera-titulo]");
        const acciones = p.locator("[data-cabecera-acciones]");
        const pausar = acciones.getByRole("button", { name: "Pausar la actualización" });
        const reanudar = titulo.getByRole("button", { name: "Actualización en pausa · Reanudar" });
        // Junto al título, ningún botón de pausa: en las páginas con el refresco ahí, solo el punto.
        expect(await titulo.getByRole("button", { name: /pausa|actualizaci/i }).count()).toBe(0);
        // Un solo punto: en una estación, el de su insignia de conexión; donde no la hay, el del refresco.
        if (nombre === "una estación") {
          expect(await titulo.locator("[data-conexion]").isVisible()).toBe(true);
          expect(await titulo.locator("[data-punto]").isVisible()).toBe(false);
        } else if (nombre !== "el inicio") expect(await titulo.locator("[data-punto]").isVisible()).toBe(true);

        // Se reintenta: hasta que la página se hidrata, el botón no está o no hace nada.
        await expect
          .poll(async () => {
            if (!(await acciones.isVisible())) await p.locator("[data-mas-cabecera]").click();
            return pausar.isVisible();
          })
          .toBe(true);
        await pausar.click();
        // El «⋯» se cierra y la pausa se ve sin abrir nada.
        await expect.poll(() => acciones.isVisible()).toBe(false);
        expect(await reanudar.isVisible()).toBe(true);
        expect((await medir(p, TOQUE)).pequenos).toEqual([]);
        expect(await p.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(ANCHO);

        await reanudar.click();
        await expect.poll(() => reanudar.count()).toBe(0);
        expect(await p.evaluate(() => localStorage.getItem("setops:refresco-pausado"))).toBeNull();
      } finally {
        await propio.close();
      }
    });
  }
});

describe("deslizar el dedo para pasar de subsección", () => {
  /** Un gesto de un dedo de `desde` a `hasta` (x), a la altura `y`, en unos pasos rápidos. */
  async function deslizar(p: Page, desde: number, hasta: number, y: number, dy = 0) {
    const cdp = await contexto.newCDPSession(p);
    try {
      await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x: desde, y }] });
      for (let i = 1; i <= 5; i++) {
        await cdp.send("Input.dispatchTouchEvent", {
          type: "touchMove",
          touchPoints: [{ x: desde + ((hasta - desde) * i) / 5, y: y + (dy * i) / 5 }],
        });
      }
      await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
    } finally {
      await cdp.detach();
    }
  }
  /** La altura del título de la cabecera: ni se desplaza de lado ni se arrastra. */
  async function alturaTitulo(p: Page) {
    const caja = await p.locator("[data-cabecera-seccion] h1").boundingBox();
    return caja!.y + caja!.height / 2;
  }

  it.skipIf(!navegador)("hacia la izquierda, la siguiente; hacia la derecha, la anterior; en vertical o sobre las pestañas, nada", async () => {
    const p = await contexto.newPage();
    try {
      await p.goto(`${e.url}/cultivos`, { waitUntil: "load" });
      await p.waitForLoadState("networkidle").catch(() => {});
      // Un desplazamiento casi vertical no cambia de página.
      await deslizar(p, 300, 230, await alturaTitulo(p), 200);
      await p.waitForTimeout(500);
      expect(new URL(p.url()).pathname).toBe("/cultivos");
      // Sobre la fila de pestañas, que se desplaza de lado en el móvil, el dedo es suyo.
      const pestanas = (await p.locator("[data-pestanas]").boundingBox())!;
      if (await p.locator("[data-pestanas] ul").evaluate((ul) => ul.scrollWidth > ul.clientWidth + 1)) {
        await deslizar(p, 300, 60, pestanas.y + pestanas.height / 2);
        await p.waitForTimeout(500);
        expect(new URL(p.url()).pathname).toBe("/cultivos");
      }
      await deslizar(p, 320, 80, await alturaTitulo(p));
      await p.waitForURL((u) => u.pathname === "/cultivos/todos");
      expect(await p.locator('[data-pestanas] [aria-current="page"]').textContent()).toBe("Todos");
      await p.waitForLoadState("networkidle").catch(() => {});
      await deslizar(p, 80, 320, await alturaTitulo(p));
      await p.waitForURL((u) => u.pathname === "/cultivos");
      // En la primera no hay anterior: deslizar a la derecha no lleva a ninguna parte. Con el Chrome
      // completo (`SETOPS_E2E_CHROMIUM`), tampoco al «atrás» del navegador (`overscroll-behavior-x`).
      await p.waitForLoadState("networkidle").catch(() => {});
      await deslizar(p, 80, 320, await alturaTitulo(p));
      await p.waitForTimeout(500);
      expect(new URL(p.url()).pathname).toBe("/cultivos");
    } finally {
      await p.close();
    }
  });
});

describe("el selector de caja en la cabecera del móvil", () => {
  /** Las cajas de la demo, en orden. */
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
    const [a, b, ...otras] = cajas();
    await p.goto(`${e.url}/estaciones/${a}/historico`, { waitUntil: "load" });
    const boton = p.locator("[data-selector-caja]");
    expect(await boton.getAttribute("aria-label")).toMatch(/^Cambiar de caja \(estás en .+\)$/);
    const lista = p.locator("[data-lista-selector-caja]");
    expect(await lista.isVisible()).toBe(false);
    await boton.click();
    await expect.poll(() => lista.isVisible()).toBe(true);
    // Solo las demás cajas, cada una a su «Histórico».
    expect(await lista.locator("a").evaluateAll((as) => as.map((x) => new URL((x as HTMLAnchorElement).href).pathname))).toEqual([b, ...otras].map((id) => `/estaciones/${id}/historico`));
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
  /** Dónde está el nombre y cada franja de cada fila de la comparación compacta. */
  async function filas(p: Page): Promise<{ nombre: { x: number; abajo: number }; franjas: { x: number; arriba: number }[] }[]> {
    return p.locator("#comparar [data-franjas-caja]").evaluateAll((fs) =>
      fs.map((f) => {
        const n = f.querySelector("[data-nombre-caja]")!.getBoundingClientRect();
        return {
          nombre: { x: Math.round(n.left), abajo: Math.round(n.bottom) },
          franjas: [...f.querySelectorAll("[data-franja]")].map((x) => {
            const r = x.getBoundingClientRect();
            return { x: Math.round(r.left), arriba: Math.round(r.top) };
          }),
        };
      }),
    );
  }

  it.skipIf(!navegador)("con pocas cajas, cada una sale una vez: debajo de sus tarjetas, sus franjas en una fila y las gráficas, sin desbordar", { timeout: 120_000 }, async () => {
    const p = await contexto.newPage();
    try {
      await p.goto(`${e.url}/estaciones?ver=tarjetas`, { waitUntil: "load" });
      await p.waitForLoadState("networkidle").catch(() => {});
      // En el móvil va plegada (sus gráficas miden más que las tarjetas): se abre al tocar su título.
      expect(await p.locator("#comparar").isVisible()).toBe(false);
      await p.locator('[data-plegable="comparar"] > summary').click();
      // Ni una columna por caja: sus medidas y salidas ya están en su tarjeta, encima.
      expect(await p.locator("#comparar [data-caja-comparada]").count()).toBe(0);
      expect(await p.locator("#comparar [data-medidas], #comparar [data-actuadores]").count()).toBe(0);
      const tarjetas = await p.locator("[data-estacion]").first().boundingBox();
      const comparar = await p.locator("#comparar").boundingBox();
      expect(comparar!.y).toBeGreaterThan(tarjetas!.y);
      // En el móvil, el nombre encima y sus tres franjas debajo, en una fila.
      const movil = await filas(p);
      expect(movil).toHaveLength(4);
      expect(movil.map((f) => f.franjas.length)).toEqual([3, 3, 2, 2]);
      for (const f of movil) {
        // La del CO₂ solo sale en las que tienen un tope: las de setas.
        expect([2, 3]).toContain(f.franjas.length);
        expect(f.franjas[0].arriba).toBeGreaterThanOrEqual(f.nombre.abajo);
        expect(new Set(f.franjas.map((x) => x.arriba)).size).toBe(1);
        expect(f.franjas[1].x).toBeGreaterThan(f.franjas[0].x);
      }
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
      // En escritorio, el nombre y las tres franjas en la misma fila, y las cajas una debajo de otra.
      const ancho = await filas(p);
      expect(ancho).toHaveLength(4);
      for (const f of ancho) expect(f.franjas[0].x).toBeGreaterThan(f.nombre.x);
      expect(ancho[1].franjas[0].x).toBe(ancho[0].franjas[0].x);
      expect(ancho[1].franjas[0].arriba).toBeGreaterThan(ancho[0].franjas[0].arriba);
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
        // Con sitio, las acciones van en la fila del título y el «⋯» del móvil no sale (sí el del menú).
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

describe("las pestañas que no caben, en el móvil", () => {
  it.skipIf(!navegador)("ponen la marca del borde sobre un hueco opaco y dejan ver la pestaña de al lado", { timeout: 120_000 }, async () => {
    const p = await contexto.newPage();
    try {
      const estacion = primerId("SELECT id FROM estaciones ORDER BY id");
      // En «Ahora» la marca de «Mantenimiento» queda fuera por la derecha; en «Placa y composición», por la izquierda.
      for (const [ruta, lado, pseudo] of [["", "derecha", "::after"], ["/composicion", "izquierda", "::before"]]) {
        await p.goto(`${e.url}/estaciones/${estacion}${ruta}`, { waitUntil: "load" });
        await p.waitForLoadState("networkidle").catch(() => {});
        await p.waitForSelector(`nav[data-pestanas][data-mas-${lado}="aviso"]`);
        const medida = await p.evaluate((pseudo) => {
          const nav = document.querySelector<HTMLElement>("nav[data-pestanas]")!;
          const caja = nav.querySelector("ul")!.getBoundingClientRect();
          const actual = nav.querySelector<HTMLElement>("a[aria-current='page']")!;
          const r = actual.getBoundingClientRect();
          const borde = getComputedStyle(nav, pseudo);
          return {
            marca: borde.content,
            fondo: borde.backgroundImage,
            hueco: parseFloat(getComputedStyle(nav).getPropertyValue("--hueco-marca")),
            ancho: parseFloat(borde.width),
            libreIzquierda: r.left - caja.left,
            libreDerecha: caja.right - r.right,
            haySiguiente: Boolean(actual.closest("li")!.nextElementSibling),
          };
        }, pseudo);
        expect(medida.marca).toBe('"▲"');
        // Opaco hasta el hueco (donde va la forma) y el degradado, de ahí hacia dentro.
        expect(medida.hueco).toBeGreaterThanOrEqual(16);
        expect(medida.fondo).toContain(`${medida.hueco}px`);
        // La pestaña de la página, fuera de lo que tapa el borde con marca y, con otra detrás, sin llegar al borde.
        if (lado === "izquierda") expect(medida.libreIzquierda).toBeGreaterThanOrEqual(medida.ancho - 1);
        if (medida.haySiguiente) expect(medida.libreDerecha).toBeGreaterThanOrEqual(medida.ancho - 1);
      }
    } finally {
      await p.close();
    }
  });

  it.skipIf(!navegador)("traen la activa a la vista sin mover la página y enseñan que hay más", { timeout: 120_000 }, async () => {
    const p = await contexto.newPage();
    try {
      const estacion = primerId("SELECT id FROM estaciones ORDER BY id");
      await p.goto(`${e.url}/estaciones/${estacion}/registro`, { waitUntil: "load" });
      await p.waitForLoadState("networkidle").catch(() => {});
      await p.waitForSelector("nav[data-pestanas][data-mas-izquierda], nav[data-pestanas][data-mas-derecha]");
      const medida = await p.evaluate(() => {
        const fila = document.querySelector("nav[data-pestanas] ul")!.getBoundingClientRect();
        const enlace = document.querySelector("nav[data-pestanas] a[aria-current='page']")!.getBoundingClientRect();
        const nav = document.querySelector<HTMLElement>("nav[data-pestanas]")!;
        return {
          dentro: enlace.left >= fila.left - 1 && enlace.right <= fila.right + 1,
          scrollY,
          izquierda: nav.hasAttribute("data-mas-izquierda"),
          fondo: getComputedStyle(nav, "::before").display,
        };
      });
      expect(medida.dentro, "«Registro» dentro del área visible de la fila").toBe(true);
      expect(medida.scrollY, "la página no se desplaza en vertical").toBe(0);
      expect(medida.izquierda, "la fila sigue por la izquierda").toBe(true);
      expect(medida.fondo).toBe("flex");
      // A 1440 px caben todas: ni degradado ni atributos.
      await p.setViewportSize({ width: 1440, height: 900 });
      await p.waitForFunction(() => {
        const nav = document.querySelector("nav[data-pestanas]")!;
        return !nav.hasAttribute("data-mas-izquierda") && !nav.hasAttribute("data-mas-derecha");
      });
    } finally {
      await p.close();
    }
  });
});
