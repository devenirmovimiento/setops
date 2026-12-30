// La alerta grave por límite crítico de la especie en la web compilada, con una caja simulada: una
// orquídea que no manda en la caja, con la humedad por encima de lo que aguanta y el lazo de
// humedad apagado. Sale en «Qué toca ahora», en la caja, en la pared, en el centro de alertas y en
// la API, y no se puede callar. Si no hay Chromium instalado, se salta lo del navegador.

import { type Browser } from "playwright-core";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { crearCultivo } from "@/lib/cultivos";
import { guardarEspecie } from "@/lib/especies-propias";
import { abrirNavegador } from "./navegador";
import { arrancarEntorno, type EntornoE2E } from "./entorno";

const navegador: Browser | null = await abrirNavegador(import.meta.url);
const TITULO = "Humedad fuera del límite crítico de «Orquídea 1»";

let e: EntornoE2E;

beforeAll(async () => {
  e = await arrancarEntorno(
    [{ nombre: "caja1" }],
    (db, { caja1 }) => {
      caja1.sim.estacion.consignas.humedad.regular = false;
      const criticos = { humedad: { min: null, max: 40, aguante_min: null } };
      const fases = [{ nombre: "Crecimiento", dias: null, temperatura: null, humedad: null, perfil: null, criticos }];
      guardarEspecie({ nombre: "Orquídea mariposa", cientifico: "", tipo: "planta", notas: { dificultad: null }, fases }, null, db);
      const inicio = Math.floor(Date.now() / 1000) - 86_400;
      crearCultivo(caja1.id, { nombre: "Lechugas", especie: "Lechuga", tipo: "planta", inicio }, db);
      crearCultivo(caja1.id, { nombre: "Orquídea 1", especie: "Orquídea mariposa", tipo: "planta", inicio }, db);
    },
    { SETOPS_ALERTA_CRITICO_MIN: "0.1" },
  );
});
afterAll(async () => {
  await navegador?.close();
  await e?.parar();
});

describe("límite crítico de una especie", () => {
  it("la API la da como grave, con el cultivo, el valor y el límite", { timeout: 70_000 }, async () => {
    await expect
      .poll(async () => ((await (await e.pedir("/api/v1/alertas")).json()) as { resumen: { graves: number } }).resumen.graves, { timeout: 60_000, interval: 1000 })
      .toBe(1);
    const { alertas } = (await (await e.pedir("/api/v1/alertas")).json()) as { alertas: Record<string, string>[] };
    expect(alertas).toHaveLength(1);
    expect(alertas[0]).toMatchObject({ regla: "limite_critico", gravedad: "grave" });
    expect(alertas[0].mensaje).toMatch(/^Humedad [\d,]+ %, por encima del límite crítico de «Orquídea 1»: 40 % en la fase «Crecimiento»$/);
  });

  it.skipIf(!navegador)("se ve en el inicio, en la caja, en la pared y en el centro de alertas, sin desbordar", { timeout: 60_000 }, async () => {
    const p = await (await navegador!.newContext({ locale: "es-ES", viewport: { width: 390, height: 844 } })).newPage();
    for (const [nombre, ruta] of [["inicio", "/"], ["caja", `/estaciones/${e.estaciones.caja1.id}`], ["pared", "/pared"], ["centro", "/actividad/alertas"]]) {
      await p.goto(`${e.url}${ruta}`);
      await p.getByText(TITULO).filter({ visible: true }).first().waitFor({ timeout: 15_000 });
      expect(await p.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), nombre).toBe(true);
      if (process.env.CAPTURAS) await p.screenshot({ path: `${process.env.CAPTURAS}/${nombre}.png` });
    }
    const tarjeta = p.locator('[data-regla="limite_critico"]').first();
    expect(await tarjeta.innerText()).toContain("Grave");
    expect(await tarjeta.innerText()).not.toContain("No avisar más");
  });
});
