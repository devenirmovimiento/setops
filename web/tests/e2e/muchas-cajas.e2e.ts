// La web con muchas cajas (`npm run test:e2e`): arranca el escenario de 30 estaciones
// (simulador/muchas-cajas.ts) —sus estaciones simuladas vivas, menos la caída, y la base
// sembrada con 24 h de lecturas, cultivos, tareas y alertas (scripts/sembrar-muchas-cajas.ts)—
// y recorre las pantallas principales: el inicio (`/`: sin modo demo el panel es la portada), /estaciones, /cultivos, /tareas, /graficas y
// /pared. A 390 px (móvil) y a 1440 px, cada una tiene que cargar con un 200, sin errores de
// JavaScript ni la página de error, y sin desborde horizontal.
//
// Es la red de seguridad de las tareas «Escala»: no comprueba que la interfaz sea cómoda con 30
// cajas (eso lo cuenta docs/interfaz/muchas-cajas.md), solo que no se rompe. Sin Chromium, las
// pruebas con navegador se saltan y queda la que pide las páginas al servidor.

import { DatabaseSync } from "node:sqlite";
import { type Browser, type Page } from "playwright-core";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { sembrarMuchasCajas, type ResultadoMuchasCajas } from "../../scripts/sembrar-muchas-cajas";
import { CAJAS_MUCHAS_CAJAS, arrancarMuchasCajas, type MuchasCajasEnMarcha } from "../../simulador/muchas-cajas";
import { arrancarEntorno, type EntornoE2E } from "./entorno";
import { abrirNavegador } from "./navegador";

const navegador: Browser | null = await abrirNavegador(import.meta.url);

const PAGINAS = ["/", "/estaciones", "/cultivos", "/tareas", "/graficas", "/pared"] as const;
const VENTANAS = [
  { ancho: 390, alto: 844, movil: true },
  { ancho: 1440, alto: 900, movil: false },
] as const;

let cajas: MuchasCajasEnMarcha;
let e: EntornoE2E;
let sembrado: ResultadoMuchasCajas;

beforeAll(async () => {
  cajas = await arrancarMuchasCajas({ puertoBase: 0 });
  e = await arrancarEntorno([], (db) => {
    sembrado = sembrarMuchasCajas(db, { direcciones: cajas.direcciones });
  });
});

afterAll(async () => {
  await navegador?.close();
  await e?.parar();
  await cajas?.parar();
});

/** Ancho del documento frente al de la ventana y, si se sale, qué elementos lo hacen. */
async function desborde(p: Page): Promise<{ ancho: number; ventana: number; culpables: string[] }> {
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
        culpables.push(`${el.tagName.toLowerCase()}${el.id ? `#${el.id}` : ""} «${(el.textContent ?? "").trim().slice(0, 40)}» hasta x=${Math.round(r.right)}`);
        if (culpables.length >= 5) break;
      }
    }
    return { ancho, ventana, culpables };
  });
}

describe("la web con 30 cajas", () => {
  it("el escenario trae las 30 cajas, con cultivos, tareas, alertas, una caída y una en pausa", async () => {
    expect(sembrado.estaciones).toHaveLength(30);
    expect(sembrado.cultivos).toBeGreaterThan(50);
    expect(sembrado.tareas).toBeGreaterThan(50);
    expect(sembrado.cajasConAlerta).toBeGreaterThanOrEqual(6);
    // La caída no tiene simulador; la que está en pausa lo dice su estación.
    expect(cajas.simuladores).toHaveLength(29);
    const caida = CAJAS_MUCHAS_CAJAS.find((c) => c.estado === "caida")!;
    expect(cajas.simuladores.some((s) => s.caja.nombre === caida.nombre)).toBe(false);
    const enPausa = cajas.simuladores.find((s) => s.caja.estado === "pausa")!;
    expect(enPausa.sim.estacion.pausa().activa).toBe(true);
    const db = new DatabaseSync(e.base, { readOnly: true });
    try {
      const { n } = db.prepare("SELECT COUNT(*) AS n FROM lecturas").get() as { n: number };
      // 24 h por minuto de 29 cajas y 18 h de la caída, más lo que haya guardado ya el sondeo.
      expect(Number(n)).toBeGreaterThanOrEqual(29 * 1440 + 18 * 60);
    } finally {
      db.close();
    }
  });

  it("el servidor sirve las pantallas principales con todas las cajas", { timeout: 120_000 }, async () => {
    for (const ruta of PAGINAS) {
      const r = await e.pedir(ruta);
      expect(r.status, `GET ${ruta}`).toBe(200);
      const html = await r.text();
      if (ruta === "/" || ruta === "/estaciones" || ruta === "/pared") {
        const faltan = CAJAS_MUCHAS_CAJAS.filter((c) => !html.includes(c.nombre)).map((c) => c.nombre);
        expect(faltan, `cajas que no salen en ${ruta}`).toEqual([]);
      }
    }
    // La barra lateral lleva un enlace por caja en cualquier página.
    const html = await (await e.pedir("/tareas")).text();
    for (const id of sembrado.estaciones.map((x) => x.id)) expect(html, `enlace a la caja ${id}`).toContain(`/estaciones/${id}`);
  });

  for (const v of VENTANAS) {
    it.skipIf(!navegador)(`a ${v.ancho} px cargan sin errores ni desborde horizontal`, { timeout: 300_000 }, async () => {
      const contexto = await navegador!.newContext({
        viewport: { width: v.ancho, height: v.alto },
        locale: "es-ES",
        ...(v.movil ? { isMobile: true, hasTouch: true } : {}),
      });
      const p = await contexto.newPage();
      const errores: string[] = [];
      let ruta = "";
      p.on("pageerror", (error) => errores.push(`${ruta}: ${error.message}`));
      const informe: string[] = [];
      try {
        for (ruta of PAGINAS) {
          const r = await p.goto(`${e.url}${ruta}`, { waitUntil: "load" });
          expect(r?.status(), `GET ${ruta}`).toBe(200);
          await expect(p.locator("main h1").first().isVisible(), `título de ${ruta}`).resolves.toBe(true);
          // Ni la página de error de la aplicación ni la de Next.
          expect(await p.locator("[data-pagina-error], #__next_error__").count(), `página de error en ${ruta}`).toBe(0);
          const { ancho, ventana, culpables } = await desborde(p);
          if (ancho > ventana) informe.push(`${ruta}: ${ancho} px en una ventana de ${ventana}\n    ${culpables.join("\n    ")}`);
        }
      } finally {
        await contexto.close();
      }
      expect(errores, "errores de JavaScript").toEqual([]);
      expect(informe.join("\n"), "páginas que desbordan en horizontal").toBe("");
    });
  }
});
