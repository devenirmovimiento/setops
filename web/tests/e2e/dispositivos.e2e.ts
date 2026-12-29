// La cabecera con «⋯» y las secciones plegadas en un iPhone y un iPad (`npm run test:e2e`): con
// WebKit de Playwright (`playwright-core`, el motor de Safari) y los perfiles «iPhone 13» e
// «iPad (gen 7)» de `devices` (ventana, densidad, agente de usuario, `isMobile` y `hasTouch`),
// sobre la web en modo demo. Sustituye a probarlo a mano en un teléfono y una tablet:
//
// - en el iPhone, el «⋯» de la cabecera (un `popover` de HTML) abre la hoja de acciones al
//   tocarlo, dentro de la pantalla y sin que la tape la leyenda de la demo ni la cabecera
//   pegada arriba; se cierra al tocar fuera y con Escape;
// - en el iPad, el «⋯» del móvil no sale (sí el del menú de la página): las acciones van en la fila del título, y las pestañas y las
//   acciones de la cabecera se tocan en 44 × 44 px (`pointer: coarse`);
// - en los dos, las secciones plegadas (Rendimiento, Ayuda, «Equipo de las cajas» de Inventario
//   y «Filtros» del Calendario) se abren y se cierran al tocar su resumen, y un enlace con ancla
//   lleva a la sección y la despliega: al llegar (`/referencia/ayuda#vpd`), dentro de la página
//   (el índice de la Ayuda) y desde «Más en el glosario» de la ayuda de un término.
//
// Si WebKit no arranca (en Linux pide bibliotecas del sistema que no todas las distribuciones
// traen), usa Chromium con el mismo perfil y lo dice (`abrirNavegadorDispositivo`); sin ningún
// navegador, se salta. Lo que no mide (si el título cortado con «…» se lee bien) es de mirarlo.

import { mkdtempSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { devices, type BrowserContext, type Locator, type Page } from "playwright-core";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { abrirNavegadorDispositivo } from "./navegador";
import { arrancarEntorno, type EntornoE2E } from "./entorno";

const abierto = await abrirNavegadorDispositivo(import.meta.url);
const navegador = abierto?.navegador ?? null;
const MOTOR = abierto?.motor ?? "ninguno";

/** La zona táctil mínima (--toque-min en estilos/variables.css). */
const TOQUE = 44;
const TELEFONO = "iPhone 13";
const TABLETA = "iPad (gen 7)";
const carpeta = mkdtempSync(path.join(os.tmpdir(), "setops-e2e-dispositivos-"));
const BASE_DEMO = path.join(carpeta, "demo.db");
let e: EntornoE2E;
let estacion = 0;
const contextos: Partial<Record<typeof TELEFONO | typeof TABLETA, BrowserContext>> = {};

beforeAll(async () => {
  if (!navegador) return;
  console.info(`dispositivos.e2e.ts: con ${MOTOR}`);
  e = await arrancarEntorno([], undefined, {
    SETOPS_DEMO: "si",
    SETOPS_DEMO_DB: BASE_DEMO,
    SETOPS_DEMO_PUERTO: "0",
    SETOPS_DEMO_DIAS: "3",
    SETOPS_DEMO_REINICIO: "no",
  });
  estacion = primerId("SELECT id FROM estaciones ORDER BY id");
  for (const nombre of [TELEFONO, TABLETA] as const) {
    // `defaultBrowserType` es del perfil, no del contexto.
    const perfil: Partial<(typeof devices)[string]> = { ...devices[nombre] };
    delete perfil.defaultBrowserType;
    const contexto = await navegador.newContext({ ...perfil, locale: "es-ES" });
    // Que una acción atascada falle con su nombre antes que la prueba entera.
    contexto.setDefaultTimeout(10_000);
    contextos[nombre] = contexto;
  }
});

afterAll(async () => {
  for (const c of Object.values(contextos)) await c?.close();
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

async function abrir(p: Page, ruta: string) {
  const r = await p.goto(`${e.url}${ruta}`, { waitUntil: "load" });
  expect(r?.status(), `GET ${ruta}`).toBe(200);
  await p.waitForLoadState("networkidle", { timeout: 5_000 }).catch(() => {});
}

/** Una página nueva en el dispositivo, que se cierra al terminar `prueba`. */
async function enDispositivo(nombre: typeof TELEFONO | typeof TABLETA, prueba: (p: Page) => Promise<void>) {
  const p = await contextos[nombre]!.newPage();
  try {
    await prueba(p);
  } finally {
    await p.close();
  }
}

/** Un punto de la página lejos de cualquier control: el margen izquierdo, a media altura del título. */
async function tocarFuera(p: Page) {
  const h1 = await p.locator("[data-cabecera-seccion] h1").boundingBox();
  await p.touchscreen.tap(2, h1 ? h1.y + h1.height / 2 : 2);
}

/**
 * Lo que tapa a cada control de `hoja`: lo que hay en el centro de cada uno, si no es el
 * control ni algo de dentro. Vacío si nada lo tapa.
 */
async function tapados(hoja: Locator): Promise<string[]> {
  return hoja.evaluate((h) =>
    [...h.querySelectorAll("a[href], button")].flatMap((el) => {
      const r = el.getBoundingClientRect();
      if (r.width === 0 || r.height === 0) return [];
      const encima = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
      if (encima && (encima === el || el.contains(encima))) return [];
      const quien = encima ? `${encima.tagName.toLowerCase()}${[...encima.attributes].filter((a) => a.name.startsWith("data-")).map((a) => `[${a.name}]`).join("")}` : "nada";
      return [`«${(el.textContent ?? "").trim()}» lo tapa ${quien}`];
    }),
  );
}

/** ¿Está la caja de `l` (su parte de arriba) dentro de la ventana? */
async function enPantalla(p: Page, l: Locator): Promise<boolean> {
  const caja = await l.boundingBox();
  const ventana = p.viewportSize()!;
  return Boolean(caja && caja.y >= -0.5 && caja.y < ventana.height);
}

/** El `<details>` de una sección plegada por su `data-plegable`, o el de los filtros. */
function plegada(p: Page, cual: string): Locator {
  return p.locator(cual === "filtros" ? "details[data-filtros-plegables]" : `details[data-plegable="${cual}"]`);
}

/** Toca el resumen de un `<details>` plegado: se abre; lo toca otra vez: se cierra. */
async function abrirYCerrar(p: Page, detalles: Locator, contenido: Locator) {
  expect(await detalles.evaluate((d) => (d as HTMLDetailsElement).open), "empieza plegada").toBe(false);
  expect(await contenido.isVisible(), "plegada, su contenido no se ve").toBe(false);
  const resumen = detalles.locator(":scope > summary");
  await resumen.scrollIntoViewIfNeeded();
  await resumen.tap();
  await expect.poll(() => detalles.evaluate((d) => (d as HTMLDetailsElement).open)).toBe(true);
  await expect.poll(() => contenido.isVisible()).toBe(true);
  await resumen.scrollIntoViewIfNeeded();
  await resumen.tap();
  await expect.poll(() => detalles.evaluate((d) => (d as HTMLDetailsElement).open)).toBe(false);
  await expect.poll(() => contenido.isVisible()).toBe(false);
}

/** Las secciones plegadas que se prueban: la página, el `data-plegable` (o «filtros») y algo de dentro. */
const PLEGADAS: { ruta: string; cual: string; dentro: string }[] = [
  { ruta: "/rendimiento", cual: "clima", dentro: '[data-plegable="clima"] > :not(summary)' },
  { ruta: "/referencia/ayuda", cual: "glosario", dentro: "dt#vpd" },
  { ruta: "/inventario", cual: "equipo", dentro: '[data-plegable="equipo"] > :not(summary)' },
  { ruta: "/calendario", cual: "filtros", dentro: "details[data-filtros-plegables] > :not(summary)" },
  { ruta: "/actividad", cual: "filtros", dentro: "details[data-filtros-plegables] > :not(summary)" },
];

describe(`un iPhone (${TELEFONO}, con ${MOTOR})`, () => {
  it.skipIf(!navegador)("es un móvil táctil de 390 px", async () => {
    await enDispositivo(TELEFONO, async (p) => {
      await abrir(p, "/inicio");
      expect(await p.evaluate(() => [innerWidth, matchMedia("(pointer: coarse)").matches])).toEqual([390, true]);
    });
  });

  for (const ruta of ["/inicio", "/estaciones/{estacion}"]) {
    it.skipIf(!navegador)(`el «⋯» de ${ruta} abre la hoja de acciones sin que nada la tape ni tape el «⋯»; se cierra al tocar fuera, con Escape y con el «⋯»`, async () => {
      await enDispositivo(TELEFONO, async (p) => {
        await abrir(p, ruta.replace("{estacion}", String(estacion)));
        const mas = p.locator("[data-mas-cabecera]");
        const hoja = p.locator("[data-cabecera-acciones]");
        expect(await mas.isVisible(), "el «⋯» sale en el móvil").toBe(true);
        const caja = (await mas.boundingBox())!;
        expect(Math.min(caja.width, caja.height), "el «⋯» se toca en 44 px").toBeGreaterThanOrEqual(TOQUE - 0.5);
        expect(await hoja.isVisible(), "las acciones empiezan escondidas").toBe(false);

        // Arriba del todo (con la barra de la marca y la leyenda de la demo encima de la cabecera)
        // y con la página desplazada (la cabecera, pegada bajo la leyenda).
        for (const desplazada of [false, true]) {
          const donde = desplazada ? "desplazada" : "arriba";
          await p.evaluate((y) => window.scrollTo(0, y), desplazada ? 600 : 0);
          await expect.poll(() => p.evaluate(() => scrollY)).toBe(desplazada ? 600 : 0);

          // Tocar el «⋯»: la hoja sale dentro de la pantalla, debajo de la leyenda de la demo y
          // del «⋯»; nada la tapa y ella no tapa el «⋯», que la vuelve a cerrar.
          await mas.tap();
          await expect.poll(() => hoja.isVisible()).toBe(true);
          expect(await hoja.evaluate((h) => h.matches(":popover-open"))).toBe(true);
          expect(await hoja.locator("[data-editar-vista]").isVisible(), "«Editar vista» va en la hoja").toBe(true);
          const h = (await hoja.boundingBox())!;
          const m = (await mas.boundingBox())!;
          const ventana = p.viewportSize()!;
          expect(h.x, donde).toBeGreaterThanOrEqual(-0.5);
          expect(h.x + h.width, donde).toBeLessThanOrEqual(ventana.width + 0.5);
          expect(h.y + h.height, donde).toBeLessThanOrEqual(ventana.height + 0.5);
          const leyenda = await p.locator("[data-leyenda-demo]").boundingBox();
          expect(leyenda, "la demo pinta su leyenda").not.toBeNull();
          expect(h.y, `${donde}: la hoja empieza debajo de la leyenda de la demo`).toBeGreaterThanOrEqual(leyenda!.y + leyenda!.height - 0.5);
          expect(h.y, `${donde}: la hoja empieza debajo del «⋯»`).toBeGreaterThanOrEqual(m.y + m.height - 0.5);
          expect(await tapados(hoja), donde).toEqual([]);
          await mas.tap();
          await expect.poll(() => hoja.isVisible(), { message: `${donde}: el «⋯» la cierra` }).toBe(false);

          // Tocar fuera la cierra.
          await mas.tap();
          await expect.poll(() => hoja.isVisible()).toBe(true);
          await tocarFuera(p);
          await expect.poll(() => hoja.isVisible(), { message: `${donde}: se cierra al tocar fuera` }).toBe(false);
          // Escape también.
          await mas.tap();
          await expect.poll(() => hoja.isVisible()).toBe(true);
          await p.keyboard.press("Escape");
          await expect.poll(() => hoja.isVisible(), { message: `${donde}: se cierra con Escape` }).toBe(false);
        }
      });
    });
  }

  for (const { ruta, cual, dentro } of PLEGADAS) {
    it.skipIf(!navegador)(`«${cual}» de ${ruta} se abre y se cierra al tocarla`, async () => {
      await enDispositivo(TELEFONO, async (p) => {
        await abrir(p, ruta);
        await abrirYCerrar(p, plegada(p, cual), p.locator(dentro).first());
      });
    });
  }

  it.skipIf(!navegador)("un ancla al llegar a la página despliega su sección y lleva a ella (/referencia/ayuda#vpd, /rendimiento#clima)", async () => {
    await enDispositivo(TELEFONO, async (p) => {
      await abrir(p, "/referencia/ayuda#vpd");
      await expect.poll(() => plegada(p, "glosario").evaluate((d) => (d as HTMLDetailsElement).open)).toBe(true);
      await expect.poll(() => p.locator("dt#vpd").isVisible()).toBe(true);
      await expect.poll(() => enPantalla(p, p.locator("dt#vpd"))).toBe(true);

      await abrir(p, "/rendimiento#clima");
      await expect.poll(() => plegada(p, "clima").evaluate((d) => (d as HTMLDetailsElement).open)).toBe(true);
      await expect.poll(() => enPantalla(p, plegada(p, "clima"))).toBe(true);
    });
  });

  it.skipIf(!navegador)("un enlace con ancla dentro de la página despliega su sección (el índice de la Ayuda)", async () => {
    await enDispositivo(TELEFONO, async (p) => {
      await abrir(p, "/referencia/ayuda");
      const atajos = plegada(p, "atajos");
      expect(await atajos.evaluate((d) => (d as HTMLDetailsElement).open), "«Atajos» empieza plegada").toBe(false);
      await p.locator('a[href="#atajos"]').tap();
      await expect.poll(() => p.evaluate(() => location.hash)).toBe("#atajos");
      await expect.poll(() => atajos.evaluate((d) => (d as HTMLDetailsElement).open)).toBe(true);
      await expect.poll(() => enPantalla(p, atajos)).toBe(true);
    });
  });

  it.skipIf(!navegador)("«Más en el glosario» de la ayuda de un término lleva a su ancla del glosario y lo despliega", async () => {
    await enDispositivo(TELEFONO, async (p) => {
      // El panel «Consignas» de la estación: cada grupo lleva su «?», con los términos dentro.
      await abrir(p, `/estaciones/${estacion}?panel=consignas`);
      const boton = p.locator('[data-panel="consignas"] [data-ayuda-bloque] > button').filter({ visible: true }).first();
      await boton.scrollIntoViewIfNeeded();
      await boton.tap();
      const termino = p.locator("[data-texto-ayuda-bloque]:popover-open [data-termino]").first();
      const clave = (await termino.getAttribute("data-termino"))!;
      const enlace = termino.locator("a");
      await expect.poll(() => enlace.isVisible()).toBe(true);
      expect(await enlace.textContent()).toBe("Más en el glosario");
      await enlace.tap();
      await p.waitForURL((u) => u.pathname === "/referencia/ayuda" && u.hash === `#${clave}`);
      const dt = p.locator(`dt[id="${clave}"]`);
      await expect.poll(() => plegada(p, "glosario").evaluate((d) => (d as HTMLDetailsElement).open)).toBe(true);
      await expect.poll(() => dt.isVisible()).toBe(true);
      await expect.poll(() => enPantalla(p, dt)).toBe(true);
    });
  });
});

describe(`un iPad (${TABLETA}, con ${MOTOR})`, () => {
  it.skipIf(!navegador)("el «⋯» del móvil no sale y las pestañas y las acciones de la cabecera se tocan en 44 px", { timeout: 120_000 }, async () => {
    const informe: string[] = [];
    await enDispositivo(TABLETA, async (p) => {
      for (const ruta of ["/inicio", `/estaciones/${estacion}`, "/inventario", "/referencia/ayuda"]) {
        await abrir(p, ruta);
        expect(await p.evaluate(() => matchMedia("(pointer: coarse)").matches), "la tablet es táctil").toBe(true);
        expect(await p.locator("[data-mas-cabecera]").isVisible(), `«⋯» en ${ruta}`).toBe(false);
        const acciones = p.locator("[data-cabecera-acciones]");
        if (await acciones.count()) expect(await acciones.isVisible(), `las acciones de ${ruta}, en la fila del título`).toBe(true);
        const pequenos = await p.locator("[data-cabecera-seccion]").evaluate((cabecera, toque) =>
          [...cabecera.querySelectorAll("a[href], button")].flatMap((el) => {
            const r = el.getBoundingClientRect();
            if (r.width === 0 || r.height === 0) return [];
            if (r.width >= toque - 0.5 && r.height >= toque - 0.5) return [];
            return [`«${(el.textContent || el.getAttribute("aria-label") || "").trim()}» ${Math.round(r.width)}×${Math.round(r.height)}`];
          }),
        TOQUE);
        if (pequenos.length) informe.push(`${ruta}: ${pequenos.join(", ")}`);
      }
    });
    expect(informe.join("\n"), "controles de la cabecera de menos de 44 px en el iPad").toBe("");
  });

  for (const { ruta, cual, dentro } of PLEGADAS) {
    it.skipIf(!navegador)(`«${cual}» de ${ruta} se abre y se cierra al tocarla`, async () => {
      await enDispositivo(TABLETA, async (p) => {
        await abrir(p, ruta);
        await abrirYCerrar(p, plegada(p, cual), p.locator(dentro).first());
      });
    });
  }

  it.skipIf(!navegador)("/referencia/ayuda#vpd despliega el glosario y lleva al término", async () => {
    await enDispositivo(TABLETA, async (p) => {
      await abrir(p, "/referencia/ayuda#vpd");
      await expect.poll(() => plegada(p, "glosario").evaluate((d) => (d as HTMLDetailsElement).open)).toBe(true);
      await expect.poll(() => enPantalla(p, p.locator("dt#vpd"))).toBe(true);
    });
  });
});
