// Acciones rápidas del móvil de principio a fin, en un navegador de verdad (Chromium de
// Playwright, `playwright-core`) con una ventana de móvil (390 × 844, táctil), contra la web
// compilada y las estaciones simuladas: el «+» de la barra de abajo y su hoja, que no tape los
// campos de Configuración, cada acción hasta su
// confirmación, encender la luz (con sus propias cajas),  «Deshacer», la navegación de abajo con «Más», que todo lo que se toca mida al
// menos 44 px y que sin JavaScript el botón lleve a /rapido. Si no hay Chromium instalado
// (`npx playwright install chromium`), se salta.

import { DatabaseSync } from "node:sqlite";
import { type Browser, type BrowserContext, type Page } from "playwright-core";
import { abrirNavegador } from "./navegador";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { guardarClaveOta } from "../../src/lib/estaciones";
import { crearCultivo } from "../../src/lib/cultivos";
import { crearInsumo } from "../../src/lib/inventario";
import { guardarDuracionDeposito } from "../../src/lib/mantenimiento";
import { crearTarea, crearTareaDeMantenimiento } from "../../src/lib/tareas";
import { arrancarEntorno, type EntornoE2E } from "./entorno";

const navegador: Browser | null = await abrirNavegador(import.meta.url);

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

let e: EntornoE2E;
let contexto: BrowserContext;
let bloqueA = 0;
let caja1 = 0;
let paja = 0;

beforeAll(async () => {
  if (!navegador) return;
  e = await arrancarEntorno([{ nombre: "caja1" }, { nombre: "caja2" }], (db, estaciones) => {
    const ahora = Math.floor(Date.now() / 1000);
    caja1 = estaciones.caja1.id;
    bloqueA = crearCultivo(estaciones.caja1.id, { nombre: "Bloque A", inicio: ahora - 86_400 }, db).id;
    crearCultivo(estaciones.caja2.id, { nombre: "Bloque B", inicio: ahora - 86_400 }, db);
    crearTarea({ tipo: "cultivo", titulo: "Girar los bloques", cultivo_id: bloqueA, vence: ahora - 2 * 86_400 }, "Europe/Madrid", ahora, db);
    crearTarea({ tipo: "cultivo", titulo: "Pulverizar el bloque", cultivo_id: bloqueA, vence: ahora - 86_400, repetir_dias: 2 }, "Europe/Madrid", ahora, db);
    guardarDuracionDeposito(estaciones.caja1.id, 40, db);
    paja = crearInsumo(
      { nombre: "Paja picada", categoria: "sustrato", unidad: "kg", minimo: 4, precio: 0.5 },
      { existenciasIniciales: 1, zona: "Europe/Madrid", ahora_s: ahora },
      db,
    ).id;
  });
  contexto = await navegador.newContext({
    viewport: { width: 390, height: 844 },
    isMobile: true,
    hasTouch: true,
    locale: "es-ES",
  });
});

afterAll(async () => {
  await contexto?.close();
  await navegador?.close();
  await e?.parar();
});

async function abrir(ruta: string, entorno: EntornoE2E = e): Promise<Page> {
  const p = await contexto.newPage();
  await p.goto(`${entorno.url}${ruta}`);
  // Hidratada: antes, el botón «+» todavía es solo un enlace a /rapido y no abre la hoja.
  await p.waitForLoadState("networkidle");
  return p;
}

/** Los elementos visibles que se tocan y miden menos de 44 px de alto o de ancho. */
async function pequenos(p: Page, selector: string): Promise<string[]> {
  return p.$$eval(selector, (els) =>
    els
      .filter((el) => {
        const r = el.getBoundingClientRect();
        return r.width > 0 && r.height > 0 && getComputedStyle(el).visibility !== "hidden";
      })
      .filter((el) => {
        const r = el.getBoundingClientRect();
        return r.height < 44 || r.width < 44;
      })
      .map((el) => `${el.tagName.toLowerCase()} «${(el.textContent ?? "").trim().slice(0, 40)}» ${Math.round(el.getBoundingClientRect().width)}×${Math.round(el.getBoundingClientRect().height)}`),
  );
}

/** Abre la hoja con el «+» y elige una acción. */
async function desdeElBoton(p: Page, accion: string) {
  await p.locator("[data-boton-accion]").click();
  await expect.poll(() => p.locator(`dialog[aria-labelledby="titulo-hoja-acciones"]`).evaluate((d: HTMLDialogElement) => d.open)).toBe(true);
  await p.locator(`dialog[aria-labelledby="titulo-hoja-acciones"] [data-accion="${accion}"]`).click();
  await p.waitForURL(new RegExp(`/rapido\\?accion=${accion}`));
}

