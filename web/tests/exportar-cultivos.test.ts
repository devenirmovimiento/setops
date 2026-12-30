// Exportación de los cultivos y de su diario a CSV (src/lib/exportar-cultivos.ts).

import type { DatabaseSync } from "node:sqlite";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { anotar, cerrarCultivo, crearCultivo } from "@/lib/cultivos";
import { abrirBaseDeDatos } from "@/lib/db";
import { crearInsumo, registrarMovimiento } from "@/lib/inventario";
import {
  CABECERA_ANOTACIONES_CSV,
  CABECERA_CULTIVOS_CSV,
  csvAnotaciones,
  csvCultivos,
  respuestaExportacionCultivos,
} from "@/lib/exportar-cultivos";

const ZONA = "Europe/Madrid";
// 2026-12-01 00:00 en Madrid.
const DIA1 = Date.UTC(2026, 10, 30, 23, 0) / 1000;
const DIA = 86_400;
const HORA = 3_600;

let db: DatabaseSync;
let caja1: number;
let caja2: number;
let girgola: number;
let melena: number;

function estacion(mac: string, nombre: string): number {
  return Number(
    db
      .prepare("INSERT INTO estaciones (mac, nombre, direccion, origen) VALUES (?, ?, 'x', 'manual')")
      .run(mac, nombre).lastInsertRowid,
  );
}

beforeEach(() => {
  db = abrirBaseDeDatos(":memory:");
  caja1 = estacion("AA:AA:AA:AA:AA:01", "Caja Gírgola");
  caja2 = estacion("AA:AA:AA:AA:AA:02", "caja2");
  // Se crea primero el que empieza después, para comprobar que se ordenan por inicio.
  melena = crearCultivo(caja2, { nombre: "Melena", especie: "Hericium erinaceus", inicio: DIA1 + DIA }, db).id;
  girgola = crearCultivo(
    caja1,
    {
      nombre: "Gírgola, lote 1",
      especie: "Pleurotus ostreatus",
      sustrato: "Paja",
      sustrato_g: 2000,
      inicio: DIA1,
      notas: 'línea 1\nlínea "2"',
    },
    db,
  ).id;
  anotar(melena, { tipo: "nota", texto: "Primordios, ya", ts: DIA1 + DIA + HORA }, db);
  anotar(girgola, { tipo: "cosecha", texto: "segunda oleada", peso_g: 150, ts: DIA1 + 16 * DIA }, db);
  anotar(girgola, { tipo: "fase", texto: "Fructificación", ts: DIA1 + 7 * DIA + 10 * HORA }, db);
  anotar(girgola, { tipo: "cosecha", peso_g: 300, ts: DIA1 + 14 * DIA + 9 * HORA }, db);
  cerrarCultivo(girgola, DIA1 + 20 * DIA, db);
});
afterEach(() => db.close());

const lineas = (csv: string) => {
  const l = csv.split("\n");
  expect(l.pop()).toBe("");
  return l;
};

