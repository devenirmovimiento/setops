import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { afterEach, describe, expect, it } from "vitest";
import { abrirBaseDeDatos } from "@/lib/db";
import { MIGRACIONES, aplicarMigraciones } from "@/lib/db/migraciones";

const carpetas: string[] = [];
afterEach(() => {
  for (const c of carpetas.splice(0)) rmSync(c, { recursive: true, force: true });
});

describe("migraciones", () => {
  it("crea el archivo y aplica todas al abrir una base nueva", () => {
    const dir = mkdtempSync(path.join(process.env.TMPDIR ?? tmpdir(), "setops-"));
    carpetas.push(dir);
    const ruta = path.join(dir, "sub", "setops.db");
    const db = abrirBaseDeDatos(ruta);
    const ids = (db.prepare("SELECT id FROM migraciones ORDER BY id").all() as { id: number }[]).map((f) => f.id);
    expect(ids).toEqual(MIGRACIONES.map((m) => m.id));
    db.close();

    // Al volver a abrir no repite nada.
    const otra = new DatabaseSync(ruta);
    expect(aplicarMigraciones(otra)).toEqual([]);
    otra.close();
  });

  it("deshace una migración que falla y no la apunta", () => {
    const db = new DatabaseSync(":memory:");
    expect(() =>
      aplicarMigraciones(db, [
        ...MIGRACIONES,
        { id: 999, nombre: "rota", sql: "CREATE TABLE a (x); CREATE TABLE estaciones (y);" },
      ]),
    ).toThrow(/999/);
    const tablas = db.prepare("SELECT name FROM sqlite_master WHERE name = 'a'").all();
    expect(tablas).toEqual([]);
    expect(db.prepare("SELECT COUNT(*) AS n FROM migraciones").get()).toEqual({ n: MIGRACIONES.length });
  });
});
