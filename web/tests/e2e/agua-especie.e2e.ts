// El pH y la conductividad del agua por especie y fase (Delicadas 19) en la web compilada, con dos
// cajas simuladas: una con las sondas del agua calibradas y otra sin ellas. El formulario de la
// especie sin JavaScript, su ficha, el aviso `agua_critica` (que no es grave y se puede callar) y
// «Cómo va» del cultivo, con sonda y sin ella, apuntando la medida a mano en el diario. Si no hay
// Chromium instalado, se salta lo del navegador.

import { DatabaseSync } from "node:sqlite";
import { type Browser } from "playwright-core";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { crearCultivo } from "@/lib/cultivos";
import { guardarEspecie } from "@/lib/especies-propias";
import { abrirNavegador } from "./navegador";
import { arrancarEntorno, type EntornoE2E } from "./entorno";

const navegador: Browser | null = await abrirNavegador(import.meta.url);

let e: EntornoE2E;
let conSonda: number;
let sinSonda: number;

beforeAll(async () => {
  e = await arrancarEntorno(
    [{ nombre: "caja1", sondasAgua: true }, { nombre: "caja2" }],
    (db, { caja1, caja2 }) => {
      // Agua demasiado alcalina para una carnívora (el simulador no pasa de 8); su fase no dice cuánto aguanta.
      caja1.sim.estacion.agua.ph = 7.99;
      const fases = [
        {
          nombre: "Crecimiento",
          dias: null,
          temperatura: null,
          humedad: null,
          perfil: null,
          ph: { min: 5, max: 6.5 },
          ec: { min: 0, max: 100 },
          criticos: { ph: { min: 4, max: 7.5, aguante_min: null }, ec: { min: null, max: 5000, aguante_min: null } },
        },
      ];
      guardarEspecie({ nombre: "Carnívora de turbera", cientifico: "", tipo: "planta", notas: { dificultad: null }, fases }, null, db);
      const inicio = Math.floor(Date.now() / 1000) - 86_400;
      conSonda = crearCultivo(caja1.id, { nombre: "Drosera 1", especie: "Carnívora de turbera", tipo: "planta", inicio }, db).id;
      sinSonda = crearCultivo(caja2.id, { nombre: "Drosera 2", especie: "Carnívora de turbera", tipo: "planta", inicio }, db).id;
    },
    { SETOPS_ALERTA_AGUA_CRITICA_MIN: "0.1" },
  );
});
afterAll(async () => {
  await navegador?.close();
  await e?.parar();
});

const captura = async (p: import("playwright-core").Page, nombre: string) => {
  if (process.env.CAPTURAS) await p.screenshot({ path: `${process.env.CAPTURAS}/${nombre}.png`, fullPage: true });
};

