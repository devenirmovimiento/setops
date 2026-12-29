// Vistas (web/README.md, «Vistas») en un navegador de verdad **sin JavaScript** (Chromium de
// Playwright, `playwright-core`), contra la web compilada y una estación simulada: «Editar
// vista» va por la URL y cada casilla es un formulario, así que todo el recorrido funciona con
// formularios normales. Ocultar la explicación de una sección (vale para todas las estaciones),
// una pestaña y una entrada de la barra; crear una vista, cambiar de una a otra con el
// desplegable de la barra, «Todo» que no se edita y borrar la vista en uso. Y las secciones del
// resumen de un cultivo, cada una con su casilla (la ficha, aparte del resumen). Si no hay Chromium
// instalado (`npx playwright install chromium`), se salta.

import { type Browser, type BrowserContext, type Page } from "playwright-core";
import { abrirNavegador } from "./navegador";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { arrancarEntorno, type EntornoE2E } from "./entorno";
import { crearCultivo } from "../../src/lib/cultivos";

const navegador: Browser | null = await abrirNavegador(import.meta.url);

let e: EntornoE2E;
let contexto: BrowserContext;
let caja1 = 0;
let caja2 = 0;
let cultivo = 0;

beforeAll(async () => {
  if (!navegador) return;
  e = await arrancarEntorno([{ nombre: "caja1" }, { nombre: "caja2" }], (db, estaciones) => {
    cultivo = crearCultivo(estaciones.caja1.id, { nombre: "Gírgola de la vista", inicio: Math.floor(Date.now() / 1000) - 86_400 }, db).id;
  });
  caja1 = e.estaciones.caja1.id;
  caja2 = e.estaciones.caja2.id;
  contexto = await navegador.newContext({ viewport: { width: 1280, height: 900 }, locale: "es-ES", javaScriptEnabled: false });
});

afterAll(async () => {
  await contexto?.close();
  await navegador?.close();
  await e?.parar();
});

let pagina: Page;
async function ir(ruta: string): Promise<Page> {
  pagina ??= await contexto.newPage();
  await pagina.goto(`${e.url}${ruta}`);
  return pagina;
}

/** Pulsa la casilla de la vista con esa clave (un botón de un formulario: sin JavaScript, recarga). */
async function marcar(p: Page, clave: string): Promise<void> {
  await Promise.all([p.waitForLoadState("load"), p.locator(`[data-casilla-vista="${clave}"]`).first().click()]);
}

