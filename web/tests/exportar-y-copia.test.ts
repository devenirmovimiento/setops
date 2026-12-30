import { mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { afterEach, describe, expect, it } from "vitest";
import { abrirBaseDeDatos } from "@/lib/db";
import { respuestaCopia } from "@/lib/copia";
import { hacerCopiaProgramada, respuestaCopiaGuardada } from "@/lib/copias-programadas";
import {
  CABECERA_CSV,
  isoConZona,
  leerDia,
  nombreParaArchivo,
  rangoExportacion,
  respuestaExportacion,
} from "@/lib/exportar";

const ZONA = "Europe/Madrid";
// 2026-12-03 13:00 en Madrid (UTC+1).
const AHORA = Date.UTC(2026, 11, 3, 12, 0, 0) / 1000;

const carpetas: string[] = [];
function carpetaTemporal(): string {
  const dir = mkdtempSync(path.join(process.env.TMPDIR ?? tmpdir(), "setops-prueba-"));
  carpetas.push(dir);
  return dir;
}
afterEach(() => {
  for (const c of carpetas.splice(0)) rmSync(c, { recursive: true, force: true });
});

function basePrueba(): DatabaseSync {
  const db = abrirBaseDeDatos(":memory:");
  db.prepare("INSERT INTO estaciones (mac, nombre, direccion, origen) VALUES ('AA:BB:CC:DD:EE:01', 'Caja Gírgola', 'x', 'manual')").run();
  db.prepare("INSERT INTO estaciones (mac, nombre, direccion, origen) VALUES ('AA:BB:CC:DD:EE:02', 'caja2', 'y', 'manual')").run();
  return db;
}

const insertar = (db: DatabaseSync, estacion: number, ts: number, extra: Record<string, number | string | null> = {}) => {
  const columnas = ["estacion_id", "ts", ...Object.keys(extra)];
  db.prepare(`INSERT INTO lecturas (${columnas.join(", ")}) VALUES (${columnas.map(() => "?").join(", ")})`).run(
    estacion,
    ts,
    ...Object.values(extra),
  );
};

const t = (iso: string) => Date.parse(iso) / 1000;

describe("exportar el histórico a CSV", () => {
  it("lee fechas AAAA-MM-DD y rechaza las que no existen", () => {
    expect(leerDia("2026-02-28")).toEqual({ anio: 2026, mes: 2, dia: 28 });
    expect(leerDia("2026-02-30")).toBeNull();
    expect(leerDia("2026-13-01")).toBeNull();
    expect(leerDia("3/12/2026")).toBeNull();
  });

  it("sin fechas exporta de hace 30 días a hoy, en días de la zona", () => {
    const r = rangoExportacion(null, null, ZONA, AHORA);
    expect(r).toMatchObject({ desde: "2026-11-03", hasta: "2026-12-03" });
    expect(r.desde_s).toBe(t("2026-11-02T23:00:00Z"));
    expect(r.hasta_s).toBe(t("2026-12-03T23:00:00Z"));
    // Vacías cuentan como ausentes (el formulario las manda así).
    expect(rangoExportacion("", "", ZONA, AHORA)).toMatchObject({ desde: "2026-11-03", hasta: "2026-12-03" });
    expect(rangoExportacion("2026-12-01", null, ZONA, AHORA)).toMatchObject({ hasta: "2026-12-03" });
    expect(rangoExportacion("2026-01-01", null, ZONA, AHORA)).toMatchObject({ hasta: "2026-01-31" });
    expect(rangoExportacion(null, "2026-06-30", ZONA, AHORA)).toMatchObject({ desde: "2026-05-31" });
  });

  it("marca de tiempo ISO 8601 con la zona, también en verano", () => {
    expect(isoConZona(t("2026-12-03T09:15:00Z"), ZONA)).toBe("2026-12-03T10:15:00+01:00");
    expect(isoConZona(t("2026-07-01T22:30:05Z"), ZONA)).toBe("2026-07-02T00:30:05+02:00");
    expect(isoConZona(t("2026-07-01T22:30:05Z"), "UTC")).toBe("2026-07-01T22:30:05+00:00");
    expect(isoConZona(t("2026-07-01T22:30:05Z"), "America/Bogota")).toBe("2026-07-01T17:30:05-05:00");
  });

  it("nombre de archivo sin tildes ni espacios", () => {
    expect(nombreParaArchivo("Caja Gírgola", 1)).toBe("caja-girgola");
    expect(nombreParaArchivo("¡¡!!", 7)).toBe("estacion-7");
  });

  it("devuelve la cabecera y una línea por lectura del rango, con vacíos para los nulos", async () => {
    const db = basePrueba();
    insertar(db, 1, t("2026-11-30T22:59:59Z"), { humedad_pct: 1 }); // 30 nov a las 23:59:59 en Madrid: fuera
    insertar(db, 1, t("2026-11-30T23:00:00Z"), {
      temperatura_c: 21.5,
      humedad_pct: 88.25,
      co2_ppm: 812,
      hr_objetivo_pct: 90,
      hr_banda_pct: 3,
      co2_maximo_ppm: 900,
      t_objetivo_c: 22,
      t_banda_c: 1.5,
      fallos: 0,
      atomizador_a_on: 0.5,
      atomizador_b_on: null,
      ventilador_on: 0,
      calentador_on: 1,
      scd40_temperatura_c: 21.8,
      scd40_humedad_pct: 87,
      wifi_rssi_dbm: -61,
      uptime_s: 3600,
      sustrato_c: 24.5625,
      hr_maxima_pct: 97,
    });
    insertar(db, 1, t("2026-12-01T10:00:00Z"), { humedad_pct: 90, fallos: 2 }); // antigua: casi todo NULL
    insertar(db, 2, t("2026-12-01T10:00:00Z"), { humedad_pct: 50 }); // otra estación
    insertar(db, 1, t("2026-12-02T22:59:00Z"), { co2_ppm: 700, origen: "placa" }); // 2 dic a las 23:59 en Madrid: dentro; recuperada del historial
    insertar(db, 1, t("2026-12-02T23:00:00Z"), { co2_ppm: 701 }); // 3 dic: fuera

    // Páginas de 2 filas para cubrir el paso de una página a la siguiente.
    const r = respuestaExportacion("1", new URLSearchParams({ desde: "2026-12-01", hasta: "2026-12-02" }), {
      db,
      zona: ZONA,
      ahora_s: AHORA,
      porPagina: 2,
    });
    expect(r.status).toBe(200);
    expect(r.headers.get("content-type")).toBe("text/csv; charset=utf-8");
    expect(r.headers.get("content-disposition")).toBe(
      'attachment; filename="setops-caja-girgola-2026-12-01-2026-12-02.csv"',
    );
    const lineas = (await r.text()).split("\n");
    expect(lineas.pop()).toBe("");
    expect(lineas[0]).toBe(
      "fecha_hora,temperatura_c,humedad_pct,co2_ppm,hr_objetivo_pct,hr_banda_pct,co2_maximo_ppm," +
        "t_objetivo_c,t_banda_c,fallos,atomizador_a_on,atomizador_b_on,ventilador_on,calentador_on," +
        "scd40_temperatura_c,scd40_humedad_pct,wifi_rssi_dbm,uptime_s,origen,sustrato_c," +
        "hr_maxima_pct,t_maxima_c,luz_lux,suelo_1_pct,suelo_2_pct,ph,ec_us_cm,temperatura_2_c,humedad_2_pct",
    );
    expect(lineas[0]).toBe(CABECERA_CSV);
    expect(lineas.slice(1)).toEqual([
      "2026-12-01T00:00:00+01:00,21.5,88.25,812,90,3,900,22,1.5,0,0.5,,0,1,21.8,87,-61,3600,,24.5625,97,,,,,,,,",
      // Sin sonda en el sustrato (o lectura anterior a ella), su celda va vacía, como las de los máximos.
      "2026-12-01T11:00:00+01:00,,90,,,,,,,2,,,,,,,,,,,,,,,,,,,",
      "2026-12-02T23:59:00+01:00,,,700,,,,,,0,,,,,,,,,placa,,,,,,,,,,",
    ]);
    for (const l of lineas) expect(l.split(",")).toHaveLength(29);
    db.close();
  });

  it("una página exacta no repite ni pierde filas, y sin lecturas solo va la cabecera", async () => {
    const db = basePrueba();
    for (let i = 0; i < 4; i++) insertar(db, 1, t("2026-12-01T10:00:00Z") + i * 60, { co2_ppm: i });
    const params = new URLSearchParams({ desde: "2026-12-01", hasta: "2026-12-01" });
    const texto = await respuestaExportacion("1", params, { db, zona: ZONA, porPagina: 2 }).text();
    expect(texto.trim().split("\n").slice(1).map((l) => l.split(",")[3])).toEqual(["0", "1", "2", "3"]);
    const vacio = await respuestaExportacion("2", params, { db, zona: ZONA }).text();
    expect(vacio).toBe(CABECERA_CSV + "\n");
    db.close();
  });

  it("fechas inválidas responden 400 y una estación inexistente 404", async () => {
    const db = basePrueba();
    const pedir = (id: string, p: Record<string, string> = {}) =>
      respuestaExportacion(id, new URLSearchParams(p), { db, zona: ZONA, ahora_s: AHORA });
    const malas: Record<string, string>[] = [
      { desde: "ayer" },
      { hasta: "2026-02-30" },
      { desde: "2026-12-02", hasta: "2026-12-01" },
    ];
    for (const p of malas) {
      const r = pedir("1", p);
      expect(r.status, JSON.stringify(p)).toBe(400);
      expect((await r.json()).error).toMatch(/fecha/i);
    }
    expect(pedir("99").status).toBe(404);
    expect(pedir("abc").status).toBe(404);
    // La estación se comprueba antes que las fechas.
    expect(pedir("99", { desde: "mal" }).status).toBe(404);
    db.close();
  });
});

describe("copia de seguridad de la base de datos", () => {
  it("la copia descargada se abre con node:sqlite y tiene las mismas tablas y filas", async () => {
    const dir = carpetaTemporal();
    const db = abrirBaseDeDatos(path.join(dir, "setops.db"));
    db.prepare("INSERT INTO estaciones (mac, nombre, direccion, origen) VALUES ('AA:BB:CC:DD:EE:01', 'caja1', 'x', 'manual')").run();
    const insertarLectura = db.prepare("INSERT INTO lecturas (estacion_id, ts, humedad_pct) VALUES (1, ?, ?)");
    // En una sola transacción: 5 000 inserciones sueltas en un archivo son 5 000 escrituras a
    // disco, y con el disco ocupado (el CI) el test pasaba de sus 5 s.
    db.exec("BEGIN");
    for (let i = 0; i < 5_000; i++) insertarLectura.run(1_000_000 + i * 60, 80 + (i % 10));
    db.exec("COMMIT");
    db.prepare(
      `INSERT INTO perfiles (nombre, hr_objetivo_pct, hr_banda_pct, co2_maximo_ppm, t_objetivo_c, t_banda_c,
                             renovacion_periodo_s, renovacion_duracion_s) VALUES ('mío', 90, 3, 900, 22, 1, 900, 60)`,
    ).run();

    const temporales = carpetaTemporal();
    const r = await respuestaCopia({ db, zona: ZONA, ahora_s: AHORA, dirTemporal: temporales });
    expect(r.status).toBe(200);
    expect(r.headers.get("content-disposition")).toBe('attachment; filename="setops-copia-2026-12-03-1300.db"');
    // El temporal ya no está en disco aunque la descarga aún no se haya leído.
    expect(readdirSync(temporales)).toEqual([]);
    const bytes = new Uint8Array(await r.arrayBuffer());
    expect(String(bytes.length)).toBe(r.headers.get("content-length"));

    const descargada = path.join(carpetaTemporal(), "copia.db");
    writeFileSync(descargada, bytes);
    const copia = new DatabaseSync(descargada, { readOnly: true });
    const tablas = (d: DatabaseSync) =>
      (d.prepare("SELECT name FROM sqlite_schema WHERE type = 'table' ORDER BY name").all() as { name: string }[]).map(
        (f) => f.name,
      );
    expect(tablas(copia)).toEqual(tablas(db));
    expect(tablas(copia)).toEqual(expect.arrayContaining(["estaciones", "lecturas", "perfiles", "migraciones"]));
    for (const tabla of tablas(db)) {
      const todo = (d: DatabaseSync) => d.prepare(`SELECT * FROM "${tabla}" ORDER BY rowid`).all();
      // La descarga se apunta en la actividad después de volcar: la copia no la lleva.
      if (tabla === "sucesos_web") {
        expect(todo(copia)).toEqual([]);
        expect(todo(db)).toEqual([expect.objectContaining({ tipo: "copia_descargada", ts: AHORA })]);
        continue;
      }
      if (tabla === "sqlite_sequence") {
        // Y el contador de ids de esa tabla, tampoco.
        const sin = (d: DatabaseSync) => d.prepare("SELECT * FROM sqlite_sequence WHERE name <> 'sucesos_web' ORDER BY rowid").all();
        expect(sin(copia)).toEqual(sin(db));
        continue;
      }
      expect(todo(copia), tabla).toEqual(todo(db));
    }
    expect((copia.prepare("PRAGMA integrity_check").get() as { integrity_check: string }).integrity_check).toBe("ok");
    copia.close();
    db.close();
  });

  it("borra el temporal si se corta la descarga y responde 500 si no puede escribir la copia", async () => {
    const db = basePrueba();
    const temporales = carpetaTemporal();
    const r = await respuestaCopia({ db, zona: ZONA, dirTemporal: temporales });
    await r.body!.cancel();
    expect(readdirSync(temporales)).toEqual([]);

    const fallo = await respuestaCopia({ db, zona: ZONA, dirTemporal: path.join(temporales, "no-existe") });
    expect(fallo.status).toBe(500);
    expect((await fallo.json()).error).toMatch(/No se pudo hacer la copia/);
    db.close();
  });
});

describe("descarga de una copia programada guardada", () => {
  it("sirve una copia de la carpeta, entera y como adjunto", async () => {
    const db = basePrueba();
    const dir = carpetaTemporal();
    const { nombre } = await hacerCopiaProgramada({ dir, hora: 3, minuto: 30, guardar: 3 }, { db, zona: ZONA, ahora_s: AHORA });
    const r = respuestaCopiaGuardada(nombre, { SETOPS_COPIAS_DIR: dir });
    expect(r.status).toBe(200);
    expect(r.headers.get("content-type")).toBe("application/vnd.sqlite3");
    expect(r.headers.get("content-disposition")).toBe(`attachment; filename="${nombre}"`);
    const bytes = new Uint8Array(await r.arrayBuffer());
    expect(String(bytes.length)).toBe(r.headers.get("content-length"));
    const descargada = path.join(carpetaTemporal(), "copia.db");
    writeFileSync(descargada, bytes);
    const copia = new DatabaseSync(descargada, { readOnly: true });
    expect(copia.prepare("SELECT COUNT(*) AS n FROM estaciones").get()).toEqual({ n: 2 });
    copia.close();
    db.close();
  });

  it("404 con un nombre que no es de copia, con travesía de directorios o sin la copia", async () => {
    const dir = carpetaTemporal();
    const fuera = path.dirname(dir);
    writeFileSync(path.join(dir, "setops.db"), "no");
    writeFileSync(path.join(fuera, "setops-copia-2026-12-01-0330.db"), "fuera");
    const env = { SETOPS_COPIAS_DIR: dir };
    for (const nombre of [
      "setops.db",
      "../setops-copia-2026-12-01-0330.db",
      "..%2Fsetops-copia-2026-12-01-0330.db",
      "setops-copia-2026-12-01-0330.db/../setops.db",
      "/etc/passwd",
      "setops-copia-2026-12-01-0330.db.bak",
      ".setops-copia-temporal-abc.db",
      "setops-copia-2026-12-09-0330.db",
      "",
    ]) {
      const r = respuestaCopiaGuardada(nombre, env);
      expect(r.status, nombre).toBe(404);
      expect(await r.json()).toMatchObject({ error: "no_encontrada" });
    }
    rmSync(path.join(fuera, "setops-copia-2026-12-01-0330.db"));
    // Una carpeta con nombre de copia tampoco se sirve.
    mkdirSync(path.join(dir, "setops-copia-2026-12-02-0330.db"));
    expect(respuestaCopiaGuardada("setops-copia-2026-12-02-0330.db", env).status).toBe(404);
    // Sin copias configuradas, nada.
    expect(respuestaCopiaGuardada("setops-copia-2026-12-02-0330.db", {}).status).toBe(404);
  });

  it("en la demo, 403", async () => {
    const r = respuestaCopiaGuardada("setops-copia-2026-12-01-0330.db", { SETOPS_DEMO: "1", SETOPS_COPIAS_DIR: carpetaTemporal() });
    expect(r.status).toBe(403);
    expect(await r.json()).toMatchObject({ error: "demo" });
  });
});
