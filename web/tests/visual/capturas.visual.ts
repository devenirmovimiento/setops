// Regresión visual (`npm run test:visual`, web/README.md, «Regresión visual»). Con Chromium de
// Playwright (`playwright-core`) sobre la web en modo demo, captura:
// - cada sección del catálogo (`/referencia/componentes/<id>`, solo el contenido, sin la barra),
//   en claro y en oscuro, a 1440 y a 390 px;
// - las pantallas principales (`PANTALLAS`, abajo), enteras, en claro, a 1440 y a 390 px, y
//   también a 1920 y a 2560 (los dos anchos de página, el lateral del panel y las columnas de
//   los formularios en pantallas anchas);
// y compara cada una con su referencia de `tests/visual/referencias/<plataforma>/`. Si no
// coincide (comparar.ts dice el umbral), deja en `tests/visual/resultados/` la captura nueva,
// la referencia y la imagen de diferencias, y falla diciendo dónde están.
//
// Determinista: el servidor corre con la fecha parada (reloj-fijo.mjs) y las estaciones de la
// demo congeladas (`SETOPS_DEMO_CONGELADA`), el navegador con la misma fecha parada, el
// movimiento reducido, las animaciones apagadas y sin cursor de texto; la zona horaria, el
// idioma y la escala de píxel son fijos, y la letra va sin subpíxel. El render de la letra sí depende de la máquina, por
// eso las referencias van por plataforma (sistema y versión de Chromium) y se comparan en la
// misma en que se generaron.

import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { fileURLToPath, pathToFileURL } from "node:url";
import { type Browser, type BrowserContext, type Page } from "playwright-core";
import { abrirNavegador } from "../e2e/navegador";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { SECCIONES_CATALOGO } from "@/app/referencia/componentes/secciones";
import { arrancarEntorno, type EntornoE2E } from "../e2e/entorno";
import { comparar, MAXIMO_DISTINTOS, TOLERANCIA_CANAL } from "./comparar";
import { escribirPng, leerPng, type Imagen } from "./png";

/** El instante en que se para el reloj: un martes de mayo a las 10:30 en Madrid. */
const AHORA_MS = Date.UTC(2026, 4, 12, 8, 30, 0);
const ZONA = "Europe/Madrid";
const ALTO_VENTANA = 900;
const ANCHOS = { escritorio: 1440, movil: 390, ancho: 1920, muyAncho: 2560 } as const;
type Ancho = keyof typeof ANCHOS;
type Tema = "claro" | "oscuro";

const AQUI = fileURLToPath(new URL(".", import.meta.url));
const ACTUALIZAR = process.env.SETOPS_VISUAL_ACTUALIZAR === "si";

// Letra siempre en escala de grises: el subpíxel depende del entorno y no de la máquina (en
// Fedora, `10-sub-pixel-rgb-for-kde.conf` lo enciende solo si `XDG_CURRENT_DESKTOP` dice KDE),
// así que sin esto la misma plataforma daba capturas distintas desde una terminal del
// escritorio y desde un servicio.
const navegador: Browser | null = await abrirNavegador(import.meta.url, { args: ["--disable-lcd-text"] });

/**
 * Dónde se generaron las referencias: el sistema (de /etc/os-release) y la versión mayor de
 * Chromium, o `SETOPS_VISUAL_PLATAFORMA` si se da.
 */
function plataforma(): string {
  if (process.env.SETOPS_VISUAL_PLATAFORMA) return process.env.SETOPS_VISUAL_PLATAFORMA;
  let sistema: string = process.platform;
  try {
    const campos = Object.fromEntries(
      readFileSync("/etc/os-release", "utf8")
        .split("\n")
        .map((l) => /^(\w+)=(.*)$/.exec(l))
        .filter((m): m is RegExpExecArray => m !== null)
        .map((m) => [m[1], m[2].replace(/^"|"$/g, "")]),
    );
    if (campos.ID) sistema = `${campos.ID}-${campos.VERSION_ID ?? "x"}`;
  } catch {
    // Sin os-release (macOS, Windows): basta con process.platform.
  }
  const version = navegador?.version().split(".")[0] ?? "x";
  return `${sistema}-chromium-${version}`.toLowerCase().replace(/[^a-z0-9.-]/g, "-");
}

