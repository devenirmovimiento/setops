// La luz regulada por PWM y la potencia de cada ventilador (capacidades `luz_regulable` y
// `potencia_propia`, firmware 0.34.0), en un navegador de verdad contra la web compilada: se
// declaran en «Placa y composición», se ajustan en «Configuración», «Ahora» dice el brillo y por
// qué se apaga, y una caja de firmware anterior no ofrece nada de esto. Si no hay Chromium
// instalado, se salta. Con SETOPS_E2E_CAPTURAS=<carpeta>, deja una captura de cada página.

import type { Browser, Page } from "playwright-core";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { arrancarEntorno, type EntornoE2E } from "./entorno";
import { abrirNavegador } from "./navegador";

const navegador: Browser | null = await abrirNavegador(import.meta.url);
const carpeta = process.env.SETOPS_E2E_CAPTURAS;

const SALIDAS = [
  { id: "luz_1", funcion: "luz", pin: 13, conmutador: "mosfet", pidePwm: true },
  { id: "foco", funcion: "luz", pin: 14, conmutador: "rele", calienta: true },
  { id: "aire", funcion: "recirculacion", pin: 16, conmutador: "mosfet", pidePwm: true },
] as const;

let e: EntornoE2E;

beforeAll(async () => {
  if (!navegador) return;
  e = await arrancarEntorno([
    { nombre: "caja1", salidasExtra: [...SALIDAS] },
    { nombre: "caja2", salidasExtra: [...SALIDAS], sinLuzRegulable: true },
  ]);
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

describe.skipIf(!navegador)("luz regulable y potencia de cada ventilador", () => {
  it("se ajustan en «Configuración», validando antes de enviar", async () => {
    const id = e.estaciones.caja1.id;
    const p = await abrir(`/estaciones/${id}/configuracion`);
    const luz = p.locator('form[data-funcion="luz"]');
    await luz.locator("#luz-corte").fill("40");
    await expect.poll(() => luz.textContent()).toContain("entre 20 y 35");
    await luz.locator("#luz-corte").fill("30");
    await luz.locator("#luz-brillo").fill("60");
    await luz.locator("#luz-rampa").fill("30");
    await captura(p, "luz-formulario-1280", 'form[data-funcion="luz"]');
    await luz.getByRole("button", { name: /Aplicar/ }).click();
    await luz.locator('[data-resultado="bien"]').waitFor();
    expect(e.estaciones.caja1.sim.estacion.funciones.luz).toMatchObject({ brillo_pct: 60, rampa_min: 30, corte_c: 30 });

    const potencias = p.locator('form[data-funcion="potencias"]');
    await potencias.locator("#potencia-aire").fill("45");
    await captura(p, "potencias-formulario-1280", 'form[data-funcion="potencias"]');
    await potencias.getByRole("button", { name: /Aplicar/ }).click();
    await potencias.locator('[data-resultado="bien"]').waitFor();
    expect(e.estaciones.caja1.sim.estacion.funciones.potencias).toEqual({ aire: 45 });

    // La recirculación siempre encendida (capacidad `recirculacion_continua`), en su formulario.
    const aire = p.locator('form[data-funcion="recirculacion"]');
    await aire.locator("#recirculacion-continua").check();
    await captura(p, "recirculacion-formulario-1280", 'form[data-funcion="recirculacion"]');
    await aire.getByRole("button", { name: /Aplicar/ }).click();
    await aire.locator('[data-resultado="bien"]').waitFor();
    expect(e.estaciones.caja1.sim.estacion.funciones.recirculacion).toMatchObject({ continua: true, periodo_s: 1800, duracion_s: 120 });
    const anterior = await abrir(`/estaciones/${e.estaciones.caja2.id}/configuracion`);
    await anterior.locator('form[data-funcion="recirculacion"]').waitFor();
    expect(await anterior.locator("#recirculacion-continua").count()).toBe(0);

    const movil = await abrir(`/estaciones/${id}/configuracion`, 390);
    // En pantallas estrechas la sección va plegada.
    await movil.evaluate(() => {
      for (let d = document.querySelector('form[data-funcion="luz"]')?.closest("details"); d; d = d.parentElement?.closest("details")) d.open = true;
    });
    await movil.locator("#luz-brillo").waitFor({ timeout: 5_000 });
    await sinDesborde(movil);
    await captura(movil, "luz-formulario-390", 'form[data-funcion="luz"]');
    await captura(movil, "recirculacion-formulario-390", 'form[data-funcion="recirculacion"]');
  });

  it("«Placa y composición» deja elegir el PWM y el foco que calienta, y el relé no se regula", async () => {
    const p = await abrir(`/estaciones/${e.estaciones.caja1.id}/composicion`);
    expect(await p.locator("#composicion-pwm-luz_1").isChecked()).toBe(true);
    expect(await p.locator("#composicion-calienta-foco").isChecked()).toBe(true);
    expect(await p.locator("#composicion-pwm-foco").count()).toBe(0);
    await captura(p, "composicion-1280");
    for (const id of ["luz_1", "foco", "aire"]) {
      await p.locator("details", { has: p.locator(`#composicion-calienta-${id}, #composicion-pwm-${id}`) }).last().evaluate((d) => ((d as HTMLDetailsElement).open = true));
    }
    await captura(p, "composicion-salidas-1280", "form:has(#composicion-calienta-foco)");
    const movil = await abrir(`/estaciones/${e.estaciones.caja1.id}/composicion`, 390);
    await sinDesborde(movil);
    await captura(movil, "composicion-390");
  });

  it("«Ahora» dice el brillo y, al pasar del corte, por qué está apagada", async () => {
    const id = e.estaciones.caja1.id;
    const estacion = e.estaciones.caja1.sim.estacion;
    // Todo el día menos cuatro horas, lejos de los bordes: la prueba no depende de la hora.
    const ahora = new Date();
    const minuto = ahora.getHours() * 60 + ahora.getMinutes();
    Object.assign(estacion.funciones.luz, { encender_min: (minuto + 1440 - 600) % 1440, apagar_min: (minuto + 600) % 1440 });
    const p = await abrir(`/estaciones/${id}`);
    await expect.poll(async () => (await p.locator("main").textContent()) ?? "", { timeout: 20_000 }).toContain("al 60 %");
    await captura(p, "luz-ahora-1280");
    const pasar = setInterval(() => void (estacion.temperatura_c = 33), 50);
    try {
      await expect.poll(async () => (await p.locator("main").textContent()) ?? "", { timeout: 20_000 }).toContain("vuelve sola al bajar a 28 °C");
      await captura(p, "luz-cortada-1280");
      await sinDesborde(p);
    } finally {
      clearInterval(pasar);
    }
  });

  it("un perfil lleva el brillo de la luz común: se escribe, se ve en su ficha y se aplica a la caja", async () => {
    const p = await abrir("/perfiles?panel=nuevo-perfil");
    const form = p.locator('form:has([name="luz.brillo_pct"])');
    await form.locator('[name="nombre"]').fill("Luz tenue");
    await form.locator('[name="luz.brillo_pct"]').fill("3");
    await captura(p, "perfil-brillo-1280");
    await form.locator('button[type="submit"]').click();
    await expect.poll(() => form.textContent()).toContain("debe ser un número entero de 5 a 100, o vacío");
    await form.locator('[name="luz.brillo_pct"]').fill("35");
    await form.locator('button[type="submit"]').click();
    await expect.poll(() => p.locator('[data-perfil="Luz tenue"] [data-con-brillo]').textContent()).toContain("luz al 35 % de brillo");
    await captura(p, "perfil-brillo-ficha", '[data-perfil="Luz tenue"]');
    await p.context().close();

    const q = await abrir(`/estaciones/${e.estaciones.caja1.id}/configuracion`);
    await q.locator("select#perfil").selectOption({ label: "Luz tenue" });
    await expect.poll(() => q.locator("[data-brillo-pendiente]").textContent()).toContain("luz al 35 % de brillo");
    await captura(q, "perfil-brillo-aplicar", "form:has(select#perfil)");
    await q.locator("form:has(select#perfil)").first().getByRole("button", { name: /Aplicar/ }).click();
    await expect.poll(() => e.estaciones.caja1.sim.estacion.funciones.luz.brillo_pct).toBe(35);
    await q.context().close();

    const movil = await abrir("/perfiles?panel=nuevo-perfil", 360);
    await sinDesborde(movil);
    await movil.context().close();
  });

  it("con un firmware anterior no se ofrece nada de esto", async () => {
    const id = e.estaciones.caja2.id;
    const p = await abrir(`/estaciones/${id}/configuracion`);
    expect(await p.locator("#luz-encender").count()).toBe(1);
    expect(await p.locator('#luz-brillo, form[data-funcion="potencias"]').count()).toBe(0);
    const c = await abrir(`/estaciones/${id}/composicion`);
    expect(await c.locator('[id^="composicion-pwm-"], [id^="composicion-calienta-"]').count()).toBe(0);
  });
});
