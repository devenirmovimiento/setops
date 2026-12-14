// Teclado y accesibilidad en un navegador de verdad (Chromium de Playwright, `playwright-core`),
// contra la web compilada y las estaciones simuladas: los atajos (van, no actúan en los campos,
// se apagan en /sistema), las flechas ← y → de las pestañas de cada sección, la hoja de `?`, que el foco entra y vuelve en los modales, el enlace
// «Saltar al contenido», el foco visible, el texto al 200 % y axe-core sobre la página ya
// hidratada (con los estilos de verdad: aquí sí se mide el contraste) y con los modales
// abiertos. Si no hay Chromium instalado (`npx playwright install chromium`), se salta.

import axe from "axe-core";
import { type Browser, type BrowserContext, type Page } from "playwright-core";
import { abrirNavegador } from "./navegador";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { crearCultivo } from "../../src/lib/cultivos";
import { crearTarea } from "../../src/lib/tareas";
import { OPCIONES_AXE, describirFallos, esGrave, type Fallo } from "./auditoria";
import { arrancarEntorno, type EntornoE2E } from "./entorno";

const navegador: Browser | null = await abrirNavegador(import.meta.url);

let e: EntornoE2E;
let contexto: BrowserContext;
let cultivo = 0;
let estacion = 0;

beforeAll(async () => {
  if (!navegador) return;
  e = await arrancarEntorno([{ nombre: "caja1" }], (db, estaciones) => {
    estacion = estaciones.caja1.id;
    const ahora = Math.floor(Date.now() / 1000);
    cultivo = crearCultivo(estaciones.caja1.id, { nombre: "Bloque A", inicio: ahora - 86_400 }, db).id;
    crearTarea({ tipo: "cultivo", titulo: "Girar los bloques", cultivo_id: cultivo, vence: ahora - 86_400 }, "Europe/Madrid", ahora, db);
    // Seis horas de histórico (hasta hace diez minutos, que lo demás lo escribe el recolector):
    // las gráficas apiladas de /graficas tienen qué leer.
    const insertar = db.prepare("INSERT INTO lecturas (estacion_id, ts, humedad_pct, temperatura_c, co2_ppm) VALUES (?, ?, ?, ?, ?)");
    const inicio = Math.floor((ahora - 6 * 3_600) / 60) * 60;
    for (let t = inicio; t < ahora - 600; t += 60) insertar.run(estacion, t, 88 + Math.sin(t / 900) * 3, 20 + Math.sin(t / 1_800), 700);
  });
  contexto = await navegador.newContext({ viewport: { width: 1280, height: 900 }, locale: "es-ES" });
});

afterAll(async () => {
  await contexto?.close();
  await navegador?.close();
  await e?.parar();
});

async function abrir(ruta: string, ctx: BrowserContext = contexto): Promise<Page> {
  const p = await ctx.newPage();
  await p.goto(`${e.url}${ruta}`);
  // Hidratada: el layout cliente ya escucha las teclas.
  await p.waitForLoadState("networkidle");
  return p;
}

/** axe-core en la página tal como está (hidratada, con estilos y lo que haya abierto). */
async function auditar(p: Page, conContraste = true): Promise<Fallo[]> {
  await p.addScriptTag({ content: axe.source });
  const opciones = conContraste ? { ...OPCIONES_AXE, rules: { ...OPCIONES_AXE.rules, "color-contrast": { enabled: true } } } : OPCIONES_AXE;
  const r = await p.evaluate(async (o) => {
    const resultado = await (window as unknown as { axe: typeof axe }).axe.run(document, o as axe.RunOptions);
    return resultado.violations.map((v) => ({
      regla: v.id,
      impacto: v.impact ?? "minor",
      descripcion: v.help,
      donde: v.nodes.slice(0, 3).map((n) => `${n.target.join(" ")}${n.failureSummary ? ` (${n.failureSummary.split("\n").slice(1).join(" ").trim()})` : ""}`),
    }));
  }, opciones);
  return r;
}

