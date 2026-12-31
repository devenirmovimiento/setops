// Recorridos de extremo a extremo de lo que entró en las olas 12 a 17, sobre una base
// sembrada como `npm run sembrar` (scripts/sembrar.ts): línea de vida, tareas, inventario y
// compra, reglas con disparos, actividad, rendimiento, informe de cierre, linaje, galería,
// búsqueda y papelera con datos de demostración; y, en un navegador de verdad, un cambio de
// fase en la receta con ramas: la cosecha sigue la rama, crea las tareas de la fase nueva y
// dispara la regla de su cultivo. Placas, esquema, explorador, mapa de calor, calendario,
// pared y acciones rápidas tienen ya su recorrido en web.e2e.ts, demostracion.e2e.ts y
// acciones-rapidas.e2e.ts.
//
// Nada depende de la hora ni de la zona de la máquina: la siembra y la web usan las dos
// `zonaHoraria()`, y lo que se compara son nombres y urgencias, no horas. Si no hay Chromium
// instalado (`npx playwright install chromium`), el recorrido del navegador se salta.

import { DatabaseSync } from "node:sqlite";
import { type Browser, type Page } from "playwright-core";
import { abrirNavegador } from "./navegador";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { PAGINAS_CULTIVO, rutaPaginaCultivo } from "@/lib/secciones-cultivo";
import { CULTIVOS_DEMOSTRACION, INSUMOS_DEMOSTRACION, REGLAS_DEMOSTRACION, TAREAS_DEMOSTRACION, sembrar, type ResultadoSembrado } from "../../scripts/sembrar";
import { arrancarEntorno, type EntornoE2E } from "./entorno";

const navegador: Browser | null = await abrirNavegador(import.meta.url);

let e: EntornoE2E;
let s: ResultadoSembrado;

beforeAll(async () => {
  e = await arrancarEntorno([], (db) => {
    s = sembrar(db, { dias: 20, direcciones: { caja1: "127.0.0.1:1", caja2: "127.0.0.1:2", caja3: "127.0.0.1:3", caja4: "127.0.0.1:4" } });
  });
});

afterAll(async () => {
  await navegador?.close();
  await e?.parar();
});

/** El HTML de una página, sin los comentarios con los que React separa los trozos de texto. */
async function html(ruta: string): Promise<string> {
  const r = await e.pedir(ruta);
  expect(r.status, `GET ${ruta}`).toBe(200);
  return (await r.text()).replaceAll("<!-- -->", "");
}

/** Una consulta de solo lectura a la base de la web que corre. */
function consultar<T>(sql: string, ...parametros: number[]): T {
  const db = new DatabaseSync(e.base, { readOnly: true });
  try {
    return db.prepare(sql).get(...parametros) as T;
  } finally {
    db.close();
  }
}

