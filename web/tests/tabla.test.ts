// Tabla de datos compartida (src/lib/tabla.ts y src/app/componentes/tabla.tsx): el estado
// en la URL, el orden, el filtro y la paginación, lo que pinta el componente (cabeceras con
// `aria-sort`, formulario GET, enlaces que conservan los demás parámetros) y las tres
// pantallas que ya la usan: los cultivos, los eventos de una estación y las tareas hechas.

import { DatabaseSync } from "node:sqlite";
import { createElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ListaCultivos } from "@/app/componentes/lista-cultivos";
import { ListaEventos } from "@/app/componentes/lista-eventos";
import { TablaDatos, type ColumnaTabla } from "@/app/componentes/tabla";
import { TablaTareasHechas } from "@/app/componentes/tareas";
import { anotar, cerrarCultivo, crearCultivo, listarCultivos } from "@/lib/cultivos";
import { abrirBaseDeDatos } from "@/lib/db";
import { anotarEvento, listarEventos } from "@/lib/eventos";
import {
  aplicarTabla,
  clavesTabla,
  conCambio,
  enlaceTabla,
  hayFiltro,
  leerEstadoTabla,
  paginar,
  parametrosDeTabla,
  parametrosTabla,
  sentidoAlPulsar,
  type OpcionesTabla,
} from "@/lib/tabla";
import { completarTarea, crearTarea, tareasHechas } from "@/lib/tareas";

const compartida = vi.hoisted(() => ({ db: null as DatabaseSync | null }));
vi.mock("@/lib/db", async (original) => ({
  ...(await original<typeof import("@/lib/db")>()),
  db: () => compartida.db!,
}));
vi.mock("@/lib/sesion-servidor", () => ({ exigirSesion: async () => {} }));
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));
vi.mock("next/headers", () => ({ cookies: async () => ({ get: () => undefined }) }));
// La cabecera de la sección lleva las flechas entre pestañas, que usan el router.
vi.mock("next/navigation", async (original) => ({
  ...(await original<typeof import("next/navigation")>()),
  usePathname: () => "/cultivos",
  useRouter: () => ({ refresh: () => {}, push: () => {}, replace: () => {} }),
}));

const ZONA = "Europe/Madrid";
const DIA = 86_400;
const DIA1 = Date.UTC(2026, 9, 1, 10) / 1000;

interface Seta {
  id: number;
  nombre: string;
  caja: string;
  peso: number | null;
}

const SETAS: Seta[] = [
  { id: 1, nombre: "Gírgola", caja: "caja1", peso: 300 },
  { id: 2, nombre: "shiitake", caja: "caja2", peso: null },
  { id: 3, nombre: "Enoki 10", caja: "caja1", peso: 1200 },
  { id: 4, nombre: "Enoki 9", caja: "caja2", peso: 300 },
  { id: 5, nombre: "Árbol de reishi", caja: "caja1", peso: 45 },
];

const COLUMNAS: ColumnaTabla<Seta>[] = [
  { id: "nombre", titulo: "Nombre", cabeceraDeFila: true, orden: (s) => s.nombre, texto: (s) => s.nombre, celda: (s) => s.nombre },
  {
    id: "caja",
    titulo: "Caja",
    orden: (s) => s.caja,
    texto: (s) => s.caja,
    filtro: { valor: (s) => s.caja, opciones: ["caja1", "caja2"].map((c) => ({ valor: c, texto: c })), todos: "Todas" },
    celda: (s) => s.caja,
  },
  { id: "peso", titulo: "Peso", numerica: true, primero: "desc", orden: (s) => s.peso, celda: (s) => (s.peso === null ? null : `${s.peso} g`) },
  { id: "nota", titulo: "Nota", celda: () => "—" },
];

const ids = (parametros: Record<string, string | string[]>, opciones: OpcionesTabla = {}) =>
  aplicarTabla(SETAS, COLUMNAS, leerEstadoTabla(parametros, COLUMNAS, opciones)).filas.map((s) => s.id);

