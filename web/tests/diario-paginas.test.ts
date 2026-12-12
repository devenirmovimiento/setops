// El diario de un cultivo, por páginas: `paginaAnotaciones` (de 50 en 50 por cursor, sin las
// de la papelera), `cursorDeAnotacion` (la página que contiene una anotación), la pestaña
// Diario con «Ver anteriores» como enlace y el filtro conservado, el enlace a una anotación
// antigua, y que «Fases» y «Ajustes» ya no leen las fotos.

import { DatabaseSync } from "node:sqlite";
import { createElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  ANOTACIONES_POR_PAGINA,
  anotar,
  contarAnotaciones,
  crearCultivo,
  cursorDeAnotacion,
  eliminarAnotacion,
  leerCursorAnotacion,
  listarAnotaciones,
  paginaAnotaciones,
  textoCursorAnotacion,
} from "@/lib/cultivos";
import { abrirBaseDeDatos } from "@/lib/db";
import { guardarFotos, validarFotos } from "@/lib/fotos";
import { enlaceAnotacion } from "@/lib/secciones-cultivo";

const compartida = vi.hoisted(() => ({ db: null as DatabaseSync | null }));
vi.mock("@/lib/db", async (original) => ({
  ...(await original<typeof import("@/lib/db")>()),
  db: () => compartida.db!,
}));
vi.mock("@/lib/sesion-servidor", () => ({ exigirSesion: async () => {} }));
vi.mock("@/lib/aviso-servidor", () => ({ ponerAviso: async () => {} }));
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));
vi.mock("next/headers", () => ({ cookies: async () => ({ get: () => undefined }) }));
vi.mock("next/navigation", async (original) => ({
  ...(await original<typeof import("next/navigation")>()),
  usePathname: () => "/cultivos/1/diario",
  useRouter: () => ({ refresh: () => {}, push: () => {}, replace: () => {} }),
}));

process.env.SETOPS_TZ = "Europe/Madrid";
const DIA1 = Date.UTC(2026, 10, 30, 23, 0) / 1000;
const PNG = Uint8Array.from(
  Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAMAAAACCAIAAAASFvFNAAAAFUlEQVR4nGM8UaHBwMDAwMDAxAADABosAWwXscVVAAAAAElFTkSuQmCC", "base64"),
);

let db: DatabaseSync;
let cultivo: number;
/** Los ids de las 300 anotaciones, de la más antigua a la más reciente. */
let ids: number[];

beforeEach(() => {
  db = abrirBaseDeDatos(":memory:");
  compartida.db = db;
  const caja = Number(
    db
      .prepare("INSERT INTO estaciones (mac, nombre, direccion, origen) VALUES ('AA:AA:AA:AA:AA:01', 'caja1', 'x', 'manual')")
      .run().lastInsertRowid,
  );
  cultivo = crearCultivo(caja, { nombre: "Gírgola", sustrato_g: 1000, inicio: DIA1 }, db).id;
  ids = [];
  // 300 anotaciones, de dos en dos con el mismo segundo: el cursor desempata por id.
  for (let i = 0; i < 300; i++) {
    const tipo = i % 10 === 0 ? "incidencia" : "nota";
    ids.push(anotar(cultivo, { tipo, texto: `Nota ${i}`, ts: DIA1 + 3600 + Math.floor(i / 2) * 600 }, db).id);
  }
});
afterEach(() => db.close());

/** Los ids de la más reciente a la más antigua, como las pinta el diario. */
const recientes = () => [...ids].reverse();

describe("paginaAnotaciones", () => {
  it("recorre las 300 de 50 en 50 por cursor, sin repetir ni saltarse ninguna", () => {
    const vistas: number[] = [];
    let antes = null;
    let paginas = 0;
    do {
      const p = paginaAnotaciones(cultivo, { antes }, db);
      expect(p.anotaciones.length).toBeLessThanOrEqual(ANOTACIONES_POR_PAGINA);
      vistas.push(...p.anotaciones.map((a) => a.id));
      antes = p.siguiente;
      paginas++;
    } while (antes);
    expect(paginas).toBe(6);
    expect(vistas).toEqual(recientes());
    // El mismo orden que la lista completa que usan el informe, el rendimiento y el CSV.
    expect(vistas).toEqual(listarAnotaciones(cultivo, db).map((a) => a.id));
  });

  it("la última página no ofrece siguiente y las de la papelera no salen ni cuentan", () => {
    eliminarAnotacion(ids[299], db);
    expect(contarAnotaciones(cultivo, db)).toBe(299);
    const p = paginaAnotaciones(cultivo, { limite: 10 }, db);
    expect(p.anotaciones[0].id).toBe(ids[298]);
    const ultima = paginaAnotaciones(cultivo, { limite: 10, antes: { ts: DIA1 + 3600 + 600, id: ids[2] } }, db);
    expect(ultima.anotaciones.map((a) => a.id)).toEqual([ids[1], ids[0]]);
    expect(ultima.siguiente).toBeNull();
  });

  it("el cursor va y vuelve de la URL; lo que no vale se ignora", () => {
    const c = { ts: DIA1, id: 42 };
    expect(leerCursorAnotacion(textoCursorAnotacion(c))).toEqual(c);
    expect(leerCursorAnotacion("hola")).toBeNull();
    expect(leerCursorAnotacion(["1_2"])).toBeNull();
  });
});