/** Un JPEG pequeño de verdad, pintado en el navegador. */
async function jpeg(p: Page): Promise<Buffer> {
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

/** Un cultivo entero: sus subpáginas, una detrás de otra. */
async function cultivoEntero(id: number, consulta = ""): Promise<string> {
  let todo = "";
  for (const p of PAGINAS_CULTIVO) todo += await html(`${rutaPaginaCultivo(id, p.id)}${consulta}`);
  return todo;
}

/** El HTML de un grupo de tareas pendientes de /tareas (su `<section data-grupo-tareas>`). */
function grupoTareas(pagina: string, grupo: string): string {
  return new RegExp(`<section[^>]*data-grupo-tareas="${grupo}"[^>]*>[\\s\\S]*?</section>`).exec(pagina)?.[0] ?? "";
}

describe("recorridos de las olas 12 a 17 con los datos de demostración", () => {
  it("la línea de vida del cultivo en su segunda vuelta enseña las fases repetidas y sus hitos", async () => {
    const id = s.cultivos.segundaVuelta;
    const cultivo = await cultivoEntero(id);
    expect(cultivo).toContain(`data-linea-de-vida="${id}"`);
    expect(cultivo).toContain("Fructificación");
    expect(cultivo).toContain("Reposo");
    // La receta con ramas: la fase en la que está dice su vuelta.
    expect(cultivo).toMatch(/2\.ª vuelta/);
  });

  it("/tareas reparte las sembradas por urgencia, con las de fase, regla, mantenimiento y compra", async () => {
    const pagina = await html("/tareas");
    expect(pagina).toContain("data-resumen-tareas");
    const vencidas = grupoTareas(pagina, "vencida");
    for (const titulo of [TAREAS_DEMOSTRACION.vencida, TAREAS_DEMOSTRACION.mantenimiento, `Comprar ${INSUMOS_DEMOSTRACION.grano}`]) {
      expect(vencidas, titulo).toContain(titulo);
    }
    expect(grupoTareas(pagina, "hoy")).toContain(TAREAS_DEMOSTRACION.hoy);
    expect(pagina).toContain(TAREAS_DEMOSTRACION.futura);
    // Lo de la papelera no sale.
    expect(pagina).not.toContain(TAREAS_DEMOSTRACION.borrada);
  });

  it("/inventario pone el grano bajo mínimos en la lista de la compra, enlazado a su tarea", async () => {
    const pagina = await html("/inventario");
    expect(pagina).toContain("data-resumen-inventario");
    expect(Number(/data-lista-compra="(\d+)"/.exec(pagina)?.[1])).toBeGreaterThanOrEqual(1);
    expect(pagina).toContain(`data-compra="${s.insumos.bajoMinimo}"`);
    for (const nombre of Object.values(INSUMOS_DEMOSTRACION)) expect(pagina, nombre).toContain(nombre);
    // Su ficha, con los movimientos sembrados.
    const ficha = await html(`/inventario/${s.insumos.bajoMinimo}`);
    expect((ficha.match(/data-movimiento/g) ?? []).length).toBeGreaterThanOrEqual(2);
  });

  it("/reglas lista las tres, la pausada como tal, y la ficha de una enseña sus disparos", async () => {
    const pagina = await html("/reglas");
    expect(pagina).toContain('data-reglas="3"');
    for (const nombre of Object.values(REGLAS_DEMOSTRACION)) expect(pagina, nombre).toContain(nombre);
    expect(pagina).toMatch(new RegExp(`data-regla="${s.reglas.pausada}"[^>]*data-activa="0"|data-activa="0"[^>]*data-regla="${s.reglas.pausada}"`));
    const ficha = await html(`/reglas/${s.reglas.cosecha}`);
    expect(Number(/data-disparos="(\d+)"/.exec(ficha)?.[1])).toBeGreaterThanOrEqual(1);
    expect(ficha).toContain("640 g");
  });

  it("/actividad junta lo que ha pasado: cosechas, fases y tareas", async () => {
    const pagina = await html("/actividad");
    expect(Number(/data-entradas="(\d+)"/.exec(pagina)?.[1])).toBeGreaterThan(5);
    expect(pagina).not.toContain("data-actividad-vacia");
    expect(pagina).toContain(CULTIVOS_DEMOSTRACION.segundaVuelta);
  });

  it("/rendimiento tiene indicadores y la tabla de cultivos con los cerrados", async () => {
    const pagina = await html("/rendimiento");
    expect(pagina).toContain("data-indicadores");
    expect(pagina).not.toContain("data-rendimiento-vacio");
    expect(pagina).toContain("data-tabla-cultivos");
    expect(pagina).toContain(CULTIVOS_DEMOSTRACION.cerrado);
    // La fila de su especie en la tabla por especie (la barra lateral ya no lista los cultivos: son cinco en curso).
    expect(pagina).toMatch(/role="rowheader">Gírgola<\/th>/);
  });

  it("el informe de cierre del cultivo cerrado está completo: cosechas, eficiencia, clima y cronología", async () => {
    const pagina = await html(`/cultivos/${s.cultivos.cerrado}/informe`);
    expect(pagina).toContain(`data-informe="${s.cultivos.cerrado}"`);
    expect(pagina).toContain('data-cerrado="true"');
    expect(pagina).not.toContain("data-provisional");
    expect(pagina).not.toContain("data-sin-cosechas");
    expect(pagina).not.toContain("data-sin-clima");
    expect(pagina).toContain("data-informe-eficiencia");
    expect(pagina).toContain("1,57 kg");
    expect(pagina).toContain("data-cronologia");
  });

  it("el linaje: la gírgola cerrada tiene descendencia y la división dice de quién viene", async () => {
    const padre = await cultivoEntero(s.cultivos.cerrado);
    expect(padre).toMatch(/data-genealogia(?!="vacia")/);
    expect(padre).toContain(CULTIVOS_DEMOSTRACION.hijo);
    expect(padre).toContain(CULTIVOS_DEMOSTRACION.segundaVuelta);
    const hijo = await cultivoEntero(s.cultivos.hijo);
    expect(hijo).toContain("data-linaje");
    expect(hijo).toContain(CULTIVOS_DEMOSTRACION.cerrado);
  });

  it("la pestaña Fotos enseña las fotos sembradas, y cada una se sirve como imagen en cada tamaño", async () => {
    const diario = await html(`/cultivos/${s.cultivos.segundaVuelta}/fotos`);
    expect(Number(/data-galeria="(\d+)"/.exec(diario)?.[1])).toBe(3);
    const ruta = /\/cultivos\/fotos\/\d+[^" ]*/.exec(diario)?.[0].replaceAll("&amp;", "&");
    expect(ruta).toBeDefined();
    const foto = await e.pedir(ruta!);
    expect(foto.status).toBe(200);
    expect(foto.headers.get("content-type")).toMatch(/^image\//);
    for (const tam of ["miniatura", "media"]) {
      const r = await e.pedir(`${ruta!.split("?")[0]}?tam=${tam}`);
      expect(r.status, tam).toBe(200);
      expect(r.headers.get("content-type"), tam).toMatch(/^image\//);
    }
  });

  it("la búsqueda global encuentra, sin mirar acentos, la receta y los cultivos sembrados", async () => {
    // Lo que coincide va resaltado con <mark>: se compara el texto, sin etiquetas.
    const texto = async (ruta: string) => (await html(ruta)).replace(/<[^>]+>/g, "");
    const pagina = await texto("/buscar?q=oleadas");
    expect(pagina).toContain(s.receta.nombre);
    expect(pagina).toContain(CULTIVOS_DEMOSTRACION.segundaVuelta);
    expect(await texto("/buscar?q=division")).toContain(CULTIVOS_DEMOSTRACION.hijo);
  });

  it("la papelera tiene lo borrado de demostración: una tarea, una anotación y un cambio de fase", async () => {
    const pagina = await html("/sistema/papelera");
    expect(pagina).toContain(TAREAS_DEMOSTRACION.borrada);
    expect(pagina).toContain("Bloques sin la bolsa y a la caja (repetida).");
    for (const grupo of ["tarea", "anotacion"]) expect(pagina).toContain(`data-papelera-grupo="${grupo}"`);
  });

  it("el calendario lleva las tareas, las fases y las cosechas sembradas", async () => {
    // La agenda es de un mes: a final de mes, la tarea de dentro de cinco días ya está en el siguiente.
    const futura = new Date(Date.now() + 5 * 86_400_000).toLocaleDateString("sv-SE", { timeZone: "Europe/Madrid" });
    expect(await html(`/calendario?ver=agenda&fecha=${futura}`)).toContain(TAREAS_DEMOSTRACION.futura);
    expect(await html("/calendario?ver=agenda")).toContain(CULTIVOS_DEMOSTRACION.enCurso);
  });

  it.skipIf(!navegador)("«Editar» de una tarea la cambia en el panel derecho y vuelve a la lista; la de un aviso sigue ligada", { timeout: 60_000 }, async () => {
    const contexto = await navegador!.newContext({ locale: "es-ES" });
    const p = await contexto.newPage();
    await p.goto(`${e.url}/tareas`);
    const tarjeta = p.locator("li[data-tarea]", { hasText: TAREAS_DEMOSTRACION.futura });
    await tarjeta.locator("[data-menu-acciones] > summary").click();
    await tarjeta.getByRole("link", { name: `Editar la tarea: ${TAREAS_DEMOSTRACION.futura}` }).click();
    const formulario = p.locator('aside[data-panel^="editar-tarea-"] form[data-formulario="editar-tarea"]');
    await expect.poll(() => formulario.locator('input[name="titulo"]').inputValue()).toBe(TAREAS_DEMOSTRACION.futura);
    await formulario.locator('input[name="titulo"]').fill("Pedir cepa de gírgola");
    await formulario.locator('select[name="tipo"]').selectOption("compra");
    await formulario.locator('input[name="vence"]').fill("2030-01-15");
    await formulario.getByLabel("Se repite").check();
    await formulario.locator('input[name="repetir_dias"]').fill("10");
    await formulario.getByRole("button", { name: "Guardar los cambios" }).click();
    // Al guardar, el panel se cierra y la lista ya la enseña cambiada.
    await p.waitForURL((u) => !u.searchParams.has("panel"), { timeout: 15_000 });
    const cambiada = p.locator("li[data-tarea]", { hasText: "Pedir cepa de gírgola" });
    await expect.poll(() => cambiada.getAttribute("data-tipo")).toBe("compra");
    expect(await cambiada.textContent()).toContain("cada 10 días");
    expect(await p.locator("li[data-tarea]", { hasText: TAREAS_DEMOSTRACION.futura }).count()).toBe(0);
    await contexto.close();

    // La de un aviso de mantenimiento: solo título, detalle y fecha; el vínculo no se toca.
    const lista = await html("/tareas");
    const id = new RegExp(`data-tarea="(\\d+)"[^>]*>(?:(?!</li>)[\\s\\S])*${TAREAS_DEMOSTRACION.mantenimiento}`).exec(lista)?.[1];
    expect(id).toBeDefined();
    const panel = await html(`/tareas?panel=editar-tarea-${id}`);
    expect(panel).toContain("data-tarea-vinculada");
    expect(panel).toContain("de un aviso de mantenimiento de su caja");
  });

  it.skipIf(!navegador)("«Editar» de una cosecha del diario corrige su peso en el panel derecho; la foto y el ancla se quedan", { timeout: 60_000 }, async () => {
    const id = s.cultivos.enCurso;
    const ruta = rutaPaginaCultivo(id, "diario");
    const antes = await html(ruta);
    const anotacion = /<li[^>]*id="anotacion-(\d+)"(?:(?!<\/li>)[\s\S])*?Primeras setas/.exec(antes)?.[1];
    expect(anotacion).toBeDefined();
    expect(await html(rutaPaginaCultivo(id, "rendimiento"))).toContain("150 g");

    const contexto = await navegador!.newContext({ locale: "es-ES" });
    const p = await contexto.newPage();
    await p.goto(`${e.url}${ruta}`);
    const fila = p.locator(`li#anotacion-${anotacion}`);
    await fila.locator("[data-menu-acciones] > summary").click();
    await fila.getByRole("link", { name: /^Editar la anotación del / }).click();
    const formulario = p.locator(`aside[data-panel="editar-anotacion-${anotacion}"] form[data-formulario="editar-anotacion"]`);
    await expect.poll(() => formulario.locator("#peso-anotacion").inputValue()).toBe("150");
    // Se le añade la foto que se hizo después; la miniatura la hace el navegador, como al anotar.
    const fotosAntes = Number(new RegExp(`<li[^>]*id="anotacion-${anotacion}"[\\s\\S]*?data-fotos="(\\d+)"`).exec(antes)?.[1] ?? 0);
    await formulario.locator("#fotos-anotacion").setInputFiles({ name: "despues.jpg", mimeType: "image/jpeg", buffer: await jpeg(p) });
    await expect.poll(() => formulario.locator("#estado-fotos-anotacion").getAttribute("data-estado-fotos")).toBe("listas");
    await formulario.locator("#peso-anotacion").fill("175");
    await formulario.locator("#texto-anotacion").fill("Primeras setas, pesadas de nuevo");
    await formulario.getByRole("button", { name: "Guardar los cambios" }).click();
    // Al guardar, el panel se cierra y vuelve a la anotación.
    await p.waitForURL((u) => !u.searchParams.has("panel"), { timeout: 15_000 });
    expect(new URL(p.url()).hash).toBe(`#anotacion-${anotacion}`);
    await contexto.close();

    const despues = await html(ruta);
    const li = new RegExp(`<li[^>]*id="anotacion-${anotacion}"[\\s\\S]*?data-fotos="(\\d+)"`).exec(despues);
    expect(li?.[0]).toContain("Primeras setas, pesadas de nuevo");
    expect(Number(li?.[1])).toBe(fotosAntes + 1);
    expect(fotosAntes).toBeGreaterThan(0);
    // La nueva sale también en la galería, con su miniatura.
    const fotoNueva = Math.max(...[...despues.matchAll(/\/cultivos\/fotos\/(\d+)/g)].map((m) => Number(m[1])));
    expect(await html(rutaPaginaCultivo(id, "fotos"))).toContain(`/cultivos/fotos/${fotoNueva}`);
    expect(consultar("SELECT miniatura IS NOT NULL AS con FROM fotos WHERE id = ?", fotoNueva)).toEqual({ con: 1 });
    const rendimiento = await html(rutaPaginaCultivo(id, "rendimiento"));
    expect(rendimiento).toContain("175 g");
    expect(rendimiento).not.toContain("150 g");
  });

  it.skipIf(!navegador)("sin JavaScript, «Editar» de una anotación también le añade una foto (sin miniatura)", { timeout: 60_000 }, async () => {
    const id = s.cultivos.enCurso;
    const ruta = rutaPaginaCultivo(id, "diario");
    // Una que aún tenga sitio (hasta el primer </li>: el de su primera foto, si lleva).
    const nota = [...(await html(ruta)).matchAll(/<li[^>]*id="anotacion-(\d+)"[\s\S]*?<\/li>/g)].find(
      (m) => !m[0].includes('data-fotos="4"'),
    )?.[1];
    expect(nota).toBeDefined();
    const contar = () => Number(consultar<{ n: number }>("SELECT COUNT(*) AS n FROM fotos WHERE anotacion_id = ?", Number(nota)).n);
    const antes = contar();
    const conJs = await navegador!.newContext({ locale: "es-ES" });
    const buffer = await jpeg(await conJs.newPage());
    await conJs.close();
    const sinJs = await navegador!.newContext({ locale: "es-ES", javaScriptEnabled: false });
    const p = await sinJs.newPage();
    await p.goto(`${e.url}${ruta}?panel=editar-anotacion-${nota}`);
    const formulario = p.locator(`aside[data-panel="editar-anotacion-${nota}"] form[data-formulario="editar-anotacion"]`);
    await formulario.locator("#fotos-anotacion").setInputFiles({ name: "sin-js.jpg", mimeType: "image/jpeg", buffer });
    await Promise.all([p.waitForLoadState("load"), formulario.getByRole("button", { name: "Guardar los cambios" }).click()]);
    await expect.poll(contar, { timeout: 15_000 }).toBe(antes + 1);
    expect(consultar("SELECT miniatura IS NULL AS sin FROM fotos WHERE anotacion_id = ? ORDER BY id DESC LIMIT 1", Number(nota))).toEqual({ sin: 1 });
    await sinJs.close();
  });

  it.skipIf(!navegador)(
    "receta con ramas: la cosecha sigue la rama, crea las tareas de la fase nueva y dispara la regla del cultivo",
    { timeout: 120_000 },
    async () => {
      const id = s.cultivos.segundaVuelta;
      // Antes: en la 2.ª vuelta de fructificación, con su salida manual a la vista.
      const fases = await html(rutaPaginaCultivo(id, "fases"));
      expect(fases).toContain('data-formulario="salidas"');
      expect(fases).toContain("Terminar ya");
      const pendientes = (pagina: string) => ["vencida", "hoy", "proxima", "sin_fecha"].map((g) => grupoTareas(pagina, g)).join("");
      // La regla ya se disparó con la primera oleada, pero esa tarea está hecha.
      expect(pendientes(await html("/tareas"))).not.toContain(`Rehidratar ${CULTIVOS_DEMOSTRACION.segundaVuelta}`);

      const contexto = await navegador!.newContext({ locale: "es-ES" });
      const p = await contexto.newPage();
      // Anotar es el panel derecho de cualquier subsección del cultivo.
      await p.goto(`${e.url}${rutaPaginaCultivo(id, "resumen")}?panel=anotar`);
      const formulario = p.locator('aside[data-panel="anotar"] form[data-tipo-anotacion]');
      await formulario.locator('label[data-tipo="cosecha"]').click();
      await formulario.locator("#peso-anotacion").fill("410");
      await formulario.locator("#texto-anotacion").fill("Segunda oleada: más pequeña.");
      await formulario.locator('button[type="submit"]').click();
      const resultado = formulario.getByRole("status").last();
      await expect.poll(() => resultado.textContent(), { timeout: 15_000 }).toMatch(/\S/);
      expect(await resultado.locator("[data-resultado]").first().getAttribute("data-resultado")).toBe("bien");
      await contexto.close();

      // La cosecha es el hito de las dos ramas de la fructificación: ha salido por una de ellas.
      const despues = await html(rutaPaginaCultivo(id, "fases"));
      expect(despues).not.toContain('data-formulario="salidas"');
      const tareas = await html("/tareas");
      // Las tareas de la fase en la que entra, sea el reposo (otra oleada) o el final.
      expect(tareas).toMatch(/Rehidratar el bloque si ha perdido peso|Retirar el bloque y cerrar el cultivo/);
      // Y la regla «tras la cosecha» de ese cultivo se dispara en la siguiente vuelta del motor.
      await expect
        .poll(async () => pendientes(await html("/tareas")), {
          timeout: 90_000,
          interval: 2_000,
        })
        .toContain(`Rehidratar ${CULTIVOS_DEMOSTRACION.segundaVuelta}`);
      const regla = await html(`/reglas/${s.reglas.cosecha}`);
      expect(Number(/data-disparos="(\d+)"/.exec(regla)?.[1])).toBe(2);
      expect(regla).toContain("410 g");
    },
  );
});
