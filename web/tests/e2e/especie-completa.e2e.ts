// Compartir una especie completa e importarla (src/lib/especie-completa.ts) en un navegador de verdad
// (Chromium de Playwright), contra la web compilada: «Compartir» enseña lo que lleva y lo descarga;
// importarlo de nuevo no cambia nada; con cambios, enseña qué choca y guarda lo elegido; un archivo
// malo no guarda nada. Con JavaScript y sin él, y sin desbordes en el móvil. Si no hay Chromium
// instalado, se salta.

import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { type Browser, type Page } from "playwright-core";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { importarEspecieCompleta, type ArchivoEspecieCompleta } from "@/lib/especie-completa";
import { auditarHtml, describirFallos, esGrave } from "./auditoria";
import { arrancarEntorno, type EntornoE2E } from "./entorno";
import { abrirNavegador } from "./navegador";

const navegador: Browser | null = await abrirNavegador(import.meta.url);
const EJEMPLO = readFileSync(new URL("../../../especies/phalaenopsis-de-ejemplo.json", import.meta.url), "utf8");
const COMPARTIR = "/recetas?panel=compartir-especie&especie=propia-1";
const IMPORTAR = 'aside[data-panel="importar-especies"]';

let e: EntornoE2E;

beforeAll(async () => {
  if (!navegador) return;
  e = await arrancarEntorno([{ nombre: "caja1" }], (db) => void importarEspecieCompleta(EJEMPLO, {}, db));
});

afterAll(async () => {
  await navegador?.close();
  await e?.parar();
});

function nombres(tabla: "especies" | "recetas" | "perfiles"): string[] {
  const db = new DatabaseSync(e.base, { readOnly: true });
  try {
    return (db.prepare(`SELECT nombre FROM ${tabla} ORDER BY id`).all() as { nombre: string }[]).map((f) => f.nombre);
  } finally {
    db.close();
  }
}
const todo = () => [nombres("especies"), nombres("recetas"), nombres("perfiles")];

async function subir(p: Page, contenido: string): Promise<void> {
  await p.goto(`${e.url}/recetas?panel=importar-especies`);
  await p.locator("#importar-especies-archivo").setInputFiles({ name: "especie.json", mimeType: "application/json", buffer: Buffer.from(contenido) });
  await Promise.all([p.waitForLoadState("load"), p.locator(`${IMPORTAR} form[data-importar-especies] button[type="submit"]`).click()]);
  await expect.poll(() => p.locator(`${IMPORTAR} form[data-confirmar-especie], ${IMPORTAR} [data-resultado="mal"]`).count(), { timeout: 15_000 }).toBe(1);
}

/** Lo que se sale por la derecha del panel, en el móvil. */
const desborde = (p: Page) => p.locator("aside[data-panel]").evaluate((el) => el.lastElementChild!.scrollWidth - el.lastElementChild!.clientWidth);

describe.skipIf(!navegador)("compartir una especie completa", () => {
  it.each([true, false])("con JavaScript: %s", { timeout: 120_000 }, async (javaScriptEnabled) => {
    const contexto = await navegador!.newContext({ locale: "es-ES", javaScriptEnabled, acceptDownloads: true, viewport: { width: 390, height: 844 } });
    const p = await contexto.newPage();
    const antes = todo();
    const piezas = antes.flat().length;

    await p.goto(`${e.url}${COMPARTIR}`);
    const formulario = p.locator("form[data-compartir-especie]");
    expect(await formulario.textContent()).toContain("No van tus cajas");
    expect(await formulario.locator("[data-pieza]").count()).toBe(piezas);
    expect(await desborde(p)).toBeLessThanOrEqual(0);
    await formulario.locator("#compartir-fuentes").fill("Mi galería, con «otra» variedad");
    const [descarga] = await Promise.all([p.waitForEvent("download"), formulario.locator('button[type="submit"]').click()]);
    expect(descarga.suggestedFilename()).toBe("setops-especie-phalaenopsis-de-ejemplo.json");
    const archivo = JSON.parse(readFileSync(await descarga.path(), "utf8")) as ArchivoEspecieCompleta;
    // En la segunda vuelta la especie tiene además la receta importada en la primera.
    const original = JSON.parse(EJEMPLO) as ArchivoEspecieCompleta;
    expect({ ...archivo, recetas: archivo.recetas.slice(0, 1) }).toEqual({ ...original, fuentes: "Mi galería, con «otra» variedad" });

    // Tal cual, ya está todo: ni siquiera hay botón de importar.
    await subir(p, JSON.stringify(archivo));
    expect(await p.locator(`${IMPORTAR} [data-situacion="igual"]`).count()).toBe(piezas);
    expect(await p.locator(`${IMPORTAR} button[type="submit"]`).count()).toBe(0);

    // Uno malo dice qué consigna es y no guarda nada.
    const malo = structuredClone(archivo);
    malo.perfiles[0].consignas.temperatura.objetivo_c = 60;
    await subir(p, JSON.stringify(malo));
    expect(await p.locator(`${IMPORTAR} [data-resultado="mal"]`).textContent()).toMatch(/No se ha importado nada.*«Phalaenopsis: crecimiento».*[Tt]emperatura/);
    expect(todo()).toEqual(antes);

    // Con cambios, la especie choca y, con ella, sus recetas, que serían de otra. Al omitirla, solo entra la receta
    // cambiada, con otro nombre.
    const otro = structuredClone(archivo);
    otro.especie.cientifico = "Phalaenopsis amabilis";
    otro.recetas[0].descripcion = `Otra ${javaScriptEnabled}`;
    await subir(p, JSON.stringify(otro));
    expect(await p.locator(`${IMPORTAR} [data-fuentes]`).textContent()).toContain("Mi galería");
    expect(await p.locator(`${IMPORTAR} [data-situacion="choque"]`).count()).toBe(1 + antes[1].length);
    expect(await desborde(p)).toBeLessThanOrEqual(0);
    await p.locator(`${IMPORTAR} input[name="especie"][value="omitir"]`).check();
    await Promise.all([p.waitForLoadState("load"), p.locator(`${IMPORTAR} form[data-confirmar-especie] button[type="submit"]`).click()]);
    await expect.poll(() => p.locator("[data-aviso-temporal]").count(), { timeout: 15_000 }).toBe(1);
    expect(await p.locator("[data-aviso-temporal]").textContent()).toContain("guardado 1 receta");
    const copia = javaScriptEnabled ? "Phalaenopsis: un año (copia)" : "Phalaenopsis: un año (copia 2)";
    expect(todo()).toEqual([antes[0], [...antes[1], copia], antes[2]]);
    await contexto.close();
  });

  it("los dos paneles pasan la auditoría de accesibilidad", { timeout: 60_000 }, async () => {
    for (const ruta of [COMPARTIR, "/recetas?panel=importar-especies"]) {
      const graves = (await auditarHtml(await (await e.pedir(ruta)).text(), `${e.url}${ruta}`)).filter(esGrave);
      expect(describirFallos(graves)).toBe("");
    }
  });
});
