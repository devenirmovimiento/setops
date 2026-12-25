// El diario de un cultivo por páginas en un navegador de verdad (Chromium de Playwright),
// contra la web compilada: sin JavaScript, «Ver anteriores» lleva a las 50 siguientes y
// «Lo más reciente» vuelve; el enlace de /buscar a una anotación antigua abre su página; y un
// marcador antiguo con solo `#anotacion-<id>` se recarga pidiéndola. Si no hay Chromium
// instalado (`npx playwright install chromium`), se salta.

import { type Browser, type Page } from "playwright-core";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { anotar, crearCultivo } from "../../src/lib/cultivos";
import { arrancarEntorno, type EntornoE2E } from "./entorno";
import { abrirNavegador } from "./navegador";

const navegador: Browser | null = await abrirNavegador(import.meta.url);

let e: EntornoE2E;
let cultivo = 0;
/** Ids de las 120 anotaciones, de la más antigua a la más reciente. */
const ids: number[] = [];

beforeAll(async () => {
  if (!navegador) return;
  e = await arrancarEntorno([{ nombre: "caja1" }], (db, estaciones) => {
    const ahora = Math.floor(Date.now() / 1000);
    const inicio = ahora - 30 * 86_400;
    cultivo = crearCultivo(estaciones.caja1.id, { nombre: "Diario largo", sustrato_g: 1000, inicio }, db).id;
    for (let i = 0; i < 120; i++) {
      ids.push(anotar(cultivo, { tipo: "nota", texto: `Apunte número ${i}`, ts: inicio + 3600 + i * 3600 }, db).id);
    }
  });
});

afterAll(async () => {
  await navegador?.close();
  await e?.parar();
});

async function abrir(ruta: string, javaScript: boolean): Promise<Page> {
  const contexto = await navegador!.newContext({ viewport: { width: 1280, height: 900 }, locale: "es-ES", javaScriptEnabled: javaScript });
  const p = await contexto.newPage();
  await p.goto(`${e.url}${ruta}`);
  if (javaScript) await p.waitForLoadState("networkidle");
  return p;
}

const pintadas = (p: Page) =>
  p.locator("[data-diario] > li").evaluateAll((lis) => lis.map((li) => Number(li.id.replace("anotacion-", ""))));

describe.skipIf(!navegador)("el diario por páginas", () => {
  it("sin JavaScript, «Ver anteriores» trae las siguientes y «Lo más reciente» vuelve", async () => {
    const p = await abrir(`/cultivos/${cultivo}/diario`, false);
    const recientes = [...ids].reverse();
    expect(await pintadas(p)).toEqual(recientes.slice(0, 50));
    await p.getByRole("link", { name: "Ver anteriores" }).click();
    await p.waitForURL(/antes=/);
    const primera = new URL(p.url()).searchParams.get("antes");
    expect(await pintadas(p)).toEqual(recientes.slice(50, 100));
    await p.getByRole("link", { name: "Ver anteriores" }).click();
    // El cursor entero, no un trozo: el id de una anotación puede salir dentro de la marca de tiempo.
    await p.waitForURL((u) => ![null, primera].includes(u.searchParams.get("antes")));
    expect(await pintadas(p)).toEqual(recientes.slice(100));
    expect(await p.getByRole("link", { name: "Ver anteriores" }).count()).toBe(0);
    await p.getByRole("link", { name: "← Lo más reciente" }).click();
    await p.waitForURL((u) => !u.searchParams.has("antes"));
    expect(await pintadas(p)).toEqual(recientes.slice(0, 50));
    await p.context().close();
  });

  it("el enlace de /buscar a una anotación antigua la enseña, también sin JavaScript", async () => {
    const vieja = ids[2];
    const html = await (await e.pedir(`/buscar?q=${encodeURIComponent("Apunte número 2")}`)).text();
    const href = new RegExp(`href="([^"]*#anotacion-${vieja})"`).exec(html)?.[1].replaceAll("&amp;", "&");
    expect(href).toBe(`/cultivos/${cultivo}/diario?anotacion=${vieja}#anotacion-${vieja}`);
    const p = await abrir(href!, false);
    expect(await pintadas(p)).toContain(vieja);
    await p.context().close();
  });

  it("un marcador antiguo con solo el ancla se recarga pidiendo la anotación", async () => {
    const vieja = ids[0];
    const p = await abrir(`/cultivos/${cultivo}/diario#anotacion-${vieja}`, true);
    await p.waitForURL((u) => u.searchParams.get("anotacion") === String(vieja));
    await p.locator(`#anotacion-${vieja}`).waitFor();
    expect(await p.locator(`#anotacion-${vieja}`).isVisible()).toBe(true);
    await p.context().close();
  });
});
