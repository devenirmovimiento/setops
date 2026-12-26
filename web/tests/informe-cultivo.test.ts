// Cierre de un cultivo con motivo y valoración, y su informe (src/lib/informe-cultivo.ts,
// /cultivos/<id>/informe): la ficha, las cosechas, el clima por fase, la cronología con los
// traslados, las incidencias y las notas destacadas, la selección de fotos, los consumos y la
// valoración; sin cosechas, con traslado y sin fotos; y la acción de cerrar, que lleva al informe.

import type { DatabaseSync } from "node:sqlite";
import { createElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CultivoInvalido, anotar, cerrarCultivo, crearCultivo, moverCultivo, valorarCierre } from "@/lib/cultivos";
import { abrirBaseDeDatos } from "@/lib/db";
import { anotarConFotos } from "@/lib/fotos";
import { agregarHoras } from "@/lib/historico";
import { informeCultivo, notasDestacadas, repartir } from "@/lib/informe-cultivo";
import { crearInsumo, gastar } from "@/lib/inventario";

const compartida = vi.hoisted(() => ({ db: null as DatabaseSync | null }));
vi.mock("@/lib/db", async (original) => ({
  ...(await original<typeof import("@/lib/db")>()),
  db: () => compartida.db!,
}));
vi.mock("@/lib/sesion-servidor", () => ({ exigirSesion: async () => {}, haySesion: async () => true }));
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));
vi.mock("next/headers", () => ({ cookies: async () => ({ get: () => undefined }) }));
vi.mock("next/navigation", async (original) => ({
  ...(await original<typeof import("next/navigation")>()),
  redirect: (url: string) => {
    throw new Error(`redirige a ${url}`);
  },
  usePathname: () => "/cultivos",
  useRouter: () => ({ refresh: () => {}, push: () => {}, replace: () => {} }),
}));

const ZONA = "Europe/Madrid";
const HORA = 3600;
const DIA = 86_400;
// 1 de noviembre de 2026 a las 00:00 en Madrid.
const INICIO = Date.UTC(2026, 9, 31, 23, 0) / 1000;
const AHORA = INICIO + 30 * DIA;

const b64 = (s: string) => new Uint8Array(Buffer.from(s, "base64"));
const PNG = b64("iVBORw0KGgoAAAANSUhEUgAAAAMAAAACCAIAAAASFvFNAAAAFUlEQVR4nGM8UaHBwMDAwMDAxAADABosAWwXscVVAAAAAElFTkSuQmCC");

let db: DatabaseSync;
let caja1: number;
let caja2: number;

function estacion(mac: string, nombre: string): number {
  return Number(
    db.prepare("INSERT INTO estaciones (mac, nombre, direccion, origen) VALUES (?, ?, 'x', 'manual')").run(mac, nombre).lastInsertRowid,
  );
}

/** Una lectura cada 10 minutos en `[desde, hasta)`. */
function sembrar(estacionId: number, desde: number, hasta: number, hr: number, t: number, co2: number) {
  const ins = db.prepare("INSERT INTO lecturas (estacion_id, ts, humedad_pct, temperatura_c, co2_ppm) VALUES (?, ?, ?, ?, ?)");
  db.exec("BEGIN");
  for (let ts = desde; ts < hasta; ts += 600) ins.run(estacionId, ts, hr, t, co2);
  db.exec("COMMIT");
  agregarHoras(estacionId, desde, hasta, AHORA, db);
}

beforeEach(() => {
  db = abrirBaseDeDatos(":memory:");
  compartida.db = db;
  caja1 = estacion("AA:AA:AA:AA:AA:01", "caja1");
  caja2 = estacion("AA:AA:AA:AA:AA:02", "caja2");
});
afterEach(() => {
  db.close();
  compartida.db = null;
});

async function pagina(id: number): Promise<string> {
  const { default: Pagina } = await import("@/app/cultivos/[id]/informe/page");
  return renderToStaticMarkup(createElement("div", null, (await Pagina({ params: Promise.resolve({ id: String(id) }) })) as ReactNode));
}

