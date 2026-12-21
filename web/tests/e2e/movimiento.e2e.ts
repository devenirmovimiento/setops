// Movimiento en un navegador de verdad (Chromium de Playwright, `playwright-core`), contra la
// web compilada y una estación simulada: sin preferencia, cada microinteracción se anima con
// sus fotogramas (el latido de «conectada», el destello de una lectura que cambia, la tarjeta de
// una tarea que se pliega y la página que se funde al cambiar de pestaña, estas con
// transiciones de vista, y el panel derecho que sale antes de navegar); con «reducir
// movimiento» no corre ninguna animación, tampoco en las transiciones de vista. Lo estático (tokens, reglas) está en
// tests/movimiento.test.ts. Si no hay Chromium instalado, se salta.

import { type Browser, type BrowserContext, type Page } from "playwright-core";
import { abrirNavegador } from "./navegador";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { crearCultivo } from "../../src/lib/cultivos";
import { crearTarea } from "../../src/lib/tareas";
import { arrancarEntorno, type EntornoE2E } from "./entorno";

const navegador: Browser | null = await abrirNavegador(import.meta.url);

let e: EntornoE2E;
let estacion = 0;

beforeAll(async () => {
  if (!navegador) return;
  e = await arrancarEntorno([{ nombre: "caja1" }], (db, estaciones) => {
    estacion = estaciones.caja1.id;
    const ahora = Math.floor(Date.now() / 1000);
    const cultivo = crearCultivo(estaciones.caja1.id, { nombre: "Bloque A", inicio: ahora - 86_400 }, db).id;
    for (const titulo of ["Girar los bloques", "Revisar el filtro", "Rellenar el depósito", "Pesar la cosecha"]) {
      crearTarea({ tipo: "cultivo", titulo, cultivo_id: cultivo, vence: ahora + 86_400 }, "Europe/Madrid", ahora, db);
    }
  });
});

afterAll(async () => {
  await navegador?.close();
  await e?.parar();
});

type Movimiento = "reduce" | "no-preference";

interface AnimacionVista {
  nombre: string;
  pseudo: string;
  duracion: number;
}

/**
 * Un contexto que apunta cada transición de vista que empieza y, cuando está lista, las
 * animaciones de sus pseudoelementos (`::view-transition-*`) con su duración.
 */
async function contexto(movimiento: Movimiento): Promise<BrowserContext> {
  const ctx = await navegador!.newContext({ viewport: { width: 1280, height: 900 }, locale: "es-ES", reducedMotion: movimiento });
  await ctx.addInitScript(() => {
    const w = window as unknown as { __transiciones: { animaciones: unknown[] }[] };
    w.__transiciones = [];
    const original = document.startViewTransition?.bind(document);
    if (!original) return;
    document.startViewTransition = ((arg: Parameters<typeof original>[0]) => {
      const t = original(arg);
      const registro = { animaciones: [] as unknown[] };
      w.__transiciones.push(registro);
      t.ready
        .then(() => {
          registro.animaciones = document
            .getAnimations()
            .filter((a) => (a.effect as KeyframeEffect | null)?.pseudoElement?.startsWith("::view-transition"))
            .map((a) => ({
              nombre: (a as CSSAnimation).animationName ?? "",
              pseudo: (a.effect as KeyframeEffect).pseudoElement ?? "",
              duracion: Number(a.effect?.getComputedTiming().duration ?? 0),
            }));
        })
        .catch(() => {});
      return t;
    }) as typeof document.startViewTransition;
  });
  return ctx;
}

async function abrir(ctx: BrowserContext, ruta: string): Promise<Page> {
  const p = await ctx.newPage();
  await p.goto(`${e.url}${ruta}`);
  await p.waitForLoadState("networkidle");
  return p;
}

/** Las transiciones de vista apuntadas desde la última vez, y las olvida. */
async function transiciones(p: Page): Promise<AnimacionVista[][]> {
  // Da tiempo a que `ready` se resuelva.
  await p.waitForTimeout(100);
  return p.evaluate(() => {
    const w = window as unknown as { __transiciones: { animaciones: AnimacionVista[] }[] };
    const hechas = w.__transiciones.map((t) => t.animaciones);
    w.__transiciones = [];
    return hechas;
  });
}

/** Las animaciones de CSS que corren ahora en la página (fuera de las transiciones de vista), con su nombre. */
async function animando(p: Page): Promise<{ nombre: string; duracion: number }[]> {
  return p.evaluate(() =>
    document
      .getAnimations()
      .filter((a) => a.playState === "running")
      .map((a) => ({ nombre: (a as CSSAnimation).animationName ?? "", duracion: Number(a.effect?.getComputedTiming().duration ?? 0) })),
  );
}

const nombres = (as: { nombre: string }[]) => [...new Set(as.map((a) => a.nombre))].sort();
/** Lo que de verdad se mueve: más de un milisegundo (la regla de «reducir movimiento» deja 0,01 ms). */
const queSeMueven = <T extends { duracion: number }>(as: T[]) => as.filter((a) => a.duracion > 1);

