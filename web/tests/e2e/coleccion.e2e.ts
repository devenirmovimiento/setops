// Un cultivo de colección (una planta que se mantiene años, sin cosecha ni final) en un
// navegador de verdad, contra la web compilada: se empieza con el asistente y una receta sin
// fecha de fin; ninguna de sus pantallas habla de cosechas, tandas ni rendimiento; dividir la
// planta crea otra que sale en su linaje; y uno de dos años se ve en la línea de vida, el
// calendario y las gráficas. Con `SETOPS_CAPTURAS=<carpeta>` deja capturas para mirarlas.
// Si no hay Chromium instalado, se salta.

import { mkdirSync } from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import type { Browser, Page } from "playwright-core";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { anotar, crearCultivo } from "../../src/lib/cultivos";
import { enlaceAGraficas } from "../../src/lib/explorador";
import { notaDeHecho } from "../../src/lib/hechos-planta";
import { crearCultivoConReceta, guardarReceta } from "../../src/lib/recetas";
import { arrancarEntorno, type EntornoE2E } from "./entorno";
import { abrirNavegador } from "./navegador";

const navegador: Browser | null = await abrirNavegador(import.meta.url);
const CAPTURAS = process.env.SETOPS_CAPTURAS;
const DIA = 86_400;
const ZONA = "Europe/Madrid";

let e: EntornoE2E;
let receta = "";
/** La planta de dos años y la que se divide. */
let vieja = 0;
let madre = 0;

/** Lo que un cultivo de colección no enseña: ni cosechas, ni tandas, ni rendimiento. */
const NO_APLICA = /cosech|oleada|\btandas?\b|\bcortes?\b|rendimiento|eficiencia biol|por kilo/i;

beforeAll(async () => {
  if (!navegador) return;
  if (CAPTURAS) mkdirSync(CAPTURAS, { recursive: true });
  e = await arrancarEntorno([{ nombre: "caja1" }, { nombre: "caja2" }], (db, estaciones) => {
    db.exec("UPDATE estaciones SET plazas = 8");
    const ahora = Math.floor(Date.now() / 1000);
    receta = guardarReceta(
      {
        nombre: "Orquídea de casa",
        tipo: "coleccion",
        fases: [
          { nombre: "Adaptación", perfil: "predefinido:incubacion", dias: 14 },
          { nombre: "Crecimiento", perfil: "predefinido:girgola", dias: null },
        ],
      },
      null,
      db,
    ).id;

    const inicio = ahora - 730 * DIA;
    vieja = crearCultivoConReceta(
      estaciones.caja1.id,
      { nombre: "Phalaenopsis de dos años", tipo: "coleccion", especie: "Phalaenopsis", sustrato: "Corteza de pino", inicio },
      receta,
      ZONA,
      inicio,
      db,
    ).cultivo.id;
    anotar(vieja, { ...notaDeHecho("trasplante", "A corteza nueva"), ts: inicio + 30 * DIA }, db);
    anotar(vieja, { ...notaDeHecho("floracion", ""), ts: inicio + 200 * DIA }, db);
    anotar(vieja, { ...notaDeHecho("poda", "Vara seca"), ts: inicio + 320 * DIA }, db);
    anotar(vieja, { ...notaDeHecho("floracion", "Segunda floración"), ts: inicio + 560 * DIA }, db);
    anotar(vieja, { tipo: "incidencia", texto: "Cochinilla en el envés", ts: inicio + 400 * DIA }, db);
    for (let i = 0; i < 8; i++) anotar(vieja, { tipo: "medida", medida: "hojas", valor: 4 + i, ts: inicio + (60 + i * 90) * DIA }, db);

    // Dos años de clima por horas, con su vaivén de estaciones.
    const poner = db.prepare(
      `INSERT INTO lecturas_hora (estacion_id, hora, minutos,
         temperatura_c_media, temperatura_c_min, temperatura_c_max, temperatura_c_n,
         humedad_pct_media, humedad_pct_min, humedad_pct_max, humedad_pct_n,
         co2_ppm_media, co2_ppm_min, co2_ppm_max, co2_ppm_n,
         hr_objetivo_pct_media, hr_objetivo_pct_n, hr_banda_pct_media, hr_banda_pct_n, co2_maximo_ppm_media, co2_maximo_ppm_n,
         t_objetivo_c_media, t_objetivo_c_n, t_banda_c_media, t_banda_c_n,
         atomizador_a_on_media, atomizador_a_on_n, atomizador_b_on_media, atomizador_b_on_n,
         ventilador_on_media, ventilador_on_n, calentador_on_media, calentador_on_n)
       VALUES (?, ?, 60, ?, ?, ?, 60, ?, ?, ?, 60, ?, ?, ?, 60, 70, 60, 5, 60, 1200, 60, 22, 60, 1, 60, 0.1, 60, 0, 60, 0.2, 60, 0, 60)`,
    );
    db.exec("BEGIN");
    const primera = Math.floor(inicio / 3600) * 3600;
    for (let h = primera; h < ahora - 3600; h += 3600) {
      const dia = (h - primera) / DIA;
      const t = 22 + 3 * Math.sin((dia / 365) * 2 * Math.PI) + Math.sin((h / DIA) * 2 * Math.PI);
      const hr = 70 + 8 * Math.cos((dia / 365) * 2 * Math.PI);
      const co2 = 600 + 100 * Math.sin((h / DIA) * 2 * Math.PI);
      poner.run(estaciones.caja1.id, h, t, t - 0.5, t + 0.5, hr, hr - 2, hr + 2, co2, co2 - 30, co2 + 30);
    }
    db.exec("COMMIT");

    madre = crearCultivo(estaciones.caja1.id, { nombre: "Drosera madre", tipo: "coleccion", especie: "Drosera capensis", sustrato: "Turba y perlita", inicio: ahora - 90 * DIA }, db).id;
  });
});

