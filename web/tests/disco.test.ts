// Lo que se escribe en disco (src/lib/db/segundo-plano.ts, src/lib/disco.ts): las escrituras de
// fondo no esperan al disco, las de la persona sí, y ni matar el proceso ni un corte de luz a
// media escritura estropean la base.

import { spawn } from "node:child_process";
import { copyFileSync, mkdtempSync, readFileSync, rmSync, statSync, truncateSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { abrirBaseDeDatos } from "@/lib/db";
import { enSegundoPlano } from "@/lib/db/segundo-plano";
import { copiarBaseEnHilo, iniciarDisco } from "@/lib/disco";
import { MEMORIA_DISCO_MS, acabarMedida, empezarMedida, estadoDisco, olvidarMedidas, textoTiempoDisco } from "@/lib/disco-medidas";
import { tomarLiderazgo } from "@/lib/lider";

const WEB = fileURLToPath(new URL("..", import.meta.url));
let dir: string;
let ruta: string;

beforeEach(() => {
  dir = mkdtempSync(path.join(os.tmpdir(), "setops-disco-"));
  ruta = path.join(dir, "setops.db");
  olvidarMedidas();
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

const sincronizacion = (db: DatabaseSync) => Number((db.prepare("PRAGMA synchronous").get() as { synchronous: number }).synchronous);
const FULL = 2;
const NORMAL = 1;
const poner = (db: DatabaseSync, clave: string) => db.prepare("INSERT INTO ajustes_web (clave, valor, actualizado_en) VALUES (?, 'x', 0)").run(clave);
const claves = (db: DatabaseSync) => (db.prepare("SELECT clave FROM ajustes_web ORDER BY clave").all() as { clave: string }[]).map((f) => f.clave);

describe("escrituras de fondo y de la persona", () => {
  it("solo lo de fondo va en NORMAL, y al acabar vuelve a FULL también si falla", () => {
    const db = abrirBaseDeDatos(ruta);
    expect(sincronizacion(db)).toBe(FULL);
    enSegundoPlano(db, () => {
      expect(sincronizacion(db)).toBe(NORMAL);
      poner(db, "a");
    });
    expect(sincronizacion(db)).toBe(FULL);
    expect(() =>
      enSegundoPlano(db, () => {
        poner(db, "b");
        throw new Error("a medias");
      }),
    ).toThrow("a medias");
    expect(sincronizacion(db)).toBe(FULL);
    expect(claves(db)).toEqual(["a"]);
    db.close();
  });

  it("dentro de una transacción de la persona no le baja la garantía", () => {
    const db = abrirBaseDeDatos(ruta);
    db.exec("BEGIN");
    enSegundoPlano(db, () => {
      expect(sincronizacion(db)).toBe(FULL);
      poner(db, "a");
    });
    db.exec("ROLLBACK");
    expect(claves(db)).toEqual([]);
    db.close();
  });

  it("si falla una parte anidada, lo demás se confirma", () => {
    const db = abrirBaseDeDatos(ruta);
    enSegundoPlano(db, () => {
      poner(db, "a");
      expect(() =>
        enSegundoPlano(db, () => {
          poner(db, "b");
          throw new Error("esta no");
        }),
      ).toThrow("esta no");
      poner(db, "c");
    });
    expect(claves(db)).toEqual(["a", "c"]);
    db.close();
  });

  it("el cerrojo no se reescribe en cada vuelta, y no llega a caducar", () => {
    const db = abrirBaseDeDatos(ruta);
    const renovado = () => Number((db.prepare("SELECT renovado_en FROM lider").get() as { renovado_en: number }).renovado_en);
    const vistos: number[] = [];
    for (let t = 100_000; t <= 160_000; t += 10_000) {
      expect(tomarLiderazgo(db, "r", "yo", t)).toBe(true);
      expect(tomarLiderazgo(db, "r", "otro", t + 9_999)).toBe(false);
      vistos.push(renovado());
    }
    expect([...new Set(vistos)]).toEqual([100_000, 120_000, 140_000, 160_000]);
    db.close();
  });
});

describe("la base, tras un final brusco", () => {
  it("matar el proceso a media escritura la deja íntegra, con todo lo confirmado", async () => {
    const hijo = spawn(process.execPath, ["--import", "tsx", path.join("tests", "disco-guion.ts"), ruta], { cwd: WEB, stdio: ["ignore", "pipe", "ignore"] });
    let salida = "";
    const fin = new Promise((ok) => hijo.once("close", ok));
    await new Promise<void>((ok, ko) => {
      hijo.once("close", () => ko(new Error("el guion ha acabado solo")));
      hijo.stdout.on("data", (d: Buffer) => {
        salida += d.toString();
        if (salida.split("\n").length > 200) ok();
      });
    });
    hijo.kill("SIGKILL");
    await fin;
    const confirmadas = Number(salida.trimEnd().split("\n").at(-1));
    const db = new DatabaseSync(ruta);
    expect(db.prepare("PRAGMA integrity_check").get()).toEqual({ integrity_check: "ok" });
    const n = Number((db.prepare("SELECT COUNT(*) AS n FROM ajustes_web WHERE clave LIKE 'persona-%'").get() as { n: number }).n);
    expect(n).toBeGreaterThanOrEqual(confirmadas);
    // Ninguna vuelta a medias.
    const porVuelta = db.prepare("SELECT COUNT(*) AS n FROM lecturas GROUP BY ts").all() as { n: number }[];
    expect(porVuelta.length).toBeGreaterThanOrEqual(confirmadas);
    expect(porVuelta.every((f) => Number(f.n) === 30)).toBe(true);
    db.close();
  }, 30_000);

  it("un corte de luz que deja el WAL cortado o con basura solo pierde lo último", () => {
    const db = abrirBaseDeDatos(ruta);
    db.exec("PRAGMA wal_checkpoint(TRUNCATE)");
    // Cada vuelta escribe dos filas: tienen que estar las dos o ninguna.
    for (let i = 0; i < 40; i++) {
      enSegundoPlano(db, () => {
        poner(db, `${String(i).padStart(2, "0")}-a`);
        poner(db, `${String(i).padStart(2, "0")}-b`);
      });
    }
    const todas = claves(db);
    const tamano = statSync(`${ruta}-wal`).size;
    const copia = path.join(dir, "cortada.db");
    for (const [i, parte] of [0.1, 0.35, 0.5, 0.77, 0.99].entries()) {
      for (const basura of [false, true]) {
        rmSync(`${copia}-shm`, { force: true });
        copyFileSync(ruta, copia);
        copyFileSync(`${ruta}-wal`, `${copia}-wal`);
        const corte = Math.floor(tamano * parte) + i;
        if (basura) writeFileSync(`${copia}-wal`, readFileSync(`${ruta}-wal`).fill(0xa5, corte));
        else truncateSync(`${copia}-wal`, corte);
        const c = new DatabaseSync(copia);
        expect(c.prepare("PRAGMA integrity_check").get()).toEqual({ integrity_check: "ok" });
        const quedan = claves(c);
        expect(quedan.length % 2).toBe(0);
        expect(quedan.length).toBeLessThan(todas.length);
        expect(quedan).toEqual(todas.slice(0, quedan.length));
        c.close();
      }
    }
    db.close();
  });
});

describe("el hilo del disco", () => {
  it("mide lo que tarda y vuelca el WAL a la base", async () => {
    const db = abrirBaseDeDatos(ruta);
    db.exec("PRAGMA wal_checkpoint(TRUNCATE)");
    const antes = statSync(ruta).size;
    enSegundoPlano(db, () => db.prepare("INSERT INTO ajustes_web (clave, valor, actualizado_en) VALUES ('grande', ?, 0)").run("x".repeat(500_000)));
    expect(statSync(ruta).size).toBe(antes);
    const parar = iniciarDisco({ db, ruta, primera_ms: 0, periodo_ms: 50 });
    try {
      await expect.poll(() => estadoDisco().ultima?.ms ?? -1, { timeout: 5_000 }).toBeGreaterThanOrEqual(0);
      await expect.poll(() => statSync(ruta).size, { timeout: 5_000 }).toBeGreaterThan(antes + 400_000);
      expect(estadoDisco().lento).toBe(false);
    } finally {
      await parar();
      db.close();
    }
  });

  it("copia la base sin parar el proceso, y dice por qué no ha podido", async () => {
    const db = abrirBaseDeDatos(ruta);
    poner(db, "a");
    const destino = path.join(dir, "copia.db");
    let libre = false;
    const copiando = copiarBaseEnHilo(db, destino, true);
    setImmediate(() => (libre = true));
    await copiando;
    expect(libre).toBe(true);
    const copia = new DatabaseSync(destino, { readOnly: true });
    expect(claves(copia)).toEqual(["a"]);
    copia.close();
    await expect(copiarBaseEnHilo(db, destino, true)).rejects.toThrow(/already exists/);
    db.close();
  });
});

describe("lo que cuenta «Sistema» del disco", () => {
  it("avisa de una medida lenta durante una hora, y de la que no vuelve", () => {
    const t = 1_000_000_000_000;
    expect(estadoDisco(t)).toEqual({ ultima: null, peor_ms: null, lento: false });
    empezarMedida(t);
    expect(estadoDisco(t + 1_000).lento).toBe(false);
    expect(estadoDisco(t + 5_000)).toMatchObject({ lento: true, peor_ms: 5_000 });
    acabarMedida(6_000, t + 6_000);
    acabarMedida(20, t + 600_000);
    expect(estadoDisco(t + 600_000)).toEqual({ ultima: { en: t + 600_000, ms: 20 }, peor_ms: 6_000, lento: true });
    expect(estadoDisco(t + 6_000 + MEMORIA_DISCO_MS).lento).toBe(false);
  });

  it("escribe los tiempos", () => {
    expect([0.3, 35.2, 4_210].map(textoTiempoDisco)).toEqual(["menos de 1 ms", "35 ms", "4,2 s"]);
  });
});
