// Trazabilidad: el origen de los cultivos (src/lib/cultivos.ts y src/lib/genealogia.ts), su
// ascendencia, descendencia y hermanos, que no haya ciclos, qué pasa al borrar un cultivo
// padre o la caja en la que está, el aviso de contaminación a los hermanos, las agrupaciones
// por linaje y por lote, y lo que enseñan la página del cultivo, «Comparar» y /rendimiento.

import { DatabaseSync } from "node:sqlite";
import { createElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { anotar, buscarCultivo, cerrarCultivo, crearCultivo, editarCultivo, eliminarCultivo, listarAnotaciones } from "@/lib/cultivos";
import { abrirBaseDeDatos } from "@/lib/db";
import { MIGRACIONES, aplicarMigraciones } from "@/lib/db/migraciones";
import { eliminarEstacion } from "@/lib/estaciones";
import {
  TITULO_REVISAR_HERMANO,
  ascendencia,
  avisoHermanos,
  claveLote,
  contarDescendencia,
  crearTareasHermanos,
  descendencia,
  esContaminacion,
  gruposDeOrigen,
  hermanos,
  linajes,
  opcionesOrigen,
  resumenLinaje,
  type NodoDescendencia,
} from "@/lib/genealogia";
import { agruparFichas, fichasRendimiento, leerPeticionRendimiento } from "@/lib/tablero-rendimiento";
import { compararCultivos } from "@/lib/comparar";
import { tareasPendientes } from "@/lib/tareas";

const compartida = vi.hoisted(() => ({ db: null as DatabaseSync | null }));
vi.mock("@/lib/db", async (original) => ({
  ...(await original<typeof import("@/lib/db")>()),
  db: () => compartida.db!,
}));
vi.mock("next/headers", () => ({
  cookies: async () => ({ get: () => undefined }),
  headers: async () => new Headers({ host: "setops.local:3000" }),
}));
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));
vi.mock("next/navigation", async (original) => ({
  ...(await original<typeof import("next/navigation")>()),
  usePathname: () => "/cultivos",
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
    db.prepare("INSERT INTO estaciones (mac, nombre, direccion, origen, plazas) VALUES (?, ?, 'x', 'manual', 8)").run(mac, nombre)
      .lastInsertRowid,
  );
}

/**
 * Un linaje de ejemplo:
 *   lote «Micelios del Norte, HK35» → A → B (inoculado con A) → C y D (divisiones de B)
 *                                      └→ E (inoculado con A, en la caja 2)
 *   F: otro cultivo del mismo lote que A (hermano de A).
 */
function linajeDeEjemplo() {
  const lote = { tipo: "lote" as const, proveedor: "Micelios del Norte", referencia: "HK35", fecha: DIA1 - 10 * DIA };
  const A = crearCultivo(caja1, { nombre: "A", especie: "Pleurotus ostreatus", inicio: DIA1, origen: lote }, db);
  const B = crearCultivo(caja1, { nombre: "B", inicio: DIA1 + DIA, origen: { tipo: "cultivo", cultivo_id: A.id, relacion: "inoculo" } }, db);
  const C = crearCultivo(caja1, { nombre: "C", inicio: DIA1 + 2 * DIA, origen: { tipo: "cultivo", cultivo_id: B.id, relacion: "division" } }, db);
  const D = crearCultivo(caja1, { nombre: "D", inicio: DIA1 + 3 * DIA, origen: { tipo: "cultivo", cultivo_id: B.id, relacion: "division" } }, db);
  const E = crearCultivo(caja2, { nombre: "E", inicio: DIA1 + 4 * DIA, origen: { tipo: "cultivo", cultivo_id: A.id, relacion: "inoculo" } }, db);
  const F = crearCultivo(caja2, {
    nombre: "F",
    inicio: DIA1 + 5 * DIA,
    // El mismo lote escrito de otra manera: mayúsculas y espacios no cuentan.
    origen: { tipo: "lote", proveedor: " micelios  del NORTE", referencia: "hk35", fecha: null },
  }, db);
  return { A, B, C, D, E, F };
}

const nombres = (nodos: readonly { nombre: string }[]) => nodos.map((n) => n.nombre);
const arbol = (nodos: readonly NodoDescendencia[]): unknown => nodos.map((n) => (n.hijos.length ? { [n.nombre]: arbol(n.hijos) } : n.nombre));

beforeEach(() => {
  db = abrirBaseDeDatos(":memory:");
  compartida.db = db;
  caja1 = estacion("AA:AA:AA:AA:AA:01", "caja1");
  caja2 = estacion("AA:AA:AA:AA:AA:02", "caja2");
});
afterEach(() => db.close());

describe("origen de un cultivo", () => {
  it("se guarda al empezarlo: de otro cultivo (con la relación) o de un lote externo", () => {
    const { A, B } = linajeDeEjemplo();
    expect(buscarCultivo(A.id, db)).toMatchObject({
      origen_cultivo_id: null,
      origen_relacion: null,
      lote_proveedor: "Micelios del Norte",
      lote_referencia: "HK35",
      lote_fecha: DIA1 - 10 * DIA,
    });
    expect(buscarCultivo(B.id, db)).toMatchObject({ origen_cultivo_id: A.id, origen_relacion: "inoculo", lote_proveedor: "", lote_fecha: null });
    // Sin origen, nada.
    expect(crearCultivo(caja1, { nombre: "Suelto", inicio: DIA1 }, db)).toMatchObject({ origen_cultivo_id: null, lote_proveedor: "" });
  });

  it("valida el origen: que el cultivo exista, la relación y que el lote diga algo", () => {
    expect(() => crearCultivo(caja1, { nombre: "x", inicio: DIA1, origen: { tipo: "cultivo", cultivo_id: 999, relacion: "inoculo" } }, db)).toThrow(
      /origen no existe/,
    );
    const a = crearCultivo(caja1, { nombre: "a", inicio: DIA1 }, db);
    expect(() =>
      crearCultivo(caja1, { nombre: "x", inicio: DIA1, origen: { tipo: "cultivo", cultivo_id: a.id, relacion: "otra" as "inoculo" } }, db),
    ).toThrow(/Di cómo viene de ese cultivo/);
    expect(() => crearCultivo(caja1, { nombre: "x", inicio: DIA1, origen: { tipo: "lote", proveedor: " ", referencia: "", fecha: null } }, db)).toThrow(
      /proveedor o la referencia/,
    );
    expect(() =>
      crearCultivo(caja1, { nombre: "x", inicio: DIA1, origen: { tipo: "lote", proveedor: "p".repeat(81), referencia: "", fecha: null } }, db),
    ).toThrow(/80/);
  });

  it("al editar: sin origen no lo toca, con `null` lo quita y se puede cambiar de cultivo a lote", () => {
    const { A, B } = linajeDeEjemplo();
    editarCultivo(B.id, { nombre: "B bis", inicio: B.inicio }, db);
    expect(buscarCultivo(B.id, db)).toMatchObject({ nombre: "B bis", origen_cultivo_id: A.id });
    editarCultivo(B.id, { nombre: "B", inicio: B.inicio, origen: { tipo: "lote", proveedor: "Otro", referencia: "", fecha: null } }, db);
    expect(buscarCultivo(B.id, db)).toMatchObject({ origen_cultivo_id: null, origen_relacion: null, lote_proveedor: "Otro" });
    editarCultivo(B.id, { nombre: "B", inicio: B.inicio, origen: null }, db);
    expect(buscarCultivo(B.id, db)).toMatchObject({ origen_cultivo_id: null, lote_proveedor: "", lote_referencia: "", lote_fecha: null });
  });

  it("no deja hacer ciclos: ni venir de sí mismo ni de uno que sale de él", () => {
    const { A, B, C } = linajeDeEjemplo();
    const de = (id: number) => ({ tipo: "cultivo" as const, cultivo_id: id, relacion: "inoculo" as const });
    expect(() => editarCultivo(A.id, { nombre: "A", inicio: A.inicio, origen: de(A.id) }, db)).toThrow(/sí mismo/);
    expect(() => editarCultivo(A.id, { nombre: "A", inicio: A.inicio, origen: de(B.id) }, db)).toThrow(/ciclo/);
    expect(() => editarCultivo(A.id, { nombre: "A", inicio: A.inicio, origen: de(C.id) }, db)).toThrow(/ciclo/);
    // Nada cambió.
    expect(buscarCultivo(A.id, db)?.origen_cultivo_id).toBeNull();
    // Entre ramas distintas sí se puede.
    const { E } = { E: crearCultivo(caja2, { nombre: "E2", inicio: DIA1, origen: de(A.id) }, db) };
    expect(editarCultivo(C.id, { nombre: "C", inicio: C.inicio, origen: de(E.id) }, db).origen_cultivo_id).toBe(E.id);
    // El formulario no ofrece como origen ni a él ni a los que salen de él.
    expect(nombres(opcionesOrigen(A.id, db))).not.toEqual(expect.arrayContaining(["A"]));
    // (C ya no sale de B: ahora viene de E2.)
    expect(nombres(opcionesOrigen(B.id, db)).sort()).toEqual(["A", "C", "E", "E2", "F"]);
  });
});

describe("genealogía", () => {
  it("ascendencia: del padre al primero de la cadena, con el lote de éste", () => {
    const { A, C } = linajeDeEjemplo();
    const asc = ascendencia(C.id, db)!;
    expect(nombres(asc.antepasados)).toEqual(["B", "A"]);
    expect(asc.antepasados.map((n) => n.relacion)).toEqual(["inoculo", null]);
    expect(asc.lote).toEqual({ proveedor: "Micelios del Norte", referencia: "HK35", fecha: DIA1 - 10 * DIA });
    // El primero: sin antepasados, con su propio lote.
    expect(ascendencia(A.id, db)).toMatchObject({ antepasados: [], lote: { referencia: "HK35" } });
    expect(ascendencia(999, db)).toBeNull();
  });

  it("descendencia: el árbol de lo que ha salido de él, por fecha de inicio", () => {
    const { A, B, C } = linajeDeEjemplo();
    expect(arbol(descendencia(A.id, db))).toEqual([{ B: ["C", "D"] }, "E"]);
    expect(contarDescendencia(descendencia(A.id, db))).toBe(4);
    expect(arbol(descendencia(B.id, db))).toEqual(["C", "D"]);
    expect(descendencia(C.id, db)).toEqual([]);
  });

  it("hermanos: los del mismo cultivo de origen o del mismo lote (sin mayúsculas ni espacios de más)", () => {
    const { A, B, C, E } = linajeDeEjemplo();
    expect(nombres(hermanos(C.id, db))).toEqual(["D"]);
    expect(nombres(hermanos(B.id, db))).toEqual(["E"]);
    expect(nombres(hermanos(A.id, db))).toEqual(["F"]);
    expect(claveLote({ proveedor: " micelios  del NORTE", referencia: "hk35" })).toBe(claveLote({ proveedor: "Micelios del Norte", referencia: "HK35" }));
    // Los cerrados también son hermanos, después de los en curso.
    cerrarCultivo(E.id, E.inicio + DIA, db);
    expect(hermanos(B.id, db)).toEqual([expect.objectContaining({ nombre: "E", en_curso: false })]);
    expect(hermanos(crearCultivo(caja1, { nombre: "Suelto", inicio: DIA1 }, db).id, db)).toEqual([]);
  });

  it("aunque la base tenga un ciclo hecho a mano, los recorridos terminan", () => {
    const { A, C } = linajeDeEjemplo();
    db.prepare("UPDATE cultivos SET origen_cultivo_id = ?, origen_relacion = 'inoculo' WHERE id = ?").run(C.id, A.id);
    expect(nombres(ascendencia(C.id, db)!.antepasados)).toEqual(["B", "A"]);
    expect(contarDescendencia(descendencia(A.id, db))).toBeLessThanOrEqual(5);
    expect(linajes(db).size).toBe(6);
  });

  it("linaje y lote de cada cultivo, y los grupos de dos o más para comparar", () => {
    const { A, C, E, F } = linajeDeEjemplo();
    const l = linajes(db);
    expect(l.get(C.id)).toEqual({ raiz: { id: A.id, nombre: "A" }, lote: { clave: claveLote({ proveedor: "Micelios del Norte", referencia: "HK35" }), nombre: "Micelios del Norte, ref. HK35" } });
    expect(l.get(E.id)?.raiz.id).toBe(A.id);
    expect(l.get(F.id)?.raiz.id).toBe(F.id);
    const grupos = gruposDeOrigen(db);
    expect(grupos[0]).toMatchObject({ tipo: "lote", ids: [F.id, E.id, expect.any(Number), C.id, expect.any(Number), A.id] });
    expect(grupos.find((g) => g.tipo === "linaje")).toMatchObject({ nombre: "A", ids: expect.arrayContaining([A.id, C.id, E.id]) });
    expect(grupos.some((g) => g.tipo === "linaje" && g.nombre === "F")).toBe(false);
  });
});

describe("al borrar", () => {
  it("un cultivo padre: sus hijos pasan a colgar de su origen, con su relación y una nota en el diario", () => {
    const { A, B, C, D } = linajeDeEjemplo();
    eliminarCultivo(B.id, db);
    expect(buscarCultivo(C.id, db)).toMatchObject({ origen_cultivo_id: A.id, origen_relacion: "division" });
    expect(nombres(ascendencia(D.id, db)!.antepasados)).toEqual(["A"]);
    expect(listarAnotaciones(C.id, db)[0].texto).toMatch(/Se borró su cultivo de origen, «B»: ahora cuelga de «A»/);
  });

  it("el primero de la cadena: sus hijos heredan su lote externo", () => {
    const { A, B, E } = linajeDeEjemplo();
    eliminarCultivo(A.id, db);
    for (const id of [B.id, E.id]) {
      expect(buscarCultivo(id, db)).toMatchObject({ origen_cultivo_id: null, origen_relacion: null, lote_proveedor: "Micelios del Norte", lote_referencia: "HK35" });
    }
    expect(listarAnotaciones(B.id, db)[0].texto).toMatch(/del lote del que venía aquel/);
    // Y siguen siendo hermanos entre ellos y del otro cultivo del lote.
    expect(nombres(hermanos(B.id, db)).sort()).toEqual(["E", "F"]);
  });

  it("uno sin origen: sus hijos se quedan sin origen, y lo dice su diario", () => {
    const P = crearCultivo(caja1, { nombre: "P", inicio: DIA1 }, db);
    const H = crearCultivo(caja1, { nombre: "H", inicio: DIA1, origen: { tipo: "cultivo", cultivo_id: P.id, relacion: "division" } }, db);
    eliminarCultivo(P.id, db);
    expect(buscarCultivo(H.id, db)).toMatchObject({ origen_cultivo_id: null, origen_relacion: null, lote_proveedor: "" });
    expect(listarAnotaciones(H.id, db)[0].texto).toMatch(/tampoco/);
  });

  it("la caja: los cultivos de otras cajas que salían de los suyos suben al antepasado que se queda", () => {
    // A en la caja 2; B (de A) y C (de B) en la caja 1; D (de C) en la caja 2.
    const A = crearCultivo(caja2, { nombre: "A", inicio: DIA1 }, db);
    const B = crearCultivo(caja1, { nombre: "B", inicio: DIA1, origen: { tipo: "cultivo", cultivo_id: A.id, relacion: "inoculo" } }, db);
    const C = crearCultivo(caja1, { nombre: "C", inicio: DIA1, origen: { tipo: "cultivo", cultivo_id: B.id, relacion: "inoculo" } }, db);
    const D = crearCultivo(caja2, { nombre: "D", inicio: DIA1, origen: { tipo: "cultivo", cultivo_id: C.id, relacion: "division" } }, db);
    expect(eliminarEstacion(caja1, db)).toBe(true);
    expect(buscarCultivo(C.id, db)).toBeNull();
    expect(buscarCultivo(D.id, db)).toMatchObject({ origen_cultivo_id: A.id, origen_relacion: "division" });
    expect(nombres(descendencia(A.id, db))).toEqual(["D"]);
  });
});

describe("contaminación y hermanos", () => {
  it("reconoce una incidencia de contaminación por sus palabras", () => {
    for (const t of ["Moho verde en una esquina", "Contaminado por bacterias", "trichoderma", "Telaraña gris (cobweb)"]) expect(esContaminacion(t)).toBe(true);
    for (const t of ["Se fue la luz", "Plaga de mosquitos", "Humedad baja"]) expect(esContaminacion(t)).toBe(false);
  });

  it("avisa de los hermanos en curso y les crea la tarea una sola vez", () => {
    const { C, D, E } = linajeDeEjemplo();
    expect(avisoHermanos(C.id, db)).toBeNull();
    anotar(C.id, { tipo: "incidencia", texto: "Se fue la luz un rato", ts: DIA1 + 3 * DIA }, db);
    expect(avisoHermanos(C.id, db)).toBeNull();
    anotar(C.id, { tipo: "incidencia", texto: "Moho verde en la cara norte", ts: DIA1 + 4 * DIA }, db);
    const aviso = avisoHermanos(C.id, db)!;
    expect(aviso.incidencia.texto).toBe("Moho verde en la cara norte");
    expect(aviso.hermanos).toEqual([expect.objectContaining({ id: D.id, con_tarea: false })]);

    const ahora = DIA1 + 4 * DIA + 3_600;
    expect(crearTareasHermanos(C.id, ZONA, ahora, db)).toEqual({ creadas: 1, yaTenian: 0 });
    const tareas = tareasPendientes({ cultivoId: D.id }, db);
    expect(tareas).toEqual([expect.objectContaining({ titulo: TITULO_REVISAR_HERMANO, tipo: "cultivo", cultivo_id: D.id })]);
    expect(tareas[0].detalle).toMatch(/«C».*Moho verde/);
    expect(avisoHermanos(C.id, db)!.hermanos[0].con_tarea).toBe(true);
    expect(crearTareasHermanos(C.id, ZONA, ahora, db)).toEqual({ creadas: 0, yaTenian: 1 });

    // Uno de otra rama del linaje (E viene de A, no de B) no es hermano de C.
    expect(tareasPendientes({ cultivoId: E.id }, db)).toEqual([]);
    // Un hermano cerrado no se avisa.
    cerrarCultivo(D.id, ahora, db);
    expect(avisoHermanos(C.id, db)).toBeNull();
  });

  it("una incidencia en la papelera no cuenta", () => {
    const { C } = linajeDeEjemplo();
    const a = anotar(C.id, { tipo: "incidencia", texto: "Moho", ts: DIA1 + 3 * DIA }, db);
    db.prepare("UPDATE anotaciones SET borrada_en = ? WHERE id = ?").run(DIA1 + 4 * DIA, a.id);
    expect(avisoHermanos(C.id, db)).toBeNull();
  });
});

describe("agrupar por linaje y por lote", () => {
  it("/rendimiento lee las agrupaciones nuevas y agrupa con ellas", () => {
    const { A, F } = linajeDeEjemplo();
    crearCultivo(caja1, { nombre: "Suelto", inicio: DIA1 }, db);
    expect(leerPeticionRendimiento({ agrupar: "linaje" }, ZONA).agrupar).toBe("linaje");
    expect(leerPeticionRendimiento({ agrupar: "lote" }, ZONA).agrupar).toBe("lote");
    const fichas = fichasRendimiento(ZONA, DIA1 + 30 * DIA, db);
    const porLinaje = agruparFichas(fichas, "linaje");
    expect(porLinaje.map((g) => [g.nombre, g.cultivos])).toEqual([
      ["A", 5],
      ["F", 1],
      ["Suelto", 1],
    ]);
    expect(porLinaje[0].clave).toBe(String(A.id));
    const porLote = agruparFichas(fichas, "lote");
    // El mismo lote escrito de dos maneras es un solo grupo.
    expect(porLote.map((g) => g.cultivos)).toEqual([6, 1]);
    expect(porLote[0].nombre).toMatch(/^micelios del norte, ref\. hk35$/i);
    expect(porLote[1].nombre).toBe("Sin lote externo");
    expect(fichas.find((f) => f.cultivo.id === F.id)?.linaje.lote?.clave).toBe(porLote[0].clave);
  });

  it("«Comparar» dice el origen, el linaje, el lote y las incidencias de cada uno", () => {
    const { A, C } = linajeDeEjemplo();
    anotar(C.id, { tipo: "incidencia", texto: "Moho", ts: DIA1 + 3 * DIA }, db);
    const r = compararCultivos([A.id, C.id], DIA1 + 10 * DIA, ZONA, db);
    if (r.tipo !== "valida") throw new Error(r.mensaje);
    expect(r.cultivos.map((c) => c.origen)).toEqual(["Lote: Micelios del Norte, ref. HK35 (21 nov 2026)", "División de «B»"]);
    expect(r.cultivos.map((c) => c.linaje.raiz.nombre)).toEqual(["A", "A"]);
    expect(r.cultivos.map((c) => c.incidencias)).toEqual([0, 1]);
  });
});

describe("migración 32", () => {
  it("se aplica sobre una base con cultivos: quedan sin origen y lo demás igual", () => {
    const vieja = new DatabaseSync(":memory:");
    vieja.exec("PRAGMA foreign_keys = ON;");
    aplicarMigraciones(vieja, MIGRACIONES.filter((m) => m.id < 32));
    vieja.prepare("INSERT INTO estaciones (mac, nombre, direccion, origen) VALUES ('AA', 'c', 'x', 'manual')").run();
    vieja.prepare("INSERT INTO cultivos (estacion_id, nombre, especie, sustrato, inicio, notas) VALUES (1, 'Viejo', 'e', 's', 100, '')").run();
    expect(aplicarMigraciones(vieja)).toEqual(MIGRACIONES.filter((m) => m.id >= 32).map((m) => m.id));
    expect(vieja.prepare("SELECT nombre, origen_cultivo_id, origen_relacion, lote_proveedor, lote_referencia, lote_fecha FROM cultivos").get()).toEqual({
      nombre: "Viejo",
      origen_cultivo_id: null,
      origen_relacion: null,
      lote_proveedor: "",
      lote_referencia: "",
      lote_fecha: null,
    });
    expect(() => vieja.prepare("UPDATE cultivos SET origen_relacion = 'otra'").run()).toThrow(/CHECK/);
    vieja.close();
  });
});

// --- Páginas -----------------------------------------------------------------------------

type Busqueda = Record<string, string>;

async function paginaCultivo(id: number, busqueda: Busqueda = {}): Promise<string> {
  const { DetalleCultivo } = await import("@/app/cultivos/[id]/cultivo");
  const nodo = (await DetalleCultivo({
    params: Promise.resolve({ id: String(id) }),
    searchParams: Promise.resolve(busqueda),
    pagina: "resumen",
  })) as ReactNode;
  return renderToStaticMarkup(createElement("div", null, nodo));
}

describe("página del cultivo", () => {
  it("enseña su ascendencia y su descendencia con enlaces, y sus hermanos", async () => {
    const { A, B, C, D } = linajeDeEjemplo();
    const html = await paginaCultivo(B.id);
    const linaje = /data-linaje="true">([\s\S]*?)<\/section>/.exec(html)?.[1] ?? "";
    expect(linaje).toContain("Origen y linaje");
    expect(linaje).toMatch(/data-lote="true">[\s\S]*Micelios del Norte, ref\. HK35/);
    expect(linaje).toContain(`data-antepasado="${A.id}"`);
    expect(linaje).toContain(`href="/cultivos/${A.id}"`);
    for (const h of [C, D]) {
      expect(linaje).toContain(`data-descendiente="${h.id}"`);
      expect(linaje).toContain(`href="/cultivos/${h.id}"`);
    }
    expect(linaje).toMatch(/data-hermanos="1"[\s\S]*>E</);
    expect(linaje).toContain(`href="/cultivos/${B.id}/etiqueta"`);
    expect(linaje).toContain(`/cultivos/todos?ids=${B.id},`);
    expect(linaje).toContain(`href="/cultivos?panel=nuevo&amp;origen=${B.id}"`);
  });

  it("el linaje va en la ficha, detrás de «Cómo va» y de «Tareas», en un plegable con su resumen en el título", async () => {
    const { B } = linajeDeEjemplo();
    const html = await paginaCultivo(B.id);
    const orden = ['id="resumen"', 'id="estado"', 'id="tareas"', 'id="ficha"', 'data-plegable="linaje"', 'id="linaje"'].map((t) => html.indexOf(t));
    expect(orden.every((i) => i >= 0)).toBe(true);
    expect([...orden].sort((a, b) => a - b)).toEqual(orden);
    // Plegable solo en estrecho y sin `open`: lo abre la hoja con sitio, un toque o su ancla.
    expect(html).toMatch(
      /<details[^>]*data-plegable="linaje"><summary><h3[^>]*>Origen y linaje<\/h3><span[^>]*data-resumen-plegable="true">viene de «A», 1 hermano, 2 descendientes<\/span><\/summary><div id="linaje"/,
    );
  });

  it("el resumen del linaje para el título de su plegable", () => {
    const { A, B, C } = linajeDeEjemplo();
    const de = (id: number) => resumenLinaje(ascendencia(id, db)!, descendencia(id, db), hermanos(id, db));
    expect(de(A.id)).toMatch(/^lote externo, /);
    expect(de(B.id)).toBe("viene de «A», 1 hermano, 2 descendientes");
    expect(de(C.id)).toBe("viene de «B», 1 hermano");
    const suelto = crearCultivo(caja1, { nombre: "Sin origen", inicio: DIA1 }, db);
    expect(de(suelto.id)).toBe("sin origen apuntado");
  });

  it("sin origen ni descendencia lo dice en una línea", async () => {
    const c = crearCultivo(caja1, { nombre: "Suelto", inicio: DIA1 }, db);
    expect(await paginaCultivo(c.id)).toContain('data-genealogia="vacia"');
  });

  it("contaminado, avisa de los hermanos en curso y ofrece crearles la tarea", async () => {
    const { C, D } = linajeDeEjemplo();
    anotar(C.id, { tipo: "incidencia", texto: "Moho verde", ts: DIA1 + 3 * DIA }, db);
    const html = await paginaCultivo(C.id);
    expect(html).toMatch(new RegExp(`data-aviso-hermanos="1"[\\s\\S]*href="/cultivos/${D.id}"`));
    expect(html).toContain("data-revisar-hermanos");
    expect(html).toContain("Crear la tarea de revisarlos (1)");
    expect(await paginaCultivo(D.id)).not.toContain("data-aviso-hermanos");
  });

  it("abierto desde el QR (?desde=qr), lleva primero a anotar, hacer una foto o apuntar una cosecha en el panel derecho", async () => {
    const c = crearCultivo(caja1, { nombre: "Bloque", inicio: DIA1 }, db);
    expect(await paginaCultivo(c.id)).not.toContain("data-desde-qr");
    // Sin el panel abierto, las tres acciones son enlaces que lo abren.
    const html = await paginaCultivo(c.id, { desde: "qr" });
    expect(html.indexOf("data-desde-qr")).toBeLessThan(html.indexOf('id="resumen"'));
    expect([...html.matchAll(/data-accion-qr="(\w+)"/g)].map((m) => m[1])).toEqual(["anotar", "foto", "cosecha"]);
    expect(html).toMatch(new RegExp(`<a(?=[^>]*href="/cultivos/${c.id}\\?desde=qr&amp;panel=anotar")[^>]*data-accion-qr="anotar"`));
    expect(html).toMatch(new RegExp(`<a(?=[^>]*href="/cultivos/${c.id}\\?desde=qr&amp;panel=anotar&amp;anotar=cosecha")[^>]*data-accion-qr="cosecha"`));
    expect(html).not.toContain('id="fotos-anotacion"');
    // Con el panel abierto, «Hacer una foto» es la etiqueta del campo de fotos del formulario.
    const conPanel = await paginaCultivo(c.id, { desde: "qr", panel: "anotar" });
    expect(conPanel).toMatch(/<label for="fotos-anotacion"[^>]*data-accion-qr="foto"/);
    expect(conPanel).toContain('id="fotos-anotacion"');
    expect(conPanel).toContain('data-tipo-anotacion="nota"');
    const cosecha = await paginaCultivo(c.id, { desde: "qr", panel: "anotar", anotar: "cosecha" });
    expect(cosecha).toContain('data-tipo-anotacion="cosecha"');
    expect(cosecha).toContain('id="peso-anotacion"');
  });
});
