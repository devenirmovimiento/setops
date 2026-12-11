// Gráficas guardadas del explorador (web/README.md, «Explorador de gráficas») en un navegador de
// verdad **sin JavaScript** (Chromium de Playwright), contra la web compilada: sin ninguna, la
// página queda como siempre; se guarda lo que se ve desde «Configurar», sale en la fila
// «Guardadas» y se abre; un nombre repetido da un error claro; se renombra y se borra (sin
// JavaScript, la confirmación es un <details>). Si no hay Chromium instalado, se salta.

import { type Browser, type BrowserContext, type Page } from "playwright-core";
import { abrirNavegador } from "./navegador";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { arrancarEntorno, type EntornoE2E } from "./entorno";

const navegador: Browser | null = await abrirNavegador(import.meta.url);

let e: EntornoE2E;
let contexto: BrowserContext;
let caja1 = 0;
let pagina: Page;

beforeAll(async () => {
  if (!navegador) return;
  e = await arrancarEntorno([{ nombre: "caja1" }, { nombre: "caja2" }]);
  caja1 = e.estaciones.caja1.id;
  contexto = await navegador.newContext({ viewport: { width: 1280, height: 900 }, locale: "es-ES", javaScriptEnabled: false });
  pagina = await contexto.newPage();
});

afterAll(async () => {
  await contexto?.close();
  await navegador?.close();
  await e?.parar();
});

async function ir(ruta: string): Promise<Page> {
  await pagina.goto(`${e.url}${ruta}`);
  return pagina;
}

/** Guarda lo que se ve con ese nombre desde el panel «Configurar» abierto. */
async function guardar(p: Page, nombre: string): Promise<void> {
  await p.fill("#grafica-nombre", nombre);
  await Promise.all([p.waitForLoadState("load"), p.locator("[data-guardar-grafica] button[type=submit]").click()]);
}

const avisos = (p: Page) => p.locator("[data-aviso-temporal], [role=status], [role=alert]").allTextContents();

describe.skipIf(!navegador)("gráficas guardadas sin JavaScript", () => {
  it("sin ninguna guardada, la página queda como siempre", async () => {
    const p = await ir("/graficas");
    expect(await p.locator("[data-graficas-guardadas]").count()).toBe(0);
    expect(await p.locator("[data-ajustes-rapidos]").count()).toBe(1);
  });

  it("se guarda lo que se ve, sale en «Guardadas» y se abre", async () => {
    const p = await ir(`/graficas?e=${caja1}&m=humedad,co2&r=7d&z=1796000000-1796100000&panel=configurar`);
    await guardar(p, "Caja 1, una semana");
    // Lleva a lo guardado, con el panel cerrado y sin el tramo acercado.
    expect(p.url()).toBe(`${e.url}/graficas?e=${caja1}&m=humedad,co2&r=7d`);
    expect((await avisos(p)).join(" ")).toContain("Gráfica «Caja 1, una semana» guardada");
    const enlace = p.locator('[data-graficas-guardadas] a[data-guardada="Caja 1, una semana"]');
    expect(await enlace.getAttribute("aria-current")).toBe("page");

    await ir("/graficas?r=24h");
    expect(await enlace.getAttribute("aria-current")).toBeNull();
    await Promise.all([p.waitForLoadState("load"), enlace.click()]);
    expect(p.url()).toBe(`${e.url}/graficas?e=${caja1}&m=humedad,co2&r=7d`);
    expect(await p.locator("[data-lo-que-se-ve]").textContent()).toContain("7 días");
  });

  it("un nombre repetido da un error claro y no guarda otra", async () => {
    const p = await ir("/graficas?r=30d&panel=configurar");
    await guardar(p, "CAJA 1, UNA SEMANA");
    expect((await avisos(p)).join(" ")).toContain("Ya hay una gráfica guardada que se llama «CAJA 1, UNA SEMANA»");
    expect(await p.locator("[data-graficas-guardadas] a").count()).toBe(1);
  });

  it("se renombra y se borra desde «Configurar»", async () => {
    const p = await ir("/graficas?panel=configurar");
    const fila = p.locator('[data-guardada-fila="Caja 1, una semana"]');
    await fila.locator("summary", { hasText: "Renombrar" }).click();
    await fila.locator('input[name="nombre"]').fill("Sótano semanal");
    await Promise.all([p.waitForLoadState("load"), fila.locator("button[type=submit]", { hasText: "Guardar el nombre" }).click()]);
    expect(await p.locator('[data-graficas-guardadas] a[data-guardada="Sótano semanal"]').count()).toBe(1);

    const nueva = p.locator('[data-guardada-fila="Sótano semanal"]');
    await nueva.locator("summary", { hasText: "Borrar" }).click();
    await Promise.all([p.waitForLoadState("load"), nueva.locator("button[type=submit]", { hasText: "Sí, borrar" }).click()]);
    expect((await avisos(p)).join(" ")).toContain("Gráfica «Sótano semanal» borrada.");
    expect(await p.locator("[data-graficas-guardadas]").count()).toBe(0);
  });
});
