// Los límites de una especie por fase en un navegador de verdad (Chromium de Playwright), contra
// la web compilada: los campos plegados del formulario, el error de un crítico dentro del ideal
// junto a su campo, la ficha de /recetas, lo mismo sin JavaScript y el aviso del perfil que se
// sale del límite crítico. Si no hay Chromium instalado, se salta.

import { DatabaseSync } from "node:sqlite";
import { type Browser, type Page } from "playwright-core";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { abrirNavegador } from "./navegador";
import { arrancarEntorno, type EntornoE2E } from "./entorno";

const navegador: Browser | null = await abrirNavegador(import.meta.url);

let e: EntornoE2E;
let p: Page;

beforeAll(async () => {
  if (!navegador) return;
  e = await arrancarEntorno([{ nombre: "caja1" }]);
  p = await (await navegador.newContext({ locale: "es-ES" })).newPage();
});

afterAll(async () => {
  await navegador?.close();
  await e?.parar();
});

function fase(orden = 0): Record<string, unknown> {
  const db = new DatabaseSync(e.base, { readOnly: true });
  try {
    return { ...(db.prepare("SELECT * FROM especie_fases WHERE especie_id = 1 AND orden = ?").get(orden) ?? {}) };
  } finally {
    db.close();
  }
}
const alta = () => p.locator('form[data-formulario-especie="alta"]');

