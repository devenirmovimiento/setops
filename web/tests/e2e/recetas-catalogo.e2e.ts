// «Especies y recetas» (/recetas) en el navegador: las especies en tarjetas cerradas, el
// buscador y las anclas de siempre, con y sin JavaScript, y el menú «⋯» de una receta. Si no
// hay Chromium instalado (`npx playwright install chromium`), se salta.

import { type Browser, type Page } from "playwright-core";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { ESPECIES } from "../../src/lib/especies";
import { arrancarEntorno, type EntornoE2E } from "./entorno";
import { abrirNavegador } from "./navegador";

const navegador: Browser | null = await abrirNavegador(import.meta.url);
let e: EntornoE2E;

beforeAll(async () => {
  if (navegador) e = await arrancarEntorno([]);
});

afterAll(async () => {
  await navegador?.close();
  await e?.parar();
});

async function con(javaScriptEnabled: boolean, hacer: (p: Page) => Promise<void>) {
  const contexto = await navegador!.newContext({ viewport: { width: 1280, height: 900 }, locale: "es-ES", javaScriptEnabled });
  try {
    await hacer(await contexto.newPage());
  } finally {
    await contexto.close();
  }
}
const especies = (p: Page) => p.locator("details[data-plegable]");
const abiertas = (p: Page) => p.locator("details[data-plegable][open]");

describe.skipIf(!navegador)("especies y recetas", () => {
  for (const js of [true, false]) {
    const modo = js ? "con JavaScript" : "sin JavaScript";

    it(`${modo}: todas cerradas, y buscar deja solo la que es`, { timeout: 60_000 }, async () => {
      await con(js, async (p) => {
        await p.goto(`${e.url}/recetas`);
        expect(await especies(p).count()).toBe(ESPECIES.length);
        expect(await abiertas(p).count()).toBe(0);
        for (const q of ["albahaca", "Ocimum"]) {
          await p.locator("#especies-q").fill(q);
          await p.locator("[data-filtro-especies] [data-filtrar]").click();
          await p.waitForURL((u) => u.searchParams.get("q") === q);
          await expect.poll(() => especies(p).count()).toBe(1);
          expect(await especies(p).getAttribute("data-plegable")).toBe("albahaca");
        }
        await p.locator("[data-quitar-filtro]").click();
        await expect.poll(() => especies(p).count()).toBe(ESPECIES.length);
      });
    });

    it(`${modo}: los enlaces de antes abren su especie`, { timeout: 60_000 }, async () => {
      await con(js, async (p) => {
        for (const [ruta, clave, destino] of [
          ["/especies#albahaca", "albahaca", "#albahaca"],
          ["/recetas#receta-predefinida-girgola-oleadas", "girgola", "#receta-predefinida-girgola-oleadas"],
        ]) {
          await p.goto("about:blank");
          await p.goto(`${e.url}${ruta}`);
          await p.locator(destino).waitFor({ state: "visible" });
          expect(await abiertas(p).evaluateAll((l) => l.map((x) => x.getAttribute("data-plegable")))).toEqual([clave]);
        }
      });
    });
  }

  it("el menú «⋯» duplica una receta; la copia, propia, se borra desde el suyo", { timeout: 60_000 }, async () => {
    await con(true, async (p) => {
      await p.goto(`${e.url}/recetas#albahaca`);
      const receta = p.locator('[data-receta][id^="receta-predefinida-albahaca"]').first();
      const menu = receta.locator("[data-menu-acciones]");
      await receta.getByRole("link", { name: "Empezar un cultivo" }).waitFor({ state: "visible" });
      await menu.locator("summary").first().click();
      await menu.locator("[data-descargar-receta]").waitFor({ state: "visible" });
      await menu.getByRole("button", { name: "Crear una receta a partir de esta" }).click();
      const copia = p.locator("#receta-propia-1");
      await copia.waitFor({ state: "visible" });
      expect(await p.locator("#albahaca [data-receta]").first().getAttribute("id")).toBe("receta-propia-1");
      await p.goto(`${e.url}/recetas`);
      expect(await abiertas(p).count()).toBe(0);
      await p.locator("[data-tus-recetas] a").click();
      await copia.locator("[data-menu-acciones] > summary").click();
      await copia.locator("[data-boton-confirmar] > summary").click();
      await p.getByRole("dialog").getByRole("button", { name: /Sí, borrar/ }).click();
      await expect.poll(() => p.locator("[data-tus-recetas]").count(), { timeout: 15_000 }).toBe(0);
    });
  });
});
