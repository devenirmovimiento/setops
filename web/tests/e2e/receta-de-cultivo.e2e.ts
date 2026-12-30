// «Crear receta de este cultivo» (src/lib/receta-de-cultivo.ts) en un navegador de verdad
// (Chromium de Playwright), contra la web compilada: de un cultivo sembrado con tres fases sale
// una receta con sus duraciones reales y perfiles propios; las diferencias con la receta de
// origen se ven antes de guardar; la receta y los perfiles de origen no cambian, y la ficha de
// la especie lista los resultados propios. Con JavaScript y sin él. Sin Chromium, se salta.

import { DatabaseSync } from "node:sqlite";
import { type Browser, type Page } from "playwright-core";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { anotar, cerrarCultivo, crearCultivo } from "../../src/lib/cultivos";
import { validarPerfil, listarPerfilesPropios } from "../../src/lib/perfiles";
import { guardarReceta, listarRecetasPropias, validarReceta } from "../../src/lib/recetas";
import { arrancarEntorno, type EntornoE2E } from "./entorno";
import { abrirNavegador } from "./navegador";

const navegador: Browser | null = await abrirNavegador(import.meta.url);

const DIA = 86_400;
/** Hace 40 días, a medianoche UTC: el cultivo dura 27 y lleva cerrado 13. */
const INICIO = Math.floor(Date.now() / 1000 / DIA) * DIA - 40 * DIA;
const ORIGEN = "Tres fases";

let e: EntornoE2E;
let cultivo = 0;
let origenAntes = "";

/** Lo guardado de la receta de origen y de los perfiles que no son de una receta creada aquí. */
function foto(): { origen: string; recetas: string[]; perfiles: string[] } {
  const db = new DatabaseSync(e.base, { readOnly: true });
  try {
    const propias = listarRecetasPropias(db);
    return {
      origen: JSON.stringify(propias.find((r) => r.nombre === ORIGEN)),
      recetas: propias.map((r) => r.nombre),
      perfiles: listarPerfilesPropios(db).map((p) => p.nombre),
    };
  } finally {
    db.close();
  }
}

beforeAll(async () => {
  if (!navegador) return;
  e = await arrancarEntorno([{ nombre: "caja1" }], (db, estaciones) => {
    const caja = estaciones.caja1.id;
    guardarReceta(
      {
        nombre: ORIGEN,
        especie: "girgola",
        fases: [
          { nombre: "Incubación", perfil: "predefinido:incubacion", dias: 14 },
          { nombre: "Primordios", perfil: "predefinido:girgola", dias: 4 },
          { nombre: "Fructificación", perfil: "predefinido:girgola", dias: null },
        ],
      },
      null,
      db,
    );
    const c = crearCultivo(caja, { nombre: "Gírgola de prueba", especie: "Pleurotus ostreatus", sustrato_g: 2000, inicio: INICIO }, db);
    cultivo = c.id;
    db.prepare("UPDATE cultivos SET receta = ? WHERE id = ?").run(ORIGEN, c.id);
    anotar(c.id, { tipo: "fase", texto: "Incubación: Incubación (programado)", ts: INICIO }, db);
    anotar(c.id, { tipo: "fase", texto: "Primordios: Gírgola (programado)", ts: INICIO + 10 * DIA }, db);
    anotar(c.id, { tipo: "fase", texto: "Fructificación: Gírgola (programado)", ts: INICIO + 15 * DIA }, db);
    anotar(c.id, { tipo: "cosecha", peso_g: 800, ts: INICIO + 26 * DIA }, db);
    // Una lectura por minuto: en primordios la temperatura se quedó 3 °C por debajo de la consigna.
    const insertar = db.prepare(
      `INSERT INTO lecturas (estacion_id, ts, humedad_pct, temperatura_c, co2_ppm, hr_objetivo_pct, hr_banda_pct, t_objetivo_c, t_banda_c, co2_maximo_ppm)
       VALUES (?, ?, ?, ?, ?, ?, 5, ?, 1.5, ?)`,
    );
    db.exec("BEGIN");
    for (let ts = INICIO; ts < INICIO + 27 * DIA; ts += 60) {
      if (ts < INICIO + 10 * DIA) insertar.run(caja, ts, 81, 24.2, 2000, 80, 24, 5000);
      else if (ts < INICIO + 15 * DIA) insertar.run(caja, ts, 91, 15, 700, 92, 18, 800);
      else insertar.run(caja, ts, 89, 17.3, 600, 90, 17, 800);
    }
    db.exec("COMMIT");
    cerrarCultivo(c.id, INICIO + 27 * DIA, db, { motivo: "terminado", valoracion: "El mejor hasta ahora." });
  });
  origenAntes = foto().origen;
});

