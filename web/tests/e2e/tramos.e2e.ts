// Más de dos tramos al día (src/lib/tramos.ts) en un navegador de verdad contra la web compilada
// y sin JavaScript: un perfil con día, noche y dos tramos de más se aplica a una caja que los
// admite (la placa recibe los cuatro) y a otra con un firmware anterior (recibe día y noche, y la
// web lo dice); el día se ve en la barra de 24 h con su lista, también en un móvil, sin desbordar.
// Con `SETOPS_CAPTURAS=<carpeta>` deja capturas para mirarlas. Si no hay Chromium, se salta.

import { mkdirSync } from "node:fs";
import path from "node:path";
import type { Browser, Page } from "playwright-core";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { crearCultivo } from "../../src/lib/cultivos";
import { guardarPerfil } from "../../src/lib/perfiles";
import { programar } from "../../src/lib/programaciones";
import { arrancarEntorno, type EntornoE2E } from "./entorno";
import { abrirNavegador } from "./navegador";

const navegador: Browser | null = await abrirNavegador(import.meta.url);
const CAPTURAS = process.env.SETOPS_CAPTURAS;
const MOVIL = { width: 390, height: 844 };
const ANCHO = { width: 1280, height: 900 };

const consignas = (hr: number) => ({
  humedad: { objetivo_pct: hr, banda_pct: 5 },
  co2: { maximo_ppm: 900 },
  temperatura: { objetivo_c: 22, banda_c: 1.5 },
  renovacion: { periodo_s: 900, duracion_s: 60 },
});

let e: EntornoE2E;
const cultivos: Record<string, number> = {};

beforeAll(async () => {
  if (!navegador) return;
  if (CAPTURAS) mkdirSync(CAPTURAS, { recursive: true });
  e = await arrancarEntorno([{ nombre: "caja1" }, { nombre: "caja2", sinTramos: true }], (db, estaciones) => {
    const ahora = Math.floor(Date.now() / 1000);
    const destete = guardarPerfil("Destete", consignas(90), db, {
      activa: true,
      dia_desde: "08:00",
      noche_desde: "20:00",
      consignas: consignas(92),
      tramos: [
        { desde: "11:00", consignas: consignas(80) },
        { desde: "11:30", consignas: consignas(88) },
      ],
    }).perfil;
    for (const caja of ["caja1", "caja2"]) {
      cultivos[caja] = crearCultivo(estaciones[caja].id, { nombre: `Injertos de ${caja}`, inicio: ahora }, db).id;
      programar(cultivos[caja], { perfil: destete.id, cuando: ahora }, ahora, db);
    }
  });
}, 600_000);

afterAll(async () => {
  await e?.parar();
  await navegador?.close();
});

async function abrir(ruta: string, viewport = ANCHO): Promise<Page> {
  const contexto = await navegador!.newContext({ viewport, locale: "es-ES", javaScriptEnabled: false });
  const p = await contexto.newPage();
  await p.goto(`${e.url}${ruta}`);
  return p;
}

async function captura(p: Page, nombre: string): Promise<void> {
  if (CAPTURAS) await p.screenshot({ path: path.join(CAPTURAS, `${nombre}.png`), fullPage: true });
}

const sinDesborde = (p: Page) => p.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);
const cicloDe = (caja: string) => e.estaciones[caja].sim.estacion.funciones.ciclo;

describe.skipIf(!navegador)("más de dos tramos al día, sin JavaScript", () => {
  it("la caja con la capacidad recibe los cuatro tramos y la otra, día y noche", { timeout: 180_000 }, async () => {
    await expect.poll(() => cicloDe("caja1")?.activo && cicloDe("caja2")?.activo, { timeout: 150_000, interval: 1000 }).toBe(true);
    expect(cicloDe("caja1")?.tramos?.map((t) => [t.desde_min, t.consignas.humedad.objetivo_pct])).toEqual([
      [660, 80],
      [690, 88],
    ]);
    expect(cicloDe("caja2")?.tramos).toBeUndefined();
    expect(cicloDe("caja2")?.noche.humedad.objetivo_pct).toBe(92);
    expect(cicloDe("caja2")?.noche_desde_min).toBe(1200);
  });

  for (const [nombre, viewport] of [["ancho", ANCHO], ["movil", MOVIL]] as const) {
    it(`el panel de la caja enseña el día entero (${nombre})`, { timeout: 60_000 }, async () => {
      const p = await abrir(`/estaciones/${e.estaciones.caja1.id}`, viewport);
      const barra = p.locator("[data-barra]").first();
      await expect.poll(() => barra.count()).toBeGreaterThan(0);
      const texto = (await p.locator("body").innerText()).replace(/\s+/g, " ");
      for (const hora of ["8:00", "11:00", "11:30", "20:00"]) expect(texto).toContain(hora);
      expect(await p.locator("[data-aviso-sin-tramos]").count()).toBe(0);
      expect(texto).not.toContain("solo distingue día y noche");
      expect(await sinDesborde(p)).toBe(true);
      await captura(p, `tramos-caja-${nombre}`);
      await p.context().close();
    });

    it(`la caja sin la capacidad dice que solo sigue día y noche (${nombre})`, { timeout: 60_000 }, async () => {
      const p = await abrir(`/estaciones/${e.estaciones.caja2.id}`, viewport);
      const texto = (await p.locator("body").innerText()).replace(/\s+/g, " ");
      expect(texto).toContain("solo distingue día y noche");
      expect(await sinDesborde(p)).toBe(true);
      await captura(p, `tramos-caja-sin-capacidad-${nombre}`);
      await p.context().close();
      const c = await abrir(`/cultivos/${cultivos.caja2}`, viewport);
      expect((await c.locator("body").innerText()).replace(/\s+/g, " ")).toContain("solo distingue día y noche");
      await captura(c, `tramos-cultivo-sin-capacidad-${nombre}`);
      await c.context().close();
    });

    it(`los perfiles enseñan y dejan editar los tramos de más (${nombre})`, { timeout: 60_000 }, async () => {
      const p = await abrir("/perfiles", viewport);
      const texto = (await p.locator("body").innerText()).replace(/\s+/g, " ");
      expect(texto).toContain("Destete");
      expect(texto).toContain("11:30");
      expect(await sinDesborde(p)).toBe(true);
      await captura(p, `tramos-perfiles-${nombre}`);
      const editar = await p.locator('a[href*="panel=editar-perfil"]').first().getAttribute("href");
      await p.context().close();
      const f = await abrir(editar!, viewport);
      expect(await f.locator('[name="noche.tramos.0.desde"]').inputValue()).toBe("11:00");
      expect(await f.locator('[name="noche.tramos.1.desde"]').inputValue()).toBe("11:30");
      expect(await sinDesborde(f)).toBe(true);
      // El panel desplaza por dentro: la captura es la del plegable, que con tramos viene abierto.
      const plegable = f.locator("details", { has: f.locator('[name="noche.tramos.0.desde"]') }).last();
      expect(await plegable.getAttribute("open")).not.toBeNull();
      await f.locator('[name="noche.tramos.0.desde"]').scrollIntoViewIfNeeded();
      if (CAPTURAS) await f.screenshot({ path: path.join(CAPTURAS, `tramos-editar-perfil-${nombre}.png`) });
      await f.context().close();
    });
  }
});