afterAll(async () => {
  await navegador?.close();
  await e?.parar();
});

async function abrir(ruta: string, opciones: { javaScript?: boolean; ancho?: number } = {}): Promise<Page> {
  const javaScript = opciones.javaScript ?? true;
  const contexto = await navegador!.newContext({ viewport: { width: opciones.ancho ?? 1280, height: 900 }, locale: "es-ES", javaScriptEnabled: javaScript });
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

describe.skipIf(!navegador)("un cultivo de colección", () => {
  it("se empieza con el asistente, con una receta sin fecha de fin y sin preguntar por la cosecha", { timeout: 90_000 }, async () => {
    const p = await abrir("/cultivos/nuevo");
    const textos: string[] = [];
    const siguiente = async (esperado: string) => {
      textos.push(await p.locator("main").innerText());
      await captura(p, `asistente-${await p.locator("[data-asistente]").getAttribute("data-asistente")}`);
      await p.locator("[data-siguiente]").click();
      await p.locator(`[data-asistente="${esperado}"]`).waitFor({ timeout: 15_000 });
    };
    await p.locator('[data-tipo-opcion="coleccion"]').click();
    await siguiente("que");
    await p.locator('[data-especie-opcion="otra"]').click();
    await p.locator("#especie-otra-asistente").fill("Phalaenopsis");
    await siguiente("como");
    await p.locator(`input[name="receta"][value="${receta}"]`).check();
    await siguiente("donde");
    await p.locator(`input[name="estacion"][value="${e.estaciones.caja2.id}"]`).check();
    await siguiente("con-que");
    // Ni peso de sustrato (no hay eficiencia que calcular) ni nada de la cosecha.
    expect(await p.locator("#sustrato_g-asistente").count()).toBe(0);
    await p.locator("#sustrato-asistente").fill("Corteza de pino");
    await siguiente("resumen");
    textos.push(await p.locator("main").innerText());
    await captura(p, "asistente-resumen");
    await p.locator('form[data-formulario="asistente-alta"] button[type="submit"]').click();
    await p.waitForURL(/\/cultivos\/\d+$/, { timeout: 15_000 });
    const id = Number(p.url().split("/").pop());

    // Los pasos del tipo y de la especie explican todos los tipos: los demás no nombran la cosecha.
    for (const texto of textos.slice(2)) expect(texto).not.toMatch(/cosech|oleada/i);
    const [fila] = consultar<{ tipo: string; receta: string; fin: number | null }>("SELECT tipo, receta, fin FROM cultivos WHERE id = ?", id);
    expect(fila).toEqual({ tipo: "coleccion", receta: "Orquídea de casa", fin: null });
    // La última fase no tiene fecha de fin: no queda ningún cambio de fase programado tras ella.
    const programadas = consultar<{ fase: string; cuando: number }>(
      "SELECT fase, cuando FROM programaciones WHERE cultivo_id = ? AND borrada_en IS NULL AND fase IS NOT NULL ORDER BY cuando",
      id,
    );
    expect(programadas.at(-1)?.fase).toBe("Crecimiento");
    await captura(p, "recien-creado");
    await p.context().close();
  });

  it("ninguna de sus pantallas enseña cosecha, tandas ni rendimiento, tampoco sin JavaScript", { timeout: 120_000 }, async () => {
    const rutas = ["", "/diario", "/fotos", "/fases", "/rendimiento", "/ajustes", "/informe", "?panel=anotar", "?panel=cerrar", "?panel=dividir"];
    for (const ruta of rutas) {
      const p = await abrir(`/cultivos/${vieja}${ruta}`, { javaScript: false });
      const texto = await p.locator("main").innerText();
      const lineas = texto.split("\n").filter((l) => NO_APLICA.test(l));
      expect(lineas, `/cultivos/<id>${ruta}`).toEqual([]);
      // Los tipos de anotación que se ofrecen: sin «Cosecha», con sus hechos.
      if (ruta === "?panel=anotar") {
        const opciones = await p.locator('form[data-formulario="anotacion"] [name="tipo"]').evaluateAll((els) => els.flatMap((el) => (el instanceof HTMLSelectElement ? [...el.options].map((o) => o.value) : [(el as HTMLInputElement).value])));
        expect(opciones).not.toContain("cosecha");
        expect(opciones).toEqual(expect.arrayContaining(["nota", "floracion", "trasplante", "poda"]));
      }
      await captura(p, `cultivo${ruta.replace(/\W+/g, "-") || "-resumen"}`);
      await p.context().close();
    }
    // En las pantallas que juntan cultivos, el suyo no trae cosecha ni próxima oleada.
    for (const ruta of ["/", "/cultivos", "/cultivos/todos", "/estaciones", "/informes", "/rendimiento", "/rapido"]) {
      const p = await abrir(ruta, { javaScript: false });
      const texto = await p.locator("main").innerText();
      expect(texto.split("\n").filter((l) => /Phalaenopsis|Drosera/.test(l) && /cosech|oleada|g\/día/i.test(l)), ruta).toEqual([]);
      await captura(p, `general${ruta.replace(/\W+/g, "-") || "-inicio"}`);
      await p.context().close();
    }
  });

  it("anotar una floración la deja en el diario como una nota con su etiqueta", { timeout: 60_000 }, async () => {
    const p = await abrir(`/cultivos/${madre}?panel=anotar`);
    const formulario = p.locator('form[data-formulario="anotacion"]');
    const tipo = formulario.locator('[name="tipo"]');
    if ((await tipo.first().evaluate((el) => el.tagName)) === "SELECT") await tipo.selectOption("floracion");
    else await formulario.locator('[name="tipo"][value="floracion"]').check();
    await formulario.locator('[name="texto"]').fill("Abre la primera flor");
    await formulario.locator('button[type="submit"]').click();
    await expect
      .poll(() => consultar<{ tipo: string; texto: string }>("SELECT tipo, texto FROM anotaciones WHERE cultivo_id = ? AND texto = 'Abre la primera flor'", madre), { timeout: 15_000 })
      .toEqual([{ tipo: "nota", texto: "Abre la primera flor" }]);
    const diario = await abrir(`/cultivos/${madre}/diario`, { javaScript: false });
    expect(await diario.locator("[data-diario]").innerText()).toMatch(/floración/i);
    await captura(diario, "diario-con-floracion");
    await diario.context().close();
    await p.context().close();
  });

  it("dividir la planta crea un cultivo hijo que sale en su linaje", { timeout: 60_000 }, async () => {
    const p = await abrir(`/cultivos/${madre}`);
    await p.getByRole("link", { name: "Dividir la planta" }).first().click();
    const formulario = p.locator('form[data-formulario="division"]');
    await formulario.waitFor({ timeout: 15_000 });
    await captura(p, "dividir-panel");
    await formulario.locator('[name="nombre"]').fill("Drosera hija");
    await formulario.locator('[name="estacion"]').selectOption({ label: "caja2" });
    await formulario.locator('button[type="submit"]').click();
    await p.waitForURL((u) => /\/cultivos\/\d+$/.test(u.pathname) && !u.pathname.endsWith(`/${madre}`), { timeout: 15_000 });
    const hija = Number(new URL(p.url()).pathname.split("/").pop());

    expect(consultar("SELECT nombre, tipo, especie, origen_cultivo_id, origen_relacion FROM cultivos WHERE id = ?", hija)).toEqual([
      { nombre: "Drosera hija", tipo: "coleccion", especie: "Drosera capensis", origen_cultivo_id: madre, origen_relacion: "division" },
    ]);
    // En la hija, de dónde sale; en la madre, la planta que ha salido de ella y la división en su diario.
    const deLaHija = await abrir(`/cultivos/${hija}`, { javaScript: false });
    expect(await deLaHija.locator("[data-linaje]").innerText()).toContain("Drosera madre");
    await captura(deLaHija, "linaje-hija");
    await deLaHija.context().close();
    const deLaMadre = await abrir(`/cultivos/${madre}`, { javaScript: false });
    expect(await deLaMadre.locator("[data-linaje]").innerText()).toContain("Drosera hija");
    await captura(deLaMadre, "linaje-madre");
    await deLaMadre.context().close();
    const diario = await abrir(`/cultivos/${madre}/diario`, { javaScript: false });
    expect(await diario.locator("[data-diario]").innerText()).toContain("Drosera hija");
    await diario.context().close();
    await p.context().close();
  });

  it("con dos años de vida se ve entero en la línea de vida, el calendario y las gráficas", { timeout: 120_000 }, async () => {
    for (const ancho of [1280, 390]) {
      const p = await abrir(`/cultivos/${vieja}/rendimiento`, { ancho });
      const linea = p.locator(`[data-linea-de-vida="${vieja}"]`).first();
      expect(Number(await linea.getAttribute("data-dias"))).toBeGreaterThanOrEqual(731);
      // Sus hechos tienen carril propio, y no hay ninguno de cosechas.
      expect(await linea.locator('[data-banda="hecho"] [data-tipo="hecho"]').count()).toBeGreaterThanOrEqual(4);
      expect(await linea.locator('[data-banda="cosecha"]').count()).toBe(0);
      expect(await linea.locator('[data-banda="clima-temperatura"] [data-nivel]').count()).toBeGreaterThan(0);
      // La página no se desborda a lo ancho: lo largo se recorre dentro de la línea.
      expect(await p.evaluate(() => document.documentElement.scrollWidth), `ancho a ${ancho}`).toBeLessThanOrEqual(ancho);
      await captura(p, `dos-anos-evolucion-${ancho}`);
      await p.context().close();
    }

    const calendario = await abrir("/calendario");
    // El filtro sigue ofreciendo «Cosechas» (es de todos los cultivos); de este no sale ninguna, ni prevista.
    expect(await calendario.locator('[data-uid][data-tipo="cosecha"]').count()).toBe(0);
    expect(await calendario.locator("main").innerText()).not.toMatch(/oleada/i);
    await captura(calendario, "dos-anos-calendario");
    await calendario.context().close();

    const graficas = await abrir(enlaceAGraficas({ cultivo: vieja }));
    expect(await graficas.locator("main").innerText()).toContain("Phalaenopsis de dos años");
    expect(await graficas.locator("main svg path, main canvas").count()).toBeGreaterThan(0);
    expect(await graficas.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(1280);
    await captura(graficas, "dos-anos-graficas");
    await graficas.context().close();

    const informe = await abrir(`/cultivos/${vieja}/informe`, { javaScript: false });
    expect(await informe.locator("main").innerText()).toMatch(/Floración/);
    await captura(informe, "dos-anos-informe");
    await informe.context().close();
  });
});
