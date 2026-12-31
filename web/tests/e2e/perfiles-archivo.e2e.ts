// Exportar e importar un paquete de perfiles (src/lib/perfiles-archivo.ts) en un navegador de
// verdad (Chromium de Playwright), contra la web compilada: «Exportar» da el perfiles.json de
// todos, de uno o de los marcados; «Importar» lo sube, enseña qué pasará con cada perfil y,
// al confirmar, crea los nuevos, omite los iguales y resuelve los choques de nombre como copia
// o sustitución; un archivo malo no guarda nada. Con JavaScript y sin él. Y el error de una
// receta a la que le falta un perfil enlaza aquí. Si no hay Chromium instalado, se salta.

import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { type Browser, type Page } from "playwright-core";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { PERFILES_PREDEFINIDOS, crearPerfil } from "@/lib/perfiles";
import type { ArchivoPerfiles } from "@/lib/perfiles-archivo";
import { abrirNavegador } from "./navegador";
import { arrancarEntorno, type EntornoE2E } from "./entorno";

const navegador: Browser | null = await abrirNavegador(import.meta.url);

const DIA = PERFILES_PREDEFINIDOS[2].consignas;
const NOCHE = { ...DIA, temperatura: { objetivo_c: 15, banda_c: 2 } };

let e: EntornoE2E;

beforeAll(async () => {
  if (!navegador) return;
  e = await arrancarEntorno([{ nombre: "caja1" }], (db) => {
    crearPerfil(
      { nombre: "Shiitake de invierno", descripcion: "Con noche fría", consignas: DIA, noche: { activa: true, dia_desde: "8:00", noche_desde: "20:30", consignas: NOCHE } },
      db,
    );
    crearPerfil({ nombre: "Colonización lenta", descripcion: "", consignas: PERFILES_PREDEFINIDOS[0].consignas, noche: null, luz: null, riego_umbral_pct: null, agua: null }, db);
  });
});

afterAll(async () => {
  await navegador?.close();
  await e?.parar();
});

interface Fila {
  id: number;
  nombre: string;
  descripcion: string;
  co2_maximo_ppm: number;
  noche_activa: number;
  noche_desde_min: number | null;
  noche_t_objetivo_c: number | null;
}

/** Lee (o cambia) la base de la web: hace de «otra instalación» sin arrancar una segunda. */
function conBase<T>(tarea: (db: DatabaseSync) => T): T {
  const db = new DatabaseSync(e.base);
  try {
    return tarea(db);
  } finally {
    db.close();
  }
}

const propios = (): Fila[] =>
  conBase(
    (db) =>
      db
        .prepare("SELECT id, nombre, descripcion, co2_maximo_ppm, noche_activa, noche_desde_min, noche_t_objetivo_c FROM perfiles ORDER BY id")
        .all() as unknown as Fila[],
  );

const PANEL = 'aside[data-panel="importar-perfiles"]';

/** Sube un archivo en «Importar perfiles» y espera a la confirmación o al error. */
async function subir(p: Page, contenido: string): Promise<void> {
  await p.goto(`${e.url}/perfiles?panel=importar-perfiles`);
  await p.locator("#importar-perfiles-archivo").setInputFiles({ name: "perfiles.json", mimeType: "application/json", buffer: Buffer.from(contenido) });
  await Promise.all([p.waitForLoadState("load"), p.locator(`${PANEL} form[data-importar-perfiles] button[type="submit"]`).click()]);
  await expect
    .poll(() => p.locator(`${PANEL} form[data-confirmar-perfiles], ${PANEL} [data-resultado="mal"]`).count(), { timeout: 15_000 })
    .toBe(1);
}

/** Lo que dice la confirmación de cada perfil: nombre → situación. */
async function situaciones(p: Page): Promise<Record<string, string | null>> {
  const filas = p.locator(`${PANEL} [data-perfil-revisado]`);
  const salida: Record<string, string | null> = {};
  for (let i = 0; i < (await filas.count()); i++) {
    salida[(await filas.nth(i).getAttribute("data-perfil-revisado"))!] = await filas.nth(i).getAttribute("data-situacion");
  }
  return salida;
}

/** Pulsa «Importar» en la confirmación y espera a la lista con su aviso. */
async function confirmar(p: Page): Promise<string> {
  await Promise.all([p.waitForLoadState("load"), p.locator(`${PANEL} form[data-confirmar-perfiles] button[type="submit"]`).click()]);
  await expect.poll(() => p.locator("[data-aviso-temporal]").count(), { timeout: 15_000 }).toBe(1);
  return (await p.locator("[data-aviso-temporal]").textContent()) ?? "";
}

