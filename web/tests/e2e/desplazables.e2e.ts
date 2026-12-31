// Lo que se desplaza por dentro se alcanza con el teclado (`npm run test:e2e`): con Chromium de
// Playwright (`playwright-core`) a 390 × 844, en claro y en oscuro, sobre la web en modo demo,
// pasa la regla `scrollable-region-focusable` de axe-core por las páginas con tablas, esquemas y
// hojas anchas: el configurador de cableado, el «Armado» de una caja, las etiquetas, la guía de
// construcción, el registro de errores y cada sección del catálogo. Los tests de accesibilidad con jsdom
// (accesibilidad.e2e.ts) no la ven: jsdom no calcula el desbordamiento. Si no hay Chromium
// instalado (`npx playwright install chromium`), se salta.

import { mkdtempSync, rmSync } from "node:fs";
import { createRequire } from "node:module";
import os from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { type Browser } from "playwright-core";
import { abrirNavegador } from "./navegador";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { SECCIONES_CATALOGO } from "@/app/referencia/componentes/secciones";
import { arrancarEntorno, type EntornoE2E } from "./entorno";

const navegador: Browser | null = await abrirNavegador(import.meta.url);

const AXE = createRequire(import.meta.url).resolve("axe-core/axe.min.js");
const carpeta = mkdtempSync(path.join(os.tmpdir(), "setops-e2e-desplazables-"));
const BASE_DEMO = path.join(carpeta, "demo.db");
let e: EntornoE2E;

beforeAll(async () => {
  if (!navegador) return;
  e = await arrancarEntorno([], undefined, {
    SETOPS_DEMO: "si",
    SETOPS_DEMO_DB: BASE_DEMO,
    SETOPS_DEMO_PUERTO: "0",
    SETOPS_DEMO_DIAS: "3",
    SETOPS_DEMO_REINICIO: "no",
    SETOPS_BUSCAR_VERSIONES: "no",
  });
});

afterAll(async () => {
  await navegador?.close();
  await e?.parar();
  rmSync(carpeta, { recursive: true, force: true });
});

/** El primer id de una consulta sobre la base de la demo. */
function primerId(consulta: string): number {
  const db = new DatabaseSync(BASE_DEMO, { readOnly: true });
  try {
    return (db.prepare(consulta).get() as { id: number }).id;
  } finally {
    db.close();
  }
}

describe("regiones desplazables con foco de teclado a 390 px", () => {
  for (const tema of ["claro", "oscuro"] as const) {
    it.skipIf(!navegador)(`axe no da scrollable-region-focusable (tema ${tema})`, { timeout: 600_000 }, async () => {
      const estacion = primerId("SELECT id FROM estaciones ORDER BY id");
      const cultivo = primerId("SELECT id FROM cultivos ORDER BY id");
      const rutas = [
        "/referencia/cableado",
        "/referencia/cableado?preajuste=con-reles-ky019",
        `/estaciones/${estacion}/composicion/armado`,
        "/cultivos/etiquetas",
        `/cultivos/${cultivo}/etiqueta`,
        "/referencia/construir",
        "/sistema/errores",
        ...SECCIONES_CATALOGO.map((s) => `/referencia/componentes/${s.id}`),
      ];
      const contexto = await navegador!.newContext({
        viewport: { width: 390, height: 844 },
        isMobile: true,
        hasTouch: true,
        locale: "es-ES",
        colorScheme: tema === "oscuro" ? "dark" : "light",
      });
      await contexto.addCookies([{ name: "setops_tema", value: tema, url: e.url }]);
      const informe: string[] = [];
      const p = await contexto.newPage();
      try {
        for (const ruta of rutas) {
          const r = await p.goto(`${e.url}${ruta}`, { waitUntil: "load" });
          expect(r?.status(), `GET ${ruta}`).toBe(200);
          await p.addScriptTag({ path: AXE });
          const nodos = await p.evaluate(async () => {
            const axe = (window as unknown as { axe: { run: (c: unknown, o: unknown) => Promise<{ violations: { nodes: { target: unknown[] }[] }[] }> } }).axe;
            const res = await axe.run(document, { runOnly: { type: "rule", values: ["scrollable-region-focusable"] } });
            return res.violations.flatMap((v) => v.nodes.map((n) => n.target.join(" ")));
          });
          if (nodos.length) informe.push(`${ruta}: ${nodos.join(", ")}`);
        }
      } finally {
        await contexto.close();
      }
      expect(informe.join("\n"), "zonas que se desplazan y no se alcanzan con el teclado").toBe("");
    });
  }
});
