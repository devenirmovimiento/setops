// La página «Perfiles» (/perfiles) en un navegador de verdad (Chromium de Playwright), contra la
// web compilada: lista predefinidos y propios con sus valores y dónde se usan; se crea un perfil
// desde cero (con descripción y noche), se edita por su id (también el nombre, sin crear otro),
// se duplica un predefinido (que no se puede editar) y se borra uno que no se usa, pero no uno
// en uso. Sin JavaScript y con él. «Guardar como perfil propio» de una estación sigue
// funcionando. Si no hay Chromium instalado, se salta.

import { DatabaseSync } from "node:sqlite";
import { type Browser, type Page } from "playwright-core";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { crearCultivo } from "@/lib/cultivos";
import { PERFILES_PREDEFINIDOS, guardarPerfil } from "@/lib/perfiles";
import { programar } from "@/lib/programaciones";
import { guardarReceta } from "@/lib/recetas";
import { abrirNavegador } from "./navegador";
import { arrancarEntorno, type EntornoE2E } from "./entorno";

const navegador: Browser | null = await abrirNavegador(import.meta.url);

let e: EntornoE2E;
let enUso = "";

beforeAll(async () => {
  if (!navegador) return;
  e = await arrancarEntorno([{ nombre: "caja1" }], (db, estaciones) => {
    // Un propio que usan una receta y un cultivo en curso: no se puede borrar.
    const { perfil } = guardarPerfil("Fructificación lenta", PERFILES_PREDEFINIDOS[2].consignas, db);
    enUso = perfil.id;
    guardarReceta(
      {
        nombre: "Shiitake lento",
        descripcion: "",
        fases: [
          { nombre: "Incubación", perfil: "predefinido:incubacion", dias: 30, tareas: [] },
          { nombre: "Fructificación", perfil: perfil.id, dias: null, tareas: [] },
        ],
      },
      null,
      db,
    );
    const ahora = Math.floor(Date.now() / 1000);
    const cultivo = crearCultivo(estaciones.caja1.id, { nombre: "Shiitake del patio", inicio: ahora }, db);
    programar(cultivo.id, { perfil: perfil.id, cuando: ahora + 7 * 86_400 }, ahora, db);
  });
});

afterAll(async () => {
  await navegador?.close();
  await e?.parar();
});

interface Fila {
  id: number;
  nombre: string;
  descripcion: string;
  hr_objetivo_pct: number;
  noche_activa: number;
  noche_t_objetivo_c: number | null;
}

function propios(): Fila[] {
  const db = new DatabaseSync(e.base, { readOnly: true });
  try {
    return db.prepare("SELECT id, nombre, descripcion, hr_objetivo_pct, noche_activa, noche_t_objetivo_c FROM perfiles ORDER BY id").all() as unknown as Fila[];
  } finally {
    db.close();
  }
}

/** Envía el formulario del panel y espera a la página siguiente (la lista, o el panel con el error). */
async function enviar(p: Page, panel: string): Promise<void> {
  await Promise.all([p.waitForLoadState("load"), p.locator(`aside[data-panel="${panel}"] form[data-formulario-perfil] button[type="submit"]`).click()]);
}