describe.skipIf(!navegador)("vistas sin JavaScript", () => {
  it("«Editar vista» está en el «⋯» de la cabecera y pone la página en modo edición con su franja", async () => {
    const p = await ir(`/estaciones/${caja1}/configuracion`);
    expect(await p.locator("[data-cabecera-seccion] [data-editar-vista]").textContent()).toBe("Editar vista");
    // Sin editar no hay casillas.
    expect(await p.locator("[data-casilla-vista]").count()).toBe(0);
    // El menú es un `popover` de HTML: se abre sin JavaScript.
    expect(await p.locator("[data-editar-vista]").isVisible()).toBe(false);
    await p.locator("[data-abre-menu-cabecera]").click();
    await Promise.all([p.waitForLoadState("load"), p.locator("[data-editar-vista]").click()]);
    expect(p.url()).toContain("editar-vista=1");
    expect(await p.locator('[data-franja-vista="editable"]').textContent()).toContain("«Por defecto»");
    expect(await p.locator('[data-casilla-vista="seccion:estacion/configuracion/plazas#explicacion"]').getAttribute("aria-pressed")).toBe("true");
  });

  it("ocultar la explicación de una sección: no se pinta, en esta estación y en las demás", async () => {
    const p = await ir(`/estaciones/${caja1}/configuracion?editar-vista=1`);
    await marcar(p, "seccion:estacion/configuracion/plazas#explicacion");
    expect(p.url()).toContain("editar-vista=1");
    // Al editar sigue, marcada como oculta, para poder volver a enseñarla.
    expect(await p.locator('[data-casilla-vista="seccion:estacion/configuracion/plazas#explicacion"]').getAttribute("aria-pressed")).toBe("false");
    expect(await p.locator('#plazas [data-vista-oculto="explicacion"]').count()).toBe(1);
    for (const caja of [caja1, caja2]) {
      await ir(`/estaciones/${caja}/configuracion`);
      expect(await pagina.locator("#plazas").count()).toBe(1);
      expect(await pagina.locator("#plazas").getByText("Cuántos cultivos caben").count(), `caja ${caja}`).toBe(0);
      // Los datos (el formulario) siguen.
      expect(await pagina.locator("#plazas form").count()).toBeGreaterThan(0);
    }
  });

  it("el resumen de un cultivo: la ficha y «Cómo va» se ocultan cada una con su casilla, y lo demás sigue", async () => {
    const todas = ["resumen", "estado", "tareas", "ficha", "caja"];
    const pintadas = async () => (await pagina.locator("main section[id]").evaluateAll((ss) => ss.map((s) => s.id))).filter((id) => todas.includes(id));
    const p = await ir(`/cultivos/${cultivo}?editar-vista=1`);
    expect(await pintadas()).toEqual(todas);
    for (const id of todas) expect(await p.locator(`[data-casilla-vista="seccion:cultivo/resumen/${id}"]`).count(), id).toBeGreaterThan(0);
    await marcar(p, "seccion:cultivo/resumen/ficha");
    await ir(`/cultivos/${cultivo}`);
    expect(await pintadas()).toEqual(["resumen", "estado", "tareas", "caja"]);
    expect(await pagina.locator("[data-linaje]").count()).toBe(0);
    await ir(`/cultivos/${cultivo}?editar-vista=1`);
    await marcar(pagina, "seccion:cultivo/resumen/estado");
    await ir(`/cultivos/${cultivo}`);
    expect(await pintadas()).toEqual(["resumen", "tareas", "caja"]);
    // De vuelta a como estaba: la ficha con su linaje, detrás de «Tareas».
    await ir(`/cultivos/${cultivo}?editar-vista=1`);
    await marcar(pagina, "seccion:cultivo/resumen/ficha");
    await marcar(pagina, "seccion:cultivo/resumen/estado");
    await ir(`/cultivos/${cultivo}`);
    expect(await pintadas()).toEqual(todas);
    expect(await pagina.locator("#ficha [data-linaje]").count()).toBe(1);
  });

  it("ocultar una pestaña y una entrada de la barra", async () => {
    const p = await ir(`/estaciones/${caja1}?editar-vista=1`);
    await marcar(p, "pestana:estacion/diagnostico");
    await marcar(p, "nav:actividad");
    await ir(`/estaciones/${caja2}`);
    expect(await pagina.locator('[data-pestanas] [data-pestana="diagnostico"]').count()).toBe(0);
    expect(await pagina.locator('[data-pestanas] [data-pestana="historico"]').count()).toBe(1);
    expect(await pagina.locator('nav[aria-label="Secciones"] [data-entrada="actividad"]').count()).toBe(0);
    expect(await pagina.locator('nav[aria-label="Secciones"] [data-entrada="tareas"]').count()).toBe(1);
    // La página de la pestaña oculta sigue abriéndose, con su pestaña marcada.
    await ir(`/estaciones/${caja2}/diagnostico`);
    expect(await pagina.locator('[data-pestanas] [data-pestana="diagnostico"] a').getAttribute("aria-current")).toBe("page");
  });

  it("ocultar una sección entera la quita de la página", async () => {
    const p = await ir(`/sistema/vistas?editar-vista=1`);
    await marcar(p, "seccion:sistema/vistas/crear");
    await ir("/sistema/vistas");
    expect(await pagina.locator("#crear").count()).toBe(0);
    // Y se vuelve a enseñar desde la lista de lo que oculta la vista.
    await ir(`/sistema/vistas?editar-vista=1`);
    await marcar(pagina, "seccion:sistema/vistas/crear");
    await ir("/sistema/vistas");
    expect(await pagina.locator("#crear").count()).toBe(1);
  });

  it("comparar cajas en Estaciones es una sección con su clave: se oculta y se vuelve a enseñar", async () => {
    const p = await ir("/estaciones");
    expect(await p.locator("#comparar [data-franjas-caja]").count()).toBe(2);
    await ir("/estaciones?editar-vista=1");
    await marcar(pagina, "seccion:estaciones/comparar");
    await ir("/estaciones");
    expect(await pagina.locator("#comparar").count()).toBe(0);
    // La lista de las estaciones sigue.
    expect(await pagina.locator('[data-estacion="caja1"]').count()).toBe(1);
    await ir("/estaciones?editar-vista=1");
    await marcar(pagina, "seccion:estaciones/comparar");
    await ir("/estaciones");
    expect(await pagina.locator("#comparar [data-franjas-caja]").count()).toBe(2);
  });

  it("crear una vista a partir de otra y cambiar entre vistas con el desplegable de la barra", async () => {
    const p = await ir("/sistema/vistas");
    await p.fill("#vista-nombre", "Mínima");
    await p.selectOption("#vista-desde", { label: "Por defecto" });
    await Promise.all([p.waitForLoadState("load"), p.locator("[data-crear-vista] button[type=submit]").click()]);
    // Se usa ya en este navegador, y copia lo que ocultaba «Por defecto».
    expect(await p.locator('[data-vista="Mínima"] [data-en-uso]').count()).toBe(1);
    expect(await p.locator('[data-selector-vista] select option:checked').textContent()).toBe("Mínima");
    await ir(`/estaciones/${caja1}`);
    expect(await pagina.locator('nav[aria-label="Secciones"] [data-entrada="actividad"]').count()).toBe(0);

    // Cambiar a «Todo» con el desplegable (un formulario GET con el botón «Usar»).
    await pagina.selectOption("[data-selector-vista] select", { label: "Todo" });
    await Promise.all([pagina.waitForLoadState("load"), pagina.locator("[data-selector-vista] button[type=submit]").click()]);
    expect(pagina.url()).toBe(`${e.url}/estaciones/${caja1}`);
    expect(await pagina.locator('nav[aria-label="Secciones"] [data-entrada="actividad"]').count()).toBe(1);
    expect(await pagina.locator('[data-pestanas] [data-pestana="diagnostico"]').count()).toBe(1);
  });

  it("«Todo» no se edita: ofrece editar «Por defecto» o crear una vista", async () => {
    const p = await ir(`/estaciones/${caja1}/configuracion?editar-vista=1`);
    expect(await p.locator('[data-franja-vista="todo"]').count()).toBe(1);
    expect(await p.locator("[data-casilla-vista]").count()).toBe(0);
    await Promise.all([p.waitForLoadState("load"), p.locator("[data-editar-defecto]").click()]);
    expect(p.url()).toContain(`/estaciones/${caja1}/configuracion?editar-vista=1`);
    expect(await p.locator('[data-franja-vista="editable"]').textContent()).toContain("«Por defecto»");
    expect(await p.locator('[data-selector-vista] select option:checked').textContent()).toBe("Por defecto");
  });

  it("borrar la vista en uso vuelve a «Por defecto»", async () => {
    await ir("/vistas/usar?id=todo&volver=/sistema/vistas");
    // Usar «Mínima» desde su tarjeta y borrarla (sin JavaScript, la confirmación es un <details>).
    const p = pagina;
    await Promise.all([p.waitForLoadState("load"), p.locator('[data-vista="Mínima"] [data-usar-vista]').click()]);
    expect(await p.locator('[data-vista="Mínima"] [data-en-uso]').count()).toBe(1);
    const tarjeta = p.locator('[data-vista="Mínima"]');
    await tarjeta.locator("summary", { hasText: "Borrar" }).click();
    await Promise.all([p.waitForLoadState("load"), tarjeta.locator("button[type=submit]", { hasText: "Sí, borrar" }).click()]);
    expect(await p.locator('[data-vista="Mínima"]').count()).toBe(0);
    expect(await p.locator('[data-vista="Por defecto"] [data-en-uso]').count()).toBe(1);
  });
});
