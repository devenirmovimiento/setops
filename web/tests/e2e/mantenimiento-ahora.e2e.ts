// Los avisos de mantenimiento de «Ahora» con la base de demostración (scripts/sembrar.ts), en
// un navegador **sin JavaScript**: caja2 tiene el depósito vencido con su alerta pospuesta
// hasta mañana, así que «Ahora» no pinta el aviso ámbar sino una línea con hasta cuándo, y la
// pestaña «Mantenimiento» no lleva marca; caja1 lo tiene vencido y sin posponer: su aviso lleva
// «Hecho hoy», que lo apunta ahí mismo (un formulario) y resuelve la alerta.
// Si no hay Chromium instalado (`npx playwright install chromium`), se salta.

import { type Browser, type BrowserContext, type Page } from "playwright-core";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { sembrar, type ResultadoSembrado } from "../../scripts/sembrar";
import { abrirNavegador } from "./navegador";
import { arrancarEntorno, type EntornoE2E } from "./entorno";

const navegador: Browser | null = await abrirNavegador(import.meta.url);

let e: EntornoE2E;
let siembra: ResultadoSembrado;
let contexto: BrowserContext | null = null;

beforeAll(async () => {
  e = await arrancarEntorno([], (db) => {
    siembra = sembrar(db, { dias: 20, direcciones: { caja1: "127.0.0.1:1", caja2: "127.0.0.1:2", caja3: "127.0.0.1:3", caja4: "127.0.0.1:4" } });
  });
  contexto = (await navegador?.newContext({ viewport: { width: 1280, height: 900 }, locale: "es-ES", javaScriptEnabled: false })) ?? null;
});

afterAll(async () => {
  await contexto?.close();
  await navegador?.close();
  await e?.parar();
});

const idDe = (nombre: string) => siembra.estaciones.find((s) => s.nombre === nombre)!.id;

async function abrir(ruta: string): Promise<Page> {
  const p = await contexto!.newPage();
  await p.goto(`${e.url}${ruta}`);
  return p;
}

describe("avisos de mantenimiento en «Ahora» (demo)", () => {
  it("la siembra deja el depósito de caja2 pospuesto", () => {
    expect(siembra.alertas.pospuesta).not.toBeNull();
  });

  it.skipIf(!navegador)("caja2 (depósito pospuesto): sin aviso ámbar ni marca, con la línea de hasta cuándo", async () => {
    const p = await abrir(`/estaciones/${idDe("caja2")}`);
    expect(await p.locator("[data-mantenimiento-vencido]").count()).toBe(0);
    const linea = p.locator('[data-mantenimiento-pospuesto="deposito"]');
    expect(await linea.innerText()).toMatch(/^Depósito de agua: pospuesto hasta el .+ · Reanudar en el centro de alertas$/);
    expect(await linea.locator("a").getAttribute("href")).toBe("/actividad/alertas");
    expect(await p.locator('[data-pestana="mantenimiento"] [data-marca-pestana="aviso"]').count()).toBe(0);
    // En su subpágina, la tarjeta sigue diciendo «Toca ya», con la nota de hasta cuándo.
    await p.goto(`${e.url}/estaciones/${idDe("caja2")}/mantenimiento`);
    const tarjeta = p.locator('[data-tipo="deposito"][data-vencido]');
    expect(await tarjeta.innerText()).toMatch(/Toca ya[\s\S]*Pospuesto hasta el /);
    await p.close();
  });

  it.skipIf(!navegador)("caja1: el aviso del depósito con «Hecho hoy», que lo apunta y resuelve su alerta", { timeout: 60_000 }, async () => {
    const p = await abrir(`/estaciones/${idDe("caja1")}`);
    const aviso = p.locator('[data-mantenimiento-vencido] [data-tipo="deposito"]');
    expect(await aviso.locator("strong").first().innerText()).toBe("Toca rellenar el depósito");
    expect(await p.locator('[data-pestana="mantenimiento"] [data-marca-pestana="aviso"]').count()).toBe(1);
    expect(await aviso.getByRole("link", { name: "Con nota o repuesto" }).count()).toBe(1);
    await aviso.getByRole("button", { name: "Hecho hoy: Depósito de agua" }).click();
    await p.waitForSelector("[data-avisos-temporales] :text('Apuntado en caja1: rellenar el depósito, hoy.')");
    expect(await p.locator('[data-mantenimiento-vencido] [data-tipo="deposito"]').count()).toBe(0);
    await p.close();
    // Su alerta pasa al historial de resueltas del centro de alertas (la de caja2 sigue pospuesta).
    const centro = await abrir("/actividad/alertas");
    expect(await centro.locator("tr[data-alerta]", { hasText: "rellenar el depósito" }).count()).toBe(1);
    await centro.close();
  });
});
