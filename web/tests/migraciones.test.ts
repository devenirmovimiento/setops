import { spawn } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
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

  it("la 39 rehace consumo_salidas sin el CHECK de los cuatro ids y conserva lo que había", () => {
    const db = new DatabaseSync(":memory:");
    db.exec("PRAGMA foreign_keys = ON");
    aplicarMigraciones(db, MIGRACIONES.filter((m) => m.id < 39));
    db.prepare("INSERT INTO estaciones (mac, nombre, direccion, origen) VALUES ('AA:BB:CC:DD:EE:FF', 'caja1', 'x', 'manual')").run();
    db.prepare("INSERT INTO estaciones (mac, nombre, direccion, origen) VALUES ('AA:BB:CC:DD:EE:00', 'caja2', 'y', 'manual')").run();
    const poner = db.prepare("INSERT INTO consumo_salidas (estacion_id, salida, potencia_w, caudal_ml_h) VALUES (?, ?, ?, ?)");
    poner.run(1, "atomizador_a", 2, 300);
    poner.run(1, "ventilador", 3.5, null);
    poner.run(2, "calentador", 40, null);
    // Antes, una salida añadida no cabía.
    expect(() => poner.run(1, "atomizador_c", 2, 250)).toThrow(/CHECK/);
    const antes = db.prepare("SELECT * FROM consumo_salidas ORDER BY estacion_id, salida").all();

    expect(aplicarMigraciones(db)).toEqual(MIGRACIONES.filter((m) => m.id >= 39).map((m) => m.id));
    expect(db.prepare("SELECT * FROM consumo_salidas ORDER BY estacion_id, salida").all()).toEqual(antes);
    poner.run(1, "atomizador_c", 2, 250);
    poner.run(1, "luz", 12, null);
    // Los límites siguen (el del caudal, el de la bomba de riego: migración 64).
    poner.run(1, "bomba_riego", 5, 60_000);
    expect(() => poner.run(1, "bomba", 0, null)).toThrow(/CHECK/);
    expect(() => poner.run(1, "bomba", null, 600_001)).toThrow(/CHECK/);
    expect(() => poner.run(9, "bomba", 5, null)).toThrow(/FOREIGN KEY/);
    // Y se borra con la estación, como la actividad de las salidas añadidas.
    db.prepare("INSERT INTO actividad_salidas (estacion_id, ts, salida, funcion, fraccion) VALUES (1, 60, 'luz', 'luz', 1)").run();
    db.prepare(
      "INSERT INTO actividad_salidas_hora (estacion_id, hora, salida, funcion, fraccion_media, fraccion_n) VALUES (1, 0, 'luz', 'luz', 1, 1)",
    ).run();
    expect(() =>
      db.prepare("INSERT INTO actividad_salidas (estacion_id, ts, salida, fraccion) VALUES (1, 120, 'luz', 1.5)").run(),
    ).toThrow(/CHECK/);
    db.prepare("DELETE FROM estaciones WHERE id = 1").run();
    for (const tabla of ["consumo_salidas", "actividad_salidas", "actividad_salidas_hora"]) {
      expect(db.prepare(`SELECT COUNT(*) AS n FROM ${tabla} WHERE estacion_id = 1`).get(), tabla).toEqual({ n: 0 });
    }
    expect(db.prepare("SELECT salida, potencia_w FROM consumo_salidas").all()).toEqual([{ salida: "calentador", potencia_w: 40 }]);
    db.close();
  });

  it("la 40 rehace insumos con la categoría equipo sin perder movimientos, recetas ni tareas", () => {
    const db = new DatabaseSync(":memory:");
    db.exec("PRAGMA foreign_keys = ON");
    aplicarMigraciones(db, MIGRACIONES.filter((m) => m.id < 40));
    db.prepare("INSERT INTO estaciones (mac, nombre, direccion, origen) VALUES ('AA:BB:CC:DD:EE:FF', 'caja1', 'x', 'manual')").run();
    db.prepare("INSERT INTO insumos (nombre, categoria, unidad, minimo, precio, notas, creado_en) VALUES ('Paja', 'sustrato', 'kg', 5, 1.2, 'picada', 100)").run();
    db.prepare("INSERT INTO insumos (nombre, categoria, unidad, creado_en, retirado_en) VALUES ('Viejo', 'otros', 'unidades', 100, 200)").run();
    db.prepare("INSERT INTO movimientos_insumo (insumo_id, ts, tipo, cantidad, motivo) VALUES (1, 100, 'entrada', 3, 'compra')").run();
    db.prepare("INSERT INTO receta_insumos (receta, insumo_id, cantidad) VALUES ('predefinida:girgola', 1, 2)").run();
    db.prepare("INSERT INTO tareas (tipo, titulo, vence, creada_en, insumo_id) VALUES ('compra', 'Comprar Paja', 100, 100, 1)").run();
    expect(() => db.prepare("INSERT INTO insumos (nombre, categoria, unidad, creado_en) VALUES ('Placa', 'equipo', 'unidades', 1)").run()).toThrow(/CHECK/);
    const insumos = db.prepare("SELECT id, nombre, categoria, unidad, minimo, precio, notas, creado_en, retirado_en FROM insumos ORDER BY id").all();

    expect(aplicarMigraciones(db)).toEqual(MIGRACIONES.filter((m) => m.id >= 40).map((m) => m.id));
    // Las claves foráneas siguen activas y nada se ha borrado en cascada.
    expect(db.prepare("PRAGMA foreign_keys").get()).toEqual({ foreign_keys: 1 });
    expect(db.prepare("SELECT id, nombre, categoria, unidad, minimo, precio, notas, creado_en, retirado_en FROM insumos ORDER BY id").all()).toEqual(insumos);
    expect(db.prepare("SELECT equipo FROM insumos").all()).toEqual([{ equipo: null }, { equipo: null }]);
    expect(db.prepare("SELECT COUNT(*) AS n FROM movimientos_insumo").get()).toEqual({ n: 1 });
    expect(db.prepare("SELECT COUNT(*) AS n FROM receta_insumos").get()).toEqual({ n: 1 });
    expect(db.prepare("SELECT insumo_id FROM tareas").get()).toEqual({ insumo_id: 1 });
    expect(db.prepare("PRAGMA foreign_key_check").all()).toEqual([]);
    // La categoría nueva entra; la clave de equipo, solo en equipo y sin repetirse.
    db.prepare("INSERT INTO insumos (nombre, categoria, unidad, creado_en, equipo) VALUES ('Placa', 'equipo', 'unidades', 1, 'placa:esp32')").run();
    expect(() => db.prepare("INSERT INTO insumos (nombre, categoria, unidad, creado_en, equipo) VALUES ('Otra', 'equipo', 'unidades', 1, 'placa:esp32')").run()).toThrow(/UNIQUE/);
    expect(() => db.prepare("INSERT INTO insumos (nombre, categoria, unidad, creado_en, equipo) VALUES ('Mal', 'otros', 'unidades', 1, 'pieza:x')").run()).toThrow(/CHECK/);
    // Los ids siguen: el siguiente no reutiliza ninguno.
    expect((db.prepare("SELECT MAX(id) AS id FROM insumos").get() as { id: number }).id).toBe(3);
    // Las claves siguen mandando: borrar un insumo se lleva sus movimientos.
    db.prepare("INSERT INTO equipo_montado (estacion_id, equipo, cantidad) VALUES (1, 'placa:esp32', 1)").run();
    expect(() => db.prepare("INSERT INTO equipo_montado (estacion_id, equipo, cantidad) VALUES (9, 'placa:esp32', 1)").run()).toThrow(/FOREIGN KEY/);
    db.prepare("DELETE FROM insumos WHERE id = 1").run();
    expect(db.prepare("SELECT COUNT(*) AS n FROM movimientos_insumo").get()).toEqual({ n: 0 });
    db.prepare("DELETE FROM estaciones WHERE id = 1").run();
    expect(db.prepare("SELECT COUNT(*) AS n FROM equipo_montado").get()).toEqual({ n: 0 });
    db.close();
  });

  it("la 43 da por sabido el mando solo en la última estancia de cada cultivo", () => {
    const db = new DatabaseSync(":memory:");
    db.exec("PRAGMA foreign_keys = ON");
    aplicarMigraciones(db, MIGRACIONES.filter((m) => m.id < 43));
    db.prepare("INSERT INTO estaciones (mac, nombre, direccion, origen) VALUES ('AA:BB:CC:DD:EE:FF', 'caja1', 'x', 'manual')").run();
    db.prepare("INSERT INTO estaciones (mac, nombre, direccion, origen) VALUES ('AA:BB:CC:DD:EE:00', 'caja2', 'y', 'manual')").run();
    // Uno trasladado que manda en caja2, otro que no manda en caja1 y uno cerrado que mandaba.
    db.prepare("INSERT INTO cultivos (estacion_id, nombre, inicio, manda) VALUES (2, 'Viajero', 1000, 1)").run();
    db.prepare("INSERT INTO cultivos (estacion_id, nombre, inicio, manda) VALUES (1, 'Segundo', 1500, 0)").run();
    db.prepare("INSERT INTO cultivos (estacion_id, nombre, inicio, fin, manda) VALUES (1, 'Viejo', 100, 900, 1)").run();
    const estancia = db.prepare("INSERT INTO estancias (cultivo_id, estacion_id, desde, hasta) VALUES (?, ?, ?, ?)");
    estancia.run(1, 1, 1000, 2000);
    estancia.run(1, 2, 2000, null);
    estancia.run(2, 1, 1500, null);
    estancia.run(3, 1, 100, 900);

    expect(aplicarMigraciones(db)).toEqual(MIGRACIONES.filter((m) => m.id >= 43).map((m) => m.id));
    expect(db.prepare("SELECT estancia_id, desde, manda FROM mandos ORDER BY estancia_id").all()).toEqual([
      { estancia_id: 2, desde: 2000, manda: 1 },
      { estancia_id: 3, desde: 1500, manda: 0 },
      { estancia_id: 4, desde: 100, manda: 1 },
    ]);
    // Se borra con su estancia (y esta, con el cultivo).
    db.prepare("DELETE FROM cultivos WHERE id = 1").run();
    expect(db.prepare("SELECT COUNT(*) AS n FROM mandos").get()).toEqual({ n: 2 });
    expect(() => db.prepare("INSERT INTO mandos (estancia_id, desde, manda) VALUES (3, 1, 2)").run()).toThrow(/CHECK/);
    db.close();
  });

  it("una migración que rehace una tabla con las claves foráneas apagadas falla entera si rompe alguna", () => {
    const db = new DatabaseSync(":memory:");
    db.exec("PRAGMA foreign_keys = ON");
    const base = [
      { id: 1, nombre: "padre", sql: "CREATE TABLE padre (id INTEGER PRIMARY KEY); CREATE TABLE hijo (padre_id INTEGER REFERENCES padre(id) ON DELETE CASCADE); INSERT INTO padre VALUES (1); INSERT INTO hijo VALUES (1);" },
    ];
    aplicarMigraciones(db, base);
    const rompe = { id: 2, nombre: "rompe", sinClavesForaneas: true, sql: "CREATE TABLE padre_nueva (id INTEGER PRIMARY KEY); DROP TABLE padre; ALTER TABLE padre_nueva RENAME TO padre;" };
    expect(() => aplicarMigraciones(db, [...base, rompe])).toThrow(/Falló la migración 2 .*claves foráneas rotas/);
    // Todo o nada: ni el número apuntado ni el hijo borrado, y las claves otra vez activas.
    expect(db.prepare("SELECT id FROM migraciones").all()).toEqual([{ id: 1 }]);
    expect(db.prepare("SELECT COUNT(*) AS n FROM hijo").get()).toEqual({ n: 1 });
    expect(db.prepare("PRAGMA foreign_keys").get()).toEqual({ foreign_keys: 1 });
    db.close();
  });

  it("la 48 crea los índices de las novedades de la actividad sobre una base de la 47", () => {
    const db = new DatabaseSync(":memory:");
    db.exec("PRAGMA foreign_keys = ON;");
    aplicarMigraciones(
      db,
      MIGRACIONES.filter((m) => m.id <= 47),
    );
    expect(aplicarMigraciones(db)).toContain(48);
    const indices = db
      .prepare("SELECT name, sql FROM sqlite_master WHERE type = 'index' AND name IN ('alertas_activada', 'alertas_resuelta', 'anotaciones_ts') ORDER BY name")
      .all() as { name: string; sql: string }[];
    expect(indices.map((i) => i.name)).toEqual(["alertas_activada", "alertas_resuelta", "anotaciones_ts"]);
    // El de las resueltas es parcial: las activas (sin resuelta_en) no ocupan sitio en él.
    expect(indices.find((i) => i.name === "alertas_resuelta")!.sql).toMatch(/WHERE resuelta_en IS NOT NULL/);
    db.close();
  });

  it("los números ya aplicados en producción no cambian de migración", () => {
    // El 2026-12-04 la web desplegada aplicó la 15 como «ajustes de la web»; un PR posterior
    // la renumeró a 16 y el despliegue falló con «table ajustes_web already exists». Un id
    // publicado no se reutiliza: lo nuevo va siempre detrás.
    const nombres = new Map(MIGRACIONES.map((m) => [m.id, m.nombre]));
    expect(nombres.get(14)).toBe("origen de las lecturas");
    expect(nombres.get(15)).toBe("ajustes de la web");

    const db = new DatabaseSync(":memory:");
    aplicarMigraciones(
      db,
      MIGRACIONES.filter((m) => m.id <= 15),
    );
    expect(() => aplicarMigraciones(db)).not.toThrow();
    const ids = (db.prepare("SELECT id FROM migraciones ORDER BY id").all() as { id: number }[]).map((f) => f.id);
    expect(ids).toEqual(MIGRACIONES.map((m) => m.id).sort((a, b) => a - b));
    db.close();
  });

  it("no repite una migración que otra conexión ha aplicado justo antes de tomar el candado", () => {
    const dir = mkdtempSync(path.join(process.env.TMPDIR ?? tmpdir(), "setops-"));
    carpetas.push(dir);
    const ruta = path.join(dir, "setops.db");
    const real = new DatabaseSync(ruta);
    const otra = new DatabaseSync(ruta);
    // La otra conexión las aplica todas entre la comprobación de esta y su BEGIN IMMEDIATE:
    // antes esto daba «table estaciones already exists».
    let adelantada = false;
    const conCarrera = new Proxy(real, {
      get(objetivo, prop) {
        if (prop === "exec") {
          return (sql: string) => {
            if (sql === "BEGIN IMMEDIATE" && !adelantada) {
              adelantada = true;
              aplicarMigraciones(otra);
            }
            return objetivo.exec(sql);
          };
        }
        const valor = Reflect.get(objetivo, prop, objetivo);
        return typeof valor === "function" ? valor.bind(objetivo) : valor;
      },
    });

    expect(aplicarMigraciones(conCarrera)).toEqual([]);
    expect(adelantada).toBe(true);
    expect(real.prepare("SELECT COUNT(*) AS n FROM migraciones").get()).toEqual({ n: MIGRACIONES.length });
    real.close();
    otra.close();
  });

  // Varios procesos abren a la vez una base nueva, como los workers de vitest o la web y un
  // script. Necesita que Node quite los tipos de un .ts por su cuenta (22.18 o posterior).
  it.skipIf(!process.features.typescript)(
    "varios procesos que abren a la vez una base nueva la dejan migrada sin errores",
    async () => {
      const dir = mkdtempSync(path.join(process.env.TMPDIR ?? tmpdir(), "setops-"));
      carpetas.push(dir);
      const modulo = pathToFileURL(fileURLToPath(new URL("../src/lib/db/migraciones.ts", import.meta.url))).href;
      const guion = `
        const { DatabaseSync } = await import("node:sqlite");
        const { aplicarMigraciones, prepararConexion } = await import(${JSON.stringify(modulo)});
        const db = new DatabaseSync(process.argv[1]);
        // Como abrirBaseDeDatos: pasar a WAL con varios procesos a la vez se reintenta.
        prepararConexion(db);
        aplicarMigraciones(db);
        db.close();
      `;
      const abrir = (ruta: string) =>
        new Promise<{ codigo: number | null; salida: string }>((resolver) => {
          const hijo = spawn(process.execPath, ["--no-warnings", "--input-type=module", "-e", guion, ruta], {
            stdio: ["ignore", "pipe", "pipe"],
          });
          let salida = "";
          hijo.stdout.on("data", (d) => (salida += d));
          hijo.stderr.on("data", (d) => (salida += d));
          hijo.on("close", (codigo) => resolver({ codigo, salida }));
        });

      for (let ronda = 0; ronda < 4; ronda++) {
        const ruta = path.join(dir, `ronda-${ronda}.db`);
        const resultados = await Promise.all(Array.from({ length: 6 }, () => abrir(ruta)));
        expect(resultados.filter((r) => r.codigo !== 0)).toEqual([]);
        const db = new DatabaseSync(ruta);
        expect(db.prepare("SELECT COUNT(*) AS n FROM migraciones").get()).toEqual({ n: MIGRACIONES.length });
        db.close();
      }
    },
    30_000,
  );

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
