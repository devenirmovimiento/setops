// Dos sensores de clima en desacuerdo (capacidad `desacuerdo_clima`, firmware 0.50.0), en un
// navegador de verdad contra la web compilada: con el segundo sensor dentro de la caja leyendo 12
// puntos más de humedad que el principal, «Ahora» dice por qué no nebuliza, con las dos lecturas, y
// la alerta grave dice qué se está frenando y qué hacer, también en un móvil. Si no hay Chromium
// instalado, se salta. Con SETOPS_E2E_CAPTURAS=<carpeta>, deja una captura de cada ancho.

import type { Browser, Page } from "playwright-core";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { MOTIVO_SENSORES_EN_DESACUERDO } from "@/lib/api-estacion/tipos";
import { ESPERA_DESACUERDO_S } from "../../simulador/desacuerdo-clima";
import { arrancarEntorno, type EntornoE2E } from "./entorno";
import { abrirNavegador } from "./navegador";

const navegador: Browser | null = await abrirNavegador(import.meta.url);
const carpeta = process.env.SETOPS_E2E_CAPTURAS;

let e: EntornoE2E;

beforeAll(async () => {
  if (!navegador) return;
  e = await arrancarEntorno([{ nombre: "caja1", clima2: { modelo: "sht31", sitio: "caja" } }]);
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
const sinDesborde = async (p: Page) =>
  expect(await p.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);

describe.skipIf(!navegador)("sensores de clima en desacuerdo", () => {
  it("«Ahora» dice por qué no nebuliza y la alerta grave, qué se frena y qué hacer", { timeout: 180_000 }, async () => {
    const { id, sim } = e.estaciones.caja1;
    const estacion = sim.estacion;
    estacion.consignas.renovacion.regular = false;
    estacion.desviarClima2({ humedad_pct: 12 });
    const clavar = () => {
      estacion.humedad_pct = 80;
      estacion.temperatura_c = 21;
      estacion.co2_ppm = 500;
    };
    // Los diez minutos de desacuerdo sostenido, de golpe; luego, clavada mientras se mira (el
    // simulador sigue andando por su cuenta).
    for (let s = 0; s < ESPERA_DESACUERDO_S + 420 && estacion.actuadores.atomizador_a.motivo !== MOTIVO_SENSORES_EN_DESACUERDO; s++) {
      clavar();
      estacion.paso(1);
    }
    const intervalo = setInterval(clavar, 100);
    try {
      expect(estacion.estado().actuadores.atomizador_a.motivo).toBe(MOTIVO_SENSORES_EN_DESACUERDO);
      for (const ancho of [1280, 390, 320]) {
        const p = await abrir(`/estaciones/${id}`, ancho);
        const segundo = p.locator('#ahora [data-medida-clima-2="caja"]');
        await expect.poll(() => segundo.textContent(), { timeout: 20_000 }).toMatch(/1[12](,\d)? puntos más que el principal: en desacuerdo, la niebla solo enciende si los dos la piden/);
        await expect
          .poll(async () => (await p.locator("main").textContent()) ?? "", { timeout: 20_000 })
          .toMatch(/Frenado: los dos sensores de clima no coinciden\. El principal mide \d+(,\d)? % y pide niebla; el segundo mide \d+(,\d)? % y no la pide/);
        // La alerta grave, con las dos lecturas y lo que se frena.
        await expect
          .poll(
            async () => {
              await p.reload({ waitUntil: "networkidle" });
              return (await p.locator("body").textContent()) ?? "";
            },
            { timeout: 90_000, interval: 3_000 },
          )
          .toMatch(/sensores en desacuerdo en la humedad/i);
        await sinDesborde(p);
        if (carpeta) await p.screenshot({ path: `${carpeta}/desacuerdo-clima-ahora-${ancho}.png`, fullPage: true });
        await p.context().close();
      }
      const alertas = await abrir("/actividad/alertas");
      const texto = (await alertas.locator("main").textContent()) ?? "";
      expect(texto).toMatch(/\d+(,\d)? % el principal y \d+(,\d)? % el segundo, 1[12](,\d)? puntos de diferencia/);
      expect(texto).toMatch(/Ahora mismo está frenando la niebla \(Atomizador A, Atomizador B\)/);
      expect(texto).toMatch(/Contrasta los dos con la prueba de la sal/);
      // Grave: no se puede callar en esta caja.
      expect(await alertas.getByRole("button", { name: /No avisar más de esto/ }).count()).toBe(0);
      if (carpeta) await alertas.screenshot({ path: `${carpeta}/desacuerdo-clima-alertas.png`, fullPage: true });
      await alertas.context().close();
    } finally {
      clearInterval(intervalo);
    }
  });
});
