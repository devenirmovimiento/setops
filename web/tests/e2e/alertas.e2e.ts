// Centro de alertas (/actividad/alertas) de extremo a extremo, en un navegador **sin
// JavaScript**: sus acciones son formularios. Una caja que no responde (así el motor no da
// veredicto de su humedad y la alerta sembrada se queda como está) con una alerta de humedad y
// un aviso de mantenimiento vencido de verdad (la caja lleva 60 días de alta sin limpiarse).
// Se marca vista, se pospone (deja de contar en la insignia y en «Qué toca ahora»), se
// reanuda, y el mantenimiento se convierte en tarea y se apunta, con lo que pasa al historial.
// Al final se calla la regla de humedad en la caja («No avisar más de esto en caja1»): el motor
// resuelve la alerta y «Configuración» de la caja la lista con «Volver a avisar».
// Con contraseña y sin sesión, la página manda a /entrar. Si no hay Chromium instalado
// (`npx playwright install chromium`), el recorrido del navegador se salta.

import { type Browser, type BrowserContext, type Page } from "playwright-core";
import { abrirNavegador } from "./navegador";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { arrancarEntorno, type EntornoE2E } from "./entorno";

const navegador: Browser | null = await abrirNavegador(import.meta.url);

let e: EntornoE2E;
let contexto: BrowserContext | null = null;
let humedad = 0;
let limpieza = 0;

beforeAll(async () => {
  e = await arrancarEntorno([], (db) => {
    const ahora_s = Math.floor(Date.now() / 1000);
    const caja = Number(
      db
        .prepare("INSERT INTO estaciones (mac, nombre, direccion, origen, creada_en) VALUES ('AA:BB:CC:DD:EE:41', 'caja1', '127.0.0.1:1', 'manual', ?)")
        .run(new Date((ahora_s - 60 * 86_400) * 1000).toISOString()).lastInsertRowid,
    );
    const alerta = db.prepare(
      `INSERT INTO alertas (estacion_id, regla, clave, estado, gravedad, titulo, mensaje, desde, activada_en, notificada_en)
       VALUES (?, ?, ?, 'activa', 'aviso', ?, ?, ?, ?, ?)`,
    );
    humedad = Number(
      alerta.run(caja, "humedad", "", "humedad fuera de consigna", "Humedad 70 %, por debajo de 85 %", ahora_s - 3600, ahora_s - 1800, ahora_s - 1800)
        .lastInsertRowid,
    );
    limpieza = Number(
      alerta.run(caja, "mantenimiento", "limpieza", "toca limpiar la caja", "Limpieza de la caja: 60 días desde el alta", ahora_s - 86_400, ahora_s - 86_400, ahora_s - 86_400)
        .lastInsertRowid,
    );
    // El depósito, vaciado y limpiado hace una hora: si no, a los 60 días del alta el motor daría también ese aviso.
    db.prepare("INSERT INTO mantenimientos (estacion_id, tipo, fecha) VALUES (?, 'limpieza_deposito', ?)").run(caja, ahora_s - 3600);
  });
  contexto = (await navegador?.newContext({ viewport: { width: 1280, height: 900 }, locale: "es-ES", javaScriptEnabled: false })) ?? null;
});

afterAll(async () => {
  await contexto?.close();
  await navegador?.close();
  await e?.parar();
});

async function abrir(ruta = "/actividad/alertas"): Promise<Page> {
  const p = await contexto!.newPage();
  await p.goto(`${e.url}${ruta}`);
  return p;
}

const insignia = (p: Page) => p.locator("[data-alertas]");
const tarjeta = (p: Page, id: number) => p.locator(`li[data-alerta="${id}"]`);

