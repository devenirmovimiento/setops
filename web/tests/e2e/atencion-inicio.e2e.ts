// La portada destaca lo que pide atención (src/app/panel-inicio.tsx): en el móvil, donde el
// resumen del día no se pinta y «Qué toca ahora» queda debajo de todas las cajas, un aviso
// encima de las teselas dice cuántas cosas graves o avisos hay y lleva a la cola; en escritorio
// no sale. Sin nada grave ni avisos, tampoco. Dos cajas simuladas; caja2, con el SHT45 averiado
// (un aviso del recolector que no se resuelve solo, como una alerta sembrada). El aviso dice
// entero lo primero que pide atención, sin recortarlo con «…». Y en el móvil, la tesela nombra
// lo encendido con texto que se ve (el `title` de los puntos no existe en una pantalla táctil).
// Si no hay Chromium instalado (`npx playwright install chromium`), se salta.

import { type Browser } from "playwright-core";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { abrirNavegador } from "./navegador";
import { arrancarEntorno, type EntornoE2E } from "./entorno";

const navegador: Browser | null = await abrirNavegador(import.meta.url);

let e: EntornoE2E;
let sanas: EntornoE2E;

beforeAll(async () => {
  [e, sanas] = await Promise.all([
    arrancarEntorno([{ nombre: "caja1" }, { nombre: "caja2", fallos: ["sht45"] }]),
    arrancarEntorno([{ nombre: "caja1" }, { nombre: "caja2" }]),
  ]);
});

afterAll(async () => {
  await navegador?.close();
  await e?.parar();
  await sanas?.parar();
});

/** La portada en un ancho de ventana: si sale el aviso, dónde queda y a dónde lleva. */
async function mirar(ancho: number, entorno: EntornoE2E = e) {
  const contexto = await navegador!.newContext({ viewport: { width: ancho, height: 900 }, locale: "es-ES" });
  try {
    const p = await contexto.newPage();
    await p.goto(`${entorno.url}/`, { waitUntil: "load" });
    const aviso = p.locator("[data-atencion-inicio]");
    const visible = (await aviso.count()) > 0 && (await aviso.isVisible());
    const cajaAviso = visible ? await aviso.boundingBox() : null;
    const primera = await p.locator("[data-tesela]").first().boundingBox();
    return {
      visible,
      antesDeLaPrimera: cajaAviso !== null && primera !== null && cajaAviso.y + cajaAviso.height <= primera.y,
      href: visible ? await aviso.locator("a").getAttribute("href") : null,
      texto: visible ? await aviso.innerText() : "",
      // Lo primero que pide atención, entero: su texto y si algo de él queda recortado.
      primera: visible ? await aviso.locator("[data-atencion-dicha]").first().innerText() : "",
      recortado: visible
        ? await aviso.locator("[data-atencion-dicha]").first().evaluate((el) => {
            for (let n: Element | null = el; n && !n.hasAttribute("data-atencion-inicio"); n = n.parentElement) {
              if (n.scrollWidth > n.clientWidth + 1 || getComputedStyle(n).textOverflow === "ellipsis") return true;
            }
            return false;
          })
        : true,
      nivelCaja2: await p.locator("[data-tesela][data-caja='caja2']").getAttribute("data-nivel"),
    };
  } finally {
    await contexto.close();
  }
}

describe("la portada destaca lo que pide atención", () => {
  it.skipIf(!navegador)("a 390 px, el aviso sale antes de la primera tesela y lleva a «Qué toca ahora»; a 1440 px, no", { timeout: 60_000 }, async () => {
    const movil = await mirar(390);
    expect(movil.visible).toBe(true);
    expect(movil.antesDeLaPrimera).toBe(true);
    expect(movil.href).toBe("#que-toca");
    // Primero lo que pasa y después la caja, entero y sin «…».
    expect(movil.primera).toMatch(/^\S.* en caja2$/);
    expect(movil.texto).not.toContain("…");
    expect(movil.recortado).toBe(false);
    expect(movil.nivelCaja2).toMatch(/^(?:grave|aviso)$/);

    const escritorio = await mirar(1440);
    expect(escritorio.visible).toBe(false);
    expect(escritorio.nivelCaja2).toBe(movil.nivelCaja2);
  });

  it.skipIf(!navegador)("sin nada grave ni avisos, no sale ni en el móvil", { timeout: 60_000 }, async () => {
    const movil = await mirar(390, sanas);
    expect(movil.visible).toBe(false);
    expect(movil.nivelCaja2).toBe("bien");
  });

  it.skipIf(!navegador)("a 390 px, la tesela nombra lo encendido con texto visible; a 1440 px, los puntos de siempre", { timeout: 90_000 }, async () => {
    // caja1 con frío: el calentador se enciende (bajo consigna).
    const sim = sanas.estaciones.caja1.sim.estacion;
    sim.temperatura_c = 5;
    const limite = Date.now() + 30_000;
    while (!sim.estado().actuadores.calentador.encendido && Date.now() < limite) await new Promise((r) => setTimeout(r, 250));
    expect(sim.estado().actuadores.calentador.encendido).toBe(true);

    const ver = async (ancho: number) => {
      const contexto = await navegador!.newContext({ viewport: { width: ancho, height: 900 }, locale: "es-ES" });
      try {
        const p = await contexto.newPage();
        // El recolector tarda un sondeo en ver el calentador encendido.
        for (let i = 0; i < 20; i++) {
          await p.goto(`${sanas.url}/`, { waitUntil: "load" });
          if ((await p.locator("[data-tesela][data-caja='caja1'] [data-salidas-encendidas] [data-salida='calentador']").count()) > 0) break;
          await p.waitForTimeout(1000);
        }
        const tesela = p.locator("[data-tesela][data-caja='caja1']");
        // El nombre «calentador» que se ve: no el `title` ni el texto de `.solo-lector` (recortado a 1 px).
        const nombre = tesela.locator("[data-nombre-salida]", { hasText: /^calentador$/ }).filter({ visible: true });
        const caja = (await nombre.count()) > 0 ? await nombre.first().boundingBox() : null;
        return {
          texto: await tesela.innerText(),
          nombreVisible: caja !== null && caja.width > 20 && caja.height > 8,
          enLaLinea: await tesela.locator("[data-resumen-salidas] [data-salidas-encendidas]").innerText(),
          linea: await tesela.locator("[data-resumen-salidas]").isVisible(),
          puntos: await tesela.locator("[data-puntos-salidas]").isVisible(),
        };
      } finally {
        await contexto.close();
      }
    };

    const movil = await ver(390);
    expect(movil.linea).toBe(true);
    expect(movil.puntos).toBe(false);
    expect(movil.nombreVisible).toBe(true);
    expect(movil.enLaLinea).toMatch(/^Encendido:[\s\S]*calentador/);

    const escritorio = await ver(1440);
    expect(escritorio.linea).toBe(false);
    expect(escritorio.puntos).toBe(true);
    expect(escritorio.texto).not.toContain("Encendido:");
  });
});
