// El asistente para empezar un cultivo (/cultivos/nuevo) en un navegador de verdad, a 390 px: un
// cultivo de cada tipo de principio a fin, con su «Con qué», y unos microgreens con su receta de
// serie, sin que ningún paso desborde, y el aviso de lo que la receta pide y la caja no lleva
// (la luz, por el horario del perfil de cada fase o, sin él, por su clase).
// Si no hay Chromium instalado, se salta.

import { DatabaseSync } from "node:sqlite";
import type { Browser, Page } from "playwright-core";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { guardarEspecie } from "../../src/lib/especies-propias";
import { buscarPerfil, guardarPerfil } from "../../src/lib/perfiles";
import { guardarReceta } from "../../src/lib/recetas";
import type { TipoCultivo } from "../../src/lib/tipo-cultivo";
import { arrancarEntorno, type EntornoE2E } from "./entorno";
import { abrirNavegador } from "./navegador";

const navegador: Browser | null = await abrirNavegador(import.meta.url);

let e: EntornoE2E;
let p: Page;

beforeAll(async () => {
  if (!navegador) return;
  e = await arrancarEntorno([{ nombre: "caja1", conCalentador: false }], (db) => {
    db.exec("UPDATE estaciones SET plazas = 8");
    const hierbabuena = guardarEspecie({ nombre: "Hierbabuena", tipo: "planta" }, null, db);
    guardarReceta(
      {
        nombre: "Hierbabuena en caja",
        especie: hierbabuena.clave,
        fases: [
          { nombre: "Germinación", perfil: "predefinido:incubacion", dias: 7 },
          { nombre: "Vegetativo", perfil: "predefinido:girgola", dias: 30 },
          { nombre: "Cortes", perfil: "predefinido:girgola", dias: null },
        ],
      },
      null,
      db,
    );
    // Dos recetas cuyos perfiles llevan horario de luz: manda sobre la clase de la fase.
    const { consignas } = buscarPerfil("predefinido:girgola", db)!;
    const conLuz = guardarPerfil("Con 12 h de luz", consignas, db, null, { encender_min: 8 * 60, apagar_min: 20 * 60 }).perfil.id;
    const aOscuras = guardarPerfil("A oscuras", consignas, db, null, "apagada").perfil.id;
    const fases = (perfiles: [string, string][]) => perfiles.map(([nombre, perfil], i) => ({ nombre, perfil, dias: i < perfiles.length - 1 ? 10 : null }));
    guardarReceta({ nombre: "Setas con luz", tipo: "seta", fases: fases([["Incubación", aOscuras], ["Fructificación", conLuz]]) }, null, db);
    guardarReceta({ nombre: "Endivia a oscuras", tipo: "planta", fases: fases([["Vegetativo", aOscuras], ["Producción", aOscuras]]) }, null, db);
  });
  p = await (await navegador.newContext({ locale: "es-ES", viewport: { width: 390, height: 844 } })).newPage();
});

afterAll(async () => {
  await navegador?.close();
  await e?.parar();
});

const paso = () => p.locator("[data-asistente]").getAttribute("data-asistente");

/** Comprueba que el paso cabe a 390 px y pasa al siguiente. */
async function siguiente(esperado: string): Promise<void> {
  expect(await p.evaluate(() => document.documentElement.scrollWidth), `ancho del paso «${await paso()}»`).toBeLessThanOrEqual(390);
  await p.locator("[data-siguiente]").click();
  await p.locator(`[data-asistente="${esperado}"]`).waitFor({ timeout: 15_000 });
}

/** Va del tipo a «Con qué» con esa especie, y deja en «Con qué». */
async function hastaConQue(tipo: TipoCultivo, especie: { clave: string } | { otra: string }): Promise<void> {
  await p.goto(`${e.url}/cultivos/nuevo`);
  expect(await paso()).toBe("tipo");
  await p.locator(`[data-tipo-opcion="${tipo}"]`).click();
  await siguiente("que");
  await p.locator(`[data-especie-opcion="${"clave" in especie ? especie.clave : "otra"}"]`).click();
  if ("otra" in especie) await p.locator("#especie-otra-asistente").fill(especie.otra);
  await siguiente("como");
  await siguiente("donde");
  await siguiente("con-que");
}

