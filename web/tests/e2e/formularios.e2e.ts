// Los formularios no pierden lo escrito cuando el servidor rechaza algo
// (src/app/componentes/usar-accion-formulario.ts), en un navegador de verdad (Chromium de
// Playwright) contra la web compilada: una cosecha con el peso «abc» deja el comentario, la
// fecha y la foto donde estaban, con el error a la vista, y tras corregirlo el formulario se
// vacía; lo mismo al dar de alta un cultivo, una tarea y un insumo, y al probar una regla. Sin
// JavaScript se sigue pudiendo enviar, también «Cambiar la composición» con sus salidas
// plegadas; y un error del servidor en una salida plegada la abre y le da el foco. Si no hay Chromium instalado
// (`npx playwright install chromium`), se salta.

import { type Browser, type BrowserContext, type Locator, type Page } from "playwright-core";
import { abrirNavegador } from "./navegador";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { crearCultivo } from "../../src/lib/cultivos";
import { arrancarEntorno, type EntornoE2E } from "./entorno";

const navegador: Browser | null = await abrirNavegador(import.meta.url);

let e: EntornoE2E;
let contexto: BrowserContext;
let bloqueA = 0;
let caja1 = 0;

beforeAll(async () => {
  if (!navegador) return;
  e = await arrancarEntorno([{ nombre: "caja1" }, { nombre: "caja2" }], (db, estaciones) => {
    const ahora = Math.floor(Date.now() / 1000);
    caja1 = estaciones.caja1.id;
    bloqueA = crearCultivo(estaciones.caja1.id, { nombre: "Bloque A", inicio: ahora - 86_400 }, db).id;
  });
  contexto = await navegador.newContext({ viewport: { width: 1280, height: 900 }, locale: "es-ES" });
});

afterAll(async () => {
  await contexto?.close();
  await navegador?.close();
  await e?.parar();
});

async function abrir(ruta: string, en: BrowserContext = contexto): Promise<Page> {
  const p = await en.newPage();
  await p.goto(`${e.url}${ruta}`);
  // Hidratada: antes, el formulario se enviaría como sin JavaScript.
  await p.waitForLoadState("networkidle");
  return p;
}

/** El formulario, a la vista: si está dentro de un plegable cerrado, lo abre. */
async function formulario(p: Page, selector: string): Promise<Locator> {
  const f = p.locator(selector).first();
  await f.evaluate((el) => {
    for (let d = el.closest("details"); d; d = d.parentElement?.closest("details") ?? null) d.open = true;
  });
  return f;
}

const mensaje = (f: Locator, resultado: "bien" | "mal") => f.locator(`[data-resultado="${resultado}"]`);

/** Lo que «hace» la cámara en la prueba: un JPEG de 64 × 48 dibujado por el propio navegador. */
async function foto(p: Page): Promise<Buffer> {
  const base64 = await p.evaluate(() => {
    const lienzo = document.createElement("canvas");
    lienzo.width = 64;
    lienzo.height = 48;
    const d = lienzo.getContext("2d")!;
    d.fillStyle = "#8a7a5a";
    d.fillRect(0, 0, 64, 48);
    return lienzo.toDataURL("image/jpeg", 0.9).split(",")[1];
  });
  return Buffer.from(base64, "base64");
}

const archivos = (campo: Locator) => campo.evaluate((el: HTMLInputElement) => el.files?.length ?? 0);

