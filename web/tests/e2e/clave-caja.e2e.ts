// «Contraseña de la caja» en «Configuración» de una estación, en un navegador de verdad contra
// la web compilada y el simulador (`PUT /api/clave`, capacidad `cambiar_clave`): cambiarla con
// la que guarda la web, el error de la caja en su campo, quitarla tras confirmar en el modal,
// todo otra vez sin JavaScript, y lo que se dice con un firmware anterior
// (`--sin-cambiar-clave`) o sin contraseña en la caja. La contraseña no sale nunca en el HTML.
// Si no hay Chromium instalado, se salta.

import { DatabaseSync } from "node:sqlite";
import { type Browser, type BrowserContext, type Page } from "playwright-core";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { abrirNavegador } from "./navegador";
import { arrancarEntorno, type EntornoE2E } from "./entorno";

const navegador: Browser | null = await abrirNavegador(import.meta.url);

const CLAVE = "clave-de-la-caja-e2e";
const NUEVA = "otra-clave-9876-e2e";
const MALA = "no-es-esta-clave-e2e";

let e: EntornoE2E;
let contexto: BrowserContext;

beforeAll(async () => {
  if (!navegador) return;
  e = await arrancarEntorno(
    [
      { nombre: "nueva", conRafagasCaja: true, claveOta: CLAVE },
      { nombre: "sinjs", conRafagasCaja: true, claveOta: CLAVE, tokenEnEscrituras: true },
      { nombre: "vieja", conRafagasCaja: true, sinCambiarClave: true, claveOta: CLAVE },
      { nombre: "abierta", conRafagasCaja: true },
    ],
    (db, estaciones) => {
      // La web guarda la de «nueva» y la actualiza sola; de «sinjs» no guarda nada.
      db.prepare("UPDATE estaciones SET clave_ota = ?, ota_auto = 1 WHERE id = ?").run(CLAVE, estaciones.nueva.id);
    },
  );
  contexto = await navegador.newContext({ viewport: { width: 1280, height: 900 }, locale: "es-ES" });
});

afterAll(async () => {
  await contexto?.close();
  await navegador?.close();
  await e?.parar();
});

const configuracion = (nombre: string) => `/estaciones/${e.estaciones[nombre].id}/configuracion`;
const sim = (nombre: string) => e.estaciones[nombre].sim.estacion;

/** Lo que la web guarda de la estación, leído de su base. */
function guardado(nombre: string): { clave_ota: string | null; token: string | null; ota_auto: number; auth: string } {
  const db = new DatabaseSync(e.base, { readOnly: true });
  try {
    return db.prepare("SELECT clave_ota, token, ota_auto, auth FROM estaciones WHERE id = ?").get(e.estaciones[nombre].id) as never;
  } finally {
    db.close();
  }
}

async function abrir(ruta: string, en: BrowserContext = contexto): Promise<Page> {
  const p = await en.newPage();
  await p.goto(`${e.url}${ruta}`);
  await p.waitForLoadState("networkidle");
  return p;
}

const seccion = (p: Page) => p.locator("section#clave");
const cambiar = (p: Page) => seccion(p).locator('form[data-formulario="cambiar-clave"]');

async function sinContrasenas(p: Page): Promise<void> {
  const html = await p.content();
  for (const secreto of [CLAVE, NUEVA, MALA]) expect(html).not.toContain(secreto);
}