/**
 * Abre el panel de ejemplo del catálogo y lo cierra con su botón (o con Escape), y devuelve las
 * animaciones de CSS que empezaron al cerrarlo. En el catálogo entero, la página más pesada:
 * la salida se anima antes de navegar, así que no depende de lo que tarde la navegación.
 */
async function abrirYCerrarPanel(p: Page, como: "boton" | "escape" = "boton"): Promise<{ nombre: string; duracion: number }[]> {
  const boton = p.locator('[data-abre-panel="ejemplo"]').first();
  // Tras hidratar, React vuelve a pintar el catálogo desde cero (el error de hidratación #418
  // que cuenta teclado.e2e.ts): el botón de antes se descarta y un clic que cae en él se pierde,
  // y el panel no llega a abrirse. Se espera a que el botón sea un nodo que no cambia.
  await expect
    .poll(
      async () => {
        const nodo = await boton.elementHandle();
        await p.waitForTimeout(300);
        return (await nodo?.evaluate((n) => n.isConnected)) ?? false;
      },
      { timeout: 10_000 },
    )
    .toBe(true);
  // Si aun así el repintado llega tarde y se come el clic, se vuelve a pulsar: abrir el panel
  // es solo ir a su enlace.
  const panel = p.locator('aside[data-panel="ejemplo"]');
  for (let intento = 1; ; intento++) {
    // El velo del panel tapa el botón: si el clic anterior llegó tarde, ya no se pulsa.
    if ((await panel.count()) === 0) await boton.click({ timeout: 5000 });
    try {
      await panel.waitFor({ timeout: 4000 });
      break;
    } catch (error) {
      if (intento === 3) throw error;
    }
  }
  await p.waitForLoadState("networkidle");
  // Que acabe la entrada (en una página larga como el catálogo puede arrancar tarde): lo que se
  // apunta después es solo la salida.
  await p.waitForFunction(() =>
    [...document.querySelectorAll("aside[data-panel], [data-panel-fondo]")].every((el) =>
      el.getAnimations().every((a) => a.playState !== "running" && a.playState !== "paused" && a.pending === false),
    ),
  );
  await p.evaluate(() => {
    const w = window as unknown as { __salida: { nombre: string; duracion: number }[] };
    w.__salida = [];
    document.addEventListener("animationstart", (ev) => {
      const el = ev.target as HTMLElement;
      // Solo la salida: la pieza ya lleva `data-saliendo`. Una entrada (`aclarar`) que arranque
      // tarde o de nuevo, en el catálogo entero, no es lo que se mide aquí.
      if (!el.matches("aside[data-panel][data-saliendo], [data-panel-fondo][data-saliendo]")) return;
      w.__salida.push({ nombre: ev.animationName, duracion: parseFloat(getComputedStyle(el).animationDuration) * 1000 });
    });
  });
  if (como === "boton") await p.locator("[data-cierra-panel]").click();
  else await p.keyboard.press("Escape");
  await p.locator('aside[data-panel="ejemplo"]').waitFor({ state: "detached", timeout: 15_000 });
  return p.evaluate(() => (window as unknown as { __salida: { nombre: string; duracion: number }[] }).__salida);
}

interface CambioDePestana {
  hechas: AnimacionVista[][];
  /** Si la página tardó más de 150 ms y salió el esqueleto de espera (`EsperaNavegacion`). */
  esqueleto: boolean;
}

/** Pasa a la segunda pestaña de la estación y devuelve las transiciones que hubo. */
async function cambiarDePestana(p: Page): Promise<CambioDePestana> {
  await transiciones(p);
  await p.evaluate(() => {
    const w = window as unknown as { __esqueleto: boolean };
    w.__esqueleto = false;
    new MutationObserver(() => {
      if (document.querySelector("main [data-esqueleto]")) w.__esqueleto = true;
    }).observe(document.querySelector("main")!, { childList: true });
  });
  await p.locator("nav[data-pestanas] li:nth-child(2) a").click();
  await expect.poll(() => p.locator('nav[data-pestanas] li:nth-child(2) a[aria-current="page"]').count(), { timeout: 10_000 }).toBe(1);
  const hechas = await transiciones(p);
  const esqueleto = await p.evaluate(() => (window as unknown as { __esqueleto: boolean }).__esqueleto);
  return { hechas, esqueleto };
}

/** Marca hecha la primera tarea pendiente de /tareas y devuelve las transiciones que hubo. */
async function completarTarea(p: Page, titulo: string): Promise<AnimacionVista[][]> {
  await transiciones(p);
  await p.getByRole("button", { name: `Marcar como hecha: ${titulo}` }).click();
  await expect.poll(() => p.getByRole("button", { name: `Marcar como hecha: ${titulo}` }).count(), { timeout: 10_000 }).toBe(0);
  return transiciones(p);
}

