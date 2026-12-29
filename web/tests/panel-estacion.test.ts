// Panel de una estación (src/lib/secciones-estacion.ts): la lista única de secciones, sus
// subsecciones y las pestañas de la cabecera; lo que va en «Ahora» (el día a día) y lo que
// lleva la profundidad a las demás subsecciones, y que «Ahora» no pregunta nada a la placa.

import { readFileSync, readdirSync } from "node:fs";
import type { DatabaseSync } from "node:sqlite";
import { createElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { anotar, crearCultivo } from "@/lib/cultivos";
import { guardarCamara } from "@/lib/camara";
import { abrirBaseDeDatos } from "@/lib/db";
import { guardarEstacion, guardarToken, type Estacion } from "@/lib/estaciones";
import { anotarEvento } from "@/lib/eventos";
import { programar } from "@/lib/programaciones";
import { recolector } from "@/lib/recolector";
import {
  EVENTOS_EN_PANEL,
  GRUPOS_ESTACION,
  PAGINAS_ESTACION,
  SECCIONES_ESTACION,
  SECCIONES_PLEGADAS,
  gruposDe,
  nivelDePagina,
  paginaDeSeccion,
  pestanasEstacion,
  rutaPagina,
  rutaPlaca,
  rutaSeccion,
  seccionesDe,
  type PaginaEstacion,
} from "@/lib/secciones-estacion";
import { arrancarSimulador, type SimuladorEnMarcha } from "../simulador/estacion-simulada";

const compartida = vi.hoisted(() => ({ db: null as DatabaseSync | null, cookies: new Map<string, string>() }));
vi.mock("@/lib/db", async (original) => ({
  ...(await original<typeof import("@/lib/db")>()),
  db: () => compartida.db!,
}));
vi.mock("next/headers", () => ({
  cookies: async () => ({
    get: (nombre: string) =>
      compartida.cookies.has(nombre) ? { name: nombre, value: compartida.cookies.get(nombre)! } : undefined,
  }),
}));
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));
vi.mock("next/navigation", async (original) => ({
  ...(await original<typeof import("next/navigation")>()),
  usePathname: () => "/estaciones/1",
  useRouter: () => ({ refresh: () => {}, push: () => {}, replace: () => {} }),
}));

const ids = (secciones: readonly { id: string }[]) => secciones.map((s) => s.id);

/** Las secciones de cada subsección, tal como las reparte la lista. */
const DE_CADA_PAGINA: Record<PaginaEstacion, string[]> = {
  ahora: ["ahora", "camara", "pausa", "servicio", "anotar", "cultivo"],
  historico: ["historico"],
  diagnostico: ["diagnostico", "placa"],
  mantenimiento: ["mantenimiento", "tareas", "riego", "co2", "suelo", "agua", "firmware"],
  configuracion: ["consignas", "funciones", "plazas", "instalacion", "conectar-camara", "alertas-caja", "nombre", "clave", "token", "entregar", "quitar"],
  composicion: ["salidas", "sensores", "piezas", "esquema", "cambios", "correccion", "consumo"],
  registro: ["eventos", "arranques", "alertas", "informe", "salud"],
};

