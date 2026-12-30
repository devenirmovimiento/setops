// Fases por época del año y fases fuera de la caja, en un navegador de verdad contra la web
// compilada: una receta con salidas por fecha y una fase de fuera se crea con el formulario
// sin JavaScript y se ve en /recetas; el asistente propone la fase que toca por la fecha y
// deja cambiarla; y un cultivo en una fase de fuera dice hasta cuándo en su página y en la de
// su caja. Con `SETOPS_CAPTURAS=<carpeta>` deja capturas para mirarlas. Si no hay Chromium
// instalado, se salta.

import { mkdirSync } from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import type { Browser, Page } from "playwright-core";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { faseQueToca } from "../../src/lib/grafo-receta";
import { crearCultivoConReceta, guardarReceta, type Receta } from "../../src/lib/recetas";
import { arrancarEntorno, type EntornoE2E } from "./entorno";
import { abrirNavegador } from "./navegador";

const navegador: Browser | null = await abrirNavegador(import.meta.url);
const CAPTURAS = process.env.SETOPS_CAPTURAS;
const ZONA = "Europe/Madrid";

let e: EntornoE2E;
let receta: Receta;
let enReposo = 0;

beforeAll(async () => {
  if (!navegador) return;
  if (CAPTURAS) mkdirSync(CAPTURAS, { recursive: true });
  e = await arrancarEntorno([{ nombre: "caja1" }, { nombre: "caja2" }], (db, estaciones) => {
    db.exec("UPDATE estaciones SET plazas = 8");
    const ahora = Math.floor(Date.now() / 1000);
    receta = guardarReceta(
      {
        nombre: "Dionaea con reposo",
        tipo: "planta",
        fases: [
          { nombre: "Crecimiento", clase: "crecimiento", perfil: "predefinido:lechuga", dias: null },
          { nombre: "Reposo", clase: "reposo", perfil: "predefinido:incubacion", dias: null, fuera: true },
        ],
        transiciones: [
          { desde: 0, a: 1, condicion: "fecha", fecha: { dia: 1, mes: 11 }, hito: null, max_vueltas: null, nombre: "" },
          { desde: 1, a: 0, condicion: "fecha", fecha: { dia: 1, mes: 3 }, hito: null, max_vueltas: null, nombre: "" },
        ],
      },
      null,
      db,
    );
    // Uno que empieza directamente en el reposo, sea la fecha que sea: el planificador lo saca de la caja.
    enReposo = crearCultivoConReceta(estaciones.caja1.id, { nombre: "Dionaea dormida", tipo: "planta", inicio: ahora }, receta.id, ZONA, ahora, db, 1).cultivo.id;
  }, { SETOPS_TZ: ZONA });
}, 600_000);

afterAll(async () => {
  await e?.parar();
  await navegador?.close();
});

async function abrir(ruta: string, javaScript = true): Promise<Page> {
  const contexto = await navegador!.newContext({ viewport: { width: 1280, height: 900 }, locale: "es-ES", javaScriptEnabled: javaScript });
  const p = await contexto.newPage();
  await p.goto(`${e.url}${ruta}`);
  if (javaScript) await p.waitForLoadState("networkidle");
  return p;
}

async function captura(p: Page, nombre: string): Promise<void> {
  if (CAPTURAS) await p.screenshot({ path: path.join(CAPTURAS, `${nombre}.png`), fullPage: true });
}

function consultar<T>(sql: string, ...params: (string | number)[]): T[] {
  const db = new DatabaseSync(e.base, { readOnly: true });
  try {
    return db.prepare(sql).all(...params) as T[];
  } finally {
    db.close();
  }
}

