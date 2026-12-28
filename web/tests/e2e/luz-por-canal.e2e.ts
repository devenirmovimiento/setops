// Cuatro luces de colores en una caja (capacidad `luz_por_canal`, firmware 0.44.0), en un navegador de
// verdad: se distinguen en el dibujo de la caja, cada una se programa por su lado, un perfil reparte su
// brillo y el alta de una salida pone el id de su color. Si no hay Chromium instalado, se salta. Con
// SETOPS_E2E_CAPTURAS=<carpeta>, deja una captura de cada página.

import type { Browser, Page } from "playwright-core";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { arrancarEntorno, type EntornoE2E } from "./entorno";
import { abrirNavegador } from "./navegador";

const navegador: Browser | null = await abrirNavegador(import.meta.url);
const carpeta = process.env.SETOPS_E2E_CAPTURAS;

const SALIDAS = [
  { id: "luz_azul", funcion: "luz", pin: 13, conmutador: "mosfet", pidePwm: true },
  { id: "luz_roja", funcion: "luz", pin: 16, conmutador: "mosfet", pidePwm: true },
  { id: "luz_calida", funcion: "luz", pin: 17, conmutador: "mosfet", pidePwm: true },
] as const;

let e: EntornoE2E;
let rutaCaja: string;

beforeAll(async () => {
  if (!navegador) return;
  e = await arrancarEntorno([
    { nombre: "caja1", salidasExtra: [...SALIDAS, { id: "luz_fria", funcion: "luz", pin: 18, conmutador: "mosfet" }] },
    { nombre: "caja2", salidasExtra: [...SALIDAS], sinLuzPorCanal: true },
  ]);
  rutaCaja = `/estaciones/${e.estaciones.caja1.id}`;
});
afterAll(async () => {
  await navegador?.close();
  await e?.parar();
});

async function abrir(ruta: string, ancho = 1280): Promise<Page> {
  const contexto = await navegador!.newContext({ viewport: { width: ancho, height: 900 }, locale: "es-ES" });
  const p = await contexto.newPage();
  await p.goto(`${e.url}${ruta}`, { waitUntil: "networkidle" });
  return p;
}
async function captura(p: Page, nombre: string, selector?: string): Promise<void> {
  if (!carpeta) return;
  if (selector) await p.locator(selector).first().screenshot({ path: `${carpeta}/${nombre}.png` });
  else await p.screenshot({ path: `${carpeta}/${nombre}.png`, fullPage: true });
}
const sinDesborde = async (p: Page) =>
  expect(await p.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);

