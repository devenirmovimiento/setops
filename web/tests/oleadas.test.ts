// Cosechas por oleada y rendimiento de un cultivo: la oleada de cada cosecha (por defecto
// la última, sin saltarse números), la migración que deja las anotaciones viejas «sin
// oleada», `rendimiento` (gramos, eficiencia y días por oleada), la acción del formulario
// sin el campo (como llega sin JavaScript), el selector de oleada y el orden de cerrados.

import { DatabaseSync } from "node:sqlite";
import { createElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CampoOleada } from "@/app/componentes/formularios-cultivo";
import { ListaCultivos } from "@/app/componentes/lista-cultivos";
import { BarrasOleadas, resumenOleadas } from "@/app/componentes/rendimiento-cultivo";
import {
  anotar,
  cerrarCultivo,
  crearCultivo,
  listarAnotaciones,
  listarCultivos,
  rendimiento,
  ultimaOleada,
} from "@/lib/cultivos";
import { abrirBaseDeDatos } from "@/lib/db";
import { MIGRACIONES, aplicarMigraciones } from "@/lib/db/migraciones";
import { soloAncha } from "./variante-ancha";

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
  usePathname: () => "/cultivos/todos",
  useRouter: () => ({ refresh: () => {}, push: () => {}, replace: () => {} }),
}));

const ZONA = "Europe/Madrid";
// 2026-12-01 00:00 en Madrid.
const DIA1 = Date.UTC(2026, 10, 30, 23, 0) / 1000;
const DIA = 86_400;

let db: DatabaseSync;
let caja1: number;
let caja2: number;

function estacion(mac: string, nombre: string): number {
  return Number(
    db
      .prepare("INSERT INTO estaciones (mac, nombre, direccion, origen) VALUES (?, ?, 'x', 'manual')")
      .run(mac, nombre).lastInsertRowid,
  );
}

beforeEach(() => {
  process.env.SETOPS_TZ = ZONA;
  db = abrirBaseDeDatos(":memory:");
  compartida.db = db;
  caja1 = estacion("AA:AA:AA:AA:AA:01", "caja1");
  caja2 = estacion("AA:AA:AA:AA:AA:02", "caja2");
});
afterEach(() => db.close());

describe("oleada de cada cosecha", () => {
  it("por defecto la última (1 si es la primera); se puede empezar la siguiente, no saltarse números", () => {
    const c = crearCultivo(caja1, { nombre: "A", inicio: DIA1 }, db);
    expect(ultimaOleada(c.id, db)).toBeNull();
    expect(anotar(c.id, { tipo: "cosecha", peso_g: 100, ts: DIA1 + DIA }, db).oleada).toBe(1);
    expect(anotar(c.id, { tipo: "cosecha", peso_g: 50, ts: DIA1 + 2 * DIA }, db).oleada).toBe(1);
    expect(anotar(c.id, { tipo: "cosecha", peso_g: 80, oleada: 2, ts: DIA1 + 9 * DIA }, db).oleada).toBe(2);
    expect(ultimaOleada(c.id, db)).toBe(2);
    expect(anotar(c.id, { tipo: "cosecha", cantidad: 4, unidad: "unidades", ts: DIA1 + 10 * DIA }, db).oleada).toBe(2);
    // Una de una oleada anterior que se apunta tarde, sí.
    expect(anotar(c.id, { tipo: "cosecha", peso_g: 10, oleada: 1, ts: DIA1 + 3 * DIA }, db).oleada).toBe(1);

    expect(() => anotar(c.id, { tipo: "cosecha", peso_g: 10, oleada: 4 }, db)).toThrow(/la siguiente es la 3/);
    expect(() => anotar(c.id, { tipo: "cosecha", peso_g: 10, oleada: 0 }, db)).toThrow(/desde 1/);
    expect(() => anotar(c.id, { tipo: "cosecha", peso_g: 10, oleada: 1.5 }, db)).toThrow(/entero/);
    expect(() => anotar(c.id, { tipo: "nota", texto: "x", oleada: 1 }, db)).toThrow(/solo .* cosechas/);
    // Las demás anotaciones no llevan oleada.
    expect(anotar(c.id, { tipo: "nota", texto: "riego", ts: DIA1 }, db).oleada).toBeNull();
  });

  it("la migración conserva las anotaciones existentes con la oleada nula", () => {
    const vieja = new DatabaseSync(":memory:");
    vieja.exec("PRAGMA foreign_keys = ON");
    aplicarMigraciones(vieja, MIGRACIONES.filter((m) => m.id < 19));
    vieja.prepare("INSERT INTO estaciones (mac, nombre, direccion, origen) VALUES ('AA:BB:CC:DD:EE:FF', 'caja1', 'x', 'manual')").run();
    vieja.prepare("INSERT INTO cultivos (estacion_id, nombre, inicio) VALUES (1, 'Viejo', ?)").run(DIA1);
    vieja.prepare("INSERT INTO anotaciones (cultivo_id, ts, tipo, texto, peso_g) VALUES (1, ?, 'cosecha', 'antigua', 300)").run(DIA1 + 10 * DIA);
    vieja.prepare("INSERT INTO anotaciones (cultivo_id, ts, tipo, texto) VALUES (1, ?, 'nota', 'hola')").run(DIA1);

    // La 19 y las que hayan venido detrás.
    expect(aplicarMigraciones(vieja)).toContain(19);
    expect(listarAnotaciones(1, vieja).map((a) => [a.texto, a.peso_g, a.oleada])).toEqual([
      ["antigua", 300, null],
      ["hola", null, null],
    ]);
    // No se reasignan solas: la primera cosecha nueva es la oleada 1, y la antigua sigue sin oleada.
    expect(anotar(1, { tipo: "cosecha", peso_g: 100, ts: DIA1 + 20 * DIA }, vieja).oleada).toBe(1);
    const r = rendimiento(1, ZONA, vieja, DIA1 + 21 * DIA)!;
    expect(r.oleadas.map((o) => [o.oleada, o.gramos])).toEqual([
      [1, 100],
      [null, 300],
    ]);
    expect(r.total_g).toBe(400);
    expect(() => vieja.prepare("UPDATE anotaciones SET oleada = 0 WHERE id = 1").run()).toThrow(/CHECK/);
    vieja.close();
  });
});

