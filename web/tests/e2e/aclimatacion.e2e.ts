// Aclimatación (src/lib/aclimatacion.ts) en un navegador de verdad contra la web compilada y
// sin JavaScript: se programa un perfil con «Aplicar poco a poco» en la página de un cultivo, el
// planificador pone el primer paso en la caja, la estación y el cultivo dicen «Aclimatando: día 1
// de 6» con las consignas de hoy y las del final, y desde ahí se salta al final o se para. Y lo mismo
// al cambiar las consignas de una estación sin cultivo. Con
// `SETOPS_CAPTURAS=<carpeta>` deja capturas para mirarlas. Si no hay Chromium instalado, se salta.

import { mkdirSync } from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import type { Browser, Page } from "playwright-core";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { crearCultivo } from "../../src/lib/cultivos";
import { guardarPerfil } from "../../src/lib/perfiles";
import { programar } from "../../src/lib/programaciones";
import { arrancarEntorno, type EntornoE2E } from "./entorno";
import { abrirNavegador } from "./navegador";

const navegador: Browser | null = await abrirNavegador(import.meta.url);
const CAPTURAS = process.env.SETOPS_CAPTURAS;

const consignas = (hr: number) => ({
  humedad: { objetivo_pct: hr, banda_pct: 5 },
  co2: { maximo_ppm: 900 },
  temperatura: { objetivo_c: 22, banda_c: 1.5 },
  renovacion: { periodo_s: 900, duracion_s: 60 },
});

let e: EntornoE2E;
let endurecimiento = "";
const cultivos: Record<string, number> = {};

beforeAll(async () => {
  if (!navegador) return;
  if (CAPTURAS) mkdirSync(CAPTURAS, { recursive: true });
  e = await arrancarEntorno([{ nombre: "caja1" }, { nombre: "caja2" }, { nombre: "caja3" }], (db, estaciones) => {
    const ahora = Math.floor(Date.now() / 1000);
    const enraizado = guardarPerfil("Enraizado", consignas(90), db).perfil;
    endurecimiento = guardarPerfil("Endurecimiento", consignas(60), db).perfil.id;
    for (const caja of ["caja1", "caja2"]) {
      cultivos[caja] = crearCultivo(estaciones[caja].id, { nombre: `Esquejes de ${caja}`, inicio: ahora }, db).id;
      // La caja viene del perfil de enraizado: lo pone el planificador nada más arrancar la web.
      programar(cultivos[caja], { perfil: enraizado.id, cuando: ahora }, ahora, db);
    }
  });
}, 600_000);

afterAll(async () => {
  await e?.parar();
  await navegador?.close();
});

