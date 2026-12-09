// Estadísticas del clima de un intervalo y de las fases de un cultivo: tiempo en
// consigna, medias, VPD, cobertura, horas de actuador, incidencias, el tramo que la
// retención ya ha borrado, las fases, la caché y la tabla de la página del cultivo.

import type { DatabaseSync } from "node:sqlite";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { TablaClima } from "@/app/componentes/clima-cultivo";
import { duracion } from "@/lib/duracion";
import { anotar, crearCultivo, listarAnotaciones } from "@/lib/cultivos";
import { abrirBaseDeDatos } from "@/lib/db";
import {
  CacheClima,
  FASE_INICIAL,
  climaCultivo,
  estadisticasIntervalo,
  fasesCultivo,
  type ClimaCultivo,
} from "@/lib/estadisticas";
import { anotarEvento } from "@/lib/eventos";
import { aplicarRetencion } from "@/lib/mantenimiento-historico";
import { vpd_kPa } from "@/lib/psicrometria";

// 2026-12-03 12:00 UTC, en punto.
const AHORA = Date.UTC(2026, 11, 3, 12, 0, 0) / 1000;
const HORA = 3600;
const DIA = 86_400;
const sinPausa = () => Promise.resolve();
const CONSIGNAS = { hr_objetivo_pct: 90, hr_banda_pct: 5, co2_maximo_ppm: 800, t_objetivo_c: 21, t_banda_c: 1.5 };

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

/** Una lectura por minuto en `[desde, hasta)`; `fila(i)` da los valores del minuto i. */
function sembrar(estacion: number, desde: number, hasta: number, fila: (i: number) => Fila) {
  db.exec("BEGIN");
  for (let t = desde, i = 0; t < hasta; t += 60, i++) insertar(estacion, t, fila(i));
  db.exec("COMMIT");
}

