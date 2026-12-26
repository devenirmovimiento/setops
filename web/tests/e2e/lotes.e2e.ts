// Acciones sobre varias cajas (src/lib/lotes.ts) en un navegador de verdad contra la web
// compilada: aplicar un perfil desde la tabla con una caja caída en medio, reintentar solo esa,
// pausar una zona sin JavaScript y el despliegue escalonado del firmware desde Sistema. Si no hay
// Chromium instalado, se salta. Con SETOPS_E2E_CAPTURAS=<carpeta>, deja capturas.

import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import type { Browser, Page } from "playwright-core";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { guardarClaveOta } from "@/lib/estaciones";
import { crearZona, ponerZonaDeEstacion } from "@/lib/zonas";
import { arrancarSimulador } from "../../simulador/estacion-simulada";
import { arrancarEntorno, type EntornoE2E } from "./entorno";
import { abrirNavegador } from "./navegador";

const navegador: Browser | null = await abrirNavegador(import.meta.url);
const carpeta = process.env.SETOPS_E2E_CAPTURAS;
const CLAVE = "clave-de-prueba-9f3a";
const NUEVA = "9.9.9";

let e: EntornoE2E;
let firmwares: string;

/** Imagen de ESP32 de juguete con su versión, como la que acepta el simulador. */
function imagen(version: string): Uint8Array {
  const b = new Uint8Array(4096);
  b[0] = 0xe9;
  b[1] = 1;
  new DataView(b.buffer).setUint32(32, 0xabcd5432, true);
  b.set(new TextEncoder().encode(version), 48);
  return b;
}

beforeAll(async () => {
  if (!navegador) return;
  firmwares = mkdtempSync(path.join(os.tmpdir(), "setops-e2e-firmware-"));
  writeFileSync(path.join(firmwares, `setops-firmware-${NUEVA}.bin`), imagen(NUEVA));
  e = await arrancarEntorno(
    ["caja1", "caja2", "caja3"].map((nombre) => ({ nombre, claveOta: CLAVE, reinicioOtaMs: 50, arranqueOtaMs: 200 })),
    (db, cajas) => {
      const zona = crearZona("Sala A", db);
      ponerZonaDeEstacion(cajas.caja1.id, zona.id, db);
      ponerZonaDeEstacion(cajas.caja3.id, zona.id, db);
      guardarClaveOta(cajas.caja1.id, CLAVE, db);
    },
    { SETOPS_FIRMWARE_DIR: firmwares, SETOPS_OTA_AUTO: "no" },
  );
});
afterAll(async () => {
  await navegador?.close();
  await e?.parar();
  if (firmwares) rmSync(firmwares, { recursive: true, force: true });
});

async function abrir(ruta: string, opciones: { ancho?: number; javaScriptEnabled?: boolean } = {}): Promise<Page> {
  const { ancho = 1280, javaScriptEnabled = true } = opciones;
  const contexto = await navegador!.newContext({ viewport: { width: ancho, height: 900 }, locale: "es-ES", javaScriptEnabled });
  const p = await contexto.newPage();
  await p.goto(`${e.url}${ruta}`, { waitUntil: "load" });
  return p;
}

/** La página cabe a lo ancho y, si se piden, su captura en escritorio y en el móvil. */
async function mirar(p: Page, nombre: string): Promise<void> {
  for (const ancho of [1280, 390]) {
    await p.setViewportSize({ width: ancho, height: 900 });
    expect(await p.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), `${nombre} a ${ancho}`).toBeLessThanOrEqual(0);
    if (carpeta) await p.screenshot({ path: `${carpeta}/${nombre}-${ancho}.png` });
  }
  await p.setViewportSize({ width: 1280, height: 900 });
}

const paso = (p: Page, caja: string) => p.locator(`[data-paso-lote="${caja}"]`);
const terminado = (p: Page, timeout = 25_000) => p.locator('[data-lote-terminado="si"]').waitFor({ timeout });