describe("estado de la tabla en la URL", () => {
  it("sin parámetros: el orden inicial, primera página y el tamaño por defecto", () => {
    expect(leerEstadoTabla({}, COLUMNAS)).toEqual({ orden: null, texto: "", filtros: {}, pagina: 1, porPagina: 25 });
    const inicial = { columna: "peso", sentido: "desc" } as const;
    expect(leerEstadoTabla({}, COLUMNAS, { ordenInicial: inicial, porPagina: 10 })).toMatchObject({ orden: inicial, porPagina: 10 });
  });

  it("orden=<columna> va en el sentido propio de la columna; .asc y .desc lo fijan", () => {
    expect(leerEstadoTabla({ orden: "nombre" }, COLUMNAS).orden).toEqual({ columna: "nombre", sentido: "asc" });
    expect(leerEstadoTabla({ orden: "peso" }, COLUMNAS).orden).toEqual({ columna: "peso", sentido: "desc" });
    expect(leerEstadoTabla({ orden: "peso.asc" }, COLUMNAS).orden).toEqual({ columna: "peso", sentido: "asc" });
    expect(leerEstadoTabla({ orden: "nombre.desc" }, COLUMNAS).orden).toEqual({ columna: "nombre", sentido: "desc" });
  });

  it("ignora lo que no entiende: columna que no existe o no se ordena, valores repetidos, tamaños raros", () => {
    for (const orden of ["nada", "nota", "peso.arriba", "PESO", "", ["peso"]]) {
      expect(leerEstadoTabla({ orden }, COLUMNAS).orden, String(orden)).toBeNull();
    }
    expect(leerEstadoTabla({ "filtro-caja": "caja9" }, COLUMNAS).filtros).toEqual({});
    expect(leerEstadoTabla({ "filtro-nombre": "Gírgola" }, COLUMNAS).filtros).toEqual({});
    expect(leerEstadoTabla({ "filtro-caja": "caja2" }, COLUMNAS).filtros).toEqual({ caja: "caja2" });
    expect(leerEstadoTabla({ pagina: "0", por: "7" }, COLUMNAS)).toMatchObject({ pagina: 1, porPagina: 25 });
    expect(leerEstadoTabla({ pagina: "-3" }, COLUMNAS).pagina).toBe(1);
    expect(leerEstadoTabla({ pagina: "3", por: "50" }, COLUMNAS)).toMatchObject({ pagina: 3, porPagina: 50 });
    expect(leerEstadoTabla({ pagina: ["2"], por: ["50"], buscar: ["x"] }, COLUMNAS)).toMatchObject({ pagina: 1, porPagina: 25, texto: "" });
    // Sin paginar, `por` no manda.
    expect(leerEstadoTabla({ por: "10" }, COLUMNAS, { porPagina: 0 }).porPagina).toBe(0);
    expect(leerEstadoTabla({ buscar: `  dos   palabras ${"x".repeat(200)}` }, COLUMNAS).texto).toHaveLength(100);
  });

  it("con prefijo, cada tabla lee solo sus parámetros", () => {
    const parametros = { orden: "peso", "b-orden": "nombre", "b-buscar": "eno", "b-filtro-caja": "caja1", "b-pagina": "2" };
    expect(leerEstadoTabla(parametros, COLUMNAS)).toMatchObject({ orden: { columna: "peso" }, texto: "", filtros: {}, pagina: 1 });
    expect(leerEstadoTabla(parametros, COLUMNAS, { prefijo: "b" })).toMatchObject({
      orden: { columna: "nombre", sentido: "asc" },
      texto: "eno",
      filtros: { caja: "caja1" },
      pagina: 2,
    });
    expect(clavesTabla("b").filtro("caja")).toBe("b-filtro-caja");
    expect(parametrosDeTabla(parametros)).toEqual({ orden: "peso" });
    expect(parametrosDeTabla(parametros, "b")).toEqual({ "b-orden": "nombre", "b-buscar": "eno", "b-filtro-caja": "caja1", "b-pagina": "2" });
    expect(parametrosDeTabla({ desde: "qr", estacion: "3", orden: ["a", "b"], buscar: "" })).toEqual({});
  });

  it("los parámetros de un estado omiten lo que vale lo de por defecto, y leerlos devuelve el mismo estado", () => {
    const opciones: OpcionesTabla = { ordenInicial: { columna: "peso", sentido: "desc" }, porPagina: 10 };
    const inicial = leerEstadoTabla({}, COLUMNAS, opciones);
    expect(Object.values(parametrosTabla(inicial, COLUMNAS, opciones)).filter((v) => v !== undefined)).toEqual([]);
    const casos = [
      { orden: "peso.asc" },
      { orden: "nombre" },
      { orden: "nombre.desc", buscar: "enoki 9", "filtro-caja": "caja2", pagina: "4", por: "50" },
    ];
    for (const caso of casos) {
      const estado = leerEstadoTabla(caso, COLUMNAS, opciones);
      const escritos = Object.fromEntries(Object.entries(parametrosTabla(estado, COLUMNAS, opciones)).filter(([, v]) => v !== undefined));
      expect(escritos).toEqual(caso);
      expect(leerEstadoTabla(escritos as Record<string, string>, COLUMNAS, opciones)).toEqual(estado);
    }
  });

  it("los enlaces conservan los demás parámetros de la página (panel, otra tabla, cualquier otro) y el ancla", () => {
    const parametros = { desde: "qr", panel: "consignas", estacion: "3", "b-orden": "peso", pagina: "3", buscar: "eno" };
    const estado = leerEstadoTabla(parametros, COLUMNAS);
    const enlace = enlaceTabla("/cultivos", parametros, conCambio(estado, { orden: { columna: "peso", sentido: "desc" } }), COLUMNAS, {}, "cerrados");
    const url = new URL(enlace, "http://x");
    expect(url.pathname).toBe("/cultivos");
    expect(url.hash).toBe("#cerrados");
    // Cambiar el orden vuelve a la primera página y no toca el filtro.
    expect(Object.fromEntries(url.searchParams)).toEqual({
      desde: "qr",
      panel: "consignas",
      estacion: "3",
      "b-orden": "peso",
      buscar: "eno",
      orden: "peso",
    });
    // Pasar de página conserva el orden y el filtro.
    const pagina2 = new URL(enlaceTabla("/t", { orden: "peso", buscar: "eno" }, { ...leerEstadoTabla({ orden: "peso", buscar: "eno" }, COLUMNAS), pagina: 2 }, COLUMNAS), "http://x");
    expect(Object.fromEntries(pagina2.searchParams)).toEqual({ orden: "peso", buscar: "eno", pagina: "2" });
  });

  it("pulsar una cabecera: su sentido propio, o el contrario si ya manda", () => {
    const [nombre, , peso] = COLUMNAS;
    const sin = leerEstadoTabla({}, COLUMNAS);
    expect(sentidoAlPulsar(sin, nombre)).toBe("asc");
    expect(sentidoAlPulsar(sin, peso)).toBe("desc");
    expect(sentidoAlPulsar(leerEstadoTabla({ orden: "peso" }, COLUMNAS), peso)).toBe("asc");
    expect(sentidoAlPulsar(leerEstadoTabla({ orden: "peso" }, COLUMNAS), nombre)).toBe("asc");
    expect(hayFiltro(sin)).toBe(false);
    expect(hayFiltro(leerEstadoTabla({ buscar: "a" }, COLUMNAS))).toBe(true);
    expect(hayFiltro(leerEstadoTabla({ "filtro-caja": "caja1" }, COLUMNAS))).toBe(true);
  });
});