describe("estadisticasIntervalo", () => {
  it("mitad dentro y mitad fuera de banda da un 50 % de tiempo en consigna", () => {
    const desde = AHORA - 2 * HORA;
    // Minutos pares: todo en consigna. Impares: humedad baja, temperatura alta y CO₂ pasado.
    sembrar(1, desde, AHORA, (i) => ({
      ...CONSIGNAS,
      humedad_pct: i % 2 === 0 ? 90 : 80,
      temperatura_c: i % 2 === 0 ? 21 : 24,
      co2_ppm: i % 2 === 0 ? 600 : 1000,
    }));
    const e = estadisticasIntervalo(1, desde, AHORA, db);
    expect(e.recortado).toBe(false);
    expect(e.minutos_totales).toBe(120);
    expect(e.minutos_con_dato).toBe(120);
    expect(e.cobertura_pct).toBe(100);
    for (const v of ["humedad", "temperatura", "co2"] as const) {
      expect(e[v].minutos_evaluados).toBe(120);
      expect(e[v].en_consigna_pct).toBe(50);
    }
    expect(e.humedad).toMatchObject({ media: 85, minimo: 80, maximo: 90, minutos: 120 });
    expect(e.temperatura).toMatchObject({ media: 22.5, minimo: 21, maximo: 24 });
    expect(e.co2).toMatchObject({ media: 800, minimo: 600, maximo: 1000 });
    // El VPD medio es la media de los VPD de cada minuto, no el VPD de las medias.
    expect(e.vpd_medio_kPa).toBeCloseTo((vpd_kPa(21, 90)! + vpd_kPa(24, 80)!) / 2, 6);
  });

  it("los bordes de la banda y el máximo de CO₂ cuentan como en consigna", () => {
    insertar(1, AHORA - 180, { ...CONSIGNAS, humedad_pct: 85, temperatura_c: 22.5, co2_ppm: 800 });
    insertar(1, AHORA - 120, { ...CONSIGNAS, humedad_pct: 95, temperatura_c: 19.5, co2_ppm: 799 });
    insertar(1, AHORA - 60, { ...CONSIGNAS, humedad_pct: 84.9, temperatura_c: 22.6, co2_ppm: 801 });
    const e = estadisticasIntervalo(1, AHORA - 180, AHORA, db);
    expect(e.humedad.en_consigna_pct).toBeCloseTo(200 / 3, 6);
    expect(e.temperatura.en_consigna_pct).toBeCloseTo(200 / 3, 6);
    expect(e.co2.en_consigna_pct).toBeCloseTo(200 / 3, 6);
  });

  it("las horas de actuador son la suma de las fracciones por minuto", () => {
    const desde = AHORA - 4 * HORA;
    const fracciones: number[] = [];
    sembrar(1, desde, AHORA, (i) => {
      const f = (i % 5) / 4; // 0, 0,25, 0,5, 0,75, 1
      fracciones.push(f);
      return { ...CONSIGNAS, humedad_pct: 90, atomizador_a_on: f, ventilador_on: i < 60 ? 1 : 0, calentador_on: null };
    });
    const e = estadisticasIntervalo(1, desde, AHORA, db);
    const suma = fracciones.reduce((a, b) => a + b, 0);
    expect(e.actuadores.atomizador_a.horas).toBeCloseTo(suma / 60, 9);
    expect(e.actuadores.atomizador_a.pct).toBeCloseTo((suma / 240) * 100, 9);
    expect(e.actuadores.atomizador_a.minutos).toBe(240);
    expect(e.actuadores.ventilador.horas).toBeCloseTo(1, 9);
    expect(e.actuadores.ventilador.pct).toBeCloseTo(25, 9);
    // Sin instalar (columna vacía): sin dato, no cero horas.
    expect(e.actuadores.calentador).toEqual({ horas: null, pct: null, minutos: 0 });
    expect(e.actuadores.atomizador_b).toEqual({ horas: null, pct: null, minutos: 0 });
  });

  it("la cobertura cuenta los minutos con lectura; los sensores caídos y la falta de consigna no se evalúan", () => {
    const desde = AHORA - 2 * HORA;
    // Solo la primera hora tiene lecturas; en su segunda mitad el sensor de humedad está caído.
    sembrar(1, desde, desde + HORA, (i) => ({
      ...CONSIGNAS,
      humedad_pct: i < 30 ? 91 : null,
      temperatura_c: 21,
      // Los 10 primeros minutos no llevan consigna de CO₂ guardada.
      co2_ppm: 700,
      co2_maximo_ppm: i < 10 ? null : 800,
    }));
    const e = estadisticasIntervalo(1, desde, AHORA, db);
    expect(e.minutos_con_dato).toBe(60);
    expect(e.cobertura_pct).toBe(50);
    expect(e.humedad).toMatchObject({ minutos: 30, minutos_evaluados: 30, en_consigna_pct: 100, media: 91 });
    expect(e.co2).toMatchObject({ minutos: 60, minutos_evaluados: 50, en_consigna_pct: 100 });
    // El VPD solo sale de los minutos con temperatura y humedad.
    expect(e.vpd_medio_kPa).toBeCloseTo(vpd_kPa(21, 91)!, 6);
  });

  it("el intervalo es [desde, hasta) y no mezcla estaciones", () => {
    insertar(1, AHORA - 120, { humedad_pct: 80 });
    insertar(1, AHORA - 60, { humedad_pct: 90 });
    insertar(1, AHORA, { humedad_pct: 50 });
    insertar(2, AHORA - 60, { humedad_pct: 10 });
    const e = estadisticasIntervalo(1, AHORA - 120, AHORA, db);
    expect(e.humedad).toMatchObject({ media: 85, minimo: 80, maximo: 90, minutos: 2 });
  });

  it("sin lecturas no falla: todo sin dato", () => {
    const e = estadisticasIntervalo(1, AHORA - HORA, AHORA, db);
    expect(e.minutos_con_dato).toBe(0);
    expect(e.cobertura_pct).toBe(0);
    expect(e.recortado).toBe(false);
    expect(e.humedad).toEqual({ media: null, minimo: null, maximo: null, minutos: 0, minutos_evaluados: 0, en_consigna_pct: null });
    expect(e.vpd_medio_kPa).toBeNull();
    expect(e.actuadores.ventilador.horas).toBeNull();
    // Un intervalo vacío o al revés tampoco.
    expect(estadisticasIntervalo(1, AHORA, AHORA - HORA, db).cobertura_pct).toBeNull();
  });

  it("cuenta desconexiones, reinicios y fallos de sensor del intervalo", () => {
    const ev = (tipo: string, ts: number, estacion = 1) =>
      anotarEvento(estacion, { tipo, gravedad: "aviso", mensaje: tipo }, ts, db);
    ev("desconexion", AHORA - 300);
    ev("desconexion", AHORA - 200);
    ev("reconexion", AHORA - 100);
    ev("reinicio", AHORA - 250);
    ev("fallo_sensor_inicio", AHORA - 50);
    ev("fallo_sensor_fin", AHORA - 40);
    ev("consignas", AHORA - 30);
    ev("desconexion", AHORA - 4000); // antes
    ev("reinicio", AHORA); // justo en el final: fuera
    ev("desconexion", AHORA - 100, 2); // otra estación
    const e = estadisticasIntervalo(1, AHORA - HORA, AHORA, db);
    expect(e).toMatchObject({ desconexiones: 2, reinicios: 1, fallos_sensor: 1 });
    expect(estadisticasIntervalo(2, AHORA - HORA, AHORA, db)).toMatchObject({ desconexiones: 1, reinicios: 0, fallos_sensor: 0 });
  });

  it("con retención en parte del intervalo salen las medias y el tiempo en consigna queda no disponible", async () => {
    const desde = AHORA - 10 * DIA;
    sembrar(1, desde, AHORA, (i) => ({
      ...CONSIGNAS,
      humedad_pct: 85 + (i % 11),
      temperatura_c: 20 + (i % 7) * 0.3,
      co2_ppm: i % 13 === 0 ? null : 600 + (i % 50) * 4,
      ventilador_on: i % 3 === 0 ? 1 : 0,
      atomizador_a_on: (i % 4) / 4,
    }));
    const antes = estadisticasIntervalo(1, desde, AHORA, db);
    expect(antes.recortado).toBe(false);
    expect(antes.humedad.en_consigna_pct).not.toBeNull();

    const borradas = await aplicarRetencion(3, { db, ahora: () => AHORA * 1000, pausa: sinPausa });
    expect(borradas).toBe(7 * 24 * 60);

    const e = estadisticasIntervalo(1, desde, AHORA, db);
    expect(e.recortado).toBe(true);
    for (const v of ["humedad", "temperatura", "co2"] as const) {
      expect(e[v].en_consigna_pct).toBeNull();
      // Medias, extremos y minutos: lo mismo que con todas las filas por minuto.
      expect(e[v].media).toBeCloseTo(antes[v].media!, 9);
      expect(e[v].minimo).toBe(antes[v].minimo);
      expect(e[v].maximo).toBe(antes[v].maximo);
      expect(e[v].minutos).toBe(antes[v].minutos);
    }
    expect(e.minutos_con_dato).toBe(antes.minutos_con_dato);
    expect(e.cobertura_pct).toBe(100);
    expect(e.actuadores.ventilador.horas).toBeCloseTo(antes.actuadores.ventilador.horas!, 9);
    expect(e.actuadores.atomizador_a.pct).toBeCloseTo(antes.actuadores.atomizador_a.pct!, 9);
    // El VPD del tramo resumido es una aproximación (media de T y HR de cada hora).
    expect(e.vpd_medio_kPa).toBeCloseTo(antes.vpd_medio_kPa!, 2);

    // Un tramo que cae entero en lo borrado: también sale, de los resúmenes por hora.
    const viejo = estadisticasIntervalo(1, desde, desde + 2 * DIA, db);
    expect(viejo.recortado).toBe(true);
    expect(viejo.humedad.minutos).toBe(2 * 24 * 60);
    expect(viejo.humedad.media).not.toBeNull();
    expect(viejo.humedad.en_consigna_pct).toBeNull();

    // Un tramo posterior al corte no está recortado y sí da el tiempo en consigna.
    const reciente = estadisticasIntervalo(1, AHORA - 2 * DIA, AHORA, db);
    expect(reciente.recortado).toBe(false);
    expect(reciente.humedad.en_consigna_pct).not.toBeNull();
  });

  it("dos tramos contiguos sobre lo borrado no cuentan dos veces la hora del borde", async () => {
    const desde = AHORA - 10 * DIA;
    sembrar(1, desde, AHORA, () => ({ ...CONSIGNAS, humedad_pct: 90, ventilador_on: 1 }));
    await aplicarRetencion(3, { db, ahora: () => AHORA * 1000, pausa: sinPausa });
    const borde = desde + 2 * DIA + 1800; // a mitad de una hora ya borrada
    const a = estadisticasIntervalo(1, desde, borde, db);
    const b = estadisticasIntervalo(1, borde, AHORA, db);
    const total = estadisticasIntervalo(1, desde, AHORA, db);
    expect(a.minutos_con_dato + b.minutos_con_dato).toBe(total.minutos_con_dato);
    expect(a.actuadores.ventilador.horas! + b.actuadores.ventilador.horas!).toBeCloseTo(total.actuadores.ventilador.horas!, 9);
  });
});

