// Compañeros de caja (src/lib/companeros.ts) en un navegador de verdad y sin JavaScript: la caja dice
// si sus cultivos conviven, «Ver consignas propuestas» abre un perfil nuevo relleno que se guarda sin
// que la caja cambie, el traslado y el asistente dicen lo que no convive con sus cifras, y un cambio de
// fase próximo que perjudica a un compañero sale en «Qué toca ahora» y en el calendario. Con
// `SETOPS_CAPTURAS=<carpeta>` deja capturas para mirarlas. Si no hay Chromium instalado, se salta.

import { mkdirSync } from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import type { Browser, Page } from "playwright-core";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { crearCultivo } from "../../src/lib/cultivos";
import type { FaseEspecie } from "../../src/lib/especies";
import { guardarEspecie } from "../../src/lib/especies-propias";
import { guardarPerfil } from "../../src/lib/perfiles";
import { programar } from "../../src/lib/programaciones";
import { arrancarEntorno, type EntornoE2E } from "./entorno";
import { abrirNavegador } from "./navegador";

const navegador: Browser | null = await abrirNavegador(import.meta.url);
const CAPTURAS = process.env.SETOPS_CAPTURAS;

const crit = (min: number, max: number) => ({ min, max, aguante_min: null });
const fase = (f: Partial<FaseEspecie>): FaseEspecie => ({ nombre: "Crecimiento", dias: null, temperatura: null, humedad: null, perfil: null, ...f });

let e: EntornoE2E;
let cactus = 0;

beforeAll(async () => {
  if (!navegador) return;
  if (CAPTURAS) mkdirSync(CAPTURAS, { recursive: true });
  e = await arrancarEntorno([{ nombre: "caja1" }, { nombre: "caja2" }], (db, estaciones) => {
    const ahora = Math.floor(Date.now() / 1000);
    const especie = (nombre: string, f: Partial<FaseEspecie>) =>
      guardarEspecie({ nombre, cientifico: "", tipo: "planta", notas: { dificultad: null }, fases: [fase(f)] }, null, db);
    especie("Orquídea", { temperatura: { min: 18, max: 26 }, humedad: { min: 60, max: 75 }, criticos: { temperatura: crit(13, 32), humedad: crit(40, 85) } });
    especie("Helecho", { temperatura: { min: 16, max: 24 }, humedad: { min: 70, max: 90 }, criticos: { temperatura: crit(10, 30), humedad: crit(60, 98) } });
    especie("Cactus", { temperatura: { min: 20, max: 30 }, humedad: { min: 20, max: 40 }, criticos: { temperatura: crit(8, 40), humedad: crit(5, 50) } });
    const alta = (nombre: string, deEspecie: string, caja: string, dias: number) =>
      crearCultivo(estaciones[caja].id, { nombre, especie: deEspecie, tipo: "planta", inicio: ahora - dias * 86_400 }, db).id;
    const manda = alta("Mi orquídea", "Orquídea", "caja1", 20);
    alta("Mi helecho", "Helecho", "caja1", 10);
    cactus = alta("Mi cactus", "Cactus", "caja2", 10);
    db.prepare("UPDATE estaciones SET plazas = 3").run();
    const seco = guardarPerfil(
      "Reposo seco",
      { humedad: { objetivo_pct: 50, banda_pct: 5 }, co2: { maximo_ppm: 1000 }, temperatura: { objetivo_c: 20, banda_c: 1.5 }, renovacion: { periodo_s: 900, duracion_s: 60 } },
      db,
    ).perfil;
    programar(manda, { perfil: seco.id, cuando: ahora + 3 * 86_400 }, ahora, db);
  });
}, 600_000);

afterAll(async () => {
  await e?.parar();
  await navegador?.close();
});

async function abrir(ruta: string, ancho = 1280): Promise<Page> {
  const contexto = await navegador!.newContext({ viewport: { width: ancho, height: 900 }, locale: "es-ES", javaScriptEnabled: false });
  const p = await contexto.newPage();
  await p.goto(`${e.url}${ruta}`);
  return p;
}

async function captura(p: Page, nombre: string): Promise<void> {
  if (CAPTURAS) await p.screenshot({ path: path.join(CAPTURAS, `${nombre}.png`), fullPage: true });
}

const sinDesborde = (p: Page) => p.evaluate("document.documentElement.scrollWidth <= document.documentElement.clientWidth");