describe("lista de secciones", () => {
  it("no repite ningún id y cada sección es de un grupo que existe", () => {
    expect(new Set(ids(SECCIONES_ESTACION)).size).toBe(SECCIONES_ESTACION.length);
    const grupos = GRUPOS_ESTACION.map((g) => g.id);
    for (const s of SECCIONES_ESTACION) expect(grupos, s.id).toContain(s.grupo);
  });

  it("las secciones de un grupo van seguidas y los grupos, en su orden", () => {
    const vistos = SECCIONES_ESTACION.map((s) => s.grupo).filter((g, i, todos) => g !== todos[i - 1]);
    expect(vistos).toEqual(GRUPOS_ESTACION.map((g) => g.id));
  });

  it("sin nada que quitar están todas, y las que la estación no tiene salen de la lista y de su subsección", () => {
    expect(ids(seccionesDe())).toEqual(ids(SECCIONES_ESTACION));
    const sin = { token: false, pausa: false, anotar: false };
    expect(ids(seccionesDe(sin))).toEqual(ids(SECCIONES_ESTACION).filter((id) => !["token", "pausa", "anotar"].includes(id)));
    expect(gruposDe(sin, "ahora").flatMap((g) => ids(g.secciones))).toEqual(["ahora", "camara", "servicio", "cultivo"]);
    expect(gruposDe(sin, "configuracion").flatMap((g) => ids(g.secciones))).toEqual(["consignas", "funciones", "plazas", "instalacion", "conectar-camara", "alertas-caja", "nombre", "clave", "entregar", "quitar"]);
    // Un grupo que se queda sin secciones no se pinta.
    expect(gruposDe({ pausa: false, servicio: false, anotar: false }).map((g) => g.id)).not.toContain("acciones");
    expect(gruposDe().map((g) => g.id)).toEqual(GRUPOS_ESTACION.map((g) => g.id));
  });

  it("solo lleva título el grupo que no se llama como su única sección, tenga la estación lo que tenga", () => {
    const conTitulo = (presentes: Parameters<typeof gruposDe>[0]) => gruposDe(presentes).filter((g) => g.conTitulo).map((g) => g.id);
    expect(conTitulo({})).toEqual(["acciones", "diagnostico", "mantenimiento", "configuracion", "composicion", "registro", "peligro"]);
    // «Cultivo» e «Histórico» se llaman como su sección: no repiten el encabezado.
    expect(conTitulo({ pausa: false, servicio: false, token: false })).toEqual(conTitulo({}));
  });

  it("cada grupo va en una subsección y solo en una; las subsecciones reparten todas las secciones", () => {
    const repartidos = PAGINAS_ESTACION.flatMap((p) => p.grupos);
    expect([...repartidos].sort()).toEqual(GRUPOS_ESTACION.map((g) => g.id).sort());
    expect(new Set(repartidos).size).toBe(repartidos.length);
    expect(PAGINAS_ESTACION.map((p) => [p.id, p.titulo, p.sufijo])).toEqual([
      ["ahora", "Ahora", ""],
      ["historico", "Histórico", "/historico"],
      ["diagnostico", "Diagnóstico", "/diagnostico"],
      ["mantenimiento", "Mantenimiento", "/mantenimiento"],
      ["configuracion", "Configuración", "/configuracion"],
      ["composicion", "Placa y composición", "/composicion"],
      ["registro", "Registro", "/registro"],
    ]);
    // Cada una lo suyo y en su orden; entre todas, la lista entera.
    for (const p of PAGINAS_ESTACION) expect(gruposDe({}, p.id).flatMap((g) => ids(g.secciones)), p.id).toEqual(DE_CADA_PAGINA[p.id]);
    // «Quitar» va en Configuración, aunque en la lista sea la última.
    expect(Object.values(DE_CADA_PAGINA).flat().sort()).toEqual(ids(SECCIONES_ESTACION).sort());
    expect(paginaDeSeccion("consignas")).toBe("configuracion");
    expect(paginaDeSeccion("plazas")).toBe("configuracion");
    expect(paginaDeSeccion("quitar")).toBe("configuracion");
    expect(paginaDeSeccion("diagnostico")).toBe("diagnostico");
    expect(paginaDeSeccion("firmware")).toBe("mantenimiento");
    expect(paginaDeSeccion("cultivo")).toBe("ahora");
    expect(rutaPagina(7, "ahora")).toBe("/estaciones/7");
    expect(rutaPagina(7, "diagnostico")).toBe("/estaciones/7/diagnostico");
    expect(rutaSeccion(7, "eventos")).toBe("/estaciones/7/registro");
    expect(rutaSeccion(7, "plazas")).toBe("/estaciones/7/configuracion");
    // La placa es la subsección «Placa y composición»: /placas/<id> redirige ahí.
    expect(rutaPlaca(7)).toBe("/estaciones/7/composicion");
    expect(paginaDeSeccion("salud")).toBe("registro");
    expect(paginaDeSeccion("placa")).toBe("diagnostico");
    expect(paginaDeSeccion("correccion")).toBe("composicion");
  });

  it("la primera subsección es la del día a día; las demás llevan la profundidad", () => {
    expect(PAGINAS_ESTACION.map((p) => [p.id, nivelDePagina(p.id)])).toEqual([
      ["ahora", "diario"],
      ["historico", "profundo"],
      ["diagnostico", "profundo"],
      ["mantenimiento", "profundo"],
      ["configuracion", "profundo"],
      ["composicion", "profundo"],
      ["registro", "profundo"],
    ]);
    expect(EVENTOS_EN_PANEL).toBe(20);
  });

  it("las pestañas de la estación son sus siete subsecciones (la placa ya no tiene una aparte)", () => {
    expect(pestanasEstacion(7)).toEqual([
      { id: "ahora", titulo: "Ahora", href: "/estaciones/7" },
      { id: "historico", titulo: "Histórico", href: "/estaciones/7/historico" },
      { id: "diagnostico", titulo: "Diagnóstico", href: "/estaciones/7/diagnostico" },
      { id: "mantenimiento", titulo: "Mantenimiento", href: "/estaciones/7/mantenimiento" },
      { id: "configuracion", titulo: "Configuración", href: "/estaciones/7/configuracion" },
      { id: "composicion", titulo: "Placa y composición", href: "/estaciones/7/composicion" },
      { id: "registro", titulo: "Registro", href: "/estaciones/7/registro" },
    ]);
    // En escritorio solo va plegado lo de consulta rara de «Placa y composición»; la instalación, no (escondía sus ajustes).
    expect([...SECCIONES_PLEGADAS]).toEqual(["esquema", "cambios", "correccion", "consumo"]);
    expect(SECCIONES_PLEGADAS.has("instalacion")).toBe(false);
    expect(SECCIONES_PLEGADAS.has("salidas")).toBe(false);
  });

  it("todo <section id> (o <Seccion id>) del panel y de sus bloques está en la lista, y toda la lista tiene su sección", () => {
    const raiz = new URL("../src/app/", import.meta.url);
    const archivos = [
      new URL("estaciones/[id]/panel.tsx", raiz),
      // Las secciones del panel, un archivo por grupo.
      ...readdirSync(new URL("estaciones/[id]/secciones/", raiz))
        .filter((f) => f.endsWith(".tsx"))
        .map((f) => new URL(`estaciones/[id]/secciones/${f}`, raiz)),
      ...readdirSync(new URL("componentes/", raiz))
        .filter((f) => /^seccion-.*\.tsx$/.test(f))
        .map((f) => new URL(`componentes/${f}`, raiz)),
      // Los bloques de la placa que pinta «Placa y composición».
      ...["piezas.tsx", "esquema.tsx", "salud.tsx"].map((f) => new URL(`placas/${f}`, raiz)),
    ];
    const enCodigo = archivos.flatMap((a) => [...readFileSync(a, "utf8").matchAll(/<(?:section|Seccion)\s+id="([^"]+)"/g)].map((m) => m[1]));
    expect(enCodigo.length).toBeGreaterThan(10);
    expect([...new Set(enCodigo)].sort()).toEqual(ids(SECCIONES_ESTACION).sort());
    // Ninguna sección sin id en la página ni en sus secciones: quedaría fuera del índice.
    for (const a of archivos.filter((x) => x.pathname.includes("/estaciones/"))) {
      expect(readFileSync(a, "utf8"), a.pathname).not.toMatch(/<(?:section|Seccion)\b(?![^>]*\bid=)/);
    }
  });
});

describe("panel contra el simulador", () => {
  let sim: SimuladorEnMarcha;
  let db: DatabaseSync;
  let estacion: Estacion;
  let peticiones: string[];

  const limpiarGlobales = () => {
    delete (globalThis as { __setopsRecolector?: unknown }).__setopsRecolector;
    delete (globalThis as { __setopsCacheAjustes?: unknown }).__setopsCacheAjustes;
    delete (globalThis as { __setopsCacheClave?: unknown }).__setopsCacheClave;
  };

  beforeEach(async () => {
    sim = await arrancarSimulador({ nombre: "caja1", host: "127.0.0.1", reloj: false, aleatorio: () => 0.5, sondasSuelo: { suelo_1: 34 } });
    // En consigna: recién arrancada se pasa un poco y saldría el aviso de condensación.
    sim.estacion.humedad_pct = 90;
    // Sin historial en la placa: el relleno de huecos pide /api/historial en segundo plano
    // (tiene sus tests en relleno-historial.test.ts) y aquí solo se cuentan las peticiones del panel.
    sim.estacion.conHistorial = false;
    db = abrirBaseDeDatos(":memory:");
    compartida.db = db;
    compartida.cookies.clear();
    estacion = guardarEstacion(sim.estacion.info(), `127.0.0.1:${sim.puerto}`, "manual", db).estacion;
    peticiones = [];
    // La hora y las funciones las pone y lee el recolector al sondear (hora.test.ts), no el panel.
    sim.servidor.on("request", (req) => {
      if (req.url !== "/api/hora" && req.url !== "/api/funciones") peticiones.push(`${req.method} ${req.url}`);
    });
    limpiarGlobales();
  });
  afterEach(async () => {
    await sim.parar();
    db.close();
    compartida.db = null;
    limpiarGlobales();
  });

  /** Una subsección del panel (la primera, si no se dice otra). */
  async function panel(parametros: Record<string, string | string[]> = {}, pagina: PaginaEstacion = "ahora"): Promise<string> {
    const { PanelEstacion } = await import("@/app/estaciones/[id]/panel");
    const nodo = (await PanelEstacion({
      params: Promise.resolve({ id: String(estacion.id) }),
      searchParams: Promise.resolve(parametros),
      pagina,
    })) as ReactNode;
    return renderToStaticMarkup(createElement("div", null, nodo));
  }

  /** Todas las subsecciones, una detrás de otra: lo que antes era la página entera. */
  async function entero(parametros: Record<string, string | string[]> = {}): Promise<string> {
    let html = "";
    for (const p of PAGINAS_ESTACION) html += await panel(parametros, p.id);
    return html;
  }

  const secciones = (html: string) => [...html.matchAll(/<section[^>]*\sid="([^"]+)"/g)].map((m) => m[1]);
  const graficas = (html: string) => html.match(/<figure[^>]*\sdata-grafica[\w-]*[=\s>]/g) ?? [];
  const eventosPintados = (html: string) => html.match(/<tr[^>]*data-evento="/g) ?? [];

  function sembrar() {
    const ahora = Math.floor(Date.now() / 1000);
    const cultivo = crearCultivo(estacion.id, { nombre: "Gírgola de prueba", inicio: ahora - 86_400 }, db);
    anotar(cultivo.id, { tipo: "cosecha", peso_g: 120, texto: "Primera oleada", ts: ahora - 3600 }, db);
    // Con cámara, para que salga también su sección en «Ahora».
    guardarCamara(estacion.id, { url: "http://127.0.0.1:9/foto", periodo_min: null, desde_min: 720, hasta_min: null }, db);
    // Una receta en marcha: una fase empezada ayer, de 5 días, y la siguiente dentro de 4.
    programar(cultivo.id, { perfil: "predefinido:girgola", cuando: ahora - 86_400, fase: { nombre: "Incubación", dias: 5 } }, ahora - 90_000, db);
    programar(cultivo.id, { perfil: "predefinido:girgola", cuando: ahora + 4 * 86_400, fase: { nombre: "Fructificación", dias: null } }, ahora, db);
    for (let i = 0; i < 30; i++) {
      anotarEvento(estacion.id, { tipo: "reinicio", gravedad: "info", mensaje: `evento ${i}` }, ahora - 7200 - i * 60, db);
    }
    return cultivo;
  }

  it("Ahora: el estado, las acciones y el cultivo; ni gráficas, ni eventos, ni configuración", async () => {
    const cultivo = sembrar();
    const html = await panel();
    expect(secciones(html)).toEqual(DE_CADA_PAGINA.ahora);
    expect(html).toContain("<h1>caja1</h1>");
    expect(html).toContain("data-medidas");
    expect(html).toContain("data-actuadores");
    // Acciones: pausar sin el párrafo que lo explica, el interruptor de servicio y «Anotar»,
    // que abre el panel de anotar del cultivo.
    expect(html).toContain(">Pausar 10 min</button>");
    expect(html).not.toContain("Para cosechar o limpiar");
    expect(html).toContain(">Poner fuera de servicio…</button>");
    expect(html).not.toContain("Si la caja está montada pero no la usas");
    expect(html).toMatch(new RegExp(`<a[^>]*href="/cultivos/${cultivo.id}\\?panel=anotar"[^>]*>Anotar</a>`));
    // Cultivo: nombre, día y cosecha.
    expect(html).toContain('data-cultivo="Gírgola de prueba"');
    expect(html).toMatch(/Día 1 · [^<]*120 g/);
    const fases = (/<p[^>]*data-linea-de-tiempo="true">([\s\S]*?)<\/p>/.exec(html)?.[1] ?? "").replace(/<[^>]+>/g, "");
    expect(fases).toMatch(/^Fase: Incubación, día \d de 5[^.]*\. Siguiente: Fructificación, el \d/);

    // Lo demás, en sus subsecciones.
    expect(graficas(html)).toHaveLength(0);
    expect(html).not.toContain('aria-label="Periodo"');
    expect(html).not.toContain("exportar.csv");
    expect(eventosPintados(html)).toHaveLength(0);
    for (const id of ["historico", "diagnostico", "consignas", "instalacion", "firmware", "nombre", "placa", "alertas", "quitar", "token", "plazas", "eventos"]) {
      expect(html, id).not.toContain(`id="${id}"`);
    }
    // Ni identidad, ni derivadas, ni diagnóstico, ni nada del modo de antes.
    expect(html).not.toContain(estacion.mac);
    expect(html).not.toContain("<dt>VPD<");
    expect(html).not.toContain("En marcha desde hace");
    expect(html).not.toContain("pie-profundidad");
    expect(html).not.toContain("vista=");
  });

  it("cada subsección pinta las suyas, en el orden de la lista", async () => {
    sembrar();
    guardarToken(estacion.id, "un-token-cualquiera", db);
    // «Riego», «CO₂» y las sondas del agua, solo en la caja que los lleva.
    for (const p of PAGINAS_ESTACION) expect(secciones(await panel({}, p.id)), p.id).toEqual(DE_CADA_PAGINA[p.id].filter((s) => s !== "riego" && s !== "co2" && s !== "agua"));
  });

  it("la cabecera dice el estado general de la caja en las siete subsecciones", async () => {
    for (const p of PAGINAS_ESTACION) {
      const html = await panel({}, p.id);
      expect(html, p.id).toMatch(/data-estado-general="(bien|aviso|grave|parada|sin-datos)"/);
    }
  });

  it("las pestañas de la cabecera son las 7, de Ahora a Registro, con la actual marcada y sus vecinas para ← y →", async () => {
    const pestanas = (html: string) => {
      const nav = /<header[^>]*data-cabecera-seccion[\s\S]*?<nav[^>]*aria-label="Subsecciones de la estación" data-pestanas="true">([\s\S]*?)<\/nav>/.exec(html)?.[1] ?? "";
      return [...nav.matchAll(/<li data-pestana="([^"]+)"><a([^>]*)>([^<]+)<\/a>/g)].map((m) => ({
        id: m[1],
        href: /href="([^"]+)"/.exec(m[2])?.[1],
        actual: m[2].includes('aria-current="page"'),
        anterior: m[2].includes("data-pestana-anterior"),
        siguiente: m[2].includes("data-pestana-siguiente"),
        titulo: m[3],
      }));
    };
    const base = `/estaciones/${estacion.id}`;
    const orden = ["ahora", "historico", "diagnostico", "mantenimiento", "configuracion", "composicion", "registro"];
    for (const [i, p] of PAGINAS_ESTACION.entries()) {
      const html = await panel({}, p.id);
      const todas = pestanas(html);
      expect(todas.map((t) => [t.titulo, t.href]), p.id).toEqual([
        ["Ahora", base],
        ["Histórico", `${base}/historico`],
        ["Diagnóstico", `${base}/diagnostico`],
        ["Mantenimiento", `${base}/mantenimiento`],
        ["Configuración", `${base}/configuracion`],
        ["Placa y composición", `${base}/composicion`],
        ["Registro", `${base}/registro`],
      ]);
      expect(todas.filter((t) => t.actual).map((t) => t.id), p.id).toEqual([p.id]);
      expect(todas.filter((t) => t.anterior).map((t) => t.id), p.id).toEqual(i > 0 ? [orden[i - 1]] : []);
      expect(todas.filter((t) => t.siguiente).map((t) => t.id), p.id).toEqual(i < orden.length - 1 ? [orden[i + 1]] : []);
      expect(html).toContain(`data-pagina="${p.id}"`);
      // Ni la navegación lateral ni las dos mitades de antes.
      expect(html).not.toContain("data-area=");
    }
  });

  it("Diagnóstico: la identidad de la placa, las medidas derivadas y el pie de diagnóstico", async () => {
    const html = await panel({}, "diagnostico");
    expect(secciones(html)).toEqual(["diagnostico", "placa"]);
    // Sin migas: la cabecera de la estación, con sus pestañas, ya dice dónde se está.
    expect(html).not.toContain('aria-label="Migas de pan"');
    const diagnostico = /<section id="diagnostico"[^>]*>([\s\S]*?)<\/section>/.exec(html)?.[1] ?? "";
    expect(diagnostico).toContain("<h2>Diagnóstico</h2>");
    // Identidad: dirección, MAC, firmware y origen.
    const identidad = /<p[^>]*data-identidad="true">([\s\S]*?)<\/p>/.exec(diagnostico)?.[1] ?? "";
    expect(identidad).toBe(`${estacion.direccion} · ${estacion.mac} · firmware ${sim.estacion.info().version} · alta manual`);
    // La tarjeta de estado entera: VPD, punto de rocío y el pie con el diagnóstico.
    expect(diagnostico).toContain("<dt>VPD<");
    expect(diagnostico).toContain("Punto de rocío");
    expect(diagnostico).toContain("En marcha desde hace");
    expect(diagnostico).toContain(`href="/estaciones/${estacion.id}/composicion"`);
    // Ni gráficas ni el panel derecho; a la placa, solo la ráfaga de sus ajustes, una vez (con caché).
    expect(graficas(html)).toHaveLength(0);
    expect(html).not.toContain("data-botones-panel");
    expect(await panel({ panel: "consignas" }, "diagnostico")).not.toMatch(/<aside[^>]*data-panel=/);
    expect(peticiones.filter((p) => p.includes("/api/ajustes"))).toEqual(["GET /api/ajustes"]);
    const { generateMetadata } = await import("@/app/estaciones/[id]/diagnostico/page");
    expect(await generateMetadata({ params: Promise.resolve({ id: String(estacion.id) }) })).toEqual({ title: "Diagnóstico · caja1 · Estaciones" });
  });

  it("Histórico: siempre con el selector de rango, sus gráficas con el VPD y el suelo, la actividad y el CSV", async () => {
    const html = await panel({}, "historico");
    expect(secciones(html)).toEqual(["historico"]);
    expect(graficas(html)).toHaveLength(5);
    expect(html).toContain("Humedad del suelo");
    expect(html).toContain("Déficit de presión de vapor");
    expect(html).toMatch(/<div[^>]*id="actividad">/);
    expect(html).toContain(`href="/estaciones/${estacion.id}/exportar.csv"`);
    const rangos = (h: string) => [...(/<nav[^>]*aria-label="Periodo"[^>]*>([\s\S]*?)<\/nav>/.exec(h)?.[1] ?? "").matchAll(/<a([^>]*)>/g)].map((m) => m[1].replace(/&amp;/g, "&"));
    const base = `/estaciones/${estacion.id}/historico`;
    expect(rangos(html).map((a) => /href="([^"]+)"/.exec(a)?.[1])).toEqual([base, ...["7d", "30d", "90d", "1a"].map((r) => `${base}?rango=${r}`)]);
    expect(rangos(html).filter((a) => a.includes('aria-current="page"')).map((a) => /href="([^"]+)"/.exec(a)?.[1])).toEqual([base]);
    // El rango elegido se marca y los enlaces no llevan nada más.
    const siete = await panel({ rango: "7d" }, "historico");
    expect(rangos(siete).filter((a) => a.includes('aria-current="page"')).map((a) => /href="([^"]+)"/.exec(a)?.[1])).toEqual([`${base}?rango=7d`]);
    expect(siete).not.toContain("vista=");
    // Un rango que no existe vale como 24 h.
    expect(rangos(await panel({ rango: "2y" }, "historico")).filter((a) => a.includes('aria-current="page"'))).toHaveLength(1);
  });

  it("desde Ahora e Histórico, el panel derecho abre una sección de configuración o de mantenimiento sin salir", async () => {
    const base = `/estaciones/${estacion.id}`;
    const ahora = await panel();
    // Los botones van en las acciones de la cabecera.
    const acciones = /<div[^>]*data-cabecera-acciones="true">([\s\S]*?)<\/div>/.exec(ahora)?.[1] ?? "";
    const botones = /<span[^>]*data-botones-panel[^>]*>([\s\S]*?)<\/span>/.exec(acciones)?.[1] ?? "";
    expect([...botones.matchAll(/href="([^"]+)"[^>]*>([^<]+)</g)].map((m) => [m[2], m[1]])).toEqual([
      // En el orden de BOTONES_DE_PANEL: primero lo que más se cambia.
      ["Consignas", `${base}?panel=consignas`],
      ["Instalación", `${base}?panel=instalacion`],
      ["Mantenimiento", `${base}?panel=mantenimiento`],
    ]);
    expect(ahora).not.toMatch(/<aside[^>]*data-panel=/);

    const conPanel = await panel({ panel: "consignas" });
    const lateral = /<aside[^>]*data-panel=[^>]*>([\s\S]*?)<\/aside>/.exec(conPanel)?.[1] ?? "";
    expect(conPanel).toMatch(/<aside[^>]*data-panel="consignas"/);
    expect(lateral).toContain('<section id="consignas"');
    expect(lateral).toContain(">caja1</p>");
    // Cerrar vuelve a la misma subsección, sin el parámetro; la página sigue debajo.
    expect(lateral).toMatch(new RegExp(`href="${base}"[^>]*data-cierra-panel|data-cierra-panel[^>]*href="${base}"`));
    expect(secciones(conPanel)).toEqual(["ahora", "pausa", "servicio", "cultivo", "consignas"]);
    // También desde el histórico, conservando su rango.
    const enHistorico = await panel({ panel: "mantenimiento", rango: "7d" }, "historico");
    expect(enHistorico).toMatch(/<aside[^>]*data-panel="mantenimiento"/);
    expect(enHistorico).toContain("data-botones-panel");
    const cerrar = (/<a[^>]*data-cierra-panel[^>]*>/.exec(enHistorico)?.[0] ?? "").replace(/&amp;/g, "&");
    expect(cerrar).toContain(`href="${base}/historico?rango=7d"`);
    // Los demás que se pueden abrir, por su enlace.
    for (const p of ["firmware", "nombre"]) {
      expect(await panel({ panel: p }), p).toMatch(new RegExp(`<aside[^>]*data-panel="${p}"`));
    }

    // Lo que no es una sección que se pueda abrir, o no la tiene la estación, no abre nada.
    for (const p of ["quitar", "eventos", "ahora", "plazas", "no-existe", "token"]) {
      expect(await panel({ panel: p }), p).not.toMatch(/<aside[^>]*data-panel=/);
    }
    // Y en las demás subsecciones no hay panel ni botones.
    for (const p of ["diagnostico", "mantenimiento", "configuracion", "registro"] as const) {
      const html = await panel({ panel: "consignas" }, p);
      expect(html, p).not.toMatch(/<aside[^>]*data-panel=/);
      expect(html, p).not.toContain("data-botones-panel");
    }
  });

  it("las anclas de cuando el panel era una sola página llevan a su subpágina", async () => {
    // El ancla no llega al servidor: la primera subpágina lleva la tabla y un componente cliente redirige.
    const { RedirigirAncla } = await import("@/app/componentes/redirigir-ancla");
    expect(typeof RedirigirAncla).toBe("function");
    const destinos = Object.fromEntries(
      SECCIONES_ESTACION.map((s) => [s.id, rutaSeccion(estacion.id, s.id)] as const).filter(([, r]) => r !== rutaPagina(estacion.id, "ahora")),
    );
    expect(destinos).toMatchObject({
      consignas: `/estaciones/${estacion.id}/configuracion`,
      firmware: `/estaciones/${estacion.id}/mantenimiento`,
      historico: `/estaciones/${estacion.id}/historico`,
      eventos: `/estaciones/${estacion.id}/registro`,
      diagnostico: `/estaciones/${estacion.id}/diagnostico`,
      plazas: `/estaciones/${estacion.id}/configuracion`,
    });
    expect(destinos).not.toHaveProperty("cultivo");
    expect(destinos).not.toHaveProperty("pausa");
  });

  it("Registro: los últimos arranques de la placa, del más nuevo al más viejo", async () => {
    sim.estacion.paso(7200);
    sim.estacion.reiniciar("perro_guardian");
    let html = await panel({}, "registro");
    expect(secciones(html)).toContain("arranques");
    await recolector().registrosLeidos();
    html = await panel({}, "registro");
    const tabla = (h: string) => /data-arranques="true"[^>]*>([\s\S]*?)<\/table>/.exec(h)?.[1] ?? "";
    const numeros = (h: string) => [...tabla(h).matchAll(/data-arranque="(\d+)"/g)].map((m) => m[1]);
    expect(numeros(html)).toEqual(["2", "1"]);
    expect(tabla(html)).toContain("perro guardián (el firmware se colgó)");
    expect(tabla(html)).toContain("en marcha");
    expect(tabla(html)).toContain("2 h o más");
    expect(html).toContain("2 arranques desde que guarda el registro.");
    // Es una tabla de datos: se ordena y se filtra por motivo desde la URL, con el prefijo `arranques-`.
    expect(tabla(html)).toContain(`href="/estaciones/${estacion.id}/registro?arranques-orden=n.asc#arranques"`);
    expect(html).toMatch(/<select[^>]*name="arranques-filtro-motivo"/);
    expect(numeros(await panel({ "arranques-orden": "n.asc" }, "registro"))).toEqual(["1", "2"]);
    expect(numeros(await panel({ "arranques-filtro-motivo": "perro_guardian" }, "registro"))).toEqual(["2"]);
    // Solo en su subsección.
    expect(secciones(await panel())).not.toContain("arranques");
  });

  it("con dos cultivos en la caja Ahora los lista los dos y dice cuál manda; las plazas se cambian en Configuración", async () => {
    const ahora = Math.floor(Date.now() / 1000);
    crearCultivo(estacion.id, { nombre: "Bloque A", inicio: ahora - 3 * 86_400 }, db);
    const uno = await panel();
    const cultivo = (html: string) => /<section[^>]*\sid="cultivo"[^>]*>([\s\S]*?)<\/section>/.exec(html)?.[1] ?? "";
    expect(cultivo(uno)).toContain('data-cultivo="Bloque A"');
    expect(cultivo(uno)).not.toContain("data-manda");
    expect(cultivo(uno)).toContain("Queda una plaza libre");
    expect(uno).not.toContain('data-formulario="plazas"');

    crearCultivo(estacion.id, { nombre: "Bloque B", inicio: ahora - 86_400 }, db);
    const dos = cultivo(await panel());
    expect(dos).toContain("data-comparten-caja");
    expect([...dos.matchAll(/data-cultivo="([^"]+)"/g)].map((m) => m[1])).toEqual(["Bloque A", "Bloque B"]);
    expect((dos.match(/data-manda/g) ?? []).length).toBe(1);
    expect(dos).toContain("sus 2 plazas ocupadas");
    expect(dos).not.toContain('data-formulario="plazas"');
    const plazas = /<section[^>]*\sid="plazas"[^>]*>([\s\S]*?)<\/section>/.exec(await panel({}, "configuracion"))?.[1] ?? "";
    expect(plazas).toContain('data-formulario="plazas"');
  });

  it("Ahora solo lee de la placa los ajustes (la ráfaga de la caja), con caché; Configuración y Composición usan esa misma lectura, y Diagnóstico y Registro la ficha", async () => {
    // El primer sondeo es del recolector (aquí no hay sondeo periódico en marcha), no del panel.
    await panel();
    // Ese primer sondeo lee además el registro de arranques, en segundo plano.
    await recolector().registrosLeidos();
    // Con la capacidad `composicion`, en la misma lectura de la caché, una detrás de otra.
    expect(peticiones.filter((p) => /ajustes|composicion/.test(p))).toEqual(["GET /api/ajustes", "GET /api/composicion"]);
    peticiones.length = 0;

    await panel();
    await panel({ rango: "7d" }, "historico");
    const conPlaca = ["configuracion", "composicion", "diagnostico", "registro"];
    for (const p of PAGINAS_ESTACION) if (!conPlaca.includes(p.id)) await panel({}, p.id);
    expect(peticiones).toEqual([]);
    await panel({}, "configuracion");
    // Los ajustes ya están en la caché. Lo que falta es si la caja tiene contraseña («Contraseña de la caja»), con su propia caché de un minuto.
    expect(peticiones).toEqual(["GET /api/info"]);
    // Y la caché vale para los dos: otro refresco no pregunta nada.
    peticiones.length = 0;
    await panel({}, "configuracion");
    expect(peticiones).toEqual([]);
    // «Composición» usa esa misma caché y, además, la de la ficha de la placa.
    await panel({}, "composicion");
    expect(peticiones).toEqual(["GET /api/placa"]);
    peticiones.length = 0;
    await panel({}, "composicion");
    expect(peticiones).toEqual([]);
    // «Chip, red y diagnóstico» y «Salud» usan la misma ficha, ya en la caché.
    await panel({}, "diagnostico");
    await panel({}, "registro");
    expect(peticiones).toEqual([]);
  });

  it("Configuración: la instalación va abierta como las demás y cada panel del acordeón lleva su valor actual", async () => {
    // El primer panel hace que el recolector sondee: el estado y las consignas ya están en su instantánea.
    await panel();
    const html = await panel({}, "configuracion");
    const paneles = [...html.matchAll(/<details\b([^>]*data-plegable="([^"]+)"[^>]*)>\s*<summary[^>]*>([\s\S]*?)<\/summary>/g)].map((m) => ({
      id: m[2],
      estrecho: m[1].includes("data-solo-estrecho"),
      resumen: /<span[^>]*data-resumen-plegable[^>]*>([^<]*)<\/span>/.exec(m[3])?.[1] ?? null,
    }));
    expect(paneles.map((p) => p.id)).toEqual(["consignas", "funciones", "plazas", "instalacion", "conectar-camara", "alertas-caja", "nombre", "clave", "entregar", "quitar"]);
    // Ninguno va plegado en escritorio: todos son paneles del acordeón del móvil, cada uno con su resumen.
    expect(paneles.every((p) => p.estrecho)).toBe(true);
    for (const p of paneles) expect(p.resumen, p.id).toBeTruthy();
    const resumen = Object.fromEntries(paneles.map((p) => [p.id, p.resumen]));
    expect(resumen.consignas).toMatch(/^HR [\d,]+ % · CO₂ [\d.,]+ ppm · [\d,]+ °C$/);
    expect(resumen.plazas).toBe("2 plazas");
    expect(resumen.funciones).toBe("luz de 08:00 a 20:00 · aire 120 s cada 30 min · bomba hasta 4 llenados al día");
    // Lo que lleva la caja, con lo que falta: así se ve que la sonda del sustrato está aquí.
    expect(resumen.instalacion).toBe("con calentador · sin flotador ni sonda del sustrato");
    expect(resumen["alertas-caja"]).toBe("avisa de todo");
    expect(resumen.nombre).toBe("caja1");
    // La instalación sigue en el índice lateral, como las demás.
    const indice = /<nav[^>]*aria-label="Secciones de la configuración"[^>]*>([\s\S]*?)<\/nav>/.exec(html)?.[1] ?? "";
    expect(indice).toContain('href="#instalacion"');
  });

  it("Placa y composición: en el móvil, un acordeón con «Salidas» y «Sensores» abiertas y el resumen de cada panel", async () => {
    await panel();
    const html = await panel({}, "composicion");
    const paneles = [...html.matchAll(/<details\b([^>]*data-plegable="([^"]+)"[^>]*)>\s*<summary[^>]*>([\s\S]*?)<\/summary>/g)].map((m) => ({
      id: m[2],
      estrecho: m[1].includes("data-solo-estrecho"),
      abierto: /\sopen(=|\s|$)/.test(m[1]),
      resumen: /<span[^>]*data-resumen-plegable[^>]*>([^<]*)<\/span>/.exec(m[3])?.[1] ?? null,
    }));
    // El orden y los `id` de siempre (son anclas publicadas).
    expect(paneles.map((p) => p.id)).toEqual(["salidas", "sensores", "piezas", "esquema", "cambios", "correccion", "consumo"]);
    // Las de consulta rara van plegadas también en escritorio (`SECCIONES_PLEGADAS`).
    expect(paneles.filter((p) => !p.estrecho).map((p) => p.id)).toEqual(["esquema", "cambios", "correccion", "consumo"]);
    expect(paneles.filter((p) => p.abierto).map((p) => p.id)).toEqual(["salidas", "sensores"]);
    for (const p of paneles) expect(p.resumen, p.id).toBeTruthy();
    const resumen = Object.fromEntries(paneles.map((p) => [p.id, p.resumen]));
    // Lo que ya está en el contexto: la placa leída una vez, lo que guarda la web y el estado.
    expect(resumen.salidas).toMatch(/^4 salidas · (\d+ encendidas?|ninguna encendida)$/);
    expect(resumen.sensores).toBe("SHT45, SCD40 y sonda de humedad del suelo 1 responden");
    expect(resumen.piezas).toMatch(/^(\d+ sin declarar|todo declarado)$/);
    expect(resumen.esquema).toMatch(/^\d+ cables$/);
    expect(resumen.cambios).toBe("ninguno apuntado");
    expect(resumen.correccion).toBe("sin corrección");
    expect(resumen.consumo).toBe("0 de 4 salidas con potencia");
    // El índice lateral lleva las siete, también las plegadas.
    const indice = /<nav[^>]*aria-label="Secciones de la placa"[^>]*>([\s\S]*?)<\/nav>/.exec(html)?.[1] ?? "";
    expect([...indice.matchAll(/data-indice="([^"]+)"/g)].map((m) => m[1])).toEqual(paneles.map((p) => p.id));
  });

  it("«Alertas de esta caja»: Configuración enseña lo callado con «Volver a avisar» en un formulario, y Diagnóstico lo dice", async () => {
    const { callarRegla } = await import("@/lib/alertas-calladas");
    const seccion = (h: string) => /<section[^>]*\sid="alertas-caja"[^>]*>([\s\S]*?)<\/section>/.exec(h)?.[1] ?? "";
    let html = seccion(await panel({}, "configuracion"));
    expect(html).toContain("data-sin-calladas");
    expect(html).not.toContain("<form");
    expect(await panel({}, "diagnostico")).not.toContain("data-calladas");

    callarRegla(estacion.id, "wifi_debil", { ahora_s: Date.UTC(2026, 11, 1, 10, 0, 0) / 1000, nota: "señal WiFi débil: -86 dBm", db });
    callarRegla(estacion.id, "sustrato_caliente", { ahora_s: Date.UTC(2026, 11, 2, 10, 0, 0) / 1000, db });
    html = seccion(await panel({}, "configuracion"));
    expect(html).toContain('data-alertas-calladas="2"');
    expect([...html.matchAll(/data-callada="([^"]+)"/g)].map((m) => m[1])).toEqual(["wifi_debil", "sustrato_caliente"]);
    expect(html).toContain("Señal WiFi débil");
    expect(html).toContain("Entonces decía: «señal WiFi débil: -86 dBm»");
    expect(html).toMatch(/No avisa desde el <time[^>]*>1 dic/);
    // Sin JavaScript: cada «Volver a avisar» es un formulario con su caja y su regla.
    expect(html.match(/<form/g)).toHaveLength(2);
    expect(html).toContain(`<input type="hidden" name="estacion_id" value="${estacion.id}"/><input type="hidden" name="regla" value="wifi_debil"/>`);
    expect(html).toContain('aria-label="Volver a avisar de «Señal WiFi débil» en caja1"');

    const diagnostico = await panel({}, "diagnostico");
    expect(diagnostico).toMatch(/data-calladas="2"[^>]*>Esta caja no avisa de: «Señal WiFi débil», «Sustrato demasiado caliente»\./);
    expect(diagnostico).toContain(`href="/estaciones/${estacion.id}/configuracion#alertas-caja"`);
  });

  it("Registro: las alertas resueltas, en una tabla de 10 por página que se busca, se filtra por gravedad y se ordena", async () => {
    const insertar = db.prepare(
      "INSERT INTO alertas (estacion_id, regla, clave, estado, gravedad, titulo, mensaje, desde, activada_en, resuelta_en) VALUES (?, ?, '', 'resuelta', ?, ?, ?, ?, ?, ?)",
    );
    const T = 1_790_000_000;
    // 12 resueltas: la n-ésima, activada a las T + n h y resuelta n min después; las pares, graves.
    for (let n = 1; n <= 12; n++) {
      const regla = n % 2 === 0 ? "reinicio" : "humedad";
      const titulo = n % 2 === 0 ? `reinicio por perro guardián ${n}` : `humedad fuera de consigna ${n}`;
      insertar.run(estacion.id, regla, n % 2 === 0 ? "grave" : "aviso", titulo, `Mensaje ${n}`, T + n * 3600, T + n * 3600, T + n * 3600 + n * 60);
    }
    const seccion = (h: string) => /<section[^>]*\sid="alertas"[^>]*>([\s\S]*?)<\/section>/.exec(h)?.[1] ?? "";
    const filas = (h: string) => [...h.matchAll(/data-alerta="(\d+)"/g)].map((m) => Number(m[1]));
    const registro = async (p: Record<string, string>) => seccion(await panel(p, "registro"));
    const html = await registro({});
    // Lo que enseñaba la lista: el título, el mensaje, cuándo saltó y cuándo se resolvió; ahora también cuánto duró.
    expect(html).toMatch(/<caption[^>]*>Alertas resueltas<\/caption>/);
    expect(html).toMatch(/Humedad fuera de consigna 11<span[^>]*>Mensaje 11<\/span>/);
    expect(html).toContain(`<time dateTime="${new Date((T + 11 * 3600) * 1000).toISOString()}">`);
    expect(html).toContain(`<time dateTime="${new Date((T + 11 * 3600 + 660) * 1000).toISOString()}">`);
    expect(html).toContain(">11 min<");
    expect(html).toContain('data-regla="humedad"');
    // De la última resuelta a la primera, 10 por página.
    expect(filas(html)).toEqual([12, 11, 10, 9, 8, 7, 6, 5, 4, 3]);
    expect(html).toContain("Del 1 al 10 de 12");
    expect(html).toContain(`href="/estaciones/${estacion.id}/registro?alertas-pagina=2#alertas"`);
    expect(filas(await registro({ "alertas-pagina": "2" }))).toEqual([2, 1]);
    expect(filas(await registro({ "alertas-orden": "duracion.asc" })).slice(0, 3)).toEqual([1, 2, 3]);
    expect(filas(await registro({ "alertas-filtro-gravedad": "grave" }))).toEqual([12, 10, 8, 6, 4, 2]);
    expect(filas(await registro({ "alertas-buscar": "mensaje 7" }))).toEqual([7]);
    // Sus parámetros no tocan los de la tabla de arranques, y al revés.
    const conOtra = await registro({ "arranques-orden": "n.asc" });
    expect(conOtra).toContain(`href="/estaciones/${estacion.id}/registro?arranques-orden=n.asc&amp;alertas-pagina=2#alertas"`);
    expect(conOtra).toMatch(/<input type="hidden" name="arranques-orden" value="n.asc"\/>/);
  });

  it("solo Registro consulta las alertas resueltas", async () => {
    const alertas = await import("@/lib/alertas");
    const espia = vi.spyOn(alertas, "alertasResueltas");
    try {
      for (const p of PAGINAS_ESTACION) if (p.id !== "registro") await panel({}, p.id);
      expect(espia).not.toHaveBeenCalled();
      await panel({}, "registro");
      expect(espia).toHaveBeenCalled();
    } finally {
      espia.mockRestore();
    }
  });

  it("entre todas las subsecciones: todas las secciones, cinco gráficas, 20 eventos en Registro y los grupos con su título", async () => {
    sembrar();
    guardarToken(estacion.id, "un-token-cualquiera", db);
    const html = await entero();
    expect(secciones(html)).toEqual(Object.values(DE_CADA_PAGINA).flat().filter((id) => id !== "riego" && id !== "co2" && id !== "agua")); // Sin bomba de riego, válvula de CO₂ ni sondas del agua, sin sus secciones.
    // Las cinco del histórico (con la del suelo) y la de la señal WiFi de «Salud», en «Registro».
    expect(graficas(html)).toHaveLength(6);
    expect(html).toMatch(/<nav[^>]*aria-label="Periodo"[^>]*>/);
    expect(html).toContain("exportar.csv");
    expect(html).toContain(`href="/informes#estacion-${estacion.id}"`);
    expect(html).toContain(`${estacion.direccion} · ${estacion.mac} · firmware`);
    expect(html).toContain("<dt>VPD<");
    expect(html).toContain("En marcha desde hace");
    const registro = await panel({}, "registro");
    expect(eventosPintados(registro)).toHaveLength(EVENTOS_EN_PANEL);
    expect(eventosPintados(html)).toHaveLength(EVENTOS_EN_PANEL);
    expect(registro).toMatch(new RegExp(`<a [^>]*href="/estaciones/${estacion.id}/eventos"[^>]*>Ver los 3\\d eventos</a>`));
    expect(html).toContain("Ahora no hay ninguna alerta activa en esta estación.");
    expect(html).not.toContain("pie-profundidad");
    expect(html).not.toContain("un-token-cualquiera");

    // Los grupos, cada uno en su subsección, con su título donde lo llevan.
    expect([...html.matchAll(/<div[^>]*\sdata-grupo="([^"]+)"[^>]*role="group"/g)].map((m) => m[1])).toEqual(
      PAGINAS_ESTACION.flatMap((p) => GRUPOS_ESTACION.filter((g) => p.grupos.includes(g.id)).map((g) => g.id)),
    );
    // El que se llama como su subsección («Configuración» bajo la pestaña «Configuración») no lo
    // repite a la vista: lo lleva solo para los lectores de pantalla.
    expect([...html.matchAll(/<p[^>]*\sid="grupo-[\w-]+"[^>]*>([^<]+)</g)].map((m) => m[1])).toEqual(["Acciones", "Zona de peligro"]);
    expect(html).toContain('data-grupo="configuracion" role="group" aria-label="Configuración"');
    // «Quitar» está en Configuración, en la zona de peligro.
    const quitar = /<section id="quitar">([\s\S]*?)<\/section>/.exec(html)?.[1] ?? "";
    expect(quitar).toContain(`href="/estaciones/${estacion.id}/quitar"`);
    // «Preparar para entregar», junto a «Quitar», lleva a su página.
    const entregar = /<section id="entregar">([\s\S]*?)<\/section>/.exec(html)?.[1] ?? "";
    expect(entregar).toContain(`href="/estaciones/${estacion.id}/entregar"`);
  });

  it("sin token que pedir ni guardado, ni la sección ni un enlace a ella", async () => {
    const html = await entero();
    expect([...secciones(html)].sort()).toEqual(ids(seccionesDe({ token: false, anotar: false, riego: false, co2: false, agua: false, camara: false })).sort());
    expect(secciones(await panel({}, "configuracion"))).toEqual(DE_CADA_PAGINA.configuracion.filter((id) => id !== "token"));
    expect(html).not.toContain('href="#token"');
    expect(html).not.toContain('href="#anotar"');
  });

  it("sin migas, y título de pestaña con el nombre, también en eventos y quitar", async () => {
    // Sin migas en ninguna subsección: la cabecera, con el nombre y las pestañas, ya dice dónde se está.
    expect(await panel()).not.toContain('aria-label="Migas de pan"');
    expect(await panel({}, "historico")).not.toContain('aria-label="Migas de pan"');
    const params = Promise.resolve({ id: String(estacion.id) });
    const { generateMetadata } = await import("@/app/estaciones/[id]/page");
    expect(await generateMetadata({ params })).toEqual({ title: "caja1 · Estaciones" });
    const registro = await import("@/app/estaciones/[id]/registro/page");
    expect(await registro.generateMetadata({ params })).toEqual({ title: "Registro · caja1 · Estaciones" });
    const composicion = await import("@/app/estaciones/[id]/composicion/page");
    expect(await composicion.generateMetadata({ params })).toEqual({ title: "Placa y composición · caja1 · Estaciones" });
    expect(await generateMetadata({ params: Promise.resolve({ id: "999" }) })).toEqual({ title: "Estación no encontrada" });

    const eventos = await import("@/app/estaciones/[id]/eventos/page");
    expect(await eventos.generateMetadata({ params })).toEqual({ title: "Eventos · caja1 · Estaciones" });
    const paginaEventos = renderToStaticMarkup(
      (await eventos.default({ params, searchParams: Promise.resolve({}) })) as ReactNode,
    );
    // Sin migas: la cabecera de la estación con «Registro» marcada lleva de vuelta.
    expect(paginaEventos).not.toContain('aria-label="Migas de pan"');
    expect(paginaEventos).toContain("<h1>Eventos de caja1</h1>");
    expect(paginaEventos).toMatch(/<li data-pestana="registro"><a[^>]*aria-current="page"/);

    const quitar = await import("@/app/estaciones/[id]/quitar/page");
    expect(await quitar.generateMetadata({ params })).toEqual({ title: "Quitar · caja1 · Estaciones" });
  });
});