describe.skipIf(!navegador)("la contraseña de la caja en la web", () => {
  it("dice si la tiene, el error de la caja sale en su campo y, con la guardada, la cambia y la web guarda la nueva", { timeout: 90_000 }, async () => {
    const p = await abrir(configuracion("nueva"));
    expect(await seccion(p).locator("[data-clave-caja]").getAttribute("data-clave-caja")).toBe("si");
    expect(await seccion(p).locator("[data-clave-caja]").getAttribute("data-protege-cambios")).toBe("no");
    expect(await seccion(p).locator("h2").first().textContent()).toBe("Contraseña de la caja");
    expect(await p.locator('[data-indice-lateral] a[data-indice="clave"]').count()).toBe(1);
    const f = cambiar(p);
    expect(await f.getAttribute("data-guardada")).toBe("si");
    expect(await f.locator("#clave-actual").inputValue()).toBe("");
    expect(await f.locator("#clave-actual").getAttribute("autocomplete")).toBe("off");
    expect(await f.locator("#clave-nueva").getAttribute("autocomplete")).toBe("new-password");
    await sinContrasenas(p);

    // Con otra escrita que no es: la caja la rechaza y se dice en el campo de la actual.
    await f.locator("#clave-actual").fill(MALA);
    await f.locator("#clave-nueva").fill(NUEVA);
    await f.locator("#clave-repetir").fill(NUEVA);
    await f.getByRole("button", { name: "Cambiar la contraseña" }).click();
    await expect.poll(() => p.locator("#clave-actual-error").count(), { timeout: 10_000 }).toBe(1);
    expect(await p.locator("#clave-actual-error").textContent()).toContain("No es la contraseña actual de la caja");
    expect(await f.locator('[data-resultado="mal"]').count()).toBe(1);
    expect(sim("nueva").claveOta).toBe(CLAVE);
    // Lo escrito no se pierde (ni se pinta en el HTML: son valores del campo).
    expect(await f.locator("#clave-nueva").inputValue()).toBe(NUEVA);

    // La nueva mal repetida, sin gastar un intento en la caja.
    await f.locator("#clave-actual").fill("");
    await f.locator("#clave-repetir").fill(`${NUEVA}x`);
    await f.getByRole("button", { name: "Cambiar la contraseña" }).click();
    await expect.poll(() => p.locator("#clave-repetir-error").count(), { timeout: 10_000 }).toBe(1);
    expect(sim("nueva").claveOta).toBe(CLAVE);

    // Con la actual vacía se usa la que guarda la web.
    await f.locator("#clave-repetir").fill(NUEVA);
    await f.getByRole("button", { name: "Cambiar la contraseña" }).click();
    await expect.poll(() => f.locator('[data-resultado="bien"]').count(), { timeout: 10_000 }).toBe(1);
    expect(sim("nueva").claveOta).toBe(NUEVA);
    expect(guardado("nueva")).toMatchObject({ clave_ota: NUEVA, ota_auto: 1 });
    await sinContrasenas(p);
    await p.close();

    // «Actualizar sola» sigue como estaba: la web tiene la contraseña con la que la caja la dejará actualizar.
    const mantenimiento = await abrir(`/estaciones/${e.estaciones.nueva.id}/mantenimiento`);
    expect(await mantenimiento.locator("section#firmware").textContent()).toContain("Actualizaciones automáticas: sí");
    await mantenimiento.close();
  });

  it("quitarla pregunta en el modal, y al confirmar la web olvida la guardada y apaga «Actualizar sola»", { timeout: 90_000 }, async () => {
    sim("nueva").cambiarManual({ ventilador: "encendido" });
    const p = await abrir(configuracion("nueva"));
    await seccion(p).locator("[data-boton-confirmar] > summary").click();
    const dialogo = p.locator("dialog[data-dialogo-confirmar]");
    await expect.poll(() => dialogo.count(), { timeout: 10_000 }).toBe(1);
    const texto = (await dialogo.textContent()) ?? "";
    for (const frase of ["actualización por WiFi", "Actualizar sola", "prueba de salidas", "modo manual", "BOOT"]) expect(texto, frase).toContain(frase);
    // Con la guardada no hay nada que escribir. Cancelar no quita nada.
    expect(await dialogo.locator('input[type="password"]').count()).toBe(0);
    await dialogo.locator("[data-cancelar]").click();
    await expect.poll(() => dialogo.count()).toBe(0);
    expect(sim("nueva").claveOta).toBe(NUEVA);

    await seccion(p).locator("[data-boton-confirmar] > summary").click();
    await p.locator("dialog[data-dialogo-confirmar] [data-confirmar]").click();
    await expect.poll(() => sim("nueva").claveOta, { timeout: 10_000 }).toBeNull();
    await expect.poll(() => seccion(p).locator("[data-sin-clave]").count(), { timeout: 10_000 }).toBe(1);
    expect(await seccion(p).locator("[data-clave-caja]").getAttribute("data-clave-caja")).toBe("no");
    expect(await seccion(p).locator("form").count()).toBe(0);
    expect(guardado("nueva")).toMatchObject({ clave_ota: null, token: null, ota_auto: 0, auth: "ninguna" });
    // Lo que estaba encendido a mano ha vuelto al lazo.
    expect(sim("nueva").manual.ventilador).toBe("auto");
    await p.close();
  });

  it("sin JavaScript: el error en su campo, el cambio (que pasa también al token) y quitarla desde el desplegable", { timeout: 120_000 }, async () => {
    const sinJs = await navegador!.newContext({ javaScriptEnabled: false, locale: "es-ES" });
    const p = await sinJs.newPage();
    const ir = async () => {
      await p.goto(`${e.url}${configuracion("sinjs")}`);
    };
    const enviar = async (boton: string) => {
      await Promise.all([p.waitForLoadState("load"), p.getByRole("button", { name: boton }).click()]);
    };
    await ir();
    expect(await seccion(p).locator("[data-clave-caja]").getAttribute("data-protege-cambios")).toBe("si");
    expect(await cambiar(p).getAttribute("data-guardada")).toBe("no");

    await cambiar(p).locator("#clave-actual").fill(MALA);
    await cambiar(p).locator("#clave-nueva").fill(NUEVA);
    await cambiar(p).locator("#clave-repetir").fill(NUEVA);
    await enviar("Cambiar la contraseña");
    await expect.poll(() => p.locator("#clave-actual-error").count(), { timeout: 10_000 }).toBe(1);
    expect(sim("sinjs").claveOta).toBe(CLAVE);
    await sinContrasenas(p);

    await ir();
    await cambiar(p).locator("#clave-actual").fill(CLAVE);
    await cambiar(p).locator("#clave-nueva").fill(NUEVA);
    await cambiar(p).locator("#clave-repetir").fill(NUEVA);
    await enviar("Cambiar la contraseña");
    await expect.poll(() => sim("sinjs").claveOta, { timeout: 10_000 }).toBe(NUEVA);
    // «Recordar» va marcada: la web la guarda como contraseña de actualización y, porque la caja pide token, como token.
    await expect.poll(() => guardado("sinjs").clave_ota, { timeout: 10_000 }).toBe(NUEVA);
    expect(guardado("sinjs")).toMatchObject({ token: NUEVA, auth: "token" });
    await sinContrasenas(p);

    // Quitar: el desplegable enseña lo que se pierde y el botón que envía. Con una mala, el error junto al botón.
    sim("sinjs").claveOta = CLAVE;
    await ir();
    const quitar = seccion(p).locator("[data-boton-confirmar]");
    await quitar.locator("summary").click();
    expect(await quitar.textContent()).toContain("actualización por WiFi");
    await enviar("Sí, quitarla");
    await expect.poll(() => seccion(p).locator('[data-error-quitar="no_autorizado"]').count(), { timeout: 10_000 }).toBe(1);
    expect(new URL(p.url()).hash).toBe("#clave");
    expect(sim("sinjs").claveOta).toBe(CLAVE);
    expect(guardado("sinjs").clave_ota).toBe(NUEVA);

    // Ahora pide la actual: con la buena, se quita.
    await quitar.locator("summary").click();
    await quitar.locator('input[name="actual"]').fill(CLAVE);
    await enviar("Sí, quitarla");
    await expect.poll(() => sim("sinjs").claveOta, { timeout: 10_000 }).toBeNull();
    await expect.poll(() => seccion(p).locator("[data-sin-clave]").count(), { timeout: 10_000 }).toBe(1);
    expect(guardado("sinjs")).toMatchObject({ clave_ota: null, token: null, ota_auto: 0, auth: "ninguna" });
    await sinContrasenas(p);
    await sinJs.close();
  });

  it("con un firmware anterior (sin cambiar_clave) explica que hace falta uno más nuevo y enlaza a la actualización", { timeout: 60_000 }, async () => {
    const p = await abrir(configuracion("vieja"));
    const aviso = seccion(p).locator('[data-sin-capacidad="cambiar_clave"]');
    expect(await aviso.count()).toBe(1);
    expect(await aviso.textContent()).toContain("0.30.0");
    expect(await aviso.locator("a").getAttribute("href")).toBe(`/estaciones/${e.estaciones.vieja.id}/mantenimiento#firmware`);
    expect(await seccion(p).locator("[data-clave-caja]").getAttribute("data-clave-caja")).toBe("si");
    expect(await seccion(p).locator("form").count()).toBe(0);
    await p.close();
  });

  it("sin contraseña en la caja explica cómo ponerla en el portal", { timeout: 60_000 }, async () => {
    const p = await abrir(configuracion("abierta"));
    const aviso = seccion(p).locator("[data-sin-clave]");
    expect(await aviso.count()).toBe(1);
    const texto = (await aviso.textContent()) ?? "";
    expect(texto).toContain("BOOT");
    expect(texto).toContain("setops-abierta");
    expect(await seccion(p).locator("form").count()).toBe(0);
    await p.close();
  });
});
