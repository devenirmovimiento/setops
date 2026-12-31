// Modo demo de extremo a extremo (`SETOPS_DEMO=si`, src/lib/demo.ts): la web compilada con
// `next start` siembra su propia base y arranca sus dos estaciones simuladas (en puertos
// libres de 127.0.0.1, `SETOPS_DEMO_PUERTO=0`). Al lado hay una base «real» en SETOPS_DB, con
// contraseña puesta: la demo no la abre ni pide contraseña. Se recorre la web entera (200 y
// la leyenda en todas), se manda el POST de una acción real (403, y la base no cambia), se
// pide la copia (403) y, con Chromium si está, se pulsa «Guardar» y sale el aviso.

import { createHash } from "node:crypto";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { type Browser } from "playwright-core";
import { abrirNavegador } from "./navegador";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { CAPTURAS_PORTADA, rutaCaptura } from "@/lib/capturas-portada";
import { PAGINAS_CULTIVO, rutaPaginaCultivo } from "@/lib/secciones-cultivo";
import { PAGINAS_ESTACION, rutaPagina } from "@/lib/secciones-estacion";
import { sembrar } from "../../scripts/sembrar";
import { auditarHtml, describirFallos, esGrave } from "./auditoria";
import { arrancarEntorno, type EntornoE2E } from "./entorno";

const navegador: Browser | null = await abrirNavegador(import.meta.url);

const carpeta = mkdtempSync(path.join(os.tmpdir(), "setops-e2e-demo-"));
const BASE_DEMO = path.join(carpeta, "demo.db");
let huellaReal = "";
let e: EntornoE2E;

/** Las tablas de lo que escribe la persona (no las lecturas, que siguen llegando de las cajas simuladas). */
const TABLAS_DE_USUARIO = [
  "estaciones",
  "cultivos",
  "anotaciones",
  "fotos",
  "tareas",
  "recetas",
  "receta_fases",
  "programaciones",
  "insumos",
  "movimientos_insumo",
  "reglas",
  "perfiles",
  "mantenimientos",
  "composicion_piezas",
  "ajustes_web",
  "sucesos_web",
  "graficas_guardadas",
];

function huella(ruta: string): string {
  return createHash("sha256").update(readFileSync(ruta)).digest("hex");
}

/** Recuento de filas de las tablas de usuario de la base de la demo (en solo lectura). */
function recuento(): Record<string, number> {
  const db = new DatabaseSync(BASE_DEMO, { readOnly: true });
  try {
    return Object.fromEntries(
      TABLAS_DE_USUARIO.map((t) => [t, (db.prepare(`SELECT COUNT(*) AS n FROM ${t}`).get() as { n: number }).n]),
    );
  } finally {
    db.close();
  }
}

function idsDe(consulta: string): number[] {
  const db = new DatabaseSync(BASE_DEMO, { readOnly: true });
  try {
    return (db.prepare(consulta).all() as { id: number }[]).map((f) => f.id);
  } finally {
    db.close();
  }
}

beforeAll(async () => {
  e = await arrancarEntorno(
    [],
    // La base «real»: datos de demostración apuntando a puertos cerrados, como una instalación cualquiera.
    (db) => void sembrar(db, { dias: 1, direcciones: { caja1: "127.0.0.1:1", caja2: "127.0.0.1:2", caja3: "127.0.0.1:3", caja4: "127.0.0.1:4" } }),
    {
      SETOPS_DEMO: "si",
      SETOPS_DEMO_DB: BASE_DEMO,
      SETOPS_DEMO_PUERTO: "0",
      SETOPS_DEMO_DIAS: "3",
      SETOPS_DEMO_REINICIO: "no",
      SETOPS_CLAVE: "una-clave-que-la-demo-ignora",
    },
  );
  huellaReal = huella(e.base);
});

afterAll(async () => {
  await navegador?.close();
  await e?.parar();
  rmSync(carpeta, { recursive: true, force: true });
});

async function html(ruta: string): Promise<string> {
  const r = await e.pedir(ruta);
  expect(r.status, `GET ${ruta}`).toBe(200);
  return (await r.text()).replaceAll("<!-- -->", "");
}

