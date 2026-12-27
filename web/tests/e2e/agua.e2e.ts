// Las sondas de pH y de conductividad del agua (capacidad `ph_ec`, firmware 0.42.0), en un navegador
// de verdad contra la web compilada: «Ahora» enseña lo que miden, «Histórico» sus gráficas y
// «Mantenimiento» el asistente de calibración de principio a fin. La caja que no lleva ninguna no
// enseña nada de esto. Si no hay Chromium instalado, se salta. Con SETOPS_E2E_CAPTURAS=<carpeta>,
// deja una captura de cada página.

import type { Browser, Page } from "playwright-core";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { CONSIGNAS_DE_FABRICA } from "@/lib/api-estacion/consignas";
import type { EstadoEstacion } from "@/lib/api-estacion/tipos";
import { guardarLectura } from "@/lib/historico";
import { arrancarEntorno, type EntornoE2E } from "./entorno";
import { abrirNavegador } from "./navegador";

const navegador: Browser | null = await abrirNavegador(import.meta.url);
const carpeta = process.env.SETOPS_E2E_CAPTURAS;
const CLAVE = "clave-de-pruebas";

let e: EntornoE2E;

beforeAll(async () => {
  if (!navegador) return;
  e = await arrancarEntorno(
    [
      { nombre: "caja1", claveOta: CLAVE, sondasAgua: true, sondaSustrato: true },
      { nombre: "caja2", claveOta: CLAVE, sondasAgua: true, aguaSinCalibrar: true },
      { nombre: "caja3" },
    ],
    (db, estaciones) => {
      const ahora_s = Math.floor(Date.now() / 60_000) * 60;
      const { id, sim } = estaciones.caja1;
      const estado = structuredClone(sim.estacion.estado()) as EstadoEstacion;
      const calibrado = { puntos_calibracion: 2, compensacion_c: null, edad_s: 5, ok: true } as const;
      db.exec("BEGIN");
      for (let m = 24 * 60; m > 0; m--) {
        estado.sensores.ph = { ...calibrado, ph: 6.4 - m / 5000 };
        estado.sensores.ec = { ...calibrado, ec_us_cm: 1500 - m / 10 };
        guardarLectura(id, estado, CONSIGNAS_DE_FABRICA, ahora_s - m * 60, { atomizador_a: 0, atomizador_b: 0, ventilador: 0, calentador: 0 }, db);
      }
      db.exec("COMMIT");
    },
  );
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

describe.skipIf(!navegador)("pH y conductividad del agua", () => {
  it("«Ahora» enseña las dos medidas, también en un móvil", async () => {
    for (const ancho of [1280, 390, 320]) {
      const p = await abrir(`/estaciones/${e.estaciones.caja1.id}`, ancho);
      await expect.poll(() => p.locator("#ahora [data-medida-agua]").textContent(), { timeout: 20_000 }).toMatch(/pH.*[56],\d.*µS\/cm/s);
      await sinDesborde(p);
      await captura(p, `agua-ahora-${ancho}`);
      await p.context().close();
    }
  });

  it("«Histórico» tiene sus dos gráficas, y la placa sus filas", async () => {
    const { id } = e.estaciones.caja1;
    const p = await abrir(`/estaciones/${id}/historico`);
    await expect.poll(() => p.locator('[data-graficas="historico"]').textContent()).toMatch(/pH del agua.*Conductividad del agua/s);
    await captura(p, "agua-historico-1280");
    const placa = await abrir(`/estaciones/${id}/composicion`);
    await expect.poll(() => placa.locator("[data-sensores]").textContent(), { timeout: 20_000 }).toMatch(/0x63.*0x64/s);
    await captura(placa, "agua-placa-1280");
  });

  it("el asistente calibra las dos sondas, punto a punto", async () => {
    const { id, sim } = e.estaciones.caja2;
    const { agua } = sim.estacion;
    const p = await abrir(`/estaciones/${id}/mantenimiento`, 390);
    await expect.poll(() => p.locator('[data-sonda-agua="ph"]').textContent(), { timeout: 20_000 }).toContain("sin calibrar");
    await captura(p, "agua-asistente-390");
    for (const [sonda, pasos] of [
      ["ph", [["Calibrar en pH 7", "bajo"], ["Calibrar en pH 4", "alto"], ["Calibrar en pH 10", "hecho"]]],
      ["ec", [["Calibrar en seco", "patron"], ["Calibrar con el patrón", "hecho"]]],
    ] as const) {
      const form = p.locator(`[data-calibrar-agua="${sonda}"]`);
      for (const [boton, siguiente] of pasos) {
        const clave = form.locator('input[name="clave"]');
        if ((await clave.inputValue()) === "") await clave.fill(CLAVE);
        await form.getByRole("button", { name: boton }).click();
        await expect.poll(() => form.getAttribute("data-paso"), { timeout: 20_000 }).toBe(siguiente);
      }
    }
    expect(agua.calibraciones()).toMatchObject({ ph: { puntos: 3 }, ec: { puntos: 1 } });
    await expect.poll(() => p.locator('[data-sonda-agua="ph"]').textContent(), { timeout: 20_000 }).toContain("3 puntos calibrados");
    await sinDesborde(p);
    await captura(p, "agua-calibrada-390");
  });

  it("un perfil lleva su franja y la guía, la caja hidropónica", async () => {
    const p = await abrir("/perfiles?panel=nuevo-perfil");
    await captura(p, "agua-perfil-1280");
    expect(await p.locator('input[name="ph_minimo"]').count()).toBe(1);
    const guia = await abrir("/referencia/construir", 390);
    await guia.locator("#caja-hidroponica").scrollIntoViewIfNeeded();
    await sinDesborde(guia);
    if (carpeta) await guia.screenshot({ path: `${carpeta}/agua-guia-390.png` });
    const ajustes = await abrir(`/estaciones/${e.estaciones.caja1.id}/configuracion`);
    await captura(ajustes, "agua-ajustes-1280");
  });

  it("la caja sin sondas no enseña nada del agua", async () => {
    const { id } = e.estaciones.caja3;
    const ahora = await abrir(`/estaciones/${id}`);
    await ahora.locator("#ahora [data-medidas-caja]").waitFor({ timeout: 20_000 });
    expect(await ahora.locator("[data-medida-agua]").count()).toBe(0);
    const mantenimiento = await abrir(`/estaciones/${id}/mantenimiento`);
    expect(await mantenimiento.locator("#agua").count()).toBe(0);
    const historico = await abrir(`/estaciones/${id}/historico`);
    await historico.locator('[data-graficas="historico"]').waitFor();
    expect(await historico.locator('[data-graficas="historico"]').textContent()).not.toContain("pH del agua");
  });
});
