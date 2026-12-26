// Las gráficas en pantallas anchas (web/README.md, «Gráficas y esquemas con tope de ancho»), en un
// navegador de verdad (Chromium de Playwright) contra la web compilada en modo demo, que trae
// histórico y dos cajas. La rejilla `.graficas` pone varias por fila cuando caben y estira la
// última fila; una gráfica no pasa de `--ancho-max-grafica`, salvo la que va sola en su sección,
// que llena la fila con su dibujo panorámico, y sus rótulos miden 12 px a cualquier ancho. En `/graficas`, leer una gráfica marca el instante en las demás y arrastrar acerca,
// también con tres por fila. Si no hay Chromium instalado, se salta.

import { mkdtempSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { type Browser, type BrowserContext, type Page } from "playwright-core";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { arrancarEntorno, type EntornoE2E } from "./entorno";
import { abrirNavegador } from "./navegador";

const navegador: Browser | null = await abrirNavegador(import.meta.url);

const carpeta = mkdtempSync(path.join(os.tmpdir(), "setops-e2e-graficas-anchas-"));
let e: EntornoE2E;
const contextos: BrowserContext[] = [];

/** El tope de una gráfica, `--ancho-max-grafica` (80rem), en píxeles. */
const TOPE = 1280;

beforeAll(async () => {
  if (!navegador) return;
  e = await arrancarEntorno([], undefined, {
    SETOPS_DEMO: "si",
    SETOPS_DEMO_DB: path.join(carpeta, "demo.db"),
    SETOPS_DEMO_PUERTO: "0",
    // Una semana basta: los cultivos cerrados de la demo ya tienen clima que comparar en su informe y
    // actividad del micelio. Con los 60 de fábrica la siembra agotaba el plazo de arranque de la web.
    SETOPS_DEMO_DIAS: "7",
    SETOPS_DEMO_REINICIO: "no",
  });
});

afterAll(async () => {
  for (const c of contextos) await c.close();
  await navegador?.close();
  await e?.parar();
  rmSync(carpeta, { recursive: true, force: true });
});

async function pagina(ancho: number): Promise<Page> {
  const contexto = await navegador!.newContext({ viewport: { width: ancho, height: ancho < 500 ? 844 : 1200 }, locale: "es-ES" });
  contextos.push(contexto);
  return contexto.newPage();
}

interface Figura {
  izq: number;
  arriba: number;
  ancho: number;
  alto: number;
  /** Lo que mide en pantalla la letra del primer rótulo del dibujo que se ve. */
  letra: number | null;
}

/** Las gráficas visibles de un contenedor, y lo que mide él. */
async function medir(p: Page, selector: string): Promise<{ ancho: number; desborda: boolean; figuras: Figura[] }> {
  return p.evaluate((sel) => {
    const caja = document.querySelector(sel);
    if (!caja) throw new Error(`No hay ${sel}`);
    const figuras = [...caja.querySelectorAll("figure")]
      .map((f) => {
        const r = f.getBoundingClientRect();
        const svg = [...f.querySelectorAll<SVGSVGElement>("svg[viewBox]")].find((s) => s.getBoundingClientRect().width > 100);
        const eje = svg?.querySelector("text");
        const letra = svg && eje ? (parseFloat(getComputedStyle(eje).fontSize) * svg.getBoundingClientRect().width) / svg.viewBox.baseVal.width : null;
        return { izq: Math.round(r.left), arriba: Math.round(r.top + window.scrollY), ancho: Math.round(r.width), alto: Math.round(r.height), letra };
      })
      .filter((f) => f.ancho > 0);
    return {
      ancho: Math.round(caja.getBoundingClientRect().width),
      desborda: document.documentElement.scrollWidth > window.innerWidth,
      figuras,
    };
  }, selector);
}

/** Cuántas gráficas hay en cada fila, de arriba abajo. */
function filas(figuras: Figura[]): number[] {
  const porFila = new Map<number, number>();
  for (const f of figuras) porFila.set(f.arriba, (porFila.get(f.arriba) ?? 0) + 1);
  return [...porFila.entries()].sort((a, b) => a[0] - b[0]).map(([, n]) => n);
}

/** Lo que ocupa cada fila de su contenedor (0 a 1), sin contar los huecos entre gráficas. */
function ocupacion(figuras: Figura[], ancho: number): number[] {
  const porFila = new Map<number, number>();
  for (const f of figuras) porFila.set(f.arriba, (porFila.get(f.arriba) ?? 0) + f.ancho);
  return [...porFila.entries()].sort((a, b) => a[0] - b[0]).map(([, suma]) => suma / ancho);
}

/** Rótulos a 12 px (con medio de margen) en todas las gráficas medidas. */
function esperarLetra(figuras: Figura[], donde: string): void {
  for (const f of figuras) {
    expect(f.letra, `${donde}: la gráfica tiene ejes`).not.toBeNull();
    expect(f.letra!, `${donde}: letra de los ejes en px`).toBeGreaterThan(11.4);
    expect(f.letra!, `${donde}: letra de los ejes en px`).toBeLessThan(12.6);
  }
}

describe.skipIf(!navegador)("las gráficas en pantallas anchas", () => {
  it("/graficas a 2560 px: humedad, temperatura y CO₂ en una fila que llena el ancho", async () => {
    const p = await pagina(2560);
    await p.goto(`${e.url}/graficas`);
    const m = await medir(p, '[data-graficas="series"]');
    expect(m.figuras.length).toBe(3);
    expect(filas(m.figuras)).toEqual([3]);
    expect(ocupacion(m.figuras, m.ancho)[0]).toBeGreaterThan(0.95);
    expect(m.desborda).toBe(false);
    esperarLetra(m.figuras, "/graficas a 2560");
    // Las de una fila miden lo mismo: sus ejes del tiempo quedan alineados.
    expect(new Set(m.figuras.map((f) => f.ancho)).size).toBe(1);
  });

  it("/graficas a 1920 px: dos y la tercera estirada hasta su tope, no en media fila", async () => {
    const p = await pagina(1920);
    await p.goto(`${e.url}/graficas`);
    const m = await medir(p, '[data-graficas="series"]');
    expect(filas(m.figuras)).toEqual([2, 1]);
    const sola = m.figuras[2];
    expect(sola.ancho).toBeGreaterThan(m.figuras[0].ancho);
    expect(sola.ancho).toBeLessThanOrEqual(TOPE);
    expect(sola.ancho / m.ancho).toBeGreaterThan(0.7);
    esperarLetra(m.figuras, "/graficas a 1920");
  });

  for (const ancho of [1280, 390]) {
    it(`/graficas a ${ancho} px: una por fila, sin desbordar`, async () => {
      const p = await pagina(ancho);
      await p.goto(`${e.url}/graficas`);
      const m = await medir(p, '[data-graficas="series"]');
      expect(filas(m.figuras)).toEqual([1, 1, 1]);
      expect(m.desborda).toBe(false);
      for (const f of m.figuras) expect(f.ancho).toBeLessThanOrEqual(TOPE);
      esperarLetra(m.figuras, `/graficas a ${ancho}`);
    });
  }

  /** La gráfica que va sola: qué variante se ve, lo que mide su dibujo y lo que mide su sección. */
  async function medirSola(p: Page, figura: string) {
    return p.locator(figura).evaluate((f) => {
      const visibles = [...f.querySelectorAll<HTMLElement>("[data-variante]")].filter((v) => v.getBoundingClientRect().width > 0);
      const svg = visibles[0].querySelector("svg")!;
      const r = svg.getBoundingClientRect();
      const letras = [...svg.querySelectorAll("text")].map((t) => (parseFloat(getComputedStyle(t).fontSize) * r.width) / svg.viewBox.baseVal.width);
      const padre = getComputedStyle(f.parentElement!);
      return {
        variantes: visibles.map((v) => v.dataset.variante),
        ancho: f.getBoundingClientRect().width,
        hueco: f.parentElement!.clientWidth - parseFloat(padre.paddingLeft) - parseFloat(padre.paddingRight),
        alto: r.height,
        letras,
        desborda: document.documentElement.scrollWidth > window.innerWidth,
      };
    });
  }

  /** Las tres páginas con una gráfica sola en su sección, y su figura. */
  async function solas(p: Page): Promise<{ ruta: string; figura: string }[]> {
    await p.goto(`${e.url}/estaciones`);
    const estacion = /\/estaciones\/(\d+)/.exec((await p.locator('a[href*="/estaciones/"]').first().getAttribute("href")) ?? "")?.[1];
    expect(estacion).toBeTruthy();
    // El primer cultivo de /rendimiento con actividad del micelio calculada.
    await p.goto(`${e.url}/rendimiento`);
    const informes = await p.locator('a[href*="/cultivos/"][href$="/informe"]').evaluateAll((as) => as.map((a) => a.getAttribute("href")!));
    let micelio: string | null = null;
    for (const informe of informes) {
      const ruta = informe.replace(/\/informe$/, "/rendimiento");
      await p.goto(new URL(ruta, e.url).href);
      if ((await p.locator('figure[data-magnitud="micelio"]').count()) > 0) {
        micelio = ruta;
        break;
      }
    }
    expect(micelio, "algún cultivo de la demo trae la actividad del micelio").not.toBeNull();
    return [
      { ruta: "/graficas?m=humedad", figura: '[data-graficas="series"] figure' },
      { ruta: `/estaciones/${estacion}/registro`, figura: 'figure[data-grafica-lineas="wifi"]' },
      { ruta: micelio!, figura: 'figure[data-magnitud="micelio"]' },
    ];
  }

  it("una gráfica sola en su sección: a 2560 px llena el ancho, con 400–500 px de alto y rótulos a 12 px", async () => {
    const p = await pagina(2560);
    for (const { ruta, figura } of await solas(p)) {
      await p.goto(new URL(ruta, e.url).href);
      const m = await medirSola(p, figura);
      expect(m.variantes, ruta).toEqual(["panoramica"]);
      expect(m.ancho, ruta).toBeGreaterThan(TOPE);
      expect(m.ancho / m.hueco, ruta).toBeGreaterThan(0.98);
      expect(m.alto, ruta).toBeGreaterThan(400);
      expect(m.alto, ruta).toBeLessThan(500);
      expect(m.letras.length, ruta).toBeGreaterThan(0);
      for (const letra of m.letras) {
        expect(letra, ruta).toBeGreaterThan(11.4);
        expect(letra, ruta).toBeLessThan(12.6);
      }
      expect(m.desborda, ruta).toBe(false);
    }
  });

  it("una gráfica sola en el portátil y en el móvil: el dibujo de siempre", async () => {
    for (const [ancho, variante] of [
      [1280, "ancha"],
      [390, "estrecha"],
    ] as const) {
      const p = await pagina(ancho);
      await p.goto(`${e.url}/graficas?m=humedad`);
      const m = await medirSola(p, '[data-graficas="series"] figure');
      expect(m.variantes, `a ${ancho}`).toEqual([variante]);
      expect(m.ancho).toBeLessThanOrEqual(TOPE);
    }
    // Una página ancha con el índice al lado: la figura no llega al tope y no se aplana.
    const p = await pagina(1600);
    const wifi = (await solas(p))[1];
    await p.goto(new URL(wifi.ruta, e.url).href);
    const m = await medirSola(p, wifi.figura);
    expect(m.variantes).toEqual(["ancha"]);
    expect(m.ancho / m.hueco).toBeGreaterThan(0.98);
  });

  it("la panorámica se lee con el puntero y se acerca arrastrando", async () => {
    const p = await pagina(2560);
    await p.goto(`${e.url}/graficas?m=humedad`, { waitUntil: "networkidle" });
    const lienzo = p.locator('[data-graficas="series"] [data-variante="panoramica"]');
    const caja = (await lienzo.locator("svg").first().boundingBox())!;
    const y = caja.y + caja.height / 2;
    await p.mouse.move(caja.x + caja.width * 0.4, y);
    const linea = (await lienzo.locator('span[aria-hidden="true"] line').boundingBox())!;
    expect(Math.abs((linea.x - caja.x) / caja.width - 0.4)).toBeLessThan(0.02);
    await p.mouse.down();
    await p.mouse.move(caja.x + caja.width * 0.7, y, { steps: 8 });
    await p.mouse.up();
    await p.waitForURL((u) => u.searchParams.has("z"));
    const [desde, hasta] = new URL(p.url()).searchParams.get("z")!.split("-").map(Number);
    expect(hasta - desde).toBeGreaterThan(5 * 3600);
    expect(hasta - desde).toBeLessThan(10 * 3600);
  });

  it("«Comparar cajas» a 2560 px: las tres de la última hora en una fila", async () => {
    const p = await pagina(2560);
    await p.goto(`${e.url}/estaciones`);
    const m = await medir(p, "[data-graficas-cajas]");
    expect(filas(m.figuras)).toEqual([3]);
    expect(ocupacion(m.figuras, m.ancho)[0]).toBeGreaterThan(0.95);
    esperarLetra(m.figuras, "Comparar cajas a 2560");
  });

  it("/rendimiento a 2560 px: las curvas de cosecha y las cosechas en el tiempo, a la par", async () => {
    const p = await pagina(2560);
    await p.goto(`${e.url}/rendimiento`);
    const m = await medir(p, '[data-graficas="pareja"]');
    expect(m.figuras.length).toBe(2);
    expect(filas(m.figuras)).toEqual([2]);
    expect(ocupacion(m.figuras, m.ancho)[0]).toBeGreaterThan(0.9);
    esperarLetra(m.figuras, "/rendimiento a 2560");
    const estrecho = await pagina(1280);
    await estrecho.goto(`${e.url}/rendimiento`);
    expect(filas((await medir(estrecho, '[data-graficas="pareja"]')).figuras)).toEqual([1, 1]);
  });

  it("el informe de un cultivo a 2560 px: sus tres gráficas de clima en una fila", async () => {
    const p = await pagina(2560);
    // «Cultivo a cultivo» de /rendimiento enlaza el informe de cada cultivo cerrado.
    await p.goto(`${e.url}/rendimiento`);
    // El primero con clima que comparar.
    const informes = await p
      .locator('a[href*="/cultivos/"][href$="/informe"]')
      .evaluateAll((as) => as.map((a) => a.getAttribute("href")!));
    expect(informes.length).toBeGreaterThan(0);
    let conClima = false;
    for (const informe of informes) {
      await p.goto(new URL(informe, e.url).href);
      conClima = (await p.locator('[data-graficas="informe"] figure').count()) > 0;
      if (conClima) break;
    }
    expect(conClima, "algún informe de la demo trae las gráficas de clima").toBe(true);
    const m = await medir(p, '[data-graficas="informe"]');
    expect(filas(m.figuras)).toEqual([3]);
    expect(ocupacion(m.figuras, m.ancho)[0]).toBeGreaterThan(0.95);
  });

  it("el histórico de una caja: con cuatro gráficas, nunca tres y una; ninguna fila a medias", async () => {
    // De 1680 a 2400 px cabrían tres por fila y el VPD se quedaría solo.
    for (const ancho of [1280, 1680, 1920, 2200, 2400, 2560]) {
      const p = await pagina(ancho);
      await p.goto(`${e.url}/estaciones`);
      const estacion = await p.locator('a[href*="/estaciones/"]').first().getAttribute("href");
      const id = /\/estaciones\/(\d+)/.exec(estacion ?? "")?.[1];
      expect(id).toBeTruthy();
      await p.goto(`${e.url}/estaciones/${id}/historico`);
      const m = await medir(p, '[data-graficas="historico"]');
      expect(m.figuras.length, `histórico a ${ancho}`).toBe(4);
      const reparto = filas(m.figuras);
      expect([[4], [2, 2], [1, 1, 1, 1]], `histórico a ${ancho}: ${reparto.join("+")}`).toContainEqual(reparto);
      for (const parte of ocupacion(m.figuras, m.ancho)) expect(parte, `histórico a ${ancho}`).toBeGreaterThan(0.9);
      esperarLetra(m.figuras, `histórico a ${ancho}`);
      await p.context().close();
    }
  });

  it("con tres por fila, leer una gráfica marca el instante en las otras dos y arrastrar acerca", async () => {
    const p = await pagina(2560);
    await p.goto(`${e.url}/graficas`, { waitUntil: "networkidle" });
    const lienzos = p.locator('[data-graficas="series"] figure [data-variante="ancha"]');
    expect(await lienzos.count()).toBe(3);
    const caja = (await lienzos.nth(0).boundingBox())!;
    const y = caja.y + caja.height / 2;
    await p.mouse.move(caja.x + caja.width * 0.4, y);
    await p.waitForFunction(() => document.querySelectorAll('[data-graficas="series"] [data-cursor-compartido]').length >= 2);
    // El instante compartido cae en el mismo sitio de cada gráfica.
    const reflejos = await p.evaluate(() =>
      [...document.querySelectorAll<HTMLElement>('[data-graficas="series"] [data-cursor-compartido]')]
        .filter((c) => c.getBoundingClientRect().width > 0)
        .map((c) => {
          const linea = c.querySelector("line")!.getBoundingClientRect();
          const lienzo = c.closest("[data-variante]")!.getBoundingClientRect();
          return (linea.left - lienzo.left) / lienzo.width;
        }),
    );
    expect(reflejos.length).toBe(2);
    expect(Math.abs(reflejos[0] - 0.4)).toBeLessThan(0.02);
    expect(Math.abs(reflejos[1] - 0.4)).toBeLessThan(0.02);

    await p.mouse.down();
    await p.mouse.move(caja.x + caja.width * 0.7, y, { steps: 8 });
    await p.mouse.up();
    await p.waitForURL((u) => u.searchParams.has("z"));
    const [desde, hasta] = new URL(p.url()).searchParams.get("z")!.split("-").map(Number);
    expect(hasta).toBeGreaterThan(desde);
    // Unas 7 h de las 24 (el 30 % del ancho del dibujo, márgenes aparte).
    expect(hasta - desde).toBeGreaterThan(5 * 3600);
    expect(hasta - desde).toBeLessThan(10 * 3600);
  });
});