describe("ordenar, filtrar y paginar en memoria", () => {
  it("sin orden deja las filas como llegan", () => {
    expect(ids({})).toEqual([1, 2, 3, 4, 5]);
  });

  it("ordena texto como en español (sin tildes ni mayúsculas, los números por su valor) y cifras por su valor", () => {
    expect(ids({ orden: "nombre" })).toEqual([5, 4, 3, 1, 2]);
    expect(ids({ orden: "nombre.desc" })).toEqual([2, 1, 3, 4, 5]);
    // A igualdad (300 y 300) queda el orden de llegada; lo que no tiene valor, al final en los dos sentidos.
    expect(ids({ orden: "peso" })).toEqual([3, 1, 4, 5, 2]);
    expect(ids({ orden: "peso.asc" })).toEqual([5, 1, 4, 3, 2]);
  });

  it("filtra por texto (todas las palabras, sin tildes ni mayúsculas) y por valor de una columna", () => {
    expect(ids({ buscar: "girgola" })).toEqual([1]);
    expect(ids({ buscar: "ENOKI" })).toEqual([3, 4]);
    expect(ids({ buscar: "enoki caja2" })).toEqual([4]);
    expect(ids({ buscar: "arbol" })).toEqual([5]);
    expect(ids({ buscar: "trufa" })).toEqual([]);
    expect(ids({ "filtro-caja": "caja1" })).toEqual([1, 3, 5]);
    expect(ids({ "filtro-caja": "caja1", buscar: "o", orden: "peso" })).toEqual([3, 1, 5]);
  });

  it("pagina, ajusta la página pedida a las que hay y cuenta lo filtrado y lo total", () => {
    const opciones: OpcionesTabla = { porPagina: 2, tamanos: [2, 4] };
    expect(ids({}, opciones)).toEqual([1, 2]);
    expect(ids({ pagina: "2" }, opciones)).toEqual([3, 4]);
    expect(ids({ pagina: "3" }, opciones)).toEqual([5]);
    expect(ids({ pagina: "99" }, opciones)).toEqual([5]);
    expect(ids({ por: "4" }, opciones)).toEqual([1, 2, 3, 4]);
    expect(ids({}, { porPagina: 0 })).toEqual([1, 2, 3, 4, 5]);
    const r = aplicarTabla(SETAS, COLUMNAS, leerEstadoTabla({ "filtro-caja": "caja1", pagina: "9" }, COLUMNAS, opciones));
    expect(r).toMatchObject({ total: 3, sinFiltrar: 5, pagina: 2, paginas: 2, porPagina: 2 });
    expect(aplicarTabla([], COLUMNAS, leerEstadoTabla({ pagina: "3" }, COLUMNAS))).toMatchObject({ filas: [], total: 0, pagina: 1, paginas: 1 });
    expect(paginar(121, 3, 50)).toEqual({ pagina: 3, paginas: 3, desde: 100 });
    expect(paginar(0, 5, 50)).toEqual({ pagina: 1, paginas: 1, desde: 0 });
    expect(paginar(7, 2, 0)).toEqual({ pagina: 1, paginas: 1, desde: 0 });
  });
});