describe("rendimiento de un cultivo", () => {
  it("tres cosechas en dos oleadas: sumas, eficiencia por oleada y días", () => {
    const c = crearCultivo(caja1, { nombre: "Gírgola", sustrato_g: 2000, inicio: DIA1 }, db);
    anotar(c.id, { tipo: "fase", texto: "Incubación", ts: DIA1 + 3600 }, db);
    anotar(c.id, { tipo: "fase", texto: "Fructificación", ts: DIA1 + 10 * DIA + 9 * 3600 }, db);
    anotar(c.id, { tipo: "cosecha", peso_g: 300, oleada: 1, ts: DIA1 + 14 * DIA + 9 * 3600 }, db);
    anotar(c.id, { tipo: "cosecha", peso_g: 100, oleada: 1, ts: DIA1 + 15 * DIA + 20 * 3600 }, db);
    anotar(c.id, { tipo: "cosecha", peso_g: 200, oleada: 2, ts: DIA1 + 24 * DIA + 8 * 3600 }, db);
    // Un cambio de fase después de la primera cosecha no cuenta para «desde el último cambio de fase».
    anotar(c.id, { tipo: "fase", texto: "Reposo", ts: DIA1 + 16 * DIA }, db);
    cerrarCultivo(c.id, DIA1 + 30 * DIA, db);

    const r = rendimiento(c.id, ZONA, db)!;
    expect(r.oleadas).toEqual([
      {
        oleada: 1,
        cosechas: 2,
        gramos: 400,
        por_unidad: [],
        eficiencia_pct: 20,
        primera: DIA1 + 14 * DIA + 9 * 3600,
        ultima: DIA1 + 15 * DIA + 20 * 3600,
        dias_desde_anterior: null,
      },
      {
        oleada: 2,
        cosechas: 1,
        gramos: 200,
        por_unidad: [],
        eficiencia_pct: 10,
        primera: DIA1 + 24 * DIA + 8 * 3600,
        ultima: DIA1 + 24 * DIA + 8 * 3600,
        dias_desde_anterior: 10,
      },
    ]);
    expect(r).toMatchObject({
      cosechas: 3,
      total_g: 600,
      eficiencia_pct: 30,
      ultima_oleada: 2,
      primera_cosecha: DIA1 + 14 * DIA + 9 * 3600,
      dias_hasta_primera: 14,
      fase_previa: "Fructificación",
      dias_desde_fase: 4,
      dias_entre_oleadas: 10,
      dias_cultivo: 30,
      gramos_por_dia: 20,
    });
  });

  it("en curso cuenta hasta ahora; sin sustrato no hay eficiencia; sin cosechas, todo vacío", () => {
    const c = crearCultivo(caja1, { nombre: "A", inicio: DIA1 }, db);
    expect(rendimiento(c.id, ZONA, db, DIA1 + 5 * DIA)).toMatchObject({
      oleadas: [],
      cosechas: 0,
      total_g: 0,
      ultima_oleada: null,
      dias_hasta_primera: null,
      fase_previa: null,
      dias_desde_fase: null,
      dias_entre_oleadas: null,
      dias_cultivo: 5,
      gramos_por_dia: null,
    });
    anotar(c.id, { tipo: "cosecha", cantidad: 1, unidad: "bandejas", ts: DIA1 + 2 * DIA }, db);
    const r = rendimiento(c.id, ZONA, db, DIA1 + 3600)!;
    // El mismo día del inicio cuenta como un día de cultivo.
    expect(r).toMatchObject({ cosechas: 1, total_g: 0, eficiencia_pct: null, dias_cultivo: 1, gramos_por_dia: null });
    expect(r.oleadas[0]).toMatchObject({ oleada: 1, gramos: 0, eficiencia_pct: null });
    expect(rendimiento(999, ZONA, db)).toBeNull();
  });

  it("el gráfico dibuja una barra por oleada con su resumen en texto", () => {
    const c = crearCultivo(caja1, { nombre: "A", inicio: DIA1 }, db);
    anotar(c.id, { tipo: "cosecha", peso_g: 400, ts: DIA1 + DIA }, db);
    anotar(c.id, { tipo: "cosecha", peso_g: 1500, oleada: 2, ts: DIA1 + 9 * DIA }, db);
    const r = rendimiento(c.id, ZONA, db)!;
    expect(resumenOleadas(r.oleadas)).toBe("Oleada 1: 400 g; oleada 2: 1,5 kg.");
    const html = renderToStaticMarkup(createElement(BarrasOleadas, { oleadas: r.oleadas, id: "b" }));
    expect(html).toContain('<figcaption id="b">Gramos por oleada. <span data-resumen-lista="">Oleada 1: 400 g; oleada 2: 1,5 kg.</span></figcaption>');
    expect(html).toContain('role="img" aria-labelledby="b"');
    expect(soloAncha(html).match(/<rect /g)).toHaveLength(2);
    // La más alta llena el alto útil (140 - 18 - 22 = 100).
    expect(soloAncha(html)).toMatch(/<rect x="[\d.]+" y="18.0" width="[\d.]+" height="100.0"/);
    // En el móvil, otro dibujo más alto con las mismas barras: la más alta, 270 - 18 - 22 = 230.
    const estrecha = html.slice(html.indexOf('data-variante="estrecha"'));
    expect(estrecha).toMatch(/^data-variante="estrecha"><div[^>]*><svg viewBox="0 0 360 270"/);
    expect(estrecha.match(/<rect /g)).toHaveLength(2);
    expect(estrecha).toMatch(/<rect x="[\d.]+" y="18.0" width="[\d.]+" height="230.0"/);
  });
});

