// Varios cultivos por caja y traslados: plazas, cuál manda en las consignas, estancias, y
// el clima de un cultivo trasladado, que sale de cada caja mientras estuvo en ella.

import { DatabaseSync } from "node:sqlite";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  anotar,
  buscarCultivo,
  cambiarPlazas,
  cerrarCultivo,
  contarCultivos,
  contarCultivosDePaso,
  crearCultivo,
  cultivoEnCurso,
  cultivosEnCurso,
  editarCultivo,
  eliminarCultivo,
  estanciasDe,
  hacerMandar,
  listarAnotaciones,
  marcasCultivo,
  moverCultivo,
  plazasDe,
} from "@/lib/cultivos";
import { compararCultivos, mediasDiarias } from "@/lib/comparar";
import { abrirBaseDeDatos } from "@/lib/db";
import { MIGRACIONES, aplicarMigraciones } from "@/lib/db/migraciones";
import { climaCultivo, estadisticasCultivo, estadisticasIntervalo, tramosCultivo } from "@/lib/estadisticas";

// 2026-12-03 12:00 UTC, en punto.
const AHORA = Date.UTC(2026, 11, 3, 12, 0, 0) / 1000;
const HORA = 3600;
const DIA = 86_400;
const INICIO = AHORA - 4 * DIA;
const ZONA = "UTC";

let db: DatabaseSync;
const caja1 = 1;
const caja2 = 2;
beforeEach(() => {
  db = abrirBaseDeDatos(":memory:");
  db.prepare("INSERT INTO estaciones (mac, nombre, direccion, origen) VALUES ('AA:BB:CC:DD:EE:01', 'caja1', 'x', 'manual')").run();
  db.prepare("INSERT INTO estaciones (mac, nombre, direccion, origen) VALUES ('AA:BB:CC:DD:EE:02', 'caja2', 'y', 'manual')").run();
});
afterEach(() => db.close());

/** Una lectura por minuto en `[desde, hasta)` con esa humedad. */
function sembrar(estacion: number, desde: number, hasta: number, humedad: number) {
  const insertar = db.prepare(
    "INSERT INTO lecturas (estacion_id, ts, humedad_pct, temperatura_c, co2_ppm, hr_objetivo_pct, hr_banda_pct) VALUES (?, ?, ?, 20, 700, 90, 5)",
  );
  db.exec("BEGIN");
  for (let t = desde; t < hasta; t += 60) insertar.run(estacion, t, humedad);
  db.exec("COMMIT");
}

const manda = (id: number) => buscarCultivo(id, db)!.manda;

describe("plazas de una caja", () => {
  it("una caja nueva tiene dos plazas: caben dos cultivos y el tercero no", () => {
    expect(plazasDe(caja1, db)).toEqual({ plazas: 2, ocupadas: 0 });
    crearCultivo(caja1, { nombre: "A", inicio: INICIO }, db);
    crearCultivo(caja1, { nombre: "B", inicio: INICIO }, db);
    expect(plazasDe(caja1, db)).toEqual({ plazas: 2, ocupadas: 2 });
    expect(() => crearCultivo(caja1, { nombre: "C", inicio: INICIO }, db)).toThrow(/2 plazas ocupadas/);
    expect(cultivosEnCurso(caja1, db).map((c) => c.nombre)).toEqual(["A", "B"]);
    expect(plazasDe(99, db)).toBeNull();
  });

  it("se pueden cambiar de 1 a 8, nunca por debajo de los cultivos en curso", () => {
    crearCultivo(caja1, { nombre: "A", inicio: INICIO }, db);
    crearCultivo(caja1, { nombre: "B", inicio: INICIO }, db);
    expect(() => cambiarPlazas(caja1, 1, db)).toThrow(/2 cultivos en curso/);
    expect(cambiarPlazas(caja1, 3, db)).toBe(3);
    crearCultivo(caja1, { nombre: "C", inicio: INICIO }, db);
    for (const n of [0, 9, 1.5, NaN]) expect(() => cambiarPlazas(caja1, n, db)).toThrow(/de 1 a 8/);
    expect(() => cambiarPlazas(99, 2, db)).toThrow(/no existe/);
  });
});

