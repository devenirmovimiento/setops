// ¿Puede esta caja con esta especie? (src/lib/encaje.ts) en un navegador de verdad y sin JavaScript: el
// asistente ordena las cajas por encaje, dice por qué una no llega y deja elegir cualquiera, y la ficha
// de la especie lo enseña en «En tus cajas». Con `SETOPS_CAPTURAS=<carpeta>` deja capturas para mirarlas.
// Si no hay Chromium instalado, se salta.

import { mkdirSync } from "node:fs";
import path from "node:path";
import type { Browser, Page } from "playwright-core";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { guardarEspecie } from "../../src/lib/especies-propias";
import { agregarHoras } from "../../src/lib/historico";
import { arrancarEntorno, type EntornoE2E } from "./entorno";
import { abrirNavegador } from "./navegador";

const navegador: Browser | null = await abrirNavegador(import.meta.url);
const CAPTURAS = process.env.SETOPS_CAPTURAS;
const H = 3_600;

let e: EntornoE2E;

beforeAll(async () => {
  if (!navegador) return;
  if (CAPTURAS) mkdirSync(CAPTURAS, { recursive: true });
  e = await arrancarEntorno([{ nombre: "calurosa" }, { nombre: "sin-datos" }, { nombre: "bodega" }], (db, estaciones) => {
    const ahora = Math.floor(Date.now() / 60_000) * 60;
    guardarEspecie(
      {
        nombre: "Orquídea fría",
        cientifico: "",
        tipo: "planta",
        notas: { dificultad: null },
        fases: [{ nombre: "Crecimiento", dias: null, perfil: null, temperatura: { min: 11, max: 24 }, temperatura_noche: { min: 10, max: 14 }, humedad: null }],
      },
      null,
      db,
    );
    const st = db.prepare("INSERT INTO lecturas (estacion_id, ts, temperatura_c, humedad_pct, co2_ppm, fallos, t_objetivo_c, t_banda_c) VALUES (?, ?, ?, 70, 600, 0, ?, 1)");
    db.exec("BEGIN");
    for (let ts = ahora - 6 * 24 * H; ts < ahora; ts += 60) {
      st.run(estaciones.calurosa.id, ts, 21 + ((ts / 60) % 20) / 10, 22);
      st.run(estaciones.bodega.id, ts, 12 + ((ts / 60) % 10) / 10, 12);
    }
    db.exec("COMMIT");
    for (const c of ["calurosa", "bodega"]) agregarHoras(estaciones[c].id, ahora - 7 * 24 * H, ahora, ahora, db);
  });
}, 600_000);

afterAll(async () => {
  await e?.parar();
  await navegador?.close();
});

async function abrir(ruta: string, ancho = 1280): Promise<Page> {
  const contexto = await navegador!.newContext({ viewport: { width: ancho, height: 900 }, locale: "es-ES", javaScriptEnabled: false });
  const p = await contexto.newPage();
  await p.goto(`${e.url}${ruta}`);
  return p;
}
async function captura(p: Page, nombre: string): Promise<void> {
  if (CAPTURAS) await p.screenshot({ path: path.join(CAPTURAS, `${nombre}.png`), fullPage: true });
}
const sinDesborde = (p: Page) => p.evaluate("document.documentElement.scrollWidth <= document.documentElement.clientWidth");
const DONDE = `/cultivos/nuevo?tipo=planta&especie=${encodeURIComponent("Orquídea fría")}&nombre=Prueba&receta=&paso=donde`;

describe.skipIf(!navegador)("encaje de las cajas con una especie, sin JavaScript", () => {
  it("«Dónde» ordena las cajas, dice por qué una no llega y deja elegirla", { timeout: 120_000 }, async () => {
    const p = await abrir(DONDE);
    // La placa simulada dice lo que lleva: sin aparato de frío. Hasta que la web la lee, no se sabe.
    const veredicto = (caja: string) => p.locator(`[data-caja="${caja}"] [data-encaje]`).getAttribute("data-encaje");
    await expect.poll(async () => (await p.reload(), veredicto("calurosa")), { timeout: 30_000 }).toBe("no");
    expect(await veredicto("bodega")).toBe("llega");
    const orden = await p.locator("[data-caja]").evaluateAll((xs) => xs.map((x) => x.getAttribute("data-caja")));
    expect(orden[0]).toBe("bodega");
    const calurosa = p.locator('[data-caja="calurosa"]');
    expect(await calurosa.innerText()).toContain("sin aparato de frío no baja de la temperatura de la habitación: lo más frío que ha medido es 21 °C");
    expect(await calurosa.locator('[data-ayudaria="frio"]').getAttribute("href")).toContain("/referencia/construir#sensores-y-calentador");
    await captura(p, "encaje-asistente");
    await calurosa.locator('input[type="radio"]').check();
    await p.locator('[data-siguiente="con-que"]').click();
    await p.waitForURL(/paso=con-que/);
    expect(await p.locator("[data-asistente]").getAttribute("data-asistente")).toBe("con-que");
    await p.goto(`${e.url}/referencia/construir#sensores-y-calentador`);
    expect(await p.locator("#sensores-y-calentador, #deposito-y-atomizadores, #entrada-de-aire-con-el-filtro-hepa-y-salida").count()).toBe(3);
    await p.context().close();
  });

  it("la ficha de la especie lo enseña en «En tus cajas», y en el móvil no se desborda nada", { timeout: 120_000 }, async () => {
    for (const ancho of [1280, 390]) {
      const p = await abrir("/recetas", ancho);
      const especie = p.locator('[data-especie="Orquídea fría"]');
      await p.locator("details", { has: especie }).last().locator("> summary").click();
      const bloque = especie.locator("[data-en-tus-cajas]");
      await bloque.locator("> summary").click();
      expect(await bloque.locator("[data-caja-encaje]").first().getAttribute("data-caja-encaje")).toBe("bodega");
      expect(await bloque.locator('[data-caja-encaje="bodega"] [data-conseguido]').innerText()).toContain("Temperatura: 12,5 °C casi siempre");
      expect(await sinDesborde(p)).toBe(true);
      await bloque.scrollIntoViewIfNeeded();
      if (CAPTURAS) await bloque.screenshot({ path: path.join(CAPTURAS, `encaje-ficha-${ancho}.png`) });
      await p.goto(`${e.url}${DONDE}`);
      expect(await sinDesborde(p)).toBe(true);
      await captura(p, `encaje-asistente-${ancho}`);
      await p.context().close();
    }
  });
});