describe("formulario de anotación", () => {
  it("el selector de oleada propone la última y ofrece empezar la siguiente", () => {
    const sin = renderToStaticMarkup(createElement(CampoOleada, { ultima: null }));
    expect(sin.match(/<option /g)).toHaveLength(1);
    expect(sin).toContain('<option value="1" selected="">1 (actual)</option>');
    const con = renderToStaticMarkup(createElement(CampoOleada, { ultima: 2 }));
    expect(con).toContain('<option value="2" selected="">2 (actual)</option>');
    expect(con).toContain('<option value="3">3 (nueva)</option>');
    expect(con).toContain('name="oleada"');
  });

  it("la acción funciona sin el campo de oleada (sin JavaScript) y con él", async () => {
    const { anotarEnDiario } = await import("@/app/cultivos/acciones");
    const c = crearCultivo(caja1, { nombre: "A", inicio: DIA1 }, db);
    const datos = (campos: Record<string, string>) => {
      const f = new FormData();
      for (const [k, v] of Object.entries(campos)) f.set(k, v);
      return f;
    };
    expect(await anotarEnDiario(null, datos({ cultivo: String(c.id), tipo: "cosecha", peso_g: "120", texto: "" }))).toMatchObject({
      ok: true,
    });
    expect(await anotarEnDiario(null, datos({ cultivo: String(c.id), tipo: "cosecha", peso_g: "80", oleada: "2" }))).toMatchObject({
      ok: true,
    });
    expect(await anotarEnDiario(null, datos({ cultivo: String(c.id), tipo: "cosecha", oleada: "dos" }))).toMatchObject({
      ok: false,
    });
    // Una nota con un campo de oleada que sobra (cambió de tipo) se guarda sin oleada.
    expect(await anotarEnDiario(null, datos({ cultivo: String(c.id), tipo: "nota", texto: "x", oleada: "2" }))).toMatchObject({
      ok: true,
    });
    expect(
      listarAnotaciones(c.id, db)
        .map((a) => [a.tipo, a.oleada])
        .sort(),
    ).toEqual([
      ["cosecha", 1],
      ["cosecha", 2],
      ["nota", null],
    ]);
  });
});

