// El «(N)» del título de la pestaña (`generateMetadata` de src/app/layout.tsx) en un navegador
// **con JavaScript**, sin recargar a mano: alertas.e2e.ts lo prueba sin JavaScript, donde cada
// acción es una carga completa. Aquí la página no se recarga nunca (una marca puesta en
// `window` sobrevive a todo el recorrido) y el título tiene que seguir igualmente:
//
// - al posponer y reanudar desde la propia página (acción de servidor con `revalidatePath`);
// - al resolverse una alerta por otro lado: desde otra pestaña se calla la regla, el motor la
//   resuelve en su vuelta y avisa por el flujo en vivo, y `AutoRefresco` pide la página con
//   `router.refresh()`, que vuelve a calcular el título.
//
// Si no hay Chromium instalado (`npx playwright install chromium`), se salta.

import { type Browser, type BrowserContext, type Page } from "playwright-core";
import { abrirNavegador } from "./navegador";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { arrancarEntorno, type EntornoE2E } from "./entorno";

const navegador: Browser | null = await abrirNavegador(import.meta.url);

let e: EntornoE2E;
let conJs: BrowserContext | null = null;
let sinJs: BrowserContext | null = null;
let humedad = 0;

beforeAll(async () => {
  // Como en alertas.e2e.ts: una caja que no responde (el motor no da veredicto de su humedad y
  // la alerta sembrada se queda como está), una alerta de humedad y un aviso de limpieza.
  e = await arrancarEntorno([], (db) => {
    const ahora_s = Math.floor(Date.now() / 1000);
    const caja = Number(
      db
        .prepare("INSERT INTO estaciones (mac, nombre, direccion, origen, creada_en) VALUES ('AA:BB:CC:DD:EE:42', 'caja1', '127.0.0.1:1', 'manual', ?)")
        .run(new Date((ahora_s - 60 * 86_400) * 1000).toISOString()).lastInsertRowid,
    );
    const alerta = db.prepare(
      `INSERT INTO alertas (estacion_id, regla, clave, estado, gravedad, titulo, mensaje, desde, activada_en, notificada_en)
       VALUES (?, ?, ?, 'activa', 'aviso', ?, ?, ?, ?, ?)`,
    );
    humedad = Number(
      alerta.run(caja, "humedad", "", "humedad fuera de consigna", "Humedad 70 %, por debajo de 85 %", ahora_s - 3600, ahora_s - 1800, ahora_s - 1800)
        .lastInsertRowid,
    );
    alerta.run(caja, "mantenimiento", "limpieza", "toca limpiar la caja", "Limpieza de la caja: 60 días desde el alta", ahora_s - 86_400, ahora_s - 86_400, ahora_s - 86_400);
    // El depósito, vaciado y limpiado hace una hora: si no, a los 60 días del alta el motor daría también ese aviso.
    db.prepare("INSERT INTO mantenimientos (estacion_id, tipo, fecha) VALUES (?, 'limpieza_deposito', ?)").run(caja, ahora_s - 3600);
  });
  conJs = (await navegador?.newContext({ viewport: { width: 1280, height: 900 }, locale: "es-ES" })) ?? null;
  sinJs = (await navegador?.newContext({ viewport: { width: 1280, height: 900 }, locale: "es-ES", javaScriptEnabled: false })) ?? null;
});

afterAll(async () => {
  await conJs?.close();
  await sinJs?.close();
  await navegador?.close();
  await e?.parar();
});

const tarjeta = (p: Page, id: number) => p.locator(`li[data-alerta="${id}"]`);

/** Espera a que el título empiece por `(n) ` y comprueba que la página no se ha recargado. */
async function tituloCon(p: Page, n: number, timeout = 15_000) {
  await expect.poll(() => p.title(), { timeout, interval: 250 }).toMatch(new RegExp(`^\\(${n}\\) .* · setops$`));
  expect(await p.evaluate(() => (window as unknown as { sinRecargar?: boolean }).sinRecargar)).toBe(true);
}

describe("título de la pestaña con JavaScript", () => {
  it.skipIf(!navegador)("posponer, reanudar y una alerta resuelta por otro lado lo cambian sin recargar", { timeout: 120_000 }, async () => {
    const p = await conJs!.newPage();
    await p.goto(`${e.url}/actividad/alertas`);
    // Cargada del todo antes de poner la marca. Si un clic llegara antes de hidratar, el
    // formulario haría una carga completa, la marca se perdería y la prueba fallaría: nunca
    // da por bueno un título traído por una recarga.
    await p.waitForFunction(() => document.readyState === "complete");
    await p.evaluate(() => {
      (window as unknown as { sinRecargar?: boolean }).sinRecargar = true;
    });
    await tituloCon(p, 2);

    // Posponer una hora desde la página: deja de contar.
    await tarjeta(p, humedad).locator("details[data-posponer] > summary").click();
    await tarjeta(p, humedad).getByRole("button", { name: "1 hora" }).click();
    await p.waitForSelector(`li[data-alerta="${humedad}"][data-estado="pospuesta"]`);
    await tituloCon(p, 1);

    // Reanudar: vuelve a contar.
    await p.locator(`[data-reanudar="${humedad}"]`).click();
    await p.waitForSelector(`li[data-alerta="${humedad}"][data-estado="activa"]`);
    await tituloCon(p, 2);

    // Desde otra pestaña (sin JavaScript) se calla la regla de humedad en la caja; el motor
    // resuelve la alerta en su siguiente vuelta y el refresco en vivo trae el título nuevo.
    const otra = await sinJs!.newPage();
    await otra.goto(`${e.url}/actividad/alertas`);
    const callar = otra.locator(`[data-no-avisar="${humedad}"]`);
    await callar.locator("summary").click();
    await callar.getByRole("button", { name: /Sí, no avisar más/ }).click();
    await otra.waitForSelector("[data-avisos-temporales] :text('caja1 ya no avisa de «Humedad fuera de consigna»')");
    await otra.close();

    await tituloCon(p, 1, 60_000);
    await p.waitForSelector(`tr[data-alerta="${humedad}"]`);
    await p.close();
  });
});
