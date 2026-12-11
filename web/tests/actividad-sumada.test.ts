// La actividad de las salidas sin leer cada minuto (src/lib/actividad-datos.ts,
// src/lib/actividad-sql.ts): las horas enteras salen de `lecturas_hora` y
// `actividad_salidas_hora` (migración 42) y el resto, de los minutos sumados en SQL por cuartos
// de hora. Tiene que dar exactamente lo mismo que recorrer los minutos uno a uno: tiempos,
// encendidos, lo que se pedía, la carga y el reparto por días, con huecos, minutos sin dato,
// lecturas que no caen en el minuto en punto, salidas añadidas que faltan en algún minuto y
// rangos y tramos que empiezan y acaban a media hora.

import type { DatabaseSync } from "node:sqlite";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { calcularActividad, type FilaActividad, type ResumenActividad } from "@/lib/actividad";
import { filasActividad } from "@/lib/actividad-datos";
import { abrirBaseDeDatos } from "@/lib/db";
import { MIGRACIONES } from "@/lib/db/migraciones";
import { agregarHoras, rehacerHoras, salidasGuardadas } from "@/lib/historico";
import { horasDeActuador } from "@/lib/mantenimiento";
import { climaCultivo, estadisticasCultivo, estadisticasIntervalo } from "@/lib/estadisticas";

/** 2026-11-30 22:13 UTC: empieza a mitad de hora y cruza la medianoche de Madrid y la de UTC. */
const T0 = Date.UTC(2026, 10, 30, 22, 13, 0) / 1000;
const HORA = 3_600;
const MINUTOS = 3 * 24 * 60;

let db: DatabaseSync;

/** Generador pseudoaleatorio fijo, para que el test sea siempre el mismo. */
function azar(semilla: number) {
  let s = semilla;
  return () => {
    s = (s * 1_103_515_245 + 12_345) % 2_147_483_648;
    return s / 2_147_483_648;
  };
}

/** Tres días de una caja con añadidas: ráfagas, huecos, minutos sin dato y lecturas desplazadas. */
function sembrarCaja(estacion: number, semilla: number, conAnadidas: boolean) {
  const r = azar(semilla);
  const lectura = db.prepare(
    `INSERT INTO lecturas (estacion_id, ts, temperatura_c, humedad_pct, co2_ppm, hr_objetivo_pct, hr_banda_pct,
       co2_maximo_ppm, t_objetivo_c, t_banda_c, atomizador_a_on, atomizador_b_on, ventilador_on, calentador_on, ventilador_carga)
     VALUES (?, ?, ?, ?, ?, 90, 3, 900, 22, 1, ?, ?, ?, ?, ?)`,
  );
  const extra = db.prepare("INSERT INTO actividad_salidas (estacion_id, ts, salida, funcion, fraccion, carga) VALUES (?, ?, ?, ?, ?, ?)");
  const ráfaga = (p: number) => (r() < p ? (r() < 0.5 ? 1 : Math.round(r() * 10) / 10) : 0);
  const conDato = (v: number) => (r() < 0.03 ? null : v);
  for (let i = 0; i < MINUTOS; i++) {
    // Huecos de varios minutos (la web apagada) y alguna lectura que no cae en el minuto en punto.
    if (i % 997 > 990 || (i > 1500 && i < 1530)) continue;
    const ts = T0 + i * 60 + (r() < 0.05 ? Math.floor(r() * 40) : 0);
    const v = conDato(ráfaga(0.4));
    lectura.run(
      estacion,
      ts,
      r() < 0.02 ? null : 20 + r() * 4,
      r() < 0.02 ? null : 85 + r() * 8,
      700 + r() * 400,
      conDato(ráfaga(0.2)),
      conDato(ráfaga(0.15)),
      v,
      conDato(ráfaga(0.1)),
      v === null || r() < 0.3 ? null : v * (0.3 + r() * 0.7),
    );
    if (!conAnadidas) continue;
    // La de humedad falta algunos minutos; la de extracción dice su carga a veces; la luz cambia de función.
    if (r() > 0.05) extra.run(estacion, ts, "atomizador_c", "humedad", ráfaga(0.2), null);
    extra.run(estacion, ts, "ventilador_c", "extraccion", ráfaga(0.3), r() < 0.5 ? r() : null);
    extra.run(estacion, ts, "luz", i < MINUTOS / 2 ? "luz" : null, i % 120 < 50 ? 1 : 0, null);
  }
}