afterAll(async () => {
  await navegador?.close();
  await e?.parar();
});

async function abrir(js: boolean): Promise<{ p: Page; cerrar: () => Promise<void> }> {
  const ctx = await navegador!.newContext({ viewport: { width: 1280, height: 900 }, locale: "es-ES", javaScriptEnabled: js });
  return { p: await ctx.newPage(), cerrar: () => ctx.close() };
}

describe.skipIf(!navegador)("crear receta de un cultivo", () => {
  it("el cultivo cerrado ofrece «Crear receta de este cultivo»", async () => {
    const resumen = await (await e.pedir(`/cultivos/${cultivo}`)).text();
    expect(resumen).toContain(`href="/cultivos/${cultivo}/receta"`);
    const clima = await (await e.pedir(`/cultivos/${cultivo}/rendimiento`)).text();
    expect(clima).toContain("Crear receta de este cultivo");
  });

  it.each([
    ["con JavaScript", true, "De junio"],
    ["sin JavaScript", false, "De junio, sin JavaScript"],
  ])("propone las tres fases, enseña las diferencias y guarda sin tocar la de origen (%s)", async (_caso, js, nombre) => {
    const antes = foto();
    const { p, cerrar } = await abrir(js);
    try {
      await p.goto(`${e.url}/cultivos/${cultivo}/receta`);
      // Las duraciones reales, no las de la receta de origen (14, 4 y sin duración).
      const fases = p.locator("[data-fase-propuesta]");
      expect(await fases.evaluateAll((l) => l.map((x) => x.getAttribute("data-fase-propuesta")))).toEqual(["Incubación", "Primordios", "Fructificación"]);
      expect(await p.locator("[data-fase-propuesta] input[type=number]").evaluateAll((l) => l.map((x) => (x as HTMLInputElement).value))).toEqual(["10", "5", "12"]);
      // Solo la temperatura de primordios se apartó: se enseñan los dos valores y, de fábrica, la consigna.
      expect(await p.locator("tr[data-se-aparta]").count()).toBe(1);
      const primordios = fases.nth(1);
      expect(await primordios.locator("tr[data-variable=temperatura]").innerText()).toMatch(/18,0 ± 1,5 °C\s+100 %\s+15,0 °C/);
      expect(await primordios.locator("input[name=v_1_temperatura][value=consigna]").isChecked()).toBe(true);
      await primordios.locator("input[name=v_1_temperatura][value=medido]").check();
      await p.locator("input[name=nombre]").fill(nombre);
      await Promise.all([p.waitForURL(/paso=diferencias/), p.locator("form[data-paso=propuesta] button[type=submit]").click()]);

      // Antes de guardar: qué cambia y cuánto respecto a la receta de origen. Aún no hay nada guardado.
      const diferencias = await p.locator("[data-diferencias]").innerText();
      expect(diferencias).toMatch(/Duración: 14 días → 10 días\s*\(−4 días\)/);
      expect(diferencias).toMatch(/Duración: 4 días → 5 días\s*\(\+1 día\)/);
      expect(diferencias).toMatch(/Duración: sin duración → 12 días/);
      // Frente al perfil de la receta de origen (21 °C), no frente a la consigna que hubo (18 °C).
      expect(diferencias).toMatch(/Temperatura: 21 °C → 15 °C\s*\(−6 °C\)/);
      expect(diferencias).toContain(`${nombre} · Primordios (propio, nuevo)`);
      expect(foto()).toEqual(antes);

      await Promise.all([p.waitForURL(/\/recetas/), p.locator("form[data-guardar-receta] button[type=submit]").click()]);
      expect(p.url()).toMatch(/\/recetas#receta-propia-\d+$/);
    } finally {
      await cerrar();
    }

    const despues = foto();
    expect(despues.origen).toBe(origenAntes);
    expect(despues.recetas).toEqual([...antes.recetas, nombre].sort((a, b) => a.localeCompare(b, "es")));
    expect(despues.perfiles.filter((x) => !antes.perfiles.includes(x)).sort()).toEqual([`${nombre} · Fructificación`, `${nombre} · Incubación`, `${nombre} · Primordios`]);
    const db = new DatabaseSync(e.base, { readOnly: true });
    try {
      const nueva = listarRecetasPropias(db).find((r) => r.nombre === nombre)!;
      expect(nueva.fases.map((f) => [f.nombre, f.dias])).toEqual([
        ["Incubación", 10],
        ["Primordios", 5],
        ["Fructificación", 12],
      ]);
      expect(nueva.especie).toBe("girgola");
      // La receta y sus perfiles pasan la validación de siempre.
      expect(() => validarReceta({ ...nueva, nombre: `${nombre} (otra)` }, db)).not.toThrow();
      const suyos = listarPerfilesPropios(db).filter((x) => nueva.fases.some((f) => f.perfil === x.id));
      expect(suyos).toHaveLength(3);
      for (const x of suyos) expect(validarPerfil(x.consignas).ok).toBe(true);
      expect(suyos.find((x) => x.nombre.endsWith("Primordios"))!.consignas.temperatura).toMatchObject({ objetivo_c: 15, banda_c: 1.5 });
    } finally {
      db.close();
    }
  });

  it("no deja guardar con un nombre cogido", async () => {
    const { p, cerrar } = await abrir(true);
    try {
      await p.goto(`${e.url}/cultivos/${cultivo}/receta?paso=diferencias&nombre=${encodeURIComponent(ORIGEN)}`);
      expect(await p.locator("[data-errores-receta]").innerText()).toContain(`Ya hay una receta que se llama «${ORIGEN}»`);
      expect(await p.locator("form[data-guardar-receta] button[type=submit]").isDisabled()).toBe(true);
    } finally {
      await cerrar();
    }
  });

  it("la ficha de la especie lista los resultados propios", async () => {
    const { p, cerrar } = await abrir(false);
    try {
      await p.goto(`${e.url}/recetas`);
      const resultados = p.locator("[data-resultados-especie=girgola]");
      expect(await resultados.count()).toBe(1);
      const texto = (await resultados.textContent()) ?? "";
      expect(texto).toContain("Tus resultados: un cultivo cerrado");
      expect(texto).toContain("Gírgola de prueba");
      expect(texto).toContain("27 días");
      expect(texto).toContain("Primordios 5 d · 15,0 °C · 91 % HR · 700 ppm");
      expect(texto).toContain("800 g en 1 cosecha · eficiencia 40 %");
      expect(texto).toContain("El mejor hasta ahora.");
      expect(texto).toContain("Es un solo cultivo: muy pocos para decir que una temperatura o una humedad cause el resultado");
      expect(await resultados.locator(`a[data-crear-receta="${cultivo}"]`).getAttribute("href")).toBe(`/cultivos/${cultivo}/receta`);
    } finally {
      await cerrar();
    }
  });
});
