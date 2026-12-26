// Especies propias en un navegador de verdad (Chromium de Playwright), contra la web compilada:
// duplicar una de serie, editarla, crear una con sus fases, el error que no pierde lo escrito,
// importar, borrar con «Deshacer», y el asistente que filtra por tipo y crea «Otra» al vuelo.
// Si no hay Chromium instalado, se salta.

import { DatabaseSync } from "node:sqlite";
import { type Browser, type Page } from "playwright-core";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { ESPECIES } from "../../src/lib/especies";
import { abrirNavegador } from "./navegador";
import { arrancarEntorno, type EntornoE2E } from "./entorno";

const navegador: Browser | null = await abrirNavegador(import.meta.url);

let e: EntornoE2E;
let p: Page;

beforeAll(async () => {
  if (!navegador) return;
  e = await arrancarEntorno([{ nombre: "caja1" }]);
  p = await (await navegador.newContext({ locale: "es-ES" })).newPage();
});

afterAll(async () => {
  await navegador?.close();
  await e?.parar();
});

function vivas(): { nombre: string; tipo: string; fases: string | null }[] {
  const db = new DatabaseSync(e.base, { readOnly: true });
  try {
    return db
      .prepare(
        `SELECT e.nombre, e.tipo, (SELECT group_concat(nombre, ', ') FROM (SELECT nombre FROM especie_fases WHERE especie_id = e.id ORDER BY orden)) AS fases
           FROM especies e WHERE e.borrada_en IS NULL ORDER BY e.id`,
      )
      .all()
      .map((f) => ({ ...f })) as never;
  } finally {
    db.close();
  }
}
const nombres = () => vivas().map((v) => v.nombre);
const alta = () => p.locator('form[data-formulario-especie="alta"]');

describe.skipIf(!navegador)("especies propias", () => {
  it("duplicar una de serie abre su copia para editarla", { timeout: 60_000 }, async () => {
    await p.goto(`${e.url}/recetas#shiitake`);
    await p.locator('form[data-duplicar-especie="shiitake"] button').click();
    const formulario = p.locator('form[data-formulario-especie="1"]');
    await formulario.locator('input[name="nombre"]').waitFor({ state: "visible" });
    expect(await formulario.locator('input[name="nombre"]').inputValue()).toBe("Shiitake (copia)");
    expect(vivas()).toEqual([{ nombre: "Shiitake (copia)", tipo: "seta", fases: "Incubación, Primordios, Fructificación" }]);
    await formulario.locator('input[name="nombre"]').fill("Shiitake de roble");
    await formulario.locator('button[type="submit"]').click();
    await expect.poll(nombres, { timeout: 15_000 }).toEqual(["Shiitake de roble"]);
  });

  it("crear una con más fases que las filas de partida; un error no pierde lo escrito", { timeout: 60_000 }, async () => {
    await p.goto(`${e.url}/recetas?panel=nueva-especie`);
    await alta().locator('input[name="nombre"]').fill("Gírgola");
    await alta().locator('select[name="tipo"]').selectOption("planta");
    await alta().locator("[data-anadir-fase]").click();
    for (const [i, n] of ["Germinación", "Plantón", "Crecimiento", "Cosecha"].entries()) await alta().locator(`input[name="fase_${i}_nombre"]`).fill(n);
    await alta().locator('input[name="fase_0_dias_min"]').fill("5");
    await alta().locator('input[name="fase_0_dias_max"]').fill("10");
    await alta().locator('button[type="submit"]').click();
    await alta().locator('[data-resultado="mal"]').waitFor({ timeout: 15_000 });
    expect(await alta().locator('input[name="fase_3_nombre"]').inputValue()).toBe("Cosecha");
    expect(await alta().locator('select[name="tipo"]').inputValue()).toBe("planta");
    await alta().locator('input[name="nombre"]').fill("Hierbabuena");
    await alta().locator('button[type="submit"]').click();
    await expect.poll(vivas, { timeout: 15_000 }).toContainEqual({ nombre: "Hierbabuena", tipo: "planta", fases: "Germinación, Plantón, Crecimiento, Cosecha" });
  });

  it("importar lo descargado no duplica nada; con otros datos entra como copia", { timeout: 60_000 }, async () => {
    const archivo = await (await e.pedir("/especies/especies.json?especie=2")).json();
    const importar = async (contenido: unknown) => {
      await p.goto(`${e.url}/recetas?panel=importar-especies`);
      await p.locator("#importar-especies-archivo").setInputFiles({ name: "especies.json", mimeType: "application/json", buffer: Buffer.from(JSON.stringify(contenido)) });
      await p.locator('form[data-importar-especies] button[type="submit"]').click();
      await p.locator("form[data-importar-especies] [data-resultado]").waitFor({ timeout: 15_000 });
    };
    await importar(archivo);
    expect(nombres()).toEqual(["Shiitake de roble", "Hierbabuena"]);
    await importar({ ...archivo, especies: [{ ...archivo.especies[0], cientifico: "Mentha spicata" }] });
    expect(nombres()).toEqual(["Shiitake de roble", "Hierbabuena", "Hierbabuena (copia)"]);
  });

  it("borrar no pregunta y se deshace", { timeout: 60_000 }, async () => {
    await p.goto(`${e.url}/recetas#propia-3`);
    await p.locator("#propia-3").getByRole("button", { name: /Borrar/ }).click();
    await expect.poll(nombres, { timeout: 15_000 }).toEqual(["Shiitake de roble", "Hierbabuena"]);
    await p.locator("[data-aviso-temporal]").getByRole("button", { name: "Deshacer" }).click();
    await expect.poll(nombres, { timeout: 15_000 }).toHaveLength(3);
  });

  it("empezar un cultivo: las especies son las del tipo, y «Otra» se crea al empezar", { timeout: 60_000 }, async () => {
    await p.goto(`${e.url}/cultivos/nuevo?tipo=planta`);
    const opciones = await p.locator("[data-especie-opcion]").evaluateAll((l) => l.map((o) => o.getAttribute("data-especie-opcion")));
    expect(opciones).toEqual([...ESPECIES.filter((x) => x.tipo === "planta").map((x) => x.clave), "propia-2", "propia-3", "otra"]);
    await p.locator('[data-especie-opcion="otra"]').click();
    await p.locator("#especie-otra-asistente").fill("Menta");
    for (let i = 0; i < 4; i++) {
      const antes = p.url();
      await p.locator('main button[type="submit"]').filter({ hasText: /Siguiente|Ver el resumen/ }).first().click();
      await p.waitForURL((u) => u.href !== antes);
    }
    expect(await p.locator('[data-resumen="especie-nueva"]').textContent()).toContain("Menta");
    await p.locator('main button[type="submit"]').filter({ hasText: /Empezar/ }).click();
    await p.waitForURL(/\/cultivos\/\d+$/, { timeout: 15_000 });
    expect(vivas()).toContainEqual({ nombre: "Menta", tipo: "planta", fases: null });
  });
});
