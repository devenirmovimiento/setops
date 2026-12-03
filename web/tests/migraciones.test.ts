import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { afterEach, describe, expect, it } from "vitest";
import { abrirBaseDeDatos } from "@/lib/db";
import { MIGRACIONES, aplicarMigraciones } from "@/lib/db/migraciones";
import { leerHistorico } from "@/lib/historico";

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

  it("las lecturas anteriores a la actividad de los actuadores se leen con las columnas nuevas a null", () => {
    const db = new DatabaseSync(":memory:");
    db.exec("PRAGMA foreign_keys = ON");
    aplicarMigraciones(db, MIGRACIONES.filter((m) => m.id < 5));
    db.prepare("INSERT INTO estaciones (mac, nombre, direccion, origen) VALUES ('AA:BB:CC:DD:EE:FF', 'caja1', 'x', 'manual')").run();
    db.prepare("INSERT INTO lecturas (estacion_id, ts, humedad_pct, co2_ppm, temperatura_c) VALUES (1, 1000, 90, 700, 21)").run();

    expect(aplicarMigraciones(db)).toEqual(MIGRACIONES.filter((m) => m.id >= 5).map((m) => m.id));
    expect(db.prepare("SELECT * FROM lecturas").get()).toMatchObject({
      humedad_pct: 90,
      atomizador_a_on: null,
      atomizador_b_on: null,
      ventilador_on: null,
      calentador_on: null,
      scd40_temperatura_c: null,
      scd40_humedad_pct: null,
      wifi_rssi_dbm: null,
      uptime_s: null,
    });
    const puntos = leerHistorico(1, "24h", 1030, db);
    expect(puntos).toHaveLength(1);
    expect(puntos[0]).toMatchObject({ humedad_pct: 90, calentador_on: null, ventilador_on: null });
    db.close();
  });

  it("la de recetas se aplica sobre una base con cultivos y programaciones, que quedan sin receta ni fase", () => {
    const db = new DatabaseSync(":memory:");
    db.exec("PRAGMA foreign_keys = ON");
    aplicarMigraciones(db, MIGRACIONES.filter((m) => m.id < 13));
    db.prepare("INSERT INTO estaciones (mac, nombre, direccion, origen) VALUES ('AA:BB:CC:DD:EE:FF', 'caja1', 'x', 'manual')").run();
    db.prepare("INSERT INTO cultivos (estacion_id, nombre, inicio) VALUES (1, 'Gírgola 1', 1000)").run();
    db.prepare(
      "INSERT INTO programaciones (cultivo_id, perfil, perfil_nombre, cuando, creada_en, actualizada_en) VALUES (1, 'predefinido:girgola', 'G', 2000, 1000, 1000)",
    ).run();

    expect(aplicarMigraciones(db)).toEqual(MIGRACIONES.filter((m) => m.id >= 13).map((m) => m.id));
    expect(db.prepare("SELECT nombre, inicio, receta FROM cultivos").get()).toEqual({ nombre: "Gírgola 1", inicio: 1000, receta: null });
    expect(db.prepare("SELECT perfil, cuando, estado, fase, fase_dias FROM programaciones").get()).toEqual({
      perfil: "predefinido:girgola",
      cuando: 2000,
      estado: "pendiente",
      fase: null,
      fase_dias: null,
    });
    expect(db.prepare("SELECT COUNT(*) AS n FROM recetas").get()).toEqual({ n: 0 });
    // La duración de una fase no admite valores fuera de 1 a 120 ni en la base.
    db.prepare("INSERT INTO recetas (nombre) VALUES ('r')").run();
    expect(() =>
      db.prepare("INSERT INTO receta_fases (receta_id, orden, nombre, perfil, dias) VALUES (1, 0, 'f', 'predefinido:girgola', 121)").run(),
    ).toThrow();
    db.close();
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
