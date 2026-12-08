// `npx tsx scripts/capturas-direcciones.ts`: las capturas de docs/interfaz/direcciones/. Abre
// /sistema/componentes/direcciones con cada dirección (src/lib/direcciones.ts) y con la web de
// hoy, en claro y en oscuro, a 1440 y a 390 px, sobre la web en modo demo con el reloj parado
// (como `npm run test:visual`), y guarda la página entera en JPEG. Compila si hace falta.

import { mkdirSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { createRequire } from "node:module";
import os from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { chromium } from "playwright-core";
import { arrancarEntorno } from "../tests/e2e/entorno";
import { DIRECCIONES } from "../src/lib/direcciones";

const AQUI = path.dirname(fileURLToPath(import.meta.url));
const AXE = readFileSync(createRequire(import.meta.url).resolve("axe-core/axe.min.js"), "utf8");
/** Lo que falla en alguna captura: la página se sale de la ventana o algún texto no llega a AA. */
const problemas: string[] = [];
const DESTINO = path.resolve(AQUI, "../../docs/interfaz/direcciones");
const AHORA_MS = Date.UTC(2026, 11, 5, 11, 0, 0);
const ZONA = "Europe/Madrid";
const ANCHOS = [1440, 390] as const;
const TEMAS = ["claro", "oscuro"] as const;
const CASOS: { id: string; consulta: string; anchos: readonly number[] }[] = [
  ...DIRECCIONES.map((d) => ({ id: d.id, consulta: `?direccion=${d.id}`, anchos: ANCHOS })),
  // La de hoy, solo en escritorio: para comparar.
  { id: "hoy", consulta: "", anchos: [1440] },
];

const carpeta = mkdtempSync(path.join(os.tmpdir(), "setops-direcciones-"));
const reloj = pathToFileURL(path.resolve(AQUI, "../tests/visual/reloj-fijo.mjs")).href;
const e = await arrancarEntorno([], undefined, {
  SETOPS_DEMO: "si",
  SETOPS_DEMO_DB: path.join(carpeta, "demo.db"),
  SETOPS_DEMO_PUERTO: "0",
  SETOPS_DEMO_DIAS: "7",
  SETOPS_DEMO_REINICIO: "no",
  SETOPS_DEMO_CONGELADA: "si",
  SETOPS_BUSCAR_VERSIONES: "no",
  SETOPS_TZ: ZONA,
  TZ: ZONA,
  SETOPS_RELOJ_FIJO_MS: String(AHORA_MS),
  NODE_OPTIONS: `${process.env.NODE_OPTIONS ?? ""} --import ${reloj}`.trim(),
});
const navegador = await chromium.launch();
mkdirSync(DESTINO, { recursive: true });

try {
  for (const caso of CASOS) {
    for (const tema of TEMAS) {
      for (const ancho of caso.anchos) {
        const movil = ancho < 600;
        const contexto = await navegador.newContext({
          viewport: { width: ancho, height: 900 },
          deviceScaleFactor: 1,
          isMobile: movil,
          hasTouch: movil,
          locale: "es-ES",
          timezoneId: ZONA,
          colorScheme: tema === "oscuro" ? "dark" : "light",
          reducedMotion: "reduce",
        });
        await contexto.addCookies([{ name: "setops_tema", value: tema, url: e.url }]);
        await contexto.clock.setFixedTime(AHORA_MS);
        const p = await contexto.newPage();
        const r = await p.goto(`${e.url}/sistema/componentes/direcciones${caso.consulta}`, { waitUntil: "load" });
        if (r?.status() !== 200) throw new Error(`GET ${caso.consulta}: ${r?.status()}`);
        if (caso.id !== "hoy") await p.waitForFunction((id) => document.documentElement.dataset.direccion === id, caso.id);
        await p.evaluate(() => document.fonts.ready);
        await p.waitForLoadState("networkidle", { timeout: 5_000 }).catch(() => undefined);
        await p.waitForTimeout(300);
        // La ventana tan alta como la página: si no, lo fijo (la barra lateral) sale cortado.
        const alto = await p.evaluate(() => document.documentElement.scrollHeight);
        await p.setViewportSize({ width: ancho, height: Math.max(900, alto) });
        await p.waitForTimeout(200);
        // Las fuentes que pide la dirección, cargadas de verdad (no el respaldo).
        const cargadas = await p.evaluate(() => [...document.fonts].filter((f) => f.status === "loaded").map((f) => f.family));
        // Nada se sale por los lados.
        const anchoPagina = await p.evaluate(() => document.documentElement.scrollWidth);
        if (anchoPagina > ancho) problemas.push(`${caso.id}-${tema}-${ancho}: la página mide ${anchoPagina} px de ancho`);
        // Contraste de lo que se ve de verdad (axe-core, regla color-contrast, WCAG AA).
        await p.addScriptTag({ content: AXE });
        const fallos = await p.evaluate(async () => {
          const axe = (window as unknown as { axe: { run: (c: unknown, o: unknown) => Promise<{ violations: { nodes: { target: string[]; failureSummary: string }[] }[] }> } }).axe;
          const r = await axe.run(document, { runOnly: { type: "rule", values: ["color-contrast"] } });
          return r.violations.flatMap((v) => v.nodes.map((n) => `${n.target.join(" ")}: ${n.failureSummary.split("\n").slice(1).join(" ")}`));
        });
        for (const f of fallos) problemas.push(`${caso.id}-${tema}-${ancho}: ${f}`);
        const archivo = path.join(DESTINO, `${caso.id}-${tema}-${ancho}.jpg`);
        await p.screenshot({ path: archivo, fullPage: true, type: "jpeg", quality: 80, animations: "disabled", caret: "hide" });
        console.log(
          `${path.relative(process.cwd(), archivo)} · letras: ${[...new Set(cargadas)].join(", ") || "las del sistema"} · ` +
            `ancho ${anchoPagina} px · contraste: ${fallos.length === 0 ? "AA en todo" : `${fallos.length} fallos`}`,
        );
        await contexto.close();
      }
    }
  }
  if (problemas.length > 0) {
    console.error(problemas.join("\n"));
    process.exitCode = 1;
  }
} finally {
  await navegador.close();
  await e.parar();
  rmSync(carpeta, { recursive: true, force: true });
}
