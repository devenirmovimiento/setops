// El calendario en el móvil (`npm run test:e2e`): con Chromium de Playwright sobre la web en
// modo demo, con una tarea vencida de ayer.
//
// - A 390 px y sin JavaScript, en el mes en curso el primer día a la vista es hoy; los días
//   pasados se despliegan al tocar su resumen, que dice cuántas quedan sin hacer, y lo vencido
//   se ve sin desplegar (y no dos veces al abrirlos).
// - A 390 px, los títulos de las fases empiezan todos en la misma línea, quepan en una o en dos.
// - A 1440 px, el mes es la rejilla y la agenda enseña los días pasados sin resumen.
//
// Con SETOPS_E2E_CAPTURAS=<carpeta>, deja una captura de cada vista.
// Si no hay Chromium instalado (`npx playwright install chromium`), se salta.

import { mkdtempSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { type Browser, type Page } from "playwright-core";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { fechaParaCampo, inicioDelDia, sumarDias } from "@/lib/tareas";
import { arrancarEntorno, type EntornoE2E } from "./entorno";
import { abrirNavegador } from "./navegador";

const navegador: Browser | null = await abrirNavegador(import.meta.url);

const ZONA = "Europe/Madrid";
const carpeta = mkdtempSync(path.join(os.tmpdir(), "setops-e2e-calendario-"));
const BASE_DEMO = path.join(carpeta, "demo.db");
const ahora_s = Math.floor(Date.now() / 1000);
const hoy = fechaParaCampo(inicioDelDia(ahora_s, ZONA), ZONA);
const ayer_s = sumarDias(ahora_s, -1, ZONA);
/** El día 1 a primera hora de un lunes no hay días pasados en el mes: nada que plegar. */
const hayPasados = !(hoy.endsWith("-01") && new Date(`${hoy}T12:00:00Z`).getUTCDay() === 1);
let e: EntornoE2E;

beforeAll(async () => {
  if (!navegador) return;
  e = await arrancarEntorno([], undefined, {
    SETOPS_TZ: ZONA,
    SETOPS_DEMO: "si",
    SETOPS_DEMO_DB: BASE_DEMO,
    SETOPS_DEMO_PUERTO: "0",
    SETOPS_DEMO_DIAS: "7",
    SETOPS_DEMO_REINICIO: "no",
  });
  const db = new DatabaseSync(BASE_DEMO);
  try {
    db.exec("PRAGMA busy_timeout = 5000");
    db.prepare("INSERT INTO tareas (tipo, titulo, vence, creada_en) VALUES ('general', 'Vencida de ayer', ?, ?)").run(ayer_s, ahora_s);
  } finally {
    db.close();
  }
});

afterAll(async () => {
  await navegador?.close();
  await e?.parar();
  rmSync(carpeta, { recursive: true, force: true });
});

async function abrir(ruta: string, ancho: number, captura: string): Promise<{ p: Page; cerrar: () => Promise<void> }> {
  const movil = ancho < 640;
  const ctx = await navegador!.newContext({ viewport: { width: ancho, height: 844 }, isMobile: movil, hasTouch: movil, javaScriptEnabled: false, locale: "es-ES" });
  const p = await ctx.newPage();
  await p.goto(`${e.url}${ruta}`, { waitUntil: "load" });
  const destino = process.env.SETOPS_E2E_CAPTURAS;
  if (destino) await p.screenshot({ path: path.join(destino, `calendario-${captura}.png`), fullPage: true });
  return { p, cerrar: () => ctx.close() };
}

/** Los días de la agenda que se ven, en orden. */
const diasVisibles = (p: Page) => p.locator(".cal-agenda > li[data-dia]:visible").evaluateAll((l) => l.map((d) => (d as HTMLElement).dataset.dia!));

describe.skipIf(!navegador)("calendario en el móvil", () => {
  for (const [ruta, nombre] of [
    ["/calendario", "mes"],
    ["/calendario?ver=agenda", "agenda"],
  ]) {
    it.skipIf(!hayPasados)(`${nombre}: empieza en hoy y lo pasado se despliega sin JavaScript`, async () => {
      const { p, cerrar } = await abrir(ruta, 390, `${nombre}-390`);
      expect((await diasVisibles(p))[0]).toBe(hoy);
      const plegado = p.locator("details[data-dias-anteriores]");
      const resumen = plegado.locator(":scope > summary");
      expect(await resumen.innerText()).toMatch(/^\d+ días? anterior(es)? · .*\d+ vencidas?$/);
      const vencida = p.locator(".cal-agenda-movil, .cal-agenda-sola").getByRole("link", { name: "Vencida de ayer" });
      expect(await vencida.count()).toBe(1);
      await resumen.click();
      expect((await diasVisibles(p))[0] < hoy).toBe(true);
      expect(await vencida.count()).toBe(1);
      await cerrar();
    });
  }

  it("los títulos de las fases, todos a la izquierda", async () => {
    const { p, cerrar } = await abrir("/calendario", 390, "fases-390");
    const terminadas = p.locator("details[data-fases-terminadas] > summary");
    if (await terminadas.count()) await terminadas.click();
    const titulos = await p.locator(".cal-tramo-agenda > a:visible").evaluateAll((enlaces) =>
      enlaces.map((a) => {
        const texto = [...a.childNodes].find((n) => n.nodeType === Node.TEXT_NODE)!;
        const rango = document.createRange();
        rango.selectNodeContents(texto);
        const lineas = [...rango.getClientRects()].map((r) => r.left - a.getBoundingClientRect().left);
        return { texto: a.textContent, lineas };
      }),
    );
    expect(titulos.length).toBeGreaterThan(0);
    for (const t of titulos) for (const x of t.lineas) expect(Math.abs(x), t.texto ?? "").toBeLessThan(2);
    await cerrar();
  });

  it("en escritorio, el mes es la rejilla y la agenda enseña los días pasados", async () => {
    const mes = await abrir("/calendario", 1440, "mes-1440");
    expect(await mes.p.locator(".cal-rejilla").isVisible()).toBe(true);
    expect(await mes.p.locator(".cal-agenda-movil").isVisible()).toBe(false);
    await mes.cerrar();
    const agenda = await abrir("/calendario?ver=agenda", 1440, "agenda-1440");
    expect(await agenda.p.locator("details[data-dias-anteriores] > summary").filter({ visible: true }).count()).toBe(0);
    expect(await agenda.p.locator(".cal-vencidas").filter({ visible: true }).count()).toBe(0);
    if (!hoy.endsWith("-01")) expect((await diasVisibles(agenda.p))[0] < hoy).toBe(true);
    await agenda.cerrar();
  });
});
