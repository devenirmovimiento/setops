// La web con muchas cajas (`npm run test:e2e`): arranca el escenario de 30 estaciones
// (simulador/muchas-cajas.ts) —sus estaciones simuladas vivas, menos la caída, y la base
// sembrada con 24 h de lecturas, cultivos, tareas y alertas (scripts/sembrar-muchas-cajas.ts)—
// y recorre las pantallas principales: el inicio (`/`: sin modo demo el panel es la portada), /estaciones, /cultivos, /tareas, /graficas y
// /pared. A 390 px (móvil) y a 1440 px, cada una tiene que cargar con un 200, sin errores de
// JavaScript ni la página de error, y sin desborde horizontal.
//
// Es la red de seguridad de las tareas «Escala»: no comprueba que la interfaz sea cómoda con 30
// cajas (eso lo cuenta docs/interfaz/muchas-cajas.md), solo que no se rompe. Sin Chromium, las
// pruebas con navegador se saltan y queda la que pide las páginas al servidor.

import { DatabaseSync } from "node:sqlite";
import { type Browser, type Page } from "playwright-core";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { sembrarMuchasCajas, type ResultadoMuchasCajas } from "../../scripts/sembrar-muchas-cajas";
import { CAJAS_MUCHAS_CAJAS, ZONAS_MUCHAS_CAJAS, arrancarMuchasCajas, type MuchasCajasEnMarcha } from "../../simulador/muchas-cajas";
import { arrancarEntorno, type EntornoE2E } from "./entorno";
import { abrirNavegador } from "./navegador";

const navegador: Browser | null = await abrirNavegador(import.meta.url);

// Con las zonas del escenario (la primera, la sala de incubación, es la 1): el filtro de
// /estaciones y su gestión en Sistema, que con 30 cajas es una lista larga.
const PAGINAS = ["/", "/?densidad=tarjetas", "/?estado=incidencia", "/estaciones", "/estaciones?ver=tarjetas", "/estaciones?zona=1", "/estaciones?cajas=1,2,3,4", "/cultivos", "/cultivos?zona=1", "/flujo", "/tareas", "/tareas?agrupar=caja", "/actividad/alertas", "/graficas", "/graficas?tipo=cajas", "/pared", "/pared?densidad=mosaico", "/pared?zona=1&densidad=mosaico", "/?panel=pared", "/sistema"] as const;
const VENTANAS = [
  { ancho: 390, alto: 844, movil: true },
  { ancho: 1440, alto: 900, movil: false },
] as const;

let cajas: MuchasCajasEnMarcha;
let e: EntornoE2E;
let sembrado: ResultadoMuchasCajas;

beforeAll(async () => {
  cajas = await arrancarMuchasCajas({ puertoBase: 0 });
  e = await arrancarEntorno([], (db) => {
    sembrado = sembrarMuchasCajas(db, { direcciones: cajas.direcciones });
  });
});

afterAll(async () => {
  await navegador?.close();
  await e?.parar();
  await cajas?.parar();
});