describe("el cultivo que manda", () => {
  it("manda el primero; el segundo comparte la caja sin mandar", () => {
    const a = crearCultivo(caja1, { nombre: "A", inicio: INICIO }, db);
    const b = crearCultivo(caja1, { nombre: "B", inicio: INICIO + DIA }, db);
    expect(a.manda).toBe(1);
    expect(b.manda).toBe(0);
    expect(cultivoEnCurso(caja1, db)?.id).toBe(a.id);
  });

  it("se puede cambiar cuál manda, y siempre es uno solo", () => {
    const a = crearCultivo(caja1, { nombre: "A", inicio: INICIO }, db);
    const b = crearCultivo(caja1, { nombre: "B", inicio: INICIO }, db);
    expect(hacerMandar(b.id, db).manda).toBe(1);
    expect(manda(a.id)).toBe(0);
    // El que manda va primero.
    expect(cultivosEnCurso(caja1, db).map((c) => c.id)).toEqual([b.id, a.id]);
    hacerMandar(b.id, db);
    expect([manda(a.id), manda(b.id)]).toEqual([0, 1]);
    cerrarCultivo(a.id, AHORA, db);
    expect(() => hacerMandar(a.id, db)).toThrow(/cerrado/);
  });

  it("al cerrar el que manda, hereda el más antiguo de los que quedan", () => {
    cambiarPlazas(caja1, 3, db);
    const a = crearCultivo(caja1, { nombre: "A", inicio: INICIO }, db);
    const b = crearCultivo(caja1, { nombre: "B", inicio: INICIO + 2 * DIA }, db);
    const c = crearCultivo(caja1, { nombre: "C", inicio: INICIO + DIA }, db);
    cerrarCultivo(a.id, AHORA, db);
    expect([manda(b.id), manda(c.id)]).toEqual([0, 1]);
    // Cerrar uno que no manda no cambia nada.
    cerrarCultivo(b.id, AHORA, db);
    expect(manda(c.id)).toBe(1);
  });
});

