// «Ahora», «Diagnóstico» y `/estaciones` en pantallas anchas (`npm run test:e2e`): con Chromium
// de Playwright sobre dos cajas simuladas, una con sonda en el sustrato, a 2560, 1920 y 1280 px.
//
// - A 2560 px, cada salida y su estado se leen juntos (menos de 520 px del nombre al estado) en
//   «Ahora», en «Diagnóstico» y en las tarjetas de `/estaciones`.
// - A 2560 px, «Ahora» pone en fila el dibujo, el estado de la caja y las salidas, y las
//   acciones y el cultivo van en un lateral, a la derecha de la tarjeta.
// - A 2560 px, las teselas del sustrato van en la fila de las principales y miden lo mismo.
// - A 2560 px, las tarjetas de dos cajas en `/estaciones` ocupan casi todo el ancho.
// - A 1280 px, «Ahora» es el de antes: sin lateral (las acciones debajo), el estado junto al
//   dibujo y las salidas debajo, a lo ancho. A 1920 px nada se sale de la página.
// - A 1440 px, en una tarjeta estrecha (el catálogo, unos 370 px), el motivo de cada salida va
//   debajo de su nombre y en una línea; en `/estaciones`, donde hay sitio, en la del nombre.
//
// Con SETOPS_E2E_CAPTURAS=<carpeta>, deja una captura de cada página en cada ancho.
// Si no hay Chromium instalado (`npx playwright install chromium`), se salta.

import path from "node:path";
import { type Browser, type Page } from "playwright-core";
import { abrirNavegador } from "./navegador";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { arrancarEntorno, type EntornoE2E } from "./entorno";

const navegador: Browser | null = await abrirNavegador(import.meta.url);

/** Lo más que separa el nombre de una salida de su estado para leerlos juntos, en px. */
const JUNTOS = 520;
let e: EntornoE2E;
let sonda = 0;

beforeAll(async () => {
  if (!navegador) return;
  e = await arrancarEntorno([{ nombre: "sonda", sondaSustrato: true }, { nombre: "otra" }]);
  sonda = e.estaciones.sonda.id;
});

afterAll(async () => {
  await navegador?.close();
  await e?.parar();
});

async function abrir(ruta: string, ancho: number): Promise<{ p: Page; cerrar: () => Promise<void> }> {
  const ctx = await navegador!.newContext({ viewport: { width: ancho, height: Math.round((ancho * 9) / 16) }, locale: "es-ES" });
  const p = await ctx.newPage();
  await p.goto(`${e.url}${ruta}`, { waitUntil: "load" });
  await p.waitForLoadState("networkidle").catch(() => {});
  const destino = process.env.SETOPS_E2E_CAPTURAS;
  if (destino) await p.screenshot({ path: path.join(destino, `ancho-${ruta.replace(/\W+/g, "_")}-${ancho}.png`), fullPage: true });
  return { p, cerrar: () => ctx.close() };
}

/** De cada fila de salida a la vista: lo que hay del borde izquierdo del nombre al derecho del estado. */
async function separaciones(p: Page): Promise<{ salida: string | null; px: number; ancho: number }[]> {
  return p.locator("[data-fila-salida]").evaluateAll((filas) =>
    filas.map((li) => {
      const nombre = li.querySelector("[data-nombre-salida]")!.getBoundingClientRect();
      const estado = li.querySelector("[data-estado-texto]")!.getBoundingClientRect();
      return { salida: li.getAttribute("data-salida"), px: estado.right - nombre.left, ancho: li.getBoundingClientRect().width };
    }),
  );
}

