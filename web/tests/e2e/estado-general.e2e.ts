// El chip de estado general de la estación (`EstadoGeneral`) de extremo a extremo: con algo
// que mirar, se toca y abre la lista de motivos (un `popover`), con un enlace por motivo, en
// cada subsección de la estación; Escape o tocar fuera la cierra. Se prueba en un móvil táctil
// con JavaScript y en un navegador **sin JavaScript** con el teclado. La caja no responde (no
// hay simulador en su dirección) y tiene una alerta de humedad activa. Si no hay Chromium
// instalado (`npx playwright install chromium`), se salta.

import { type Browser, type Page } from "playwright-core";
import { abrirNavegador } from "./navegador";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { PAGINAS_ESTACION, rutaPagina } from "@/lib/secciones-estacion";
import { arrancarEntorno, type EntornoE2E } from "./entorno";

const navegador: Browser | null = await abrirNavegador(import.meta.url);

let e: EntornoE2E;
let caja = 0;

beforeAll(async () => {
  e = await arrancarEntorno([], (db) => {
    const ahora_s = Math.floor(Date.now() / 1000);
    caja = Number(
      db
        .prepare("INSERT INTO estaciones (mac, nombre, direccion, origen, creada_en) VALUES ('AA:BB:CC:DD:EE:51', 'caja1', '127.0.0.1:1', 'manual', ?)")
        .run(new Date(ahora_s * 1000).toISOString()).lastInsertRowid,
    );
    db.prepare(
      `INSERT INTO alertas (estacion_id, regla, clave, estado, gravedad, titulo, mensaje, desde, activada_en, notificada_en)
       VALUES (?, 'humedad', '', 'activa', 'aviso', 'humedad fuera de consigna', 'Humedad 70 %, por debajo de 85 %', ?, ?, ?)`,
    ).run(caja, ahora_s - 3600, ahora_s - 1800, ahora_s - 1800);
  });
});

afterAll(async () => {
  await navegador?.close();
  await e?.parar();
});

const boton = (p: Page) => p.locator("[data-cabecera-seccion] [data-abrir-estado-general]");
const lista = (p: Page) => p.locator("[data-cabecera-seccion] [data-lista-estado-general]");

describe("el chip de estado general se abre con sus motivos", () => {
  it.skipIf(!navegador)("en un móvil, en cada subsección: tocarlo abre la lista con un enlace por motivo; Escape y tocar fuera la cierran", { timeout: 120_000 }, async () => {
    const contexto = await navegador!.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, locale: "es-ES" });
    try {
      const p = await contexto.newPage();
      for (const { id } of PAGINAS_ESTACION) {
        const ruta = rutaPagina(caja, id);
        await p.goto(`${e.url}${ruta}`, { waitUntil: "load" });
        expect(await lista(p).isVisible(), ruta).toBe(false);
        // El botón se toca en 44 px.
        const caja44 = await boton(p).boundingBox();
        expect(caja44!.height, ruta).toBeGreaterThanOrEqual(44);
        expect(caja44!.width, ruta).toBeGreaterThanOrEqual(44);

        await boton(p).tap();
        await expect.poll(() => lista(p).isVisible(), { message: ruta }).toBe(true);
        const motivos = lista(p).locator("li");
        expect(await motivos.count(), ruta).toBeGreaterThanOrEqual(2);
        for (const m of await motivos.all()) expect(await m.locator("a[href]").count(), ruta).toBeGreaterThanOrEqual(1);
        expect(await lista(p).innerText()).toContain("No responde");
        expect(await lista(p).locator("a", { hasText: "Ver su placa" }).getAttribute("href")).toBe(rutaPagina(caja, "composicion"));

        await p.keyboard.press("Escape");
        await expect.poll(() => lista(p).isVisible(), { message: ruta }).toBe(false);

        // Tocar fuera también la cierra.
        await boton(p).tap();
        await expect.poll(() => lista(p).isVisible(), { message: ruta }).toBe(true);
        await p.touchscreen.tap(195, 800);
        await expect.poll(() => lista(p).isVisible(), { message: ruta }).toBe(false);
      }
    } finally {
      await contexto.close();
    }
  });

  it.skipIf(!navegador)("sin JavaScript y con el teclado: se abre, se sigue su enlace y el lector lee los motivos", { timeout: 60_000 }, async () => {
    const contexto = await navegador!.newContext({ viewport: { width: 1280, height: 900 }, locale: "es-ES", javaScriptEnabled: false });
    try {
      const p = await contexto.newPage();
      await p.goto(`${e.url}/estaciones/${caja}`);
      // Lo que lee el lector de pantalla: el nivel y los motivos, en el nombre del botón.
      expect(await p.getByRole("button", { name: /^No responde ?: No responde · humedad fuera de consigna$/ }).count()).toBe(1);
      await boton(p).focus();
      await p.keyboard.press("Enter");
      await expect.poll(() => lista(p).isVisible()).toBe(true);
      await p.keyboard.press("Escape");
      await expect.poll(() => lista(p).isVisible()).toBe(false);
      await p.keyboard.press("Space");
      await expect.poll(() => lista(p).isVisible()).toBe(true);
      await lista(p).locator("a", { hasText: "Ir a la caja" }).first().click();
      await p.waitForURL(`${e.url}/estaciones/${caja}`);
    } finally {
      await contexto.close();
    }
  });
});
