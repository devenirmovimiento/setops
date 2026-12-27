// El CO₂ para plantas (capacidad `co2`, firmware 0.41.0), en un navegador de verdad contra la web
// compilada: no se activa sin aceptar el aviso de seguridad, los límites van a la vista y no se pueden
// pasar, «Ahora» dice que dosifica, que está bloqueada y que hay peligro, el bloqueo se quita en
// «Mantenimiento» con la contraseña y el configurador añade la válvula. La caja que no la lleva no enseña
// nada de esto.
// Si no hay Chromium instalado, se salta. Con SETOPS_E2E_CAPTURAS=<carpeta>, deja una captura de cada
// página.

import type { Browser, Locator, Page } from "playwright-core";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { arrancarEntorno, type EntornoE2E } from "./entorno";
import { abrirNavegador } from "./navegador";

const navegador: Browser | null = await abrirNavegador(import.meta.url);
const carpeta = process.env.SETOPS_E2E_CAPTURAS;
const CLAVE = "clave-de-pruebas";
const CO2 = [
  { id: "luz", funcion: "luz" as const, pin: 13 },
  { id: "valvula_co2", funcion: "co2" as const, pin: 16 },
];

let e: EntornoE2E;

beforeAll(async () => {
  if (!navegador) return;
  e = await arrancarEntorno([
    { nombre: "caja1", claveOta: CLAVE, salidasExtra: CO2, carga: "plantas" },
    { nombre: "caja2", claveOta: CLAVE },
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
async function captura(p: Page, nombre: string): Promise<void> {
  if (carpeta) await p.screenshot({ path: `${carpeta}/${nombre}.png`, fullPage: true });
}
const sinDesborde = async (p: Page) =>
  expect(await p.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
/** Abre los plegables que lo contienen: en el móvil las secciones van plegadas. */
const desplegar = (l: Locator) =>
  l.evaluate((f) => {
    for (let d = f.closest("details"); d; d = d.parentElement?.closest("details") ?? null) d.open = true;
  });

describe.skipIf(!navegador)("CO₂ para plantas", () => {
  it("los pulsos se ajustan en «Configuración» sin poder pasar los límites, y avisa si falta el mínimo", async () => {
    const { id, sim } = e.estaciones.caja1;
    const p = await abrir(`/estaciones/${id}/configuracion`, 390);
    const form = p.locator('[data-funcion="co2"]');
    await form.waitFor({ state: "attached", timeout: 20_000 });
    await desplegar(form);
    await form.locator("[data-sin-minimo]").waitFor({ timeout: 20_000 });
    expect(await form.locator("[data-limites-co2]").textContent()).toMatch(/1\.?500 ppm/);
    await form.locator("#co2-pulso").fill("11");
    await expect.poll(() => form.locator("#co2-pulso").getAttribute("aria-invalid"), { timeout: 10_000 }).toBe("true");
    expect(await form.getByRole("button", { name: /Aplicar/ }).isDisabled()).toBe(true);
    await captura(p, "co2-limite-390");
    await form.locator("#co2-pulso").fill("3");
    await form.locator("#co2-caudal").fill("20");
    // La barra de «Aplicar» se mueve al salir de un campo: fuera antes de pulsarla con el ratón.
    await form.locator("#co2-caudal").blur();
    await form.getByRole("button", { name: /Aplicar/ }).click();
    await expect.poll(() => sim.estacion.funciones.co2, { timeout: 20_000 }).toEqual({ pulso_s: 3, pausa_s: 180, max_dia_s: 600, caudal_l_h: 20 });
    await expect.poll(() => form.textContent(), { timeout: 20_000 }).toContain("Guardado en");
    await sinDesborde(p);
    await captura(p, "co2-configuracion-390");
    await p.context().close();
  });

  it("poner el CO₂ mínimo exige aceptar el aviso de seguridad", async () => {
    const { id, sim } = e.estaciones.caja1;
    const p = await abrir(`/estaciones/${id}/configuracion`);
    const minimo = p.locator('input[name="co2.minimo_ppm"]');
    await minimo.waitFor({ state: "attached", timeout: 20_000 });
    await desplegar(minimo);
    const form = p.locator("form", { has: minimo });
    await form.locator('input[name="co2.maximo_ppm"]').fill("1200");
    expect(await form.locator("[data-aviso-co2]").count()).toBe(0);
    await minimo.fill("900");
    await minimo.blur();
    await form.locator("[data-aviso-co2]").waitFor({ timeout: 10_000 });
    expect(await form.locator("[data-aviso-co2]").textContent()).toMatch(/ventilada.*sótano.*dormitorio.*detector/s);
    const aplicar = form.getByRole("button", { name: /Aplicar/ });
    expect(await aplicar.isDisabled()).toBe(true);
    await captura(p, "co2-aviso-1280");
    await form.locator("#consigna-acepta-co2").check();
    await expect.poll(() => aplicar.isDisabled(), { timeout: 10_000 }).toBe(false);
    await aplicar.click();
    await expect.poll(() => sim.estacion.consignas.co2, { timeout: 20_000 }).toMatchObject({ maximo_ppm: 1200, minimo_ppm: 900 });
    await p.context().close();
  });

  it("«Ahora» dice que dosifica, que está bloqueada y que hay demasiado CO₂; el bloqueo se quita en «Mantenimiento»", async () => {
    const { id, sim } = e.estaciones.caja1;
    const caja = sim.estacion;
    caja.consignas.renovacion.regular = false;
    // La luz, encendida sea la hora que sea: 20 h que no acaban ni empiezan cerca de ahora.
    const minuto = new Date().getHours() * 60;
    Object.assign(caja.funciones.luz, { encender_min: (minuto + 1440 - 600) % 1440, apagar_min: (minuto + 600) % 1440 });
    const correr = (segundos: number, ppm: number, hasta?: () => boolean) => {
      for (let s = 0; s < segundos && !hasta?.(); s++) {
        caja.co2_ppm = ppm;
        caja.paso(1);
      }
    };
    const valvula = () => (caja.estado() as { actuadores: Record<string, { encendido: boolean }> }).actuadores.valvula_co2;
    caja.botellaVacia = true;
    // Pulsos de 10 s: la caja sigue en tiempo real y la web tiene que verlos abiertos.
    caja.funciones.co2!.pulso_s = 10;
    for (const ancho of [1280, 390, 320]) {
      const p = await abrir(`/estaciones/${id}`, ancho);
      correr(900, 700, () => valvula().encendido);
      expect(valvula().encendido).toBe(true);
      await expect.poll(() => p.locator("#ahora").textContent(), { timeout: 9_000 }).toMatch(/Abierta desde hace/);
      await sinDesborde(p);
      await captura(p, `co2-ahora-${ancho}`);
      await p.context().close();
    }
    correr(3600, 700);
    expect(caja.co2.causa).toBe("sin_efecto");
    const p = await abrir(`/estaciones/${id}`, 390);
    await expect.poll(() => p.locator("#ahora").textContent(), { timeout: 20_000 }).toMatch(/[Bb]loquead/);
    await sinDesborde(p);
    await captura(p, "co2-bloqueada-390");
    await p.context().close();

    const m = await abrir(`/estaciones/${id}/mantenimiento`, 390);
    const quitar = m.locator("[data-desbloquear-co2] button").first();
    await quitar.waitFor({ state: "attached", timeout: 20_000 });
    await desplegar(quitar);
    await captura(m, "co2-mantenimiento-390");
    await quitar.click();
    await m.locator("#co2-clave").fill(CLAVE);
    await captura(m, "co2-desbloquear-390");
    await m.getByRole("button", { name: /Sí, lo he revisado/ }).click();
    await expect.poll(() => caja.co2.causa, { timeout: 20_000 }).toBe(null);
    await sinDesborde(m);
    await m.context().close();

    caja.fugaCo2 = true;
    correr(60, 2300);
    const f = await abrir(`/estaciones/${id}`, 390);
    await expect.poll(() => f.locator("main").textContent(), { timeout: 30_000 }).toMatch(/ha pasado de 2\.?000 ppm/);
    await sinDesborde(f);
    await captura(f, "co2-peligro-390");
    await f.context().close();
    const a = await abrir("/actividad/alertas");
    await expect.poll(async () => {
      await a.reload({ waitUntil: "networkidle" });
      return a.locator("main").textContent();
    }, { timeout: 30_000, interval: 2_000 }).toMatch(/demasiado CO₂: ventila la habitación/i);
    await captura(a, "co2-alertas-1280");
    await a.context().close();
  });

  it("montar la válvula en «Placa y composición» pide aceptar el aviso, y el configurador la añade", async () => {
    const p = await abrir(`/estaciones/${e.estaciones.caja2.id}/composicion`);
    const nueva = p.locator("select", { has: p.locator('option[value="co2"]') }).first();
    await nueva.waitFor({ state: "attached", timeout: 20_000 });
    await desplegar(nueva);
    await nueva.selectOption("co2");
    await p.locator("[data-ayuda-co2]").waitFor({ timeout: 10_000 });
    // La salida nueva cuenta desde que tiene id.
    await p.locator("#composicion-nueva-id").fill("valvula_co2");
    await p.locator("#composicion-acepta-co2").waitFor({ timeout: 10_000 });
    expect(await p.locator("#composicion-acepta-co2").isChecked()).toBe(false);
    await captura(p, "co2-placa-1280");
    await p.context().close();
    const c = await abrir("/referencia/cableado");
    await c.locator('select[name="nueva"]').selectOption("co2");
    await c.locator('button[value="anadir"]').click();
    await expect.poll(() => c.locator("main").textContent(), { timeout: 20_000 }).toMatch(/normalmente cerrada/);
    expect(await c.locator("main").textContent()).toMatch(/[Dd]etector de CO₂ de ambiente/);
    await captura(c, "co2-cableado-1280");
    await c.context().close();
  });

  it("la caja que no la lleva no enseña nada", async () => {
    const c = await abrir(`/estaciones/${e.estaciones.caja2.id}/configuracion`);
    await c.locator("#funciones").waitFor({ timeout: 20_000 });
    expect(await c.locator('[data-funcion="co2"]').count()).toBe(0);
    expect(await c.locator('input[name="co2.minimo_ppm"]').count()).toBe(0);
    await c.context().close();
  });
});
