// Rango libre de /graficas (web/README.md, «Explorador de gráficas») en un navegador de verdad
// (Chromium de Playwright), contra la web compilada: con «24 h» marcado, poner dos fechas y
// pulsar «Ver» lleva al rango libre (`r=libre`) aunque no se marque «Entre dos fechas». Sin
// JavaScript lo decide el servidor con `r0`, `desde0` y `hasta0` y limpia la dirección con una
// redirección; con JavaScript, cambiar una fecha marca el radio. Si se cambia el radio a otro
// rango rápido, gana el radio. Si no hay Chromium instalado, se salta.

import { type Browser, type BrowserContext, type Page } from "playwright-core";
import { abrirNavegador } from "./navegador";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { arrancarEntorno, type EntornoE2E } from "./entorno";

const navegador: Browser | null = await abrirNavegador(import.meta.url);

let e: EntornoE2E;
const contextos: BrowserContext[] = [];

beforeAll(async () => {
  if (!navegador) return;
  e = await arrancarEntorno([{ nombre: "caja1" }]);
});

afterAll(async () => {
  for (const c of contextos) await c.close();
  await navegador?.close();
  await e?.parar();
});

async function pagina(javaScript: boolean): Promise<Page> {
  const contexto = await navegador!.newContext({ viewport: { width: 1280, height: 900 }, locale: "es-ES", javaScriptEnabled: javaScript });
  contextos.push(contexto);
  return contexto.newPage();
}

/** Abre «Configurar» con «24 h», pone las dos fechas y, si se pide, marca otro radio antes de «Ver». */
async function verConFechas(p: Page, opciones: { radio?: string } = {}): Promise<URL> {
  await p.goto(`${e.url}/graficas?r=24h&panel=configurar`);
  expect(await p.locator('input[name="r"][value="24h"]').isChecked()).toBe(true);
  await p.fill('input[name="desde"]', "2026-11-01");
  await p.fill('input[name="hasta"]', "2026-11-05");
  if (opciones.radio) await p.check(`input[name="r"][value="${opciones.radio}"]`);
  await Promise.all([p.waitForURL((u) => !u.searchParams.has("panel")), p.locator("[data-enviar-explorador] button[type=submit]").click()]);
  await p.waitForLoadState("load");
  return new URL(p.url());
}

for (const javaScript of [false, true]) {
  describe.skipIf(!navegador)(`rango libre de /graficas ${javaScript ? "con" : "sin"} JavaScript`, () => {
    it("con «24 h» marcado, dos fechas y «Ver» dan r=libre", async () => {
      const p = await pagina(javaScript);
      const url = await verConFechas(p);
      expect(url.searchParams.get("r")).toBe("libre");
      expect(url.searchParams.get("desde")).toBe("2026-11-01");
      expect(url.searchParams.get("hasta")).toBe("2026-11-05");
      // La dirección que queda es la limpia, sin los campos de partida del formulario.
      for (const c of ["r0", "desde0", "hasta0"]) expect(url.searchParams.has(c)).toBe(false);
      expect(await p.locator("[data-lo-que-se-ve]").textContent()).toContain("del 2026-11-01 al 2026-11-05");
    });

    it("si se cambia el radio a otro rango rápido, gana el radio", async () => {
      const p = await pagina(javaScript);
      const url = await verConFechas(p, { radio: "7d" });
      expect(url.searchParams.get("r")).toBe("7d");
    });
  });
}