describe("trasladar un cultivo", () => {
  it("cierra su estancia, abre otra en el destino y lo anota en su diario", () => {
    const a = crearCultivo(caja1, { nombre: "A", inicio: INICIO }, db);
    expect(estanciasDe(a.id, db)).toMatchObject([{ estacion_id: caja1, desde: INICIO, hasta: null }]);

    const cuando = INICIO + 2 * DIA;
    const t = moverCultivo(a.id, caja2, cuando, db, AHORA);
    expect(t).toMatchObject({ origen: { id: caja1, nombre: "caja1" }, destino: { id: caja2, nombre: "caja2" }, cuando, heredero: null });
    expect(t.cultivo).toMatchObject({ estacion_id: caja2, manda: 1, fin: null });
    expect(estanciasDe(a.id, db)).toMatchObject([
      { estacion_id: caja1, estacion_nombre: "caja1", desde: INICIO, hasta: cuando },
      { estacion_id: caja2, estacion_nombre: "caja2", desde: cuando, hasta: null },
    ]);
    expect(listarAnotaciones(a.id, db)).toMatchObject([{ tipo: "nota", ts: cuando, texto: "Trasladado de «caja1» a «caja2»." }]);
    expect(cultivosEnCurso(caja1, db)).toEqual([]);
    expect(cultivoEnCurso(caja2, db)?.id).toBe(a.id);
  });

  it("al destino llega sin mandar si ya había otro; en el origen hereda el que queda", () => {
    const a = crearCultivo(caja1, { nombre: "A", inicio: INICIO }, db);
    const b = crearCultivo(caja1, { nombre: "B", inicio: INICIO }, db);
    const c = crearCultivo(caja2, { nombre: "C", inicio: INICIO }, db);
    const t = moverCultivo(a.id, caja2, AHORA, db, AHORA);
    expect(t.cultivo.manda).toBe(0);
    expect(t.heredero?.id).toBe(b.id);
    expect([manda(b.id), manda(c.id)]).toEqual([1, 1]);
  });

  it("rechaza lo que no puede ser, sin dejar nada a medias", () => {
    const a = crearCultivo(caja1, { nombre: "A", inicio: INICIO }, db);
    expect(() => moverCultivo(99, caja2, AHORA, db, AHORA)).toThrow(/no existe/);
    expect(() => moverCultivo(a.id, 99, AHORA, db, AHORA)).toThrow(/no existe/);
    expect(() => moverCultivo(a.id, caja1, AHORA, db, AHORA)).toThrow(/ya está en esa estación/);
    expect(() => moverCultivo(a.id, caja2, INICIO - 60, db, AHORA)).toThrow(/anterior a su llegada/);
    expect(() => moverCultivo(a.id, caja2, AHORA + HORA, db, AHORA)).toThrow(/futuro/);
    expect(() => moverCultivo(a.id, caja2, NaN, db, AHORA)).toThrow(/fecha/);
    cambiarPlazas(caja2, 1, db);
    crearCultivo(caja2, { nombre: "Ocupa", inicio: INICIO }, db);
    expect(() => moverCultivo(a.id, caja2, AHORA, db, AHORA)).toThrow(/solo tiene una plaza/);
    expect(estanciasDe(a.id, db)).toHaveLength(1);
    expect(buscarCultivo(a.id, db)).toMatchObject({ estacion_id: caja1, manda: 1 });
    expect(listarAnotaciones(a.id, db)).toEqual([]);
    cerrarCultivo(a.id, AHORA, db);
    expect(() => moverCultivo(a.id, caja2, AHORA, db, AHORA)).toThrow(/cerrado/);
  });

  it("el cierre cierra la última estancia, y el inicio editado mueve la primera", () => {
    const a = crearCultivo(caja1, { nombre: "A", inicio: INICIO }, db);
    moverCultivo(a.id, caja2, INICIO + DIA, db, AHORA);
    expect(() => editarCultivo(a.id, { nombre: "A", inicio: INICIO + 2 * DIA }, db)).toThrow(/primer traslado/);
    editarCultivo(a.id, { nombre: "A", inicio: INICIO + HORA }, db);
    expect(() => cerrarCultivo(a.id, INICIO + DIA - 60, db)).toThrow(/anterior a su llegada/);
    cerrarCultivo(a.id, AHORA, db);
    expect(estanciasDe(a.id, db)).toMatchObject([
      { desde: INICIO + HORA, hasta: INICIO + DIA },
      { desde: INICIO + DIA, hasta: AHORA },
    ]);
  });

  it("las marcas de las gráficas se quedan en la caja en la que estaba el cultivo", () => {
    const a = crearCultivo(caja1, { nombre: "A", inicio: INICIO }, db);
    anotar(a.id, { tipo: "cosecha", peso_g: 100, ts: INICIO + DIA }, db);
    moverCultivo(a.id, caja2, INICIO + 2 * DIA, db, AHORA);
    anotar(a.id, { tipo: "cosecha", peso_g: 200, ts: INICIO + 3 * DIA }, db);
    expect(marcasCultivo(caja1, INICIO, AHORA, db).map((m) => m.t)).toEqual([INICIO + DIA]);
    expect(marcasCultivo(caja2, INICIO, AHORA, db).map((m) => m.t)).toEqual([INICIO + 3 * DIA]);
  });

  it("al quitar una caja se avisa de los cultivos que solo pasaron por ella", () => {
    const a = crearCultivo(caja1, { nombre: "A", inicio: INICIO }, db);
    crearCultivo(caja1, { nombre: "B", inicio: INICIO }, db);
    moverCultivo(a.id, caja2, AHORA, db, AHORA);
    expect(contarCultivos(caja1, db)).toBe(1);
    expect(contarCultivosDePaso(caja1, db)).toBe(1);
    expect(contarCultivosDePaso(caja2, db)).toBe(0);
    // Quitada la caja de origen, el cultivo trasladado sigue, con la estancia que le queda.
    db.prepare("DELETE FROM estaciones WHERE id = ?").run(caja1);
    expect(buscarCultivo(a.id, db)).toMatchObject({ estacion_id: caja2 });
    expect(estanciasDe(a.id, db)).toMatchObject([{ estacion_id: caja2 }]);
  });
});