describe.skipIf(!navegador)("acciones rápidas en el móvil", () => {
  it("en el panel: navegación de abajo con cinco destinos y el «+» y todo lo que se toca de 44 px", async () => {
    const p = await abrir("/");
    await expect.poll(() => p.locator("[data-boton-accion]").isVisible()).toBe(true);
    // Entero dentro de la navegación de abajo, que mide 56 px y su borde.
    const caja = (await p.locator("[data-boton-accion]").boundingBox())!;
    expect(caja.y).toBeGreaterThanOrEqual(844 - 57);
    expect(caja.y + caja.height).toBeLessThanOrEqual(844);
    expect(await p.locator('nav[aria-label="Principal"] [data-destino]').count()).toBe(5);
    expect(await p.locator('nav[aria-label="Principal"] [data-destino="panel"]').getAttribute("aria-current")).toBe("page");
    // La barra de arriba ya no lleva «Menú»: lo demás está tras «Más».
    expect(await p.getByText("Menú", { exact: true }).count()).toBe(0);
    expect(await pequenos(p, 'nav[aria-label="Principal"] a, nav[aria-label="Principal"] label, [data-boton-accion]')).toEqual([]);
    // El arrastre no va con el dedo: «Trasladar» está a la vista en cada cultivo.
    expect(await p.locator("[data-trasladar]").first().isVisible()).toBe(true);
    await p.close();
  });

  it("las acciones rápidas están a un toque desde Panel, Tareas, Cultivos y Estaciones", async () => {
    for (const ruta of ["/", "/tareas", "/cultivos", "/estaciones"]) {
      const p = await abrir(ruta);
      await p.locator("[data-boton-accion]").click();
      await expect.poll(() => p.locator('dialog[aria-labelledby="titulo-hoja-acciones"] [data-accion="anotar"]').isVisible(), { message: ruta }).toBe(true);
      await p.close();
    }
  });

  it.each([390, 820])("en Configuración, a %i px, ni el «+» ni la barra de abajo tapan un campo o un botón", async (ancho) => {
    const p = await abrir(`/estaciones/${caja1}/configuracion`);
    await p.setViewportSize({ width: ancho, height: 844 });
    // Todo desplegado, y cada campo o botón llevado al borde de abajo de lo que se ve: el sitio
    // en el que lo tapaba el botón flotante.
    const { mirados, tapados } = await p.evaluate(async () => {
      document.querySelectorAll<HTMLDetailsElement>("main details").forEach((d) => (d.open = true));
      const nav = document.querySelector('nav[aria-label="Principal"]')!;
      const mas = document.querySelector("[data-boton-accion]")!;
      const tapados: string[] = [];
      let mirados = 0;
      for (const el of document.querySelectorAll<HTMLElement>("main :is(input, select, textarea, button, summary)")) {
        if (!el.checkVisibility({ visibilityProperty: true })) continue;
        // Los escondidos a la vista (un campo que se toca por su etiqueta) miden 1 px.
        if (el.getBoundingClientRect().width <= 1) continue;
        window.scrollBy({ top: el.getBoundingClientRect().bottom - nav.getBoundingClientRect().top, behavior: "instant" });
        const r = el.getBoundingClientRect();
        const cruza = [mas, nav].some((f) => {
          const b = f.getBoundingClientRect();
          return r.left < b.right && r.right > b.left && r.top < b.bottom - 1 && r.bottom > b.top + 1;
        });
        mirados++;
        if (cruza) tapados.push(`${el.tagName.toLowerCase()} «${el.id || (el.textContent ?? "").trim().slice(0, 40)}»`);
      }
      return { mirados, tapados };
    });
    expect(mirados).toBeGreaterThan(10);
    expect(tapados).toEqual([]);
    await p.close();
  });

  it("«Más» abre la barra entera encima de la página, aunque se haya bajado", async () => {
    const p = await abrir("/");
    await p.mouse.wheel(0, 2000);
    expect(await p.locator('nav[aria-label="Secciones"] a[href="/rendimiento"]').isVisible()).toBe(false);
    await p.locator('nav[aria-label="Principal"] [data-destino="mas"]').click();
    await expect.poll(() => p.locator('nav[aria-label="Secciones"] a[href="/rendimiento"]').isVisible()).toBe(true);
    await p.locator('nav[aria-label="Secciones"] a[href="/rendimiento"]').click();
    await p.waitForURL(/\/rendimiento$/);
    await expect.poll(() => p.locator('nav[aria-label="Secciones"] a[href="/rendimiento"]').isVisible()).toBe(false);
    await p.close();
  });

  it("anotar: con dos cultivos pregunta en cuál, anota en una pantalla, lo confirma y se puede deshacer", async () => {
    const p = await abrir("/");
    await desdeElBoton(p, "anotar");
    expect(await p.getByText("¿En qué cultivo?").isVisible()).toBe(true);
    expect(await pequenos(p, "[data-elegir] a")).toEqual([]);
    await p.locator("[data-elegir] a", { hasText: "Bloque A" }).click();
    await p.waitForURL(/cultivo=\d+/);
    await p.getByText("Incidencia", { exact: true }).click();
    await p.locator("#texto-rapido").fill("Una esquina con moho verde");
    expect(await pequenos(p, "[data-accion-rapida] button, [data-accion-rapida] fieldset label")).toEqual([]);
    await p.getByRole("button", { name: "Anotar", exact: true }).click();
    await expect.poll(() => p.locator("[data-hecho-rapido]").textContent()).toContain("Anotado en Bloque A.");
    await p.locator("[data-deshacer-rapido]").click();
    await expect.poll(() => p.locator("[data-hecho-rapido]").getAttribute("data-hecho-rapido")).toBe("deshecho");
    // El último usado va primero la próxima vez.
    await p.goto(`${e.url}/rapido?accion=anotar`);
    expect(await p.locator("[data-elegir] [data-titulo-opcion]").first().textContent()).toBe("Bloque A");
    await p.close();
  });

  it("medida: la primera dice qué se mide; la siguiente, solo el número, y «Deshacer» la quita", async () => {
    const p = await abrir(`/rapido?accion=medida&cultivo=${bloqueA}`);
    await p.locator('[name="medida"]').selectOption("peso");
    expect(await p.locator('[name="unidad_medida"]').inputValue()).toBe("g");
    await p.locator('[name="unidad_medida"]').fill("kg");
    await p.locator('[name="valor"]').fill("2,4");
    await p.getByRole("button", { name: "Apuntar la medida" }).click();
    await expect.poll(() => p.locator("[data-hecho-rapido]").textContent()).toContain("Medida apuntada en Bloque A.");

    // Desde el cultivo, dos toques y el número.
    await p.goto(`${e.url}/cultivos/${bloqueA}`);
    await p.waitForLoadState("networkidle");
    await desdeElBoton(p, "medida");
    const formulario = p.locator('[data-accion-rapida="medida"]');
    await expect.poll(() => formulario.textContent()).toContain("La última: 2,4 kg");
    expect(await p.locator('[name="unidad_medida"]').isVisible()).toBe(false);
    expect(await pequenos(p, "[data-accion-rapida] button, [data-accion-rapida] input, [data-accion-rapida] summary")).toEqual([]);
    await p.locator('[name="valor"]').fill("2,1");
    await p.getByRole("button", { name: "Apuntar la medida" }).click();
    await expect.poll(() => p.locator("[data-hecho-rapido]").textContent()).toContain("Medida apuntada en Bloque A.");
    const rendimiento = async () => (await e.pedir(`/cultivos/${bloqueA}/rendimiento`)).text();
    expect(await rendimiento()).toContain("2,1 kg");
    await p.locator("[data-deshacer-rapido]").click();
    await expect.poll(() => p.locator("[data-hecho-rapido]").getAttribute("data-hecho-rapido")).toBe("deshecho");
    expect(await rendimiento()).not.toContain("2,1 kg");
    await p.close();
  });

  it("foto: desde la página del cultivo ya está elegido y la guarda en su diario", async () => {
    const p = await abrir(`/cultivos/${bloqueA}?desde=qr`);
    await desdeElBoton(p, "foto");
    expect(p.url()).toContain(`cultivo=${bloqueA}`);
    expect(await p.locator("#fotos-anotacion").getAttribute("capture")).toBe("environment");
    await p.locator("#fotos-anotacion").setInputFiles({ name: "foto.jpg", mimeType: "image/jpeg", buffer: await foto(p) });
    await expect.poll(() => p.locator("[data-estado-fotos]").getAttribute("data-estado-fotos")).toBe("listas");
    await p.getByRole("button", { name: "Guardar la foto" }).click();
    await expect.poll(() => p.locator("[data-hecho-rapido]").textContent()).toContain("Foto guardada en Bloque A.");
    const diario = await (await e.pedir(`/cultivos/${bloqueA}/diario`)).text();
    expect(diario).toMatch(/\/cultivos\/fotos\/\d+/);
    await p.close();
  });

  it("Fotos del cultivo: «Hacer una foto» la guarda en un toque, y «Portada» la pone en su tarjeta del inicio", async () => {
    const p = await abrir(`/cultivos/${bloqueA}/fotos`);
    const campo = p.locator("#foto-rapida");
    expect(await campo.getAttribute("capture")).toBe("environment");
    // El botón es la etiqueta del campo, a la vista y de 44 px o más.
    const boton = p.locator('label[for="foto-rapida"]');
    await expect.poll(() => boton.isVisible()).toBe(true);
    expect(await pequenos(p, 'label[for="foto-rapida"]')).toEqual([]);
    const antes = await p.locator("[data-galeria]").getAttribute("data-galeria").catch(() => "0");
    // Elegir la foto basta: se reduce y se guarda sola, sin otro botón.
    await campo.setInputFiles({ name: "foto.jpg", mimeType: "image/jpeg", buffer: await foto(p) });
    await expect.poll(() => p.locator("[data-estado-foto-rapida]").textContent(), { timeout: 15_000 }).toContain("Anotado en el diario con 1 foto.");
    await expect.poll(() => p.locator("[data-galeria]").getAttribute("data-galeria")).toBe(String(Number(antes ?? 0) + 1));
    // La recién hecha es la portada por ser la más reciente; «Portada» la fija.
    const elegir = p.locator("[data-elegir-portada]").first();
    const fotoId = await elegir.getAttribute("data-elegir-portada");
    await elegir.click();
    await expect.poll(() => p.locator("[data-es-portada]").count()).toBe(1);
    await expect.poll(() => p.locator("figure[data-portada]").getAttribute("data-portada")).toBe("elegida");
    const inicio = await (await e.pedir("/")).text();
    expect(inicio).toMatch(new RegExp(`<img [^>]*src="/cultivos/fotos/${fotoId}\\?tam=miniatura"[^>]*data-portada="${fotoId}"`));
    await p.close();
  });

  it("cosecha: peso y oleada con teclado numérico", async () => {
    const p = await abrir(`/rapido?accion=cosecha&cultivo=${bloqueA}`);
    expect(await p.locator("#peso-rapido").getAttribute("inputmode")).toBe("decimal");
    expect(await p.locator("#oleada-rapido").getAttribute("inputmode")).toBe("numeric");
    await p.locator("#peso-rapido").fill("315,5");
    await p.getByRole("button", { name: "Apuntar la cosecha" }).click();
    await expect.poll(() => p.locator("[data-hecho-rapido]").textContent()).toContain("Cosecha apuntada en Bloque A.");
    const resumen = await (await e.pedir(`/cultivos/${bloqueA}`)).text();
    expect(resumen).toMatch(/315[,.]5\s*g/);
    await p.close();
  });

  it("anotar en un toque desde la tarjeta del cultivo en el panel: cámara, peso y «Anotar», y se puede deshacer", async () => {
    const p = await abrir("/");
    const anotar = p.locator(`[data-anotar-un-toque="${bloqueA}"]`);
    expect(await pequenos(p, `[data-anotar-un-toque="${bloqueA}"]`)).toEqual([]);
    // Primer toque: se abre el modal y, con el dedo, la cámara directamente.
    const camara = p.waitForEvent("filechooser");
    await anotar.click();
    const elegir = await camara;
    expect(await elegir.element().getAttribute("capture")).toBe("environment");
    const dialogo = p.locator(`dialog[data-dialogo-un-toque="${bloqueA}"]`);
    await expect.poll(() => dialogo.evaluate((d: HTMLDialogElement) => d.open)).toBe(true);
    await elegir.setFiles({ name: "foto.jpg", mimeType: "image/jpeg", buffer: await foto(p) });
    await expect.poll(() => dialogo.locator("[data-estado-fotos]").getAttribute("data-estado-fotos")).toBe("listas");
    expect(await dialogo.locator('input[name="peso_g"]').getAttribute("inputmode")).toBe("decimal");
    await dialogo.locator('input[name="peso_g"]').fill("212");
    await dialogo.locator('input[name="texto"]').fill("Racimos de un toque");
    expect(await pequenos(p, `dialog[data-dialogo-un-toque] :is(button, a)`)).toEqual([]);
    // Segundo toque: se guarda, el modal se cierra y la confirmación queda junto al botón.
    await dialogo.locator("[data-enviar-un-toque]").click();
    const hecho = p.locator("[data-hecho-un-toque]");
    await expect.poll(() => hecho.textContent(), { timeout: 15_000 }).toContain("Bloque A: Anotado en el diario con 1 foto.");
    expect(await p.locator("dialog[data-dialogo-un-toque]").count()).toBe(0);
    const id = await hecho.getAttribute("data-hecho-un-toque");
    const diario = await (await e.pedir(`/cultivos/${bloqueA}/diario`)).text();
    const anotacion = new RegExp(`<li[^>]*id="anotacion-${id}"[\\s\\S]*?</li>`).exec(diario)?.[0] ?? "";
    expect(anotacion).toContain('data-tipo="cosecha"');
    expect(anotacion).toContain("Racimos de un toque");
    expect(anotacion).toMatch(/212\s*g/);
    expect(anotacion).toMatch(/\/cultivos\/fotos\/\d+/);
    // «Deshacer» la manda a la papelera (borrado blando).
    await p.locator("[data-deshacer-un-toque]").click();
    await expect.poll(async () => (await (await e.pedir(`/cultivos/${bloqueA}/diario`)).text()).includes(`id="anotacion-${id}"`)).toBe(false);
    await p.close();
  });

  it("anotar en un toque sin nada que anotar lo dice y no guarda", async () => {
    const p = await abrir("/");
    // Sin cámara esta vez: se cierra el selector sin elegir.
    const camara = p.waitForEvent("filechooser");
    await p.locator(`[data-anotar-un-toque="${bloqueA}"]`).click();
    await camara;
    const dialogo = p.locator(`dialog[data-dialogo-un-toque="${bloqueA}"]`);
    await dialogo.locator("[data-enviar-un-toque]").click();
    await expect.poll(() => dialogo.textContent()).toContain("Haz una foto, pon el peso o escribe una línea.");
    await dialogo.locator("[data-cancelar]").click();
    expect(await p.locator("dialog[data-dialogo-un-toque]").count()).toBe(0);
    await p.close();
  });

  it("tarea hecha: la vencida, de un toque, y «Deshacer» del aviso la reabre", async () => {
    const p = await abrir("/");
    await desdeElBoton(p, "tarea");
    const fila = p.locator("[data-tarea-rapida]", { hasText: "Girar los bloques" });
    expect(await fila.getAttribute("data-urgencia")).toBe("vencida");
    expect(await pequenos(p, "[data-tarea-rapida] button")).toEqual([]);
    await fila.getByRole("button", { name: "Marcar hecha: Girar los bloques" }).click();
    await expect.poll(() => p.locator("[data-aviso-temporal]").textContent()).toContain("Hecha: «Girar los bloques».");
    await expect.poll(() => fila.count()).toBe(0);
    await p.locator("[data-aviso-temporal] [data-deshacer]").click();
    await expect.poll(() => p.locator("[data-aviso-temporal]").textContent()).toContain("Reabierta: «Girar los bloques».");
    await expect.poll(() => p.locator("[data-tarea-rapida]", { hasText: "Girar los bloques" }).count()).toBe(1);
    await p.close();
  });

  it("tarea que se repite: «Deshacer» la reabre y quita la siguiente que se había creado", async () => {
    const p = await abrir("/rapido?accion=tarea");
    /** Las tareas pendientes con ese título en /tareas. */
    const pendientes = async () => {
      const t = await contexto.newPage();
      await t.goto(`${e.url}/tareas`);
      const n = await t.locator(`li[data-tarea]:not([data-urgencia="hecha"])`, { hasText: "Pulverizar el bloque" }).count();
      await t.close();
      return n;
    };
    expect(await pendientes()).toBe(1);
    await p.getByRole("button", { name: "Marcar hecha: Pulverizar el bloque" }).click();
    await expect.poll(() => p.locator("[data-aviso-temporal]").textContent()).toContain("Hecha: «Pulverizar el bloque».");
    // La hecha sale de la lista y la siguiente, para dentro de dos días, no es de hoy.
    await expect.poll(() => p.locator("[data-tarea-rapida]", { hasText: "Pulverizar el bloque" }).count()).toBe(0);
    expect(await pendientes()).toBe(1);
    await p.locator("[data-aviso-temporal] [data-deshacer]").click();
    await expect
      .poll(() => p.locator("[data-aviso-temporal]").textContent())
      .toContain("Reabierta: «Pulverizar el bloque». Se ha quitado la siguiente repetición.");
    await expect.poll(() => p.locator("[data-tarea-rapida]", { hasText: "Pulverizar el bloque" }).count()).toBe(1);
    // Queda una sola: la reabierta, vencida como estaba.
    expect(await pendientes()).toBe(1);
    await p.close();
  });

  it("pausar la caja: elige la caja, la pausa y la reanuda", async () => {
    const p = await abrir("/");
    await desdeElBoton(p, "pausa");
    await p.locator("[data-elegir] a", { hasText: "caja1" }).click();
    await p.waitForURL(/estacion=\d+/);
    await p.getByRole("button", { name: "Pausar 10 min" }).click();
    await expect.poll(() => p.locator("[data-pausa] [data-resultado]").textContent(), { timeout: 15_000 }).toContain("en pausa");
    await p.reload();
    await p.getByRole("button", { name: "Reanudar" }).click();
    await expect.poll(() => p.locator("[data-pausa] [data-resultado]").textContent(), { timeout: 15_000 }).toContain("vuelve a regular");
    await p.close();
  });

  it("rellené el depósito: de un toque en la caja que lo tiene apuntado", async () => {
    const p = await abrir(`/estaciones/${caja1}`);
    await desdeElBoton(p, "deposito");
    expect(p.url()).toContain(`estacion=${caja1}`);
    await p.getByRole("button", { name: "Rellené el depósito" }).click();
    await expect.poll(() => p.locator("[data-hecho-rapido]").textContent()).toContain("Apuntado en caja1: rellenar el depósito, hoy.");
    await p.close();
  });

  it("vacié y limpié el depósito: con su relleno de un toque, y sin JavaScript también desde su tarea", async () => {
    const carpeta = process.env.SETOPS_E2E_CAPTURAS;
    const base = new DatabaseSync(e.base);
    const apuntados = () =>
      (base.prepare("SELECT tipo FROM mantenimientos WHERE estacion_id = ? ORDER BY tipo").all(caja1) as { tipo: string }[]).map((m) => m.tipo);
    const vaciar = () => base.prepare("DELETE FROM mantenimientos WHERE estacion_id = ?").run(caja1);
    const sinJs = await navegador!.newContext({ viewport: { width: 390, height: 844 }, javaScriptEnabled: false });
    try {
      vaciar();
      const p = await abrir(`/rapido?accion=deposito&estacion=${caja1}`);
      if (carpeta) await p.screenshot({ path: `${carpeta}/rapido-deposito.png`, fullPage: true });
      await p.getByRole("button", { name: "Vacié y limpié el depósito" }).click();
      await expect.poll(() => p.locator("[data-hecho-rapido]").textContent()).toContain("Apuntado en caja1: vaciar y limpiar el depósito, hoy.");
      expect(apuntados()).toEqual(["limpieza_deposito"]);
      vaciar();
      await p.getByRole("button", { name: "Lo vacié, lo limpié y lo rellené" }).click();
      await expect.poll(() => p.locator("[data-hecho-rapido]").textContent()).toContain("vaciar y limpiar el depósito y rellenarlo, hoy.");
      expect(apuntados()).toEqual(["deposito", "limpieza_deposito"]);
      await p.close();

      vaciar();
      const q = await sinJs.newPage();
      await q.goto(`${e.url}/rapido?accion=deposito&estacion=${caja1}`);
      await q.getByRole("button", { name: "Lo vacié, lo limpié y lo rellené" }).click();
      await expect.poll(apuntados).toEqual(["deposito", "limpieza_deposito"]);

      // Su tarea, en las tres listas que la enseñan.
      for (const ruta of ["/rapido?accion=tarea", "/tareas", "/"]) {
        vaciar();
        const ahora = Math.floor(Date.now() / 1000);
        crearTareaDeMantenimiento(caja1, "limpieza_deposito", "Vaciar y limpiar el depósito", "", "Europe/Madrid", ahora, base);
        // En el móvil, el inicio solo enseña los tres primeros asuntos: ahí, en pantalla ancha.
        await q.setViewportSize(ruta === "/" ? { width: 1280, height: 900 } : { width: 390, height: 844 });
        await q.goto(`${e.url}${ruta}`);
        if (carpeta) await q.screenshot({ path: `${carpeta}/limpieza-tarea-${ruta.replace(/\W+/g, "-")}.png`, fullPage: true });
        await q.locator("[data-con-relleno]:visible").first().click();
        await expect.poll(apuntados, { message: ruta }).toEqual(["deposito", "limpieza_deposito"]);
      }
    } finally {
      await sinJs.close();
      base.close();
    }
  });

  it("sin luces en ninguna caja, «Encender la luz» no sale ni se abre por su dirección", async () => {
    const p = await abrir("/");
    await p.locator("[data-boton-accion]").click();
    await p.locator('dialog [data-accion="pausa"]').waitFor();
    expect(await p.locator('[data-accion="luz"]').count()).toBe(0);
    await p.goto(`${e.url}/rapido?accion=luz`);
    expect(await p.locator("[data-acciones-rapidas]").count()).toBe(1);
    expect(await p.locator('[data-accion="luz"]').count()).toBe(0);
    await p.close();
  });

  it("lista de la compra: se marca con el dedo, se recuerda, y «Comprado» apunta la entrada", async () => {
    const p = await abrir("/");
    await desdeElBoton(p, "compra");
    const fila = p.locator(`[data-compra="${paja}"]`);
    expect(await fila.textContent()).toContain("Paja picada: 3 kg");
    // La casilla y «Comprado», con zona táctil de dedo.
    const casilla = (await fila.locator("[data-marcar-compra]").locator("..").boundingBox())!;
    expect(casilla.height).toBeGreaterThanOrEqual(44);
    expect((await fila.locator("[data-comprado] > summary").boundingBox())!.height).toBeGreaterThanOrEqual(44);
    await fila.getByRole("checkbox").check();
    await expect.poll(() => fila.getAttribute("data-en-carro")).toBe("si");
    expect(await p.locator("[data-en-carro]").first().getAttribute("data-en-carro")).toBe("1");
    // Se recuerda en el dispositivo.
    await p.reload();
    await p.waitForLoadState("networkidle");
    await expect.poll(() => p.locator(`[data-compra="${paja}"]`).getAttribute("data-en-carro")).toBe("si");
    // «Comprado»: cuánto (lo que falta, de partida) y lo pagado.
    await p.getByText("Comprado", { exact: true }).click();
    expect(await fila.locator('input[name="cantidad"]').inputValue()).toBe("3");
    expect(await fila.locator('input[name="cantidad"]').getAttribute("inputmode")).toBe("decimal");
    await fila.locator('input[name="precio"]').fill("2,1");
    await fila.getByRole("button", { name: "Apuntar la compra" }).click();
    await expect.poll(() => p.locator(`[data-compra="${paja}"]`).count()).toBe(0);
    expect(await p.locator("body").textContent()).toContain("Apuntada la compra de Paja picada: quedan 4 kg.");
    const ficha = await (await e.pedir(`/inventario/${paja}`)).text();
    expect(ficha).toContain("Compra (desde la lista de la compra)");
    expect(ficha).toMatch(/coste (<!-- -->)?2,10/);
    await p.close();
  });

  it("con el teclado abierto (un campo con el foco) la navegación de abajo, con su «+», se aparta", async () => {
    const p = await abrir(`/rapido?accion=anotar&cultivo=${bloqueA}`);
    expect(await p.locator('nav[aria-label="Principal"]').isVisible()).toBe(true);
    await p.locator("#texto-rapido").focus();
    expect(await p.locator('nav[aria-label="Principal"]').isVisible()).toBe(false);
    expect(await p.getByRole("button", { name: "Anotar", exact: true }).isVisible()).toBe(true);
    await p.close();
  });

  it("sin JavaScript, el botón es un enlace a /rapido con las mismas acciones", async () => {
    const sinJs = await navegador!.newContext({ viewport: { width: 390, height: 844 }, javaScriptEnabled: false });
    const p = await sinJs.newPage();
    await p.goto(`${e.url}/cultivos/${bloqueA}`);
    await p.locator("[data-boton-accion]").click();
    await p.waitForURL(new RegExp(`/rapido\\?cultivo=${bloqueA}$`));
    expect(await p.locator("[data-acciones-rapidas] [data-accion]").count()).toBe(8);
    await sinJs.close();
  });

  it("sin JavaScript, Fotos sigue: la foto se sube con «Guardar la foto», «Portada» la elige y cada foto enlaza a su original", async () => {
    const conJs = await abrir(`/cultivos/${bloqueA}/fotos`);
    const jpeg = await foto(conJs);
    await conJs.close();
    const sinJs = await navegador!.newContext({ viewport: { width: 390, height: 844 }, javaScriptEnabled: false });
    const p = await sinJs.newPage();
    await p.goto(`${e.url}/cultivos/${bloqueA}/fotos`);
    expect(await p.locator("[data-foto-rapida]").getAttribute("data-foto-rapida")).toBe("sin-js");
    const antes = Number((await p.locator("[data-galeria]").getAttribute("data-galeria").catch(() => null)) ?? 0);
    await p.locator("#foto-rapida").setInputFiles({ name: "sin-js.jpg", mimeType: "image/jpeg", buffer: jpeg });
    await Promise.all([p.waitForLoadState("load"), p.getByRole("button", { name: "Guardar la foto" }).click()]);
    await expect.poll(async () => Number(await p.locator("[data-galeria]").getAttribute("data-galeria"))).toBe(antes + 1);
    // «Portada» de la primera foto: un formulario que recarga la página con ella elegida.
    const primera = p.locator("[data-elegir-portada]").first();
    const id = await primera.getAttribute("data-elegir-portada");
    await Promise.all([p.waitForLoadState("load"), primera.click()]);
    await expect.poll(() => p.locator(`[data-foto="${id}"] [data-es-portada]`).count()).toBe(1);
    expect(await p.locator(`[data-foto="${id}"] [data-abrir-visor]`).getAttribute("href")).toBe(`/cultivos/fotos/${id}`);
    await sinJs.close();
  });
});