beforeEach(() => {
  db = abrirBaseDeDatos(":memory:");
  db.prepare("INSERT INTO estaciones (mac, nombre, direccion, origen) VALUES ('AA:BB:CC:DD:EE:01', 'caja1', 'x', 'manual')").run();
  db.prepare("INSERT INTO estaciones (mac, nombre, direccion, origen) VALUES ('AA:BB:CC:DD:EE:02', 'caja2', 'y', 'manual')").run();
  sembrarCaja(1, 7, true);
  sembrarCaja(2, 11, false);
});
afterEach(() => db.close());

/** Compara dos resúmenes con tolerancia para las sumas de fracciones (el orden de suma cambia). */
function igualesCasi(a: unknown, b: unknown, ruta = ""): void {
  if (typeof a === "number" && typeof b === "number") {
    expect(Math.abs(a - b), `${ruta}: ${a} ≠ ${b}`).toBeLessThan(1e-6 * Math.max(1, Math.abs(a)));
    return;
  }
  if (a === null || b === null || typeof a !== "object" || typeof b !== "object") {
    expect(b, ruta).toEqual(a);
    return;
  }
  expect(Object.keys(b as object).sort(), ruta).toEqual(Object.keys(a as object).sort());
  for (const k of Object.keys(a as object)) igualesCasi((a as Record<string, unknown>)[k], (b as Record<string, unknown>)[k], `${ruta}.${k}`);
}

function resumen(estacion: number, tramos: [number, number][], zona: string, porMinuto: boolean): ResumenActividad {
  const filas: FilaActividad[] = tramos.flatMap(([d, h]) => filasActividad(estacion, d, h, db, { porMinuto, zona }));
  return calcularActividad(filas, { desde_s: tramos[0][0], hasta_s: tramos.at(-1)![1], zona });
}

const FIN = T0 + MINUTOS * 60;
const CASOS: { nombre: string; tramos: [number, number][] }[] = [
  { nombre: "todo", tramos: [[T0 - HORA, FIN + HORA]] },
  { nombre: "a media hora", tramos: [[T0 + 5 * HORA + 17 * 60 + 30, FIN - 7 * HORA - 41 * 60]] },
  {
    nombre: "tramos seguidos (una estancia tras otra)",
    tramos: [
      [T0 + 2 * HORA + 600, T0 + 20 * HORA + 1_200],
      [T0 + 20 * HORA + 1_200, T0 + 40 * HORA],
      [T0 + 45 * HORA + 90, FIN],
    ],
  },
];

