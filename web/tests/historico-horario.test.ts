import type { DatabaseSync } from "node:sqlite";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { abrirBaseDeDatos } from "@/lib/db";
import { respuestaExportacion } from "@/lib/exportar";
import { marcasX } from "@/lib/grafica";
import {
  CacheHistorico,
  HORA_S,
  agregarHoras,
  leerAgregadosHora,
  leerHistorico,
  rangoRecortado,
  type PuntoHistorico,
} from "@/lib/historico";
import { instanteLocal } from "@/lib/zona-horaria";
import { aplicarRetencion, leerRetencion, mantenerHistorico, rellenarAgregados } from "@/lib/mantenimiento-historico";

// 2026-12-03 12:00 UTC: un instante en punto, para que las horas cuadren.
const AHORA = Date.UTC(2026, 11, 3, 12, 0, 0) / 1000;
const DIA = 86_400;
const sinPausa = () => Promise.resolve();
const MADRID = "Europe/Madrid";

let db: DatabaseSync;
beforeEach(() => {
  db = abrirBaseDeDatos(":memory:");
  db.prepare("INSERT INTO estaciones (mac, nombre, direccion, origen) VALUES ('AA:BB:CC:DD:EE:01', 'caja1', 'x', 'manual')").run();
  db.prepare("INSERT INTO estaciones (mac, nombre, direccion, origen) VALUES ('AA:BB:CC:DD:EE:02', 'caja2', 'y', 'manual')").run();
});
afterEach(() => db.close());

type Fila = Record<string, number | null>;
function insertar(estacion: number, ts: number, valores: Fila = {}) {
  const columnas = ["estacion_id", "ts", ...Object.keys(valores)];
  db.prepare(`INSERT INTO lecturas (${columnas.join(", ")}) VALUES (${columnas.map(() => "?").join(", ")})`).run(
    estacion,
    ts,
    ...Object.values(valores),
  );
}

/** Una lectura por minuto con valores que varían, de `desde` a `hasta` (excluido). */
function sembrar(estacion: number, desde: number, hasta: number) {
  db.exec("BEGIN");
  for (let t = desde; t < hasta; t += 60) {
    const i = t / 60;
    insertar(estacion, t, {
      temperatura_c: 20 + (i % 7) * 0.3,
      humedad_pct: 85 + (i % 11),
      co2_ppm: i % 13 === 0 ? null : 600 + (i % 50) * 4,
      hr_objetivo_pct: 90,
      hr_banda_pct: 5,
      co2_maximo_ppm: 800,
      t_objetivo_c: 21,
      t_banda_c: 1.5,
      calentador_on: i % 5 === 0 ? null : (i % 4) / 4,
      ventilador_on: i % 3 === 0 ? 1 : 0,
    });
  }
  db.exec("COMMIT");
}

const contar = (tabla: string) => (db.prepare(`SELECT COUNT(*) AS n FROM ${tabla}`).get() as { n: number }).n;
const leerFilas = (estacion: number, desde: number, hasta: number) =>
  db.prepare("SELECT * FROM lecturas WHERE estacion_id = ? AND ts >= ? AND ts < ? ORDER BY ts").all(estacion, desde, hasta) as Fila[];

/** Media, mínimo, máximo y nº de valores con dato, calculados a mano. */
function directo(filas: Fila[], col: string) {
  const v = filas.map((f) => f[col]).filter((x): x is number => x !== null);
  if (v.length === 0) return { media: null, min: null, max: null, n: 0 };
  return { media: v.reduce((a, b) => a + b, 0) / v.length, min: Math.min(...v), max: Math.max(...v), n: v.length };
}