describe.skipIf(!navegador)("compañeros de caja, sin JavaScript", () => {
  it("la caja dice que conviven y la propuesta se guarda como perfil sin tocarla", { timeout: 120_000 }, async () => {
    const antes = structuredClone(e.estaciones.caja1.sim.estacion.consignas);
    const p = await abrir(`/estaciones/${e.estaciones.caja1.id}`);
    const bloque = p.locator("[data-bloque-convivencia]");
    expect(await bloque.getAttribute("data-bloque-convivencia")).toBe("conviven");
    expect(await bloque.innerText()).toContain("sus ideales coinciden entre 70 y 75 %");
    await captura(p, "companeros-caja");
    await bloque.locator("[data-ver-propuesta]").click();
    await p.waitForURL(/panel=nuevo-perfil/);
    expect(await p.locator("[data-propuesta-convivencia]").getAttribute("data-propuesta-convivencia")).toBe("si");
    expect(await p.locator('input[name="nombre"]').inputValue()).toBe("Convivencia en caja1");
    expect(await p.locator('input[name="temperatura.objetivo_c"]').inputValue()).toBe("21");
    const hr = Number((await p.locator('input[name="humedad.objetivo_pct"]').inputValue()).replace(",", "."));
    expect(hr).toBeGreaterThanOrEqual(70);
    expect(hr).toBeLessThanOrEqual(75);
    await captura(p, "companeros-propuesta");
    await p.getByRole("button", { name: /crear|guardar/i }).last().click();
    await p.waitForURL((u) => !u.search.includes("panel="));
    const db = new DatabaseSync(e.base, { readOnly: true });
    expect(db.prepare("SELECT t_objetivo_c AS t, hr_objetivo_pct AS hr FROM perfiles WHERE nombre = 'Convivencia en caja1'").get()).toEqual({ t: 21, hr });
    db.close();
    expect(e.estaciones.caja1.sim.estacion.consignas).toEqual(antes);
    await p.context().close();
  });

  it("el traslado y el asistente dicen qué lo impide, con las cifras", { timeout: 120_000 }, async () => {
    const p = await abrir(`/cultivos/${cactus}/ajustes`);
    const vecinos = p.locator('[data-vecinos-de="caja1"]');
    expect(await vecinos.locator("[data-convivencia]").getAttribute("data-convivencia")).toBe("no");
    expect(await vecinos.innerText()).toContain("«Mi helecho» no aguanta menos de 60 % y «Mi cactus» no aguanta más de 50 %");
    expect(await vecinos.locator("[data-ver-propuesta]").count()).toBe(0);
    await captura(p, "companeros-traslado");
    await p.goto(`${e.url}/cultivos/nuevo?tipo=planta&especie=Cactus&nombre=Otro&receta=&paso=donde`);
    const opcion = p.locator('[data-caja="caja1"]');
    expect(await opcion.locator("[data-convivencia]").getAttribute("data-convivencia")).toBe("no");
    expect(await p.locator('[data-caja="caja2"] [data-convivencia]').getAttribute("data-convivencia")).toBe("conviven");
    await captura(p, "companeros-asistente");
    await p.goto(`${e.url}/cultivos/nuevo?tipo=planta&especie=Cactus&nombre=Otro&receta=&estacion=${e.estaciones.caja2.id}&marca_gastos=1&paso=resumen`);
    await p.locator("[data-resumen-asistente] [data-ver-propuesta]").click();
    await p.waitForURL(/con_especie=Cactus/);
    expect(await p.locator("[data-propuesta-convivencia]").getAttribute("data-propuesta-convivencia")).toBe("si");
    await p.context().close();
  });

  it("el cambio de fase que perjudica a un compañero se avisa antes, en el inicio y en el calendario", { timeout: 120_000 }, async () => {
    const p = await abrir("/");
    const aviso = p.locator('[data-clave*=":companero:"]');
    expect(await aviso.innerText()).toContain("«Mi helecho» quedará fuera de su límite crítico");
    expect(await aviso.innerText()).toContain("«Mi orquídea», que manda en la caja, pasa al perfil «Reposo seco»");
    await captura(p, "companeros-inicio");
    await p.goto(`${e.url}/calendario?ver=agenda`);
    expect(await p.locator('[data-clase="companero"]').count()).toBe(1);
    await captura(p, "companeros-calendario");
    await p.context().close();
  });

  it("en el móvil no se desborda nada", { timeout: 120_000 }, async () => {
    for (const ruta of [`/estaciones/${e.estaciones.caja1.id}`, `/cultivos/${cactus}/ajustes`, "/", `/perfiles?panel=nuevo-perfil&convivencia=${e.estaciones.caja1.id}`]) {
      const p = await abrir(ruta, 390);
      expect(await sinDesborde(p), ruta).toBe(true);
      await captura(p, `companeros-movil${ruta.replace(/\W+/g, "-")}`);
      await p.context().close();
    }
  });
});
