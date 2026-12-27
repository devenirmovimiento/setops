// La web instalada como aplicación (`npm run test:e2e`, src/lib/aplicacion.ts): la web
// compilada con `next start` y una estación simulada. Sin navegador, el manifiesto, /abrir,
// el service worker y la página sin conexión por HTTP. Con Chromium de Playwright (si está
// instalado; si no, se salta esa parte): en 127.0.0.1, que es un contexto seguro como
// `localhost`, Chromium da la web por instalable (sin errores de instalabilidad) y, sin red,
// enseña la página sin conexión y no la última que vio.

import { type Browser } from "playwright-core";
import { abrirNavegador } from "./navegador";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { ACCESOS_DIRECTOS, COOKIE_AL_ABRIR, RUTA_ABRIR, paginaSinConexion, scriptServiceWorker } from "../../src/lib/aplicacion";
import { arrancarEntorno, type EntornoE2E } from "./entorno";

const navegador: Browser | null = await abrirNavegador(import.meta.url);
let e: EntornoE2E;

beforeAll(async () => {
  e = await arrancarEntorno([{ nombre: "caja-de-prueba" }]);
});

afterAll(async () => {
  await navegador?.close();
  await e?.parar();
});

describe("como aplicación", () => {
  it("el manifiesto abre /abrir y sus accesos directos llegan a una página", async () => {
    const m = (await (await e.pedir("/manifest.webmanifest")).json()) as { start_url: string; shortcuts: { url: string }[] };
    expect(m.start_url).toBe(RUTA_ABRIR);
    expect(m.shortcuts.map((a) => a.url)).toEqual(ACCESOS_DIRECTOS.map((a) => a.url));
    for (const { url } of m.shortcuts) expect((await e.pedir(url)).status, url).toBe(200);
  });

  it("/abrir lleva al panel o, si se eligió, a las acciones rápidas", async () => {
    const panel = await e.pedir(RUTA_ABRIR, { redirect: "manual" });
    expect(panel.status).toBe(307);
    expect(panel.headers.get("location")).toBe("/");
    const rapido = await e.pedir(RUTA_ABRIR, { redirect: "manual", cookie: `${COOKIE_AL_ABRIR}=rapido` });
    expect(rapido.headers.get("location")).toBe("/rapido");
  });

  it("sirve el service worker y la página sin conexión", async () => {
    const sw = await e.pedir("/sw.js");
    expect(sw.status).toBe(200);
    expect(sw.headers.get("content-type")).toMatch(/javascript/);
    expect(await sw.text()).toBe(scriptServiceWorker());
    const pagina = await e.pedir("/sin-conexion");
    expect(pagina.status).toBe(200);
    expect(await pagina.text()).toBe(paginaSinConexion());
    // Los iconos enmascarables existen.
    for (const ruta of ["/icono-mascara-192.png", "/icono-mascara-512.png"]) expect((await e.pedir(ruta)).status, ruta).toBe(200);
  });

  it("Ajustes deja elegir qué abre el icono", async () => {
    const html = await (await e.pedir("/sistema")).text();
    expect(html).toMatch(/<h2>Como aplicación<\/h2>/);
    expect(html).toMatch(/data-al-abrir="panel"[^>]*aria-pressed="true"|aria-pressed="true"[^>]*data-al-abrir="panel"/);
    // 127.0.0.1 es la propia máquina: se puede instalar, así que no avisa.
    expect(html).not.toContain("data-no-instalable");
  });

  it.skipIf(!navegador)("con navegador, Chromium la da por instalable, sin errores en el manifiesto", { timeout: 60_000 }, async () => {
    const contexto = await navegador!.newContext({ locale: "es-ES" });
    const p = await contexto.newPage();
    await p.goto(`${e.url}/`);
    await p.evaluate(() => navigator.serviceWorker.ready);
    const cdp = await contexto.newCDPSession(p);
    const manifiesto = (await cdp.send("Page.getAppManifest")) as { url: string; errors: unknown[] };
    expect(manifiesto.url).toBe(`${e.url}/manifest.webmanifest`);
    expect(manifiesto.errors).toEqual([]);
    const { installabilityErrors } = (await cdp.send("Page.getInstallabilityErrors")) as { installabilityErrors: { errorId: string }[] };
    // `in-incognito` es del contexto aislado de Playwright, no de la web: lo da el Chrome completo
    // (`SETOPS_E2E_CHROMIUM`), no el headless shell que arranca Playwright por defecto.
    expect(installabilityErrors.filter((x) => x.errorId !== "in-incognito")).toEqual([]);
    await contexto.close();
  });

  it.skipIf(!navegador)("con navegador, sin red enseña la página sin conexión, no la última que vio; con red vuelve", { timeout: 60_000 }, async () => {
    const contexto = await navegador!.newContext({ locale: "es-ES" });
    const p = await contexto.newPage();
    await p.goto(`${e.url}/`);
    await p.evaluate(() => navigator.serviceWorker.ready);
    // Ya instalado, el service worker controla la página tras recargar.
    await p.reload();
    expect(await p.evaluate(() => navigator.serviceWorker.controller !== null)).toBe(true);
    expect(await p.content()).toContain("caja-de-prueba");

    await contexto.setOffline(true);
    await p.goto(`${e.url}/`);
    await p.locator("[data-sin-conexion]").waitFor();
    expect(await p.title()).toBe("Sin conexión · setops");
    const texto = await p.locator("body").innerText();
    expect(texto).toContain("No llego a la web de setops");
    expect(texto).not.toContain("caja-de-prueba");
    // Cualquier página, también una que no se había visto.
    await p.goto(`${e.url}/tareas`);
    await p.locator("[data-sin-conexion]").waitFor();
    expect(p.url()).toBe(`${e.url}/tareas`);

    // Con red otra vez, «Volver a intentarlo» carga la página de verdad.
    await contexto.setOffline(false);
    await p.getByRole("link", { name: "Volver a intentarlo" }).click();
    await p.waitForURL(`${e.url}/tareas`);
    await expect.poll(() => p.locator("[data-sin-conexion]").count()).toBe(0);
    expect(await p.locator("h1").first().textContent()).toBeTruthy();

    // La caché del service worker solo tiene la página sin conexión.
    const guardado = await p.evaluate(async () => {
      const urls: string[] = [];
      for (const nombre of await caches.keys()) {
        for (const r of await (await caches.open(nombre)).keys()) urls.push(new URL(r.url).pathname);
      }
      return urls;
    });
    expect(guardado).toEqual(["/sin-conexion"]);
    await contexto.close();
  });
});