async function sinDesborde(p: Page, ancho: number) {
  expect(await p.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(ancho);
}

describe("a 2560 px", () => {
  it.skipIf(!navegador)("«Ahora»: cada salida junto a su estado; dibujo, estado y salidas en fila, y las acciones en un lateral", { timeout: 120_000 }, async () => {
    const { p, cerrar } = await abrir(`/estaciones/${sonda}`, 2560);
    try {
      const filas = await separaciones(p);
      expect(filas.length).toBeGreaterThanOrEqual(4);
      for (const f of filas) expect(f.px, `${f.salida}: del nombre al estado`).toBeLessThan(JUNTOS);
      // Las salidas, en más de una columna.
      const columnas = await p.locator("#lista-salidas > li").evaluateAll((lis) => new Set(lis.map((li) => Math.round(li.getBoundingClientRect().left))).size);
      expect(columnas).toBeGreaterThanOrEqual(2);
      // Dibujo, estado y salidas, de izquierda a derecha y a la misma altura.
      const zonas = await p.locator("[data-ahora-caja]").evaluate((caja) =>
        ["figure[data-esquema-caja]", "[data-acciones-caja]", "[data-ahora-salidas]"].map((s) => {
          const r = caja.querySelector(s)!.getBoundingClientRect();
          return { izquierda: r.left, derecha: r.right, arriba: r.top };
        }),
      );
      expect(zonas[0].derecha).toBeLessThanOrEqual(zonas[1].izquierda);
      expect(zonas[1].derecha).toBeLessThanOrEqual(zonas[2].izquierda);
      expect(Math.abs(zonas[0].arriba - zonas[2].arriba)).toBeLessThan(4);
      // La tarjeta llega hasta las salidas: no queda una columna medio vacía a su derecha.
      const caja = (await p.locator("[data-ahora-caja]").boundingBox())!;
      expect(zonas[2].derecha).toBeGreaterThan(caja.x + caja.width - 2);
      // Las acciones y el cultivo, en un lateral a la derecha de la tarjeta, desde arriba.
      const tarjeta = (await p.locator('[data-grupo="ahora"]').boundingBox())!;
      for (const grupo of ["acciones", "cultivo"]) {
        const r = (await p.locator(`[data-grupo="${grupo}"]`).boundingBox())!;
        expect(r.x, `${grupo}: a la derecha de la tarjeta`).toBeGreaterThanOrEqual(tarjeta.x + tarjeta.width);
        expect(r.y + r.height, `${grupo}: junto a la tarjeta, no debajo`).toBeLessThanOrEqual(tarjeta.y + tarjeta.height + 400);
      }
      const acciones = (await p.locator('[data-grupo="acciones"]').boundingBox())!;
      expect(Math.abs(acciones.y - tarjeta.y)).toBeLessThan(4);
      expect(acciones.x + acciones.width).toBeGreaterThan(2560 - 60);
      await sinDesborde(p, 2560);
    } finally {
      await cerrar();
    }
  });

  it.skipIf(!navegador)("«Ahora»: las teselas del sustrato, en la fila de las principales y del mismo ancho", { timeout: 120_000 }, async () => {
    const { p, cerrar } = await abrir(`/estaciones/${sonda}`, 2560);
    try {
      const teselas = await p.locator("[data-medidas-caja] [data-medida]").evaluateAll((ts) =>
        ts.map((t) => {
          const r = t.getBoundingClientRect();
          return { arriba: r.top, ancho: r.width };
        }),
      );
      expect(teselas).toHaveLength(5);
      for (const t of teselas) {
        expect(Math.abs(t.arriba - teselas[0].arriba)).toBeLessThan(2);
        expect(Math.abs(t.ancho - teselas[0].ancho)).toBeLessThan(8);
        expect(t.ancho).toBeLessThan(2560 / 4);
      }
    } finally {
      await cerrar();
    }
  });

  it.skipIf(!navegador)("«Diagnóstico»: cada salida junto a su estado, con el detalle abierto", { timeout: 120_000 }, async () => {
    const { p, cerrar } = await abrir(`/estaciones/${sonda}/diagnostico`, 2560);
    try {
      const filas = await separaciones(p);
      expect(filas.length).toBeGreaterThanOrEqual(4);
      for (const f of filas) expect(f.px, `${f.salida}: del nombre al estado`).toBeLessThan(JUNTOS);
      expect(await p.locator("[data-fila-salida] details[open]").count()).toBe(filas.length);
      // El sustrato, en la fila de las principales.
      const arribas = await p.locator("[data-medidas-caja] > [data-medidas], [data-medidas-caja] > [data-medida-sustrato]").evaluateAll((gs) => gs.map((g) => g.getBoundingClientRect().top));
      expect(arribas).toHaveLength(2);
      expect(Math.abs(arribas[0] - arribas[1])).toBeLessThan(2);
      await sinDesborde(p, 2560);
    } finally {
      await cerrar();
    }
  });

  it.skipIf(!navegador)("`/estaciones`: las dos tarjetas ocupan el ancho y cada salida va junto a su estado", { timeout: 120_000 }, async () => {
    const { p, cerrar } = await abrir("/estaciones", 2560);
    try {
      const lista = (await p.locator("[data-rejilla-cajas]").boundingBox())!;
      const tarjetas = await p.locator("[data-rejilla-cajas] > li").evaluateAll((lis) => lis.map((li) => li.getBoundingClientRect().width));
      expect(tarjetas).toHaveLength(2);
      const ocupado = tarjetas.reduce((a, b) => a + b, 0) / lista.width;
      expect(ocupado, `las tarjetas ocupan el ${Math.round(ocupado * 100)} % del ancho`).toBeGreaterThan(0.9);
      const filas = await separaciones(p);
      expect(filas.length).toBeGreaterThanOrEqual(8);
      for (const f of filas) expect(f.px, `${f.salida}: del nombre al estado`).toBeLessThan(JUNTOS);
      await sinDesborde(p, 2560);
    } finally {
      await cerrar();
    }
  });
});

describe("a 1920 y a 1280 px", () => {
  it.skipIf(!navegador)("a 1920 px, las acciones siguen en el lateral y nada se sale de la página", { timeout: 120_000 }, async () => {
    const { p, cerrar } = await abrir(`/estaciones/${sonda}`, 1920);
    try {
      const tarjeta = (await p.locator('[data-grupo="ahora"]').boundingBox())!;
      const acciones = (await p.locator('[data-grupo="acciones"]').boundingBox())!;
      expect(acciones.x).toBeGreaterThanOrEqual(tarjeta.x + tarjeta.width);
      for (const f of await separaciones(p)) expect(f.px, `${f.salida}: del nombre al estado`).toBeLessThan(JUNTOS + 80);
      await sinDesborde(p, 1920);
    } finally {
      await cerrar();
    }
  });

  it.skipIf(!navegador)("a 1280 px, «Ahora» como antes: las acciones debajo de la tarjeta, el estado junto al dibujo y las salidas debajo", { timeout: 120_000 }, async () => {
    const { p, cerrar } = await abrir(`/estaciones/${sonda}`, 1280);
    try {
      const tarjeta = (await p.locator('[data-grupo="ahora"]').boundingBox())!;
      const acciones = (await p.locator('[data-grupo="acciones"]').boundingBox())!;
      expect(acciones.y).toBeGreaterThanOrEqual(tarjeta.y + tarjeta.height);
      const dibujo = (await p.locator("[data-ahora-caja] figure[data-esquema-caja]").boundingBox())!;
      const estado = (await p.locator("[data-acciones-caja]").boundingBox())!;
      const salidas = (await p.locator("[data-ahora-salidas]").boundingBox())!;
      expect(estado.x).toBeGreaterThanOrEqual(dibujo.x + dibujo.width);
      expect(Math.abs(estado.y - dibujo.y)).toBeLessThan(4);
      expect(salidas.y).toBeGreaterThanOrEqual(dibujo.y + dibujo.height);
      // El sustrato, en su fila bajo las principales.
      const arribas = await p.locator("[data-medidas-caja] > *").evaluateAll((gs) => gs.map((g) => g.getBoundingClientRect().top));
      expect(arribas).toHaveLength(2);
      expect(arribas[1]).toBeGreaterThan(arribas[0] + 20);
      for (const f of await separaciones(p)) expect(f.px, `${f.salida}: del nombre al estado`).toBeLessThan(JUNTOS);
      await sinDesborde(p, 1280);
    } finally {
      await cerrar();
    }
  });
});

describe("a 1440 px, el motivo de cada salida según el hueco de su lista", () => {
  /** De cada salida: si su motivo va debajo del nombre, cuántos renglones ocupa y lo que mide su lista. */
  async function motivos(p: Page): Promise<{ salida: string | null; debajo: boolean; renglones: number; lista: number }[]> {
    return p.locator("[data-fila-salida]").evaluateAll((filas) =>
      filas.map((li) => {
        const nombre = li.querySelector("[data-nombre-salida]")!.getBoundingClientRect();
        const resumen = li.querySelector("[data-motivo-breve] > summary")!;
        const texto = document.createRange();
        texto.selectNodeContents(resumen);
        const arribas = new Set([...texto.getClientRects()].filter((r) => r.width > 0).map((r) => Math.round(r.top / 8)));
        return {
          salida: li.getAttribute("data-salida"),
          debajo: resumen.getBoundingClientRect().top >= nombre.bottom - 2,
          renglones: arribas.size,
          lista: li.parentElement!.getBoundingClientRect().width,
        };
      }),
    );
  }

  it.skipIf(!navegador)("en una tarjeta estrecha, debajo del nombre y sin partirse", { timeout: 120_000 }, async () => {
    const { p, cerrar } = await abrir("/referencia/componentes/estado-estacion", 1440);
    try {
      const filas = await motivos(p);
      expect(filas.length).toBeGreaterThanOrEqual(4);
      for (const f of filas) {
        expect(f.lista, `${f.salida}: ancho de la lista`).toBeLessThan(400);
        expect(f.debajo, `${f.salida}: el motivo, debajo del nombre`).toBe(true);
        expect(f.renglones, `${f.salida}: renglones del motivo`).toBe(1);
      }
      await sinDesborde(p, 1440);
    } finally {
      await cerrar();
    }
  });

  it.skipIf(!navegador)("en las tarjetas de `/estaciones`, con sitio, en la línea del nombre", { timeout: 120_000 }, async () => {
    const { p, cerrar } = await abrir("/estaciones", 1440);
    try {
      const filas = await motivos(p);
      expect(filas.length).toBeGreaterThanOrEqual(8);
      for (const f of filas) expect(f.debajo, `${f.salida}: el motivo, en la línea del nombre`).toBe(false);
    } finally {
      await cerrar();
    }
  });
});