describe("cierre con motivo y valoración", () => {
  it("guarda el motivo y la valoración al cerrar, y se pueden cambiar después", () => {
    const c = crearCultivo(caja1, { nombre: "A", inicio: INICIO }, db);
    expect(c).toMatchObject({ cierre_motivo: null, cierre_valoracion: "" });
    expect(() => valorarCierre(c.id, { motivo: "agotado" }, db)).toThrow(/sigue en curso/);
    const cerrado = cerrarCultivo(c.id, INICIO + 10 * DIA, db, { motivo: "contaminado", valoracion: "  Pasteurizar más tiempo.  " });
    expect(cerrado).toMatchObject({ fin: INICIO + 10 * DIA, cierre_motivo: "contaminado", cierre_valoracion: "Pasteurizar más tiempo." });
    expect(valorarCierre(c.id, { motivo: "otro", valoracion: "" }, db)).toMatchObject({ cierre_motivo: "otro", cierre_valoracion: "" });
    expect(() => valorarCierre(c.id, { motivo: "raro" as never }, db)).toThrow(CultivoInvalido);
    expect(() => valorarCierre(c.id, { valoracion: "x".repeat(2001) }, db)).toThrow(/2000/);
    // Sin decir nada, como antes.
    const b = crearCultivo(caja2, { nombre: "B", inicio: INICIO }, db);
    expect(cerrarCultivo(b.id, INICIO + DIA, db)).toMatchObject({ cierre_motivo: null, cierre_valoracion: "" });
  });

  it("la acción de cerrar lee el motivo y la valoración y lleva al informe", async () => {
    const c = crearCultivo(caja1, { nombre: "A", inicio: Math.floor(Date.now() / 1000) - 5 * DIA }, db);
    const { cerrar, valorar } = await import("@/app/cultivos/acciones");
    const f = new FormData();
    f.set("id", String(c.id));
    f.set("fin", new Date().toISOString().slice(0, 10));
    f.set("motivo", "terminado");
    f.set("valoracion", "Más humedad en la fructificación");
    await expect(cerrar(null, f)).rejects.toThrow(`redirige a /cultivos/${c.id}/informe`);
    const fila = db.prepare("SELECT cierre_motivo, cierre_valoracion FROM cultivos WHERE id = ?").get(c.id);
    expect(fila).toEqual({ cierre_motivo: "terminado", cierre_valoracion: "Más humedad en la fructificación" });
    const v = new FormData();
    v.set("id", String(c.id));
    v.set("motivo", "nada");
    expect(await valorar(null, v)).toMatchObject({ ok: false, mensaje: "Elige por qué se cierra el cultivo." });
    v.set("motivo", "agotado");
    expect(await valorar(null, v)).toMatchObject({ ok: true });
  });
});

describe("selecciones", () => {
  it("reparte las fotos a lo largo de la lista, con la primera y la última", () => {
    const lista = Array.from({ length: 20 }, (_, i) => i);
    expect(repartir(lista, 4)).toEqual([0, 6, 13, 19]);
    expect(repartir([1, 2], 8)).toEqual([1, 2]);
    expect(repartir(lista, 1)).toEqual([19]);
    expect(repartir(lista, 0)).toEqual([]);
  });

  it("destaca las notas con etiquetas o fotos; sin ninguna así, las más largas", () => {
    const nota = (id: number, ts: number, texto: string, etiquetas: string[] = []) => ({
      id, cultivo_id: 1, ts, tipo: "nota" as const, texto, peso_g: null, cantidad: null, unidad: null, oleada: null, borrada_en: null, etiquetas,
    });
    const notas = [nota(1, 10, "corta"), nota(2, 20, "una nota bastante más larga"), nota(3, 30, "con etiqueta", ["primordios"]), nota(4, 40, "con foto")];
    expect(notasDestacadas(notas, new Set([4])).map((n) => n.id)).toEqual([3, 4]);
    expect(notasDestacadas(notas.slice(0, 2), new Set()).map((n) => n.id)).toEqual([1, 2]);
    expect(notasDestacadas([], new Set())).toEqual([]);
  });
});

