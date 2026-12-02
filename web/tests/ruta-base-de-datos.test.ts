import path from "node:path";
import { describe, expect, it } from "vitest";
import { rutaBaseDeDatos, rutaDesdeDatabaseUrl } from "@/lib/db";

describe("ruta de la base de datos", () => {
  it("acepta DATABASE_URL de SQLite con y sin esquema", () => {
    expect(rutaDesdeDatabaseUrl("file:/data/setops.db")).toBe("/data/setops.db");
    expect(rutaDesdeDatabaseUrl("file:///data/setops.db")).toBe("/data/setops.db");
    expect(rutaDesdeDatabaseUrl("sqlite:/data/x.db?modo=rw")).toBe("/data/x.db");
    expect(rutaDesdeDatabaseUrl("/srv/setops.db")).toBe("/srv/setops.db");
    expect(rutaDesdeDatabaseUrl("file:./datos/x.db")).toBe(path.resolve("datos/x.db"));
  });

  it("ignora DATABASE_URL de otros motores o vacío", () => {
    expect(rutaDesdeDatabaseUrl("postgresql://u:p@localhost:5432/db")).toBeNull();
    expect(rutaDesdeDatabaseUrl("")).toBeNull();
    expect(rutaDesdeDatabaseUrl(undefined)).toBeNull();
  });

  it("SETOPS_DB manda sobre DATABASE_URL y sin nada usa datos/setops.db", () => {
    expect(rutaBaseDeDatos({ SETOPS_DB: "/a/b.db", DATABASE_URL: "file:/data/setops.db" })).toBe("/a/b.db");
    expect(rutaBaseDeDatos({ DATABASE_URL: "file:/data/setops.db" })).toBe("/data/setops.db");
    expect(rutaBaseDeDatos({ DATABASE_URL: "postgresql://x/y" })).toBe(path.join(process.cwd(), "datos", "setops.db"));
    expect(rutaBaseDeDatos({})).toBe(path.join(process.cwd(), "datos", "setops.db"));
  });
});