describe("cursorDeAnotacion", () => {
  it("da la página que contiene la anotación: null en la primera, undefined si no es suya", () => {
    expect(cursorDeAnotacion(cultivo, ids[299], ANOTACIONES_POR_PAGINA, db)).toBeNull();
    expect(cursorDeAnotacion(cultivo, ids[250], ANOTACIONES_POR_PAGINA, db)).toBeNull();
    for (const id of [ids[249], ids[100], ids[0]]) {
      const antes = cursorDeAnotacion(cultivo, id, ANOTACIONES_POR_PAGINA, db)!;
      expect(paginaAnotaciones(cultivo, { antes }, db).anotaciones.map((a) => a.id)).toContain(id);
    }
    expect(cursorDeAnotacion(cultivo + 1, ids[0], ANOTACIONES_POR_PAGINA, db)).toBeUndefined();
    eliminarAnotacion(ids[0], db);
    expect(cursorDeAnotacion(cultivo, ids[0], ANOTACIONES_POR_PAGINA, db)).toBeUndefined();
  });
});

async function pagina(sub: "diario" | "fases" | "ajustes", busqueda: Record<string, string> = {}): Promise<string> {
  const { DetalleCultivo } = await import("@/app/cultivos/[id]/cultivo");
  const nodo = (await DetalleCultivo({
    params: Promise.resolve({ id: String(cultivo) }),
    searchParams: Promise.resolve(busqueda),
    pagina: sub,
  })) as ReactNode;
  return renderToStaticMarkup(createElement("div", null, nodo));
}

const pintadas = (html: string) => [...html.matchAll(/id="anotacion-(\d+)"/g)].map((m) => Number(m[1]));
const enlaceAnteriores = (html: string) =>
  /href="([^"]*)"/.exec(/<a[^>]*data-ver-anteriores[^>]*>/.exec(html)?.[0] ?? "")?.[1].replaceAll("&amp;", "&") ?? null;

describe("la pestaña Diario", () => {
  it("con 300 anotaciones pinta 50 y «Ver anteriores» es un enlace a las siguientes", async () => {
    const primera = await pagina("diario");
    expect(pintadas(primera)).toEqual(recientes().slice(0, 50));
    const href = enlaceAnteriores(primera)!;
    expect(href).toMatch(new RegExp(`^/cultivos/${cultivo}/diario\\?antes=\\d+_\\d+#diario$`));

    const segunda = await pagina("diario", Object.fromEntries(new URL(href, "http://x").searchParams));
    expect(pintadas(segunda)).toEqual(recientes().slice(50, 100));
    expect(segunda).toContain("← Lo más reciente");

    // Hasta la última, que ya no lo ofrece.
    let html = segunda;
    for (let i = 0; i < 4; i++) html = await pagina("diario", Object.fromEntries(new URL(enlaceAnteriores(html)!, "http://x").searchParams));
    expect(pintadas(html)).toEqual(recientes().slice(250));
    expect(enlaceAnteriores(html)).toBeNull();
  });

  it("conserva el filtro al pasar de página", async () => {
    // 30 incidencias: con páginas de 50 caben todas; con texto, «Nota 1» casa con 111 notas.
    const filtradas = await pagina("diario", { q: "Nota 1" });
    expect(pintadas(filtradas)).toHaveLength(50);
    const href = enlaceAnteriores(filtradas)!;
    expect(href).toContain("q=Nota+1");
    const siguiente = await pagina("diario", Object.fromEntries(new URL(href, "http://x").searchParams));
    const ids2 = pintadas(siguiente);
    expect(ids2).toHaveLength(50);
    expect(ids2.some((id) => pintadas(filtradas).includes(id))).toBe(false);
    expect(siguiente).toMatch(/Nota 1\d*/);
    const solo = await pagina("diario", { tipo: "incidencia" });
    expect(pintadas(solo)).toHaveLength(30);
    expect(enlaceAnteriores(solo)).toBeNull();
  });

  it("el enlace a una anotación antigua (desde /buscar) abre la página que la contiene", async () => {
    const vieja = ids[3];
    const href = enlaceAnotacion(cultivo, vieja);
    expect(href).toBe(`/cultivos/${cultivo}/diario?anotacion=${vieja}#anotacion-${vieja}`);
    const html = await pagina("diario", Object.fromEntries(new URL(href, "http://x").searchParams));
    expect(pintadas(html)).toContain(vieja);
    expect(pintadas(html)).toEqual(recientes().slice(250));
    // «Ver anteriores» y «Lo más reciente» ya no llevan la anotación pedida.
    expect(html).not.toMatch(/href="[^"]*anotacion=\d+[^"]*"[^>]*>← Lo más reciente/);
  });

  it("solo lee las fotos de las anotaciones de la página", async () => {
    guardarFotos(ids[299], validarFotos([{ nombre: "a.png", bytes: PNG }]), db);
    guardarFotos(ids[0], validarFotos([{ nombre: "b.png", bytes: PNG }]), db);
    const html = await pagina("diario");
    expect((html.match(/data-fotos="1"/g) ?? []).length).toBe(1);
  });
});

describe("las subpáginas que no pintan el diario", () => {
  it("«Fases» y «Ajustes» no consultan las fotos ni todo el diario", async () => {
    const consultas: string[] = [];
    const preparar = db.prepare.bind(db);
    db.prepare = ((sql: string) => {
      consultas.push(sql);
      return preparar(sql);
    }) as typeof db.prepare;
    for (const sub of ["fases", "ajustes"] as const) {
      consultas.length = 0;
      const html = await pagina(sub);
      expect(html).toContain(`data-pagina="${sub}"`);
      expect(consultas.filter((s) => /\bFROM\s+fotos\b/i.test(s))).toEqual([]);
    }
    // «Ajustes» cuenta las anotaciones para el aviso de borrar, sin leerlas.
    expect(await pagina("ajustes")).toContain("Se borran sus 300 anotaciones");
  });
});