describe("informe", () => {
  it("de un cultivo con traslado, cosechas, incidencias, fotos y gasto: todo junto", () => {
    const c = crearCultivo(caja1, { nombre: "Gírgola, lote 1", especie: "Pleurotus ostreatus", sustrato: "Paja", sustrato_g: 2000, inicio: INICIO }, db);
    sembrar(caja1, INICIO, INICIO + 10 * DIA, 80, 24, 4000);
    sembrar(caja2, INICIO + 10 * DIA, INICIO + 20 * DIA, 90, 18, 800);
    anotar(c.id, { tipo: "fase", texto: "Fructificación", ts: INICIO + 10 * DIA }, db);
    moverCultivo(c.id, caja2, INICIO + 10 * DIA, db);
    anotar(c.id, { tipo: "incidencia", texto: "Moho verde en una esquina", ts: INICIO + 12 * DIA, etiquetas: ["contaminación"] }, db);
    anotarConFotos(c.id, { tipo: "nota", texto: "Primordios", ts: INICIO + 13 * DIA, etiquetas: ["primordios"] }, [{ nombre: "a", bytes: PNG }], db);
    anotar(c.id, { tipo: "cosecha", peso_g: 500, oleada: 1, ts: INICIO + 15 * DIA }, db);
    anotar(c.id, { tipo: "cosecha", peso_g: 300, oleada: 2, ts: INICIO + 19 * DIA }, db);
    const paja = crearInsumo({ nombre: "Paja", categoria: "sustrato", unidad: "kg", precio: 1.5 }, { existenciasIniciales: 10, zona: ZONA }, db);
    gastar([{ insumo_id: paja.id, cantidad: 2 }], { motivo: "Al empezar", cultivo_id: c.id, estacion_id: caja1, zona: ZONA }, db);
    cerrarCultivo(c.id, INICIO + 20 * DIA, db, { motivo: "agotado", valoracion: "Trasladarlo antes." });

    const i = informeCultivo(c.id, AHORA, ZONA, db)!;
    expect(i.cerrado).toBe(true);
    expect(i.duracion_dias).toBe(20);
    expect(i.estancias.map((e) => e.estacion_nombre)).toEqual(["caja1", "caja2"]);
    expect(i.rendimiento).toMatchObject({ total_g: 800, cosechas: 2, eficiencia_pct: 40 });
    // El clima de cada fase sale de la caja en la que estaba.
    expect(i.clima.fases.map((f) => [f.fase.nombre, Math.round(f.estadisticas.humedad.media!), Math.round(f.estadisticas.temperatura.media!)])).toEqual([
      ["Inicio", 80, 24],
      ["Fructificación", 90, 18],
    ]);
    expect(i.medias.length).toBeGreaterThanOrEqual(19);
    expect(i.cronologia.map((e) => e.tipo)).toEqual(["inicio", "traslado", "fase", "incidencia", "cosecha", "cosecha", "cierre"]);
    expect(i.cronologia[1].texto).toBe("Se traslada a caja2");
    expect(i.incidencias.map((a) => [a.texto, a.etiquetas])).toEqual([["Moho verde en una esquina", ["contaminación"]]]);
    expect(i.destacadas.map((a) => a.texto)).toEqual(["Primordios"]);
    expect(i.fotos).toHaveLength(1);
    expect(i.fotos[0]).toMatchObject({ dia: 13, fase: "Fructificación" });
    expect(i.insumos).toMatchObject({ coste: 3, lineas: [{ nombre: "Paja", cantidad: 2 }] });
  });

  it("la página: ficha, cosechas, clima con gráficas, cronología, fotos, coste y valoración, lista para imprimir", async () => {
    const c = crearCultivo(caja1, { nombre: "Gírgola, lote 1", especie: "Pleurotus ostreatus", sustrato_g: 2000, inicio: INICIO }, db);
    sembrar(caja1, INICIO, INICIO + 4 * DIA, 85, 20, 900);
    moverCultivo(c.id, caja2, INICIO + 4 * DIA, db);
    sembrar(caja2, INICIO + 4 * DIA, INICIO + 8 * DIA, 88, 19, 800);
    anotarConFotos(c.id, { tipo: "nota", texto: "Bonitas", ts: INICIO + 6 * DIA }, [{ nombre: "a", bytes: PNG }], db);
    anotar(c.id, { tipo: "cosecha", peso_g: 400, oleada: 1, ts: INICIO + 7 * DIA }, db);
    cerrarCultivo(c.id, INICIO + 8 * DIA, db, { motivo: "terminado", valoracion: "Repetir tal cual." });
    const html = await pagina(c.id);
    expect(html).toContain('data-cerrado="true"');
    expect(html).toContain("Informe de cierre");
    expect(html).toContain('data-informe-motivo="terminado"');
    // Cada dato lleva su `data-*` en su <div>, con su <dt> y su <dd> dentro (ListaDatos).
    expect(html).toMatch(/data-informe-cajas="true"><dt[^>]*>Cajas<\/dt><dd[^>]*>caja1 \([^)]+\) → caja2/);
    expect(html).toContain("400 g en 1 cosecha");
    expect(html).toMatch(/data-informe-eficiencia="true"><dt[^>]*>Eficiencia biológica<\/dt><dd[^>]*>20 %/);
    expect(html).toContain("data-tabla-oleadas");
    expect(html).toContain("data-tabla-clima-informe");
    expect((html.match(/<figure [^>]*data-grafica-comparar="true"/g) ?? []).length).toBe(3);
    expect(html).toContain("data-linea-de-vida=");
    expect(html).toMatch(/data-tipo="traslado"[\s\S]*Se traslada a caja2/);
    expect(html).toContain('data-fotos-informe="1"');
    expect(html).toMatch(/src="\/cultivos\/fotos\/\d+\?miniatura=1"/);
    expect(html).toContain('data-valoracion="true">Repetir tal cual.');
    // Los controles: las acciones del informe y la edición de la valoración.
    expect(html).toContain('data-acciones-informe="true"');
    expect(html).toMatch(/<details [^>]*data-editar-valoracion="true"/);
  });

  it("sin cosechas, sin fotos, sin lecturas y sin valoración: lo dice en cada sitio", async () => {
    const c = crearCultivo(caja1, { nombre: "Vacío", inicio: INICIO }, db);
    cerrarCultivo(c.id, INICIO + 3 * DIA, db, { motivo: "contaminado" });
    const i = informeCultivo(c.id, AHORA, ZONA, db)!;
    expect(i.rendimiento.cosechas).toBe(0);
    expect(i.fotos).toEqual([]);
    expect(i.consumo).toBeNull();
    expect(i.cronologia.map((e) => e.tipo)).toEqual(["inicio", "cierre"]);
    const html = await pagina(c.id);
    expect(html).toContain("data-sin-cosechas");
    expect(html).toContain("data-sin-fotos");
    expect(html).toContain("data-sin-clima");
    expect(html).toContain("data-sin-incidencias");
    expect(html).toContain("data-sin-valoracion");
    expect(html).not.toContain('data-informe-bloque="consumos"');
    expect(html).toContain("Contaminado");
  });

  it("de un cultivo en curso es provisional, y de uno que no existe, no hay", async () => {
    const c = crearCultivo(caja1, { nombre: "En curso", inicio: INICIO + 25 * DIA + 3 * HORA }, db);
    const html = await pagina(c.id);
    expect(html).toContain('data-cerrado="false"');
    expect(html).toContain("data-provisional");
    expect(html).not.toContain("data-informe-motivo");
    expect(informeCultivo(999, AHORA, ZONA, db)).toBeNull();
    await expect(pagina(999)).rejects.toThrow();
  });

  it("la página de un cultivo cerrado lleva a su informe", async () => {
    const c = crearCultivo(caja1, { nombre: "Cerrado", inicio: INICIO }, db);
    cerrarCultivo(c.id, INICIO + 2 * DIA, db, { motivo: "agotado" });
    const { DetalleCultivo } = await import("@/app/cultivos/[id]/cultivo");
    const nodo = (await DetalleCultivo({ params: Promise.resolve({ id: String(c.id) }), searchParams: Promise.resolve({}), pagina: "resumen" })) as ReactNode;
    const html = renderToStaticMarkup(createElement("div", null, nodo));
    expect(html).toMatch(new RegExp(`data-enlace-informe="true"><a [^>]*href="/cultivos/${c.id}/informe"[^>]*>Ver el informe de cierre`));
    expect(html).toContain("Cerrado: agotado.");
  });
});
