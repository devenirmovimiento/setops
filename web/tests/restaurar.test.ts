// setops-restaurar (docker/restaurar.sh), el script de la imagen que pone como base la copia de
// antes de actualizar: se ejecuta de verdad sobre una carpeta temporal (SETOPS_DB apuntando a
// ella). Nombre con «../», copia que no existe, copia dañada y camino feliz.

import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { afterEach, describe, expect, it } from "vitest";

const SCRIPT = new URL("../docker/restaurar.sh", import.meta.url).pathname;
const COPIA = "setops-antes-de-0.3.0-20261207-101500.db";

const carpetas: string[] = [];
afterEach(() => {
  for (const c of carpetas.splice(0)) rmSync(c, { recursive: true, force: true });
});

function preparar() {
  const dir = mkdtempSync(path.join(tmpdir(), "setops-restaurar-"));
  carpetas.push(dir);
  const base = path.join(dir, "setops.db");
  const copias = path.join(dir, "copias-actualizacion");
  mkdirSync(copias);
  const crear = (ruta: string, valor: string) => {
    const db = new DatabaseSync(ruta);
    db.exec("CREATE TABLE t (v TEXT)");
    db.prepare("INSERT INTO t VALUES (?)").run(valor);
    db.close();
  };
  crear(base, "rota");
  writeFileSync(`${base}-shm`, "x");
  crear(path.join(copias, COPIA), "buena");
  return { dir, base, copias };
}

function restaurar(dir: string, ...args: string[]) {
  return spawnSync("sh", [SCRIPT, ...args], {
    encoding: "utf8",
    env: { PATH: `${path.dirname(process.execPath)}:${process.env.PATH}`, SETOPS_DB: path.join(dir, "setops.db") } as unknown as NodeJS.ProcessEnv,
  });
}

const valor = (ruta: string) => {
  const db = new DatabaseSync(ruta, { readOnly: true });
  try {
    return (db.prepare("SELECT v FROM t").get() as { v: string }).v;
  } finally {
    db.close();
  }
};

describe("setops-restaurar", () => {
  it("pone la copia como base y guarda la que había como setops-fallida-*", () => {
    const { dir, base } = preparar();
    const r = restaurar(dir, COPIA);
    expect(r.status, r.stderr).toBe(0);
    expect(valor(base)).toBe("buena");
    expect(existsSync(`${base}-shm`)).toBe(false);
    const fallida = readdirSync(dir).find((n) => /^setops-fallida-\d{8}-\d{6}\.db$/.test(n));
    expect(fallida).toBeTruthy();
    expect(valor(path.join(dir, fallida!))).toBe("rota");
    // La copia sigue ahí (para «volver» más tarde).
    expect(existsSync(path.join(dir, "copias-actualizacion", COPIA))).toBe(true);
  });

  it("rechaza nombres que no son de una copia, sin tocar la base", () => {
    const { dir, base } = preparar();
    for (const nombre of ["../setops.db", `../copias-actualizacion/${COPIA}`, "setops-copia-2026-12-07-1015.db", `${COPIA}/x`, ""]) {
      const r = restaurar(dir, nombre);
      expect(r.status).not.toBe(0);
    }
    expect(restaurar(dir).status).not.toBe(0);
    expect(restaurar(dir, COPIA, COPIA).status).not.toBe(0);
    expect(valor(base)).toBe("rota");
  });

  it("no restaura una copia que no existe o está dañada", () => {
    const { dir, base, copias } = preparar();
    expect(restaurar(dir, "setops-antes-de-0.3.0-20261207-111111.db").stderr).toMatch(/no existe/);
    const danada = "setops-antes-de-0.3.0-20261207-121212.db";
    writeFileSync(path.join(copias, danada), "esto no es una base de SQLite, aunque lo parezca por el nombre".repeat(100));
    const r = restaurar(dir, danada);
    expect(r.status).not.toBe(0);
    expect(r.stderr).toMatch(/integridad/);
    expect(valor(base)).toBe("rota");
    expect(readdirSync(dir).some((n) => n.startsWith("setops-fallida-"))).toBe(false);
  });
});