async function abrir(ruta: string, { js = false, ancho = 1280 } = {}): Promise<Page> {
  const contexto = await navegador!.newContext({ viewport: { width: ancho, height: 900 }, locale: "es-ES", javaScriptEnabled: js });
  const p = await contexto.newPage();
  await p.goto(`${e.url}${ruta}`);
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

const humedad = (caja: string) => e.estaciones[caja].sim.estacion.consignas.humedad.objetivo_pct;
const aclimatacion = (caja: string) =>
  consultar<{ estado: string; paso: number; dias: number; origen_nombre: string }>(
    "SELECT estado, paso, dias, origen_nombre FROM aclimataciones WHERE estacion_id = ? ORDER BY id DESC LIMIT 1",
    e.estaciones[caja].id,
  )[0];

describe.skipIf(!navegador)("aclimatación, sin JavaScript", () => {
  it("«Aplicar poco a poco» programa el perfil y el planificador pone el primer paso", { timeout: 180_000 }, async () => {
    await expect.poll(() => [humedad("caja1"), humedad("caja2")], { timeout: 90_000 }).toEqual([90, 90]);
    for (const caja of ["caja1", "caja2"]) {
      const p = await abrir(`/cultivos/${cultivos[caja]}/fases`);
      const formulario = p.locator("form#programar");
      await formulario.locator('select[name="perfil"]').selectOption(endurecimiento);
      // La hora de ahora, que es la mínima del campo: empieza en la vuelta siguiente.
      await formulario.locator('input[name="cuando"]').fill((await formulario.locator('input[name="cuando"]').getAttribute("min"))!);
      await formulario.locator('input[name="aclimatar_dias"]').fill("6");
      if (caja === "caja1") await captura(p, "aclimatacion-formulario");
      await formulario.locator('button[type="submit"]').click();
      await expect
        .poll(() => consultar<{ aclimatar_dias: number }>("SELECT aclimatar_dias FROM programaciones WHERE cultivo_id = ? ORDER BY id DESC LIMIT 1", cultivos[caja])[0]?.aclimatar_dias, { timeout: 20_000 })
        .toBe(6);
      await p.context().close();
    }
    // El planificador da una vuelta por minuto.
    await expect.poll(() => [aclimatacion("caja1")?.estado, aclimatacion("caja2")?.estado], { timeout: 120_000, interval: 1000 }).toEqual(["activa", "activa"]);
    expect(aclimatacion("caja1")).toEqual({ estado: "activa", paso: 1, dias: 6, origen_nombre: "Enraizado" });
    expect([humedad("caja1"), humedad("caja2")]).toEqual([85, 85]);
  });

  it("la estación y el cultivo dicen por qué día va, con el valor de hoy y el del final", { timeout: 60_000 }, async () => {
    const p = await abrir(`/estaciones/${e.estaciones.caja1.id}`);
    const bloque = p.locator("[data-aclimatacion]");
    expect(await bloque.locator("[data-aclimatando]").innerText()).toBe("Aclimatando: día 1 de 6");
    const texto = await bloque.innerText();
    expect(texto).toContain("De «Enraizado» al perfil «Endurecimiento» de «Esquejes de caja1», en 6 días, un paso al día.");
    expect(texto).toMatch(/Paso siguiente, mañana a las \d+:\d\d/);
    expect(await bloque.locator('[data-juego="hoy"]').innerText()).toContain("HR 85 ± 5 %");
    expect(await bloque.locator('[data-juego="al final"]').innerText()).toContain("HR 60 ± 5 %");
    expect(await bloque.locator("[data-aviso-aclimatacion]").innerText()).toContain("la caja sigue regulando, segura, con el último paso que recibió");
    await captura(p, "aclimatacion-estacion");
    await p.context().close();

    const c = await abrir(`/cultivos/${cultivos.caja1}`);
    expect(await c.locator("[data-aclimatacion] [data-aclimatando]").first().innerText()).toBe("Aclimatando: día 1 de 6");
    await captura(c, "aclimatacion-cultivo");
    await c.context().close();

    const cal = await abrir("/calendario");
    // Una barra de fondo sobre sus días, como las fases.
    expect(await cal.locator("[data-tramo-fase^=aclimatacion-]").first().innerText()).toContain("Aclimatación al perfil «Endurecimiento»: Esquejes de caja");
    await captura(cal, "aclimatacion-calendario");
    await cal.context().close();
  });

  it("«Saltar al final» pone ya el perfil entero", { timeout: 60_000 }, async () => {
    const p = await abrir(`/estaciones/${e.estaciones.caja1.id}`);
    await p.locator("[data-aclimatacion] form").filter({ hasText: "Saltar al final" }).locator("button").click();
    await expect.poll(() => humedad("caja1"), { timeout: 20_000 }).toBe(60);
    expect(aclimatacion("caja1")).toMatchObject({ estado: "terminada", paso: 6 });
    await p.goto(`${e.url}/estaciones/${e.estaciones.caja1.id}`);
    expect(await p.locator("[data-aclimatacion]").count()).toBe(0);
    await p.context().close();
  });

  it("«Parar aquí» deja la caja con las consignas que tiene", { timeout: 60_000 }, async () => {
    const p = await abrir(`/estaciones/${e.estaciones.caja2.id}`);
    await p.locator("[data-aclimatacion] form").filter({ hasText: "Parar aquí" }).locator("button").click();
    await expect.poll(() => aclimatacion("caja2")?.estado, { timeout: 20_000 }).toBe("parada");
    expect(humedad("caja2")).toBe(85);
    await p.goto(`${e.url}/estaciones/${e.estaciones.caja2.id}/registro`);
    expect(await p.locator("body").innerText()).toContain("parada desde la web en el día 1 de 6");
    await captura(p, "aclimatacion-parada");
    await p.context().close();
  });

  it("«Cambiar consignas» de una estación sin cultivo también va poco a poco", { timeout: 90_000 }, async () => {
    const ruta = `/estaciones/${e.estaciones.caja3.id}/configuracion`;
    const antes = humedad("caja3");
    const p = await abrir(ruta);
    const formulario = p.locator('form[data-formulario="aplicar"]').first();
    await formulario.locator('input[name="humedad.objetivo_pct"]').fill(String(antes - 30));
    await formulario.locator('input[name="aclimatar_dias"]').fill("6");
    await captura(p, "aclimatacion-suelta-formulario");
    await formulario.locator('[data-barra-aplicar] button[type="submit"]').click();
    await expect.poll(() => humedad("caja3"), { timeout: 20_000 }).toBe(antes - 5);
    await p.goto(`${e.url}/estaciones/${e.estaciones.caja3.id}`);
    const bloque = p.locator("[data-aclimatacion]");
    expect(await bloque.locator("[data-aclimatando]").innerText()).toBe("Aclimatando: día 1 de 6");
    expect(await bloque.innerText()).toContain("Hacia las consignas elegidas en «Cambiar consignas», en 6 días, un paso al día.");
    await captura(p, "aclimatacion-suelta-estacion");
    await p.context().close();

    // Con JavaScript, la barra dice lo que pasará antes de enviar; en el móvil, los campos caben.
    const m = await abrir(ruta, { js: true, ancho: 390 });
    const conJs = m.locator('form[data-formulario="aplicar"]').first();
    await conJs.locator('input[name="humedad.objetivo_pct"]').fill(String(antes - 30));
    await conJs.locator('input[name="aclimatar_dias"]').fill("4");
    await expect.poll(() => conJs.locator("[data-estado-aplicar]").innerText()).toContain("Va poco a poco, en 4 días, un paso al día");
    await conJs.locator("[data-poco-a-poco]").scrollIntoViewIfNeeded();
    if (CAPTURAS) await m.screenshot({ path: path.join(CAPTURAS, "aclimatacion-suelta-movil.png") });
    await m.context().close();
  });
});