/** Del «Con qué» relleno al cultivo creado: su fila en la base. */
async function empezar(): Promise<Record<string, unknown>> {
  await siguiente("resumen");
  expect(await p.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  await p.locator('form[data-formulario="asistente-alta"] button[type="submit"]').click();
  await p.waitForURL(/\/cultivos\/\d+$/, { timeout: 15_000 });
  const db = new DatabaseSync(e.base, { readOnly: true });
  try {
    return { ...db.prepare("SELECT * FROM cultivos WHERE id = ?").get(Number(p.url().split("/").pop())) } as Record<string, unknown>;
  } finally {
    db.close();
  }
}

describe.skipIf(!navegador)("un cultivo de cada tipo con el asistente", () => {
  it("setas: sustrato con su peso y el lote de inóculo; avisa de que no hay calentador", { timeout: 60_000 }, async () => {
    await hastaConQue("seta", { clave: "girgola" });
    await p.locator("#sustrato-asistente").fill("Paja");
    await p.locator("#sustrato_g-asistente").fill("2000");
    expect(await p.locator("#ejemplares-asistente").count()).toBe(0);
    await p.locator('input[name="origen_tipo"][value="lote"]').check();
    // Un lote de setas es siempre inóculo: no se pregunta qué es.
    expect(await p.locator("#origen-relacion-asistente").isVisible()).toBe(false);
    await p.locator("#lote-referencia-asistente").fill("PO-2211");
    expect(await empezar()).toMatchObject({ tipo: "seta", receta: "Gírgola", sustrato_g: 2000, lote_referencia: "PO-2211", origen_relacion: null });
  });

  it("planta: su receta, y el aviso de que la caja no calienta ni da luz sin impedir elegirla", { timeout: 60_000 }, async () => {
    await p.goto(`${e.url}/cultivos/nuevo?tipo=planta&especie=Hierbabuena&nombre=A&paso=donde`);
    // La web tarda un sondeo en saber qué lleva la caja.
    await expect
      .poll(async () => (await p.reload(), p.locator("[data-faltas-caja]").first().getAttribute("data-faltas-caja", { timeout: 1000 }).catch(() => null)), { timeout: 20_000 })
      .toBe("calentador luz");
    expect(await p.locator('[data-falta="luz"]').innerText()).toContain("«Vegetativo» y «Cortes»");
    await hastaConQue("planta", { clave: "propia-1" });
    expect(await p.locator("#sustrato_g-asistente").count()).toBe(0);
    await p.locator("#ejemplares-asistente").fill("6");
    await p.locator('input[name="origen_tipo"][value="lote"]').check();
    await p.locator("#origen-relacion-asistente").selectOption("esqueje");
    await p.locator("#lote-proveedor-asistente").fill("Vivero del Valle");
    expect(await empezar()).toMatchObject({ tipo: "planta", receta: "Hierbabuena en caja", ejemplares: 6, origen_relacion: "esqueje", lote_proveedor: "Vivero del Valle" });
  });

  it("la luz se avisa por el horario del perfil: en setas, solo en la fase con horas de luz; a oscuras, nada", { timeout: 60_000 }, async () => {
    const donde = async (tipo: TipoCultivo, receta: string) => {
      const db = new DatabaseSync(e.base, { readOnly: true });
      const { id } = db.prepare("SELECT id FROM recetas WHERE nombre = ?").get(receta) as { id: number };
      db.close();
      const q = new URLSearchParams({ tipo, especie: "Otra cosa", nombre: "A", receta: `propia:${id}`, paso: "donde" });
      await p.goto(`${e.url}/cultivos/nuevo?${q}`);
      // La web tarda un sondeo en saber qué lleva la caja: el calentador, que tampoco está, dice que ya lo sabe.
      await expect
        .poll(async () => (await p.reload(), p.locator('[data-falta="calentador"]').count()), { timeout: 20_000 })
        .toBeGreaterThan(0);
      expect(await paso()).toBe("donde");
      return p.locator('[data-falta="luz"]').allInnerTexts();
    };
    const [aviso, ...mas] = await donde("seta", "Setas con luz");
    expect(mas).toEqual([]);
    expect(aviso).toContain("luz en «Fructificación» y esta caja");
    expect(await donde("planta", "Endivia a oscuras")).toEqual([]);
  });

  it("brotes: la semilla por bandeja y las bandejas", { timeout: 60_000 }, async () => {
    await hastaConQue("brotes", { otra: "Rabanito" });
    await p.locator("#semilla_g-asistente").fill("12,5");
    await p.locator("#ejemplares-asistente").fill("4");
    const fila = await empezar();
    expect(fila).toMatchObject({ tipo: "brotes", especie: "Rabanito", semilla_g: 12.5, ejemplares: 4 });
    await p.goto(`${e.url}/cultivos/${fila.id}/informe`);
    expect(await p.locator("[data-informe-semilla]").innerText()).toContain("12,5");
    expect(await p.locator("main").innerText()).not.toMatch(/sustrato|oleada|inóculo|eficiencia/i);
  });

  it("microgreens de serie: con su receta puesta, sus fases y sus tareas", { timeout: 60_000 }, async () => {
    await p.goto(`${e.url}/cultivos/nuevo`);
    await p.locator('[data-tipo-opcion="brotes"]').click();
    await siguiente("que");
    await p.locator('[data-especie-opcion="microgreens"]').click();
    await siguiente("como");
    expect(await p.locator('input[name="receta"]:checked').getAttribute("value")).toBe("predefinida:microgreens");
    await siguiente("donde");
    await siguiente("con-que");
    await p.locator("#semilla_g-asistente").fill("10");
    const fila = await empezar();
    expect(fila).toMatchObject({ tipo: "brotes", especie: "Microgreens", receta: "Microgreens en bandeja", semilla_g: 10 });
    const db = new DatabaseSync(e.base, { readOnly: true });
    try {
      const tareas = db.prepare("SELECT titulo FROM tareas WHERE cultivo_id = ? AND borrada_en IS NULL").all(Number(fila.id)).map((t) => t.titulo);
      expect(tareas).toContain("Sembrar tupido, humedecer, tapar y poner peso encima");
    } finally {
      db.close();
    }
  });

  it("propagación: la planta madre de la web y los esquejes", { timeout: 60_000 }, async () => {
    await hastaConQue("propagacion", { otra: "Hierbabuena de esqueje" });
    await p.locator("#ejemplares-asistente").fill("24");
    await p.locator('input[name="origen_tipo"][value="cultivo"]').check();
    const madre = await p.locator("#origen-cultivo-asistente option", { hasText: "Hierbabuena" }).first().getAttribute("value");
    await p.locator("#origen-cultivo-asistente").selectOption(madre!);
    expect(await empezar()).toMatchObject({ tipo: "propagacion", ejemplares: 24, origen_relacion: "esqueje", origen_cultivo_id: Number(madre) });
  });
});
