import type { DatabaseSync } from "node:sqlite";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { abrirBaseDeDatos } from "@/lib/db";
import { agregarHoras, resumenHistorico } from "@/lib/historico";

// La acción de servidor usa la base compartida y las cabeceras de Next: se sustituyen por
// una base en memoria y una petición sin cookies (sin SETOPS_CLAVE no hace falta sesión).
const compartida = vi.hoisted(() => ({ db: null as DatabaseSync | null }));
vi.mock("@/lib/db", async (original) => ({
  ...(await original<typeof import("@/lib/db")>()),
  db: () => compartida.db!,
}));
vi.mock("next/headers", () => ({ cookies: async () => ({ get: () => undefined }) }));
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));

let db: DatabaseSync;
let caja1: number;
let caja2: number;
beforeEach(() => {
  delete process.env.SETOPS_CLAVE;
  db = abrirBaseDeDatos(":memory:");
  compartida.db = db;
  const alta = db.prepare("INSERT INTO estaciones (mac, nombre, direccion, origen) VALUES (?, ?, 'x', 'manual')");
  caja1 = Number(alta.run("AA:BB:CC:DD:EE:01", "caja1").lastInsertRowid);
  caja2 = Number(alta.run("AA:BB:CC:DD:EE:02", "caja2").lastInsertRowid);
});
afterEach(() => db.close());

function lectura(estacion: number, ts: number) {
  db.prepare("INSERT INTO lecturas (estacion_id, ts, humedad_pct) VALUES (?, ?, 90)").run(estacion, ts);
}

describe("resumenHistorico", () => {
  it("sin lecturas da cero y sin fechas", () => {
    expect(resumenHistorico(caja1, db)).toEqual({ lecturas: 0, horas: 0, primera: null, ultima: null });
  });

  it("cuenta las lecturas de la estación y da la primera y la última", () => {
    lectura(caja1, 1_000_200);
    lectura(caja1, 1_000_080);
    lectura(caja1, 1_000_140);
    lectura(caja2, 900_000);
    expect(resumenHistorico(caja1, db)).toEqual({ lecturas: 3, horas: 0, primera: 1_000_080, ultima: 1_000_200 });
    expect(resumenHistorico(caja2, db)).toMatchObject({ lecturas: 1, primera: 900_000, ultima: 900_000 });
  });

  it("con la retención aplicada, la primera fecha sale de las horas resumidas", () => {
    // Una hora resumida cuyas filas por minuto ya ha borrado la retención.
    lectura(caja1, 720_060);
    expect(agregarHoras(caja1, 720_000, 723_600, 1_000_000, db)).toBe(1);
    db.prepare("DELETE FROM lecturas WHERE ts = 720060").run();
    lectura(caja1, 1_000_080);
    expect(resumenHistorico(caja1, db)).toEqual({ lecturas: 1, horas: 1, primera: 720_000, ultima: 1_000_080 });
  });

  it("si la hora resumida es la de la primera lectura, manda el minuto exacto", () => {
    lectura(caja1, 720_060 + 2_400);
    lectura(caja1, 720_060 + 4_000);
    expect(agregarHoras(caja1, 720_000, 723_600, 1_000_000, db)).toBe(1);
    expect(resumenHistorico(caja1, db)).toEqual({ lecturas: 2, horas: 1, primera: 722_460, ultima: 724_060 });
  });
});

describe("acción eliminar", () => {
  const formulario = (campos: Record<string, string>) => {
    const datos = new FormData();
    for (const [k, v] of Object.entries(campos)) datos.set(k, v);
    return datos;
  };
  const existe = (id: number) => db.prepare("SELECT 1 FROM estaciones WHERE id = ?").get(id) !== undefined;

  it("sin el campo de confirmación no borra nada", async () => {
    lectura(caja1, 1_000_000);
    const { eliminar } = await import("@/app/acciones");
    await expect(eliminar(formulario({ id: String(caja1) }))).resolves.toBeUndefined();
    await expect(eliminar(formulario({ id: String(caja1), confirmar: "si" }))).resolves.toBeUndefined();
    expect(existe(caja1)).toBe(true);
    expect(resumenHistorico(caja1, db).lecturas).toBe(1);
  });

  it("con la confirmación borra la estación y su histórico y vuelve a la portada", async () => {
    lectura(caja1, 1_000_000);
    lectura(caja2, 1_000_000);
    const { eliminar } = await import("@/app/acciones");
    const { CONFIRMACION_QUITAR } = await import("@/lib/estaciones");
    const error = await eliminar(formulario({ id: String(caja1), confirmar: CONFIRMACION_QUITAR })).then(
      () => null,
      (e: unknown) => e as { digest?: string },
    );
    expect(error?.digest).toMatch(/^NEXT_REDIRECT;[^;]*;\/;/);
    expect(existe(caja1)).toBe(false);
    expect(resumenHistorico(caja1, db).lecturas).toBe(0);
    expect(existe(caja2)).toBe(true);
    expect(resumenHistorico(caja2, db).lecturas).toBe(1);
  });
});