describe.skipIf(!navegador)("los formularios no pierden lo escrito cuando el servidor rechaza algo", () => {
  it("una cosecha con el peso «abc» deja el comentario, la fecha y la foto; al corregirlo, el formulario se vacía", { timeout: 60_000 }, async () => {
    const p = await abrir(`/cultivos/${bloqueA}?panel=anotar`);
    const f = await formulario(p, 'form[data-formulario="anotacion"]');
    await f.getByRole("radio", { name: "Cosecha" }).check();
    await f.locator("#peso-anotacion").fill("abc");
    await f.locator("#texto-anotacion").fill("Racimos grandes, algo secos");
    await f.locator("#ts-anotacion").fill("2026-06-01T10:30");
    await f.locator("#fotos-anotacion").setInputFiles({ name: "foto.jpg", mimeType: "image/jpeg", buffer: await foto(p) });
    await expect.poll(() => f.locator("[data-estado-fotos]").getAttribute("data-estado-fotos")).toBe("listas");
    await f.getByRole("button", { name: "Anotar la cosecha" }).click();

    // El error, a la vista, y todo lo escrito donde estaba.
    await expect.poll(() => mensaje(f, "mal").textContent()).toContain("El peso tiene que ser un número de gramos.");
    expect(await f.getByRole("radio", { name: "Cosecha" }).isChecked()).toBe(true);
    expect(await f.locator("#peso-anotacion").inputValue()).toBe("abc");
    expect(await f.locator("#texto-anotacion").inputValue()).toBe("Racimos grandes, algo secos");
    expect(await f.locator("#ts-anotacion").inputValue()).toBe("2026-06-01T10:30");
    expect(await archivos(f.locator("#fotos-anotacion"))).toBe(1);
    expect(await f.locator("[data-estado-fotos]").getAttribute("data-estado-fotos")).toBe("listas");

    // Corregido el peso, se anota con su foto y el formulario vuelve vacío, en «Nota».
    await f.locator("#peso-anotacion").fill("350");
    await f.getByRole("button", { name: "Anotar la cosecha" }).click();
    await expect.poll(() => mensaje(f, "bien").count()).toBe(1);
    expect(await f.getByRole("radio", { name: "Nota" }).isChecked()).toBe(true);
    expect(await f.locator("#peso-anotacion").count()).toBe(0);
    expect(await f.locator("#texto-anotacion").inputValue()).toBe("");
    expect(await f.locator("#ts-anotacion").inputValue()).toBe("");
    expect(await archivos(f.locator("#fotos-anotacion"))).toBe(0);
    expect(await f.locator("[data-estado-fotos]").getAttribute("data-estado-fotos")).toBe("vacio");
    const diario = await (await e.pedir(`/cultivos/${bloqueA}/diario`)).text();
    expect(diario).toContain("Racimos grandes, algo secos");
    expect(diario).toMatch(/\/cultivos\/fotos\/\d+/);
    await p.close();
  });

  it("el alta de un cultivo con el peso del sustrato mal deja el nombre, la especie y las notas", async () => {
    const p = await abrir("/cultivos?panel=nuevo");
    const f = await formulario(p, "form.formulario-cultivo:has(#nombre-alta)");
    await f.locator("#estacion-alta").selectOption({ label: "caja2" });
    await f.locator("#nombre-alta").fill("Melena, lote 2");
    await f.locator("#especie-alta").fill("Hericium erinaceus");
    await f.locator("#sustrato-alta").fill("Serrín de haya");
    await f.locator("#sustrato_g-alta").fill("abc");
    await f.locator("#notas-alta").fill("Bolsas con filtro");
    await f.getByRole("button", { name: "Empezar el cultivo" }).click();
    await expect.poll(() => mensaje(f, "mal").textContent()).toContain("El peso del sustrato tiene que ser un número de gramos.");
    expect(await f.locator("#estacion-alta").evaluate((el: HTMLSelectElement) => el.selectedOptions[0]?.textContent)).toBe("caja2");
    expect(await f.locator("#nombre-alta").inputValue()).toBe("Melena, lote 2");
    expect(await f.locator("#especie-alta").inputValue()).toBe("Hericium erinaceus");
    expect(await f.locator("#sustrato-alta").inputValue()).toBe("Serrín de haya");
    expect(await f.locator("#sustrato_g-alta").inputValue()).toBe("abc");
    expect(await f.locator("#notas-alta").inputValue()).toBe("Bolsas con filtro");
    await p.close();
  });

  it("una tarea que el servidor rechaza deja el título, la fecha y el detalle; apuntada, el formulario se vacía", async () => {
    const p = await abrir("/tareas");
    const f = await formulario(p, 'form[data-formulario="tarea"]');
    const titulo = f.locator('input[name="titulo"]');
    await titulo.fill("Regar los bloques");
    await f.locator('input[name="vence"]').fill("2027-01-15");
    await f.getByRole("checkbox", { name: "Se repite" }).check();
    await f.locator('input[name="repetir_dias"]').fill("abc");
    await formulario(p, 'form[data-formulario="tarea"] textarea[name="detalle"]');
    await f.locator('textarea[name="detalle"]').fill("Con el pulverizador azul");
    await f.getByRole("button", { name: "Apuntar la tarea" }).click();
    await expect.poll(() => mensaje(f, "mal").textContent()).toContain("Se puede repetir cada 1 a 365 días.");
    expect(await titulo.inputValue()).toBe("Regar los bloques");
    expect(await f.locator('input[name="vence"]').inputValue()).toBe("2027-01-15");
    expect(await f.locator('input[name="repetir_dias"]').inputValue()).toBe("abc");
    expect(await f.locator('textarea[name="detalle"]').inputValue()).toBe("Con el pulverizador azul");

    await f.locator('input[name="repetir_dias"]').fill("7");
    await f.getByRole("button", { name: "Apuntar la tarea" }).click();
    await expect.poll(() => mensaje(f, "bien").count()).toBe(1);
    expect(await titulo.inputValue()).toBe("");
    expect(await f.locator('textarea[name="detalle"]').inputValue()).toBe("");
    expect(await f.getByRole("checkbox", { name: "Se repite" }).isChecked()).toBe(false);
    expect(await (await e.pedir("/tareas")).text()).toContain("Regar los bloques");
    await p.close();
  });

  it("un insumo con el mínimo mal deja el nombre, las existencias y las notas", async () => {
    const p = await abrir("/inventario");
    const f = await formulario(p, 'form[data-formulario="insumo"]');
    await f.locator("#insumo-nombre-alta").fill("Paja picada");
    await f.locator("#insumo-categoria-alta").selectOption("sustrato");
    await f.locator("#insumo-unidad-alta").selectOption("kg");
    await f.locator("#insumo-existencias-alta").fill("12");
    await f.locator("#insumo-minimo-alta").fill("abc");
    await f.locator("#insumo-notas-alta").fill("Saco de 20 kg");
    await f.getByRole("button", { name: "Dar de alta" }).click();
    await expect.poll(() => mensaje(f, "mal").textContent()).toContain("El mínimo tiene que ser un número de 0 en adelante.");
    expect(await f.locator("#insumo-nombre-alta").inputValue()).toBe("Paja picada");
    expect(await f.locator("#insumo-unidad-alta").inputValue()).toBe("kg");
    expect(await f.locator("#insumo-existencias-alta").inputValue()).toBe("12");
    expect(await f.locator("#insumo-minimo-alta").inputValue()).toBe("abc");
    expect(await f.locator("#insumo-notas-alta").inputValue()).toBe("Saco de 20 kg");
    await p.close();
  });

  it("«Probar con los últimos 7 días» de una regla no vacía lo que se lleva escrito", async () => {
    const p = await abrir("/reglas/nueva");
    const f = await formulario(p, 'form[data-formulario="regla"]');
    await f.locator("#regla-nombre").fill("CO₂ alto en la caja 1");
    await f.locator("#regla-espera").fill("45");
    await f.getByRole("button", { name: "Probar con los últimos 7 días" }).click();
    await expect.poll(() => f.locator("[data-resultado]").count()).toBeGreaterThan(0);
    expect(await f.locator("#regla-nombre").inputValue()).toBe("CO₂ alto en la caja 1");
    expect(await f.locator("#regla-espera").inputValue()).toBe("45");
    await p.close();
  });

  it("sin JavaScript se sigue pudiendo anotar", async () => {
    const sinJs = await navegador!.newContext({ javaScriptEnabled: false, locale: "es-ES" });
    const p = await sinJs.newPage();
    await p.goto(`${e.url}/cultivos/${bloqueA}?panel=anotar`);
    const f = p.locator('form[data-formulario="anotacion"]').first();
    await f.locator("#texto-anotacion").fill("Anotada sin JavaScript");
    await f.getByRole("button", { name: "Anotar la nota" }).click();
    await p.waitForLoadState("load");
    await expect.poll(async () => (await (await e.pedir(`/cultivos/${bloqueA}/diario`)).text()).includes("Anotada sin JavaScript")).toBe(true);
    await sinJs.close();
  });

  it("«Cambiar la composición» sin JavaScript manda también lo de las salidas plegadas", { timeout: 60_000 }, async () => {
    const sinJs = await navegador!.newContext({ javaScriptEnabled: false, locale: "es-ES" });
    const p = await sinJs.newPage();
    await p.goto(`${e.url}/estaciones/${caja1}/composicion`);
    const f = await formulario(p, "form[data-composicion]");
    // Una pieza de la carga (no toca la placa ni pide contraseña) y, después, todas plegadas.
    const atomizador = f.locator('[data-salida-composicion="atomizador_a"]');
    if (!(await atomizador.evaluate((d: HTMLDetailsElement) => d.open))) await atomizador.locator(":scope > summary").click();
    await f.locator("#composicion-carga-atomizador_a").selectOption("atomizador");
    const abiertas = f.locator("[data-salida-composicion][open] > summary");
    for (let n = await abiertas.count(); n > 0; n = await abiertas.count()) await abiertas.first().click();
    expect(await f.locator("[data-salida-composicion][open]").count()).toBe(0);
    await f.getByRole("button", { name: "Guardar y reiniciar la estación" }).click();
    await p.waitForLoadState("load");
    // Si faltara lo de las plegadas (qué conmuta cada una), la acción diría que falta declararlo.
    const bien = p.locator('form[data-composicion] [data-resultado="bien"]');
    expect(await bien.count()).toBe(1);
    expect(await bien.textContent()).toContain("Atomizador ultrasónico");
    await sinJs.close();
  });

  it("un error del servidor en una salida plegada la abre y le da el foco", { timeout: 60_000 }, async () => {
    const p = await abrir(`/estaciones/${caja1}/composicion`);
    const f = await formulario(p, "form[data-composicion]");
    const ventilador = f.locator('[data-salida-composicion="ventilador"]');
    if (!(await ventilador.evaluate((d: HTMLDetailsElement) => d.open))) await ventilador.locator(":scope > summary").click();
    await f.locator("#composicion-carga-ventilador").selectOption("ventilador-usb");
    await ventilador.locator(":scope > summary").click();
    expect(await ventilador.evaluate((d: HTMLDetailsElement) => d.open)).toBe(false);
    // Un GPIO ya ocupado que la página no sabe (como si otro lo hubiera cambiado mientras):
    // solo lo rechaza el servidor, con el error en `salidas.ventilador.pin`.
    await f.locator("#composicion-pin-ventilador").evaluate((s: HTMLSelectElement) => {
      const o = document.createElement("option");
      o.value = "25";
      o.textContent = "GPIO 25";
      s.append(o);
      s.value = "25";
    });
    await f.locator("[data-barra-aplicar] button[type=submit]").click();
    await expect.poll(() => mensaje(f, "mal").count()).toBe(1);
    expect(await mensaje(f, "mal").textContent()).toContain("GPIO 25");
    await expect.poll(() => ventilador.evaluate((d: HTMLDetailsElement) => d.open)).toBe(true);
    await expect.poll(() => p.evaluate(() => document.activeElement?.id)).toBe("composicion-pin-ventilador");
    await p.close();
  });

  it("las consignas sin JavaScript se aplican con «Aplicar a la estación» como antes", { timeout: 60_000 }, async () => {
    const sinJs = await navegador!.newContext({ javaScriptEnabled: false, locale: "es-ES" });
    const p = await sinJs.newPage();
    await p.goto(`${e.url}/estaciones/${caja1}/configuracion`);
    const f = await formulario(p, 'form[data-formulario="aplicar"]');
    const boton = f.getByRole("button", { name: "Aplicar a la estación" });
    // Sin JavaScript no se desactiva: la estación valida lo que llega.
    expect(await boton.isDisabled()).toBe(false);
    await boton.click();
    await p.waitForLoadState("load");
    expect(await p.locator('form[data-formulario="aplicar"] [data-resultado]').count()).toBeGreaterThan(0);
    await sinJs.close();
  });
});