describe("centro de alertas", () => {
  it("la página responde, es una pestaña de Actividad y la insignia de la barra lleva a ella", async () => {
    const r = await e.pedir("/actividad/alertas");
    expect(r.status).toBe(200);
    const html = (await r.text()).replaceAll("<!-- -->", "");
    expect(html).toContain('data-alertas-pendientes="2"');
    expect(html).toMatch(/<a[^>]*href="\/actividad\/alertas"[^>]*data-alertas[^>]*>2 alertas activas<\/a>|<a[^>]*data-alertas[^>]*href="\/actividad\/alertas"[^>]*>2 alertas activas<\/a>/);
    expect(html).toContain("2 alertas activas, 2 sin ver");
    // La pestaña del navegador lleva el número de pendientes.
    expect(html).toMatch(/<title>\(2\) [^<]+ · setops<\/title>/);
    // Desde Actividad se llega por su pestaña.
    expect(await (await e.pedir("/actividad")).text()).toContain('href="/actividad/alertas"');
  });

  it.skipIf(!navegador)("sin JavaScript: marcar vista, posponer (deja de contar) y reanudar", { timeout: 60_000 }, async () => {
    const p = await abrir();
    expect(await tarjeta(p, humedad).getAttribute("data-estado")).toBe("activa");
    expect(await insignia(p).innerText()).toBe("2 alertas activas");

    await p.locator(`[data-marcar-vista="${humedad}"]`).click();
    await p.waitForSelector(`li[data-alerta="${humedad}"][data-estado="vista"]`);
    // Vista sigue contando.
    expect(await insignia(p).innerText()).toBe("2 alertas activas");
    expect(await p.locator(`[data-marcar-vista="${humedad}"]`).count()).toBe(0);

    // Posponer una hora: el formulario está plegado tras «Posponer».
    await tarjeta(p, humedad).locator("details[data-posponer] > summary").click();
    await tarjeta(p, humedad).getByRole("button", { name: "1 hora" }).click();
    await p.waitForSelector(`li[data-alerta="${humedad}"][data-estado="pospuesta"]`);
    expect(await p.locator("#pospuestas").getAttribute("data-alertas-pospuestas")).toBe("1");
    expect(await p.locator("#activas").getAttribute("data-alertas-pendientes")).toBe("1");
    expect(await insignia(p).innerText()).toBe("1 alerta activa");
    expect(await p.title()).toMatch(/^\(1\) .* · setops$/);
    expect(await p.locator("[data-avisos-temporales]").innerText()).toMatch(/Pospuesta hasta el /);
    expect(await tarjeta(p, humedad).innerText()).toMatch(/pospuesta hasta el /);

    // Tampoco sale en «Qué toca ahora» del panel, ni en la tarjeta de su caja.
    const inicio = await abrir("/");
    expect(await inicio.locator(`[data-clave$=":alerta:${humedad}"]`).count()).toBe(0);
    expect(await inicio.locator(`[data-clave$=":alerta:${limpieza}"]`).count()).toBe(1);
    await inicio.close();

    await p.locator(`[data-reanudar="${humedad}"]`).click();
    await p.waitForSelector(`li[data-alerta="${humedad}"][data-estado="activa"]`);
    expect(await insignia(p).innerText()).toBe("2 alertas activas");
    expect(await p.title()).toMatch(/^\(2\) /);
    const otraVez = await abrir("/");
    expect(await otraVez.locator(`[data-clave$=":alerta:${humedad}"]`).count()).toBe(1);
    await otraVez.close();
    await p.close();
  });

  it.skipIf(!navegador)("sin JavaScript: posponer hasta un día sin escribirlo no pospone y lo dice", { timeout: 60_000 }, async () => {
    const p = await abrir();
    await tarjeta(p, humedad).locator("details[data-posponer] > summary").click();
    await tarjeta(p, humedad).getByRole("button", { name: "Posponer hasta ese día" }).click();
    await p.waitForSelector("[data-avisos-temporales] :text('No se ha pospuesto')");
    expect(await tarjeta(p, humedad).getAttribute("data-estado")).not.toBe("pospuesta");
    await p.close();
  });

  it.skipIf(!navegador)("sin JavaScript: el aviso de mantenimiento se convierte en tarea y, al apuntarlo, pasa a resueltas con lo que duró", { timeout: 60_000 }, async () => {
    const p = await abrir();
    expect(await tarjeta(p, limpieza).getAttribute("data-regla")).toBe("mantenimiento");
    await p.locator(`[data-crear-tarea="${limpieza}"]`).click();
    await p.waitForSelector(`li[data-alerta="${limpieza}"] [data-tarea-de-alerta]`);
    expect(await p.locator(`[data-crear-tarea="${limpieza}"]`).count()).toBe(0);
    const tareas = await abrir("/tareas");
    expect(await tareas.locator("body").innerText()).toContain("Limpiar la caja");
    await tareas.close();

    await p.locator(`[data-apuntar="${limpieza}"]`).click();
    await p.waitForSelector(`tr[data-alerta="${limpieza}"]`);
    expect(await tarjeta(p, limpieza).count()).toBe(0);
    expect(await p.locator(`tr[data-alerta="${limpieza}"]`).innerText()).toMatch(/Toca limpiar la caja[\s\S]*caja1[\s\S]*24 h/);
    expect(await p.locator("[data-avisos-temporales]").innerText()).toContain("Apuntado en caja1: limpiar la caja, hoy.");
    expect(await insignia(p).innerText()).toBe("1 alerta activa");
    await p.close();
  });
});