describe("borrar un cultivo", () => {
  it("se lleva su diario, sus programaciones y sus estancias, no las lecturas de la caja; si mandaba, hereda otro", () => {
    const a = crearCultivo(caja1, { nombre: "De prueba", inicio: INICIO }, db);
    const b = crearCultivo(caja1, { nombre: "El bueno", inicio: INICIO + DIA }, db);
    anotar(a.id, { tipo: "cosecha", peso_g: 50, ts: INICIO + DIA }, db);
    db.prepare("INSERT INTO programaciones (cultivo_id, perfil, perfil_nombre, cuando, creada_en, actualizada_en) VALUES (?, 'predefinido:girgola', 'Gírgola', ?, ?, ?)").run(a.id, AHORA + DIA, AHORA, AHORA);
    sembrar(caja1, INICIO, INICIO + HORA, 80);
    expect(manda(b.id)).toBe(0);

    expect(eliminarCultivo(a.id, db)).toMatchObject({ id: a.id, nombre: "De prueba" });
    expect(buscarCultivo(a.id, db)).toBeNull();
    const cuenta = (tabla: string) => (db.prepare(`SELECT COUNT(*) AS n FROM ${tabla}`).get() as { n: number }).n;
    expect([cuenta("anotaciones"), cuenta("programaciones")]).toEqual([0, 0]);
    expect(estanciasDe(a.id, db)).toEqual([]);
    expect(cuenta("lecturas")).toBe(60);
    // El otro se queda, con su estancia, y pasa a mandar; la plaza queda libre.
    expect(manda(b.id)).toBe(1);
    expect(estanciasDe(b.id, db)).toHaveLength(1);
    expect(plazasDe(caja1, db)).toEqual({ plazas: 2, ocupadas: 1 });
    // Uno que no existe, null; y borrar uno cerrado no cambia quién manda.
    expect(eliminarCultivo(a.id, db)).toBeNull();
    const c = crearCultivo(caja1, { nombre: "Cerrado", inicio: INICIO }, db);
    cerrarCultivo(c.id, AHORA, db);
    eliminarCultivo(c.id, db);
    expect(manda(b.id)).toBe(1);
  });
});

describe("clima de un cultivo trasladado", () => {
  const TRASLADO = INICIO + 2 * DIA;

  /** Dos días en caja1 a 80 % y dos en caja2 a 90 %; cada caja tiene además lecturas del otro tramo que no son suyas. */
  function trasladado() {
    const a = crearCultivo(caja1, { nombre: "A", inicio: INICIO }, db);
    sembrar(caja1, INICIO, AHORA, 80);
    sembrar(caja2, INICIO, AHORA, 90);
    moverCultivo(a.id, caja2, TRASLADO, db, AHORA);
    return buscarCultivo(a.id, db)!;
  }

  it("los tramos siguen sus estancias", () => {
    const a = trasladado();
    expect(tramosCultivo(a, INICIO, AHORA, db)).toEqual([
      { estacion_id: caja1, desde_s: INICIO, hasta_s: TRASLADO },
      { estacion_id: caja2, desde_s: TRASLADO, hasta_s: AHORA },
    ]);
    expect(tramosCultivo(a, TRASLADO + HORA, AHORA, db)).toEqual([{ estacion_id: caja2, desde_s: TRASLADO + HORA, hasta_s: AHORA }]);
    // Sin id (o sin estancias), su caja de ahora.
    expect(tramosCultivo({ estacion_id: caja2 }, INICIO, AHORA, db)).toEqual([{ estacion_id: caja2, desde_s: INICIO, hasta_s: AHORA }]);
  });

  it("las estadísticas juntan cada caja durante su estancia", () => {
    const a = trasladado();
    const e = estadisticasCultivo(a, INICIO, AHORA, db);
    expect(e.humedad.media).toBeCloseTo(85, 6);
    expect(e.humedad).toMatchObject({ minimo: 80, maximo: 90, minutos: 4 * 1440, minutos_evaluados: 4 * 1440 });
    // 90 ± 5: los dos días a 90 % están en consigna y los dos a 80 %, no.
    expect(e.humedad.en_consigna_pct).toBeCloseTo(50, 6);
    expect(e).toMatchObject({ estacion_id: caja2, desde_s: INICIO, hasta_s: AHORA, minutos_totales: 4 * 1440, cobertura_pct: 100 });
    // No es lo que diría solo la caja en la que está ahora.
    expect(estadisticasIntervalo(caja2, INICIO, AHORA, db).humedad.media).toBe(90);
  });

  it("un cultivo que no se ha movido da lo mismo que su caja", () => {
    const b = crearCultivo(caja2, { nombre: "B", inicio: INICIO }, db);
    sembrar(caja2, INICIO, AHORA, 90);
    expect(estadisticasCultivo(b, INICIO, AHORA, db)).toEqual(estadisticasIntervalo(caja2, INICIO, AHORA, db));
  });

  it("el clima por fases y la comparación también", () => {
    const a = trasladado();
    anotar(a.id, { tipo: "fase", texto: "Fructificación", ts: INICIO + 3 * DIA }, db);
    const clima = climaCultivo(a, listarAnotaciones(a.id, db), AHORA, db);
    // La fase inicial cubre dos días en caja1 y uno en caja2; la segunda, solo caja2.
    expect(clima.fases.map((f) => f.estadisticas.humedad.media!.toFixed(2))).toEqual(["83.33", "90.00"]);
    expect(clima.total!.humedad.media).toBeCloseTo(85, 6);

    const comparacion = compararCultivos([a.id], AHORA, ZONA, db);
    expect(comparacion.tipo === "valida" && comparacion.cultivos[0].clima.humedad.media).toBeCloseTo(85, 6);
  });

  it("las medias diarias cambian de caja el día del traslado, sin contar ninguna hora dos veces", () => {
    const a = crearCultivo(caja1, { nombre: "A", inicio: INICIO }, db);
    // El traslado cae a media hora: esa hora cuenta entera en la caja de la que sale.
    const traslado = INICIO + 2 * DIA + 1800;
    const ceros = [
      "temperatura_c_n", "co2_ppm_n", "hr_objetivo_pct_n", "hr_banda_pct_n", "co2_maximo_ppm_n", "t_objetivo_c_n",
      "t_banda_c_n", "atomizador_a_on_n", "atomizador_b_on_n", "ventilador_on_n", "calentador_on_n",
    ];
    const hora = db.prepare(
      `INSERT INTO lecturas_hora (estacion_id, hora, minutos, humedad_pct_media, humedad_pct_n, ${ceros.join(", ")})
       VALUES (?, ?, 60, ?, 60, ${ceros.map(() => 0).join(", ")})`,
    );
    for (let h = INICIO; h < AHORA; h += HORA) {
      hora.run(caja1, h, 80);
      hora.run(caja2, h, 90);
    }
    moverCultivo(a.id, caja2, traslado, db, AHORA);
    const medias = mediasDiarias(buscarCultivo(a.id, db)!, AHORA, ZONA, db);
    // El cultivo empieza a las 12:00. El tercer día de calendario tiene 13 horas en caja1
    // (hasta la del traslado, incluida) y 11 en caja2: 24 en total, ninguna repetida.
    expect(medias.map((m) => m.dia)).toEqual([0, 1, 2, 3, 4]);
    expect(medias.map((m) => Number(m.humedad!.toFixed(3)))).toEqual([80, 80, Number(((13 * 80 + 11 * 90) / 24).toFixed(3)), 90, 90]);
  });
});