/** Lo que tiene el foco: etiqueta, texto y atributos con los que reconocerlo. */
async function foco(p: Page): Promise<string> {
  return p.evaluate(() => {
    const el = document.activeElement;
    if (!el) return "";
    return `${el.tagName.toLowerCase()}|${el.id}|${(el.textContent ?? "").trim().slice(0, 40)}|${[...el.attributes].map((a) => a.name).join(",")}`;
  });
}

describe.skipIf(!navegador)("teclado y accesibilidad en el navegador", () => {
  it("G y luego T lleva a Tareas; G y luego C, a Cultivos", async () => {
    const p = await abrir("/");
    await p.keyboard.press("g");
    await p.keyboard.press("t");
    await p.waitForURL(/\/tareas$/);
    await p.keyboard.press("g");
    await p.keyboard.press("c");
    await p.waitForURL(/\/cultivos$/);
    await p.close();
  });

  it("no actúan mientras se escribe en un campo", async () => {
    const p = await abrir("/tareas");
    const campo = p.locator("#nueva input:not([type=hidden])").first();
    await campo.focus();
    await p.keyboard.type("gc?");
    expect(await campo.inputValue()).toContain("gc?");
    expect(p.url()).toMatch(/\/tareas$/);
    expect(await p.locator("dialog[data-hoja-atajos]").count()).toBe(0);
    await p.close();
  });

  it("T suelta lleva al formulario de tareas con el foco en su primer campo", async () => {
    const p = await abrir("/");
    await p.keyboard.press("t");
    await p.waitForURL(/\/tareas#nueva$/);
    await expect.poll(() => p.evaluate(() => document.activeElement?.closest("#nueva") !== null)).toBe(true);
    await p.close();
  });

  it("N lleva a anotar en el cultivo que se está viendo", async () => {
    const p = await abrir(`/cultivos/${cultivo}`);
    await p.keyboard.press("n");
    await p.waitForURL(new RegExp(`/rapido\\?accion=anotar&cultivo=${cultivo}$`));
    await p.close();
  });

  it("P pliega la barra y la despliega", async () => {
    const ctx = await navegador!.newContext({ viewport: { width: 1280, height: 900 }, locale: "es-ES" });
    const p = await abrir("/", ctx);
    await p.keyboard.press("p");
    const plegar = p.locator('button[name="barra"]');
    await expect.poll(() => plegar.getAttribute("aria-pressed")).toBe("true");
    await p.keyboard.press("p");
    await expect.poll(() => plegar.getAttribute("aria-pressed")).toBe("false");
    // Ya no hay modo que cambiar: M no hace nada.
    await p.keyboard.press("m");
    await p.waitForTimeout(300);
    expect(p.url()).toBe(`${e.url}/`);
    await ctx.close();
  });

  it("→ y ← pasan a la subsección siguiente y a la anterior de la cabecera", async () => {
    const p = await abrir(`/cultivos/${cultivo}`);
    await p.keyboard.press("ArrowRight");
    await p.waitForURL(new RegExp(`/cultivos/${cultivo}/diario$`));
    await expect.poll(() => p.locator('nav[data-pestanas] a[aria-current="page"]').textContent()).toBe("Diario");
    await p.keyboard.press("ArrowLeft");
    await p.waitForURL(new RegExp(`/cultivos/${cultivo}$`));
    // En la primera, ← no tiene adónde ir.
    await p.waitForLoadState("networkidle");
    await p.keyboard.press("ArrowLeft");
    await p.waitForTimeout(500);
    expect(p.url()).toBe(`${e.url}/cultivos/${cultivo}`);
    // En la última de una estación («Registro»), → tampoco; ← lleva a «Placa y composición».
    const registro = await abrir(`/estaciones/${estacion}/registro`);
    await registro.keyboard.press("ArrowRight");
    await registro.waitForTimeout(500);
    expect(registro.url()).toBe(`${e.url}/estaciones/${estacion}/registro`);
    await registro.keyboard.press("ArrowLeft");
    await registro.waitForURL(new RegExp(`/estaciones/${estacion}/composicion$`));
    await registro.close();
    await p.close();
  });

  it("en un campo de texto, o con el panel derecho abierto, → no cambia de subsección", async () => {
    const p = await abrir(`/estaciones/${estacion}/configuracion`);
    const campo = p.locator("#nombre-estacion");
    await campo.focus();
    await campo.press("End");
    await p.keyboard.press("ArrowRight");
    await p.keyboard.press("ArrowLeft");
    await p.waitForTimeout(500);
    expect(p.url()).toBe(`${e.url}/estaciones/${estacion}/configuracion`);
    expect(await p.evaluate(() => document.activeElement?.id)).toBe("nombre-estacion");
    await p.close();

    const conPanel = await abrir(`/cultivos/${cultivo}?panel=anotar`);
    await conPanel.locator('aside[data-panel="anotar"]').waitFor();
    await conPanel.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
    await conPanel.keyboard.press("ArrowRight");
    await conPanel.waitForTimeout(500);
    expect(conPanel.url()).toBe(`${e.url}/cultivos/${cultivo}?panel=anotar`);
    await conPanel.close();
  });

  it("? abre la hoja con todos los atajos, con el foco dentro; Escape la cierra y el foco vuelve", async () => {
    const p = await abrir("/");
    // El foco en un enlace de la barra, como si se hubiera llegado con el tabulador.
    await p.locator('[data-entrada="cultivos"]').focus();
    const antes = await foco(p);
    await p.keyboard.press("?");
    const hoja = p.locator("dialog[data-hoja-atajos]");
    await hoja.waitFor();
    expect(await hoja.locator("tr[data-atajo]").count()).toBeGreaterThan(10);
    expect(await p.evaluate(() => document.activeElement?.hasAttribute("data-cerrar-atajos"))).toBe(true);
    // Con la hoja abierta, los demás atajos no actúan.
    await p.keyboard.press("g");
    await p.keyboard.press("c");
    expect(p.url()).toBe(`${e.url}/`);
    expect(describirFallos((await auditar(p)).filter(esGrave))).toBe("");
    await p.keyboard.press("Escape");
    await hoja.waitFor({ state: "detached" });
    expect(await foco(p)).toBe(antes);
    await p.close();
  });

  it("B abre la búsqueda con el foco en el campo; Escape la cierra y el foco vuelve", async () => {
    const p = await abrir("/");
    await p.locator('[data-entrada="tareas"]').focus();
    const antes = await foco(p);
    await p.keyboard.press("b");
    const paleta = p.locator("dialog[data-paleta]");
    await paleta.waitFor();
    expect(await p.evaluate(() => document.activeElement?.getAttribute("role"))).toBe("combobox");
    expect(describirFallos((await auditar(p)).filter(esGrave))).toBe("");
    await p.keyboard.press("Escape");
    await paleta.waitFor({ state: "detached" });
    expect(await foco(p)).toBe(antes);
    await p.close();
  });

  it("el panel derecho recibe el foco al abrirse y, al cerrarlo con Escape, vuelve al botón que lo abrió", async () => {
    const p = await abrir("/referencia/componentes");
    const boton = p.locator('[data-abre-panel="ejemplo"]');
    // Tras hidratar, React vuelve a pintar esta página desde cero (un error de hidratación #418
    // que ya estaba en main y no sale en `next dev`): el botón de antes se descarta, y un foco o
    // un Enter que caen en él se pierden. Se espera a que el botón sea un nodo que no cambia.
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
    await boton.focus();
    await p.keyboard.press("Enter");
    await p.locator('aside[data-panel="ejemplo"]').waitFor();
    await expect.poll(() => p.evaluate(() => document.activeElement?.getAttribute("data-panel")), { timeout: 5000 }).toBe("ejemplo");
    await p.keyboard.press("Escape");
    await p.locator('aside[data-panel="ejemplo"]').waitFor({ state: "detached" });
    await expect.poll(() => p.evaluate(() => document.activeElement?.getAttribute("data-abre-panel")), { timeout: 5000 }).toBe("ejemplo");
    await p.close();
  });

  it("se apagan en /sistema (en este dispositivo) y se vuelven a encender", async () => {
    const ctx = await navegador!.newContext({ viewport: { width: 1280, height: 900 }, locale: "es-ES" });
    const p = await abrir("/sistema", ctx);
    await p.locator("[data-atajos-no]").click();
    await expect.poll(() => p.locator("[data-atajos-no]").getAttribute("aria-pressed")).toBe("true");
    expect((await ctx.cookies()).find((c) => c.name === "setops_atajos")?.value).toBe("no");
    await p.goto(`${e.url}/`);
    await p.waitForLoadState("networkidle");
    await p.keyboard.press("g");
    await p.keyboard.press("t");
    await p.keyboard.press("?");
    await p.waitForTimeout(500);
    expect(p.url()).toBe(`${e.url}/`);
    expect(await p.locator("dialog[data-hoja-atajos]").count()).toBe(0);
    await p.goto(`${e.url}/sistema`);
    await p.locator("[data-atajos-si]").click();
    await expect.poll(() => p.locator("[data-atajos-si]").getAttribute("aria-pressed")).toBe("true");
    await p.goto(`${e.url}/`);
    await p.waitForLoadState("networkidle");
    await p.keyboard.press("?");
    await p.locator("dialog[data-hoja-atajos]").waitFor();
    await ctx.close();
  });

  it("lo primero que recibe el foco es «Saltar al contenido», y lleva al contenido", async () => {
    const p = await abrir("/cultivos");
    await p.keyboard.press("Tab");
    const primero = p.locator(":focus");
    expect(await primero.textContent()).toBe("Saltar al contenido");
    expect(await primero.isVisible()).toBe(true);
    await p.keyboard.press("Enter");
    expect(await p.evaluate(() => document.activeElement?.id)).toBe("contenido");
    await p.close();
  });

  it("todo lo que recibe el foco con el tabulador se ve marcado", async () => {
    const p = await abrir("/");
    const sinMarca: string[] = [];
    for (let i = 0; i < 40; i++) {
      await p.keyboard.press("Tab");
      const r = await p.evaluate(() => {
        const el = document.activeElement as HTMLElement | null;
        if (!el || el === document.body) return null;
        const s = getComputedStyle(el);
        const marcado = (s.outlineStyle !== "none" && parseFloat(s.outlineWidth) > 0) || s.boxShadow !== "none";
        return marcado ? null : `${el.tagName.toLowerCase()} «${(el.textContent ?? "").trim().slice(0, 30)}»`;
      });
      if (r) sinMarca.push(r);
    }
    expect(sinMarca).toEqual([]);
    await p.close();
  });

  it("con el texto al 200 % nada se sale por los lados", async () => {
    const anchas: string[] = [];
    for (const ruta of ["/", "/cultivos", `/cultivos/${cultivo}`, `/estaciones/${estacion}`, "/tareas", "/sistema", "/referencia/ayuda", "/calendario"]) {
      const p = await abrir(ruta);
      await p.addStyleTag({ content: "html { font-size: 200% !important; }" });
      const sobra = await p.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      if (sobra > 1) anchas.push(`${ruta}: ${sobra} px de más`);
      await p.close();
    }
    expect(anchas).toEqual([]);
  });

  it("axe-core sobre las pantallas hidratadas, con estilos y contraste, en los dos temas", { timeout: 240_000 }, async () => {
    const informe: string[] = [];
    for (const tema of ["claro", "oscuro"]) {
      const ctx = await navegador!.newContext({ viewport: { width: 1280, height: 900 }, locale: "es-ES" });
      await ctx.addCookies([{ name: "setops_tema", value: tema, url: e.url }]);
      for (const ruta of [
        "/",
        "/cultivos",
        "/cultivos/todos",
        `/cultivos/${cultivo}`,
        `/cultivos/${cultivo}?panel=anotar`,
        `/estaciones/${estacion}`,
        `/estaciones/${estacion}/diagnostico`,
        "/graficas?panel=configurar",
        "/tareas",
        "/calendario",
        "/actividad",
        "/actividad/alertas",
        "/sistema",
        "/referencia/ayuda",
      ]) {
        const p = await abrir(ruta, ctx);
        const graves = (await auditar(p)).filter(esGrave);
        if (graves.length) informe.push(`${ruta} (${tema})\n${describirFallos(graves)}`);
        await p.close();
      }
      await ctx.close();
    }
    expect(informe.join("\n\n")).toBe("");
  });

  it("las gráficas se leen con el teclado y con el puntero: un deslizador encima de cada una", async () => {
    const p = await abrir("/referencia/componentes/marco-grafica");
    const deslizadores = p.getByRole("slider");
    // La de línea y la de barras; la que no tiene datos no tiene nada que leer.
    expect(await deslizadores.count()).toBe(2);
    const linea = p.getByRole("slider", { name: "Leer los valores del ejemplo de humedad" });
    await linea.focus();
    // Al llegar, lo más reciente; las flechas pasan de un punto a otro, Inicio va al primero.
    const ultimo = await linea.getAttribute("aria-valuetext");
    expect(ultimo).toMatch(/^\d+ dic, \d\d:\d\d: \d+,\d %$/);
    await p.keyboard.press("ArrowLeft");
    expect(await linea.getAttribute("aria-valuetext")).not.toBe(ultimo);
    await p.keyboard.press("Home");
    expect(await linea.getAttribute("aria-valuenow")).toBe("1");
    // La etiqueta se ve, con la misma hora que anuncia el deslizador.
    const hora = (await linea.getAttribute("aria-valuetext"))!.split(": ")[0];
    // (La etiqueta es decorativa, aria-hidden: lo que oye el lector de pantalla es el deslizador.)
    const etiqueta = p.locator('[aria-hidden="true"]').getByText(hora, { exact: true });
    await expect.poll(() => etiqueta.isVisible()).toBe(true);
    await p.keyboard.press("Escape");
    await expect.poll(() => etiqueta.count()).toBe(0);

    // Con el puntero: encima de la tercera barra, su día y su valor.
    const barras = p.locator('[data-ejemplo-marco="barras"] svg[role="img"]');
    await barras.scrollIntoViewIfNeeded();
    const caja = (await barras.boundingBox())!;
    await p.mouse.move(caja.x + caja.width * 0.62, caja.y + caja.height / 2);
    await p.mouse.move(caja.x + caja.width * 0.63, caja.y + caja.height / 2);
    await expect.poll(() => p.locator('[aria-hidden="true"]').getByText("340 g", { exact: true }).isVisible()).toBe(true);
    await expect.poll(() => p.locator('[aria-hidden="true"]').getByText("Miércoles", { exact: true }).isVisible()).toBe(true);
    await p.close();

    // Las del histórico: cada una con datos lleva el suyo (la de sin datos, no).
    const graficas = await abrir("/referencia/componentes/grafica");
    expect(await graficas.getByRole("slider").count()).toBe(2);
    await graficas.close();
  });

  it("el cursor es común: leer un instante en una gráfica de /graficas lo marca en las demás", async () => {
    const p = await abrir(`/graficas?e=${estacion}&m=humedad,temperatura,co2&r=24h`);
    const humedad = p.getByRole("slider", { name: "Leer los valores de Humedad relativa" });
    await humedad.focus();
    await p.keyboard.press("ArrowLeft");
    const hora = (await humedad.getAttribute("aria-valuetext"))!.split(": ")[0];
    expect(hora).toMatch(/^\d+ \p{L}+, \d\d:\d\d$/u);
    // Las otras dos marcan el mismo instante (a rayas), con su hora y su valor. Se cuentan las
    // visibles: cada figura lleva además su dibujo para el móvil, escondido a este ancho.
    for (const magnitud of ["temperatura", "co2"]) {
      const figura = p.locator(`[data-magnitud="${magnitud}"]`);
      const reflejo = figura.locator("[data-cursor-compartido]:visible");
      await expect.poll(() => reflejo.count()).toBe(1);
      await expect.poll(() => reflejo.getByText(hora, { exact: true }).isVisible()).toBe(true);
    }
    // En la propia no hay reflejo: es su lectura.
    expect(await p.locator('[data-magnitud="humedad"] [data-cursor-compartido]:visible').count()).toBe(0);
    // Al soltarla se quita en todas.
    await p.keyboard.press("Escape");
    await expect.poll(() => p.locator("[data-cursor-compartido]").count()).toBe(0);
    await p.close();
  });
});