describe("agregados horarios", () => {
  it("el agregado de una hora con huecos y nulos coincide con el cálculo directo", () => {
    const hora = AHORA - 3 * HORA_S;
    // Minutos sueltos (huecos de la estación caída) y columnas a ratos nulas.
    const minutos = [0, 1, 2, 7, 8, 30, 31, 32, 33, 59];
    minutos.forEach((m, i) =>
      insertar(1, hora + m * 60 + 5, {
        temperatura_c: i % 4 === 0 ? null : 20 + i * 0.25,
        humedad_pct: 88 + i,
        co2_ppm: i < 3 ? null : 700 + i * 10,
        hr_objetivo_pct: i < 5 ? 90 : 92,
        calentador_on: i % 2 ? null : i / 10,
        atomizador_a_on: null,
        fallos: i === 7 ? 2 : 0,
      }),
    );
    // Filas de otra hora y de otra estación que no deben entrar.
    insertar(1, hora - 1, { temperatura_c: 99 });
    insertar(1, hora + HORA_S, { temperatura_c: 99 });
    insertar(2, hora + 60, { temperatura_c: 99 });

    expect(agregarHoras(1, hora, hora + HORA_S, AHORA, db)).toBe(1);
    const [h] = leerAgregadosHora(1, hora, hora + HORA_S, db);
    const filas = leerFilas(1, hora, hora + HORA_S);
    expect(h.minutos).toBe(minutos.length);
    expect(h.fallos_max).toBe(2);
    for (const col of ["temperatura_c", "humedad_pct", "co2_ppm"]) {
      const d = directo(filas, col);
      expect(h[`${col}_media`]).toBeCloseTo(d.media!, 10);
      expect(h[`${col}_min`]).toBe(d.min);
      expect(h[`${col}_max`]).toBe(d.max);
      expect(h[`${col}_n`]).toBe(d.n);
    }
    for (const col of ["hr_objetivo_pct", "calentador_on"]) {
      const d = directo(filas, col);
      expect(h[`${col}_media`]).toBeCloseTo(d.media!, 10);
      expect(h[`${col}_n`]).toBe(d.n);
    }
    expect(h.atomizador_a_on_media).toBeNull();
    expect(h.atomizador_a_on_n).toBe(0);
  });

  it("no resume la hora en curso: solo las cerradas", () => {
    insertar(1, AHORA - 30 * 60, { temperatura_c: 20 });
    insertar(1, AHORA + 60, { temperatura_c: 21 });
    expect(agregarHoras(1, AHORA - DIA, AHORA + DIA, AHORA + 120, db)).toBe(1);
    expect(leerAgregadosHora(1, 0, AHORA + DIA, db).map((h) => h.hora)).toEqual([AHORA - HORA_S]);
  });

  it("el relleno inicial es idempotente: ejecutarlo dos veces no duplica ni cambia nada", async () => {
    sembrar(1, AHORA - 3 * DIA - 1800, AHORA + 1800);
    sembrar(2, AHORA - DIA, AHORA);
    const o = { db, ahora: () => AHORA * 1000 + 1800_000, pausa: sinPausa, horasPorLote: 5 };
    const primera = await rellenarAgregados(o);
    // 3 días y media hora antes de AHORA: 73 horas de la caja 1, más la que acaba en AHORA
    // (la de AHORA está en curso), y 24 de la caja 2.
    expect(primera).toBe(73 + 24);
    const antes = db.prepare("SELECT * FROM lecturas_hora ORDER BY estacion_id, hora").all();
    expect(await rellenarAgregados(o)).toBe(0);
    expect(db.prepare("SELECT * FROM lecturas_hora ORDER BY estacion_id, hora").all()).toEqual(antes);
    expect(contar("lecturas_hora")).toBe(primera);
  });

  it("cede el turno entre lotes", async () => {
    sembrar(1, AHORA - 2 * DIA, AHORA);
    let pausas = 0;
    await rellenarAgregados({ db, ahora: () => AHORA * 1000, pausa: async () => void pausas++, horasPorLote: 6 });
    expect(pausas).toBe(8);
  });
});