describe.skipIf(!navegador)("límites de una especie", () => {
  it("un crítico dentro del ideal no se guarda y el error sale en su campo; corregido, se guarda", { timeout: 60_000 }, async () => {
    await p.goto(`${e.url}/recetas?panel=nueva-especie`);
    await alta().locator('input[name="nombre"]').fill("Orquídea mariposa");
    await alta().locator('select[name="tipo"]').selectOption("planta");
    await alta().locator('input[name="fase_0_nombre"]').fill("Inducción");
    await alta().locator('input[name="fase_0_t_min"]').fill("20");
    await alta().locator('input[name="fase_0_t_max"]').fill("25");
    // Lo nuevo va plegado.
    const critico = alta().locator('input[name="fase_0_t_crit_min"]');
    expect(await critico.isVisible()).toBe(false);
    await alta().locator('[data-limites-fase="0"] > summary').click();
    await critico.fill("21");
    await alta().locator('input[name="fase_0_t_crit_max"]').fill("32");
    await alta().locator('input[name="fase_0_t_aguante_min"]').fill("180");
    await alta().locator('input[name="fase_0_vpd_min"]').fill("0.5");
    await alta().locator('input[name="fase_0_vpd_max"]').fill("1.2");
    await alta().locator('button[type="submit"]').click();
    await alta().locator('[data-resultado="mal"]').waitFor({ timeout: 15_000 });
    // El bloque vuelve abierto, con lo escrito y con el error en el campo del crítico mínimo.
    const descritoPor = (await critico.getAttribute("aria-describedby")) ?? "";
    const textos = await Promise.all(descritoPor.split(" ").filter(Boolean).map((id) => p.locator(`[id="${id}"]`).innerText()));
    expect(await critico.getAttribute("aria-invalid")).toBe("true");
    expect(textos.join(" ")).toMatch(/queda dentro del rango ideal \(20-25 °C\)/);
    expect(await alta().locator('[aria-invalid="true"]').count()).toBe(1);
    expect(await alta().locator('input[name="fase_0_t_crit_max"]').inputValue()).toBe("32");
    expect(fase()).toEqual({});
    await alta().locator('input[name="fase_0_t_crit_min"]').fill("10");
    await alta().locator('button[type="submit"]').click();
    await expect.poll(() => fase().t_crit_min, { timeout: 15_000 }).toBe(10);
    expect(fase()).toMatchObject({ t_min: 20, t_max: 25, t_crit_max: 32, t_aguante_min: 180, vpd_min: 0.5, vpd_max: 1.2, hr_crit_min: null });
  });

  it("la ficha lo enseña de forma legible, y la tabla no desborda en un móvil", { timeout: 60_000 }, async () => {
    await p.setViewportSize({ width: 390, height: 844 });
    await p.goto(`${e.url}/recetas?editar-especie=1#propia-1`);
    const tabla = p.locator('[data-limites-especie="propia-1"]');
    await tabla.waitFor({ state: "visible" });
    const texto = await tabla.innerText();
    expect(texto).toContain("20-25 °C");
    expect(texto).toContain("menos de 10 °C o más de 32 °C");
    expect(texto).toContain("3 h");
    expect(texto).toContain("0,5-1,2 kPa");
    expect(await p.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    await p.setViewportSize({ width: 1280, height: 720 });
  });

  it("sin JavaScript también se escriben y se guardan", { timeout: 60_000 }, async () => {
    const sinJs = await navegador!.newContext({ locale: "es-ES", javaScriptEnabled: false });
    const q = await sinJs.newPage();
    try {
      await q.goto(`${e.url}/recetas?editar-especie=1#propia-1`);
      const formulario = q.locator('form[data-formulario-especie="1"]');
      // Ya tiene límites: su bloque sale abierto.
      await formulario.locator('input[name="fase_0_hr_crit_min"]').fill("40");
      await formulario.locator('input[name="fase_0_fuente"]').fill("AOS, hoja de cultivo");
      await Promise.all([q.waitForLoadState("load"), formulario.locator('button[type="submit"]').click()]);
      await expect.poll(() => fase().hr_crit_min, { timeout: 15_000 }).toBe(40);
      expect(fase().fuente).toBe("AOS, hoja de cultivo");
    } finally {
      await sinJs.close();
    }
  });

  it("el perfil avisa, sin impedir guardar, si su consigna ± banda sale del límite crítico", { timeout: 90_000 }, async () => {
    // Un perfil propio a partir de uno de serie, sugerido por la fase.
    await p.goto(`${e.url}/perfiles?panel=nuevo-perfil`);
    const nuevo = p.locator('form[data-formulario-perfil="nuevo"]');
    await nuevo.locator('input[name="nombre"]').fill("Orquídea, inducción");
    await nuevo.locator('input[name="temperatura.objetivo_c"]').fill("22");
    await nuevo.locator('input[name="temperatura.banda_c"]').fill("1");
    await nuevo.locator('button[type="submit"]').click();
    await p.waitForURL(/\/perfiles(#|$)/, { timeout: 15_000 });
    await p.goto(`${e.url}/recetas?editar-especie=1#propia-1`);
    const especie = p.locator('form[data-formulario-especie="1"]');
    await especie.locator('select[name="fase_0_perfil"]').selectOption({ label: "Orquídea, inducción" });
    await especie.locator('button[type="submit"]').click();
    await expect.poll(() => fase().perfil, { timeout: 15_000 }).toBe("propio:1");

    const editar = `${e.url}/perfiles?panel=editar-perfil&perfil=1`;
    await p.goto(editar);
    const formulario = p.locator('form[data-formulario-perfil="1"]');
    await formulario.waitFor({ state: "visible" });
    expect(await p.locator("[data-aviso-limite-especie]").count()).toBe(0);
    // 9,5 ± 1 °C baja a 8,5: por debajo del crítico mínimo, 10 °C. Se guarda igual.
    await formulario.locator('input[name="temperatura.objetivo_c"]').fill("9,5");
    await formulario.locator('button[type="submit"]').click();
    await p.waitForURL(/\/perfiles#/, { timeout: 15_000 });
    await p.getByText(/Ojo: sale del límite crítico de «Orquídea mariposa»/).first().waitFor({ timeout: 15_000 });
    await p.goto(editar);
    const aviso = p.locator("[data-aviso-limite-especie]");
    await aviso.waitFor({ state: "visible" });
    expect(await aviso.innerText()).toMatch(/«Orquídea mariposa», fase «Inducción»: la temperatura puede bajar a 8,5 °C \(consigna 9,5 ± 1 °C\) y su límite crítico mínimo es 10 °C/);
    expect(await formulario.locator('input[name="temperatura.objetivo_c"]').inputValue()).toMatch(/^9[.,]5$/);
    // Y la ficha de la especie lo dice junto al perfil.
    await p.goto(`${e.url}/recetas?editar-especie=1#propia-1`);
    await p.locator("[data-aviso-limite-perfil]").waitFor({ state: "visible" });
  });
});