const PLATAFORMA = plataforma();
const REFERENCIAS = path.join(AQUI, "referencias", PLATAFORMA);
const RESULTADOS = path.join(AQUI, "resultados");

const carpeta = mkdtempSync(path.join(os.tmpdir(), "setops-visual-"));
const BASE_DEMO = path.join(carpeta, "demo.db");
let e: EntornoE2E;
/** Las capturas hechas en esta ejecución, para borrar al actualizar las que ya no existen. */
const hechas = new Set<string>();
let totalPrevisto = 0;

beforeAll(async () => {
  if (!navegador) return;
  rmSync(RESULTADOS, { recursive: true, force: true });
  const reloj = pathToFileURL(path.join(AQUI, "reloj-fijo.mjs")).href;
  e = await arrancarEntorno([], undefined, {
    SETOPS_DEMO: "si",
    SETOPS_DEMO_DB: BASE_DEMO,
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
  // Abrir «Placa y composición» por primera vez apunta lo que ha cambiado en la placa desde la
  // siembra, y según quién acabe antes la lista de «Cambios» lo enseña ya o en la visita
  // siguiente. Una visita antes de capturar deja eso hecho para todas.
  const db = new DatabaseSync(BASE_DEMO, { readOnly: true });
  const estaciones = db.prepare("SELECT id FROM estaciones").all() as { id: number }[];
  db.close();
  for (const { id } of estaciones) await (await fetch(`${e.url}/estaciones/${id}/composicion`)).text();
}, 600_000);

afterAll(async () => {
  await navegador?.close();
  await e?.parar();
  rmSync(carpeta, { recursive: true, force: true });
  // Al actualizar la batería entera, fuera las referencias que ya no se capturan.
  if (ACTUALIZAR && totalPrevisto > 0 && hechas.size === totalPrevisto && existsSync(REFERENCIAS)) {
    for (const f of readdirSync(REFERENCIAS)) if (f.endsWith(".png") && !hechas.has(f)) rmSync(path.join(REFERENCIAS, f));
  }
});

/**
 * Una página en un contexto nuevo: la cookie del tema, la fecha parada y nada que se mueva. Un
 * contexto por captura, no uno por tema y ancho: compartido, lo que dejaba una página (lo
 * visitado hace poco en la barra lateral, las imágenes ya escaladas) cambiaba la siguiente, y
 * una captura salía distinta según se lanzara sola o con toda la batería.
 */
async function nuevaPagina(tema: Tema, ancho: Ancho): Promise<Page> {
  const movil = ancho === "movil";
  const c: BrowserContext = await navegador!.newContext({
    viewport: { width: ANCHOS[ancho], height: ALTO_VENTANA },
    deviceScaleFactor: 1,
    isMobile: movil,
    hasTouch: movil,
    locale: "es-ES",
    timezoneId: ZONA,
    colorScheme: tema === "oscuro" ? "dark" : "light",
    reducedMotion: "reduce",
  });
  await c.addCookies([{ name: "setops_tema", value: tema, url: e.url }]);
  await c.clock.setFixedTime(AHORA_MS);
  return c.newPage();
}

/** El primer id de una consulta sobre la base de la demo. */
function primerId(consulta: string): number {
  const db = new DatabaseSync(BASE_DEMO, { readOnly: true });
  try {
    return (db.prepare(consulta).get() as { id: number }).id;
  } finally {
    db.close();
  }
}

/** Abre la página y espera a que no quede nada por pintar: letra, imágenes (también las diferidas). */
async function abrir(p: Page, ruta: string): Promise<void> {
  const r = await p.goto(`${e.url}${ruta}`, { waitUntil: "load" });
  expect(r?.status(), `GET ${ruta}`).toBe(200);
  await p.evaluate(async () => {
    for (const img of document.querySelectorAll("img")) img.loading = "eager";
    await document.fonts.ready;
    await Promise.all(
      [...document.images].filter((i) => !i.complete).map((i) => new Promise((ok) => ((i.onload = ok), (i.onerror = ok)))),
    );
    // Cargada no es pintada: con `decoding="async"` (las capturas de la portada) la imagen
    // puede salir aún en blanco. `decode()` espera a que esté lista para pintarse.
    await Promise.all([...document.images].map((i) => i.decode().catch(() => undefined)));
  });
  // Lo que React pinta tras hidratar (tiempos relativos, lecturas en vivo) necesita un momento.
  await p.waitForLoadState("networkidle", { timeout: 5_000 }).catch(() => undefined);
  await p.waitForTimeout(300);
  await normalizarTextos(p);
  await ventanaDeAltoCompleto(p);
  // Al agrandar la ventana, Chromium vuelve a pintar las imágenes escaladas; si se captura antes
  // de que acabe, los bordes redondeados de una foto salen con unos píxeles distintos.
  await p.evaluate(async () => {
    await Promise.all([...document.images].map((i) => i.decode().catch(() => undefined)));
    await new Promise((ok) => requestAnimationFrame(() => requestAnimationFrame(ok)));
  });
  await p.waitForTimeout(200);
}

/** La versión de la web, que cambia en cada publicación y no debe romper las capturas. */
const VERSION_WEB = (JSON.parse(readFileSync(path.join(AQUI, "..", "..", "package.json"), "utf8")) as { version: string }).version;

/**
 * Cambia en el texto y en los campos lo que varía entre ejecuciones sin que cambie el
 * aspecto: los puertos libres de la web y de las cajas simuladas (`127.0.0.1:43797` pasa a
 * `127.0.0.1:3000`) y la versión de la web (pasa a `0.0.0`).
 */
async function normalizarTextos(p: Page): Promise<void> {
  await p.evaluate((version) => {
    const cambiar = (t: string) => t.replace(/127\.0\.0\.1:\d+/g, "127.0.0.1:3000").split(version).join("0.0.0");
    const recorrido = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    for (let n = recorrido.nextNode(); n; n = recorrido.nextNode()) {
      const nuevo = cambiar(n.nodeValue ?? "");
      if (nuevo !== n.nodeValue) n.nodeValue = nuevo;
    }
    for (const campo of document.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>("input, textarea")) {
      if (campo.value) campo.value = cambiar(campo.value);
      if (campo.placeholder) campo.placeholder = cambiar(campo.placeholder);
    }
  }, VERSION_WEB);
}

/** Pasos que se dan como mucho para que la ventana alcance el alto de la página. */
const PASOS_VENTANA = 12;

/**
 * Espera a que la página se asiente tras cambiar de tamaño: la ventana ya mide `alto`, no queda
 * ninguna transición en marcha y el alto del documento lleva diez fotogramas sin moverse. No vale
 * una espera fija: con movimiento reducido todo lleva una transición de 0,01 ms (base.css), así
 * que un tamaño de letra que depende de `vh` baja por la herencia un fotograma por nivel y la
 * página tarda unos 150 ms en llegar a su alto, más con la máquina cargada.
 */
async function asentar(p: Page, alto: number): Promise<void> {
  await p.evaluate(
    (pedido) =>
      new Promise<void>((ok, ko) => {
        const limite = performance.now() + 10_000;
        let anterior = -1;
        let quietos = 0;
        const mirar = () => {
          const ahora = document.body.scrollHeight;
          const enMarcha = document.getAnimations().some((a) => a.playState === "running");
          quietos = document.documentElement.clientHeight === pedido && !enMarcha && ahora === anterior ? quietos + 1 : 0;
          anterior = ahora;
          if (quietos >= 10) ok();
          else if (performance.now() > limite) ko(new Error(`La página no se asienta con la ventana a ${pedido} px de alto`));
          else requestAnimationFrame(mirar);
        };
        mirar();
      }),
    alto,
  );
}

/**
 * Agranda la ventana hasta el alto del documento. Una captura de página entera con la ventana
 * normal pinta lo fijo (la barra lateral, la barra de abajo del móvil, el botón «+») donde
 * estaba en la ventana y corta o tapa el resto; con la ventana tan alta como la página, cada
 * cosa sale una vez y en su sitio. Se repite porque lo que mide en `vh` (la barra lateral, la
 * letra de la pared) crece con la ventana, hasta que la página cabe: parar antes dejaba «medida»
 * con un tamaño de letra distinto según en qué paso se quedara.
 *
 * El alto es el de `body` y no el de la raíz: en el móvil, si algo se sale por el lado,
 * Chromium aleja la página y el `scrollHeight` de la raíz crece con cada ventana, sin fin.
 */
async function ventanaDeAltoCompleto(p: Page): Promise<void> {
  const ancho = p.viewportSize()!.width;
  for (let paso = 0; ; paso++) {
    const alto = await p.evaluate(() => document.body.scrollHeight);
    if (alto <= p.viewportSize()!.height) break;
    if (paso === PASOS_VENTANA) throw new Error(`La página sigue creciendo con la ventana tras ${PASOS_VENTANA} pasos (${alto} px)`);
    await p.setViewportSize({ width: ancho, height: alto });
    await asentar(p, alto);
  }
  // Tras cambiar de tamaño, Chromium pinta primero las imágenes escaladas con menos calidad y
  // las repinta al rato: sin esta espera, el borde de una foto cambia unos píxeles entre
  // ejecuciones (la miniatura del cultivo en Resumen y en Inicio).
  await p.waitForTimeout(500);
}

/** Abre la ruta en una página nueva, captura (la página entera o un elemento) y la cierra. */
async function tomar(tema: Tema, ancho: Ancho, ruta: string, selector?: string): Promise<Imagen> {
  const p = await nuevaPagina(tema, ancho);
  try {
    await abrir(p, ruta);
    const opciones = { animations: "disabled", caret: "hide", scale: "css" } as const;
    return leerPng(selector ? await p.locator(selector).first().screenshot(opciones) : await p.screenshot(opciones));
  } finally {
    await p.context().close();
  }
}

/** Intentos de una captura que no coincide con su referencia antes de darla por cambiada. */
const INTENTOS = 3;

const iguales = (a: Imagen, b: Imagen) => comparar(a, b).distintos <= MAXIMO_DISTINTOS;

/**
 * Captura y compara con la referencia. Chromium pinta de vez en cuando las esquinas
 * redondeadas de una foto con unos píxeles distintos (una de cada treinta capturas, más o
 * menos), así que una captura que no coincide se repite en una página nueva, hasta `INTENTOS`
 * veces, antes de fallar: un cambio de verdad sale igual todas. Al actualizar, lo mismo al
 * revés: solo se guarda una captura que haya salido igual dos veces.
 */
async function capturar(nombre: string, captura: () => Promise<Imagen>): Promise<void> {
  const archivo = `${nombre}.png`;
  hechas.add(archivo);
  const referencia = path.join(REFERENCIAS, archivo);
  const guardada = existsSync(referencia) ? leerPng(readFileSync(referencia)) : null;

  if (ACTUALIZAR) {
    const vistas: Imagen[] = [];
    for (let i = 0; i < INTENTOS + 1; i++) {
      const actual = await captura();
      if (guardada && iguales(guardada, actual)) return;
      if (vistas.some((v) => iguales(v, actual))) {
        mkdirSync(REFERENCIAS, { recursive: true });
        writeFileSync(referencia, escribirPng(actual));
        return;
      }
      vistas.push(actual);
    }
    expect.fail(`«${nombre}» sale distinta en cada captura (${vistas.length} intentos): no se puede guardar como referencia.`);
  }

  const actual = await captura();
  if (!guardada) {
    mkdirSync(RESULTADOS, { recursive: true });
    writeFileSync(path.join(RESULTADOS, `${nombre}.actual.png`), escribirPng(actual));
    expect.fail(
      `No hay referencia de «${nombre}» para la plataforma ${PLATAFORMA} (${path.relative(process.cwd(), referencia)}). ` +
        "Si es nueva o es otra máquina, genérala con `npm run test:visual -- --actualizar` y revísala antes de guardarla.",
    );
  }
  let { distintos, otroTamano, diferencias } = comparar(guardada, actual);
  let ultima = actual;
  for (let i = 1; i < INTENTOS && distintos > MAXIMO_DISTINTOS; i++) {
    ultima = await captura();
    ({ distintos, otroTamano, diferencias } = comparar(guardada, ultima));
  }
  if (distintos <= MAXIMO_DISTINTOS) return;
  mkdirSync(RESULTADOS, { recursive: true });
  writeFileSync(path.join(RESULTADOS, `${nombre}.actual.png`), escribirPng(ultima));
  writeFileSync(path.join(RESULTADOS, `${nombre}.diferencias.png`), escribirPng(diferencias));
  copyFileSync(referencia, path.join(RESULTADOS, `${nombre}.referencia.png`));
  expect.fail(
    `«${nombre}» ha cambiado: ${distintos} píxeles distintos (tolerancia ${TOLERANCIA_CANAL}/255 por canal, ` +
      `máximo ${MAXIMO_DISTINTOS})${otroTamano ? ", y otro tamaño" : ""}, en ${INTENTOS} capturas. Diferencias en ` +
      `${path.relative(process.cwd(), path.join(RESULTADOS, `${nombre}.diferencias.png`))}. ` +
      "Si el cambio es a propósito: `npm run test:visual -- --actualizar`.",
  );
}

const TEMAS: Tema[] = ["claro", "oscuro"];
/** El catálogo, a 1440 y a 390; las pantallas, además, a 1920 y a 2560. */
const ANCHOS_CATALOGO: Ancho[] = ["escritorio", "movil"];
const ANCHOS_PANTALLAS = Object.keys(ANCHOS) as Ancho[];

/** Las pantallas reales, en claro y a los cuatro anchos. `ruta` recibe los id de la demo. */
const PANTALLAS: { nombre: string; ruta: (ids: { estacion: number; cultivo: number }) => string }[] = [
  { nombre: "promocion", ruta: () => "/" },
  { nombre: "empezar", ruta: () => "/referencia/empezar" },
  { nombre: "inicio", ruta: () => "/inicio" },
  { nombre: "estaciones", ruta: () => "/estaciones" },
  { nombre: "estaciones-tabla", ruta: () => "/estaciones?ver=tabla" },
  { nombre: "estacion-ahora", ruta: ({ estacion }) => `/estaciones/${estacion}` },
  { nombre: "estacion-historico", ruta: ({ estacion }) => `/estaciones/${estacion}/historico` },
  { nombre: "estacion-diagnostico", ruta: ({ estacion }) => `/estaciones/${estacion}/diagnostico` },
  { nombre: "estacion-mantenimiento", ruta: ({ estacion }) => `/estaciones/${estacion}/mantenimiento` },
  { nombre: "estacion-configuracion", ruta: ({ estacion }) => `/estaciones/${estacion}/configuracion` },
  { nombre: "estacion-composicion", ruta: ({ estacion }) => `/estaciones/${estacion}/composicion` },
  { nombre: "estacion-registro", ruta: ({ estacion }) => `/estaciones/${estacion}/registro` },
  { nombre: "cultivo-resumen", ruta: ({ cultivo }) => `/cultivos/${cultivo}` },
  { nombre: "cultivo-fotos", ruta: ({ cultivo }) => `/cultivos/${cultivo}/fotos` },
  { nombre: "cultivos", ruta: () => "/cultivos" },
  { nombre: "graficas", ruta: () => "/graficas" },
  { nombre: "tareas", ruta: () => "/tareas" },
  { nombre: "calendario", ruta: () => "/calendario" },
  { nombre: "calendario-agenda", ruta: () => "/calendario?ver=agenda" },
  { nombre: "actividad", ruta: () => "/actividad" },
  { nombre: "alertas", ruta: () => "/actividad/alertas" },
  { nombre: "sistema", ruta: () => "/sistema" },
];

totalPrevisto = SECCIONES_CATALOGO.length * TEMAS.length * ANCHOS_CATALOGO.length + PANTALLAS.length * ANCHOS_PANTALLAS.length;

describe.skipIf(!navegador)("regresión visual", () => {
  for (const tema of TEMAS) {
    for (const ancho of ANCHOS_CATALOGO) {
      describe(`catálogo, ${tema}, ${ANCHOS[ancho]} px`, () => {
        for (const { id } of SECCIONES_CATALOGO) {
          it(id, async () => {
            await capturar(`catalogo-${id}-${tema}-${ANCHOS[ancho]}`, () =>
              tomar(tema, ancho, `/referencia/componentes/${id}`, "main#contenido"),
            );
          });
        }
      });
    }
  }

  for (const ancho of ANCHOS_PANTALLAS) {
    describe(`pantallas, claro, ${ANCHOS[ancho]} px`, () => {
      for (const pantalla of PANTALLAS) {
        it(pantalla.nombre, async () => {
          const ids = {
            estacion: primerId("SELECT id FROM estaciones ORDER BY id"),
            cultivo: primerId("SELECT id FROM cultivos WHERE fin IS NULL ORDER BY id"),
          };
          await capturar(`pantalla-${pantalla.nombre}-claro-${ANCHOS[ancho]}`, () => tomar("claro", ancho, pantalla.ruta(ids)));
        });
      }
    });
  }
});
