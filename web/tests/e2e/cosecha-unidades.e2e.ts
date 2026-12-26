// Cosechas de una planta en un navegador de verdad: se anota en manojos sin pesar, el rendimiento
// lo dice sin eficiencia biológica, y el alta ofrece los orígenes y las plantas de cada tipo.

import type { Browser, Page } from "playwright-core";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { anotar, crearCultivo } from "../../src/lib/cultivos";
import { arrancarEntorno, type EntornoE2E } from "./entorno";
import { abrirNavegador } from "./navegador";

const navegador: Browser | null = await abrirNavegador(import.meta.url);

let e: EntornoE2E;
let albahaca = 0;
let girgola = 0;

beforeAll(async () => {
  if (!navegador) return;
  e = await arrancarEntorno([{ nombre: "caja1" }], (db, estaciones) => {
    const inicio = Math.floor(Date.now() / 1000) - 20 * 86_400;
    girgola = crearCultivo(estaciones.caja1.id, { nombre: "Gírgola", sustrato_g: 2000, inicio }, db).id;
    anotar(girgola, { tipo: "cosecha", peso_g: 400, ts: inicio + 15 * 86_400 }, db);
    albahaca = crearCultivo(estaciones.caja1.id, { nombre: "Albahaca", tipo: "planta", ejemplares: 6, inicio }, db).id;
    anotar(albahaca, { tipo: "cosecha", peso_g: 90, cantidad: 12, unidad: "unidades", ts: inicio + 10 * 86_400 }, db);
  });
});

afterAll(async () => {
  await navegador?.close();
  await e?.parar();
});

async function abrir(ruta: string, ancho = 1280): Promise<Page> {
  const p = await navegador!.newPage({ viewport: { width: ancho, height: 900 }, locale: "es-ES" });
  await p.goto(`${e.url}${ruta}`);
  await p.waitForLoadState("networkidle");
  return p;
}

describe.skipIf(!navegador)("cosechas contadas", () => {
  it("en las acciones rápidas, una planta se cosecha en manojos sin pesar; una seta pide el peso", async () => {
    const p = await abrir(`/rapido?accion=cosecha&cultivo=${albahaca}`, 390);
    const form = p.locator('form:has(input[name="cantidad"])');
    await form.locator('input[name="cantidad"]').fill("3");
    await form.locator('select[name="unidad"]').selectOption("manojos");
    await form.locator('button[type="submit"]').first().click();
    await expect.poll(() => p.locator("[data-hecho-rapido]").textContent()).toContain("Cosecha apuntada en Albahaca.");
    await p.goto(`${e.url}/rapido?accion=cosecha&cultivo=${girgola}`);
    expect(await p.locator('input[name="cantidad"]').count()).toBe(0);
    expect(await p.locator('input[name="peso_g"][required]').count()).toBe(1);
    await p.close();
  });

  it("la ficha suma cada unidad por su lado y por planta, y la eficiencia solo sale en la seta", async () => {
    const p = await abrir(`/cultivos/${albahaca}/rendimiento`);
    const texto = await p.locator("main").innerText();
    expect(texto).toContain("90 g, 12 unidades y 3 manojos");
    expect(texto).toContain("15 g, 2 unidades y 0,5 manojos");
    expect(texto).not.toMatch(/eficiencia/i);
    await p.goto(`${e.url}/cultivos/${girgola}/rendimiento`);
    expect(await p.locator("main").innerText()).toMatch(/eficiencia/i);
    await p.close();
  });

  it("al editar, cambiar el tipo cambia los orígenes que se ofrecen y si se preguntan las plantas", async () => {
    const p = await abrir(`/cultivos/${albahaca}/ajustes`);
    await p.locator("summary", { hasText: "Editar los datos del cultivo" }).click();
    expect(await p.locator('input[name="ejemplares"]').inputValue()).toBe("6");
    await p.locator('input[name="origen_tipo"][value="cultivo"]').check();
    const relaciones = () => p.locator('select[name="origen_relacion"] option').evaluateAll((os) => os.map((o) => (o as HTMLOptionElement).value));
    expect(await relaciones()).toEqual(["semilla", "esqueje", "trasplante", "division"]);
    await p.locator('select[name="tipo"]').selectOption("seta");
    expect(await relaciones()).toEqual(["inoculo", "division"]);
    expect(await p.locator('input[name="ejemplares"]').count()).toBe(0);
    await p.close();
  });
});