const CLAVE = "clave-de-la-caja";
const LUCES = [
  { id: "luz_azul", funcion: "luz", pin: 13, conmutador: "mosfet", pidePwm: true },
  { id: "luz_roja", funcion: "luz", pin: 16, conmutador: "mosfet", pidePwm: true },
  { id: "luz_fria", funcion: "luz", pin: 18, conmutador: "mosfet" },
] as const;

describe.skipIf(!navegador)("encender la luz, en el móvil", () => {
  // Una sola caja con la contraseña recordada, y aparte varias: sin recordar, antigua, sin luces y con una.
  let una: EntornoE2E;
  let varias: EntornoE2E;
  const carpeta = process.env.SETOPS_E2E_CAPTURAS;
  const capturar = async (p: Page, nombre: string) => {
    // Sin la transición de color de los botones a medias.
    if (carpeta) await p.waitForTimeout(500);
    if (carpeta) await p.screenshot({ path: `${carpeta}/rapido-luz-${nombre}.png`, fullPage: true });
  };
  const luces = (entorno: EntornoE2E, caja: string) => entorno.estaciones[caja].sim.estacion.lucesAMano();
  const modos = (entorno: EntornoE2E, caja: string) => Object.values(luces(entorno, caja)).map((l) => l.modo);
  const cabe = (p: Page) => p.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);

  beforeAll(async () => {
    una = await arrancarEntorno([{ nombre: "caja", salidasExtra: [...LUCES], claveOta: CLAVE }], (db, { caja }) => {
      guardarClaveOta(caja.id, CLAVE, db);
      crearCultivo(caja.id, { nombre: "Albahaca", inicio: Math.floor(Date.now() / 1000) - 86_400 }, db);
    });
    varias = await arrancarEntorno([
      { nombre: "nueva", salidasExtra: [...LUCES], claveOta: CLAVE },
      { nombre: "antigua", salidasExtra: [...LUCES], claveOta: CLAVE, sinLucesAMano: true },
      { nombre: "oscura" },
      { nombre: "sencilla", salidasExtra: [LUCES[2]], claveOta: CLAVE },
    ]);
  });
  afterAll(async () => {
    await una?.parar();
    await varias?.parar();
  });

  it("con una caja y la contraseña recordada, todas 15 minutos en dos toques; de ahí, a la foto o de vuelta a su horario", async () => {
    const p = await abrir("/", una);
    await desdeElBoton(p, "luz"); // el «+» y el primer toque
    const f = p.locator('[data-accion-rapida="luz"]');
    expect(await p.locator("[data-foto-con-luz]").count()).toBe(0);
    await capturar(p, "horario");
    await f.getByRole("button", { name: "Todas 15 min" }).click(); // el segundo
    await expect.poll(() => modos(una, "caja")).toEqual(["encendido", "encendido", "encendido"]);
    for (const l of Object.values(luces(una, "caja"))) {
      expect(l.restante_s).toBeGreaterThan(880);
      expect(l.restante_s).toBeLessThanOrEqual(900);
    }
    await expect.poll(() => p.locator("[data-hecho-rapido]").textContent()).toContain("durante 15 min");
    await expect.poll(() => f.locator('[data-luz-rapida="luz_azul"]').textContent()).toMatch(/Luz azul.*Encendida a mano, quedan 15 min/);
    expect(await pequenos(p, "[data-accion-rapida] button, [data-foto-con-luz]")).toEqual([]);
    expect(await cabe(p)).toBeLessThanOrEqual(0);
    await capturar(p, "encendidas");
    await f.getByRole("button", { name: "Volver a su horario" }).click();
    await expect.poll(() => modos(una, "caja")).toEqual(["auto", "auto", "auto"]);
    await expect.poll(() => p.locator("[data-foto-con-luz]").count()).toBe(0);
    // Solo una, por su nombre; y la foto, con la caja ya elegida.
    await f.locator('[data-luz-rapida="luz_roja"]').click();
    await expect.poll(() => modos(una, "caja")).toEqual(["auto", "encendido", "auto"]);
    await p.locator("[data-foto-con-luz]").click();
    await p.waitForURL(/accion=foto/);
    expect(await p.locator("[data-sobre-cultivo]").textContent()).toContain("Albahaca");
    await p.close();
  });

  it("sin la contraseña guardada la pide al pulsar, y repite esa orden", async () => {
    const p = await abrir("/rapido?accion=luz", varias);
    // Se elige entre las que llevan luz.
    expect((await p.locator("[data-elegir] [data-titulo-opcion]").allTextContents()).sort()).toEqual(["antigua", "nueva", "sencilla"]);
    await p.locator("[data-elegir] a", { hasText: "nueva" }).click();
    await p.waitForURL(/estacion=\d+/);
    const f = p.locator('[data-accion-rapida="luz"]');
    await f.locator('[data-luz-rapida="luz_azul"]').click();
    await f.locator('input[name="clave"]').waitFor();
    expect(modos(varias, "nueva")).toEqual(["auto", "auto", "auto"]);
    expect(await f.locator("[data-repetir-orden]").textContent()).toBe("Encender luz azul");
    expect(await pequenos(p, "[data-accion-rapida] button")).toEqual([]);
    await capturar(p, "clave");
    await f.locator('input[name="clave"]').fill(CLAVE);
    await f.locator('input[name="clave"]').press("Enter");
    await expect.poll(() => modos(varias, "nueva")).toEqual(["encendido", "auto", "auto"]);
    await expect.poll(() => p.locator("[data-hecho-rapido]").count()).toBe(1);
    // Sin cultivo en la caja no hay a qué hacerle la foto.
    expect(await p.locator("[data-foto-con-luz]").count()).toBe(0);
    await p.close();
  });

  it("con un firmware antiguo dice cuál hace falta y enlaza a actualizar; una caja sin luces no enciende la de otra", async () => {
    const p = await abrir(`/rapido?accion=luz&estacion=${varias.estaciones.antigua.id}`, varias);
    expect(await p.locator("[data-no-disponible]").textContent()).toContain("firmware 0.46.1");
    expect(await p.locator('[data-accion-rapida="luz"]').count()).toBe(0);
    await capturar(p, "antigua");
    await p.locator("[data-no-disponible] a").click();
    await p.waitForURL(new RegExp(`/estaciones/${varias.estaciones.antigua.id}/.*firmware`));
    await p.goto(`${varias.url}/rapido?accion=luz&estacion=${varias.estaciones.oscura.id}`);
    expect(await p.locator("[data-no-disponible]").textContent()).toBe("Esta caja no lleva ninguna luz.");
    expect(await p.getByText("Otra caja").isVisible()).toBe(true);
    await p.close();
  });

  it("sin JavaScript, con una sola luz: pide la contraseña, la enciende y la devuelve", async () => {
    const sinJs = await navegador!.newContext({ viewport: { width: 390, height: 844 }, javaScriptEnabled: false });
    const p = await sinJs.newPage();
    await p.goto(`${varias.url}/rapido?accion=luz&estacion=${varias.estaciones.sencilla.id}`);
    const f = p.locator('[data-accion-rapida="luz"]');
    await f.getByRole("button", { name: "Encender 15 min" }).click();
    await f.locator('input[name="clave"]').fill(CLAVE);
    await f.locator('input[name="clave"]').press("Enter");
    await expect.poll(() => modos(varias, "sencilla")).toEqual(["encendido"]);
    await expect.poll(() => f.locator("[data-luz-rapida]").textContent()).toMatch(/Encendida a mano, quedan 15 min/);
    if (carpeta) await p.screenshot({ path: `${carpeta}/rapido-luz-sin-js.png`, fullPage: true });
    await f.getByRole("button", { name: "Volver a su horario" }).click();
    await expect.poll(() => modos(varias, "sencilla")).toEqual(["auto"]);
    await sinJs.close();
  });
});