describe.skipIf(!navegador)("acciones sobre varias cajas", () => {
  it("aplica un perfil desde la tabla con una caja caída, y se reintenta solo esa", { timeout: 60_000 }, async () => {
    const { caja2 } = e.estaciones;
    const { puerto } = caja2.sim;
    await caja2.sim.parar();
    const p = await abrir("/estaciones?ver=tabla");
    for (const { id } of Object.values(e.estaciones)) await p.locator(`[data-elegir-caja="${id}"]`).check();
    await mirar(p, "barra");
    await p.locator('[data-accion-seleccion="perfil"]').click();
    await p.locator("#perfil-lote").selectOption("predefinido:shiitake");
    await p.getByRole("button", { name: "Ver los cambios" }).click();
    await p.locator('[data-prevision="caja1"]').getByText("HR objetivo: 90 → 87 %").waitFor();
    expect(e.estaciones.caja1.sim.estacion.consignas.humedad.objetivo_pct).toBe(90);
    await mirar(p, "previa-perfil");
    await p.locator("[data-empezar-lote]").click();
    await terminado(p);
    expect(await paso(p, "caja1").getAttribute("data-estado-paso")).toBe("hecho");
    expect(await paso(p, "caja2").getAttribute("data-estado-paso")).toBe("fallo");
    expect(await paso(p, "caja3").getAttribute("data-estado-paso")).toBe("hecho");
    expect(e.estaciones.caja3.sim.estacion.consignas.humedad.objetivo_pct).toBe(87);
    await mirar(p, "resultado-perfil");

    caja2.sim = await arrancarSimulador({ nombre: "caja2", host: "127.0.0.1", puerto, claveOta: CLAVE, reinicioOtaMs: 50, arranqueOtaMs: 200 });
    await p.locator("[data-reintentar-lote]").click();
    await p.locator("#perfil-lote").selectOption("predefinido:shiitake");
    await p.getByRole("button", { name: "Ver los cambios" }).click();
    await p.locator('[data-prevision="caja2"]').waitFor();
    expect(await p.locator("[data-prevision]").count()).toBe(1);
    await p.locator("[data-empezar-lote]").click();
    await terminado(p);
    expect(caja2.sim.estacion.consignas.humedad.objetivo_pct).toBe(87);
  });

  it("pausa y reanuda una zona desde su cabecera, sin JavaScript", async () => {
    const pausadas = () => Object.values(e.estaciones).map((x) => x.sim.estacion.pausa().activa);
    const p = await abrir("/", { javaScriptEnabled: false });
    const menu = p.locator("[data-menu-lote]").first();
    await menu.locator("summary").click();
    if (carpeta) await p.screenshot({ path: `${carpeta}/zona-1280.png`, fullPage: true });
    await menu.locator('[data-accion-lote="pausar"]').click();
    expect(await p.locator("[data-prevision]").count()).toBe(2);
    await p.getByRole("button", { name: "Pausar 2 cajas 20 min" }).click();
    await expect.poll(pausadas).toEqual([true, false, true]);
    await p.goto(`${e.url}/estaciones?zona=1&ver=tarjetas`);
    await p.locator("[data-menu-lote] summary").click();
    await p.locator('[data-accion-lote="reanudar"]').click();
    await p.locator("[data-empezar-lote]").click();
    await expect.poll(pausadas).toEqual([false, false, false]);
  });

  it("el firmware va escalonado desde Sistema: primero una, y se ve mientras ocurre", { timeout: 60_000 }, async () => {
    const versiones = () => Object.values(e.estaciones).map((x) => x.sim.estacion.version === NUEVA);
    const p = await abrir("/sistema/firmware");
    expect(await p.locator('[data-firmware-caja][data-pendiente="si"]').count()).toBe(3);
    await mirar(p, "firmware");
    await p.locator("[data-preparar-despliegue]").click();
    // La caja1 tiene la suya guardada; de las otras, se escribe la de la caja3 y la caja2 se queda sin ella.
    await p.getByLabel("Contraseña de actualización de caja3").fill(CLAVE);
    expect(await p.getByLabel("Contraseña de actualización de caja1").count()).toBe(0);
    await mirar(p, "previa-firmware");
    await p.locator("[data-empezar-lote]").click();
    await expect.poll(versiones, { timeout: 20_000 }).toEqual([true, false, false]);
    const sistema = await abrir("/sistema/firmware");
    expect(await paso(sistema, "caja1").getAttribute("data-estado-paso")).toBe("en_curso");
    expect(await paso(sistema, "caja3").getAttribute("data-estado-paso")).toBe("pendiente");
    await mirar(sistema, "despliegue");
    // El minuto de prueba, adelantado en las que ya llevan el nuevo.
    const reloj = setInterval(() => {
      for (const { sim } of Object.values(e.estaciones)) if (sim.estacion.version === NUEVA) sim.estacion.paso(60);
    }, 500);
    try {
      await terminado(sistema, 45_000);
    } finally {
      clearInterval(reloj);
    }
    expect(versiones()).toEqual([true, false, true]);
    expect(await paso(sistema, "caja2").textContent()).toContain("Falta su contraseña de actualización");
  });
});