describe("actividad con los minutos sumados", () => {
  for (const conHoras of [false, true]) {
    for (const zona of ["UTC", "Europe/Madrid", "Asia/Kolkata"]) {
      for (const caso of CASOS) {
        it(`${caso.nombre}, ${conHoras ? "con" : "sin"} horas resumidas, ${zona}`, () => {
          if (conHoras) for (const e of [1, 2]) agregarHoras(e, T0 - HORA, FIN + HORA, FIN + 2 * HORA, db);
          for (const e of [1, 2]) {
            const minutoAMinuto = resumen(e, caso.tramos, zona, true);
            const sumada = resumen(e, caso.tramos, zona, false);
            igualesCasi(minutoAMinuto, sumada);
            expect(sumada.total.salidas.ventilador.encendidos).toBeGreaterThan(0);
          }
        });
      }
    }
  }

  it("las salidas añadidas salen por función, con A y B antes del ventilador y el calentador al final de los ventiladores", () => {
    for (const porMinuto of [true, false]) {
      const ids = Object.keys(resumen(1, [[T0, FIN]], "UTC", porMinuto).total.salidas);
      expect(ids.slice(0, 3)).toEqual(["atomizador_a", "atomizador_b", "atomizador_c"]);
      expect(ids.indexOf("ventilador_c")).toBe(ids.indexOf("ventilador") + 1);
      expect(ids.indexOf("calentador")).toBeGreaterThan(ids.indexOf("ventilador_c"));
    }
  });

  it("con las horas resumidas no recorre los minutos: pocas filas", () => {
    agregarHoras(1, T0 - HORA, FIN + HORA, FIN + 2 * HORA, db);
    const filas = filasActividad(1, T0, FIN, db, { zona: "UTC" });
    // Una por hora y unos pocos cuartos de hora en los bordes, no una por minuto.
    expect(filas.length).toBeLessThan(80);
    expect(filas.filter((f) => f.suma).length).toBeGreaterThan(60);
  });

  it("con la retención cortando una hora a medias, esa hora sale de sus minutos y lo anterior de las horas", () => {
    agregarHoras(1, T0 - HORA, FIN + HORA, FIN + 2 * HORA, db);
    // La retención borra lo más antiguo: hasta 10 h y 20 min después de la primera hora en punto.
    const corte = Math.ceil(T0 / HORA) * HORA + 10 * HORA + 1_200;
    db.prepare("DELETE FROM lecturas WHERE estacion_id = 1 AND ts < ?").run(corte);
    db.prepare("DELETE FROM actividad_salidas WHERE estacion_id = 1 AND ts < ?").run(corte);
    for (const zona of ["UTC", "Europe/Madrid"]) {
      const uno = resumen(1, [[T0, FIN]], zona, true);
      const sumada = resumen(1, [[T0, FIN]], zona, false);
      expect(sumada.recortado).toBe(true);
      igualesCasi(uno, sumada);
    }
  });

  it("rehacer una hora con minutos nuevos rehace también su actividad y la de la siguiente", () => {
    agregarHoras(1, T0 - HORA, FIN + HORA, FIN + 2 * HORA, db);
    const hora = Math.ceil(T0 / HORA) * HORA + 30 * HORA;
    // Un minuto nuevo al final de la hora (lo que trae el historial de la placa).
    db.prepare("DELETE FROM lecturas WHERE estacion_id = 1 AND ts >= ? AND ts < ?").run(hora + HORA - 60, hora + HORA);
    db.prepare("DELETE FROM actividad_salidas WHERE estacion_id = 1 AND ts >= ? AND ts < ?").run(hora + HORA - 60, hora + HORA);
    db.prepare("DELETE FROM lecturas_hora WHERE estacion_id = 1 AND hora = ?").run(hora);
    db.prepare("DELETE FROM actividad_salidas_hora WHERE estacion_id = 1 AND hora = ?").run(hora);
    agregarHoras(1, hora, hora + HORA, FIN + 2 * HORA, db);
    db.prepare(
      `INSERT INTO lecturas (estacion_id, ts, humedad_pct, hr_objetivo_pct, hr_banda_pct, atomizador_a_on, atomizador_b_on, ventilador_on, calentador_on)
       VALUES (1, ?, 80, 90, 3, 1, 1, 1, 1)`,
    ).run(hora + HORA - 30);
    rehacerHoras(1, [hora], FIN + 2 * HORA, db);
    igualesCasi(resumen(1, [[T0, FIN]], "UTC", true), resumen(1, [[T0, FIN]], "UTC", false));
  });

  it("la migración 42 deja en las horas ya resumidas lo mismo que calcula agregarHoras", () => {
    for (const e of [1, 2]) agregarHoras(e, T0 - HORA, FIN + HORA, FIN + 2 * HORA, db);
    const columnas =
      "atomizador_a_encendidos, atomizador_b_encendidos, ventilador_encendidos, calentador_encendidos, pide_hr_min, pide_co2_min, pide_t_min, atomizador_alguno_min, ventilador_plena_min";
    const leer = () => ({
      horas: db.prepare(`SELECT estacion_id, hora, ${columnas} FROM lecturas_hora ORDER BY estacion_id, hora`).all(),
      extras: db.prepare("SELECT estacion_id, hora, salida, encendidos, pide_min, plena_min FROM actividad_salidas_hora ORDER BY 1, 2, 3").all(),
    });
    const antes = leer();
    expect(antes.horas.length).toBeGreaterThan(100);
    db.exec(
      `UPDATE lecturas_hora SET ${columnas
        .split(", ")
        .map((c) => `${c} = NULL`)
        .join(", ")}; UPDATE actividad_salidas_hora SET encendidos = NULL, pide_min = NULL, plena_min = NULL;`,
    );
    const sql = MIGRACIONES.find((m) => m.id === 42)!.sql;
    db.exec(sql.slice(sql.indexOf("-- Las horas ya resumidas")));
    igualesCasi(antes, leer());
  });
});