describe.skipIf(!navegador)("la página «Perfiles»", () => {
  it("lista los predefinidos y los propios con sus valores y dónde se usan", async () => {
    const r = await e.pedir("/perfiles");
    expect(r.status).toBe(200);
    const pagina = await r.text();
    for (const p of PERFILES_PREDEFINIDOS) expect(pagina).toContain(`data-perfil="${p.nombre}"`);
    expect(pagina).toContain('data-perfil="Fructificación lenta"');
    expect(pagina).toContain("HR 87 ± 4 % · CO₂ máx. 1000 ppm · 18 ± 2 °C");
    expect(pagina).toContain('data-uso-receta="Shiitake lento"');
    expect(pagina).toContain('data-uso-cultivo="Shiitake del patio"');
    // En uso: ni «Borrar» ni su confirmación; los predefinidos se duplican pero no se editan.
    expect(pagina).toContain("data-no-se-borra");
    expect(pagina).not.toContain('aria-label="Borrar el perfil «Fructificación lenta»"');
    expect(pagina).toContain(`data-duplicar-perfil="${PERFILES_PREDEFINIDOS[0].id}"`);
    expect(pagina).not.toMatch(/data-editar-perfil="(?!\d)/);
    // Está en las pestañas de Cultivos y enlazada desde el formulario de consignas.
    expect(pagina).toMatch(/<li data-pestana="perfiles"><a aria-current="page"/);
    const consignas = await (await e.pedir(`/inicio?panel=consignas-${e.estaciones.caja1.id}`)).text();
    expect(consignas).toMatch(/data-enlace-perfiles[^>]*>[\s\S]*?href="\/perfiles"/);
  });

  it("sin JavaScript: crea un perfil desde cero, lo edita por su id y lo borra; un error no pierde lo escrito", { timeout: 90_000 }, async () => {
    const contexto = await navegador!.newContext({ locale: "es-ES", javaScriptEnabled: false });
    const p = await contexto.newPage();
    await p.goto(`${e.url}/perfiles?panel=nuevo-perfil`);
    const panel = p.locator('aside[data-panel="nuevo-perfil"]');
    // Arranca con los valores de fábrica.
    expect(await panel.locator('input[name="humedad.objetivo_pct"]').inputValue()).toBe("90");

    // Con el nombre de un predefinido no se guarda, y lo escrito sigue ahí.
    await panel.locator('input[name="nombre"]').fill(PERFILES_PREDEFINIDOS[1].nombre);
    await panel.locator('textarea[name="descripcion"]').fill("Para el invierno");
    await enviar(p, "nuevo-perfil");
    expect(await p.locator('aside[data-panel="nuevo-perfil"] [data-resultado="mal"]').textContent()).toContain("es un perfil predefinido");
    expect(await p.locator('aside[data-panel="nuevo-perfil"] textarea[name="descripcion"]').inputValue()).toBe("Para el invierno");
    expect(propios().map((f) => f.nombre)).toEqual(["Fructificación lenta"]);

    const form = p.locator('aside[data-panel="nuevo-perfil"] form[data-formulario-perfil]');
    await form.locator('input[name="nombre"]').fill("Gírgola de invierno");
    await form.locator('input[name="humedad.objetivo_pct"]').fill("88,5");
    await form.locator("summary", { hasText: "Variante de noche" }).click();
    await form.locator('input[name="noche_activa"]').check();
    await form.locator('input[name="noche.temperatura.objetivo_c"]').fill("14");
    await enviar(p, "nuevo-perfil");
    expect(new URL(p.url()).pathname).toBe("/perfiles");
    const creado = propios().find((f) => f.nombre === "Gírgola de invierno")!;
    expect(creado).toMatchObject({ descripcion: "Para el invierno", hr_objetivo_pct: 88.5, noche_activa: 1, noche_t_objetivo_c: 14 });
    expect(await p.locator(`[data-perfil="Gírgola de invierno"]`).textContent()).toContain("Con noche");

    // Editar por id: otro nombre, el mismo perfil.
    await p.goto(`${e.url}/perfiles?panel=editar-perfil&perfil=${creado.id}`);
    const editar = p.locator('aside[data-panel="editar-perfil"] form[data-formulario-perfil]');
    expect(await editar.locator('input[name="nombre"]').inputValue()).toBe("Gírgola de invierno");
    await editar.locator('input[name="nombre"]').fill("Gírgola fría");
    await editar.locator('input[name="co2.maximo_ppm"]').fill("1100");
    await enviar(p, "editar-perfil");
    const tras = propios();
    expect(tras.map((f) => [f.id, f.nombre])).toEqual([
      [tras[0].id, "Fructificación lenta"],
      [creado.id, "Gírgola fría"],
    ]);

    // Borrar (sin JavaScript, el desplegable con «Sí, borrar»).
    const ficha = p.locator('[data-perfil="Gírgola fría"]');
    await ficha.locator("summary", { hasText: "Borrar…" }).click();
    await Promise.all([p.waitForLoadState("load"), ficha.locator("button", { hasText: "Sí, borrar" }).click()]);
    expect(propios().map((f) => f.nombre)).toEqual(["Fructificación lenta"]);
    await contexto.close();
  });

  it("con JavaScript: duplica un predefinido como propio; un predefinido no se edita", { timeout: 60_000 }, async () => {
    const contexto = await navegador!.newContext({ locale: "es-ES" });
    const p = await contexto.newPage();
    const melena = PERFILES_PREDEFINIDOS.find((x) => x.id === "predefinido:melena")!;
    await p.goto(`${e.url}/perfiles`);
    await p.locator(`[data-duplicar-perfil="${melena.id}"]`).click();
    const form = p.locator('aside[data-panel="nuevo-perfil"] form[data-formulario-perfil]');
    await expect.poll(() => form.count(), { timeout: 15_000 }).toBe(1);
    expect(await form.locator('input[name="nombre"]').inputValue()).toBe(`${melena.nombre} (copia)`);
    expect(await form.locator('input[name="humedad.objetivo_pct"]').inputValue()).toBe("92");
    await form.locator('button[type="submit"]').click();
    await expect.poll(() => propios().length, { timeout: 15_000 }).toBe(2);
    const copia = propios()[1];
    expect(copia.nombre).toBe(`${melena.nombre} (copia)`);
    expect(copia.hr_objetivo_pct).toBe(92);
    expect(copia.descripcion).toBe(melena.descripcion);
    await expect.poll(() => p.locator(`[data-perfil="${copia.nombre}"]`).count(), { timeout: 15_000 }).toBe(1);

    // Un predefinido no tiene «Editar», y pedir su edición por la URL no da formulario.
    const pagina = await (await e.pedir("/perfiles?panel=editar-perfil&perfil=predefinido:melena")).text();
    expect(pagina).toContain("los predefinidos no se cambian");
    expect(pagina).not.toContain("data-formulario-perfil");
    await contexto.close();
  });

  it("«Guardar como perfil propio» de una estación sigue guardando por nombre", { timeout: 60_000 }, async () => {
    const contexto = await navegador!.newContext({ locale: "es-ES", javaScriptEnabled: false });
    const p = await contexto.newPage();
    await p.goto(`${e.url}/inicio?panel=consignas-${e.estaciones.caja1.id}`);
    await p.locator("[data-perfiles-propios] > summary").first().click();
    const form = p.locator('form[data-formulario="perfil"]').first();
    await form.locator('input[name="nombre_perfil"]').fill("Desde la caja");
    await Promise.all([p.waitForLoadState("load"), form.locator('button[type="submit"]').click()]);
    await expect.poll(() => propios().some((f) => f.nombre === "Desde la caja"), { timeout: 15_000 }).toBe(true);
    expect(propios().find((f) => f.nombre === "Desde la caja")!.descripcion).toBe("");
    expect(propios().find((f) => f.id === Number(enUso.split(":")[1]))?.nombre).toBe("Fructificación lenta");
    await contexto.close();
  });
});