describe("exportar los cultivos a CSV", () => {
  it("un cultivo por línea, por inicio, con totales, fechas con zona y textos entrecomillados", () => {
    const csv = csvCultivos(ZONA, undefined, db);
    expect(csv.split("\n")[0]).toBe(
      "cultivo_id,estacion,nombre,especie,sustrato,sustrato_g,receta,inicio,fin,notas,cosechas,cosechado_g,eficiencia_pct," +
        "coste_insumos,coste_energia,coste_total,coste_incompleto,coste_por_kg,tipo,ejemplares,cosechado_unidades,cosechado_manojos,cosechado_bandejas,semilla_g",
    );
    expect(csv.startsWith(CABECERA_CULTIVOS_CSV + "\n")).toBe(true);
    expect(csv).toBe(
      CABECERA_CULTIVOS_CSV +
        "\n" +
        `${girgola},Caja Gírgola,"Gírgola, lote 1",Pleurotus ostreatus,Paja,2000,,` +
        `2026-12-01T00:00:00+01:00,2026-12-21T00:00:00+01:00,"línea 1\nlínea ""2""",2,450,22.5,,,,0,,seta,,0,0,0,\n` +
        `${melena},caja2,Melena,Hericium erinaceus,,,,2026-12-02T00:00:00+01:00,,,0,0,,,,,0,,seta,,0,0,0,\n`,
    );
  });

  it("al final, el coste: insumos, energía, total, si está incompleto y por kilo; sin dato, vacío", () => {
    const paja = crearInsumo({ nombre: "Paja", categoria: "sustrato", unidad: "kg", precio: 0.5 }, { existenciasIniciales: 10, zona: ZONA }, db);
    const bolsas = crearInsumo({ nombre: "Bolsas", categoria: "envases", unidad: "unidades" }, { existenciasIniciales: 10, zona: ZONA }, db);
    registrarMovimiento(paja.id, { tipo: "salida", cantidad: 3, cultivo_id: girgola }, ZONA, DIA1, db);
    // Melena gasta solo algo sin precio: incompleto y sin cifra.
    registrarMovimiento(bolsas.id, { tipo: "salida", cantidad: 2, cultivo_id: melena }, ZONA, DIA1 + DIA, db);
    const csv = csvCultivos(ZONA, undefined, db);
    // 1,50 de paja entre 0,45 kg cosechados.
    expect(csv).toContain(`,2,450,22.5,1.5,,1.5,0,3.33,seta,,0,0,0,\n${melena},`);
    expect(csv.endsWith(",0,0,,,,,1,,seta,,0,0,0,\n")).toBe(true);
  });

  it("el diario de cada cultivo por fecha, con el id que lo une a cultivos.csv", () => {
    expect(lineas(csvAnotaciones(ZONA, undefined, db))).toEqual([
      CABECERA_ANOTACIONES_CSV,
      `${girgola},"Gírgola, lote 1",Caja Gírgola,2026-12-08T10:00:00+01:00,fase,Fructificación,,,,,,,,`,
      `${girgola},"Gírgola, lote 1",Caja Gírgola,2026-12-15T09:00:00+01:00,cosecha,,300,1,,,,,,`,
      `${girgola},"Gírgola, lote 1",Caja Gírgola,2026-12-17T00:00:00+01:00,cosecha,segunda oleada,150,1,,,,,,`,
      `${melena},Melena,caja2,2026-12-02T01:00:00+01:00,nota,"Primordios, ya",,,,,,,,`,
    ]);
    expect(CABECERA_ANOTACIONES_CSV).toBe("cultivo_id,cultivo,estacion,fecha_hora,tipo,texto,peso_g,oleada,cantidad,unidad,medida,valor,unidad_medida,ejemplar");
  });

  it("sin cultivos solo va la cabecera", () => {
    db.prepare("DELETE FROM cultivos").run();
    expect(csvCultivos(ZONA, undefined, db)).toBe(CABECERA_CULTIVOS_CSV + "\n");
    expect(csvAnotaciones(ZONA, undefined, db)).toBe(CABECERA_ANOTACIONES_CSV + "\n");
  });

  it("responde como descarga, filtra por estación y rechaza una estación mala", async () => {
    const todos = respuestaExportacionCultivos("cultivos", new URLSearchParams(), { db, zona: ZONA });
    expect(todos.status).toBe(200);
    expect(todos.headers.get("content-type")).toBe("text/csv; charset=utf-8");
    expect(todos.headers.get("content-disposition")).toBe('attachment; filename="setops-cultivos.csv"');
    expect(todos.headers.get("cache-control")).toBe("no-store");
    expect(await todos.text()).toBe(csvCultivos(ZONA, undefined, db));

    const deCaja1 = respuestaExportacionCultivos("anotaciones", new URLSearchParams({ estacion: String(caja1) }), {
      db,
      zona: ZONA,
    });
    expect(deCaja1.headers.get("content-disposition")).toBe(
      'attachment; filename="setops-caja-girgola-anotaciones.csv"',
    );
    const filas = lineas(await deCaja1.text()).slice(1);
    expect(filas).toHaveLength(3);
    for (const f of filas) expect(f.startsWith(`${girgola},`)).toBe(true);

    const deCaja2 = respuestaExportacionCultivos("cultivos", new URLSearchParams({ estacion: String(caja2) }), {
      db,
      zona: ZONA,
    });
    expect(lineas(await deCaja2.text()).slice(1).map((l) => l.split(",")[0])).toEqual([String(melena)]);

    // Vacía cuenta como ausente (todas las estaciones).
    const vacia = respuestaExportacionCultivos("cultivos", new URLSearchParams({ estacion: "" }), { db, zona: ZONA });
    expect(await vacia.text()).toBe(csvCultivos(ZONA, undefined, db));

    const mala = respuestaExportacionCultivos("cultivos", new URLSearchParams({ estacion: "1;DROP" }), { db, zona: ZONA });
    expect(mala.status).toBe(400);
    const noExiste = respuestaExportacionCultivos("anotaciones", new URLSearchParams({ estacion: "99" }), {
      db,
      zona: ZONA,
    });
    expect(noExiste.status).toBe(404);
    expect(await noExiste.json()).toEqual({ error: "No existe esa estación." });
  });
});
