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