describe("rangos largos", () => {
  it("con zona UTC, 90 días y 1 año salen de los agregados y dan lo mismo que promediar los minutos", async () => {
    sembrar(1, AHORA - 2 * DIA, AHORA - 600);
    // Hora en curso sin resumir: se calcula al vuelo.
    await rellenarAgregados({ db, ahora: () => (AHORA - 600) * 1000, pausa: sinPausa });
    expect(contar("lecturas_hora")).toBe(47);
    for (const rango of ["90d", "1a"] as const) {
      const cubo = rango === "90d" ? 3 * HORA_S : 24 * HORA_S;
      const puntos = leerHistorico(1, rango, AHORA, db, "UTC");
      // Lo mismo agrupando las filas por minuto directamente.
      const esperado = db
        .prepare(
          `SELECT (ts / ${cubo}) * ${cubo} AS t, AVG(temperatura_c) AS temperatura_c, AVG(co2_ppm) AS co2_ppm,
                  AVG(calentador_on) AS calentador_on, AVG(hr_objetivo_pct) AS hr_objetivo_pct
             FROM lecturas WHERE estacion_id = 1 GROUP BY ts / ${cubo} ORDER BY t`,
        )
        .all() as unknown as PuntoHistorico[];
      expect(puntos.map((p) => p.t)).toEqual(esperado.map((p) => p.t));
      puntos.forEach((p, i) => {
        expect(p.temperatura_c).toBeCloseTo(esperado[i].temperatura_c!, 9);
        expect(p.co2_ppm).toBeCloseTo(esperado[i].co2_ppm!, 9);
        expect(p.calentador_on).toBeCloseTo(esperado[i].calentador_on!, 9);
        expect(p.hr_objetivo_pct).toBe(90);
        expect(p.atomizador_b_on).toBeNull();
      });
    }
  });

  it("sin agregados todavía, el rango largo se calcula de las filas por minuto", () => {
    sembrar(1, AHORA - 6 * HORA_S, AHORA);
    const puntos = leerHistorico(1, "90d", AHORA, db, "UTC");
    expect(puntos).toHaveLength(2);
    expect(puntos.every((p) => p.temperatura_c !== null)).toBe(true);
  });

  it("con Europe/Madrid, el punto diario de 1 año va de medianoche a medianoche locales", async () => {
    // Medianoche del 20 de noviembre en Madrid: 2026-11-19 23:00 UTC. A un lado, 10 °C; al otro, 30 °C.
    const medianoche = instanteLocal(2026, 11, 20, 0, MADRID);
    expect(medianoche).toBe(Date.UTC(2026, 10, 19, 23) / 1000);
    db.exec("BEGIN");
    for (let t = medianoche - 3 * HORA_S; t < medianoche + 2 * HORA_S; t += 60) {
      insertar(1, t, { temperatura_c: t < medianoche ? 10 : 30, humedad_pct: 90 });
    }
    db.exec("COMMIT");
    await rellenarAgregados({ db, ahora: () => AHORA * 1000, pausa: sinPausa });

    const local = leerHistorico(1, "1a", AHORA, db, MADRID);
    expect(local.map((p) => p.t)).toEqual([instanteLocal(2026, 11, 19, 0, MADRID), medianoche]);
    expect(local.map((p) => p.temperatura_c)).toEqual([10, 30]);

    // En UTC la medianoche cae una hora después: el primer día mezcla las dos temperaturas.
    const utc = leerHistorico(1, "1a", AHORA, db, "UTC");
    expect(utc.map((p) => p.t)).toEqual([Date.UTC(2026, 10, 19) / 1000, Date.UTC(2026, 10, 20) / 1000]);
    expect(utc[0].temperatura_c).toBe((3 * 10 + 30) / 4);
    expect(utc[1].temperatura_c).toBe(30);

    // En 90 días, tramos de 3 h desde la medianoche local.
    const tramos = leerHistorico(1, "90d", AHORA, db, MADRID);
    expect(tramos.map((p) => p.t)).toEqual([instanteLocal(2026, 11, 19, 21, MADRID), medianoche]);
  });

  it("los días de cambio de hora (23 y 25 h) dan un punto cada uno, con todas sus horas", async () => {
    for (const [mes, dia] of [
      [3, 29],
      [10, 25],
    ] as const) {
      const inicio = instanteLocal(2026, mes, dia - 1, 0, MADRID);
      const fin = instanteLocal(2026, mes, dia + 2, 0, MADRID);
      // Una lectura por hora con el número de hora UTC como temperatura, para comprobar la media.
      db.exec("BEGIN");
      for (let t = inicio; t < fin; t += HORA_S) insertar(1, t, { temperatura_c: t / HORA_S, humedad_pct: 90 });
      db.exec("COMMIT");
    }
    await rellenarAgregados({ db, ahora: () => AHORA * 1000, pausa: sinPausa });

    const puntos = leerHistorico(1, "1a", AHORA, db, MADRID);
    const dias = (mes: number, dia: number) => [dia - 1, dia, dia + 1].map((d) => instanteLocal(2026, mes, d, 0, MADRID));
    expect(puntos.map((p) => p.t)).toEqual([...dias(3, 29), ...dias(10, 25)]);
    for (const [mes, dia, horas] of [
      [3, 29, 23],
      [10, 25, 25],
    ] as const) {
      const desde = instanteLocal(2026, mes, dia, 0, MADRID);
      const hasta = instanteLocal(2026, mes, dia + 1, 0, MADRID);
      expect((hasta - desde) / HORA_S).toBe(horas);
      const p = puntos.find((x) => x.t === desde)!;
      // Media de las horas UTC del día local: (primera + última) / 2.
      expect(p.temperatura_c).toBeCloseTo((desde / HORA_S + hasta / HORA_S - 1) / 2, 9);
    }

    // En 90 días el día de cambio sigue partido en 8 tramos desde la medianoche local.
    for (const [mes, dia] of [
      [3, 29],
      [10, 25],
    ] as const) {
      const tramos = leerHistorico(1, "90d", Date.UTC(2026, mes, 15) / 1000, db, MADRID);
      const desde = instanteLocal(2026, mes, dia, 0, MADRID);
      const hasta = instanteLocal(2026, mes, dia + 1, 0, MADRID);
      const delDia = tramos.filter((p) => p.t >= desde && p.t < hasta).map((p) => p.t);
      expect(delDia).toEqual([0, 3, 6, 9, 12, 15, 18, 21].map((h) => instanteLocal(2026, mes, dia, h, MADRID)));
    }
  });

  it("marcas del eje: días 1 y 15 en 90 días, día 1 en un año", () => {
    const zona = "Europe/Madrid";
    const fecha = (t: number) => new Intl.DateTimeFormat("sv-SE", { timeZone: zona }).format(new Date(t * 1000));
    expect(marcasX(AHORA - 90 * DIA, AHORA, zona).map(fecha)).toEqual([
      "2026-09-15",
      "2026-10-01",
      "2026-10-15",
      "2026-11-01",
      "2026-11-15",
      "2026-12-01",
    ]);
    const anio = marcasX(AHORA - 365 * DIA, AHORA, zona).map(fecha);
    expect(anio).toHaveLength(12);
    expect(anio[0]).toBe("2026-01-01");
    expect(anio.at(-1)).toBe("2026-12-01");
  });
});