describe("pH y conductividad del agua por especie", () => {
  it("la API da el aviso con el cultivo, el valor y el límite, y no como grave; la caja sin sondas no avisa", { timeout: 70_000 }, async () => {
    type Lista = { resumen: { activas: number; graves: number }; alertas: Record<string, string>[] };
    const lista = async () => (await (await e.pedir("/api/v1/alertas")).json()) as Lista;
    await expect.poll(async () => (await lista()).alertas.filter((a) => a.regla === "agua_critica").length, { timeout: 60_000, interval: 1000 }).toBe(1);
    const { alertas, resumen } = await lista();
    const [a] = alertas.filter((x) => x.regla === "agua_critica");
    expect(a).toMatchObject({ gravedad: "aviso", titulo: "agua: pH fuera del límite crítico de «Drosera 1»" });
    expect(a.mensaje).toMatch(/^pH del agua: [78],\d+, por encima del límite crítico de «Drosera 1»: 7,5 en la fase «Crecimiento»\. Es el agua del depósito/);
    expect(resumen.graves).toBe(0);
  });

  it.skipIf(!navegador)("«Cómo va» enseña lo que pide la fase y lo que mide la sonda, y el aviso se puede callar", { timeout: 60_000 }, async () => {
    const p = await (await navegador!.newContext({ locale: "es-ES", viewport: { width: 390, height: 844 } })).newPage();
    await p.goto(`${e.url}/cultivos/${conSonda}`);
    const bloque = p.locator("[data-como-va] [data-agua-fase]");
    await bloque.waitFor({ timeout: 15_000 });
    const texto = await bloque.innerText();
    expect(texto).toContain("ideal 5-6,5; la daña menos de 4 o más de 7,5");
    expect(texto).toMatch(/La sonda de pH mide [78],\d+: fuera del límite crítico\./);
    expect(texto).toMatch(/La sonda de conductividad mide [\d.]+ µS\/cm: fuera del ideal, sin llegar al crítico\./);
    expect(await bloque.locator("[data-apuntar-agua]").count()).toBe(0);
    expect(await p.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    await captura(p, "cultivo-con-sonda");
    await p.goto(`${e.url}/actividad/alertas`);
    const tarjeta = p.locator('[data-regla="agua_critica"]').first();
    await tarjeta.waitFor({ timeout: 15_000 });
    expect(await tarjeta.innerText()).not.toContain("Grave");
    expect(await tarjeta.innerText()).toContain("No avisar más");
    await captura(p, "centro-alertas");
    await p.close();
  });

  it.skipIf(!navegador)("sin sonda y sin JavaScript: enseña lo que pide y la medida a mano se apunta en el diario", { timeout: 60_000 }, async () => {
    const p = await (await navegador!.newContext({ locale: "es-ES", javaScriptEnabled: false })).newPage();
    await p.goto(`${e.url}/cultivos/${sinSonda}`);
    const bloque = p.locator("[data-como-va] [data-agua-fase]");
    expect(await bloque.innerText()).toContain("La caja no lleva sonda de pH: mídelo a mano.");
    await captura(p, "cultivo-sin-sonda");
    await bloque.locator('[data-apuntar-agua="ph"]').click();
    const formulario = p.locator('form[data-formulario="anotacion"]');
    // El diario ya sabe guardar una medida con nombre propio: llega elegida.
    expect(await formulario.locator('input[name="tipo"]:checked').getAttribute("value")).toBe("medida");
    expect(await formulario.locator('select[name="medida"]').inputValue()).toBe("pH del agua");
    await formulario.locator('input[name="valor"]').fill("7,9");
    await captura(p, "anotar-medida");
    await Promise.all([p.waitForNavigation({ timeout: 15_000 }), formulario.locator('button[type="submit"]').click()]);
    await p.goto(`${e.url}/cultivos/${sinSonda}`);
    expect(await p.locator("[data-como-va] [data-agua-fase]").innerText()).toMatch(/Última medida a mano: 7,9, el [^(]+\(fuera del límite crítico\)\./);
    const db = new DatabaseSync(e.base, { readOnly: true });
    try {
      expect({ ...db.prepare("SELECT tipo, medida, valor, unidad_medida FROM anotaciones WHERE cultivo_id = ? AND tipo = 'medida'").get(sinSonda) }).toEqual({
        tipo: "medida",
        medida: "pH del agua",
        valor: 7.9,
        unidad_medida: null,
      });
    } finally {
      db.close();
    }
    await p.close();
  });

  it.skipIf(!navegador)("el formulario de la especie los guarda sin JavaScript, y la ficha los enseña", { timeout: 60_000 }, async () => {
    const p = await (await navegador!.newContext({ locale: "es-ES", javaScriptEnabled: false })).newPage();
    await p.goto(`${e.url}/recetas?panel=nueva-especie`);
    const alta = p.locator('form[data-formulario-especie="alta"]');
    await alta.locator('input[name="nombre"]').fill("Orquídea de agua blanda");
    await alta.locator('select[name="tipo"]').selectOption("planta");
    await alta.locator('input[name="fase_0_nombre"]').fill("Crecimiento");
    await alta.locator('[data-limites-fase="0"] > summary').click();
    for (const [campo, valor] of Object.entries({ ph_min: "5.5", ph_max: "6.5", ph_crit_min: "4.5", ph_aguante_min: "2880", ec_min: "80", ec_max: "130", ec_crit_max: "500" })) {
      await alta.locator(`input[name="fase_0_${campo}"]`).fill(valor);
    }
    await captura(p, "formulario-especie");
    await Promise.all([p.waitForNavigation({ timeout: 15_000 }), alta.locator('button[type="submit"]').click()]);
    const db = new DatabaseSync(e.base, { readOnly: true });
    try {
      const fila = db
        .prepare("SELECT f.ph_min, f.ph_max, f.ph_crit_min, f.ph_crit_max, f.ph_aguante_min, f.ec_min, f.ec_max, f.ec_crit_max FROM especie_fases f JOIN especies e ON e.id = f.especie_id WHERE e.nombre = ?")
        .get("Orquídea de agua blanda");
      expect({ ...fila }).toEqual({ ph_min: 5.5, ph_max: 6.5, ph_crit_min: 4.5, ph_crit_max: null, ph_aguante_min: 2880, ec_min: 80, ec_max: 130, ec_crit_max: 500 });
    } finally {
      db.close();
    }
    await p.goto(`${e.url}/recetas`);
    const ficha = p.locator("[data-ficha-especie]").filter({ hasText: "El pH y la conductividad son los del agua" }).last();
    const filas = await ficha.locator('[data-limite="ph"], [data-limite="ec"]').evaluateAll((trs) => trs.map((tr) => [...tr.querySelectorAll("th[scope=row], td")].map((c) => c.textContent)));
    expect(filas).toEqual([
      ["pH del agua", "5,5-6,5", "menos de 4,5", "2 días"],
      ["Conductividad del agua", "80-130 µS/cm", "más de 500 µS/cm", "no se sabe"],
    ]);
    await ficha.scrollIntoViewIfNeeded();
    await captura(p, "ficha-especie");
    await p.close();
  });
});