describe("fasesCultivo", () => {
  const INICIO = AHORA - 20 * DIA;
  const fase = (id: number, ts: number, texto: string) => ({ id, ts, tipo: "fase" as const, texto });

  it("sin anotaciones de fase hay una sola, «Inicio», hasta ahora o hasta el cierre", () => {
    expect(fasesCultivo({ inicio: INICIO, fin: null }, [], AHORA)).toEqual([
      { nombre: FASE_INICIAL, desde_s: INICIO, hasta_s: AHORA },
    ]);
    expect(fasesCultivo({ inicio: INICIO, fin: INICIO + 5 * DIA }, [], AHORA)).toEqual([
      { nombre: "Inicio", desde_s: INICIO, hasta_s: INICIO + 5 * DIA },
    ]);
  });

  it("dos anotaciones de fase dan tres fases, en orden aunque el diario venga del revés", () => {
    const anotaciones = [
      fase(2, INICIO + 14 * DIA, "Fructificación"),
      { id: 3, ts: INICIO + 10 * DIA, tipo: "cosecha" as const, texto: "" },
      { id: 4, ts: INICIO + 3 * DIA, tipo: "nota" as const, texto: "todo bien" },
      fase(1, INICIO + 7 * DIA, "Primordios"),
    ];
    expect(fasesCultivo({ inicio: INICIO, fin: null }, anotaciones, AHORA)).toEqual([
      { nombre: "Inicio", desde_s: INICIO, hasta_s: INICIO + 7 * DIA },
      { nombre: "Primordios", desde_s: INICIO + 7 * DIA, hasta_s: INICIO + 14 * DIA },
      { nombre: "Fructificación", desde_s: INICIO + 14 * DIA, hasta_s: AHORA },
    ]);
  });

  it("una fase anotada en el inicio (o antes) da nombre a la primera; las posteriores al cierre no cuentan", () => {
    const fin = INICIO + 10 * DIA;
    const fases = fasesCultivo(
      { inicio: INICIO, fin },
      [fase(1, INICIO - 100, "Incubación"), fase(2, INICIO + 5 * DIA, "Fructificación"), fase(3, fin + 60, "Tarde")],
      AHORA,
    );
    expect(fases).toEqual([
      { nombre: "Incubación", desde_s: INICIO, hasta_s: INICIO + 5 * DIA },
      { nombre: "Fructificación", desde_s: INICIO + 5 * DIA, hasta_s: fin },
    ]);
  });

  it("las fases del planificador se nombran por su fase y el resto va a su nota", () => {
    const [, f] = fasesCultivo(
      { inicio: INICIO, fin: null },
      [fase(1, INICIO + DIA, "Fructificación: Fructificación de gírgola (Pleurotus) (programado, sin cambiar las consignas: en la caja manda «B»)")],
      AHORA,
    );
    expect(f.nombre).toBe("Fructificación");
    expect(f.nota).toContain("sin cambiar las consignas");
  });

  it("un cultivo que aún no ha empezado no tiene fases", () => {
    expect(fasesCultivo({ inicio: AHORA + DIA, fin: null }, [], AHORA)).toEqual([]);
  });
});

