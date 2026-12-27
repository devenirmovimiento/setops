// Lo que comparten las dos baterías de la regresión visual (capturas.visual.ts, la demo y el
// catálogo; muchas-cajas.visual.ts, el escenario de 30 cajas): el navegador determinista, cómo
// se abre y se captura una página y cómo se compara con su referencia de
// `tests/visual/referencias/<plataforma>/`. Si no coincide (comparar.ts dice el umbral), deja en
// `tests/visual/resultados/` la captura nueva, la referencia y la imagen de diferencias, y falla
// diciendo dónde están.

import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { type Browser, type BrowserContext, type Page } from "playwright-core";
import { expect } from "vitest";
import { abrirNavegador } from "../e2e/navegador";
import { comparar, MAXIMO_DISTINTOS, TOLERANCIA_CANAL } from "./comparar";
import { escribirPng, leerPng, type Imagen } from "./png";

/** El instante en que se para el reloj: un martes de mayo a las 10:30 en Madrid. */
export const AHORA_MS = Date.UTC(2026, 4, 12, 8, 30, 0);
export const ZONA = "Europe/Madrid";
const ALTO_VENTANA = 900;
export const ANCHOS = { escritorio: 1440, movil: 390, ancho: 1920, muyAncho: 2560 } as const;
export type Ancho = keyof typeof ANCHOS;
export type Tema = "claro" | "oscuro";

const AQUI = fileURLToPath(new URL(".", import.meta.url));
const ACTUALIZAR = process.env.SETOPS_VISUAL_ACTUALIZAR === "si";

/** Lo que necesita el proceso de la web para tener la fecha parada y no salir a la red. */
export function entornoRelojParado(): Record<string, string> {
  const reloj = pathToFileURL(path.join(AQUI, "reloj-fijo.mjs")).href;
  return {
    SETOPS_BUSCAR_VERSIONES: "no",
    SETOPS_TZ: ZONA,
    TZ: ZONA,
    SETOPS_RELOJ_FIJO_MS: String(AHORA_MS),
    NODE_OPTIONS: `${process.env.NODE_OPTIONS ?? ""} --import ${reloj}`.trim(),
  };
}

/**
 * El navegador del archivo `archivo` (su `import.meta.url`), o null sin Chromium.
 * La letra va siempre en escala de grises: el subpíxel depende del entorno y no de la máquina (en
 * Fedora, `10-sub-pixel-rgb-for-kde.conf` lo enciende solo si `XDG_CURRENT_DESKTOP` dice KDE),
 * así que sin esto la misma plataforma daba capturas distintas desde una terminal del
 * escritorio y desde un servicio.
 */
export function navegadorDeCapturas(archivo: string): Promise<Browser | null> {
  return abrirNavegador(archivo, { args: ["--disable-lcd-text"] });
}

/**
 * Dónde se generaron las referencias: el sistema (de /etc/os-release) y la versión mayor de
 * Chromium, o `SETOPS_VISUAL_PLATAFORMA` si se da.
 */
function plataforma(navegador: Browser | null): string {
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

/**
 * Una página en un contexto nuevo: la cookie del tema, la fecha parada y nada que se mueva. Un
 * contexto por captura, no uno por tema y ancho: compartido, lo que dejaba una página (lo
 * visitado hace poco en la barra lateral, las imágenes ya escaladas) cambiaba la siguiente, y
 * una captura salía distinta según se lanzara sola o con toda la batería.
 */
export async function nuevaPagina(navegador: Browser, url: string, tema: Tema, ancho: Ancho): Promise<Page> {
  const movil = ancho === "movil";
  const c: BrowserContext = await navegador.newContext({
    viewport: { width: ANCHOS[ancho], height: ALTO_VENTANA },
    deviceScaleFactor: 1,
    isMobile: movil,
    hasTouch: movil,
    locale: "es-ES",
    timezoneId: ZONA,
    colorScheme: tema === "oscuro" ? "dark" : "light",
    reducedMotion: "reduce",
  });
  await c.addCookies([{ name: "setops_tema", value: tema, url }]);
  await c.clock.setFixedTime(AHORA_MS);
  return c.newPage();
}

/**
 * Abre la página y espera a que no quede nada por pintar: letra, imágenes (también las diferidas).
 * Con `entera`, la ventana se agranda hasta el alto del documento.
 */
export async function abrir(p: Page, url: string, ruta: string, { entera = true } = {}): Promise<void> {
  const r = await p.goto(`${url}${ruta}`, { waitUntil: "load" });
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
  if (entera) await ventanaDeAltoCompleto(p);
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
 * `127.0.0.1:3000`), la versión de la web (pasa a `0.0.0`) y la del firmware de las cajas
 * simuladas, que sale de `firmware/include/config.h` (pasa a `0.0.0-sim`).
 */
async function normalizarTextos(p: Page): Promise<void> {
  await p.evaluate((version) => {
    const cambiar = (t: string) => t.replace(/127\.0\.0\.1:\d+/g, "127.0.0.1:3000").split(version).join("0.0.0").replace(/\b\d+\.\d+\.\d+-sim\b/g, "0.0.0-sim");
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

export const OPCIONES_CAPTURA = { animations: "disabled", caret: "hide", scale: "css" } as const;

/** Intentos de una captura que no coincide con su referencia antes de darla por cambiada. */
const INTENTOS = 3;

const iguales = (a: Imagen, b: Imagen) => comparar(a, b).distintos <= MAXIMO_DISTINTOS;

/**
 * Las referencias de una batería. `capturar` compara (o actualiza) una captura; `podar`, al
 * actualizar la batería entera, borra las referencias suyas (las que dice `propias`) que ya no se
 * capturan.
 */
export function capturador(navegador: Browser | null) {
  const PLATAFORMA = plataforma(navegador);
  const REFERENCIAS = path.join(AQUI, "referencias", PLATAFORMA);
  const RESULTADOS = path.join(AQUI, "resultados");
  /** Las capturas hechas en esta ejecución. */
  const hechas = new Set<string>();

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

  function podar(totalPrevisto: number, propias: (archivo: string) => boolean): void {
    if (!ACTUALIZAR || totalPrevisto === 0 || hechas.size !== totalPrevisto || !existsSync(REFERENCIAS)) return;
    for (const f of readdirSync(REFERENCIAS)) {
      if (f.endsWith(".png") && propias(f) && !hechas.has(f)) rmSync(path.join(REFERENCIAS, f));
    }
  }

  return { capturar, podar };
}
