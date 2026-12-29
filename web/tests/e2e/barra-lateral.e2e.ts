// La barra lateral con lo de una instalación corriente (cuatro cajas y cuatro cultivos de nombre
// largo): las estaciones se ven sin desplazarla, el nombre entero de un cultivo está en el `title` y
// en el texto, la vista se cambia desde el pie (también sin JavaScript) y el orden propio se
// conserva. Si no hay Chromium instalado (`npx playwright install chromium`), se salta.

import type { Browser, Page } from "playwright-core";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { crearCultivo } from "../../src/lib/cultivos";
import { crearVista, ponerOculto } from "../../src/lib/vistas";
import { abrirNavegador } from "./navegador";
import { arrancarEntorno, type EntornoE2E } from "./entorno";

const navegador: Browser | null = await abrirNavegador(import.meta.url);

const CAJAS = ["caja1", "caja2", "caja3", "caja4"];
const NOMBRE_LARGO = "Rabanito de demostración, dos bandejas";
/** 900 px menos los 40 de la leyenda fija de la demo, que aquí no sale. */
const ESCRITORIO = { width: 1440, height: 860 };

let e: EntornoE2E;

beforeAll(async () => {
  if (!navegador) return;
  e = await arrancarEntorno(
    CAJAS.map((nombre) => ({ nombre })),
    (db, estaciones) => {
      const inicio = Math.floor(Date.now() / 1000) - 86_400;
      for (const caja of CAJAS) crearCultivo(estaciones[caja].id, { nombre: caja === "caja1" ? NOMBRE_LARGO : `Gírgola por oleadas de la ${caja}`, inicio }, db);
      ponerOculto(crearVista("Mínima", null, db).id, "nav:informes", true, db);
    },
  );
});

afterAll(async () => {
  await navegador?.close();
  await e?.parar();
});

async function conPagina(opciones: Parameters<Browser["newContext"]>[0], hacer: (p: Page) => Promise<void>): Promise<void> {
  const contexto = await navegador!.newContext({ locale: "es-ES", ...opciones });
  try {
    await hacer(await contexto.newPage());
  } finally {
    await contexto.close();
  }
}

describe.skipIf(!navegador)("la barra lateral", () => {
  it("a 1440×900 las cuatro estaciones se ven sin desplazarla, y cada cultivo ocupa una línea con su nombre entero en el `title`", async () => {
    await conPagina({ viewport: ESCRITORIO }, async (p) => {
      await p.goto(`${e.url}/tareas`);
      const cajas = p.locator('[data-barra-lateral] [data-entrada^="estacion-"]');
      expect(await cajas.count()).toBe(4);
      for (const caja of await cajas.all()) {
        const r = (await caja.boundingBox())!;
        expect(r.y + r.height).toBeLessThanOrEqual(ESCRITORIO.height);
      }
      const cultivo = p.getByRole("link", { name: NOMBRE_LARGO, exact: true }).and(p.locator('[data-entrada^="cultivo-"]'));
      expect(await cultivo.getAttribute("title")).toBe(NOMBRE_LARGO);
      const alto = (await p.locator('[data-entrada="cultivos"]').boundingBox())!.height;
      expect((await cultivo.boundingBox())!.height).toBeLessThanOrEqual(alto + 3);
      // Cortado de verdad, y sin ensanchar la barra.
      expect(await cultivo.locator("[data-texto-nav]").evaluate((x) => x.scrollWidth > x.clientWidth)).toBe(true);
      expect(await p.locator("[data-barra-lateral]").evaluate((x) => x.scrollWidth <= x.clientWidth)).toBe(true);
    });
  });

  for (const javaScriptEnabled of [true, false]) {
    for (const [nombre, viewport] of [["escritorio", ESCRITORIO], ["móvil, tras «Más»", { width: 390, height: 844 }]] as const) {
      it(`la vista se cambia desde el pie (${nombre}, ${javaScriptEnabled ? "con" : "sin"} JavaScript)`, async () => {
        await conPagina({ viewport, javaScriptEnabled }, async (p) => {
          await p.goto(`${e.url}/tareas`);
          expect(await p.locator('[data-entrada="informes"]').count()).toBe(1);
          if (viewport.width < 500) {
            expect(await p.locator("[data-selector-vista]").isVisible()).toBe(false);
            await p.locator('label[for="menu-abierto"]').click();
          }
          // Con JavaScript cambia al elegir, y el botón «Usar» se va en cuanto la página está lista.
          if (javaScriptEnabled) await p.locator("[data-selector-vista] button[type=submit]").waitFor({ state: "detached" });
          await p.selectOption("[data-selector-vista] select", { label: "Mínima" });
          if (!javaScriptEnabled) await p.locator("[data-selector-vista] button[type=submit]").click();
          // La página se vuelve a cargar: más del segundo que espera `poll` de fábrica con la máquina cargada.
          await expect.poll(() => p.locator('[data-entrada="informes"]').count(), { timeout: 15_000 }).toBe(0);
          expect(p.url()).toBe(`${e.url}/tareas`);
        });
      });
    }
  }

  it("el orden propio guardado se conserva", async () => {
    await conPagina({ viewport: ESCRITORIO }, async (p) => {
      const orden = "estaciones:reglas,estacion-4,estacion-1|dia:tareas,panel";
      await p.context().addCookies([{ name: "setops_orden_nav", value: encodeURIComponent(orden), url: e.url }]);
      await p.goto(`${e.url}/tareas`);
      const grupos = await p.locator("[data-barra-lateral] [data-grupo-nav]").evaluateAll((gs) => gs.map((g) => g.getAttribute("data-grupo-nav")));
      expect(grupos.slice(0, 2)).toEqual(["estaciones", "dia"]);
      const suyas = await p.locator('[data-grupo-nav="estaciones"] [data-entrada]').evaluateAll((as) => as.map((a) => a.getAttribute("data-entrada")));
      expect(suyas.indexOf("reglas")).toBeLessThan(suyas.indexOf("estacion-4"));
      expect(suyas.indexOf("estacion-4")).toBeLessThan(suyas.indexOf("estacion-1"));
    });
  });
});