describe("retención", () => {
  it("con N días borra solo las filas por minuto más antiguas y los rangos largos siguen dando datos", async () => {
    sembrar(1, AHORA - 40 * DIA, AHORA);
    sembrar(2, AHORA - 5 * DIA, AHORA);
    const o = { db, ahora: () => AHORA * 1000, pausa: sinPausa, filasPorTanda: 1000 };
    // Lo que se ve antes de borrar nada.
    const antes90 = leerHistorico(1, "90d", AHORA, db, "UTC");
    const antes1a = leerHistorico(1, "1a", AHORA, db, "UTC");
    const caja2 = contar("lecturas") - 40 * 1440;

    const borradas = await aplicarRetencion(10, o);
    const corte = AHORA - 10 * DIA;
    expect(borradas).toBe(30 * 1440);
    const { min } = db.prepare("SELECT MIN(ts) AS min FROM lecturas WHERE estacion_id = 1").get() as { min: number };
    expect(min).toBe(corte);
    // La caja 2 tiene menos de 10 días: no pierde nada.
    expect((db.prepare("SELECT COUNT(*) AS n FROM lecturas WHERE estacion_id = 2").get() as { n: number }).n).toBe(caja2);
    // Las horas borradas quedan resumidas (las recientes las resume el relleno, no la retención).
    expect(contar("lecturas_hora")).toBe(30 * 24);

    const despues90 = leerHistorico(1, "90d", AHORA, db, "UTC");
    expect(despues90.map((p) => p.t)).toEqual(antes90.map((p) => p.t));
    despues90.forEach((p, i) => expect(p.humedad_pct).toBeCloseTo(antes90[i].humedad_pct!, 9));
    expect(leerHistorico(1, "1a", AHORA, db, "UTC")).toHaveLength(antes1a.length);
    expect(leerHistorico(1, "90d", AHORA, db, "UTC")[0].t).toBeLessThan(corte - 20 * DIA);

    // Una segunda pasada el mismo día no borra más ni rehace los agregados.
    expect(await aplicarRetencion(10, o)).toBe(0);
    expect(contar("lecturas_hora")).toBe(30 * 24);
  }, 30_000); // Siembra 40 días de filas por minuto: con toda la suite en paralelo pasa de los 5 s por defecto.

  it("solo borra horas ya resumidas, aunque el relleno no haya pasado antes", async () => {
    sembrar(1, AHORA - 3 * DIA, AHORA);
    expect(contar("lecturas_hora")).toBe(0);
    await aplicarRetencion(1, { db, ahora: () => AHORA * 1000, pausa: sinPausa, filasPorTanda: 100 });
    expect(contar("lecturas")).toBe(1440);
    expect(contar("lecturas_hora")).toBeGreaterThanOrEqual(48);
  });

  it("sin SETOPS_RETENCION_DIAS no se borra nada", async () => {
    sembrar(1, AHORA - 400 * DIA, AHORA - 395 * DIA);
    sembrar(1, AHORA - DIA, AHORA);
    const n = contar("lecturas");
    const dias = leerRetencion({});
    expect(dias).toBeNull();
    expect(leerRetencion({ SETOPS_RETENCION_DIAS: "  " })).toBeNull();
    const r = await mantenerHistorico(dias, { db, ahora: () => AHORA * 1000, pausa: sinPausa });
    expect(r.borradas).toBe(0);
    expect(r.horas).toBe(6 * 24);
    expect(contar("lecturas")).toBe(n);
  });

  it("lee SETOPS_RETENCION_DIAS y rechaza lo que no es un número de días", () => {
    expect(leerRetencion({ SETOPS_RETENCION_DIAS: "90" })).toBe(90);
    for (const malo of ["0", "-3", "1.5", "treinta"]) {
      expect(() => leerRetencion({ SETOPS_RETENCION_DIAS: malo })).toThrow(/SETOPS_RETENCION_DIAS/);
    }
  });

  it("la exportación avisa si el rango pedido ya no está completo", async () => {
    sembrar(1, AHORA - 20 * DIA, AHORA);
    await aplicarRetencion(10, { db, ahora: () => AHORA * 1000, pausa: sinPausa });
    const corte = AHORA - 10 * DIA;
    expect(rangoRecortado(1, corte - DIA, corte + DIA, db)).toBe(true);
    expect(rangoRecortado(1, corte, AHORA, db)).toBe(false);
    // Una estación que simplemente no tenía datos antes no sale recortada.
    sembrar(2, AHORA - DIA, AHORA);
    expect(rangoRecortado(2, AHORA - 30 * DIA, AHORA, db)).toBe(false);
    // Tampoco si empezó a media hora y esa hora ya está resumida.
    db.prepare("DELETE FROM lecturas WHERE estacion_id = 2").run();
    sembrar(2, AHORA - DIA + 20 * 60, AHORA);
    agregarHoras(2, AHORA - DIA, AHORA, AHORA, db);
    expect(rangoRecortado(2, AHORA - 30 * DIA, AHORA, db)).toBe(false);
    expect(rangoRecortado(2, AHORA - DIA, AHORA, db)).toBe(false);

    const opciones = { db, zona: "Europe/Madrid", ahora_s: AHORA };
    const recortada = respuestaExportacion("1", new URLSearchParams({ desde: "2026-11-10", hasta: "2026-11-30" }), opciones);
    expect(recortada.headers.get("Content-Disposition")).toContain("-incompleto.csv");
    expect(recortada.headers.get("X-Setops-Incompleto")).toContain("2026-11-23T13:00:00+01:00");
    const entera = respuestaExportacion("1", new URLSearchParams({ desde: "2026-11-25", hasta: "2026-12-03" }), opciones);
    expect(entera.headers.get("Content-Disposition")).not.toContain("incompleto");
    expect(entera.headers.get("X-Setops-Incompleto")).toBeNull();
    await recortada.body?.cancel();
    await entera.body?.cancel();
  });
});

