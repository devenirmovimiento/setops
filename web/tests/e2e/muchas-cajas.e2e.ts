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
import { CAJAS_MUCHAS_CAJAS, ZONAS_MUCHAS_CAJAS, arrancarMuchasCajas, type MuchasCajasEnMarcha } from "../../simulador/muchas-cajas";
import { arrancarEntorno, type EntornoE2E } from "./entorno";
import { abrirNavegador } from "./navegador";

const navegador: Browser | null = await abrirNavegador(import.meta.url);

// Con las zonas del escenario (la primera, la sala de incubación, es la 1): el filtro de
// /estaciones y su gestión en Sistema, que con 30 cajas es una lista larga.
const PAGINAS = ["/", "/estaciones", "/estaciones?zona=1", "/cultivos", "/tareas", "/graficas", "/pared", "/sistema"] as const;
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

  it("/estaciones?zona= deja solo las cajas de esa zona y el selector dice cuántas tiene cada una", { timeout: 120_000 }, async () => {
    const db = new DatabaseSync(e.base, { readOnly: true });
    let zonas: { id: number; nombre: string }[];
    try {
      zonas = db.prepare("SELECT id, nombre FROM zonas ORDER BY orden").all() as { id: number; nombre: string }[];
    } finally {
      db.close();
    }
    expect(zonas.map((z) => z.nombre)).toEqual(ZONAS_MUCHAS_CAJAS);
    const cajasDe = (html: string) => CAJAS_MUCHAS_CAJAS.filter((c) => new RegExp(`<h[23][^>]*>(<a[^>]*>)?${c.nombre}<`).test(html)).map((c) => c.nombre);
    for (const z of zonas) {
      const html = await (await e.pedir(`/estaciones?zona=${z.id}`)).text();
      const suyas = CAJAS_MUCHAS_CAJAS.filter((c) => c.zona === z.nombre).map((c) => c.nombre);
      expect(cajasDe(html), z.nombre).toEqual(suyas);
      expect(html).toMatch(new RegExp(`aria-current="page"[^>]*data-zona="${z.id}"|data-zona="${z.id}"[^>]*aria-current="page"`));
      expect(html).toMatch(new RegExp(`data-resumen[^>]*>${suyas.length} estaciones`));
    }
    const sinZona = await (await e.pedir("/estaciones?zona=0")).text();
    expect(cajasDe(sinZona)).toEqual(["lab-04"]);
    const todas = await (await e.pedir("/estaciones")).text();
    expect(cajasDe(todas)).toHaveLength(30);
    expect([...todas.matchAll(/data-zona="(\w+)"/g)].map((m) => m[1])).toEqual(["todas", ...zonas.map((z) => String(z.id)), "0"]);
  });

  it.skipIf(!navegador)("en Sistema se crea una zona, se le pone una caja, se sube y se borra con su confirmación", { timeout: 180_000 }, async () => {
    const contexto = await navegador!.newContext({ viewport: { width: 1440, height: 900 }, locale: "es-ES" });
    const p = await contexto.newPage();
    const errores: string[] = [];
    p.on("pageerror", (error) => errores.push(error.message));
    const nombres = () => p.locator("[data-lista-zonas] > li").evaluateAll((lis) => lis.map((li) => li.getAttribute("data-zona")));
    try {
      await p.goto(`${e.url}/sistema#zonas`, { waitUntil: "load" });
      expect(await nombres()).toEqual(ZONAS_MUCHAS_CAJAS);
      await p.fill("#zona-nueva", "Estantería de prueba");
      await p.locator("[data-crear-zona] button[type=submit]").click();
      await p.locator('[data-zona="Estantería de prueba"]').waitFor();
      expect(await nombres()).toEqual([...ZONAS_MUCHAS_CAJAS, "Estantería de prueba"]);

      // lab-04 no tenía zona: a la nueva.
      const lab04 = sembrado.estaciones.find((x) => x.nombre === "lab-04")!;
      await p.selectOption(`select[name="zona-${lab04.id}"]`, { label: "Estantería de prueba" });
      await p.locator("[data-asignar-zonas] button[type=submit]").click();
      await p.locator('[data-zona="Estantería de prueba"] [data-cajas-zona="1"]').waitFor();

      // Sube un puesto: queda delante del laboratorio.
      await p.getByRole("button", { name: "Subir la zona «Estantería de prueba»" }).click();
      await expect.poll(nombres).toEqual([...ZONAS_MUCHAS_CAJAS.slice(0, 3), "Estantería de prueba", "Laboratorio"]);

      // En la configuración de la caja sale elegida.
      await p.goto(`${e.url}/estaciones/${lab04.id}/configuracion#zona`, { waitUntil: "load" });
      expect(await p.locator("#zona-estacion option:checked").textContent()).toBe("Estantería de prueba");

      // Borrarla pide confirmación y deja la caja sin zona.
      await p.goto(`${e.url}/sistema#zonas`, { waitUntil: "load" });
      await p.locator('[data-zona="Estantería de prueba"] [data-boton-confirmar] summary').click();
      const dialogo = p.getByRole("dialog");
      await dialogo.waitFor();
      expect(await dialogo.textContent()).toContain("su caja queda sin zona");
      await dialogo.getByRole("button", { name: "Sí, borrar" }).click();
      await expect.poll(nombres).toEqual(ZONAS_MUCHAS_CAJAS);
      expect(await p.locator(`select[name="zona-${lab04.id}"]`).inputValue()).toBe("");
    } finally {
      await contexto.close();
    }
    expect(errores, "errores de JavaScript").toEqual([]);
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
