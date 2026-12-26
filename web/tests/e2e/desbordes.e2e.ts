// Ninguna página desborda en horizontal en un móvil (`npm run test:e2e`): con Chromium de
// Playwright (`playwright-core`) a 390 × 844, táctil, sobre la web en modo demo (que trae
// cultivos, tareas, reglas, inventario y dos cajas con datos), se recorren la portada de
// promoción, todas las rutas de la barra y, de cada página, sus subsecciones (las pestañas de
// la cabecera), más las fichas que no salen en la barra. En cada una,
// `document.documentElement.scrollWidth` no puede pasar del ancho de la ventana: si pasa, el
// mensaje dice qué elementos se salen. Si no hay Chromium instalado
// (`npx playwright install chromium`), se salta.

import { mkdtempSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { type Browser, type BrowserContext, type Page } from "playwright-core";
import { abrirNavegador } from "./navegador";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { arrancarEntorno, type EntornoE2E } from "./entorno";

const navegador: Browser | null = await abrirNavegador(import.meta.url);

const ANCHO = 390;
const carpeta = mkdtempSync(path.join(os.tmpdir(), "setops-e2e-desbordes-"));
const BASE_DEMO = path.join(carpeta, "demo.db");
let e: EntornoE2E;
let contexto: BrowserContext;

beforeAll(async () => {
  if (!navegador) return;
  e = await arrancarEntorno([], undefined, {
    SETOPS_DEMO: "si",
    SETOPS_DEMO_DB: BASE_DEMO,
    SETOPS_DEMO_PUERTO: "0",
    SETOPS_DEMO_DIAS: "3",
    SETOPS_DEMO_REINICIO: "no",
  });
  contexto = await navegador.newContext({ viewport: { width: ANCHO, height: 844 }, isMobile: true, hasTouch: true, locale: "es-ES" });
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

/**
 * Ancho del documento y, si se sale, los culpables: los elementos que pasan del borde derecho
 * de la ventana saliéndose de un padre que sí cabe (lo que hay dentro de algo que se desplaza o
 * recorta no cuenta: no ensancha la página).
 */
async function medir(p: Page): Promise<{ ancho: number; ventana: number; culpables: string[] }> {
  return p.evaluate(() => {
    const ventana = document.documentElement.clientWidth;
    const ancho = document.documentElement.scrollWidth;
    const culpables: string[] = [];
    const recortado = (el: Element) => {
      for (let x = el.parentElement; x && x !== document.body; x = x.parentElement) if (getComputedStyle(x).overflowX !== "visible") return true;
      return false;
    };
    if (ancho > ventana) {
      for (const el of document.querySelectorAll("body *")) {
        const r = el.getBoundingClientRect();
        if (r.width === 0 || r.right <= ventana + 0.5) continue;
        const padre = el.parentElement;
        if (padre && padre !== document.body && padre.getBoundingClientRect().right > ventana + 0.5) continue;
        if (recortado(el)) continue;
        // Para localizarlo: su id y sus atributos data-*, que no cambian con el diseño.
        const marcas = [el.id ? `#${el.id}` : "", ...[...el.attributes].filter((at) => at.name.startsWith("data-")).map((at) => `[${at.name}]`)].join("");
        culpables.push(`${el.tagName.toLowerCase()}${marcas} «${(el.textContent ?? "").trim().slice(0, 40)}» hasta x=${Math.round(r.right)}`);
        if (culpables.length >= 5) break;
      }
    }
    return { ancho, ventana, culpables };
  });
}

/** Las rutas internas (sin consulta) de los enlaces de la barra y de las pestañas de la página. */
async function enlacesDeNavegacion(p: Page): Promise<string[]> {
  return p.$$eval("[data-barra-lateral] nav a[href], [data-pestanas] a[href]", (as) =>
    as.map((a) => new URL((a as HTMLAnchorElement).href)).filter((u) => u.origin === location.origin).map((u) => u.pathname),
  );
}

describe("sin desbordes horizontales a 390 px", () => {
  it.skipIf(!navegador)("ninguna página de la barra, ni sus subsecciones, es más ancha que la ventana", { timeout: 900_000 }, async () => {
    const cultivo = primerId("SELECT id FROM cultivos WHERE fin IS NULL ORDER BY id");
    const insumo = primerId("SELECT id FROM insumos ORDER BY id");
    const regla = primerId("SELECT id FROM reglas ORDER BY id");
    const estacion = primerId("SELECT id FROM estaciones ORDER BY id");
    // Lo que no está en la barra ni en las pestañas: la portada de promoción, fichas y paneles.
    const pendientes = [
      "/",
      "/inicio",
      `/cultivos/${cultivo}/informe`,
      `/inventario/${insumo}`,
      `/reglas/${regla}`,
      "/reglas/nueva",
      `/estaciones/${estacion}/eventos`,
      `/estaciones/${estacion}/composicion/armado`,
      "/cultivos/nuevo",
      "/rapido",
      "/rapido?accion=anotar",
      "/rapido?accion=compra",
      "/buscar?q=girgola",
      "/referencia/cableado?preajuste=con-reles-ky019",
      "/estaciones",
      "/pared",
      // Los paneles derechos que se abren por la URL.
      "/cultivos?panel=nuevo",
      `/cultivos/${cultivo}?panel=anotar`,
      "/graficas?panel=configurar",
      "/recetas?panel=nueva-receta",
      "/recetas?panel=importar-receta",
      "/recetas?panel=nueva-especie",
      "/recetas?panel=importar-especies",
    ];
    const vistas = new Set<string>();
    const informe: string[] = [];
    const p = await contexto.newPage();
    try {
      while (pendientes.length) {
        const ruta = pendientes.shift()!;
        if (vistas.has(ruta)) continue;
        vistas.add(ruta);
        const r = await p.goto(`${e.url}${ruta}`, { waitUntil: "load" });
        expect(r?.status(), `GET ${ruta}`).toBe(200);
        const { ancho, ventana, culpables } = await medir(p);
        if (ancho > ventana) informe.push(`${ruta}: ${ancho} px en una ventana de ${ventana}\n    ${culpables.join("\n    ")}`);
        for (const enlace of await enlacesDeNavegacion(p)) if (!vistas.has(enlace)) pendientes.push(enlace);
      }
    } finally {
      await p.close();
    }
    // Que el recorrido no se quede corto: la barra, las subsecciones de una caja y las de Sistema.
    expect(vistas).toContain(`/estaciones/${estacion}/mantenimiento`);
    expect(vistas).toContain("/referencia/novedades");
    expect(vistas).toContain("/flujo");
    expect(vistas.size).toBeGreaterThan(50);
    expect(informe.join("\n"), "páginas que desbordan en horizontal").toBe("");
  });
});

// Los formularios de una caja con unidad al lado (consumo de las salidas, consignas): el ancho
// propio de un `input` no puede ensanchar su celda, tampoco en un escritorio ancho.
describe("sin desbordes en los formularios de una caja", () => {
  it.skipIf(!navegador)("composición y configuración caben a 390, 1440 y 1920 px", { timeout: 300_000 }, async () => {
    const estacion = primerId("SELECT id FROM estaciones ORDER BY id");
    const informe: string[] = [];
    for (const ancho of [ANCHO, 1440, 1920]) {
      const movil = ancho === ANCHO;
      const ctx = await navegador!.newContext({ viewport: { width: ancho, height: 900 }, isMobile: movil, hasTouch: movil, locale: "es-ES" });
      try {
        const p = await ctx.newPage();
        for (const pagina of ["composicion", "configuracion"]) {
          const ruta = `/estaciones/${estacion}/${pagina}`;
          const r = await p.goto(`${e.url}${ruta}`, { waitUntil: "load" });
          expect(r?.status(), `GET ${ruta}`).toBe(200);
          // Lo plegado también cuenta: se abre todo antes de medir.
          await p.$$eval("details", (ds) => ds.forEach((d) => d.setAttribute("open", "")));
          const medida = await medir(p);
          if (medida.ancho > medida.ventana) informe.push(`${ruta} a ${ancho}: ${medida.ancho} px\n    ${medida.culpables.join("\n    ")}`);
          // Y ni la etiqueta ni su control se salen de la celda, aunque no ensanchen la página.
          const salidos = await p.$$eval("label[for]", (etiquetas) =>
            etiquetas.flatMap((etiqueta) => {
              const caja = etiqueta.parentElement!.getBoundingClientRect();
              if (caja.width === 0) return [];
              return [etiqueta, document.getElementById((etiqueta as HTMLLabelElement).htmlFor)]
                .filter((x) => x !== null && x.getBoundingClientRect().right > caja.right + 0.5)
                .map((x) => `«${(etiqueta.textContent ?? "").trim()}» ${x!.tagName.toLowerCase()} +${Math.round(x!.getBoundingClientRect().right - caja.right)} px`);
            }),
          );
          if (salidos.length) informe.push(`${ruta} a ${ancho}, fuera de su campo:\n    ${salidos.join("\n    ")}`);
        }
      } finally {
        await ctx.close();
      }
    }
    expect(informe.join("\n")).toBe("");
  });
});

// Pantallas anchas: a 2560 px (un monitor 4K con escala del 150 %) la columna de datos llega al
// borde derecho, sin hueco; a 3440, más allá del tope de `--ancho-datos`, va centrada en lo que
// deja la barra; el texto corrido no pasa del ancho de lectura, y nada desborda.
describe("pantallas anchas", () => {
  it.skipIf(!navegador)("la página usa el ancho a 2560 px, centra lo que sobra a 3440 y reparte en columnas", { timeout: 300_000 }, async () => {
    const estacion = primerId("SELECT id FROM estaciones ORDER BY id");
    const informe: string[] = [];
    /** Borde izquierdo y derecho de la columna de `main`, de la ventana, y el párrafo más ancho. */
    const columna = (p: Page) =>
      p.evaluate(() => {
        const main = document.querySelector("main")!;
        const hijos = [...main.children].filter((h) => !h.hasAttribute("data-cabecera-seccion")).map((h) => h.getBoundingClientRect());
        // Sin lo que es solo para lectores de pantalla (1 px).
        const cajas = hijos.filter((c) => c.width > 1 && c.height > 1);
        const barra = document.querySelector("[data-barra-lateral]")?.getBoundingClientRect().right ?? 0;
        const editar = document.querySelector("[data-cabecera-seccion] > div")?.getBoundingClientRect();
        return {
          izquierda: Math.min(...cajas.map((c) => c.left)) - barra,
          derecha: document.documentElement.clientWidth - Math.max(...cajas.map((c) => c.right)),
          cabeceraDerecha: editar ? document.documentElement.clientWidth - editar.right : null,
          // Menos el resumen «Hoy:» del panel: es una lista de enlaces, no texto corrido, y en un
          // monitor ancho usa el ancho de la página (estilos/paginas/inicio.css).
          parrafo: Math.max(0, ...[...main.querySelectorAll("p:not([data-resumen-dia])")].map((x) => x.getBoundingClientRect().width)),
        };
      });
    const columnasDe = (p: Page, selector: string) =>
      // Sin las vacías: `auto-fit` deja a 0 px las que no tienen nada.
      p.$eval(selector, (el) => getComputedStyle(el).gridTemplateColumns.split(" ").filter((c) => parseFloat(c) > 0).length);
    const RELLENO = 28; // --espacio-7; con 3 px de margen (el borde de la barra, el redondeo)
    for (const ancho of [2560, 3440]) {
      const ctx = await navegador!.newContext({ viewport: { width: ancho, height: 1440 }, locale: "es-ES" });
      try {
        const p = await ctx.newPage();
        for (const ruta of ["/inicio", "/cultivos", `/estaciones/${estacion}`, "/buscar?q=a", "/rapido", "/reglas/nueva", `/estaciones/${estacion}/entregar`, "/sistema/vistas", "/cultivos/etiquetas", "/referencia/construir", "/referencia/ayuda"]) {
          const r = await p.goto(`${e.url}${ruta}`, { waitUntil: "load" });
          expect(r?.status(), `GET ${ruta}`).toBe(200);
          const medida = await medir(p);
          if (medida.ancho > medida.ventana) informe.push(`${ruta} a ${ancho}: ${medida.ancho} px\n    ${medida.culpables.join("\n    ")}`);
          const c = await columna(p);
          expect(c.parrafo, `${ruta} a ${ancho}: texto corrido`).toBeLessThanOrEqual(672.5);
          if (ruta === "/referencia/ayuda") continue; // de lectura: su columna no llega al borde
          if (ancho === 2560) {
            expect(Math.abs(c.izquierda - RELLENO), `${ruta}: empieza junto a la barra`).toBeLessThan(3);
            expect(Math.abs(c.derecha - RELLENO), `${ruta}: llega al borde derecho`).toBeLessThan(3);
            if (c.cabeceraDerecha !== null) expect(Math.abs(c.cabeceraDerecha - RELLENO), `${ruta}: la cabecera, también`).toBeLessThan(3);
          } else {
            // 2560 px de columna, centrada.
            expect(c.izquierda, `${ruta}: centrada`).toBeGreaterThan(RELLENO + 100);
            expect(Math.abs(c.izquierda - c.derecha), `${ruta}: centrada`).toBeLessThan(2);
          }
        }
        // Las herramientas reparten lo suyo en columnas.
        await p.goto(`${e.url}/buscar?q=a`, { waitUntil: "load" });
        expect(await columnasDe(p, "[data-buscar-grupos]")).toBeGreaterThan(2);
        await p.goto(`${e.url}/rapido`, { waitUntil: "load" });
        expect(await columnasDe(p, "[data-acciones-rapidas]")).toBeGreaterThan(2);
        await p.goto(`${e.url}/reglas/nueva`, { waitUntil: "load" });
        expect(await columnasDe(p, ".bloques-regla")).toBe(2);
        await p.goto(`${e.url}/estaciones/${estacion}/entregar`, { waitUntil: "load" });
        expect(await columnasDe(p, ".reparto-entrega")).toBe(2);
        // Y al imprimir «Preparar para entregar» sigue saliendo solo la ficha.
        await p.emulateMedia({ media: "print" });
        expect(await p.locator("[data-ficha-entrega]").isVisible()).toBe(true);
        expect(await p.locator("#comprobaciones").isVisible()).toBe(false);
        expect(await p.locator("[data-final-entrega]").isVisible()).toBe(false);
        // Y de las etiquetas, solo la hoja, que en pantalla va al lado de lo que se elige.
        await p.goto(`${e.url}/cultivos/etiquetas`, { waitUntil: "load" });
        expect(await p.locator("[data-hojas]").isVisible()).toBe(true);
        expect(await p.locator("[data-eleccion]").first().isVisible()).toBe(false);
        await p.emulateMedia({ media: "screen" });
        expect(await columnasDe(p, ".reparto-etiquetas")).toBe(2);
      } finally {
        await ctx.close();
      }
    }
    expect(informe.join("\n")).toBe("");
  });

  it.skipIf(!navegador)("la guía de construcción pone sus esquemas al lado del texto a 1920 y 2560 px, y entre el texto a 1440 y al imprimir", { timeout: 120_000 }, async () => {
    const LADO = ["[data-plano-caja]", "[data-lado]:has([data-pines-guia])", "[data-esquema-guia]", "[data-lado]:has([data-conexiones-guia])"];
    const TEXTO = 672; // --ancho-lectura
    const ESQUEMA = 1152; // --ancho-max-esquema
    const p = await navegador!.newPage({ viewport: { width: 2560, height: 1440 }, locale: "es-ES" });
    /** Cada pieza, medida desde el borde izquierdo de la guía y si tiene texto a su altura. */
    const medirGuia = () =>
      p.evaluate((selectores) => {
        const guia = document.querySelector("[data-guia-construir]")!;
        const x0 = guia.getBoundingClientRect().left;
        const texto = [...guia.children].filter((h) => !h.hasAttribute("data-lado")).map((h) => h.getBoundingClientRect());
        return {
          texto: Math.max(...texto.map((c) => c.right)) - x0,
          piezas: selectores.map((s) => {
            const c = guia.querySelector(s)!.getBoundingClientRect();
            // Lo que queda a su altura en la columna del texto.
            const alLado = texto.some((t) => t.height > 0 && t.top < c.bottom && t.bottom > c.top);
            return { s, izquierda: c.left - x0, ancho: c.width, arriba: c.top, abajo: c.bottom, alLado };
          }),
        };
      }, LADO);
    try {
      for (const ancho of [2560, 1920]) {
        await p.setViewportSize({ width: ancho, height: 1440 });
        await p.goto(`${e.url}/referencia/construir`, { waitUntil: "load" });
        const m = await medirGuia();
        expect(m.texto, `texto a ${ancho}`).toBeLessThanOrEqual(TEXTO + 0.5);
        for (const x of m.piezas) {
          expect(x.izquierda, `${x.s} a ${ancho}: a la derecha del texto`).toBeGreaterThan(TEXTO);
          expect(x.ancho, `${x.s} a ${ancho}: tope`).toBeLessThanOrEqual(ESQUEMA + 0.5);
          expect(x.alLado, `${x.s} a ${ancho}: con texto a su altura`).toBe(true);
        }
        // Una debajo de otra, sin pisarse.
        for (let i = 1; i < m.piezas.length; i++) expect(m.piezas[i].arriba, m.piezas[i].s).toBeGreaterThanOrEqual(m.piezas[i - 1].abajo);
      }
      const enColumna = async (cuando: string) => {
        const m = await medirGuia();
        for (const x of m.piezas) {
          expect(Math.abs(x.izquierda), `${x.s} ${cuando}`).toBeLessThan(1);
          expect(x.ancho, `${x.s} ${cuando}`).toBeLessThanOrEqual(TEXTO + 0.5);
          expect(x.alLado, `${x.s} ${cuando}: entre el texto`).toBe(false);
        }
      };
      await p.emulateMedia({ media: "print" });
      await enColumna("al imprimir");
      await p.emulateMedia({ media: "screen" });
      await p.setViewportSize({ width: 1440, height: 900 });
      await enColumna("a 1440");
    } finally {
      await p.close();
    }
  });
});
