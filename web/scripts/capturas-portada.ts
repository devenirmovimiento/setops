// `npm run capturas-portada`: regenera las capturas reales de la portada de promoción
// (public/portada/<id>-<tema>.webp, la lista en src/lib/capturas-portada.ts). Compila la web si hace
// falta, la arranca en modo demo con el reloj parado y las cajas congeladas (como
// `npm run test:visual`), abre cada página con Chromium de Playwright en claro y en oscuro y
// guarda lo que se ve sin desplazar, en WebP. Se corre a mano tras un cambio de aspecto y los
// archivos se versionan; tests/capturas-portada.test.ts vigila que estén todos y lo que pesan.
//
// La leyenda de la demo se esconde en las capturas: enseñan la web como se ve instalada. Lo
// demás sale tal cual. Necesita Chromium de Playwright (`npx playwright-core install chromium`)
// o el que diga `SETOPS_E2E_CHROMIUM=/ruta/al/ejecutable`.

import { mkdirSync, mkdtempSync, rmSync, statSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { fileURLToPath, pathToFileURL } from "node:url";
import { chromium, type Browser, type Page } from "playwright-core";
import { CALIDAD_CAPTURA, CAPTURAS_PORTADA, CARPETA_PORTADA, TEMAS_CAPTURA, archivoCaptura, type TemaCaptura } from "../src/lib/capturas-portada";
import { arrancarEntorno } from "../tests/e2e/entorno";
import { chromiumPropio } from "../tests/e2e/navegador";

const WEB = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const DESTINO = path.join(WEB, "public", CARPETA_PORTADA);

/** El mismo instante que la regresión visual: un martes de mayo a las 10:30 en Madrid. */
const AHORA_MS = Date.UTC(2026, 4, 12, 8, 30, 0);
const ZONA = "Europe/Madrid";

/** El primer id de una consulta sobre la base de la demo. */
function primerId(base: string, consulta: string): number {
  const db = new DatabaseSync(base, { readOnly: true });
  try {
    return (db.prepare(consulta).get() as { id: number }).id;
  } finally {
    db.close();
  }
}

/** Abre la página y espera a que no quede nada por pintar (letra, imágenes, lo que hidrata). */
async function abrir(p: Page, url: string): Promise<void> {
  const r = await p.goto(url, { waitUntil: "load" });
  if (r?.status() !== 200) throw new Error(`GET ${url}: ${r?.status()}`);
  await p.addStyleTag({ content: "html[data-demo] { --alto-leyenda-demo: 0rem !important; } [data-leyenda-demo] { display: none !important; }" });
  await p.evaluate(async () => {
    await document.fonts.ready;
  });
  await p.waitForLoadState("networkidle", { timeout: 5_000 }).catch(() => undefined);
  await p.waitForTimeout(500);
}

/** PNG a WebP con el propio Chromium (un lienzo), sin dependencias de imagen. */
async function aWebp(navegador: Browser, png: Buffer): Promise<Buffer> {
  const p = await navegador.newPage();
  try {
    const base64 = await p.evaluate(
      async ({ datos, calidad }) => {
        const img = new Image();
        img.src = `data:image/png;base64,${datos}`;
        await img.decode();
        const lienzo = document.createElement("canvas");
        lienzo.width = img.naturalWidth;
        lienzo.height = img.naturalHeight;
        lienzo.getContext("2d")!.drawImage(img, 0, 0);
        return lienzo.toDataURL("image/webp", calidad).split(",")[1];
      },
      { datos: png.toString("base64"), calidad: CALIDAD_CAPTURA },
    );
    return Buffer.from(base64, "base64");
  } finally {
    await p.close();
  }
}

async function main(): Promise<void> {
  const navegador = await chromium.launch(chromiumPropio());
  const carpeta = mkdtempSync(path.join(os.tmpdir(), "setops-portada-"));
  const base = path.join(carpeta, "demo.db");
  const reloj = pathToFileURL(path.join(WEB, "tests", "visual", "reloj-fijo.mjs")).href;
  const e = await arrancarEntorno([], undefined, {
    SETOPS_DEMO: "si",
    SETOPS_DEMO_DB: base,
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
  try {
    const ids = {
      estacion: primerId(base, "SELECT id FROM estaciones ORDER BY id"),
      cultivo: primerId(base, "SELECT id FROM cultivos WHERE fin IS NULL ORDER BY id"),
    };
    mkdirSync(DESTINO, { recursive: true });
    let total = 0;
    for (const tema of TEMAS_CAPTURA as TemaCaptura[]) {
      for (const c of CAPTURAS_PORTADA) {
        const contexto = await navegador.newContext({
          viewport: { width: c.ancho, height: c.alto },
          deviceScaleFactor: 1,
          isMobile: c.movil ?? false,
          hasTouch: c.movil ?? false,
          locale: "es-ES",
          timezoneId: ZONA,
          colorScheme: tema === "oscuro" ? "dark" : "light",
          reducedMotion: "reduce",
        });
        try {
          await contexto.addCookies([{ name: "setops_tema", value: tema, url: e.url }]);
          await contexto.clock.setFixedTime(AHORA_MS);
          const p = await contexto.newPage();
          await abrir(p, `${e.url}${c.ruta(ids)}`);
          const png = await p.screenshot({ animations: "disabled", caret: "hide", scale: "css" });
          const archivo = path.join(DESTINO, archivoCaptura(c.id, tema));
          writeFileSync(archivo, await aWebp(navegador, png));
          const peso = statSync(archivo).size;
          total += peso;
          console.log(`${path.relative(WEB, archivo)}  ${(peso / 1024).toFixed(1)} KB`);
        } finally {
          await contexto.close();
        }
      }
    }
    console.log(`En total, ${(total / 1024).toFixed(1)} KB.`);
  } finally {
    await navegador.close();
    await e.parar();
    rmSync(carpeta, { recursive: true, force: true });
  }
}

await main();