describe("orden de los cultivos cerrados", () => {
  it("por eficiencia de mayor a menor, los que no la tienen al final; por defecto, los más recientes", () => {
    const mk = (nombre: string, inicio: number, sustrato_g: number | null, peso: number, caja = caja1) => {
      const c = crearCultivo(caja, { nombre, inicio, sustrato_g }, db);
      anotar(c.id, { tipo: "cosecha", peso_g: peso, ts: inicio + DIA }, db);
      cerrarCultivo(c.id, inicio + 2 * DIA, db);
    };
    mk("baja", DIA1, 1000, 100);
    mk("sin sustrato", DIA1 + 3 * DIA, null, 900);
    mk("alta", DIA1 + 6 * DIA, 1000, 600);
    mk("media", DIA1 + 9 * DIA, 1000, 300, caja2);
    const cerrados = listarCultivos({}, db);
    const ordenados = (parametros: Record<string, string | string[]>) =>
      [
        ...renderToStaticMarkup(
          createElement(ListaCultivos, { cultivos: cerrados, ahora_s: DIA1 + 20 * DIA, zona: ZONA, tabla: { ruta: "/cultivos", parametros } }),
        ).matchAll(/data-cultivo="([^"]+)"/g),
      ].map((m) => m[1]);
    expect(ordenados({})).toEqual(["media", "alta", "sin sustrato", "baja"]);
    expect(ordenados({ orden: "eficiencia" })).toEqual(["alta", "media", "baja", "sin sustrato"]);
    // Al revés, los que no tienen eficiencia siguen al final.
    expect(ordenados({ orden: "eficiencia.asc" })).toEqual(["baja", "media", "alta", "sin sustrato"]);
    // Un parámetro repetido o una columna que no existe no ordenan.
    expect(ordenados({ orden: ["eficiencia"] })).toEqual(["media", "alta", "sin sustrato", "baja"]);
    expect(ordenados({ orden: "nada" })).toEqual(["media", "alta", "sin sustrato", "baja"]);
  });

  it("/cultivos/todos enlaza el orden por eficiencia y lo aplica con ?orden=eficiencia", async () => {
    const { default: Lista } = await import("@/app/cultivos/todos/page");
    const pintar = async (busqueda: Record<string, string>) =>
      renderToStaticMarkup(createElement("div", null, (await Lista({ searchParams: Promise.resolve(busqueda) })) as ReactNode));
    for (const [nombre, inicio, peso] of [
      ["uno", DIA1, 100],
      ["dos", DIA1 + 5 * DIA, 50],
    ] as const) {
      const c = crearCultivo(caja1, { nombre, inicio, sustrato_g: 1000 }, db);
      anotar(c.id, { tipo: "cosecha", peso_g: peso, ts: inicio + DIA }, db);
      cerrarCultivo(c.id, inicio + 2 * DIA, db);
    }
    const orden = (html: string) =>
      [.../<section[^>]*id="cerrados"[\s\S]*?<\/section>/.exec(html)![0].matchAll(/data-cultivo="([^"]+)"/g)].map((m) => m[1]);

    const reciente = await pintar({});
    expect(orden(reciente)).toEqual(["dos", "uno"]);
    expect(reciente).toContain('href="/cultivos/todos?orden=eficiencia#cerrados"');
    expect(reciente).not.toContain("aria-sort");

    const porEficiencia = await pintar({ orden: "eficiencia" });
    expect(orden(porEficiencia)).toEqual(["uno", "dos"]);
    // La cabecera por la que se ordena lo dice y enlaza el sentido contrario.
    expect(porEficiencia).toMatch(/<th[^>]*aria-sort="descending" data-columna="eficiencia"><a[^>]*href="\/cultivos\/todos\?orden=eficiencia\.asc#cerrados"/);
  });
});