describe("callar una regla en una caja", () => {
  it.skipIf(!navegador)("sin JavaScript: «No avisar más de esto en caja1» resuelve la alerta y «Volver a avisar» la devuelve", { timeout: 90_000 }, async () => {
    const p = await abrir();
    // Solo en lo que se puede callar: el aviso de mantenimiento no lo lleva.
    expect(await p.locator(`[data-no-avisar="${limpieza}"]`).count()).toBe(0);
    const callar = p.locator(`[data-no-avisar="${humedad}"]`);
    expect(await callar.locator("summary").innerText()).toBe("No avisar más de esto en caja1…");
    // Confirmación en dos pasos: el botón que envía está plegado.
    expect(await callar.getByRole("button", { name: /Sí, no avisar más/ }).isVisible()).toBe(false);
    await callar.locator("summary").click();
    expect(await callar.innerText()).toContain("caja1 dejará de avisar de «Humedad fuera de consigna»");
    await callar.getByRole("button", { name: /Sí, no avisar más/ }).click();
    await p.waitForSelector("[data-avisos-temporales] :text('caja1 ya no avisa de «Humedad fuera de consigna»')");

    // El motor la resuelve en su siguiente vuelta, aunque la caja no responda.
    await expect
      .poll(async () => (await p.reload(), await p.locator(`tr[data-alerta="${humedad}"]`).count()), { timeout: 40_000, interval: 2000 })
      .toBe(1);
    expect(await tarjeta(p, humedad).count()).toBe(0);
    await p.close();

    const ruta = (await (await e.pedir("/actividad/alertas")).text()).match(/href="(\/estaciones\/\d+)"/)?.[1];
    const caja = await abrir(`${ruta}/configuracion`);
    const seccion = caja.locator("#alertas-caja");
    expect(await seccion.locator("[data-callada]").getAttribute("data-callada")).toBe("humedad");
    expect(await seccion.innerText()).toMatch(/Humedad fuera de consigna[\s\S]*No avisa desde el[\s\S]*Entonces decía: «humedad fuera de consigna: Humedad 70 %/);
    await caja.goto(`${e.url}${ruta}/diagnostico`);
    expect(await caja.locator("[data-calladas]").innerText()).toContain("Esta caja no avisa de: «Humedad fuera de consigna».");
    await caja.locator("[data-calladas] a").click();
    await caja.waitForSelector("#alertas-caja [data-callada]");
    await caja.locator("#alertas-caja").getByRole("button", { name: /Volver a avisar/ }).click();
    await caja.waitForSelector("#alertas-caja [data-sin-calladas]");
    expect(await caja.locator("[data-avisos-temporales]").innerText()).toContain("caja1 vuelve a avisar de «Humedad fuera de consigna»");
    await caja.close();
  });
});

describe("centro de alertas con contraseña", () => {
  let conClave: EntornoE2E;
  beforeAll(async () => {
    conClave = await arrancarEntorno([], undefined, { SETOPS_CLAVE: "una-clave-de-prueba-larga" });
  });
  afterAll(async () => {
    await conClave?.parar();
  });

  it("sin sesión no se ve: manda a /entrar", async () => {
    const r = await conClave.pedir("/actividad/alertas", { redirect: "manual" });
    expect(r.status).toBeGreaterThanOrEqual(300);
    expect(r.status).toBeLessThan(400);
    expect(r.headers.get("location")).toMatch(/\/entrar/);
  });
});