describe("climaCultivo", () => {
  const INICIO = AHORA - 3 * DIA;

  function cultivoConDosFases() {
    const cultivo = crearCultivo(1, { nombre: "Lote 7", inicio: INICIO }, db);
    anotar(cultivo.id, { tipo: "fase", texto: "Primordios", ts: INICIO + DIA }, db);
    anotar(cultivo.id, { tipo: "fase", texto: "Fructificación", ts: INICIO + 2 * DIA }, db);
    anotar(cultivo.id, { tipo: "nota", texto: "sin novedad", ts: INICIO + 2 * DIA + 60 }, db);
    // Día 1 a 80 % (fuera de banda), día 2 a 90 %, día 3 a 92 %.
    sembrar(1, INICIO, AHORA, (i) => ({
      ...CONSIGNAS,
      humedad_pct: i < 1440 ? 80 : i < 2880 ? 90 : 92,
      temperatura_c: 21,
      co2_ppm: 700,
      ventilador_on: i < 1440 ? 0 : 0.5,
    }));
    return cultivo;
  }

  it("un cultivo con dos anotaciones de fase da tres filas de fase más el total", () => {
    const cultivo = cultivoConDosFases();
    const clima = climaCultivo(cultivo, listarAnotaciones(cultivo.id, db), AHORA, db);
    expect(clima.fases.map((f) => f.fase.nombre)).toEqual(["Inicio", "Primordios", "Fructificación"]);
    expect(clima.fases.map((f) => f.estadisticas.humedad.media)).toEqual([80, 90, 92]);
    expect(clima.fases.map((f) => f.estadisticas.humedad.en_consigna_pct)).toEqual([0, 100, 100]);
    expect(clima.total).not.toBeNull();
    expect(clima.total!.desde_s).toBe(INICIO);
    expect(clima.total!.hasta_s).toBe(AHORA);
    expect(clima.total!.humedad.en_consigna_pct).toBeCloseTo(200 / 3, 6);
    expect(clima.total!.minutos_con_dato).toBe(3 * 1440);
    expect(clima.total!.actuadores.ventilador.horas).toBeCloseTo(24, 9);
    // Las fases suman el total.
    expect(clima.fases.reduce((n, f) => n + f.estadisticas.minutos_con_dato, 0)).toBe(clima.total!.minutos_con_dato);
  });

  it("la tabla tiene una fila por fase y la del total, con cabeceras con scope", () => {
    const cultivo = cultivoConDosFases();
    const clima = climaCultivo(cultivo, listarAnotaciones(cultivo.id, db), AHORA, db);
    const fechaHora = new Intl.DateTimeFormat("es-ES", { timeZone: "UTC", dateStyle: "short", timeStyle: "short" });
    const html = renderToStaticMarkup(createElement(TablaClima, { clima, nombre: cultivo.nombre, fechaHora }));
    expect(html).toMatch(/tabindex="0" role="region" aria-label="Tabla del clima de /);
    expect(html).toContain("<caption>");
    expect(html.match(/<tr data-fase=/g)).toHaveLength(4);
    expect(html.match(/<th scope="row">/g)).toHaveLength(4);
    expect(html).toContain('<tr data-fase="total"><th scope="row">Total</th>');
    // Todas las cabeceras llevan scope y cada fila tiene tantas celdas como columnas.
    expect(html.match(/<th(?![^>]*scope=)[ >]/g)).toBeNull();
    const columnas = html.match(/<th scope="col">/g)!.length;
    for (const fila of html.match(/<tr data-fase=.*?<\/tr>/g)!) {
      expect(fila.match(/<td>/g)!.length + 1).toBe(columnas);
    }
    // Solo salen los actuadores con datos.
    expect(html).toContain("Ventilador");
    expect(html).not.toContain("Calentador");
    expect(html).toContain("24,0 h");
    expect(html).not.toContain("no disponible");
    expect(html).not.toContain("NaN");
  });

  it("con retención la tabla dice «no disponible» y lo explica", async () => {
    const inicio = AHORA - 10 * DIA;
    const cultivo = crearCultivo(1, { nombre: "Lote largo", inicio }, db);
    anotar(cultivo.id, { tipo: "fase", texto: "Fructificación", ts: AHORA - DIA }, db);
    sembrar(1, inicio, AHORA, () => ({ ...CONSIGNAS, humedad_pct: 90, temperatura_c: 21, co2_ppm: 700 }));
    await aplicarRetencion(3, { db, ahora: () => AHORA * 1000, pausa: sinPausa });
    const clima = climaCultivo(cultivo, listarAnotaciones(cultivo.id, db), AHORA, db);
    expect(clima.fases.map((f) => f.estadisticas.recortado)).toEqual([true, false]);
    expect(clima.fases[1].estadisticas.humedad.en_consigna_pct).toBe(100);
    expect(clima.total!.recortado).toBe(true);
    expect(clima.total!.humedad.media).toBeCloseTo(90, 9);
    const fechaHora = new Intl.DateTimeFormat("es-ES", { timeZone: "UTC", dateStyle: "short", timeStyle: "short" });
    const html = renderToStaticMarkup(createElement(TablaClima, { clima, nombre: cultivo.nombre, fechaHora }));
    // Tres columnas «en consigna» en la fase recortada y en el total; la fase reciente sí lo da.
    expect(html.match(/no disponible<\/span>/g)).toHaveLength(6);
    expect(html).toContain("retención del histórico");
  });

  it("sin lecturas o sin empezar, un mensaje en vez de la tabla", () => {
    const fechaHora = new Intl.DateTimeFormat("es-ES", { timeZone: "UTC" });
    const sinDatos = crearCultivo(1, { nombre: "Vacío", inicio: INICIO }, db);
    const a = renderToStaticMarkup(
      createElement(TablaClima, { clima: climaCultivo(sinDatos, [], AHORA, db), nombre: "Vacío", fechaHora }),
    );
    expect(a).toContain("No hay lecturas guardadas");
    expect(a).not.toContain("<table");
    const futuro = crearCultivo(2, { nombre: "Futuro", inicio: AHORA + DIA }, db);
    const clima = climaCultivo(futuro, [], AHORA, db);
    expect(clima).toEqual({ fases: [], total: null });
    expect(renderToStaticMarkup(createElement(TablaClima, { clima, nombre: "Futuro", fechaHora }))).toContain(
      "todavía no ha empezado",
    );
  });

  it("la duración de cada fase usa la misma función que el resto de la web", () => {
    expect(duracion(1800)).toBe("30 min");
    expect(duracion(30 * HORA)).toBe("30 h");
    expect(duracion(12.5 * DIA)).toBe("12 d 12 h");
  });
});

describe("CacheClima", () => {
  const cultivo = { id: 7, estacion_id: 1, inicio: AHORA - DIA, fin: null };
  const vacio: ClimaCultivo = { fases: [], total: null };

  it("calcula una vez por cultivo y minuto, con el instante redondeado al minuto", () => {
    const calcular = vi.fn<typeof climaCultivo>(() => vacio);
    const cache = new CacheClima(calcular);
    cache.obtener(cultivo, [], AHORA + 5);
    cache.obtener(cultivo, [], AHORA + 55);
    expect(calcular).toHaveBeenCalledTimes(1);
    expect(calcular.mock.calls[0][2]).toBe(AHORA);
    cache.obtener(cultivo, [], AHORA + 61);
    expect(calcular).toHaveBeenCalledTimes(2);
    cache.obtener({ ...cultivo, id: 8 }, [], AHORA + 62);
    expect(calcular).toHaveBeenCalledTimes(3);
  });

  it("una fase nueva, un cierre o cambiar el inicio recalculan sin esperar al minuto siguiente", () => {
    const calcular = vi.fn<typeof climaCultivo>(() => vacio);
    const cache = new CacheClima(calcular);
    cache.obtener(cultivo, [], AHORA);
    cache.obtener(cultivo, [{ id: 1, ts: AHORA - HORA, tipo: "fase", texto: "Fructificación" }], AHORA + 1);
    expect(calcular).toHaveBeenCalledTimes(2);
    // Una nota no cambia las fases: sigue valiendo lo guardado.
    const anotaciones = [
      { id: 1, ts: AHORA - HORA, tipo: "fase" as const, texto: "Fructificación" },
      { id: 2, ts: AHORA - 60, tipo: "nota" as const, texto: "hola" },
    ];
    cache.obtener(cultivo, anotaciones, AHORA + 2);
    expect(calcular).toHaveBeenCalledTimes(2);
    cache.obtener({ ...cultivo, fin: AHORA - 600 }, anotaciones, AHORA + 3);
    expect(calcular).toHaveBeenCalledTimes(3);
    cache.obtener({ ...cultivo, inicio: AHORA - 2 * DIA, fin: AHORA - 600 }, anotaciones, AHORA + 4);
    expect(calcular).toHaveBeenCalledTimes(4);
    cache.olvidar(cultivo.id);
    cache.obtener({ ...cultivo, inicio: AHORA - 2 * DIA, fin: AHORA - 600 }, anotaciones, AHORA + 5);
    expect(calcular).toHaveBeenCalledTimes(5);
  });
});
