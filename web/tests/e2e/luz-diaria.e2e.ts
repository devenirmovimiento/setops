// La luz diaria (DLI, src/lib/dli.ts) en un navegador de verdad contra la web compilada: sin el dato
// de la lámpara no hay ninguna cifra y se dice dónde ponerlo; el formulario lo guarda, también sin
// JavaScript; y con él se ve en «Ahora», «Histórico», el cultivo y las gráficas. Si no hay Chromium
// instalado, se salta. Con SETOPS_E2E_CAPTURAS=<carpeta>, deja una captura de cada página.

import type { Browser, Page } from "playwright-core";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { CONSIGNAS_DE_FABRICA } from "@/lib/api-estacion/consignas";
import type { EstadoEstacion } from "@/lib/api-estacion/tipos";
import { crearCultivo } from "@/lib/cultivos";
import { guardarEspecie } from "@/lib/especies-propias";
import { guardarLectura } from "@/lib/historico";
import { arrancarEntorno, type EntornoE2E } from "./entorno";
import { abrirNavegador } from "./navegador";

const navegador: Browser | null = await abrirNavegador(import.meta.url);
const carpeta = process.env.SETOPS_E2E_CAPTURAS;
const LUZ = { id: "luz_1", funcion: "luz", pin: 13, conmutador: "mosfet", pidePwm: true } as const;
const ROJA = { id: "luz_roja", funcion: "luz", pin: 14, conmutador: "mosfet", pidePwm: true } as const;

let e: EntornoE2E;
let cultivo = 0;

beforeAll(async () => {
  if (!navegador) return;
  e = await arrancarEntorno(
    [
      { nombre: "caja1", salidasExtra: [LUZ], sensorLuz: true },
      { nombre: "caja2", salidasExtra: [LUZ, ROJA] },
    ],
    (db, estaciones) => {
      const { id, sim } = estaciones.caja1;
      const ahora_s = Math.floor(Date.now() / 60_000) * 60;
      const estado = structuredClone(sim.estacion.estado()) as EstadoEstacion;
      db.exec("BEGIN");
      for (let m = 5 * 24 * 60; m > 0; m--) {
        // La mitad de cada hora, encendida: 12 h al día sea cual sea la zona.
        const luz = m % 60 < 30 ? 1 : 0;
        estado.sensores.bh1750 = { ok: true, luz_lux: luz * 10_000, edad_s: 1 };
        guardarLectura(id, estado, CONSIGNAS_DE_FABRICA, ahora_s - m * 60, { atomizador_a: 0, atomizador_b: 0, ventilador: 0, calentador: 0, extras: { luz_1: { funcion: "luz", fraccion: luz, carga: luz } } }, db);
      }
      db.exec("COMMIT");
      const especie = guardarEspecie(
        { nombre: "Hoja de prueba", cientifico: "", tipo: "planta", fases: [{ nombre: "Vegetativo", dias: null, temperatura: null, humedad: null, perfil: null, dli: { min: 12, max: 16 }, horas_luz: { min: 14, max: 16 } }], notas: {} } as unknown as Parameters<typeof guardarEspecie>[0],
        null,
        db,
      );
      cultivo = Number(crearCultivo(id, { nombre: "Lechugas", especie: especie.nombre, tipo: "planta", inicio: ahora_s - 30 * 86_400 } as unknown as Parameters<typeof crearCultivo>[1], db).id);
    },
  );
});
afterAll(async () => {
  await navegador?.close();
  await e?.parar();
});

async function abrir(ruta: string, ancho = 1280, javaScriptEnabled = true): Promise<Page> {
  const contexto = await navegador!.newContext({ viewport: { width: ancho, height: 900 }, locale: "es-ES", javaScriptEnabled });
  const p = await contexto.newPage();
  await p.goto(`${e.url}${ruta}`, { waitUntil: "load" });
  return p;
}
async function captura(p: Page, nombre: string): Promise<void> {
  if (carpeta) await p.screenshot({ path: `${carpeta}/${nombre}.png`, fullPage: true });
}
const sinDesborde = async (p: Page) =>
  expect(await p.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);