describe.skipIf(!navegador)("movimiento sin preferencia", () => {
  let ctx: BrowserContext;
  beforeAll(async () => {
    ctx = await contexto("no-preference");
  });
  afterAll(async () => ctx?.close());

  it("el punto de «conectada» late y una lectura que cambia destella", async () => {
    const p = await abrir(ctx, "/");
    await p.locator('[data-conexion="conectada"]').first().waitFor();
    expect(nombres(await animando(p))).toContain("latido");
    // El simulador mueve las lecturas: en algún refresco una cifra cambia y destella.
    await transiciones(p);
    await p.locator("[data-medidas] [data-destello]").first().waitFor({ timeout: 25_000 });
    // El refresco en vivo no es una transición de vista: la página no se funde cada pocos segundos.
    expect(queSeMueven((await transiciones(p)).flat())).toEqual([]);
    await p.close();
  });

  it("al cambiar de pestaña la página se funde con la siguiente", { timeout: 60_000 }, async () => {
    // Si el servidor tarda más de 150 ms (con la máquina cargada pasa), sale el esqueleto y la
    // página llega sin fundido, a propósito (el test siguiente): eso no es lo que se mide aquí,
    // así que se vuelve a probar. El fundido es el de una pestaña que llega a tiempo.
    let cambio: CambioDePestana | undefined;
    for (let intento = 1; intento <= 4; intento++) {
      const p = await abrir(ctx, `/estaciones/${estacion}`);
      cambio = await cambiarDePestana(p);
      await p.close();
      if (!cambio.esqueleto) break;
    }
    expect(cambio!.esqueleto, "la pestaña tardó más que el esqueleto en las cuatro pasadas").toBe(false);
    expect(cambio!.hechas.length).toBeGreaterThanOrEqual(1);
    expect(nombres(cambio!.hechas.flat())).toEqual(expect.arrayContaining(["apagar", "entrar"]));
  });

  it("si la pestaña tarda, sale el esqueleto y la página llega sin fundido", async () => {
    const p = await abrir(ctx, `/estaciones/${estacion}`);
    const destino = await p.locator("nav[data-pestanas] li:nth-child(2) a").getAttribute("href");
    // La respuesta de la pestaña tarda 400 ms, más que los 150 ms del esqueleto.
    await p.route(
      (url) => url.pathname === destino,
      async (ruta) => {
        await new Promise((listo) => setTimeout(listo, 400));
        await ruta.continue();
      },
    );
    const { hechas, esqueleto } = await cambiarDePestana(p);
    expect(esqueleto).toBe(true);
    // El esqueleto ya ocultó la página vieja: React cancela la transición de la pestaña (con
    // animaciones de duración 0 propias) y nada se funde.
    expect(queSeMueven(hechas.flat())).toEqual([]);
    expect(nombres(hechas.flat())).not.toContain("entrar");
    await p.close();
  });

  it("el panel derecho sale por la derecha al cerrarse, también en el catálogo entero y con Escape", { timeout: 60_000 }, async () => {
    const p = await abrir(ctx, "/referencia/componentes");
    const hechas = await abrirYCerrarPanel(p);
    expect(nombres(queSeMueven(hechas))).toEqual(["apagar", "salir-por-la-derecha"]);
    expect(nombres(queSeMueven(await abrirYCerrarPanel(p, "escape")))).toEqual(["apagar", "salir-por-la-derecha"]);
    await p.close();
  });

  it("al marcar una tarea hecha, su tarjeta se pliega", async () => {
    const p = await abrir(ctx, "/tareas");
    const hechas = await completarTarea(p, "Girar los bloques");
    expect(nombres(hechas.flat())).toContain("plegar");
    await p.close();
  });
});

describe.skipIf(!navegador)("con «reducir movimiento» no se anima nada", () => {
  let ctx: BrowserContext;
  beforeAll(async () => {
    ctx = await contexto("reduce");
  });
  afterAll(async () => ctx?.close());

  it("en la portada, con una caja conectada, no corre ninguna animación", async () => {
    const p = await abrir(ctx, "/");
    await p.locator('[data-conexion="conectada"]').first().waitFor();
    await p.waitForTimeout(200);
    expect(queSeMueven(await animando(p))).toEqual([]);
    await p.close();
  });

  it("ni al cambiar de pestaña, ni al cerrar el panel, ni al marcar una tarea hay transiciones de vista que se muevan", async () => {
    const estacionP = await abrir(ctx, `/estaciones/${estacion}`);
    expect(queSeMueven((await cambiarDePestana(estacionP)).hechas.flat())).toEqual([]);
    await estacionP.close();

    const panel = await abrir(ctx, "/referencia/componentes/panel-derecho");
    await transiciones(panel);
    expect(queSeMueven(await abrirYCerrarPanel(panel))).toEqual([]);
    expect(queSeMueven((await transiciones(panel)).flat())).toEqual([]);
    await panel.close();

    const tareas = await abrir(ctx, "/tareas");
    expect(queSeMueven((await completarTarea(tareas, "Revisar el filtro")).flat())).toEqual([]);
    expect(queSeMueven(await animando(tareas))).toEqual([]);
    await tareas.close();
  });
});
