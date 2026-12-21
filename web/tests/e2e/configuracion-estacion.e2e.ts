// «Configuración» de una estación sin ajustes escondidos (`npm run test:e2e`): con Chromium de
// Playwright sobre la web en modo demo.
//
// - a 1440 px, «Instalación» se ve abierta al cargar, con sus casillas, y el índice lateral marca
//   la sección que se está viendo al bajar hasta ella;
// - a 390 px, cada sección es un panel del acordeón con su resumen (el valor actual) junto al título;
// - las casillas de «Instalación» miden lo mismo (no encogen) y la «?» de «Autocalibración» va en la línea de su etiqueta;
// - en «Placa y composición › Sensores», la fila de un sensor opcional sin configurar enlaza a
//   «Configuración › Instalación», y el enlace la abre (también en el móvil, donde va plegada);
// - en «Placa y composición › Cambiar la composición», las salidas sin declarar salen abiertas y
//   las declaradas plegadas con su resumen; lo que manda el formulario es lo mismo abiertas o
//   plegadas; una salida cambiada queda abierta y marcada, y «Deshacer cambios» la devuelve.
//
// Si no hay Chromium instalado (`npx playwright install chromium`), se salta.

import { mkdtempSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { type Browser, type Locator, type Page } from "playwright-core";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { abrirNavegador } from "./navegador";
import { arrancarEntorno, type EntornoE2E } from "./entorno";

const navegador: Browser | null = await abrirNavegador(import.meta.url);

const carpeta = mkdtempSync(path.join(os.tmpdir(), "setops-e2e-configuracion-"));
const BASE_DEMO = path.join(carpeta, "demo.db");
let e: EntornoE2E;
let estacion = 0;

beforeAll(async () => {
  if (!navegador) return;
  e = await arrancarEntorno([], undefined, {
    SETOPS_DEMO: "si",
    SETOPS_DEMO_DB: BASE_DEMO,
    SETOPS_DEMO_PUERTO: "0",
    SETOPS_DEMO_DIAS: "3",
    SETOPS_DEMO_REINICIO: "no",
  });
  const db = new DatabaseSync(BASE_DEMO, { readOnly: true });
  try {
    estacion = (db.prepare("SELECT id FROM estaciones ORDER BY id").get() as { id: number }).id;
  } finally {
    db.close();
  }
}, 600_000);

afterAll(async () => {
  await navegador?.close();
  await e?.parar();
  rmSync(carpeta, { recursive: true, force: true });
});

async function conVentana<T>(ancho: number, alto: number, hacer: (p: Page) => Promise<T>, movil = false): Promise<T> {
  const contexto = await navegador!.newContext({ viewport: { width: ancho, height: alto }, isMobile: movil, hasTouch: movil, locale: "es-ES" });
  contexto.setDefaultTimeout(15_000);
  try {
    return await hacer(await contexto.newPage());
  } finally {
    await contexto.close();
  }
}

const ruta = () => `${e.url}/estaciones/${estacion}/configuracion`;

describe("Configuración de una estación", () => {
  it.skipIf(!navegador)("a 1440 px, «Instalación» se ve abierta al cargar y el índice marca la sección visible", { timeout: 120_000 }, async () => {
    await conVentana(1440, 900, async (p) => {
      await p.goto(ruta(), { waitUntil: "networkidle" });
      const seccion = p.locator("section#instalacion");
      // Abierta: su título y sus casillas se ven sin tocar nada (el resumen del acordeón, no).
      await seccion.scrollIntoViewIfNeeded();
      expect(await seccion.locator("h2").first().isVisible()).toBe(true);
      expect(await p.locator('details[data-plegable="instalacion"] > summary').isVisible()).toBe(false);
      expect(await p.locator("#ajuste-autocalibracion").isVisible()).toBe(true);
      // El índice lateral la lleva y la marca al llegar a ella.
      const enlace = p.locator('[data-indice-lateral] a[data-indice="instalacion"]');
      expect(await enlace.isVisible()).toBe(true);
      await enlace.click();
      await expect.poll(() => enlace.getAttribute("aria-current")).toBe("location");
      // Y deja de marcarla al volver arriba.
      await p.evaluate(() => window.scrollTo(0, 0));
      await expect.poll(() => enlace.getAttribute("aria-current")).toBeNull();
    });
  });

  it.skipIf(!navegador)("a 390 px, cada sección es un panel del acordeón con su resumen; «Instalación» va plegada", { timeout: 120_000 }, async () => {
    await conVentana(
      390,
      844,
      async (p) => {
        await p.goto(ruta(), { waitUntil: "networkidle" });
        const paneles = p.locator("details[data-plegable][data-solo-estrecho]");
        const cuantos = await paneles.count();
        expect(cuantos).toBeGreaterThan(5);
        for (let i = 0; i < cuantos; i++) {
          const resumen = paneles.nth(i).locator(":scope > summary [data-resumen-plegable]");
          expect(await resumen.isVisible(), (await paneles.nth(i).getAttribute("data-plegable")) ?? undefined).toBe(true);
          expect((await resumen.textContent())?.trim()).toBeTruthy();
        }
        const instalacion = p.locator('details[data-plegable="instalacion"]');
        expect(await instalacion.evaluate((d) => (d as HTMLDetailsElement).open)).toBe(false);
        expect(await instalacion.locator(":scope > summary").textContent()).toMatch(/calentador/);
        expect(await p.locator("#ajuste-autocalibracion").isVisible()).toBe(false);
      },
      true,
    );
  });

  for (const [ancho, alto, movil] of [
    [1440, 900, false],
    [390, 844, true],
  ] as const) {
    it.skipIf(!navegador)(`a ${ancho} px, las casillas de «Instalación» miden lo mismo y la «?» va en la línea de su etiqueta`, { timeout: 120_000 }, async () => {
      await conVentana(
        ancho,
        alto,
        async (p) => {
          await p.goto(ruta(), { waitUntil: "networkidle" });
          if (movil) await p.locator('details[data-plegable="instalacion"] > summary').click();
          const casillas = p.locator('section#instalacion input[type="checkbox"]');
          expect(await casillas.count()).toBeGreaterThan(2);
          const medidas = await casillas.evaluateAll((l) =>
            l.map((c) => {
              const r = c.getBoundingClientRect();
              return `${Math.round(r.width)}x${Math.round(r.height)}`;
            }),
          );
          expect(new Set(medidas).size, medidas.join(" ")).toBe(1);
          // La «?» de «Autocalibración», junto a su etiqueta y no en una línea aparte.
          const et = await p.locator('label[for="ajuste-autocalibracion"]').boundingBox();
          const ayuda = await p.locator('[data-ayuda-termino="autocalibracion-co2"] button').boundingBox();
          expect(et && ayuda).toBeTruthy();
          const centro = (b: { y: number; height: number }) => b.y + b.height / 2;
          expect(Math.abs(centro(ayuda!) - centro(et!))).toBeLessThanOrEqual(Math.max(et!.height, ayuda!.height) / 2);
          expect(ayuda!.x).toBeGreaterThanOrEqual(et!.x + et!.width - 1);
        },
        movil,
      );
    });

    it.skipIf(!navegador)(`a ${ancho} px, «Activarlo en Instalación» de un sensor sin configurar abre la instalación`, { timeout: 120_000 }, async () => {
      await conVentana(
        ancho,
        alto,
        async (p) => {
          await p.goto(`${e.url}/estaciones/${estacion}/composicion`, { waitUntil: "networkidle" });
          const enlace = p.locator("[data-activar-sensor]").first();
          expect(await enlace.count(), "la caja de la demo tiene algún sensor opcional sin configurar").toBe(1);
          expect(await enlace.getAttribute("href")).toBe(`/estaciones/${estacion}/configuracion#instalacion`);
          await enlace.scrollIntoViewIfNeeded();
          await enlace.click();
          await p.waitForURL(`**/estaciones/${estacion}/configuracion#instalacion`);
          // En el móvil, el enlace despliega su panel (`AbrirPlegada`); en escritorio ya está abierta.
          if (movil) await expect.poll(() => p.locator('details[data-plegable="instalacion"]').evaluate((d) => (d as HTMLDetailsElement).open)).toBe(true);
          await expect.poll(() => p.locator("#ajuste-autocalibracion").isVisible()).toBe(true);
        },
        movil,
      );
    });
  }
});

describe("«Cambiar la composición» con las salidas plegadas (formulario-composicion.tsx)", () => {
  const abrirFormulario = async (p: Page) => {
    await p.goto(`${e.url}/estaciones/${estacion}/composicion`, { waitUntil: "networkidle" });
    const f = p.locator("form[data-composicion]");
    // Si la sección va plegada (el móvil), se abre: solo lo que contiene al formulario.
    await f.evaluate((el) => {
      for (let d = el.closest("details"); d; d = d.parentElement?.closest("details") ?? null) d.open = true;
    });
    return f;
  };
  const fichas = (f: Locator) =>
    f.locator("[data-salida-composicion]").evaluateAll((ds) =>
      (ds as HTMLDetailsElement[]).map((d) => ({
        id: d.dataset.salidaComposicion!,
        abierta: d.open,
        sinDeclarar: d.querySelector(":scope > summary [data-chip-sin-declarar]") !== null,
        cambiada: d.hasAttribute("data-cambiada"),
      })),
    );
  const enviado = (f: Locator) => f.evaluate((form: HTMLFormElement) => [...new FormData(form)].map(([k, v]) => `${k}=${String(v)}`));

  it.skipIf(!navegador)("en la demo (caja1), las sin declarar abiertas y las declaradas plegadas con su resumen; lo enviado no cambia al plegarlas", { timeout: 120_000 }, async () => {
    await conVentana(1440, 900, async (p) => {
      const f = await abrirFormulario(p);
      const estado = await fichas(f);
      expect(estado.some((s) => s.sinDeclarar), "la caja de la demo tiene alguna salida sin declarar").toBe(true);
      expect(estado.some((s) => !s.sinDeclarar), "y alguna declarada").toBe(true);
      for (const s of estado) expect(s.abierta, s.id).toBe(s.sinDeclarar);
      expect(await f.locator('[data-resumen-salida="luz"]').textContent()).toBe("Luz · GPIO 16 · MOSFET · tira LED de 5 V");
      expect(await f.locator('[data-resumen-salida="atomizador_a"]').textContent()).toBe("Atomizador A · GPIO 25 · sin declarar");
      // Plegada, lo de dentro no se ve; abierta, sí.
      expect(await f.locator("#composicion-modelo-luz").isVisible()).toBe(false);
      expect(await f.locator("#composicion-modelo-atomizador_a").isVisible()).toBe(true);

      // Lo que se manda, igual con todas abiertas, todas plegadas o como salen.
      const deEntrada = await enviado(f);
      expect(deEntrada).toContain("conmutador_luz=mosfet");
      expect(deEntrada).toContain("modelo_luz=");
      const todas = f.locator("[data-salida-composicion]");
      await todas.evaluateAll((ds) => (ds as HTMLDetailsElement[]).forEach((d) => (d.open = true)));
      expect(await enviado(f)).toEqual(deEntrada);
      await todas.evaluateAll((ds) => (ds as HTMLDetailsElement[]).forEach((d) => (d.open = false)));
      expect(await enviado(f)).toEqual(deEntrada);
    });
  });

  it.skipIf(!navegador)("una salida cambiada queda abierta y marcada; «Deshacer cambios» la devuelve a como estaba", { timeout: 120_000 }, async () => {
    await conVentana(1440, 900, async (p) => {
      const f = await abrirFormulario(p);
      const luz = f.locator('[data-salida-composicion="luz"]');
      const modelo = f.locator("#composicion-modelo-luz");
      await luz.locator(":scope > summary").click();
      const antes = await modelo.inputValue();
      await modelo.fill(`${antes} cambiada`);
      await p.locator("body").click({ position: { x: 1, y: 1 } });
      await expect.poll(() => luz.getAttribute("data-cambiada")).toBe("true");
      expect(await luz.evaluate((d: HTMLDetailsElement) => d.open)).toBe(true);
      expect(await luz.locator(":scope > summary").textContent()).toContain("sin aplicar");

      // Una sin declarar cambiada sigue abierta y marcada.
      const atomizador = f.locator('[data-salida-composicion="atomizador_a"]');
      await f.locator("#composicion-carga-atomizador_a").selectOption("atomizador");
      await expect.poll(() => atomizador.getAttribute("data-cambiada")).toBe("true");
      expect(await atomizador.evaluate((d: HTMLDetailsElement) => d.open)).toBe(true);

      await f.getByRole("button", { name: "Deshacer cambios" }).click();
      await expect.poll(() => luz.getAttribute("data-cambiada")).toBeNull();
      expect(await atomizador.getAttribute("data-cambiada")).toBeNull();
      expect(await modelo.inputValue()).toBe(antes);
      expect(await f.locator("#composicion-carga-atomizador_a").inputValue()).toBe("");
      // Cada una, como salió: la declarada, plegada; la sin declarar, abierta.
      await expect.poll(() => luz.evaluate((d: HTMLDetailsElement) => d.open)).toBe(false);
      expect(await atomizador.evaluate((d: HTMLDetailsElement) => d.open)).toBe(true);
    });
  });
});