describe("caché del histórico", () => {
  it("no recalcula dentro del mismo cubo y sí al pasar al siguiente", () => {
    let llamadas = 0;
    const cache = new CacheHistorico((...args) => {
      llamadas++;
      return leerHistorico(...args);
    });
    sembrar(1, AHORA - HORA_S, AHORA);
    const t0 = AHORA + 5;
    cache.obtener(1, "24h", t0, db);
    cache.obtener(1, "24h", t0 + 5, db);
    cache.obtener(1, "24h", t0 + 50, db);
    expect(llamadas).toBe(1);
    cache.obtener(1, "7d", t0 + 50, db);
    cache.obtener(2, "24h", t0 + 50, db);
    expect(llamadas).toBe(3);
    cache.obtener(1, "24h", t0 + 60, db); // siguiente minuto
    expect(llamadas).toBe(4);
    cache.obtener(1, "7d", t0 + 300, db); // mismo cubo de 10 min
    expect(llamadas).toBe(4);
    cache.olvidar(1);
    cache.obtener(1, "7d", t0 + 300, db);
    expect(llamadas).toBe(5);
  });

  it("distingue la zona y en 1 año caduca en la medianoche local", () => {
    let llamadas = 0;
    const cache = new CacheHistorico((...args) => {
      llamadas++;
      return leerHistorico(...args);
    });
    // 22:30 UTC del 3 de diciembre: en Madrid ya es día 3 a las 23:30.
    const t = Date.UTC(2026, 11, 3, 22, 30) / 1000;
    cache.obtener(1, "1a", t, db, "UTC");
    cache.obtener(1, "1a", t, db, MADRID);
    expect(llamadas).toBe(2);
    cache.obtener(1, "1a", t + 10 * 60, db, MADRID);
    expect(llamadas).toBe(2);
    // 23:00 UTC = medianoche en Madrid: nuevo día local, pero no en UTC.
    cache.obtener(1, "1a", t + 30 * 60, db, MADRID);
    cache.obtener(1, "1a", t + 30 * 60, db, "UTC");
    expect(llamadas).toBe(3);
  });
});
