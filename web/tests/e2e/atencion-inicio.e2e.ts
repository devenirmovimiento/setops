// La portada destaca lo que pide atención (src/app/panel-inicio.tsx): en el móvil, donde el
// resumen del día no se pinta y «Qué toca ahora» queda debajo de todas las cajas, un aviso
// encima de las teselas dice cuántas cosas graves o avisos hay y lleva a la cola; en escritorio
// no sale. Sin nada grave ni avisos, tampoco. Dos cajas simuladas; caja2, con el SHT45 averiado
// (un aviso del recolector que no se resuelve solo, como una alerta sembrada). Si no hay
// Chromium instalado (`npx playwright install chromium`), se salta.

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
    expect(movil.texto).toContain("caja2: ");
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
});