describe.skipIf(!navegador)("luz diaria", () => {
  it("sin el dato de la lámpara no enseña ninguna cifra y dice dónde ponerlo", async () => {
    const p = await abrir(`/estaciones/${e.estaciones.caja1.id}`);
    const bloque = p.locator("#ahora [data-luz-diaria]");
    await bloque.waitFor({ timeout: 20_000 });
    expect(await bloque.locator('[data-falta-dli="factor"]').textContent()).toContain("falta decir a cuánta luz útil");
    expect(await bloque.locator("[data-medida], table").count()).toBe(0);
    await captura(p, "dli-sin-dato-1280");
    await bloque.getByRole("link", { name: "Poner lo que da cada lámpara" }).click();
    await p.waitForURL(/composicion#lamparas/);
    await expect.poll(() => p.locator("[data-formulario-lamparas]").isVisible(), { timeout: 20_000 }).toBe(true);
    await p.context().close();
  });

  it("un par a medias o unos lux cambiados por el PPFD no se guardan", async () => {
    const p = await abrir(`/estaciones/${e.estaciones.caja1.id}/composicion#lamparas`);
    const f = p.locator("[data-formulario-lamparas]");
    await expect.poll(() => f.isVisible(), { timeout: 20_000 }).toBe(true);
    await f.locator('[name="lux_luz_1"]').fill("10000");
    await f.getByRole("button", { name: "Guardar lo que da cada lámpara" }).click();
    await expect.poll(() => f.textContent(), { timeout: 20_000 }).toContain("Hacen falta los dos");
    await f.locator('[name="lux_luz_1"]').fill("200");
    await f.locator('[name="ppfd_luz_1"]').fill("3000");
    await f.getByRole("button", { name: "Guardar lo que da cada lámpara" }).click();
    await expect.poll(() => f.textContent(), { timeout: 20_000 }).toContain("no cuadran con ninguna lámpara");
    await captura(p, "dli-formulario-error-1280");
    await p.context().close();
  });

  it("se guarda sin JavaScript y se ve en la caja, en el cultivo y en las gráficas", async () => {
    const id = e.estaciones.caja1.id;
    const sinJs = await abrir(`/estaciones/${id}/composicion`, 390, false);
    await sinJs.locator("details:has(#lamparas) > summary").last().click();
    const f = sinJs.locator("[data-formulario-lamparas]");
    await f.locator('[name="lux_luz_1"]').fill("10000");
    await f.locator('[name="ppfd_luz_1"]').fill("200");
    await f.getByRole("button", { name: "Guardar lo que da cada lámpara" }).click();
    await sinJs.waitForLoadState("load");
    await sinJs.context().close();

    for (const ancho of [1280, 390, 320]) {
      const p = await abrir(`/estaciones/${id}`, ancho);
      const bloque = p.locator("#ahora [data-luz-diaria]");
      await expect.poll(() => bloque.textContent(), { timeout: 20_000 }).toContain("estimado con el sensor de luz");
      expect(await bloque.locator('[data-medida="dli-ayer"]').textContent()).toContain("8,6");
      expect(await bloque.textContent()).toMatch(/pide 12-16 mol·m⁻²·día⁻¹ y 14-16 h de luz al día\. Con esta luz al 100 % harían falta 16 h 45 min para llegar a 12/);
      await bloque.locator("[data-dias-dli] > summary").click();
      expect(await bloque.locator('[data-dia-dli="entero"]').count()).toBe(4);
      expect(await bloque.locator('[data-dia-dli="incompleto"]').count()).toBeLessThanOrEqual(1);
      await sinDesborde(p);
      await captura(p, `dli-ahora-${ancho}`);
      const c = await abrir(`/cultivos/${cultivo}`, ancho);
      await expect.poll(() => c.locator("[data-como-va] [data-luz-diaria]").textContent(), { timeout: 20_000 }).toContain("8,6");
      await sinDesborde(c);
      await captura(c, `dli-cultivo-${ancho}`);
      const l = await abrir(`/estaciones/${id}/composicion#lamparas`, ancho);
      await expect.poll(() => l.locator("[data-formulario-lamparas]").isVisible(), { timeout: 20_000 }).toBe(true);
      expect(await l.locator('[name="lux_luz_1"]').inputValue()).toBe("10000");
      await sinDesborde(l);
      await captura(l, `dli-lamparas-${ancho}`);
      for (const x of [p, c, l]) await x.context().close();
    }

    const h = await abrir(`/estaciones/${id}/historico?rango=7d`);
    await expect.poll(() => h.locator('[data-graficas="historico"]').textContent(), { timeout: 20_000 }).toContain("Luz diaria (DLI, estimada)");
    await captura(h, "dli-historico-1280");
    const g = await abrir(`/graficas?e=${id}&m=dli&r=7d`);
    await expect.poll(() => g.locator("main").textContent(), { timeout: 20_000 }).toContain("Cómo se estima la luz diaria");
    await captura(g, "dli-graficas-1280");
    const alertas = await abrir("/actividad/alertas");
    await expect.poll(async () => { await alertas.reload(); return alertas.locator("main").textContent(); }, { timeout: 40_000, interval: 2000 }).toContain("Luz diaria por debajo de la que pide «Lechugas»");
    await captura(alertas, "dli-alerta-1280");
  }, 120_000);

  it("sin sensor pide el PPFD al 100 %, y con una luz roja avisa y no ofrece tipos", async () => {
    const id = e.estaciones.caja2.id;
    const ahora = await abrir(`/estaciones/${id}`);
    await ahora.locator("#ahora [data-medidas-caja]").waitFor({ timeout: 20_000 });
    expect(await ahora.locator("[data-luz-diaria]").count()).toBe(0);
    const p = await abrir(`/estaciones/${id}/composicion#lamparas`);
    const s = p.locator("#lamparas");
    await expect.poll(() => p.locator("[data-formulario-lamparas]").isVisible(), { timeout: 20_000 }).toBe(true);
    expect(await s.textContent()).toContain("hace falta el PPFD que da cada lámpara al 100 %");
    expect(await s.textContent()).toContain("Con luces rojas o azules los lux engañan");
    expect(await s.locator("[data-ayuda-varias-lamparas]").count()).toBe(1);
    expect(await s.locator("select").count()).toBe(0);
    await captura(p, "dli-lamparas-sin-sensor-1280");
  });
});
