// El horario de luz de un perfil en un navegador de verdad (Chromium de Playwright), contra la web
// compilada y el simulador: se escribe en «Perfiles», se ve en la receta y se aplica desde las
// consignas de una caja con luz (la placa lo recibe, «Ahora» y el cultivo dicen cuánto falta) y de
// una sin ella, que lo avisa. Si no hay Chromium instalado, se salta.

import type { Browser, Page } from "playwright-core";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { LUZ_REGULABLE_DE_FABRICA } from "@/lib/api-estacion/funciones";
import { crearCultivo } from "@/lib/cultivos";
import { PERFILES_SETAS } from "@/lib/perfiles";
import { arrancarEntorno, type EntornoE2E } from "./entorno";
import { abrirNavegador } from "./navegador";

const navegador: Browser | null = await abrirNavegador(import.meta.url);

let e: EntornoE2E;
let cultivo = 0;

beforeAll(async () => {
  if (!navegador) return;
  e = await arrancarEntorno(
    [{ nombre: "con-luz", salidasExtra: [{ id: "luz_1", funcion: "luz", pin: 13 }] }, { nombre: "sin-luz" }],
    (db, estaciones) => {
      cultivo = crearCultivo(estaciones["con-luz"].id, { nombre: "Albahaca", tipo: "planta", inicio: Math.floor(Date.now() / 1000) - 3600 }, db).id;
    },
  );
});

afterAll(async () => {
  await navegador?.close();
  await e?.parar();
});

async function abrir(ruta: string, ancho = 1280): Promise<Page> {
  const p = await navegador!.newPage({ viewport: { width: ancho, height: 900 } });
  expect((await p.goto(`${e.url}${ruta}`, { waitUntil: "networkidle" }))?.status()).toBe(200);
  return p;
}

/** Con `CAPTURAS=<carpeta>` guarda lo que se ve, para mirarlo. */
async function foto(p: Page, nombre: string): Promise<void> {
  if (process.env.CAPTURAS) await p.screenshot({ path: `${process.env.CAPTURAS}/${nombre}.png`, fullPage: true });
}

/** Carga el perfil en las consignas de la caja y lo aplica; devuelve lo que dice la web. */
async function aplicarEn(caja: string): Promise<string> {
  const p = await abrir(`/estaciones/${e.estaciones[caja].id}/configuracion`);
  await p.locator("select#perfil").selectOption({ label: "Vegetativo" });
  await p.locator("[data-luz-pendiente]").waitFor();
  await foto(p, `consignas-${caja}`);
  await p.getByRole("button", { name: /Aplicar a la estación/ }).first().click();
  const mensaje = p.getByText(/luz 18 h \(06:00–00:00\)\.|no tiene salida de luz/).first();
  await mensaje.waitFor();
  await foto(p, `aplicado-${caja}`);
  const texto = await mensaje.innerText();
  await p.close();
  return texto;
}

describe.skipIf(!navegador)("horario de luz de un perfil", () => {
  it("se escribe en el formulario, con los límites de la placa, y sale en su ficha y en las recetas", async () => {
    const p = await abrir("/perfiles?panel=nuevo-perfil");
    await p.locator('input[name="nombre"]').fill("Vegetativo");
    await p.locator('select[name="luz_modo"]').selectOption("horario");
    await p.locator('input[name="luz.encender_min"]').fill("00:00");
    await p.locator('input[name="luz.apagar_min"]').fill("23:00");
    const guardar = p.locator("form", { has: p.locator('select[name="luz_modo"]') }).locator('button[type="submit"]').first();
    await guardar.click();
    await p.getByText(/entre 1 min y 20 h al día/).first().waitFor();
    await foto(p, "perfil-error");
    await p.locator('select[name="luz_modo"]').selectOption("horario");
    await p.locator('input[name="luz.encender_min"]').fill("06:00");
    await p.locator('input[name="luz.apagar_min"]').fill("00:00");
    await guardar.click();
    // El suyo: los predefinidos de plantas también dicen su horario.
    const suHorario = p.locator('[data-perfil="Vegetativo"] [data-con-luz]');
    await suHorario.waitFor();
    expect(await suHorario.allInnerTexts()).toEqual(["Con luz 18 h (06:00–00:00)."]);
    await foto(p, "perfiles");
    await p.goto(`${e.url}/recetas?panel=nueva-receta`, { waitUntil: "networkidle" });
    expect(await p.locator("option", { hasText: "Vegetativo · luz 18 h (06:00–00:00)" }).count()).toBeGreaterThan(0);
    await foto(p, "receta");
    await p.close();
  });

  it("al aplicarlo, la caja con luz recibe el horario, y «Ahora» y el cultivo lo dicen", async () => {
    expect(await aplicarEn("con-luz")).toContain("Horario de luz: luz 18 h (06:00–00:00).");
    expect(e.estaciones["con-luz"].sim.estacion.funciones.luz).toEqual({ ...LUZ_REGULABLE_DE_FABRICA, encender_min: 360, apagar_min: 0, apagada: false });
    for (const [ruta, nombre] of [[`/estaciones/${e.estaciones["con-luz"].id}`, "ahora"], [`/cultivos/${cultivo}`, "cultivo"]]) {
      const p = await abrir(ruta, 390);
      expect(await p.locator("main").innerText()).toMatch(/luz 18 h \(06:00–00:00\)/i);
      await foto(p, nombre);
      await p.close();
    }
  });

  it("«Siempre apagada» se marca en «Luz, aire y bomba», y sin cajas de firmware anterior no hay nota de 1 min al día", async () => {
    const { sim, id } = e.estaciones["con-luz"];
    const p = await abrir(`/estaciones/${id}/configuracion#funciones`, 390);
    await p.locator("#luz-apagada").check();
    const formulario = p.locator('form[data-funcion="luz"]');
    await foto(p, "luz-apagada-marcada");
    await formulario.getByRole("button", { name: /Aplicar a la estación/ }).click();
    await formulario.getByText(/luz siempre apagada/).first().waitFor();
    expect(sim.estacion.funciones.luz).toMatchObject({ encender_min: 360, apagar_min: 0, apagada: true });
    await foto(p, "luz-apagada");
    // En ancho: en el móvil los predefinidos de plantas van plegados.
    await p.setViewportSize({ width: 1280, height: 900 });
    await p.goto(`${e.url}/perfiles?panel=nuevo-perfil`, { waitUntil: "networkidle" });
    expect(await p.locator("main").innerText()).toContain("luz siempre apagada");
    expect(await p.locator("body").innerText()).not.toMatch(/1 min al día/);
    await foto(p, "perfiles-sin-nota");
    await p.close();
  });

  it("una caja sin luz recibe las consignas y lo avisa", async () => {
    expect(PERFILES_SETAS.every((p) => p.luz === null)).toBe(true);
    expect(await aplicarEn("sin-luz")).toContain("no tiene salida de luz");
  });
});