let original: ArchivoPerfiles;

describe.skipIf(!navegador)("exportar e importar perfiles", () => {
  it("«Exportar» da el perfiles.json de todos los propios o de uno, sin ids", async () => {
    const pagina = await (await e.pedir("/perfiles")).text();
    expect(pagina).toContain('href="/perfiles/perfiles.json?perfil=1"');
    expect(pagina).toContain('href="/perfiles?panel=exportar-perfiles"');
    expect(pagina).toContain('href="/perfiles?panel=importar-perfiles"');
    // Los predefinidos no se exportan: ya están en todas las instalaciones.
    expect(pagina.match(/data-exportar-perfil=/g)).toHaveLength(2);

    const r = await e.pedir("/perfiles/perfiles.json");
    expect(r.status).toBe(200);
    expect(r.headers.get("content-disposition")).toBe('attachment; filename="perfiles.json"');
    const texto = await r.text();
    expect(texto).not.toMatch(/"id"|propio:/);
    original = JSON.parse(texto) as ArchivoPerfiles;
    expect(original).toMatchObject({ formato: "setops-perfiles", version: 6 });
    expect(original.perfiles).toEqual([
      { nombre: "Colonización lenta", descripcion: "", consignas: PERFILES_PREDEFINIDOS[0].consignas, noche: null, luz: null, luz_brillo_pct: null, riego_umbral_pct: null, agua: null, luces: null },
      {
        nombre: "Shiitake de invierno",
        descripcion: "Con noche fría",
        consignas: DIA,
        noche: { activa: true, dia_desde_min: 480, noche_desde_min: 1230, consignas: NOCHE },
        luz: null,
        luz_brillo_pct: null,
        riego_umbral_pct: null,
        agua: null, luces: null,
      },
    ]);
    const uno = (await (await e.pedir("/perfiles/perfiles.json?perfil=2")).json()) as ArchivoPerfiles;
    expect(uno.perfiles.map((p) => p.nombre)).toEqual(["Colonización lenta"]);
    expect((await e.pedir("/perfiles/perfiles.json?perfil=99")).status).toBe(404);
  });

  it("sin JavaScript: exporta los marcados, e importa enseñando antes qué pasará; lo repetido se omite y lo malo no guarda nada", { timeout: 120_000 }, async () => {
    const contexto = await navegador!.newContext({ locale: "es-ES", javaScriptEnabled: false, acceptDownloads: true });
    const p = await contexto.newPage();

    // Exportar solo uno de los dos, desmarcando el otro.
    await p.goto(`${e.url}/perfiles?panel=exportar-perfiles`);
    const exportar = p.locator('aside[data-panel="exportar-perfiles"] form[data-exportar-perfiles]');
    expect(await exportar.locator('input[name="perfil"]:checked').count()).toBe(2);
    await exportar.locator('input[name="perfil"][value="2"]').uncheck();
    const [descarga] = await Promise.all([p.waitForEvent("download"), exportar.locator('button[type="submit"]').click()]);
    expect(descarga.suggestedFilename()).toBe("perfiles.json");
    const marcados = JSON.parse(readFileSync(await descarga.path(), "utf8")) as ArchivoPerfiles;
    expect(marcados.perfiles.map((x) => x.nombre)).toEqual(["Shiitake de invierno"]);
    // Sin ninguno marcado no baja un archivo con todos: vuelve al formulario, que lo dice.
    await exportar.locator('input[name="perfil"][value="1"]').uncheck();
    await Promise.all([p.waitForLoadState("load"), exportar.locator('button[type="submit"]').click()]);
    await expect.poll(() => p.locator("[data-ninguno-marcado]").count(), { timeout: 10_000 }).toBe(1);

    // «Otra instalación»: sin el de colonización y con el shiitake con otro CO₂.
    conBase((db) => {
      db.prepare("DELETE FROM perfiles WHERE nombre = 'Colonización lenta'").run();
      db.prepare("UPDATE perfiles SET co2_maximo_ppm = 1500 WHERE nombre = 'Shiitake de invierno'").run();
    });

    // Un archivo malo, de otra versión o con un valor fuera de rango: error claro y nada guardado.
    const antes = propios();
    await subir(p, '{"formato": "setops-perfiles", ');
    expect(await p.locator(`${PANEL} [data-resultado="mal"]`).textContent()).toContain("No se ha importado nada. El archivo no es un JSON válido");
    await subir(p, JSON.stringify({ ...original, version: 9 }));
    expect(await p.locator(`${PANEL} [data-resultado="mal"]`).textContent()).toContain("otra versión del formato (9)");
    const fuera = structuredClone(original);
    fuera.perfiles[1].consignas.humedad.objetivo_pct = 150;
    await subir(p, JSON.stringify(fuera));
    expect(await p.locator(`${PANEL} [data-resultado="mal"]`).textContent()).toMatch(/el perfil 2 \(«Shiitake de invierno»\) tiene valores que no valen: HR objetivo/);
    expect(propios()).toEqual(antes);

    // El bueno: antes de guardar se ve qué pasará, y todavía no hay nada guardado.
    await subir(p, JSON.stringify(original));
    expect(await situaciones(p)).toEqual({ "Colonización lenta": "nuevo", "Shiitake de invierno": "choque" });
    expect(await p.locator(`${PANEL} input[name="decision_1"][value="copia"]`).isChecked()).toBe(true);
    expect(propios()).toEqual(antes);
    const aviso = await confirmar(p);
    expect(aviso).toContain("2 perfiles importados (1 nuevo, 1 como copia)");
    expect(new URL(p.url()).pathname).toBe("/perfiles");
    expect(propios().map((f) => [f.nombre, f.co2_maximo_ppm, f.noche_activa, f.noche_desde_min, f.noche_t_objetivo_c])).toEqual([
      ["Shiitake de invierno", 1500, 1, 1230, 15],
      ["Colonización lenta", 5000, 0, null, null],
      ["Shiitake de invierno (copia)", 1000, 1, 1230, 15],
    ]);

    // Otra vez el mismo archivo: los dos están ya, no hay nada que importar ni botón para ello.
    await subir(p, JSON.stringify(original));
    expect(await situaciones(p)).toEqual({ "Colonización lenta": "igual", "Shiitake de invierno": "igual" });
    expect(await p.locator(`${PANEL} form[data-confirmar-perfiles] button[type="submit"]`).count()).toBe(0);
    expect(propios()).toHaveLength(3);
    await contexto.close();
  });

  it("con JavaScript: un choque de nombre se resuelve sustituyendo, y el perfil conserva su id", { timeout: 90_000 }, async () => {
    conBase((db) => db.prepare("DELETE FROM perfiles WHERE nombre = 'Shiitake de invierno (copia)'").run());
    const idAntes = propios().find((f) => f.nombre === "Shiitake de invierno")!.id;
    const contexto = await navegador!.newContext({ locale: "es-ES" });
    const p = await contexto.newPage();
    await subir(p, JSON.stringify(original));
    expect(await situaciones(p)).toEqual({ "Colonización lenta": "igual", "Shiitake de invierno": "choque" });
    await p.locator(`${PANEL} input[name="decision_1"][value="sustituir"]`).check();
    expect(await p.locator(`${PANEL} form[data-confirmar-perfiles] button[type="submit"]`).textContent()).toBe("Importar 1 perfil");
    expect(await confirmar(p)).toContain("Perfil importado (1 sustituido); 1 omitido, que ya lo tenías igual.");
    expect(propios().map((f) => [f.id, f.nombre, f.co2_maximo_ppm])).toEqual([
      [idAntes, "Shiitake de invierno", 1000],
      [propios()[1].id, "Colonización lenta", 5000],
    ]);
    await contexto.close();
  });

  it("importar una receta a la que le falta un perfil propio enlaza a importar perfiles", { timeout: 60_000 }, async () => {
    const receta = {
      formato: "setops-receta",
      version: 1,
      nombre: "Con un perfil de fuera",
      fases: [{ nombre: "Fructificación", perfil: "propio:7", perfil_nombre: "Melena de la otra casa", dias: null }],
    };
    for (const javaScriptEnabled of [false, true]) {
      const contexto = await navegador!.newContext({ locale: "es-ES", javaScriptEnabled });
      const p = await contexto.newPage();
      await p.goto(`${e.url}/recetas?panel=importar-receta`);
      await p.locator("#importar-receta-archivo").setInputFiles({ name: "receta.json", mimeType: "application/json", buffer: Buffer.from(JSON.stringify(receta)) });
      const panel = p.locator('aside[data-panel="importar-receta"]');
      await Promise.all([p.waitForLoadState("load"), panel.locator('button[type="submit"]').click()]);
      await expect.poll(() => panel.locator('[data-resultado="mal"]').count(), { timeout: 15_000 }).toBe(1);
      expect(await panel.locator('[data-resultado="mal"]').textContent()).toContain("importa antes en Perfiles el paquete de perfiles");
      expect(await panel.locator("[data-falta-perfil] a").getAttribute("href")).toBe("/perfiles?panel=importar-perfiles");
      await contexto.close();
    }
  });
});
