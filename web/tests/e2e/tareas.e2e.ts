// La lista de tareas en un navegador de verdad y sin JavaScript (`npm run test:e2e`): cada
// pendiente lleva «Mañana» a la vista, fuera del «⋯», y la pospone un día. Si no hay Chromium
// instalado (`npx playwright install chromium`), se salta.

import { DatabaseSync } from "node:sqlite";
import { type Browser } from "playwright-core";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { crearTarea, sumarDias } from "@/lib/tareas";
import { zonaHoraria } from "@/lib/zona-horaria";
import { arrancarEntorno, type EntornoE2E } from "./entorno";
import { abrirNavegador } from "./navegador";

const navegador: Browser | null = await abrirNavegador(import.meta.url);

let e: EntornoE2E;
let id = 0;
let vence = 0;

beforeAll(async () => {
  if (!navegador) return;
  e = await arrancarEntorno([], (db) => {
    const ahora_s = Math.floor(Date.now() / 1000);
    const tarea = crearTarea({ tipo: "general", titulo: "Ordenar el armario", vence: ahora_s }, zonaHoraria(), ahora_s, db);
    crearTarea({ tipo: "compra", titulo: "Comprar alcohol" }, zonaHoraria(), ahora_s, db);
    id = tarea.id;
    vence = tarea.vence!;
  });
});

afterAll(async () => {
  await navegador?.close();
  await e?.parar();
});

/** Cuándo vence ahora la tarea, leído de la base de la web. */
function venceEnLaBase(): number {
  const db = new DatabaseSync(e.base, { readOnly: true });
  try {
    return (db.prepare("SELECT vence FROM tareas WHERE id = ?").get(id) as { vence: number }).vence;
  } finally {
    db.close();
  }
}

describe("«Mañana» en la lista de tareas, sin JavaScript", () => {
  it.skipIf(!navegador)("está a la vista en cada pendiente, fuera del menú, y la pospone un día", { timeout: 120_000 }, async () => {
    const sinJs = await navegador!.newContext({ javaScriptEnabled: false, locale: "es-ES" });
    try {
      const p = await sinJs.newPage();
      await p.goto(`${e.url}/tareas`, { waitUntil: "load" });
      const pendientes = await p.locator("li[data-tarea]").all();
      expect(pendientes).toHaveLength(2);
      for (const tarea of pendientes) {
        expect(await tarea.locator("[data-posponer]").isVisible()).toBe(true);
        expect(await tarea.locator("[data-menu-acciones] [data-posponer]").count()).toBe(0);
      }
      await p.locator(`li[data-tarea="${id}"] [data-posponer]`).click();
      await expect.poll(venceEnLaBase).toBe(sumarDias(vence, 1, zonaHoraria()));
    } finally {
      await sinJs.close();
    }
  });
});
