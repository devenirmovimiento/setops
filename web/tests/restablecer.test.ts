// Restablecer la instalación (src/lib/restablecer.ts): borra lo elegido y nada más, guarda antes
// una copia, y ni el historial de la caja ni el mDNS traen de vuelta lo borrado.

import { existsSync, mkdtempSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { abrirBaseDeDatos } from "@/lib/db";
import { guardarEstacion } from "@/lib/estaciones";
import { estaIgnorada } from "@/lib/estaciones-ignoradas";
import { rellenarConHistorial } from "@/lib/relleno-historial";
import { PARTES, borrarCopiaRestablecer, copiasRestablecer, partesConIncluidas, restablecer, textoCuentas } from "@/lib/restablecer";

const AHORA = 1_798_000_000;
const MAC = "AA:BB:CC:DD:EE:01";
const info = { mac: MAC, nombre: "caja1", version: "0.30.0", api: 1, hardware: "", capacidades: [], auth: "ninguna" } as unknown as Parameters<typeof guardarEstacion>[0];

let db: DatabaseSync;
let dir: string;
const n = (tabla: string) => Number((db.prepare(`SELECT COUNT(*) AS n FROM ${tabla}`).get() as { n: number }).n);
const borrar = (partes: string[], copia = false) => restablecer(partes, { db, copia, carpetaCopias: dir, carpetaFotos: path.join(dir, "camara"), ahora_ms: AHORA * 1000 });

beforeEach(() => {
  dir = mkdtempSync(path.join(tmpdir(), "setops-restablecer-"));
  db = abrirBaseDeDatos(path.join(dir, "setops.db"));
  const { estacion } = guardarEstacion(info, "caja1.local", "manual", db);
  db.exec(`
    UPDATE estaciones SET token = 'secreto-de-caja', camara_url = 'http://camara/foto' WHERE id = ${estacion.id};
    INSERT INTO lecturas (estacion_id, ts, temperatura_c) VALUES (1, ${AHORA - 600}, 20), (1, ${AHORA - 540}, 21);
    INSERT INTO sucesos_web (ts, tipo, gravedad, mensaje) VALUES (${AHORA - 50}, 'copia', 'info', 'Copia');
    INSERT INTO cultivos (id, estacion_id, nombre, inicio, creado_en) VALUES (1, 1, 'Seta', ${AHORA - 9000}, ${AHORA - 9000});
    INSERT INTO anotaciones (cultivo_id, ts, tipo, texto) VALUES (1, ${AHORA - 800}, 'nota', 'hola');
    INSERT INTO capturas (estacion_id, ts, ancho, alto, bytes) VALUES (1, ${AHORA - 700}, 10, 10, 10);
    INSERT INTO mantenimientos (estacion_id, tipo, fecha) VALUES (1, 'filtro', ${AHORA - 500});
    INSERT INTO zonas (nombre, orden) VALUES ('Sótano', 1);
    INSERT INTO ajustes_web (clave, valor, actualizado_en) VALUES ('precio_kwh', '0.2', 1), ('novedades_vistas', '0.33.0', 1);
  `);
});

afterEach(() => {
  db.close();
  rmSync(dir, { recursive: true, force: true });
});

describe("restablecer la instalación", () => {
  it("cada parte nombra tablas que existen, y ninguna tabla con datos de la persona se queda sin parte", () => {
    const tablas = (db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'").all() as { name: string }[]).map((t) => t.name);
    const directas = new Set(PARTES.flatMap((p) => p.tablas));
    for (const t of directas) expect(tablas).toContain(t);
    // Las que no nombra ninguna parte caen en cascada con una que sí, o son internas.
    const INTERNAS = ["ajustes_web", "migraciones", "lider", "vistas", "vistas_ocultos"];
    const cubierta = (t: string, vistas = new Set<string>()): boolean => {
      if (directas.has(t)) return true;
      if (vistas.has(t)) return false;
      vistas.add(t);
      return (db.prepare(`PRAGMA foreign_key_list(${t})`).all() as { table: string; on_delete: string }[]).some((f) => f.on_delete === "CASCADE" && cubierta(f.table, vistas));
    };
    // `receta_insumos` y compañía incluidas: una tabla nueva sin parte hace fallar esto.
    expect(tablas.filter((t) => !INTERNAS.includes(t) && !cubierta(t))).toEqual([]);
  });

  it("solo el histórico: se van las medidas, y quedan la caja con su contraseña, el cultivo y lo demás", () => {
    borrar(["historico"]);
    expect([n("lecturas"), n("eventos")]).toEqual([0, 0]);
    expect([n("cultivos"), n("anotaciones"), n("capturas"), n("mantenimientos"), n("zonas")]).toEqual([1, 1, 1, 1, 1]);
    expect(db.prepare("SELECT token, camara_url FROM estaciones").get()).toEqual({ token: "secreto-de-caja", camara_url: "http://camara/foto" });
    // Lo que se ha hecho queda en la actividad.
    expect(db.prepare("SELECT tipo FROM sucesos_web").all()).toEqual([{ tipo: "restablecida" }]);
  });

  it("los ajustes: solo los de la persona, no los apuntes internos", () => {
    borrar(["ajustes"]);
    expect(n("zonas")).toBe(0);
    expect(db.prepare("SELECT clave FROM ajustes_web").all()).toEqual([{ clave: "novedades_vistas" }]);
    expect(n("lecturas")).toBe(2);
  });

  it("quitar las cajas arrastra lo suyo, y no vuelven solas hasta darlas de alta", () => {
    expect(partesConIncluidas(["estaciones", "inventada"]).map((p) => p.id)).toEqual(["historico", "capturas", "cultivos", "mantenimientos", "estaciones"]);
    borrar(["estaciones"]);
    expect([n("estaciones"), n("cultivos"), n("capturas"), n("lecturas")]).toEqual([0, 0, 0, 0]);
    expect(estaIgnorada(MAC.toLowerCase().replaceAll(":", ""), db)).toBe(true);
    guardarEstacion(info, "caja1.local", "manual", db);
    expect(estaIgnorada(MAC, db)).toBe(false);
  });

  it("guarda antes una copia con todo, que se puede listar y borrar", () => {
    const { copia } = borrar(["historico"], true);
    expect(copiasRestablecer(dir).map((c) => c.nombre)).toEqual([copia]);
    const previa = new DatabaseSync(path.join(dir, copia!), { readOnly: true });
    expect(previa.prepare("SELECT COUNT(*) AS n FROM lecturas").get()).toEqual({ n: 2 });
    previa.close();
    expect(borrarCopiaRestablecer("../setops.db", dir)).toBe(false);
    expect(borrarCopiaRestablecer("setops.db", dir)).toBe(false);
    expect(borrarCopiaRestablecer(copia!, dir)).toBe(true);
    expect(existsSync(path.join(dir, "setops.db"))).toBe(true);
  });

  it("si la copia falla, o no se elige nada, no borra nada", () => {
    expect(() => restablecer(["historico"], { db, carpetaCopias: path.join(dir, "no-existe"), ahora_ms: AHORA * 1000 })).toThrow();
    expect(() => borrar([])).toThrow(/nada/);
    expect(n("lecturas")).toBe(2);
    expect(readdirSync(dir).filter((f) => f.startsWith("setops-antes"))).toEqual([]);
  });

  it("el historial de la caja no trae de vuelta lo de antes", async () => {
    borrar(["historico"]);
    // La caja lleva 1 h encendida y guarda una muestra por minuto; han pasado 5 min desde el borrado.
    const uptime = 3600;
    const ahora_s = AHORA + 300;
    const muestras = Array.from({ length: 59 }, (_, i) => ({
      uptime_s: (i + 1) * 60,
      temperatura_c: 20,
      humedad_pct: 80,
      co2_ppm: 500,
      actuadores: { atomizador_a: 0, atomizador_b: 0, ventilador: 0, calentador: 0 },
    }));
    const cliente = { historial: async () => ({ uptime_s: uptime, muestras, siguiente_s: null }) } as unknown as Parameters<typeof rellenarConHistorial>[1];
    const r = await rellenarConHistorial(1, cliente, { uptime_s: uptime, visto_s: ahora_s, db, ahora: () => ahora_s * 1000 });
    expect(r.minutos).toBeGreaterThan(0);
    expect(Number((db.prepare("SELECT MIN(ts) AS t FROM lecturas").get() as { t: number }).t)).toBeGreaterThanOrEqual(AHORA);
  });

  it("el inventario se vacía, pero lo montado en las cajas vuelve a apuntarse", () => {
    db.exec("INSERT INTO insumos (nombre, categoria, unidad, creado_en) VALUES ('Grano de prueba', 'sustrato', 'kg', 1)");
    borrar(["inventario"]);
    expect(db.prepare("SELECT DISTINCT categoria FROM insumos").all()).toEqual([{ categoria: "equipo" }]);
  });

  it("dice cuánto hay de cada parte", () => {
    const de = (id: string) => textoCuentas(PARTES.find((p) => p.id === id)!, db);
    expect(de("mantenimientos")).toBe("1 mantenimiento");
    expect(de("ajustes")).toBe("1 zona");
    db.exec("DELETE FROM insumos");
    expect(de("inventario")).toBe("nada guardado");
    expect(de("cultivos")).toContain("1 cultivo, 1 anotación");
  });
});