describe("migración a varios cultivos por caja", () => {
  it("cada cultivo que ya había queda con su estancia, y los en curso, mandando", () => {
    const vieja = new DatabaseSync(":memory:");
    vieja.exec("PRAGMA foreign_keys = ON");
    aplicarMigraciones(
      vieja,
      MIGRACIONES.filter((m) => m.id < 21),
    );
    vieja.prepare("INSERT INTO estaciones (mac, nombre, direccion, origen) VALUES ('AA:BB:CC:DD:EE:01', 'caja1', 'x', 'manual')").run();
    vieja.prepare("INSERT INTO cultivos (estacion_id, nombre, inicio, fin) VALUES (1, 'Cerrado', ?, ?)").run(INICIO, INICIO + DIA);
    vieja.prepare("INSERT INTO cultivos (estacion_id, nombre, inicio) VALUES (1, 'En curso', ?)").run(INICIO + DIA);
    expect(aplicarMigraciones(vieja)).toContain(21);

    expect(vieja.prepare("SELECT cultivo_id, estacion_id, desde, hasta FROM estancias ORDER BY cultivo_id").all()).toEqual([
      { cultivo_id: 1, estacion_id: 1, desde: INICIO, hasta: INICIO + DIA },
      { cultivo_id: 2, estacion_id: 1, desde: INICIO + DIA, hasta: null },
    ]);
    expect(vieja.prepare("SELECT manda FROM cultivos ORDER BY id").all()).toEqual([{ manda: 0 }, { manda: 1 }]);
    expect(plazasDe(1, vieja)).toEqual({ plazas: 2, ocupadas: 1 });
    // Y ya cabe otro junto al que había.
    expect(crearCultivo(1, { nombre: "Otro", inicio: AHORA }, vieja).manda).toBe(0);
    vieja.close();
  });
});