describe("componente Tabla", () => {
  const pintar = (parametros: Record<string, string> = {}, extra: Record<string, unknown> = {}) =>
    renderToStaticMarkup(
      createElement(TablaDatos<Seta>, {
        titulo: "Setas",
        columnas: COLUMNAS,
        filas: SETAS,
        clave: (s: Seta) => s.id,
        fila: (s: Seta) => ({ "data-seta": s.id }),
        url: { ruta: "/setas", parametros, ancla: "lista" },
        opciones: { porPagina: 2, tamanos: [2, 4] },
        buscar: true,
        ...extra,
      }),
    );
  const filas = (html: string) => [...html.matchAll(/<tr[^>]*data-seta="(\d+)"/g)].map((m) => Number(m[1]));
  const cabecera = (html: string, columna: string) => new RegExp(`<th[^>]*data-columna="${columna}"[^>]*>[\\s\\S]*?</th>`).exec(html)?.[0] ?? "";

  it("es una tabla con título, cabeceras de columna y de fila, y las cifras marcadas", () => {
    const html = pintar();
    expect(html).toMatch(/<caption[^>]*>Setas<\/caption>/);
    expect(html).toMatch(/<div[^>]* tabindex="0" role="region" aria-label="Setas">/);
    expect([...html.matchAll(/<th (?=[^>]*scope="col")[^>]*data-columna="([a-z]+)"/g)].map((m) => m[1])).toEqual(["nombre", "caja", "peso", "nota"]);
    expect(html).toMatch(/<th (?=[^>]*scope="row")[^>]*>Gírgola<\/th>/);
    expect(html).toMatch(/<td (?=[^>]*role="cell")[^>]* data-titulo="Peso">300 g<\/td>/);
    expect(filas(html)).toEqual([1, 2]);
  });

  it("las cabeceras que se ordenan son enlaces; la que manda lleva aria-sort y enlaza el sentido contrario", () => {
    const sin = pintar();
    expect(sin).not.toContain("aria-sort");
    expect(cabecera(sin, "nombre")).toContain('href="/setas?orden=nombre#lista"');
    expect(cabecera(sin, "peso")).toContain('href="/setas?orden=peso#lista"');
    expect(cabecera(sin, "peso")).toContain('title="Ordenar por peso, descendente"');
    expect(cabecera(sin, "nota")).not.toContain("<a");

    const desc = pintar({ orden: "peso", pagina: "2" });
    expect(cabecera(desc, "peso")).toContain('aria-sort="descending"');
    expect(cabecera(desc, "peso")).toContain('href="/setas?orden=peso.asc#lista"');
    expect(cabecera(desc, "nombre")).not.toContain("aria-sort");
    expect(filas(desc)).toEqual([4, 5]);

    const asc = pintar({ orden: "peso.asc" });
    expect(cabecera(asc, "peso")).toContain('aria-sort="ascending"');
    expect(cabecera(asc, "peso")).toContain('href="/setas?orden=peso#lista"');
    expect(filas(asc)).toEqual([5, 1]);
  });

  it("el filtro es un formulario GET que conserva los demás parámetros y vuelve a la primera página", () => {
    const html = pintar({ desde: "qr", orden: "peso", pagina: "2", buscar: "Eno", "filtro-caja": "caja2" });
    const form = /<form[^>]*aria-label="Filtrar setas"[\s\S]*?<\/form>/.exec(html)![0];
    expect(form).toMatch(/<form[^>]*action="\/setas#lista"/);
    expect(form).not.toMatch(/method="post"/i);
    expect(form).toContain('role="search"');
    expect([...form.matchAll(/<input type="hidden" name="([^"]+)" value="([^"]+)"/g)].map((m) => [m[1], m[2]])).toEqual([
      ["desde", "qr"],
      ["orden", "peso"],
    ]);
    expect(form).toMatch(/<label for="tabla-buscar">Buscar<\/label><input (?=[^>]*id="tabla-buscar")(?=[^>]*type="search")(?=[^>]*maxLength="100")(?=[^>]*name="buscar")(?=[^>]*value="Eno")[^>]*\/>/i);
    expect(form).toMatch(/<select id="tabla-filtro-caja" name="filtro-caja"><option value="">Todas<\/option><option value="caja1">caja1<\/option><option value="caja2" selected="">caja2<\/option>/);
    expect(form).toMatch(/<button (?=[^>]*type="submit")[^>]*>Filtrar<\/button>/);
    // Quitar el filtro conserva el orden.
    expect(form).toMatch(/<a[^>]*href="\/setas\?desde=qr&amp;orden=peso#lista"[^>]*>Quitar el filtro/);
    expect(filas(html)).toEqual([4]);
    expect(html).toContain("Del 1 al 1 de 1 (filtrado de 5)");
    expect(pintar()).not.toContain("Quitar el filtro");
  });

  it("la paginación enlaza anterior y siguiente, dice dónde se está y deja elegir el tamaño", () => {
    const p1 = pintar();
    expect(p1).toMatch(/<nav (?=[^>]*aria-label="Páginas de setas")[^>]*data-slot="pagination"[^>]*>/);
    expect(p1).toContain("Del 1 al 2 de 5");
    expect(p1).toContain("Página 1 de 3");
    // En la primera página, «Anterior» no es un enlace.
    expect(p1).toMatch(/<span[^>]*>← Anterior<\/span>/);
    expect(p1).not.toMatch(/<a[^>]*>← Anterior/);
    expect(p1).toMatch(/<a[^>]*rel="next"[^>]*href="\/setas\?pagina=2#lista"|<a[^>]*href="\/setas\?pagina=2#lista"[^>]*rel="next"/);
    expect(p1).toContain('<strong aria-current="true">2</strong>');
    expect(p1).toMatch(/<a[^>]*href="\/setas\?por=4#lista"[^>]*>4/);

    const p3 = pintar({ pagina: "3", orden: "nombre" });
    expect(p3).toContain("Del 5 al 5 de 5");
    expect(p3).toMatch(/href="\/setas\?pagina=2&amp;orden=nombre#lista"/);
    expect(p3).toMatch(/<span[^>]*>Siguiente →<\/span>/);
    expect(p3).not.toMatch(/<a[^>]*>Siguiente →/);
    // Cambiar el tamaño vuelve a la primera página.
    expect(p3).toMatch(/href="\/setas\?orden=nombre&amp;por=4#lista"/);
    // Con todo en una página no hay enlaces de página.
    const unaPagina = pintar({ por: "4", buscar: "enoki" });
    expect(unaPagina).not.toMatch(/rel="(?:next|prev)"|Página \d+ de/);
  });

  it("con prefijo, sus parámetros no pisan los de otra tabla de la página", () => {
    const html = pintar({ orden: "x", "s-orden": "peso" }, { opciones: { prefijo: "s", porPagina: 2, tamanos: [2, 4] } });
    expect(cabecera(html, "peso")).toContain('aria-sort="descending"');
    expect(cabecera(html, "peso")).toContain('href="/setas?orden=x&amp;s-orden=peso.asc#lista"');
    expect(html).toContain('name="s-buscar"');
    expect(html).toContain('id="tabla-s-buscar"');
    expect(html).toMatch(/href="\/setas\?orden=x&amp;s-orden=peso&amp;s-pagina=2#lista"/);
  });

  it("columna de acciones, fila vacía y sin resultados", () => {
    const conAcciones = pintar({}, { acciones: (s: Seta) => createElement("button", { type: "button" }, `Ver ${s.id}`) });
    expect(conAcciones).toMatch(/<th (?=[^>]*scope="col")(?=[^>]*role="columnheader")[^>]* data-columna="acciones">Acciones<\/th>/);
    expect(conAcciones).toMatch(/<td (?=[^>]*role="cell")[^>]*><div[^>]*><button type="button">Ver 1<\/button><\/div><\/td>/);

    const vacia = pintar({}, { filas: [], vacio: "Aún no hay setas." });
    expect(vacia).toMatch(/<div[^>]* data-vacio="todavia" data-tabla-vacia="sin-datos"><p>Aún no hay setas\.<\/p><\/div>/);
    expect(vacia).not.toContain("<table");
    expect(vacia).not.toContain("<form");
    expect(vacia).not.toContain('aria-label="Páginas de setas"');

    const sinResultados = pintar({ buscar: "trufa", orden: "peso" });
    expect(sinResultados).toMatch(/<div[^>]* data-vacio="filtro" data-tabla-vacia="filtro"><p>Nada coincide con el filtro\. <a[^>]*href="\/setas\?orden=peso#lista"/);
    // El formulario sigue ahí para cambiar el filtro.
    expect(sinResultados).toContain('value="trufa"');
  });

  it("sin url es una tabla quieta: todas las filas, sin enlaces, formulario ni paginación", () => {
    const html = renderToStaticMarkup(
      createElement(TablaDatos<Seta>, { titulo: "Setas", columnas: COLUMNAS, filas: SETAS, clave: (s: Seta) => s.id, estrecho: "desplaza" }),
    );
    expect(html).toMatch(/<div[^>]* data-estrecho="desplaza">/);
    expect((html.match(/<tr data-slot="table-row"[^>]*>/g) ?? []).length).toBe(6);
    expect(html).not.toMatch(/<a |<form|aria-label="Páginas de|aria-sort| role="table"/);
  });

  it("en ficha conserva los roles de tabla y el título de cada celda", () => {
    const html = pintar();
    expect(html).toMatch(/<div[^>]* data-estrecho="fichas">/);
    expect(html).toMatch(/<table (?=[^>]*data-slot="table")[^>]*role="table">/);
    expect(html).toMatch(/<th (?=[^>]*scope="row")[^>]*role="rowheader">/);
    expect(html).toContain('data-titulo="Caja"');
  });
});

describe("las tres pantallas que usan la tabla", () => {
  let db: DatabaseSync;
  let caja1: number;
  let caja2: number;

  beforeEach(() => {
    db = abrirBaseDeDatos(":memory:");
    compartida.db = db;
    process.env.SETOPS_TZ = ZONA;
    const alta = db.prepare("INSERT INTO estaciones (mac, nombre, direccion, origen) VALUES (?, ?, 'x', 'manual')");
    caja1 = Number(alta.run("AA:AA:AA:AA:AA:01", "caja1").lastInsertRowid);
    caja2 = Number(alta.run("AA:AA:AA:AA:AA:02", "caja2").lastInsertRowid);
  });
  afterEach(() => {
    db.close();
    compartida.db = null;
  });

  describe("cultivos", () => {
    function sembrar() {
      const a = crearCultivo(caja1, { nombre: "Gírgola A", especie: "Pleurotus ostreatus", sustrato: "paja", inicio: DIA1, sustrato_g: 1000 }, db);
      anotar(a.id, { tipo: "cosecha", peso_g: 250, ts: DIA1 + 10 * DIA }, db);
      anotar(a.id, { tipo: "cosecha", peso_g: 150, ts: DIA1 + 15 * DIA }, db);
      cerrarCultivo(a.id, DIA1 + 20 * DIA, db);
      crearCultivo(caja2, { nombre: "Shiitake B", inicio: DIA1 + 30 * DIA }, db);
    }
    const lista = (extra: Record<string, unknown> = {}) =>
      renderToStaticMarkup(createElement(ListaCultivos, { cultivos: listarCultivos({}, db), ahora_s: DIA1 + 33 * DIA, zona: ZONA, ...extra }));
    const fila = (html: string, nombre: string) => new RegExp(`<tr[^>]*data-cultivo="${nombre}"[\\s\\S]*?</tr>`).exec(html)?.[0] ?? "";
    const texto = (html: string) => html.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");

    it("enseña de cada cultivo lo mismo que la lista de tarjetas: nombre, estado, estación, fechas, cosecha y eficiencia", () => {
      sembrar();
      const html = lista();
      const cerrado = fila(html, "Gírgola A");
      expect(cerrado).toMatch(/<th (?=[^>]*scope="row")[^>]*><svg[^>]*data-ilustracion="girgola"[\s\S]*?<\/svg> <a href="\/cultivos\/\d+">Gírgola A<\/a> <span[^>]*data-estado-cultivo="cerrado"[^>]*>cerrado<\/span><span[^>]*>Pleurotus ostreatus · paja<\/span><\/th>/);
      expect(cerrado).toContain(`<a href="/estaciones/${caja1}">caja1</a>`);
      expect(texto(cerrado)).toContain("1 oct 2026");
      expect(texto(cerrado)).toContain("21 oct 2026");
      expect(texto(cerrado)).toContain("20 días");
      expect(texto(cerrado)).toContain("2 cosechas, 400 g");
      expect(texto(cerrado)).toContain("40 %");

      const enCurso = fila(html, "Shiitake B");
      expect(enCurso).toContain('data-estado-cultivo="en-curso"');
      expect(enCurso).toContain(">en curso<");
      expect(enCurso).toContain("Sin especie ni sustrato");
      expect(enCurso).toContain(`<a href="/estaciones/${caja2}">caja2</a>`);
      expect(texto(enCurso)).toContain("día 3");
      expect(texto(enCurso)).toContain("sin cosechas todavía");
      // Sin `tabla` no hay controles; sin `comparar`, ninguna casilla.
      expect(html).not.toMatch(/<form|aria-sort|type="checkbox"|orden-columna/);
    });

    it("solo con cultivos en curso no hay columna de cierre; con fases, la fase de cada uno", () => {
      const c = crearCultivo(caja1, { nombre: "Uno", inicio: DIA1 }, db);
      const html = lista({ fases: new Map([[c.id, { nombre: "Fructificación", dia: 2, de: 10 }]]) });
      expect(html).not.toContain('data-columna="fin"');
      expect(html).toContain('<span data-fase="true">Fase: <strong>Fructificación</strong>, día 2 de 10.</span>');
    });

    it("con tabla: ordena por sus columnas y, con filtros, busca, filtra por estación y pagina", () => {
      sembrar();
      const nombres = (parametros: Record<string, string>) =>
        [...lista({ tabla: { ruta: "/cultivos", parametros, filtros: true } }).matchAll(/data-cultivo="([^"]+)"/g)].map((m) => m[1]);
      expect(nombres({})).toEqual(["Shiitake B", "Gírgola A"]);
      expect(nombres({ orden: "nombre" })).toEqual(["Gírgola A", "Shiitake B"]);
      expect(nombres({ orden: "inicio.asc" })).toEqual(["Gírgola A", "Shiitake B"]);
      expect(nombres({ orden: "cosechado" })).toEqual(["Gírgola A", "Shiitake B"]);
      expect(nombres({ buscar: "pleurotus" })).toEqual(["Gírgola A"]);
      expect(nombres({ buscar: "caja2" })).toEqual(["Shiitake B"]);
      expect(nombres({ "filtro-estacion": String(caja1) })).toEqual(["Gírgola A"]);
      const html = lista({ tabla: { ruta: "/cultivos", parametros: {}, filtros: true, ancla: "cerrados" } });
      expect(html).toContain("Buscar un cultivo");
      expect(html).toMatch(new RegExp(`<select[^>]*name="filtro-estacion"><option value="" selected="">Todas</option><option value="${caja1}">caja1</option>`));
      expect(html).toContain('href="/cultivos?orden=eficiencia#cerrados"');
      // Sin `filtros`, solo se ordena.
      const soloOrden = lista({ tabla: { ruta: "/cultivos", parametros: {}, prefijo: "curso" } });
      expect(soloOrden).toContain('href="/cultivos?curso-orden=nombre"');
      expect(soloOrden).not.toMatch(/<form|aria-label="Páginas de/);
    });

    it("/cultivos/todos: las dos listas son tablas con sus propios parámetros, y cada enlace conserva los de la otra", async () => {
      sembrar();
      const { default: Todos } = await import("@/app/cultivos/todos/page");
      const html = renderToStaticMarkup(
        createElement("div", null, (await Todos({ searchParams: Promise.resolve({ orden: "eficiencia", "curso-orden": "nombre" }) })) as ReactNode),
      );
      expect(html).toMatch(/<caption[^>]*>Cultivos en curso<\/caption>/);
      expect(html).toMatch(/<caption[^>]*>Cultivos cerrados<\/caption>/);
      const cerrados = /<section[^>]*id="cerrados"[\s\S]*?<\/section>/.exec(html)![0];
      expect(cerrados).toMatch(/aria-sort="descending" data-columna="eficiencia"/);
      expect(cerrados).toContain('href="/cultivos/todos?orden=eficiencia.asc&amp;curso-orden=nombre#cerrados"');
      expect(html).toMatch(/aria-sort="ascending" data-columna="nombre"><a[^>]*href="\/cultivos\/todos\?orden=eficiencia&amp;curso-orden=nombre\.desc#en-curso"/);
      // Las casillas de comparar siguen en las dos tablas.
      expect((html.match(/<input type="checkbox"[^>]*form="comparar-cultivos" name="ids"/g) ?? []).length).toBe(2);
    });

    it("/cultivos/todos comparando: ordenar, buscar y filtrar las listas conserva los `ids` de la comparación", async () => {
      sembrar();
      const [a, b] = listarCultivos({}, db).map((c) => c.id);
      const { default: Todos } = await import("@/app/cultivos/todos/page");
      const html = renderToStaticMarkup(
        createElement("div", null, (await Todos({ searchParams: Promise.resolve({ ids: `${a},${b}`, buscar: "pleurotus" }) })) as ReactNode),
      );
      // La comparación está pintada y las casillas siguen marcadas.
      expect(html).toContain('id="comparacion"');
      expect((html.match(/<input type="checkbox"[^>]*checked=""/g) ?? []).length).toBeGreaterThan(0);
      const cerrados = /<section[^>]*id="cerrados"[\s\S]*?<\/section>/.exec(html)![0];
      // Los enlaces de orden de las dos tablas llevan los ids; el de cerrados, también su búsqueda.
      expect(cerrados).toContain(`href="/cultivos/todos?ids=${a}%2C${b}&amp;buscar=pleurotus&amp;orden=nombre#cerrados"`);
      expect(html).toContain(`href="/cultivos/todos?ids=${a}%2C${b}&amp;buscar=pleurotus&amp;curso-orden=nombre#en-curso"`);
      // El formulario de búsqueda (un GET) los lleva en un campo oculto.
      expect(cerrados).toMatch(new RegExp(`<form[^>]*role="search"[\\s\\S]*?<input type="hidden" name="ids" value="${a},${b}"/>`));
      expect(cerrados).toMatch(/<input[^>]*name="buscar" value="pleurotus"\/>/);
    });

    it("/cultivos enseña solo los en curso, en tabla, sin casillas de comparar", async () => {
      sembrar();
      const { default: Cultivos } = await import("@/app/cultivos/page");
      const html = renderToStaticMarkup(createElement("div", null, (await Cultivos({ searchParams: Promise.resolve({}) })) as ReactNode));
      expect(html).not.toContain("Cultivos cerrados");
      expect(html).not.toContain('id="cerrados"');
      expect(html).not.toContain('form="comparar-cultivos"');
    });
  });

  describe("eventos de una estación", () => {
    function sembrar() {
      db.prepare("DELETE FROM eventos").run();
      const gravedades = ["info", "aviso", "grave"] as const;
      for (let i = 0; i < 60; i++) {
        anotarEvento(caja1, { tipo: i % 3 === 2 ? "desconexion" : "prueba", gravedad: gravedades[i % 3], mensaje: `Evento ${i} de la caja 100%` }, 4_000_000_000 + i, db);
      }
      anotarEvento(caja2, { tipo: "prueba", gravedad: "grave", mensaje: "De otra caja" }, 4_000_000_100, db);
    }

    it("la consulta ordena por fecha o por gravedad, filtra por gravedad y por texto, y cuenta lo filtrado", () => {
      sembrar();
      const mensajes = (opciones: Parameters<typeof listarEventos>[1]) => listarEventos(caja1, { porPagina: 3, ...opciones }, db).eventos.map((e) => e.mensaje.split(" ")[1]);
      expect(mensajes({})).toEqual(["59", "58", "57"]);
      expect(mensajes({ sentido: "asc" })).toEqual(["0", "1", "2"]);
      expect(mensajes({ orden: "gravedad" })).toEqual(["59", "56", "53"]);
      expect(mensajes({ orden: "gravedad", sentido: "asc" })).toEqual(["57", "54", "51"]);
      expect(mensajes({ gravedad: "aviso" })).toEqual(["58", "55", "52"]);
      expect(listarEventos(caja1, { gravedad: "aviso", porPagina: 25 }, db)).toMatchObject({ total: 20, sinFiltrar: 60, paginas: 1 });
      expect(listarEventos(caja1, { texto: "evento 4" }, db)).toMatchObject({ total: 15, sinFiltrar: 60 });
      expect(listarEventos(caja1, { texto: "caja EVENTO 17" }, db).eventos.map((e) => e.mensaje)).toEqual(["Evento 17 de la caja 100%"]);
      // Los comodines de LIKE se buscan como texto.
      expect(listarEventos(caja1, { texto: "100%" }, db).total).toBe(60);
      expect(listarEventos(caja1, { texto: "1_0" }, db).total).toBe(0);
      expect(listarEventos(caja1, { texto: "%" }, db).total).toBe(60);
      expect(listarEventos(caja1, { texto: "otra" }, db).total).toBe(0);
    });

    it("en el panel, los últimos sin controles: fecha, gravedad y mensaje de cada uno", () => {
      sembrar();
      const { eventos } = listarEventos(caja1, { porPagina: 5 }, db);
      const html = renderToStaticMarkup(createElement(ListaEventos, { eventos, zona: ZONA }));
      expect((html.match(/<tr[^>]*data-evento="/g) ?? []).length).toBe(5);
      expect(html).toMatch(/<tr (?=[^>]*role="row")[^>]* data-evento="\d+" data-tipo="desconexion"><td [^>]*role="cell"><time dateTime="2096-10-02T07:07:39\.000Z">2 oct 2096, 09:07:39<\/time><\/td><td [^>]*role="cell"><span[^>]* data-tono="peligro">grave<\/span><\/td><td [^>]*role="cell"><span[^>]*>Evento 59 de la caja 100%<\/span><\/td><\/tr>/i);
      expect(html).not.toMatch(/<form|<a |aria-label="Páginas de/);
    });

    it("la página: 50 por página del más nuevo al más viejo, y se ordena, filtra y pagina desde la URL", async () => {
      sembrar();
      const { default: Eventos } = await import("@/app/estaciones/[id]/eventos/page");
      const pintar = async (parametros: Record<string, string> = {}) =>
        renderToStaticMarkup(
          createElement("div", null, (await Eventos({ params: Promise.resolve({ id: String(caja1) }), searchParams: Promise.resolve(parametros) })) as ReactNode),
        );
      const numeros = (html: string) => [...html.matchAll(/<span[^>]*>Evento (\d+) /g)].map((m) => Number(m[1]));
      const base = `/estaciones/${caja1}/eventos`;

      const p1 = await pintar();
      expect(p1).toContain("<h1>Eventos de caja1</h1>");
      expect(numeros(p1)).toEqual(Array.from({ length: 50 }, (_, i) => 59 - i));
      expect(p1).toContain("Del 1 al 50 de 60");
      expect(p1).toMatch(/aria-sort="descending" data-columna="fecha"/);
      expect(p1).toContain(`href="${base}?orden=fecha.asc"`);
      expect(p1).toContain(`href="${base}?pagina=2"`);
      // El enlace de siempre a la segunda página sigue valiendo.
      expect(numeros(await pintar({ pagina: "2" }))).toEqual([9, 8, 7, 6, 5, 4, 3, 2, 1, 0]);

      expect(numeros(await pintar({ orden: "fecha.asc", por: "25" }))).toEqual(Array.from({ length: 25 }, (_, i) => i));
      const graves = await pintar({ "filtro-gravedad": "grave", buscar: "evento 5" });
      expect(numeros(graves)).toEqual([59, 56, 53, 50, 35, 5]);
      expect(graves).toContain("Del 1 al 6 de 6 (filtrado de 60)");
      expect(graves).toContain('<option value="grave" selected="">Grave</option>');
      expect(numeros(await pintar({ orden: "gravedad", por: "25" })).slice(0, 21)).toEqual([...Array.from({ length: 20 }, (_, i) => 59 - 3 * i), 58]);
      expect(await pintar({ buscar: "nada de esto" })).toContain('data-tabla-vacia="filtro"');
    });

    it("la página sin eventos lo dice, sin tabla", async () => {
      db.prepare("DELETE FROM eventos").run();
      const { default: Eventos } = await import("@/app/estaciones/[id]/eventos/page");
      const html = renderToStaticMarkup(
        createElement("div", null, (await Eventos({ params: Promise.resolve({ id: String(caja1) }), searchParams: Promise.resolve({}) })) as ReactNode),
      );
      expect(html).toContain("Todavía no hay eventos.");
      expect(html).not.toContain("<table");
    });
  });

  describe("tareas hechas", () => {
    const AHORA = DIA1 + 40 * DIA;
    function sembrar() {
      const cultivo = crearCultivo(caja1, { nombre: "Gírgola A", inicio: DIA1 }, db);
      const datos = [
        { tipo: "compra", titulo: "Comprar paja", detalle: "2 pacas" },
        { tipo: "cultivo", titulo: "Abrir las bolsas", cultivo_id: cultivo.id },
        { tipo: "mantenimiento", titulo: "Cambiar el filtro", estacion_id: caja2, repetir_dias: 30, vence: AHORA },
      ] as const;
      const hechas = datos.map((d, i) => {
        const t = crearTarea(d, ZONA, AHORA, db);
        completarTarea(t.id, ZONA, AHORA + i * DIA, db);
        return t.id;
      });
      crearTarea({ tipo: "general", titulo: "Pendiente" }, ZONA, AHORA, db);
      return { hechas, cultivo: cultivo.id };
    }
    const titulos = (html: string) => [...html.matchAll(/<span[^>]* data-tarea-titulo="true">([^<]+)</g)].map((m) => m[1]);

    it("enseña de cada una lo mismo que la lista: título, detalle, tipo, cuándo se hizo, de qué es, reabrir y borrar", () => {
      const { hechas, cultivo } = sembrar();
      const html = renderToStaticMarkup(createElement(TablaTareasHechas, { tareas: tareasHechas({}, 500, db) }));
      // La repetida deja otra pendiente al hacerla: solo salen las hechas, la más reciente primero.
      expect(titulos(html)).toEqual(["Cambiar el filtro", "Abrir las bolsas", "Comprar paja"]);
      expect(html).toMatch(new RegExp(`<tr[^>]*data-tarea="${hechas[0]}" data-urgencia="hecha" data-tipo="compra">`));
      expect(html).toMatch(/<span[^>]* data-tarea-detalle="true">2 pacas<\/span>/);
      expect(html).toMatch(new RegExp(`<span[^>]* data-tarea-tipo="true">Mantenimiento</span> · cada 30 días · <a href="/estaciones/${caja2}/mantenimiento">caja2</a>`));
      expect(html).toContain(`<a href="/cultivos/${cultivo}">Gírgola A</a>`);
      expect(html).toMatch(/<time dateTime="[^"]+">10 nov 2026<\/time>/i);
      expect(html).toContain('aria-label="Volver a dejar pendiente: Comprar paja"');
      expect(html).toContain('aria-label="Borrar la tarea: Comprar paja"');
      expect(html).toContain('data-columna="acciones"');
    });

    it("/tareas: plegadas hasta que la URL trae algo de su tabla; se ordenan, se buscan y conservan el tipo", async () => {
      sembrar();
      const { default: Tareas } = await import("@/app/tareas/page");
      const pintar = async (parametros: Record<string, string> = {}) =>
        renderToStaticMarkup(createElement("div", null, (await Tareas({ searchParams: Promise.resolve(parametros) })) as ReactNode));
      // El plegable entero, con los que lleva dentro (el menú «⋯» de cada fila también es un <details>).
      const hechas = (html: string) => {
        const inicio = html.indexOf('<details id="hechas"');
        if (inicio < 0) return "";
        const marcas = /<details\b|<\/details>/g;
        marcas.lastIndex = inicio;
        let profundidad = 0;
        for (let m = marcas.exec(html); m; m = marcas.exec(html)) {
          profundidad += m[0] === "</details>" ? -1 : 1;
          if (profundidad === 0) return html.slice(inicio, marcas.lastIndex);
        }
        return "";
      };

      const cerrada = hechas(await pintar());
      expect(cerrada).toMatch(/^<details id="hechas"(?: [\w-]+="[^"]*")*><summary>Hechas \(3\)<\/summary>/);
      expect(/^<details[^>]*>/.exec(cerrada)?.[0]).not.toContain("open");
      expect(titulos(cerrada)).toEqual(["Cambiar el filtro", "Abrir las bolsas", "Comprar paja"]);
      expect(cerrada).toMatch(/aria-sort="descending" data-columna="hecha"/);
      expect(cerrada).toContain('href="/tareas?hechas-orden=tarea#hechas"');

      const ordenada = hechas(await pintar({ "hechas-orden": "tarea" }));
      expect(ordenada).toMatch(/^<details id="hechas"[^>]* open="">/);
      expect(titulos(ordenada)).toEqual(["Abrir las bolsas", "Cambiar el filtro", "Comprar paja"]);
      expect(titulos(hechas(await pintar({ "hechas-buscar": "girgola" })))).toEqual(["Abrir las bolsas"]);

      const compras = hechas(await pintar({ tipo: "compra" }));
      expect(titulos(compras)).toEqual(["Comprar paja"]);
      expect(compras).toContain('href="/tareas?tipo=compra&amp;hechas-orden=tarea#hechas"');
      expect(compras).toContain('<input type="hidden" name="tipo" value="compra"/>');
    });
  });
});