describe.skipIf(!navegador)("las casillas de los formularios de la caja tras aplicar", () => {
  it("una casilla marcada sigue marcada y no se deshace al aplicar otra cosa después", { timeout: 60_000 }, async () => {
    const p = await abrir(`/estaciones/${caja1}/configuracion`);
    const f = p.locator("form").filter({ has: p.locator("#ajuste-altitud") });
    const casilla = f.locator('[name="deposito_sensor"]');
    expect(await casilla.isChecked()).toBe(false);
    await casilla.check();
    await f.getByRole("button", { name: "Aplicar a la estación" }).click();
    await mensaje(f, "bien").waitFor();
    expect(await casilla.isChecked()).toBe(true);
    await f.locator("#ajuste-altitud").fill("650");
    await f.getByRole("button", { name: "Aplicar a la estación" }).click();
    await expect.poll(() => e.estaciones.caja1.sim.estacion.ajustes.altitud_m, { timeout: 10_000 }).toBe(650);
    expect(e.estaciones.caja1.sim.estacion.ajustes.deposito_sensor).toBe(true);
    await p.close();
  });
});

describe.skipIf(!navegador)("la barra de «Aplicar a la estación» (barra-aplicar.tsx)", () => {
  it("a 390 px, con un cambio en las consignas queda a la vista sin desplazarse y sin tapar la navegación de abajo; al deshacer, vuelve a su sitio", { timeout: 60_000 }, async () => {
    const movil = await navegador!.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, locale: "es-ES" });
    const p = await abrir(`/estaciones/${caja1}/configuracion`, movil);
    const f = await formulario(p, 'form[data-formulario="aplicar"]');
    const barra = f.locator("[data-barra-aplicar]");
    const aplicar = barra.getByRole("button", { name: "Aplicar a la estación" });
    // Hidratada y sin cambios: el botón principal, desactivado; la barra, en su sitio.
    expect(await aplicar.isDisabled()).toBe(true);
    expect(await barra.getAttribute("role")).toBe("group");
    expect(await barra.getAttribute("aria-label")).toBeTruthy();
    expect(await barra.evaluate((el) => getComputedStyle(el).position)).toBe("static");

    // El primer campo arriba de la pantalla: el final del formulario queda varias pantallas abajo.
    const campo = f.locator('input[inputmode="decimal"]').first();
    await campo.evaluate((el) => el.scrollIntoView({ block: "start" }));
    const antes = Number((await campo.inputValue()).replace(",", "."));
    await campo.fill(String(antes - 1));
    // Sin el teclado en pantalla (el foco fuera del campo), la navegación de abajo vuelve, con un
    // pequeño retraso (toque-borde-abajo.e2e.ts).
    await p.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
    await expect.poll(() => p.locator('nav[aria-label="Principal"]').isVisible()).toBe(true);
    const desplazado = await p.evaluate(() => window.scrollY);

    await expect.poll(() => barra.getAttribute("data-pendiente")).not.toBeNull();
    expect(await barra.locator('[role="status"]').textContent()).toContain("Un cambio sin aplicar.");
    expect(await aplicar.isDisabled()).toBe(false);
    const nav = (await p.locator('nav[aria-label="Principal"]').boundingBox())!;
    expect(nav).not.toBeNull();
    const caja = (await barra.boundingBox())!;
    // A la vista sin desplazarse…
    expect(await p.evaluate(() => window.scrollY)).toBe(desplazado);
    expect(caja.y).toBeGreaterThanOrEqual(0);
    expect(caja.y + caja.height).toBeLessThanOrEqual(844);
    // …y encima de la navegación de abajo, sin taparla.
    expect(caja.y + caja.height).toBeLessThanOrEqual(nav.y + 1);
    expect(await aplicar.isVisible()).toBe(true);
    // El «+» va dentro de esa navegación: sigue a la vista y tampoco tapa la barra de aplicar.
    const mas = (await p.locator("[data-boton-accion]").boundingBox())!;
    expect(caja.y + caja.height).toBeLessThanOrEqual(mas.y + 1);

    await barra.getByRole("button", { name: "Deshacer cambios" }).click();
    await expect.poll(() => barra.getAttribute("data-pendiente")).toBeNull();
    expect(await barra.evaluate((el) => getComputedStyle(el).position)).toBe("static");
    expect(Number((await campo.inputValue()).replace(",", "."))).toBe(antes);
    // Vuelve al final del formulario: con el primer campo arriba, fuera de la pantalla.
    const despues = (await barra.boundingBox())!;
    expect(despues.y).toBeGreaterThan(844);
    expect(await barra.locator('[role="status"]').textContent()).toContain("Lo que tiene la estación.");
    await movil.close();
  });
});