describe("lo demás que lee meses de minutos, con las horas resumidas", () => {
  const RANGOS: [number, number][] = [
    [T0 + 17, FIN],
    [T0 + 5 * HORA + 1_234, FIN - 3 * HORA - 77],
    [T0 + 20 * HORA, T0 + 21 * HORA],
  ];

  it("las horas de uso del mantenimiento salen igual", () => {
    const sin = RANGOS.flatMap(([d, h]) =>
      [1, 2].flatMap((e) => (["atomizador", "ventilador"] as const).map((a) => horasDeActuador(e, a, d, h, db))),
    );
    for (const e of [1, 2]) agregarHoras(e, T0 - HORA, FIN + HORA, FIN + 2 * HORA, db);
    const con = RANGOS.flatMap(([d, h]) =>
      [1, 2].flatMap((e) => (["atomizador", "ventilador"] as const).map((a) => horasDeActuador(e, a, d, h, db))),
    );
    igualesCasi(sin, con);
    expect(con.every((h) => h >= 0)).toBe(true);
    expect(con[0]).toBeGreaterThan(1);
  });

  it("las estadísticas de un intervalo salen igual", () => {
    const sin = RANGOS.map(([d, h]) => estadisticasIntervalo(1, d, h, db));
    agregarHoras(1, T0 - HORA, FIN + HORA, FIN + 2 * HORA, db);
    igualesCasi(sin, RANGOS.map(([d, h]) => estadisticasIntervalo(1, d, h, db)));
  });

  it("el clima del cultivo entero, juntando sus fases, sale igual que recorriéndolo entero", () => {
    agregarHoras(1, T0 - HORA, FIN + HORA, FIN + 2 * HORA, db);
    const cultivo = { estacion_id: 1, inicio: T0 + 600, fin: FIN - 1_000 };
    const fase = (id: number, ts: number) => ({ id, ts, tipo: "fase" as const, texto: `Fase ${id}` });
    const anotaciones = [fase(1, T0 + 7 * HORA + 77), fase(2, T0 + 30 * HORA + 1_800), fase(3, T0 + 50 * HORA)];
    const comprobar = () => {
      const clima = climaCultivo(cultivo, anotaciones, FIN, db);
      expect(clima.fases).toHaveLength(4);
      igualesCasi(estadisticasCultivo(cultivo, cultivo.inicio, cultivo.fin, db), clima.total);
      clima.fases.forEach((f) => igualesCasi(estadisticasIntervalo(1, f.fase.desde_s, f.fase.hasta_s, db), f.estadisticas));
      return clima;
    };
    expect(comprobar().total!.recortado).toBe(false);
    // Con la retención cortando a mitad de la segunda fase: las horas resumidas, sin repetirse.
    const corte = T0 + 20 * HORA + 1_500;
    db.prepare("DELETE FROM lecturas WHERE estacion_id = 1 AND ts < ?").run(corte);
    db.prepare("DELETE FROM actividad_salidas WHERE estacion_id = 1 AND ts < ?").run(corte);
    expect(comprobar().total!.recortado).toBe(true);
  });

  it("las salidas añadidas guardadas, con su orden y su última función, salen igual que recorriendo sus filas", () => {
    // La consulta de antes, que recorría todas las filas del periodo.
    const referencia = (d: number, h: number) =>
      (
        db
          .prepare(
            `SELECT salida AS id, (SELECT x.funcion FROM (SELECT funcion, ts AS t FROM actividad_salidas a
                    WHERE a.estacion_id = 1 AND a.salida = u.salida AND a.ts >= :d AND a.ts < :h
                    UNION ALL SELECT funcion, hora AS t FROM actividad_salidas_hora z
                    WHERE z.estacion_id = 1 AND z.salida = u.salida AND z.hora + 3600 > :d AND z.hora < :h) x
                    ORDER BY x.funcion IS NULL, x.t DESC LIMIT 1) AS funcion
               FROM (SELECT salida, ts AS t FROM actividad_salidas WHERE estacion_id = 1 AND ts >= :d AND ts < :h
                     UNION ALL SELECT salida, hora AS t FROM actividad_salidas_hora WHERE estacion_id = 1 AND hora + 3600 > :d AND hora < :h) u
              GROUP BY salida ORDER BY MIN(t), salida`,
          )
          .all({ d, h }) as { id: string; funcion: string | null }[]
      ).map((f) => ({ id: f.id, funcion: f.funcion }));
    agregarHoras(1, T0 - HORA, FIN - 10 * HORA, FIN + 2 * HORA, db);
    // Una salida que solo estuvo un rato, al final.
    db.prepare("INSERT INTO actividad_salidas (estacion_id, ts, salida, funcion, fraccion) VALUES (1, ?, 'bomba', NULL, 1)").run(FIN - 600);
    for (const [d, h] of [...RANGOS, [T0 + 40 * HORA, T0 + 40 * HORA + 600] as [number, number], [FIN - 3_600, FIN + 3_600] as [number, number]]) {
      expect(salidasGuardadas(1, d, h, db)).toEqual(referencia(d, h));
    }
    expect(salidasGuardadas(1, T0, FIN + HORA, db).map((s) => s.id)).toContain("bomba");
    expect(salidasGuardadas(2, T0, FIN, db)).toEqual([]);
  });
});