describe.skipIf(!navegador)("fases por época del año", () => {
  it("sin JavaScript: una receta con salidas por fecha y una fase fuera se crea con el formulario", { timeout: 90_000 }, async () => {
    const p = await abrir("/recetas?panel=nueva-receta", false);
    const formulario = p.locator("[data-nueva-receta] details").filter({ hasText: "Crearla con el formulario" }).last();
    await formulario.locator("summary").first().click();
    await formulario.locator('input[name="nombre"]').fill("Sarracenia de fuera");
    await formulario.locator('input[name="fase_nombre_0"]').fill("Verano");
    await formulario.locator('select[name="fase_perfil_0"]').selectOption("predefinido:lechuga");
    await formulario.locator('input[name="fase_nombre_1"]').fill("Invierno");
    await formulario.locator('select[name="fase_perfil_1"]').selectOption("predefinido:incubacion");
    await formulario.locator('input[name="fase_fuera_1"]').check();
    await formulario.locator("[data-transiciones-receta] summary").click();
    for (const [k, desde, a, dia, mes] of [
      [0, "0", "1", "29", "10"],
      [1, "1", "0", "29", "2"],
    ] as const) {
      await formulario.locator(`select[name="tr_${k}_desde"]`).selectOption(desde);
      await formulario.locator(`select[name="tr_${k}_a"]`).selectOption(a);
      await formulario.locator(`select[name="tr_${k}_condicion"]`).selectOption("fecha");
      await formulario.locator(`input[name="tr_${k}_fecha_dia"]`).fill(dia);
      await formulario.locator(`select[name="tr_${k}_fecha_mes"]`).selectOption(mes);
    }
    await captura(p, "formulario-receta-sin-js");
    await formulario.locator('button[type="submit"]').last().click();
    await expect
      .poll(() => consultar<{ n: number }>("SELECT COUNT(*) AS n FROM recetas WHERE nombre = 'Sarracenia de fuera'")[0].n, { timeout: 20_000 })
      .toBe(1);
    expect(
      consultar("SELECT t.desde, t.a, t.condicion, t.fecha_dia, t.fecha_mes FROM receta_transiciones t JOIN recetas r ON r.id = t.receta_id WHERE r.nombre = 'Sarracenia de fuera' ORDER BY t.desde"),
    ).toEqual([
      { desde: 0, a: 1, condicion: "fecha", fecha_dia: 29, fecha_mes: 10 },
      { desde: 1, a: 0, condicion: "fecha", fecha_dia: 29, fecha_mes: 2 },
    ]);
    expect(consultar("SELECT f.nombre, f.fuera FROM receta_fases f JOIN recetas r ON r.id = f.receta_id WHERE r.nombre = 'Sarracenia de fuera' ORDER BY f.orden")).toEqual([
      { nombre: "Verano", fuera: 0 },
      { nombre: "Invierno", fuera: 1 },
    ]);
    await p.context().close();
  });

  it("la receta se lee en /recetas: fechas, fase fuera, vista previa y mover el calendario", { timeout: 90_000 }, async () => {
    const p = await abrir("/recetas", false);
    const ficha = p.locator('[data-receta="Dionaea con reposo"]');
    await ficha.locator("[data-fases-de] summary").first().click();
    const texto = await ficha.innerText();
    expect(texto).toContain("hasta el 1 de noviembre");
    expect(texto).toContain("fuera de la caja");
    expect(texto).toMatch(/Vuelve a «Crecimiento» el 1 de marzo/);
    await ficha.locator("[data-previa-de] summary").click();
    expect(await ficha.locator("[data-vista-previa]").innerText()).toContain("fuera de la caja");
    await ficha.locator("[data-mover-calendario] summary").click();
    await captura(p, "receta-por-fecha");
    // Seis meses: el hemisferio sur. Es una propia: cambia en su sitio.
    await ficha.locator("[data-mover-calendario] button[type=submit]").click();
    await expect
      .poll(() => consultar<{ fecha_mes: number }>("SELECT fecha_mes FROM receta_transiciones WHERE receta_id = ? ORDER BY desde", Number(receta.id.split(":")[1])).map((f) => f.fecha_mes), {
        timeout: 20_000,
      })
      .toEqual([5, 9]);
    // Y de vuelta, para las pruebas que siguen.
    await p.goto(`${e.url}/recetas`);
    await ficha.locator("[data-mover-calendario] summary").click();
    await ficha.locator("[data-mover-calendario] button[type=submit]").click();
    await expect
      .poll(() => consultar<{ fecha_mes: number }>("SELECT fecha_mes FROM receta_transiciones WHERE receta_id = ? ORDER BY desde", Number(receta.id.split(":")[1])).map((f) => f.fecha_mes), {
        timeout: 20_000,
      })
      .toEqual([11, 3]);
    await p.context().close();
  });

  it("sin JavaScript: el asistente propone la fase que toca por la fecha y deja cambiarla", { timeout: 90_000 }, async () => {
    const hoy = new Date().toLocaleDateString("sv-SE", { timeZone: ZONA });
    const toca = faseQueToca(receta, Math.floor(Date.now() / 1000), ZONA);
    const otra = toca === 0 ? 1 : 0;
    const q = new URLSearchParams({ tipo: "planta", especie: "Dionaea muscipula", nombre: "Dionaea nueva", inicio: hoy, receta: receta.id, estacion: String(e.estaciones.caja2.id), marca_gastos: "1", paso: "resumen" });
    const p = await abrir(`/cultivos/nuevo?${q}`, false);
    await p.locator('[data-asistente="resumen"]').waitFor({ timeout: 15_000 });
    const arranque = p.locator("[data-fase-inicial]");
    expect(await arranque.getAttribute("data-fase-inicial")).toBe(receta.fases[toca].nombre);
    expect(await arranque.innerText()).toContain(`le toca «${receta.fases[toca].nombre}»`);
    expect(await p.locator('[data-resumen="fases"] li').first().innerText()).toContain(receta.fases[toca].nombre);
    await captura(p, "asistente-fase-propuesta");
    // Se cambia a la otra y el calendario del resumen empieza por ella.
    await arranque.locator("select").selectOption(String(otra));
    await arranque.locator("button[type=submit]").click();
    await p.waitForURL((u) => u.searchParams.get("fase") === String(otra));
    expect(await p.locator("[data-fase-inicial]").getAttribute("data-fase-inicial")).toBe(receta.fases[otra].nombre);
    expect(await p.locator('[data-resumen="fases"] li').first().innerText()).toContain(receta.fases[otra].nombre);
    await p.locator('[data-formulario="asistente-alta"] button[type=submit]').click();
    await expect.poll(() => consultar<{ n: number }>("SELECT COUNT(*) AS n FROM cultivos WHERE nombre = 'Dionaea nueva'")[0].n, { timeout: 20_000 }).toBe(1);
    const primera = consultar<{ fase: string; nodo: number }>(
      "SELECT p.fase, p.nodo FROM programaciones p JOIN cultivos c ON c.id = p.cultivo_id WHERE c.nombre = 'Dionaea nueva' ORDER BY p.cuando, p.id LIMIT 1",
    )[0];
    expect(primera).toEqual({ fase: receta.fases[otra].nombre, nodo: otra });
    await p.context().close();
  });

  it("un cultivo en la fase de fuera sigue en curso y dice hasta cuándo, en su página y en la de su caja", { timeout: 120_000 }, async () => {
    // El planificador lo saca de la caja en su primera vuelta.
    await expect
      .poll(() => consultar<{ fuera_desde: number | null }>("SELECT fuera_desde FROM cultivos WHERE id = ?", enReposo)[0].fuera_desde !== null, { timeout: 90_000, interval: 1000 })
      .toBe(true);
    expect(consultar("SELECT fin, manda FROM cultivos WHERE id = ?", enReposo)).toEqual([{ fin: null, manda: 0 }]);
    expect(consultar<{ n: number }>("SELECT COUNT(*) AS n FROM estancias WHERE cultivo_id = ? AND hasta IS NULL", enReposo)[0].n).toBe(0);
    expect(consultar<{ titulo: string }>("SELECT titulo FROM tareas WHERE cultivo_id = ?", enReposo).map((t) => t.titulo)).toEqual(["Sacar de la caja: empieza «Reposo»"]);

    for (const js of [true, false]) {
      const p = await abrir(`/cultivos/${enReposo}`, js);
      const texto = await p.locator("main").innerText();
      expect(texto).toContain("Reposo");
      expect(texto).toMatch(/fuera de la caja hasta el 1 de marzo/);
      if (js) await captura(p, "cultivo-fuera-de-la-caja");
      await p.context().close();
    }
    const caja = await abrir(`/estaciones/${e.estaciones.caja1.id}`);
    expect(await caja.locator("main").innerText()).toMatch(/fuera de la caja hasta el 1 de marzo/);
    await captura(caja, "caja-con-cultivo-fuera");
    await caja.context().close();
    const lista = await abrir("/cultivos", false);
    expect(await lista.locator("main").innerText()).toMatch(/fuera de la caja hasta el 1 de marzo/);
    await captura(lista, "lista-cultivos-fuera");
    await lista.context().close();
    const calendario = await abrir("/calendario?modo=mes&fecha=" + `${new Date().getFullYear() + 1}-03-01`.slice(0, 10));
    await captura(calendario, "calendario-vuelta-a-la-caja");
    await calendario.context().close();
  });
});