/** Ancho del documento frente al de la ventana y, si se sale, qué elementos lo hacen. */
async function desborde(p: Page): Promise<{ ancho: number; ventana: number; culpables: string[] }> {
  return p.evaluate(() => {
    const ventana = document.documentElement.clientWidth;
    const ancho = document.documentElement.scrollWidth;
    const culpables: string[] = [];
    const recortado = (el: Element) => {
      for (let x = el.parentElement; x && x !== document.body; x = x.parentElement) if (getComputedStyle(x).overflowX !== "visible") return true;
      return false;
    };
    if (ancho > ventana) {
      for (const el of document.querySelectorAll("body *")) {
        const r = el.getBoundingClientRect();
        if (r.width === 0 || r.right <= ventana + 0.5) continue;
        const padre = el.parentElement;
        if (padre && padre !== document.body && padre.getBoundingClientRect().right > ventana + 0.5) continue;
        if (recortado(el)) continue;
        culpables.push(`${el.tagName.toLowerCase()}${el.id ? `#${el.id}` : ""} «${(el.textContent ?? "").trim().slice(0, 40)}» hasta x=${Math.round(r.right)}`);
        if (culpables.length >= 5) break;
      }
    }
    return { ancho, ventana, culpables };
  });
}

describe("la web con 30 cajas", () => {
  it("el escenario trae las 30 cajas, con cultivos, tareas, alertas, una caída y una en pausa", async () => {
    expect(sembrado.estaciones).toHaveLength(30);
    expect(sembrado.cultivos).toBeGreaterThan(50);
    expect(sembrado.tareas).toBeGreaterThan(50);
    expect(sembrado.cajasConAlerta).toBeGreaterThanOrEqual(6);
    // La caída no tiene simulador; la que está en pausa lo dice su estación.
    expect(cajas.simuladores).toHaveLength(29);
    const caida = CAJAS_MUCHAS_CAJAS.find((c) => c.estado === "caida")!;
    expect(cajas.simuladores.some((s) => s.caja.nombre === caida.nombre)).toBe(false);
    const enPausa = cajas.simuladores.find((s) => s.caja.estado === "pausa")!;
    expect(enPausa.sim.estacion.pausa().activa).toBe(true);
    const db = new DatabaseSync(e.base, { readOnly: true });
    try {
      const { n } = db.prepare("SELECT COUNT(*) AS n FROM lecturas").get() as { n: number };
      // 24 h por minuto de 29 cajas y 18 h de la caída, más lo que haya guardado ya el sondeo.
      expect(Number(n)).toBeGreaterThanOrEqual(29 * 1440 + 18 * 60);
    } finally {
      db.close();
    }
  });

  it("el servidor sirve las pantallas principales con todas las cajas", { timeout: 120_000 }, async () => {
    for (const ruta of PAGINAS) {
      const r = await e.pedir(ruta);
      expect(r.status, `GET ${ruta}`).toBe(200);
      const html = await r.text();
      if (ruta === "/" || ruta === "/estaciones" || ruta === "/pared") {
        const faltan = CAJAS_MUCHAS_CAJAS.filter((c) => !html.includes(c.nombre)).map((c) => c.nombre);
        expect(faltan, `cajas que no salen en ${ruta}`).toEqual([]);
      }
    }
    // La barra lateral ya no lleva un enlace por caja: con más de `UMBRAL_CAJAS_BARRA`, solo las
    // que tienen alertas (y las fijadas y la abierta); las demás, tras «Todas las cajas (30)».
    const html = await (await e.pedir("/tareas")).text();
    const enLaBarra = [...html.matchAll(/data-entrada="estacion-(\d+)"/g)].map((m) => Number(m[1]));
    expect(enLaBarra.length).toBeGreaterThanOrEqual(6);
    expect(enLaBarra.length).toBeLessThan(CAJAS_MUCHAS_CAJAS.length / 2);
    expect(html).toContain(`Todas las cajas (${CAJAS_MUCHAS_CAJAS.length})`);
    expect(html).toContain("data-filtro-cajas");
    // Cada una de las que salen lleva su contador de alertas.
    const caida = sembrado.estaciones.find((x) => x.nombre === CAJAS_MUCHAS_CAJAS.find((c) => c.estado === "caida")!.nombre)!;
    expect(enLaBarra).toContain(caida.id);
    // Abierta una caja sin alertas, también sale ella.
    const tranquila = sembrado.estaciones.find((x) => !enLaBarra.includes(x.id))!;
    const suya = await (await e.pedir(`/estaciones/${tranquila.id}`)).text();
    expect(suya).toMatch(new RegExp(`aria-current="page"[^>]*data-entrada="estacion-${tranquila.id}"`));
  });

  it("inicio, estaciones y pared dan el mismo número de cajas sin nada pendiente, y las que solo tienen un mantenimiento vencido son avisos en las tres", { timeout: 120_000 }, async () => {
    const soloMantenimiento = CAJAS_MUCHAS_CAJAS.filter((c) => c.depositoPorRellenar).map((c) => c.nombre);
    expect(soloMantenimiento.length).toBeGreaterThan(0);
    // Las tres se leen seguidas; se repite por si una caja cambia entre una y otra.
    await expect
      .poll(
        async () => {
          const [inicio, estaciones, pared] = await Promise.all(["/", "/estaciones", "/pared?densidad=mosaico"].map(async (ruta) => (await e.pedir(ruta)).text()));
          const enTabla = (html: string) => new Map([...html.matchAll(/<tr[^>]*data-fila-caja[^>]*>/g)].map(([t]) => [/data-caja="([^"]+)"/.exec(t)![1], /data-estado-resumen="([^"]+)"/.exec(t)![1]]));
          const [a, b] = [enTabla(inicio), enTabla(estaciones)];
          const c = new Map([...pared.matchAll(/<section[^>]*data-nivel[^>]*>/g)].map(([t]) => [/data-caja="([^"]+)"/.exec(t)![1], /data-nivel="([^"]+)"/.exec(t)![1]]));
          const bien = (m: Map<string, string>) => [...m].filter(([, v]) => v === "bien").map(([k]) => k).sort();
          return {
            totales: [a.size, b.size, c.size],
            iguales: JSON.stringify(bien(a)) === JSON.stringify(bien(b)) && JSON.stringify(bien(a)) === JSON.stringify(bien(c)),
            dicho: Number(/data-sin-pendiente="(\d+)"/.exec(pared)?.[1]) === bien(a).length && Number(/data-opcion="bien"[^>]*data-cuenta-estado="(\d+)"|data-cuenta-estado="(\d+)"[^>]*data-opcion="bien"/.exec(inicio)?.slice(1).find(Boolean)) === bien(a).length,
            mantenimiento: soloMantenimiento.map((n) => [a.get(n), b.get(n), c.get(n)]),
          };
        },
        { timeout: 60_000, interval: 2000 },
      )
      .toEqual({ totales: [30, 30, 30], iguales: true, dicho: true, mantenimiento: soloMantenimiento.map(() => ["aviso", "aviso", "aviso"]) });
  });

  it("/estaciones?zona= deja solo las cajas de esa zona y el selector dice cuántas tiene cada una", { timeout: 120_000 }, async () => {
    const db = new DatabaseSync(e.base, { readOnly: true });
    let zonas: { id: number; nombre: string }[];
    try {
      zonas = db.prepare("SELECT id, nombre FROM zonas ORDER BY orden").all() as { id: number; nombre: string }[];
    } finally {
      db.close();
    }
    expect(zonas.map((z) => z.nombre)).toEqual(ZONAS_MUCHAS_CAJAS);
    const cajasDe = (html: string) => CAJAS_MUCHAS_CAJAS.filter((c) => new RegExp(`<tr[^>]*data-caja="${c.nombre}"`).test(html)).map((c) => c.nombre);
    for (const z of zonas) {
      const html = await (await e.pedir(`/estaciones?zona=${z.id}`)).text();
      const suyas = CAJAS_MUCHAS_CAJAS.filter((c) => c.zona === z.nombre).map((c) => c.nombre);
      expect(cajasDe(html), z.nombre).toEqual(suyas);
      expect(html).toMatch(new RegExp(`aria-current="page"[^>]*data-zona="${z.id}"|data-zona="${z.id}"[^>]*aria-current="page"`));
      expect(html).toMatch(new RegExp(`data-resumen[^>]*>${suyas.length} estaciones`));
    }
    const sinZona = await (await e.pedir("/estaciones?zona=0")).text();
    expect(cajasDe(sinZona)).toEqual(["lab-04"]);
    const todas = await (await e.pedir("/estaciones")).text();
    expect(cajasDe(todas)).toHaveLength(30);
    expect([...todas.matchAll(/data-zona="(\w+)"/g)].map((m) => m[1])).toEqual(["todas", ...zonas.map((z) => String(z.id)), "0"]);
  });

  it.skipIf(!navegador)("/estaciones en tabla: se ordena, se busca, se filtra, se pagina, se eligen cajas y se recuerda la forma", { timeout: 180_000 }, async () => {
    const contexto = await navegador!.newContext({ viewport: { width: 1440, height: 900 }, locale: "es-ES" });
    const p = await contexto.newPage();
    const errores: string[] = [];
    p.on("pageerror", (error) => errores.push(error.message));
    const nombres = () => p.locator("[data-tabla-estaciones] tbody tr").evaluateAll((trs) => trs.map((tr) => tr.getAttribute("data-caja")!));
    const barra = p.locator("[data-barra-seleccion]");
    const accion = (id: string) => p.locator(`[data-accion-seleccion="${id}"]`);
    const id = (nombre: string) => sembrado.estaciones.find((x) => x.nombre === nombre)!.id;
    const marcar = (nombre: string) => p.locator(`[data-elegir-caja="${id(nombre)}"]`).click();
    try {
      // Con más de ocho cajas la tabla es la de partida, con lo grave arriba.
      await p.goto(`${e.url}/estaciones`, { waitUntil: "load" });
      expect(await nombres()).toHaveLength(30);
      expect(await p.locator("[data-tabla-estaciones] tbody tr").first().getAttribute("data-estado-resumen")).toBe("incidencia");
      expect(await p.locator("#comparar").count()).toBe(0);
      expect(await p.locator("[data-anadir-estacion]").isVisible()).toBe(true);

      // Ordenar: todas las columnas de datos se pueden pulsar.
      expect(await p.locator("[data-tabla-estaciones] thead th[data-columna] a").count()).toBe(10);
      await p.locator("th[data-columna='caja'] a").click();
      await expect.poll(nombres).toEqual(CAJAS_MUCHAS_CAJAS.map((c) => c.nombre).sort());
      await p.locator("th[data-columna='caja'] a").click();
      await expect.poll(nombres).toEqual(CAJAS_MUCHAS_CAJAS.map((c) => c.nombre).sort().reverse());

      // Buscar, filtrar por estado y paginar, conservando lo elegido.
      await marcar("lab-01");
      await expect.poll(() => barra.getAttribute("data-barra-seleccion")).toBe("1");
      expect(await accion("comparar").getAttribute("aria-disabled")).toBe("true");
      expect(await accion("graficas").getAttribute("href")).toBe(`/graficas?e=${id("lab-01")}`);
      await p.fill("#tabla-buscar", "fruct-a");
      await p.locator("[data-tabla-estaciones] form button[type=submit]").click();
      await expect.poll(nombres).toHaveLength(10);
      expect(await barra.textContent()).toContain("1 caja elegida (1 fuera de esta página)");
      await p.goto(`${e.url}/estaciones?filtro-estado=sin-conexion`, { waitUntil: "load" });
      expect(await nombres()).toEqual(["fruct-a-06"]);
      await p.goto(`${e.url}/estaciones?orden=caja&por=10&pagina=3`, { waitUntil: "load" });
      expect(await nombres()).toHaveLength(10);
      expect(await p.locator("[data-tabla-cuenta]").textContent()).toBe("Del 21 al 30 de 30");

      // Elegir y comparar: como mucho cuatro; en las gráficas, seis.
      await p.goto(`${e.url}/estaciones?orden=caja`, { waitUntil: "load" });
      const seis = ["fruct-a-01", "fruct-a-02", "fruct-b-01", "incubacion-01", "lab-01", "lab-03"];
      for (const n of seis.slice(0, 4)) await marcar(n);
      await expect.poll(() => accion("comparar").getAttribute("href")).toContain("cajas=");
      await marcar(seis[4]);
      await marcar(seis[5]);
      await expect.poll(() => barra.getAttribute("data-barra-seleccion")).toBe("6");
      expect(await accion("comparar").getAttribute("href")).toBeNull();
      expect(await barra.textContent()).toContain("Para comparar, como mucho 4.");
      expect(await accion("graficas").getAttribute("href")).toBe(`/graficas?e=${encodeURIComponent(seis.map(id).join(","))}`);
      await marcar(seis[4]);
      await marcar(seis[5]);
      await accion("comparar").click();
      await expect.poll(() => p.locator("#comparar [data-caja-comparada]").evaluateAll((ls) => ls.map((l) => l.getAttribute("data-caja-comparada")).sort())).toEqual(seis.slice(0, 4));
      // La tabla sigue como estaba, con sus casillas marcadas y sin las de la comparación.
      expect(p.url()).toContain("orden=caja");
      expect(await barra.getAttribute("data-barra-seleccion")).toBe("4");
      expect(await p.locator("[data-elegir-cajas]").count()).toBe(0);
      await accion("graficas").click();
      await p.waitForURL(/\/graficas\?e=/);

      // Elegir tarjetas se recuerda sin el parámetro.
      await p.goto(`${e.url}/estaciones?ver=tarjetas`, { waitUntil: "load" });
      await expect.poll(async () => (await contexto.cookies()).find((c) => c.name === "setops_estaciones_forma")?.value).toBe("tarjetas");
      await p.goto(`${e.url}/estaciones`, { waitUntil: "load" });
      expect(await p.locator("[data-rejilla-cajas] > li").count()).toBe(30);
      expect(await p.locator("[data-tabla-estaciones]").count()).toBe(0);
      expect(errores).toEqual([]);
    } finally {
      await contexto.close();
    }
  });

  it.skipIf(!navegador)("Cultivos, el tablero, Tareas y las alertas activas se filtran por caja y zona desde su barra, con el filtro en la dirección", { timeout: 180_000 }, async () => {
    const contexto = await navegador!.newContext({ viewport: { width: 1440, height: 900 }, locale: "es-ES" });
    const p = await contexto.newPage();
    const errores: string[] = [];
    p.on("pageerror", (error) => errores.push(error.message));
    const deLaZona = new Set(CAJAS_MUCHAS_CAJAS.filter((c) => c.zona === ZONAS_MUCHAS_CAJAS[1]).map((c) => c.nombre));
    const filtrar = async (base: string) => {
      await p.selectOption(`#${base}-zona`, { label: ZONAS_MUCHAS_CAJAS[1] });
      await p.locator("[data-barra-cajas] [data-filtrar]").click();
      await p.waitForURL(/[?&]zona=2(&|$)/);
      await p.locator("[data-barra-cajas] [data-quitar-filtro]").waitFor();
    };
    try {
      await p.goto(`${e.url}/cultivos`, { waitUntil: "load" });
      expect(await p.locator("#en-curso tbody tr").count()).toBe(25);
      await filtrar("cultivos");
      const cajasDeCultivos = await p.locator("#en-curso tbody td[data-titulo='Estación']").allTextContents();
      expect(cajasDeCultivos.length).toBeGreaterThan(0);
      for (const c of cajasDeCultivos) expect(deLaZona).toContain(c);

      await p.goto(`${e.url}/flujo`, { waitUntil: "load" });
      const columna = p.locator("[data-columna]").filter({ has: p.locator("[data-ver-mas]") }).first();
      const total = Number(await columna.locator("span[aria-label$=' cultivos']").textContent());
      expect(await columna.locator("[data-cultivo]").count()).toBe(8);
      const id = await columna.getAttribute("data-columna");
      await columna.locator("[data-ver-mas]").click();
      await expect.poll(() => p.locator(`[data-columna="${id}"] [data-cultivo]`).count()).toBe(total);
      await filtrar("flujo");

      await p.goto(`${e.url}/tareas`, { waitUntil: "load" });
      await filtrar("tareas");
      await p.locator("[data-agrupar-tareas] a", { hasText: "Por caja" }).click();
      await p.locator("[data-tareas-de-caja]").first().waitFor();
      expect(p.url()).toContain("zona=2");
      for (const t of await p.locator("[data-tareas-de-caja] h2").allTextContents()) expect(deLaZona).toContain(t.replace(/ \(.*$/, ""));

      await p.goto(`${e.url}/actividad/alertas`, { waitUntil: "load" });
      await filtrar("alertas");
      const grupo = p.locator("[data-grupo-alertas]").filter({ has: p.locator("[data-marcar-vistas-caja]") }).first();
      if ((await grupo.getAttribute("open")) === null) await grupo.locator("summary").first().click();
      const caja = await grupo.getAttribute("data-grupo-alertas");
      await grupo.locator("[data-marcar-vistas-caja]").click();
      await expect.poll(() => p.locator(`[data-marcar-vistas-caja="${caja}"]`).count()).toBe(0);
      expect(await p.locator(`[data-grupo-alertas="${caja}"]`).count()).toBe(1);
    } finally {
      await contexto.close();
    }
    expect(errores, "errores de JavaScript").toEqual([]);
  });

  it("sin JavaScript las casillas son de un formulario que lleva a la comparación", async () => {
    const html = await (await e.pedir("/estaciones")).text();
    expect(html).toMatch(/<form(?=[^>]*id="seleccion-cajas")(?=[^>]*method="get")[^>]*action="\/estaciones#comparar"/);
    expect(html.match(/<input(?=[^>]*type="checkbox")(?=[^>]*name="cajas")(?=[^>]*form="seleccion-cajas")[^>]*>/g)).toHaveLength(30);
    expect(html).toContain("Comparar las marcadas");
  });

  it.skipIf(!navegador)("en Sistema se crea una zona, se le pone una caja, se sube y se borra con su confirmación", { timeout: 180_000 }, async () => {
    const contexto = await navegador!.newContext({ viewport: { width: 1440, height: 900 }, locale: "es-ES" });
    const p = await contexto.newPage();
    const errores: string[] = [];
    p.on("pageerror", (error) => errores.push(error.message));
    const nombres = () => p.locator("[data-lista-zonas] > li").evaluateAll((lis) => lis.map((li) => li.getAttribute("data-zona")));
    try {
      await p.goto(`${e.url}/sistema#zonas`, { waitUntil: "load" });
      expect(await nombres()).toEqual(ZONAS_MUCHAS_CAJAS);
      await p.fill("#zona-nueva", "Estantería de prueba");
      await p.locator("[data-crear-zona] button[type=submit]").click();
      await p.locator('[data-zona="Estantería de prueba"]').waitFor();
      expect(await nombres()).toEqual([...ZONAS_MUCHAS_CAJAS, "Estantería de prueba"]);

      // lab-04 no tenía zona: a la nueva.
      const lab04 = sembrado.estaciones.find((x) => x.nombre === "lab-04")!;
      await p.selectOption(`select[name="zona-${lab04.id}"]`, { label: "Estantería de prueba" });
      await p.locator("[data-asignar-zonas] button[type=submit]").click();
      await p.locator('[data-zona="Estantería de prueba"] [data-cajas-zona="1"]').waitFor();

      // Sube un puesto: queda delante del laboratorio.
      await p.getByRole("button", { name: "Subir la zona «Estantería de prueba»" }).click();
      await expect.poll(nombres).toEqual([...ZONAS_MUCHAS_CAJAS.slice(0, 3), "Estantería de prueba", "Laboratorio"]);

      // En la configuración de la caja sale elegida.
      await p.goto(`${e.url}/estaciones/${lab04.id}/configuracion#zona`, { waitUntil: "load" });
      expect(await p.locator("#zona-estacion option:checked").textContent()).toBe("Estantería de prueba");

      // Borrarla pide confirmación y deja la caja sin zona.
      await p.goto(`${e.url}/sistema#zonas`, { waitUntil: "load" });
      await p.locator('[data-zona="Estantería de prueba"] [data-boton-confirmar] summary').click();
      const dialogo = p.getByRole("dialog");
      await dialogo.waitFor();
      expect(await dialogo.textContent()).toContain("su caja queda sin zona");
      await dialogo.getByRole("button", { name: "Sí, borrar" }).click();
      await expect.poll(nombres).toEqual(ZONAS_MUCHAS_CAJAS);
      expect(await p.locator(`select[name="zona-${lab04.id}"]`).inputValue()).toBe("");
    } finally {
      await contexto.close();
    }
    expect(errores, "errores de JavaScript").toEqual([]);
  });

  it.skipIf(!navegador)("a 1440×900 la barra enseña todas sus secciones sin desplazarse; las zonas se pliegan y se recuerdan, y las cajas se filtran y se fijan", { timeout: 180_000 }, async () => {
    const contexto = await navegador!.newContext({ viewport: { width: 1440, height: 900 }, locale: "es-ES" });
    const p = await contexto.newPage();
    const errores: string[] = [];
    p.on("pageerror", (error) => errores.push(error.message));
    /** Las entradas de la barra que no son cajas y que no caben en la ventana sin desplazar la barra. */
    const fuera = () =>
      p.evaluate(() =>
        [...document.querySelectorAll<HTMLElement>("[data-barra-lateral] nav a[data-entrada]")]
          .filter((a) => !a.dataset.entrada!.startsWith("estacion-"))
          .filter((a) => a.getBoundingClientRect().bottom > innerHeight || a.getBoundingClientRect().top < 0)
          .map((a) => a.dataset.entrada),
      );
    const cajasALaVista = () => p.locator("[data-barra-lateral] [data-entrada^='estacion-'] [data-texto-nav]").allTextContents();
    const zona = (nombre: string) => p.locator("[data-barra-lateral] [data-zona-nav]").filter({ hasText: nombre }).locator("button[aria-expanded]");
    try {
      await p.goto(`${e.url}/tareas`, { waitUntil: "load" });
      await p.locator("[data-barra-lateral] [data-filtro-cajas]").waitFor();
      // 1. Lo que no son cajas (Gráficas, Reglas, Gestión…) se ve entero sin desplazar la barra.
      await expect.poll(fuera).toEqual([]);
      expect(await p.locator("[data-barra-lateral] a[data-entrada='referencia']").isVisible()).toBe(true);
      // Y la lista de cajas enseña alguna.
      const lista = await p.locator("[data-lista-cajas-nav]").boundingBox();
      expect(lista!.height).toBeGreaterThanOrEqual(100);

      // 2. Un grupo por zona, cada uno un botón con aria-expanded; solo las cajas con alertas.
      const zonas = await p.locator("[data-barra-lateral] [data-nombre-zona-nav]").allTextContents();
      expect(zonas.length).toBeGreaterThanOrEqual(3);
      for (const z of zonas) expect(ZONAS_MUCHAS_CAJAS).toContain(z);
      const antes = await p.locator("[data-barra-lateral] [data-entrada^='estacion-']").count();
      expect(antes).toBeGreaterThanOrEqual(6);
      expect(antes).toBeLessThan(15);
      expect(await p.locator("[data-barra-lateral] [data-entrada^='estacion-'] [data-insignia]").count()).toBe(antes);

      // Plegar la primera con el teclado: sus cajas se van y queda la suma de sus alertas.
      const primera = zona(zonas[0]);
      const suyas = await p.locator("[data-barra-lateral] [data-zona-nav]").first().locator("[data-entrada^='estacion-']").count();
      expect(await primera.getAttribute("aria-expanded")).toBe("true");
      expect(await primera.locator("[data-insignia]").count()).toBe(0);
      await primera.focus();
      await p.keyboard.press("Enter");
      await expect.poll(() => primera.getAttribute("aria-expanded")).toBe("false");
      expect(await p.locator("[data-barra-lateral] [data-entrada^='estacion-']").count()).toBe(antes - suyas);
      expect(await primera.locator("[data-insignia]").textContent()).toMatch(/\d+, \d+ alertas? activas? en «/);
      // Se recuerda al recargar (cookie del dispositivo): el servidor la pinta ya plegada.
      await p.reload({ waitUntil: "load" });
      expect(await primera.getAttribute("aria-expanded")).toBe("false");
      expect(await p.locator("[data-barra-lateral] [data-entrada^='estacion-']").count()).toBe(antes - suyas);
      const sinJs = await (await e.pedir("/tareas", { headers: { cookie: (await contexto.cookies()).map((c) => `${c.name}=${c.value}`).join("; ") } })).text();
      expect(sinJs).toMatch(/aria-expanded="false"/);
      await expect.poll(fuera).toEqual([]);

      // 3. El filtro busca entre las 30, tengan o no alertas, y despliega lo plegado.
      await p.fill("[data-barra-lateral] [data-filtro-cajas]", "LAB-0");
      await expect.poll(cajasALaVista).toEqual(["lab-01", "lab-02", "lab-03", "lab-04"]);
      expect(await p.locator("[data-resultado-filtro]").textContent()).toBe("4 cajas");
      await p.fill("[data-barra-lateral] [data-filtro-cajas]", "no hay ninguna");
      await expect.poll(() => p.locator("[data-resultado-filtro]").textContent()).toBe("Ninguna caja con ese nombre.");
      // Fijar una caja sin alertas: sigue en la barra sin filtro y tras recargar.
      await p.fill("[data-barra-lateral] [data-filtro-cajas]", "lab-01");
      const fijar = p.getByRole("button", { name: "Fijar «lab-01» en la barra" });
      await fijar.click();
      await p.getByRole("button", { name: "Dejar de fijar «lab-01» en la barra" }).waitFor();
      await p.fill("[data-barra-lateral] [data-filtro-cajas]", "");
      await expect.poll(cajasALaVista).toContain("lab-01");
      await p.reload({ waitUntil: "load" });
      expect(await cajasALaVista()).toContain("lab-01");
      expect(await p.getByRole("button", { name: "Dejar de fijar «lab-01» en la barra" }).getAttribute("aria-pressed")).toBe("true");
      await expect.poll(fuera).toEqual([]);
      // Dejar de fijarla la devuelve tras «Todas las cajas (30)».
      await p.getByRole("button", { name: "Dejar de fijar «lab-01» en la barra" }).click();
      await expect.poll(cajasALaVista).not.toContain("lab-01");
      expect(await p.locator("[data-barra-lateral] a[data-entrada='todas']").textContent()).toContain("Todas las cajas (30)");

      // «Ordenar» con el dedo: dentro de una zona, una caja baja un puesto y se queda en su zona.
      const segunda = p.locator("[data-barra-lateral] [data-zona-nav]").nth(1);
      const ordenDeLaZona = () => segunda.locator("[data-entrada^='estacion-']").evaluateAll((as) => as.map((a) => a.getAttribute("data-entrada")));
      const [a, b, ...resto] = await ordenDeLaZona();
      expect(b, "la segunda zona enseña al menos dos cajas").toBeDefined();
      await p.locator("[data-ordenar-nav]").click();
      await segunda.locator(`[data-mover-nav="entrada:${a}"] [data-sentido="bajar"]`).click();
      await expect.poll(ordenDeLaZona).toEqual([b, a, ...resto]);
      await p.reload({ waitUntil: "load" });
      expect(await ordenDeLaZona()).toEqual([b, a, ...resto]);
      await p.locator("[data-restablecer-nav]").click();
      await expect.poll(ordenDeLaZona).toEqual([a, b, ...resto]);
    } finally {
      await contexto.close();
    }
    expect(errores, "errores de JavaScript").toEqual([]);
  });

  it.skipIf(!navegador)("a 390 px el selector de caja tiene buscador y grupos por zona con las alertas primero, y la barra tras «Más» va recortada", { timeout: 180_000 }, async () => {
    const contexto = await navegador!.newContext({ viewport: { width: 390, height: 844 }, locale: "es-ES", isMobile: true, hasTouch: true });
    const p = await contexto.newPage();
    const errores: string[] = [];
    p.on("pageerror", (error) => errores.push(error.message));
    try {
      const lab04 = sembrado.estaciones.find((x) => x.nombre === "lab-04")!;
      await p.goto(`${e.url}/estaciones/${lab04.id}/historico`, { waitUntil: "load" });
      await p.locator("[data-selector-caja]").click();
      const lista = p.locator("[data-lista-selector-caja]");
      await lista.locator("[data-buscador-selector-caja]").waitFor();
      expect(await lista.locator("[data-zona-selector-caja]").allTextContents()).toEqual(ZONAS_MUCHAS_CAJAS);
      expect(await lista.locator("[data-caja-selector]").count()).toBe(29);
      // En cada zona, las que tienen alertas van delante de las que no.
      const porGrupo = await lista.locator("[data-grupo-selector-caja]").evaluateAll((gs) => gs.map((g) => [...g.querySelectorAll("a")].map((a) => (a.querySelector("[data-insignia]") ? 1 : 0))));
      for (const g of porGrupo) expect(g, "alertas primero").toEqual([...g].sort((x, y) => y - x));
      expect(porGrupo.flat().includes(1)).toBe(true);
      // El popover no se sale de la ventana y la lista se desplaza dentro.
      const caja = (await lista.boundingBox())!;
      expect(caja.y).toBeGreaterThanOrEqual(0);
      expect(caja.y + caja.height).toBeLessThanOrEqual(844);
      expect(caja.x + caja.width).toBeLessThanOrEqual(390);
      // El buscador deja las que coinciden, cada una en la misma subsección.
      await lista.locator("[data-buscador-selector-caja]").fill("fruct-b-0");
      await expect.poll(() => lista.locator("[data-caja-selector]").count()).toBe(8);
      expect(await lista.locator("[data-zona-selector-caja]").allTextContents()).toEqual([ZONAS_MUCHAS_CAJAS[2]]);
      expect(await lista.locator("[data-resultado-selector-caja]").textContent()).toBe("8 cajas");
      const destino = await lista.locator("[data-caja-selector]").first().getAttribute("href");
      expect(destino).toMatch(/^\/estaciones\/\d+\/historico$/);
      expect((await desborde(p)).ancho).toBeLessThanOrEqual(390);

      // La barra, tras «Más» (con el foco en un campo la navegación de abajo se esconde: se
      // vuelve a cargar): recortada, con sus zonas, el filtro y cada chincheta a la vista y de 44 px.
      await p.reload({ waitUntil: "load" });
      await p.locator('label[for="menu-abierto"]').click();
      await p.locator("[data-barra-lateral] [data-filtro-cajas]").waitFor();
      const cajas = await p.locator("[data-barra-lateral] [data-entrada^='estacion-']").count();
      expect(cajas).toBeLessThan(15);
      expect(await p.locator(`[data-barra-lateral] [data-entrada="estacion-${lab04.id}"]`).getAttribute("aria-current")).toBe("page");
      const chincheta = (await p.locator("[data-barra-lateral] [data-fijar-caja]").first().boundingBox())!;
      expect(chincheta.width).toBeGreaterThanOrEqual(44);
      expect(chincheta.height).toBeGreaterThanOrEqual(44);
      const boton = (await p.locator("[data-barra-lateral] [data-boton-zona-nav]").first().boundingBox())!;
      expect(boton.height).toBeGreaterThanOrEqual(44);
      expect((await desborde(p)).ancho).toBeLessThanOrEqual(390);
    } finally {
      await contexto.close();
    }
    expect(errores, "errores de JavaScript").toEqual([]);
  });

  // Las gráficas y la pared con muchas cajas («Escala 10»).
  it.skipIf(!navegador)("/graficas parte de las cajas con alerta; el desplegable busca y elige por zona, y con más de seis cada caja tiene su minigráfica", { timeout: 180_000 }, async () => {
    const contexto = await navegador!.newContext({ viewport: { width: 1920, height: 1080 }, locale: "es-ES" });
    const p = await contexto.newPage();
    const errores: string[] = [];
    p.on("pageerror", (error) => errores.push(error.message));
    const id = (nombre: string) => sembrado.estaciones.find((x) => x.nombre === nombre)!.id;
    const deLaZona = CAJAS_MUCHAS_CAJAS.filter((c) => c.zona === ZONAS_MUCHAS_CAJAS[1]).map((c) => c.nombre);
    const marcadas = () => p.locator("[data-caja-elegible]").evaluateAll((ls) => ls.filter((l) => l.querySelector("input")!.checked).map((l) => Number(l.getAttribute("data-caja-elegible"))));
    try {
      await p.goto(`${e.url}/graficas`, { waitUntil: "load" });
      expect(await p.locator("[data-origen-cajas]").getAttribute("data-origen-cajas")).toBe("alertas");
      await p.locator("[data-desplegable-cajas]").click();
      const partida = await marcadas();
      expect(partida).toHaveLength(6);
      expect(partida, "la caída es de las graves").toContain(id("fruct-a-06"));

      // Quitar las de partida, buscar por nombre y elegir la zona entera.
      for (const i of partida) await p.locator(`[data-caja-elegible="${i}"] input`).click();
      await p.fill("[data-buscador-cajas]", "LAB");
      await expect.poll(() => p.locator("[data-caja-elegible]:visible").count()).toBe(4);
      await p.fill("[data-buscador-cajas]", "");
      await p.getByRole("button", { name: `Elegir toda la zona ${ZONAS_MUCHAS_CAJAS[1]}` }).click();
      expect((await marcadas()).sort((a, b) => a - b)).toEqual(deLaZona.map(id).sort((a, b) => a - b));
      await p.locator("[data-ver-cajas]").click();
      await p.waitForURL(/[?&]tipo=cajas(&|$)/);

      // Una minigráfica por caja y magnitud, con la escala de la magnitud a la vista.
      const rejillas = p.locator("[data-rejilla-graficas]");
      expect(await rejillas.count()).toBe(3);
      for (let i = 0; i < 3; i++) expect(await rejillas.nth(i).locator("[data-mini-caja]").count()).toBe(deLaZona.length);
      expect(await p.locator("[data-escala-comun]").count()).toBe(3);

      // Sin elegir otra vez «Comparar cajas» salen todas, sin que la página se desborde a 2560 px.
      await p.setViewportSize({ width: 2560, height: 1440 });
      await p.goto(`${e.url}/graficas?tipo=cajas&m=humedad`, { waitUntil: "load" });
      expect(await p.locator("[data-mini-caja]").count()).toBe(30);
      expect((await desborde(p)).ancho).toBeLessThanOrEqual(2560);
    } finally {
      await contexto.close();
    }
    expect(errores, "errores de JavaScript").toEqual([]);
  });

  it.skipIf(!navegador)("a 390 px las casillas del desplegable de cajas miden 44 px y el panel no se sale", { timeout: 120_000 }, async () => {
    const contexto = await navegador!.newContext({ viewport: { width: 390, height: 844 }, locale: "es-ES", isMobile: true, hasTouch: true });
    const p = await contexto.newPage();
    try {
      await p.goto(`${e.url}/graficas`, { waitUntil: "load" });
      await p.getByText("Cambiar lo que se ve").click();
      await p.locator("[data-desplegable-cajas]").click();
      expect((await p.locator("[data-caja-elegible]").first().boundingBox())!.height).toBeGreaterThanOrEqual(44);
      await p.fill("[data-buscador-cajas]", "lab-0");
      await expect.poll(() => p.locator("[data-caja-elegible]:visible").count()).toBe(4);
      expect((await desborde(p)).ancho).toBeLessThanOrEqual(390);
    } finally {
      await contexto.close();
    }
  });

  it.skipIf(!navegador)("el enlace para una pantalla lleva zona y densidad, y la pared enseña solo esa zona", { timeout: 120_000 }, async () => {
    const contexto = await navegador!.newContext({ viewport: { width: 1440, height: 900 }, locale: "es-ES" });
    const p = await contexto.newPage();
    try {
      await p.goto(`${e.url}/?panel=pared`, { waitUntil: "load" });
      // El origen solo sale con la página ya hidratada: antes, lo elegido se perdería.
      await expect.poll(() => p.locator("[data-enlace-generado]").textContent()).toBe(`${e.url}/pared?densidad=mosaico`);
      await p.selectOption("#pared-zona", { label: `${ZONAS_MUCHAS_CAJAS[1]} (10)` });
      await expect.poll(() => p.locator("[data-enlace-generado]").textContent()).toBe(`${e.url}/pared?zona=2&densidad=mosaico`);
      await p.locator("[data-generador-pared] button[type=submit]").click();
      await p.waitForURL(/\/pared\?/);
      expect(await p.locator("[data-zona-pared]").count()).toBe(1);
      const html = await p.content();
      for (const c of CAJAS_MUCHAS_CAJAS) expect(html.includes(c.nombre), c.nombre).toBe(c.zona === ZONAS_MUCHAS_CAJAS[1]);
    } finally {
      await contexto.close();
    }
  });

  // El inicio con muchas cajas («Escala 4»): lo urgente y el resumen de estados arriba, las cajas
  // por zona y por gravedad, y la vista compacta de partida, que se puede cambiar y se recuerda.
  for (const v of VENTANAS) {
    it.skipIf(!navegador)(`a ${v.ancho} px el inicio enseña sin desplazarse el resumen de estados y lo urgente, y las 30 cajas en compacto, por zona y por gravedad`, { timeout: 180_000 }, async () => {
      const contexto = await navegador!.newContext({
        viewport: { width: v.ancho, height: v.alto },
        locale: "es-ES",
        ...(v.movil ? { isMobile: true, hasTouch: true } : {}),
      });
      const p = await contexto.newPage();
      const errores: string[] = [];
      p.on("pageerror", (error) => errores.push(error.message));
      try {
        await p.goto(`${e.url}/`, { waitUntil: "load" });
        // Lo que tapa la navegación fija de abajo del móvil no se ve.
        const alto = await p.evaluate(() => {
          const r = document.querySelector(`nav[aria-label="Principal"]`)?.getBoundingClientRect();
          return r && r.height > 0 && r.top > window.innerHeight / 2 ? r.top : window.innerHeight;
        });
        if (process.env.SETOPS_E2E_CAPTURAS) await p.screenshot({ path: `${process.env.SETOPS_E2E_CAPTURAS}/inicio-30-${v.ancho}.png` });
        const franja = (await p.locator("[data-resumen-estados]").boundingBox())!;
        expect(franja.y + franja.height, "la franja de estados, entera").toBeLessThanOrEqual(alto);
        const cola = (await p.locator("#que-toca").boundingBox())!;
        expect(cola.y, "«Qué toca ahora»").toBeGreaterThanOrEqual(franja.y + franja.height);
        const primera = (await p.locator("#que-toca [data-que-toca]").first().boundingBox())!;
        expect(primera.y + primera.height, "lo primero de la cola, entero").toBeLessThanOrEqual(alto);
        expect(await p.locator("#que-toca [data-que-toca]").first().getAttribute("data-gravedad")).toBe("grave");
        // Seis como mucho; el resto, contado y con sus enlaces.
        expect(await p.locator("#que-toca [data-que-toca]").count()).toBe(6);
        expect(Number(await p.locator("[data-que-toca-resto]").getAttribute("data-que-toca-resto"))).toBeGreaterThan(20);
        expect(await p.locator("[data-que-toca-resto] a").evaluateAll((as) => as.map((a) => a.getAttribute("href")))).toEqual(["/tareas", "/actividad/alertas"]);
        const tira = p.locator("[data-tira-cajas]");
        expect(await tira.isVisible()).toBe(v.movil);
        expect(await p.locator("#que-toca [data-que-toca]:visible").count()).toBe(v.movil ? 3 : 6);
        if (v.movil) {
          // La tira no crece con las cajas: tres, y las demás, contadas.
          expect(Number(await tira.locator("[data-tira-resto]").getAttribute("data-tira-resto"))).toBe(CAJAS_MUCHAS_CAJAS.length - 3);
          expect(await tira.locator("[data-tira-caja]").count()).toBe(3);
          expect(await tira.locator("[data-tira-caja]").first().getAttribute("data-nivel")).toBe("grave");
        }
        if (!v.movil) {
          // En el escritorio, la cola entera cabe en la primera pantalla.
          expect(cola.y + cola.height, "la cola, entera").toBeLessThanOrEqual(alto);
          // El resumen del día no crece con las cajas: cinco líneas, y cuenta las que no caben.
          expect(await p.locator("[data-resumen-dia] [data-asunto]").count()).toBeLessThanOrEqual(5);
          expect(Number(await p.locator('[data-asunto="fuera-mas"]').getAttribute("data-asuntos-fuera"))).toBeGreaterThan(10);
        }

        // La franja cuenta las 30 y dice la caída y las paradas.
        const cuentas: Record<string, number> = await p.locator("[data-resumen-estados] [data-cuenta-estado]").evaluateAll((os) =>
          Object.fromEntries(os.map((o) => [o.getAttribute("data-opcion") ?? "", Number(o.getAttribute("data-cuenta-estado"))])),
        );
        expect(Object.values(cuentas).reduce((a, b) => a + b, 0)).toBe(CAJAS_MUCHAS_CAJAS.length);
        expect(cuentas["sin-conexion"]).toBe(1);
        expect(cuentas.parada).toBe(2);
        expect(cuentas.incidencia).toBeGreaterThanOrEqual(3);

        // Más de ocho cajas y nadie ha elegido: compacta, una fila por caja.
        expect(await p.locator("#cajas").getAttribute("data-densidad")).toBe("compacta");
        expect(await p.locator("[data-fila-caja]").count()).toBe(CAJAS_MUCHAS_CAJAS.length);
        expect(await p.locator("[data-tesela]").count()).toBe(0);
        // Por zona, en su orden, con la que no tiene zona al final; dentro, por gravedad.
        const grupos = await p.locator("[data-grupo-zona]").evaluateAll((gs) =>
          gs.map((g) => ({
            zona: g.querySelector("h3")?.childNodes[0]?.textContent?.trim() ?? "",
            estados: [...g.querySelectorAll("[data-fila-caja]")].map((f) => f.getAttribute("data-estado-resumen")!),
            resumen: g.querySelector("[data-resumen-grupo]")?.textContent ?? "",
          })),
        );
        expect(grupos.map((g) => g.zona)).toEqual([...ZONAS_MUCHAS_CAJAS, "Sin zona"]);
        const peso = ["incidencia", "aviso", "sin-conexion", "parada", "bien"];
        for (const g of grupos) {
          const pesos = g.estados.map((x) => peso.indexOf(x));
          expect(pesos, `orden de ${g.zona}`).toEqual([...pesos].sort((a, b) => a - b));
          expect(g.resumen, `resumen de ${g.zona}`).not.toBe("");
        }
        // Ninguna fila se sale de la ventana, y la página no desborda.
        const anchoVentana = await p.evaluate(() => document.documentElement.clientWidth);
        const salidas = await p.locator("[data-fila-caja]").evaluateAll(
          (fs, ancho) => fs.filter((f) => f.getBoundingClientRect().right > ancho + 0.5 || [...f.querySelectorAll("*")].some((x) => x.getBoundingClientRect().right > ancho + 0.5)).map((f) => f.getAttribute("data-caja")),
          anchoVentana,
        );
        expect(salidas, "filas que se salen de la ventana").toEqual([]);
        expect((await desborde(p)).ancho).toBeLessThanOrEqual(anchoVentana);

        // Una cifra de la franja filtra la lista; «Ver todas» lo quita.
        await p.locator('[data-resumen-estados] [data-opcion="incidencia"]').click();
        await p.waitForURL(/estado=incidencia/);
        await expect.poll(() => p.locator("[data-fila-caja]").count()).toBe(cuentas.incidencia);
        expect(await p.locator("[data-fila-caja]").evaluateAll((fs) => fs.every((f) => f.getAttribute("data-estado-resumen") === "incidencia"))).toBe(true);
        await p.locator("[data-quitar-filtro-estado]").click();
        await expect.poll(() => p.locator("[data-fila-caja]").count()).toBe(CAJAS_MUCHAS_CAJAS.length);

        // «Tarjetas»: lo que pide atención, en tarjeta; lo que va bien sigue en fila. Y se recuerda.
        await p.locator('[data-conmutador-densidad] [data-opcion="tarjetas"]').click();
        await p.waitForURL(/densidad=tarjetas/);
        await expect.poll(() => p.locator("#cajas").getAttribute("data-densidad")).toBe("tarjetas");
        expect(await p.locator("[data-tesela]").count()).toBe(CAJAS_MUCHAS_CAJAS.length - cuentas.bien);
        expect(await p.locator("[data-fila-caja]").count()).toBe(cuentas.bien);
        await expect.poll(async () => (await contexto.cookies()).find((c) => c.name === "setops_inicio_densidad")?.value).toBe("tarjetas");
        await p.goto(`${e.url}/`, { waitUntil: "load" });
        expect(await p.locator("#cajas").getAttribute("data-densidad")).toBe("tarjetas");
        // Filtrando por las que van bien, se ven enteras.
        await p.goto(`${e.url}/?estado=bien`, { waitUntil: "load" });
        expect(await p.locator("[data-tesela]").count()).toBe(cuentas.bien);
        // Y de vuelta a la compacta.
        await p.locator('[data-conmutador-densidad] [data-opcion="compacta"]').click();
        await expect.poll(() => p.locator("#cajas").getAttribute("data-densidad")).toBe("compacta");
      } finally {
        await contexto.close();
      }
      expect(errores, "errores de JavaScript").toEqual([]);
    });
  }

  for (const v of VENTANAS) {
    it.skipIf(!navegador)(`a ${v.ancho} px cargan sin errores ni desborde horizontal`, { timeout: 300_000 }, async () => {
      const contexto = await navegador!.newContext({
        viewport: { width: v.ancho, height: v.alto },
        locale: "es-ES",
        ...(v.movil ? { isMobile: true, hasTouch: true } : {}),
      });
      const p = await contexto.newPage();
      const errores: string[] = [];
      let ruta = "";
      p.on("pageerror", (error) => errores.push(`${ruta}: ${error.message}`));
      const informe: string[] = [];
      try {
        for (ruta of PAGINAS) {
          const r = await p.goto(`${e.url}${ruta}`, { waitUntil: "load" });
          expect(r?.status(), `GET ${ruta}`).toBe(200);
          await expect(p.locator("main h1").first().isVisible(), `título de ${ruta}`).resolves.toBe(true);
          // Ni la página de error de la aplicación ni la de Next.
          expect(await p.locator("[data-pagina-error], #__next_error__").count(), `página de error en ${ruta}`).toBe(0);
          const { ancho, ventana, culpables } = await desborde(p);
          if (ancho > ventana) informe.push(`${ruta}: ${ancho} px en una ventana de ${ventana}\n    ${culpables.join("\n    ")}`);
        }
      } finally {
        await contexto.close();
      }
      expect(errores, "errores de JavaScript").toEqual([]);
      expect(informe.join("\n"), "páginas que desbordan en horizontal").toBe("");
    });
  }

  // La última: añade diez cajas a la base (y las quita).
  it.skipIf(!navegador)("a 1440 px no se sale nada: ni las cifras de la tesela del mosaico ni las celdas de la tabla de estaciones", { timeout: 180_000 }, async () => {
    const contexto = await navegador!.newContext({ viewport: { width: 1440, height: 900 }, locale: "es-ES" });
    const p = await contexto.newPage();
    // Lo que pasa del borde de contenido (sin el relleno) de su caja, con medio píxel de margen.
    const salidos = (caja: string, dentro: string) =>
      p.locator(caja).evaluateAll(
        (cajas, dentro) =>
          cajas.flatMap((c) => {
            const estilo = getComputedStyle(c);
            const tope = c.getBoundingClientRect().right - parseFloat(estilo.paddingRight) - parseFloat(estilo.borderRightWidth);
            return [...c.querySelectorAll(dentro)]
              .filter((x) => x.getBoundingClientRect().right > tope + 0.5)
              .map((x) => `${x.textContent} (${(x.getBoundingClientRect().right - tope).toFixed(1)} px)`);
          }),
        dentro,
      );
    try {
      await p.goto(`${e.url}/pared?densidad=mosaico`, { waitUntil: "load" });
      await expect.poll(() => p.locator("[data-mosaico][data-columnas]").count()).toBe(1);
      expect(await p.locator("[data-medida-tesela] dd").count()).toBe(90);
      expect(await salidos("[data-mosaico] [data-nivel]", "[data-medida-tesela] dd")).toEqual([]);
      // Y el título de cada medida, entero.
      expect(await p.locator("[data-medida-tesela] dt").evaluateAll((ts) => ts.filter((t) => t.scrollWidth > t.clientWidth).length)).toBe(0);
      await p.goto(`${e.url}/estaciones?ver=tabla`, { waitUntil: "load" });
      expect(await p.locator("[data-fila-caja]").count()).toBe(30);
      expect(await salidos("[data-tabla-estaciones] th[data-columna]", "a, a *")).toEqual([]);
      expect(await salidos("[data-fila-caja] td", "time")).toEqual([]);
    } finally {
      await contexto.close();
    }
  });

  it.skipIf(!navegador)("la pared en mosaico enseña 30 y 40 cajas a la vez, sin rotar ni cortar nada, con las que piden algo primero", { timeout: 180_000 }, async () => {
    const db = new DatabaseSync(e.base);
    db.exec("PRAGMA busy_timeout = 5000");
    const contexto = await navegador!.newContext({ viewport: { width: 1920, height: 1080 }, locale: "es-ES" });
    const p = await contexto.newPage();
    const comprobar = async (total: number) => {
      for (const [width, height] of [[1920, 1080], [2560, 1440]]) {
        await p.setViewportSize({ width, height });
        await p.goto(`${e.url}/pared?densidad=mosaico`, { waitUntil: "load" });
        const teselas = p.locator("[data-vista-pared='mosaico'] [data-nivel]");
        await expect.poll(() => teselas.count()).toBe(total);
        const { fuera, cortadas, niveles } = await teselas.evaluateAll((ts) => ({
          fuera: ts.filter((t) => t.getBoundingClientRect().bottom > innerHeight || t.getBoundingClientRect().right > innerWidth).length,
          cortadas: ts.filter((t) => t.scrollHeight > t.clientHeight + 1).length,
          niveles: ts.map((t) => t.getAttribute("data-nivel")!),
        }));
        expect({ fuera, cortadas }, `${total} cajas a ${width} px`).toEqual({ fuera: 0, cortadas: 0 });
        // Agrupadas por gravedad: un nivel no vuelve a salir después de otro.
        expect(niveles.filter((n, i) => n !== niveles[i - 1])).toHaveLength(new Set(niveles).size);
        expect(await p.locator("[data-paginas]").count()).toBe(0);
      }
    };
    try {
      await comprobar(30);
      const alta = db.prepare("INSERT INTO estaciones (mac, nombre, direccion, origen) VALUES (?, ?, '127.0.0.1:9', 'manual')");
      for (let i = 0; i < 10; i++) alta.run(`dd:dd:dd:dd:dd:0${i}`, `extra-${i}`);
      await comprobar(40);
    } finally {
      db.exec("DELETE FROM estaciones WHERE mac LIKE 'dd:dd:dd:dd:dd:%'");
      db.close();
      await contexto.close();
    }
  });
});
