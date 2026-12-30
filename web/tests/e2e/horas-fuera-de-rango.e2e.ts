// Horas fuera de rango de un cultivo (src/lib/estres-cultivo.ts) en un navegador de verdad y sin
// JavaScript: el resumen, el informe y la comparación, con el enlace de un episodio a su gráfica y sin
// que nada se salga en el móvil. Con `SETOPS_CAPTURAS=<carpeta>` deja capturas para mirarlas. Si no
// hay Chromium instalado, se salta.

import { mkdirSync } from "node:fs";
import path from "node:path";
import type { Browser, Page } from "playwright-core";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { anotar, cerrarCultivo, crearCultivo } from "../../src/lib/cultivos";
import { guardarEspecie } from "../../src/lib/especies-propias";
import { anotarEvento } from "../../src/lib/eventos";
import { arrancarEntorno, type EntornoE2E } from "./entorno";
import { abrirNavegador } from "./navegador";

const navegador: Browser | null = await abrirNavegador(import.meta.url);
const CAPTURAS = process.env.SETOPS_CAPTURAS;
const H = 3_600;

let e: EntornoE2E;
let orquidea = 0;
let cerrado = 0;

beforeAll(async () => {
  if (!navegador) return;
  if (CAPTURAS) mkdirSync(CAPTURAS, { recursive: true });
  e = await arrancarEntorno([{ nombre: "caja1" }], (db, estaciones) => {
    const caja = estaciones.caja1.id;
    const ahora = Math.floor(Date.now() / 60_000) * 60;
    const crit = (min: number, max: number) => ({ min, max, aguante_min: null });
    const rangos = { temperatura: { min: 18, max: 26 }, humedad: { min: 60, max: 80 }, criticos: { temperatura: crit(10, 30), humedad: crit(40, 95) } };
    guardarEspecie(
      { nombre: "Orquídea", cientifico: "", tipo: "planta", notas: { dificultad: null }, fases: ["Crecimiento", "Floración"].map((nombre) => ({ nombre, dias: null, perfil: null, ...rangos })) },
      null,
      db,
    );
    db.prepare("UPDATE estaciones SET plazas = 3").run();
    const alta = (nombre: string, horas: number) => crearCultivo(caja, { nombre, especie: "Orquídea", tipo: "planta", inicio: ahora - horas * H }, db).id;
    orquidea = alta("Mi orquídea", 72);
    cerrado = alta("La de antes", 70);
    for (const id of [orquidea, cerrado]) {
      anotar(id, { tipo: "fase", texto: "Crecimiento", ts: ahora - 70 * H }, db);
      anotar(id, { tipo: "fase", texto: "Floración", ts: ahora - 40 * H }, db);
    }
    const st = db.prepare("INSERT INTO lecturas (estacion_id, ts, temperatura_c, humedad_pct, co2_ppm, fallos) VALUES (?, ?, ?, ?, 600, 0)");
    db.exec("BEGIN");
    for (let ts = ahora - 72 * H; ts < ahora - 5 * 60; ts += 60) {
      const h = (ahora - ts) / H;
      if (h <= 30 && h > 22) continue;
      st.run(caja, ts, h <= 50 && h > 48 ? 33 : h <= 20 && h > 19 ? 8 : 22, h <= 60 && h > 55 ? 55 : 70);
    }
    db.exec("COMMIT");
    anotarEvento(caja, { tipo: "fallo_sensor_inicio", gravedad: "grave", mensaje: "El extractor funciona, pero la temperatura no baja", datos: { sensor: "ventilador", codigo: "sin_efecto" } }, ahora - 49.5 * H, db);
    anotarEvento(caja, { tipo: "fallo_sensor_fin", gravedad: "info", mensaje: "El extractor vuelve a hacer efecto", datos: { sensor: "ventilador", codigo: "sin_efecto" } }, ahora - 48 * H, db);
    cerrarCultivo(cerrado, ahora - 45 * H, db);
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

describe.skipIf(!navegador)("horas fuera de rango, sin JavaScript", () => {
  it("el resumen dice las horas, los huecos y qué pasaba, y lleva a la gráfica de ese rato", { timeout: 120_000 }, async () => {
    const p = await abrir(`/cultivos/${orquidea}`);
    const seccion = p.locator("#estres");
    const fila = seccion.locator('tr[data-variable="temperatura"][data-nivel="critico"]');
    expect(await fila.locator('[data-lado="encima"]').innerText()).toBe("2 h (6 °C·h)");
    expect(await fila.locator('[data-lado="debajo"]').innerText()).toBe("1 h (2 °C·h)");
    expect(await fila.locator("[data-sin-datos]").innerText()).toMatch(/^8 h/);
    const peor = seccion.locator("[data-episodio]").first();
    expect(await peor.locator("[data-causa]").getAttribute("data-causa")).toBe("actuador");
    await captura(p, "estres-resumen");
    await peor.locator("[data-grafica-episodio]").click();
    await p.waitForURL(/\/graficas\?/);
    expect(new URL(p.url()).searchParams.get("m")).toBe("temperatura");
    expect(await p.locator("main svg").count()).toBeGreaterThan(0);
    await captura(p, "estres-grafica");
  });

  it("el informe de cierre lo reparte por fases, y la comparación lo pone lado a lado", { timeout: 120_000 }, async () => {
    const p = await abrir(`/cultivos/${orquidea}/informe`);
    const bloque = p.locator('[data-informe-bloque="estres"]');
    expect(await bloque.locator("tbody[data-grupo]").count()).toBeGreaterThanOrEqual(3);
    expect(await bloque.locator('[data-grupo="Crecimiento"] [data-variable="temperatura"][data-nivel="critico"] [data-lado="encima"]').innerText()).toBe("2 h (6 °C·h)");
    await captura(p, "estres-informe");
    const c = await abrir(`/cultivos/todos?ids=${orquidea},${cerrado}`);
    const celdas = c.locator('[data-fila-estres="temperatura-critico"] td');
    expect(await celdas.nth(0).innerText()).toContain("1 h por debajo (2 °C·h), 2 h por encima (6 °C·h)");
    expect(await celdas.nth(1).innerText()).toContain("2 h por encima (6 °C·h)");
    await captura(c, "estres-comparar");
  });

  it("en el móvil no se sale nada", { timeout: 120_000 }, async () => {
    for (const [ruta, nombre] of [
      [`/cultivos/${orquidea}`, "resumen"],
      [`/cultivos/${cerrado}/informe`, "informe"],
      ["/referencia/componentes", "catalogo"],
    ] as const) {
      const p = await abrir(ruta, 360);
      expect(await sinDesborde(p), ruta).toBe(true);
      if (nombre !== "catalogo") await captura(p, `estres-movil-${nombre}`);
    }
  });
});