describe("modo demo", () => {
  it("la portada es la promoción, sin contraseña: qué hace, la caja en vivo, capturas, cómo empezar y «Ver la demo»", async () => {
    const r = await e.pedir("/", { redirect: "manual" });
    expect(r.status).toBe(200);
    const pagina = (await r.text()).replaceAll("<!-- -->", "");
    expect(pagina).toContain("data-promocion");
    expect(pagina).toMatch(/<a[^>]*href="\/inicio"[^>]*data-ver-demo/);
    // Cómo empezar: los tres pasos, con las instrucciones de la caja y de cada forma de instalar
    // (las mismas piezas que la página entera), y el enlace a la página.
    expect(pagina).toContain("data-instalar");
    expect([...pagina.matchAll(/data-paso-empezar="([^"]+)"/g)].map((m) => m[1])).toEqual(["caja", "donde", "despues"]);
    expect([...pagina.matchAll(/data-opcion-empezar="([^"]+)"/g)].map((m) => m[1])).toEqual(["docker", "home-assistant", "solo-caja"]);
    expect(pagina).toContain("Próximamente");
    expect(pagina).toContain("data-pasos-caja");
    expect(pagina).toContain("https://devenirmovimiento.github.io/setops/instalar/");
    expect(pagina).toContain("data-copiar-ordenes");
    expect(pagina).toContain("https://raw.githubusercontent.com/devenirmovimiento/setops/main/instalar.sh");
    expect(pagina).toContain("https://my.home-assistant.io/redirect/supervisor_add_addon_repository/");
    expect(pagina).toMatch(/data-opcion-empezar="solo-caja"[^>]*data-proximamente/);
    expect(pagina).toContain("data-docker-y-home-assistant");
    // Sin barra lateral: los enlaces a la web, <a> normales (sin la señal de navegación del enlace de la web).
    expect(pagina).toMatch(/<a href="\/referencia\/construir">guía de construcción<\/a>/);
    expect(pagina).toMatch(/<a[^>]*href="\/referencia\/empezar"[^>]*data-ver-empezar/);
    expect(pagina).toMatch(/<a[^>]*href="\/referencia\/empezar"[^>]*data-leyenda-empezar/);
    expect(pagina).toContain("https://github.com/devenirmovimiento/setops/releases");
    // Las capturas reales, servidas desde el repositorio.
    for (const c of CAPTURAS_PORTADA) expect(pagina).toContain(`data-captura="${c.id}"`);
    const captura = await e.pedir(rutaCaptura(CAPTURAS_PORTADA[0].id, "oscuro"));
    expect(captura.status).toBe(200);
    expect(captura.headers.get("content-type")).toBe("image/webp");
    expect(pagina).toContain("data-leyenda-demo");
    expect(pagina).toContain("data-demo");
    // Sin barra lateral; solo esta página se deja indexar.
    expect(pagina).not.toContain("data-barra-lateral");
    expect(pagina).toMatch(/<meta name="robots" content="index, follow"/);
  });

  it("«Cómo empezar» cuenta el recorrido entero: la caja, Docker con sus órdenes, Home Assistant y solo la caja", async () => {
    const corta = await e.pedir("/empezar", { redirect: "manual" });
    expect(corta.status).toBe(308);
    expect(corta.headers.get("location")).toMatch(/\/referencia\/empezar$/);
    const pagina = await html("/referencia/empezar");
    expect(pagina).toContain("data-empezar");
    expect(pagina).toContain("data-leyenda-demo");
    expect(pagina).toContain("https://devenirmovimiento.github.io/setops/instalar/");
    expect(pagina).toContain("data-copiar-ordenes");
    expect(pagina).toContain("https://raw.githubusercontent.com/devenirmovimiento/setops/main/instalar.sh");
    expect(pagina).toContain("https://my.home-assistant.io/redirect/supervisor_add_addon_repository/");
    expect(pagina).toMatch(/data-opcion-empezar="solo-caja"[^>]*data-proximamente/);
    expect(pagina).toContain('href="/referencia/construir#puesta-en-marcha"');
    // Ninguna imagen de fuera: los enlaces a terceros se pulsan, no se cargan.
    expect(pagina).not.toMatch(/<img[^>]*src="https?:/);
  });

  it("las cuatro cajas simuladas salen conectadas, con datos de ahora", async () => {
    await expect
      .poll(
        async () => {
          const r = (await (await e.pedir("/api/v1/estaciones")).json()) as { estaciones: { conexion: string }[] };
          return r.estaciones.filter((x) => x.conexion === "conectada").length;
        },
        { timeout: 45_000, interval: 1_000 },
      )
      .toBe(4);
    const portada = await html("/");
    expect(portada).toContain('data-promocion-vivo="caja1"');
  });

  it("el panel está en /inicio y toda la web responde 200 con la leyenda arriba", { timeout: 300_000 }, async () => {
    const [cultivo] = idsDe("SELECT id FROM cultivos WHERE fin IS NULL ORDER BY id");
    const [insumo] = idsDe("SELECT id FROM insumos ORDER BY id");
    const [regla] = idsDe("SELECT id FROM reglas ORDER BY id");
    const paginas = [
      "/inicio",
      "/actividad",
      "/actividad/alertas",
      "/tareas",
      "/calendario",
      "/cultivos",
      "/cultivos/todos",
      "/cultivos/diario",
      ...PAGINAS_CULTIVO.map((p) => rutaPaginaCultivo(cultivo, p.id)),
      `/cultivos/${cultivo}/informe`,
      "/flujo",
      "/recetas",
      "/perfiles",
      "/rendimiento",
      "/estaciones",
      ...PAGINAS_ESTACION.map((p) => rutaPagina(1, p.id)),
      `/estaciones/1/eventos`,
      "/graficas",
      "/reglas",
      `/reglas/${regla}`,
      "/inventario",
      `/inventario/${insumo}`,
      "/informes",
      "/sistema",
      "/sistema/version",
      "/referencia/ayuda",
      "/referencia/novedades",
      "/referencia/empezar",
      "/sistema/papelera",
      "/referencia/componentes",
      "/sistema/integraciones",
      "/referencia/cableado",
      "/pared",
      "/rapido",
      "/rapido?accion=compra",
      "/buscar?q=girgola",
    ];
    const antes = recuento();
    for (const ruta of paginas) {
      const pagina = await html(ruta);
      expect(pagina, `${ruta}: leyenda`).toContain("data-leyenda-demo");
      expect(pagina, `${ruta}: leyenda`).toContain("Instancia de demostración");
    }
    const inicio = await html("/inicio");
    expect(inicio).toContain("Cultivos en marcha");
    // La barra lleva al panel en /inicio, y no hay «Salir» ni primeros pasos.
    expect(inicio).toMatch(/href="\/inicio"/);
    expect(inicio).not.toContain("data-primeros-pasos");
    // «Perfiles» enseña el propio de la demo con su descripción, su noche y la receta que lo usa.
    const perfiles = await html("/perfiles");
    expect(perfiles).toContain('data-perfil="Reposo entre oleadas (demostración)"');
    expect(perfiles).toContain('data-uso-receta="Gírgola por oleadas (demostración)"');
    expect(perfiles).toContain("data-no-se-borra");
    // Ver la web entera no escribe nada de lo de la persona.
    expect(recuento()).toEqual(antes);
  });

  it("la promoción y el panel con la leyenda no tienen fallos graves de accesibilidad", async () => {
    const informe: string[] = [];
    for (const ruta of ["/", "/inicio", "/pared"]) {
      const graves = (await auditarHtml(await html(ruta), `${e.url}${ruta}`)).filter(esGrave);
      if (graves.length) informe.push(`${ruta}\n${describirFallos(graves)}`);
    }
    expect(informe.join("\n\n")).toBe("");
  });

  it("los filtros GET siguen funcionando", async () => {
    // El resultado, no la barra lateral: con cinco cultivos en curso ya no los lista (CULTIVOS_EN_LA_BARRA).
    const encontrados = await html("/buscar?q=shiitake");
    expect(encontrados).toMatch(/data-resultado="cultivo-\d+"><a href="\/cultivos\/\d+"><span><mark[^>]*>Shiitake<\/mark> de demostración/);
    expect((await e.pedir("/cultivos/todos?orden=nombre")).status).toBe(200);
  });

  it("las vistas se miran y se cambian (un GET con cookie); editarlas no", async () => {
    const [vista] = idsDe("SELECT id FROM vistas WHERE nombre = 'Solo lo diario (demostración)'");
    const r = await e.pedir(`/vistas/usar?id=${vista}&volver=/inicio`, { redirect: "manual" });
    expect(r.status).toBe(303);
    expect(r.headers.get("location")).toBe("/inicio");
    const cookie = (r.headers.get("set-cookie") ?? "").split(";")[0];
    expect(cookie).toBe(`setops_vista_activa=${vista}`);
    // Con ella, la barra no lleva «Informes» y «Gestionar vistas» enseña lo que oculta.
    const conVista = await (await e.pedir("/inicio", { cookie })).text();
    expect(conVista).not.toContain('data-entrada="informes"');
    expect(await (await e.pedir("/inicio")).text()).toContain('data-entrada="informes"');
    expect(await (await e.pedir("/sistema/vistas", { cookie })).text()).toContain("nav:informes");
    // Editar es un POST: la demo lo rechaza (el proxy da 403 antes de llegar a Next).
    expect((await e.pedir("/sistema/vistas", { method: "POST", cookie })).status).toBe(403);
  });

  it("las gráficas guardadas de ejemplo salen en /graficas; guardar otra da 403", async () => {
    const pagina = await html("/graficas");
    expect(pagina).toContain("data-graficas-guardadas");
    expect(pagina).toContain('data-guardada="Humedad y CO₂ de caja1 y caja2 (demostración)"');
    expect(pagina).toContain('data-guardada="Mapa de calor de caja1 (demostración)"');
    const panel = await html("/graficas?panel=configurar");
    const formulario = /<form[^>]*data-guardar-grafica[\s\S]*?<\/form>/.exec(panel)?.[0] ?? "";
    const accion = /name="\$ACTION_ID_([0-9a-f]+)"/.exec(formulario)?.[1];
    expect(accion, "id de la acción «Guardar esta gráfica»").toBeTruthy();
    const antes = recuento();
    const datos = new FormData();
    datos.set(`$ACTION_ID_${accion}`, "");
    datos.set("nombre", "No debería guardarse");
    datos.set("consulta", "r=7d");
    const r = await e.pedir("/graficas?panel=configurar", { method: "POST", body: datos, headers: { accept: "text/html" } });
    expect(r.status).toBe(403);
    expect(recuento()).toEqual(antes);
  });

  it("el POST de una acción real da 403 y la base no cambia", async () => {
    const [cultivo] = idsDe("SELECT id FROM cultivos WHERE fin IS NULL ORDER BY id");
    const ruta = `${rutaPaginaCultivo(cultivo, "resumen")}?panel=anotar`;
    const pagina = await html(ruta);
    // El id de la acción que lleva el formulario de anotar, como lo enviaría el navegador sin JavaScript.
    const accion = /name="\$ACTION_ID_([0-9a-f]+)"/.exec(pagina)?.[1];
    expect(accion, "id de una acción en la página").toBeTruthy();
    const antes = recuento();
    const datos = new FormData();
    datos.set(`$ACTION_ID_${accion}`, "");
    datos.set("cultivo_id", String(cultivo));
    datos.set("tipo", "nota");
    datos.set("texto", "Esto no debería guardarse");
    const variantes: Record<string, string>[] = [{ "next-action": accion!, accept: "text/x-component" }, { accept: "text/html" }];
    for (const cabeceras of variantes) {
      const r = await e.pedir(ruta, { method: "POST", body: datos, headers: cabeceras });
      expect(r.status).toBe(403);
      const cuerpo = await r.text();
      expect(cuerpo).toMatch(/demo|demostración/);
    }
    for (const metodo of ["PUT", "DELETE", "PATCH"]) expect((await e.pedir("/tareas", { method: metodo })).status, metodo).toBe(403);
    expect(recuento()).toEqual(antes);
  });

  it("«Comprado» en la lista de la compra se ve pero no apunta nada: su POST da 403", async () => {
    const pagina = await html("/rapido?accion=compra");
    const insumo = /data-comprado="(\d+)"/.exec(pagina)?.[1];
    expect(insumo, "un insumo bajo mínimos en la demo").toBeTruthy();
    expect(pagina).toContain(`data-marcar-compra="${insumo}"`);
    const formulario = /<form[^>]*data-formulario="comprado"[\s\S]*?<\/form>/.exec(pagina)?.[0] ?? "";
    const accion = /name="\$ACTION_ID_([0-9a-f]+)"/.exec(formulario)?.[1];
    expect(accion, "id de la acción «Comprado»").toBeTruthy();
    const antes = recuento();
    const datos = new FormData();
    datos.set(`$ACTION_ID_${accion}`, "");
    datos.set("id", insumo!);
    datos.set("cantidad", "1");
    datos.set("precio", "2");
    const r = await e.pedir("/rapido?accion=compra", { method: "POST", body: datos, headers: { "next-action": accion!, accept: "text/x-component" } });
    expect(r.status).toBe(403);
    expect(recuento()).toEqual(antes);
  });

  it("GET /api/copia da 403", async () => {
    const r = await e.pedir("/api/copia");
    expect(r.status).toBe(403);
    expect(await r.json()).toMatchObject({ error: "demo" });
  });

  it("la base real (SETOPS_DB) no se abre ni se toca", async () => {
    expect(e.base).not.toBe(BASE_DEMO);
    // Abrirla en modo WAL dejaría sus archivos -wal y -shm mientras la web sigue en marcha.
    expect(existsSync(`${e.base}-wal`)).toBe(false);
    expect(existsSync(`${e.base}-shm`)).toBe(false);
    expect(huella(e.base)).toBe(huellaReal);
    // Y lo que enseña la web es lo de la demo: sus cajas, conectadas en 127.0.0.1.
    const salud = (await (await e.pedir("/api/salud")).json()) as { ok: boolean; estaciones: number };
    expect(salud).toMatchObject({ ok: true, estaciones: 4 });
  });

  it.skipIf(!navegador)("en pantallas estrechas el contenido de /inicio empieza en la primera pantalla", { timeout: 60_000 }, async () => {
    // La cabecera de la barra se estiraba a la altura de la ventana (demo.css) y el panel
    // empezaba por debajo de ella: a 390 px, en y = 844.
    for (const ancho of [390, 760]) {
      const contexto = await navegador!.newContext({ locale: "es-ES", viewport: { width: ancho, height: 844 } });
      const p = await contexto.newPage();
      await p.goto(`${e.url}/inicio`);
      const medidas = await p.evaluate(() => ({
        alto: window.innerHeight,
        cabecera: document.querySelector("[data-barra-lateral]")!.getBoundingClientRect().height,
        contenido: document.querySelector("#contenido")!.getBoundingClientRect().top,
      }));
      expect(medidas.contenido, `${ancho} px: el contenido`).toBeLessThan(medidas.alto / 2);
      expect(medidas.cabecera, `${ancho} px: la cabecera`).toBeLessThan(medidas.alto / 3);
      await contexto.close();
    }
  });

  it.skipIf(!navegador)("a 1440 y a 390 px, /inicio empieza por lo urgente (en el móvil, tras una línea por caja): «Qué toca ahora» en la primera pantalla y, debajo, las cajas en tarjetas", { timeout: 60_000 }, async () => {
    for (const viewport of [
      { width: 1440, height: 900 },
      { width: 390, height: 844 },
    ]) {
      const contexto = await navegador!.newContext({ locale: "es-ES", viewport });
      const p = await contexto.newPage();
      // Se mide en varios pasos: sin esto, si entre dos entra o sale una alerta de las cajas simuladas,
      // el refresco en vivo repinta la cola a mitad. auto-refresco.tsx no refresca si esto no contesta.
      await p.route("**/manifest.webmanifest", (r) => r.abort());
      await p.goto(`${e.url}/inicio`);
      // Lo que tapa la navegación fija de abajo del móvil no se ve.
      const alto = await p.evaluate(() => {
        const nav = document.querySelector(`nav[aria-label="Principal"]`);
        const r = nav?.getBoundingClientRect();
        return r && r.height > 0 ? r.top : window.innerHeight;
      });
      const cola = await p.locator("#que-toca").boundingBox();
      const primera = await p.locator("#que-toca [data-que-toca]").first().boundingBox();
      const tira = p.locator("[data-tira-cajas]");
      if (viewport.width === 390) {
        // En el móvil, antes que nada, cómo están las cuatro cajas: su estado y sus tres medidas, sin desplazarse.
        const lineas = await tira.locator("[data-tira-caja]").evaluateAll((ls) =>
          ls.map((l) => {
            const r = l.getBoundingClientRect();
            const visible = (el: Element) => el.getClientRects().length > 0 && el.getBoundingClientRect().right <= innerWidth;
            return {
              abajo: r.bottom,
              alto: r.height,
              estado: [...l.querySelectorAll("[data-estado-general]")].filter(visible).length,
              medidas: [...l.querySelectorAll("[data-medida-fila]")].filter(visible).length,
              cortado: l.scrollWidth > l.clientWidth,
            };
          }),
        );
        expect(lineas).toHaveLength(4);
        for (const l of lineas) {
          expect(l).toMatchObject({ estado: 1, medidas: 3, cortado: false });
          expect(l.abajo).toBeLessThanOrEqual(alto);
          expect(l.alto).toBeGreaterThanOrEqual(44);
        }
        expect(cola!.y).toBeGreaterThanOrEqual(lineas[3].abajo);
        expect(await p.locator("#que-toca [data-que-toca]:visible").count()).toBeLessThanOrEqual(3);
      } else {
        expect(cola!.y, "«Qué toca ahora»").toBeLessThan(alto / 2);
        expect(await tira.isVisible()).toBe(false);
        expect(await p.locator("[data-ver-cola]").filter({ visible: true }).count()).toBe(0);
      }
      const destino = process.env.SETOPS_E2E_CAPTURAS;
      if (destino) await p.screenshot({ path: path.join(destino, `inicio-${viewport.width}.png`) });
      // Lo primero de la cola, entero, sin desplazarse; y no más de seis cosas.
      expect(primera!.y + primera!.height, `${viewport.width} px: lo primero de la cola`).toBeLessThanOrEqual(alto);
      expect(await p.locator("#que-toca [data-que-toca]").count()).toBeLessThanOrEqual(6);
      if (viewport.width === 1440) {
        // El resumen del día: un enlace por línea y cinco renglones como mucho, con los rótulos.
        const resumen = p.locator("[data-resumen-dia]");
        const enlaces = await resumen.locator("[data-asunto]").evaluateAll((ls) => ls.map((l) => l.querySelectorAll("a").length));
        expect(enlaces.length).toBeGreaterThan(0);
        expect(enlaces.every((n) => n === 1), `enlaces por línea: ${enlaces.join()}`).toBe(true);
        const renglones = await resumen.evaluate((el) => el.getBoundingClientRect().height / parseFloat(getComputedStyle(el).lineHeight));
        expect(renglones, "renglones del resumen").toBeLessThanOrEqual(5.1);
      }
      const cajas = await p.evaluate(() =>
        [...document.querySelectorAll<HTMLElement>("[data-tesela]")].map((t) => ({
          caja: t.dataset.caja,
          arriba: t.getBoundingClientRect().top,
          medidas: t.querySelector("[data-medidas]") !== null,
        })),
      );
      // Con cuatro cajas, las tarjetas de siempre (ni franja de resumen ni vista compacta), debajo de la cola.
      expect(cajas.length, `${viewport.width} px`).toBe(4);
      for (const c of cajas) {
        expect(c.medidas, `${viewport.width} px, ${c.caja}: sus medidas`).toBe(true);
        expect(c.arriba, `${viewport.width} px, ${c.caja}`).toBeGreaterThanOrEqual(cola!.y + cola!.height);
      }
      expect(await p.locator("[data-resumen-estados], [data-conmutador-densidad], [data-fila-caja]").count()).toBe(0);
      await contexto.close();
    }
  });

  it.skipIf(!navegador)("la leyenda no tapa la barra de la vista de pared", { timeout: 60_000 }, async () => {
    for (const viewport of [
      { width: 390, height: 844 },
      { width: 1440, height: 900 },
    ]) {
      const contexto = await navegador!.newContext({ locale: "es-ES", viewport });
      const p = await contexto.newPage();
      await p.goto(`${e.url}/pared`);
      await p.locator("[data-pared-barra]").waitFor();
      const { leyenda, barra } = await p.evaluate(() => ({
        leyenda: document.querySelector("[data-leyenda-demo]")!.getBoundingClientRect().bottom,
        barra: document.querySelector("[data-pared-barra]")!.getBoundingClientRect().top,
      }));
      expect(barra, `${viewport.width} px`).toBeGreaterThanOrEqual(leyenda);
      // Y lo que hay en el centro de la barra es la propia barra, no la leyenda encima.
      const tapada = await p.evaluate(() => {
        const r = document.querySelector("[data-pared-barra]")!.getBoundingClientRect();
        const arriba = document.elementFromPoint(r.left + 4, r.top + r.height / 2);
        return arriba?.closest("[data-leyenda-demo]") !== null;
      });
      expect(tapada, `${viewport.width} px`).toBe(false);
      await contexto.close();
    }
  });

  it.skipIf(!navegador)("con navegador, «Guardar» enseña el aviso y no envía nada", { timeout: 60_000 }, async () => {
    const [cultivo] = idsDe("SELECT id FROM cultivos WHERE fin IS NULL ORDER BY id");
    const antes = recuento();
    const contexto = await navegador!.newContext({ locale: "es-ES" });
    const p = await contexto.newPage();
    const peticiones: string[] = [];
    p.on("request", (r) => {
      if (r.method() !== "GET" && r.method() !== "HEAD") peticiones.push(`${r.method()} ${r.url()}`);
    });
    const url = `${e.url}${rutaPaginaCultivo(cultivo, "resumen")}?panel=anotar`;
    await p.goto(url);
    const formulario = p.locator('aside[data-panel="anotar"] form[data-tipo-anotacion]');
    await formulario.locator("#texto-anotacion").fill("No se guarda");
    await formulario.locator('button[type="submit"]').click();
    await expect.poll(() => p.locator("[data-aviso-demo]").count(), { timeout: 10_000 }).toBe(1);
    expect(await p.locator("[data-aviso-demo]").textContent()).toContain("En la demo no se puede modificar nada");

    // Las consignas de una caja, en el panel derecho del panel de inicio.
    // Sin cambios, «Aplicar a la estación» está desactivado (barra-aplicar.tsx): se cambia un campo.
    await p.goto(`${e.url}/inicio?panel=consignas-2`, { waitUntil: "networkidle" });
    const consignas = p.locator('aside form[data-formulario="aplicar"]');
    const campo = consignas.locator('input[inputmode="decimal"]').first();
    await campo.fill(String(Number((await campo.inputValue()).replace(",", ".")) - 1));
    await consignas.locator("[data-barra-aplicar] button[type=\"submit\"]").click();
    await expect.poll(() => p.locator("[data-aviso-demo]").count(), { timeout: 10_000 }).toBe(1);
    expect(p.url()).toBe(`${e.url}/inicio?panel=consignas-2`);

    // «Importar una receta»: la descarga (GET) va, la importación no envía nada.
    const descarga = await e.pedir("/recetas/predefinida-girgola/receta.json");
    expect(descarga.status).toBe(200);
    await p.goto(`${e.url}/recetas?panel=importar-receta`);
    await p.locator("#importar-receta-archivo").setInputFiles({
      name: "receta.json",
      mimeType: "application/json",
      buffer: Buffer.from(await descarga.text()),
    });
    await p.locator('aside[data-panel="importar-receta"] button[type="submit"]').click();
    await expect.poll(() => p.locator("[data-aviso-demo]").count(), { timeout: 10_000 }).toBe(1);
    expect(peticiones).toEqual([]);

    // «Importar perfiles»: exportar (GET) va; importar dice que en la demo no se puede y no envía nada.
    expect((await e.pedir("/perfiles/perfiles.json")).status).toBe(200);
    await p.goto(`${e.url}/perfiles?panel=importar-perfiles`);
    expect(await p.locator('aside[data-panel="importar-perfiles"] [data-importar-en-demo]').textContent()).toContain("En la demo no se puede modificar nada");
    await p.locator("#importar-perfiles-archivo").setInputFiles({
      name: "perfiles.json",
      mimeType: "application/json",
      buffer: Buffer.from(await (await e.pedir("/perfiles/perfiles.json")).text()),
    });
    await p.locator('aside[data-panel="importar-perfiles"] button[type="submit"]').click();
    await expect.poll(() => p.locator("[data-aviso-demo]").count(), { timeout: 10_000 }).toBe(1);
    expect(peticiones).toEqual([]);
    await contexto.close();
    expect(recuento()).toEqual(antes);
  });

  it.skipIf(!navegador)("con un modal abierto, el aviso sale entero encima de él y fuera de lo inerte", { timeout: 60_000 }, async () => {
    const [cultivo] = idsDe("SELECT id FROM cultivos WHERE fin IS NULL ORDER BY id");
    const antes = recuento();
    for (const viewport of [
      { width: 390, height: 844 },
      { width: 1280, height: 800 },
    ]) {
      const contexto = await navegador!.newContext({ locale: "es-ES", viewport });
      const p = await contexto.newPage();
      const peticiones: string[] = [];
      p.on("request", (r) => {
        if (r.method() !== "GET" && r.method() !== "HEAD") peticiones.push(`${r.method()} ${r.url()}`);
      });
      await p.goto(`${e.url}/inicio`);
      // «Anotar» en un toque: el modal del panel de inicio.
      await p.locator(`[data-anotar-un-toque="${cultivo}"]`).first().click();
      const dialogo = p.locator(`dialog[data-dialogo-un-toque="${cultivo}"]`);
      await expect.poll(() => dialogo.evaluate((d: HTMLDialogElement) => d.matches(":modal"))).toBe(true);
      await dialogo.locator('input[name="texto"]').fill("No se guarda");
      await dialogo.locator("[data-enviar-un-toque]").click();
      const aviso = p.locator("[data-aviso-demo]");
      await expect.poll(() => aviso.count(), { timeout: 10_000 }).toBe(1);
      expect(await aviso.textContent()).toContain("En la demo no se puede modificar nada");
      // Termina de entrar (la animación del modal) antes de medir.
      await p.waitForTimeout(400);
      const medida = await aviso.evaluate((el) => {
        const r = el.getBoundingClientRect();
        const dentro = r.left >= 0 && r.top >= 0 && r.right <= window.innerWidth && r.bottom <= window.innerHeight;
        // Las cuatro esquinas (un poco hacia dentro) y el centro: lo de arriba es el aviso (o, en
        // sus esquinas redondeadas, la guarda que lo contiene).
        const guarda = el.closest("[aria-live]") ?? el;
        const puntos = [
          [r.left + 3, r.top + 3],
          [r.right - 3, r.top + 3],
          [r.left + 3, r.bottom - 3],
          [r.right - 3, r.bottom - 3],
          [r.left + r.width / 2, r.top + r.height / 2],
        ];
        const tapados = puntos
          .map(([x, y]) => document.elementFromPoint(x, y))
          .filter((arriba) => !arriba || !guarda.contains(arriba))
          .map((arriba) => arriba?.outerHTML.slice(0, 80) ?? "nada");
        // Dentro del modal abierto (lo único que no es inerte) y en la región que se lee.
        const modal = el.closest("dialog");
        const region = el.closest("[aria-live]");
        return {
          dentro,
          tapados,
          enModal: modal !== null && modal.matches(":modal"),
          region: region !== null && modal !== null && modal.contains(region),
        };
      });
      expect(medida, `${viewport.width} px`).toEqual({ dentro: true, tapados: [], enModal: true, region: true });
      // El modal sigue abierto y no se ha enviado nada.
      expect(await dialogo.evaluate((d: HTMLDialogElement) => d.open)).toBe(true);
      expect(peticiones).toEqual([]);
      await contexto.close();
    }
    expect(recuento()).toEqual(antes);
  });
});