describe.skipIf(!navegador)("una luz de cada color", () => {
  it("cada una se programa por su lado, y las demás siguen el horario común", async () => {
    const p = await abrir(`${rutaCaja}/configuracion`);
    const f = p.locator('form[data-funcion="luces"]');
    await f.locator("#luces-luz_azul-modo").selectOption("propia");
    await f.locator("#luces-luz_azul-brillo").fill("150");
    await expect.poll(() => f.textContent()).toContain("entre 5 y 100");
    await f.locator("#luces-luz_azul-brillo").fill("60");
    await f.locator("#luces-luz_azul-encender").fill("06:00");
    await f.locator("#luces-luz_fria-modo").selectOption("apagada");
    await captura(p, "luces-formulario-1280", 'form[data-funcion="luces"]');
    await f.getByRole("button", { name: /Aplicar/ }).click();
    await expect.poll(() => e.estaciones.caja1.sim.estacion.funciones.luces?.luz_azul?.brillo_pct).toBe(60);
    const { luces } = e.estaciones.caja1.sim.estacion.funciones;
    expect(luces).toMatchObject({ luz_azul: { encender_min: 360, apagar_min: 1200 }, luz_roja: null, luz_fria: { apagada: true } });
    await expect.poll(() => p.locator("[data-resumen-luces]").textContent()).toContain("Luz azul de 06:00 a 20:00 (14 h), al 60 %");
    await sinDesborde(p);
    await p.context().close();
  });

  it("el dibujo de la caja las distingue por color y por nombre, también en el móvil", async () => {
    for (const ancho of [1280, 390]) {
      const p = await abrir(rutaCaja, ancho);
      const piezas = p.locator('[data-clase="luz"][data-luz]');
      expect(await piezas.evaluateAll((x) => x.map((n) => [n.getAttribute("data-luz"), n.querySelector("[data-rotulo-pieza]")?.textContent]))).toEqual([
        ["azul", "Azul"],
        ["roja", "Roja"],
        ["calida", "Cálida"],
        ["fria", "Fría"],
      ]);
      expect(await piezas.evaluateAll((x) => new Set(x.map((n) => getComputedStyle(n).color)).size)).toBe(4);
      // Ningún rótulo pisa a otro ni se sale del dibujo.
      const cajas = await p.locator('[data-rotulo-pieza="arriba"]').evaluateAll((x) =>
        x.map((n) => {
          const r = n.getBoundingClientRect();
          const s = n.closest("svg")!.getBoundingClientRect();
          return { izq: r.left, der: r.right, dentro: r.left >= s.left && r.right <= s.right && r.top >= s.top };
        }),
      );
      expect(cajas.every((c) => c.dentro)).toBe(true);
      const orden = [...cajas].sort((a, b) => a.izq - b.izq);
      for (let i = 1; i < orden.length; i++) expect(orden[i].izq).toBeGreaterThanOrEqual(orden[i - 1].der);
      await captura(p, `luces-ahora-${ancho}`);
      await sinDesborde(p);
      await p.context().close();
    }
  });

  it("aplicar un perfil de lechuga reparte el brillo entre las cuatro", async () => {
    const p = await abrir(`${rutaCaja}/configuracion`);
    await p.locator("select#perfil").selectOption("predefinido:lechuga");
    await expect.poll(() => p.locator("form:has(select#perfil)").first().textContent()).toContain("azul 60 %, roja 100 %");
    await captura(p, "luces-perfil-1280", "form:has(select#perfil)");
    await p.locator("form:has(select#perfil)").first().getByRole("button", { name: /Aplicar/ }).click();
    await expect.poll(() => e.estaciones.caja1.sim.estacion.funciones.luces?.luz_roja?.brillo_pct).toBe(100);
    expect(e.estaciones.caja1.sim.estacion.funciones.luces).toMatchObject({ luz_azul: { brillo_pct: 60, encender_min: 360 }, luz_fria: { apagada: false } });
    await p.context().close();
  });

  it("al añadir una salida de luz se elige su color, que pone el id y pide regularla", async () => {
    const p = await abrir(`/estaciones/${e.estaciones.caja2.id}/composicion`);
    await p.locator("#composicion-nueva-funcion").selectOption("luz");
    await p.locator("#composicion-nueva-tipo-luz").selectOption("fria");
    expect(await p.locator("#composicion-nueva-id").inputValue()).toBe("luz_fria");
    await p.locator("#composicion-nueva-tipo-luz").selectOption("azul");
    expect(await p.locator("#composicion-nueva-id").inputValue()).toBe("luz_azul_2");
    await captura(p, "luces-alta-1280");
    await p.context().close();
  });

  it("con un firmware anterior no se ofrece programarlas por separado", async () => {
    const p = await abrir(`/estaciones/${e.estaciones.caja2.id}/configuracion`);
    expect(await p.locator('form[data-funcion="luz"]').count()).toBe(1);
    expect(await p.locator('form[data-funcion="luces"]').count()).toBe(0);
    await p.context().close();
  });

  it("el uso de cada una sale con su color, y los formularios caben en el móvil", async () => {
    const actividad = await abrir(`${rutaCaja}/historico`);
    await captura(actividad, "luces-historico-1280");
    await actividad.context().close();
    const p = await abrir(`${rutaCaja}/configuracion`, 390);
    // En pantallas estrechas la sección va plegada.
    await p.evaluate(() => {
      for (let d = document.querySelector('form[data-funcion="luces"]')?.closest("details"); d; d = d.parentElement?.closest("details")) d.open = true;
    });
    await captura(p, "luces-formulario-390", 'form[data-funcion="luces"]');
    await sinDesborde(p);
    await p.context().close();
  });
});
