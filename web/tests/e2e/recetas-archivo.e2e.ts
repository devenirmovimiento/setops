// Exportar e importar una receta como archivo JSON (src/lib/recetas-archivo.ts) en un
// navegador de verdad (Chromium de Playwright), contra la web compilada: «Descargar» da el
// archivo, «Importar una receta» lo sube y la receta importada se descarga igual; un archivo
// roto da un error claro y no guarda nada. Con JavaScript y sin él. Si no hay Chromium
// instalado, se salta.

import { DatabaseSync } from "node:sqlite";
import { type Browser, type Page } from "playwright-core";
import { abrirNavegador } from "./navegador";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { arrancarEntorno, type EntornoE2E } from "./entorno";

const navegador: Browser | null = await abrirNavegador(import.meta.url);

let e: EntornoE2E;

beforeAll(async () => {
  if (!navegador) return;
  e = await arrancarEntorno([{ nombre: "caja1" }]);
});

afterAll(async () => {
  await navegador?.close();
  await e?.parar();
});

function recetasPropias(): string[] {
  const db = new DatabaseSync(e.base, { readOnly: true });
  try {
    return (db.prepare("SELECT nombre FROM recetas ORDER BY id").all() as { nombre: string }[]).map((f) => f.nombre);
  } finally {
    db.close();
  }
}

async function importar(p: Page, contenido: string): Promise<string> {
  await p.goto(`${e.url}/recetas?panel=importar-receta`);
  await p.locator("#importar-receta-archivo").setInputFiles({
    name: "receta.json",
    mimeType: "application/json",
    buffer: Buffer.from(contenido),
  });
  await Promise.all([
    p.waitForLoadState("load"),
    p.locator('aside[data-panel="importar-receta"] button[type="submit"]').click(),
  ]);
  await expect.poll(() => p.locator('aside[data-panel="importar-receta"] [data-resultado]').count(), { timeout: 15_000 }).toBe(1);
  return (await p.locator('aside[data-panel="importar-receta"] [role="status"]').textContent()) ?? "";
}

describe.skipIf(!navegador)("exportar e importar recetas", () => {
  it("«Descargar» de cada receta lleva a su archivo JSON", async () => {
    const pagina = await (await e.pedir("/recetas")).text();
    expect(pagina).toContain('href="/recetas/predefinida-girgola-oleadas/receta.json"');
    const r = await e.pedir("/recetas/predefinida-girgola-oleadas/receta.json");
    expect(r.status).toBe(200);
    expect(r.headers.get("content-disposition")).toBe('attachment; filename="setops-receta-girgola-por-oleadas.json"');
    expect((await e.pedir("/recetas/propia-999/receta.json")).status).toBe(404);
  });

  it("con JavaScript: se importa la descargada como copia propia y se vuelve a descargar igual", { timeout: 60_000 }, async () => {
    const original = await (await e.pedir("/recetas/predefinida-girgola-oleadas/receta.json")).json();
    const contexto = await navegador!.newContext({ locale: "es-ES" });
    const p = await contexto.newPage();
    const texto = await importar(p, JSON.stringify(original));
    expect(texto).toContain("Receta importada como «Gírgola por oleadas (copia)»");
    expect(recetasPropias()).toEqual(["Gírgola por oleadas (copia)"]);
    await contexto.close();

    const pagina = await (await e.pedir("/recetas")).text();
    const ruta = /href="(\/recetas\/propia-\d+\/receta\.json)"/.exec(pagina)?.[1];
    expect(ruta).toBeDefined();
    const vuelta = await (await e.pedir(ruta!)).json();
    expect({ ...vuelta, nombre: original.nombre }).toEqual(original);
  });

  it("sin JavaScript: un archivo roto da un error claro y no guarda nada; uno bueno se importa", { timeout: 60_000 }, async () => {
    const antes = recetasPropias();
    const contexto = await navegador!.newContext({ locale: "es-ES", javaScriptEnabled: false });
    const p = await contexto.newPage();
    expect(await importar(p, '{"formato": "setops-receta", ')).toContain("No se ha importado nada. El archivo no es un JSON válido");
    expect(await importar(p, JSON.stringify({ formato: "setops-receta", version: 9 }))).toContain("otra versión del formato");
    expect(recetasPropias()).toEqual(antes);

    const original = await (await e.pedir("/recetas/predefinida-shiitake/receta.json")).json();
    expect(await importar(p, JSON.stringify({ ...original, nombre: "Mi shiitake" }))).toContain("Receta «Mi shiitake» importada.");
    expect(recetasPropias()).toEqual([...antes, "Mi shiitake"]);
    await contexto.close();
  });
});
