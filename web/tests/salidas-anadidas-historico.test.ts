// Histórico de las salidas añadidas (capacidad `salidas_extra`, migración 39): su actividad
// por minuto en `actividad_salidas` y su resumen por hora en `actividad_salidas_hora`, y lo
// que la lee: las gráficas, la actividad con agua y energía, las estadísticas, la
// exportación, la retención, el relleno con el historial de la placa y el mantenimiento. Una
// estación sin salidas añadidas tiene que comportarse exactamente igual que antes.

import type { DatabaseSync } from "node:sqlite";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { actividadEstacion, filasActividad, guardarConsumo, leerConsumo } from "@/lib/actividad-datos";
import { consumoVacio } from "@/lib/actividad";
import type { EstadoEstacion, HistorialEstacion } from "@/lib/api-estacion/tipos";
import { abrirBaseDeDatos } from "@/lib/db";
import { guardarEstacion, type Estacion } from "@/lib/estaciones";
import { estadisticasIntervalo } from "@/lib/estadisticas";
import { CABECERA_CSV, cabeceraCsv, respuestaExportacion } from "@/lib/exportar";
import {
  actividadDe,
  agregarHoras,
  anotarMuestra,
  guardarLectura,
  leerHistorico,
  muestrasVacias,
  rehacerHoras,
  salidasGuardadas,
} from "@/lib/historico";
import { horasDeActuador } from "@/lib/mantenimiento";
import { aplicarRetencion } from "@/lib/mantenimiento-historico";
import { funcionesDe, instaladosDe, rellenarConHistorial } from "@/lib/relleno-historial";
import { EstacionSimulada } from "../simulador/estacion-simulada";

const UTC = "UTC";
/** 2026-12-01 00:00 UTC. */
const T0 = Date.UTC(2026, 11, 1) / 1000;
const HORA = 3_600;

let db: DatabaseSync;
let caja: Estacion;
let otra: Estacion;
let sim: EstacionSimulada;

beforeEach(() => {
  db = abrirBaseDeDatos(":memory:");
  sim = new EstacionSimulada({
    nombre: "ampliada",
    semilla: 1,
    salidasExtra: [
      { id: "atomizador_c", funcion: "humedad", pin: 13 },
      { id: "ventilador_c", funcion: "extraccion", pin: 14, conmutador: "mosfet" },
      { id: "luz", funcion: "luz", pin: 16 },
    ],
  });
  caja = guardarEstacion(sim.info(), "127.0.0.1:1", "manual", db).estacion;
  otra = guardarEstacion(new EstacionSimulada({ nombre: "normal", semilla: 2 }).info(), "127.0.0.1:2", "manual", db).estacion;
});

afterEach(() => db.close());

/** Un estado con las salidas añadidas encendidas o apagadas como se pida. */
function estadoCon(extras: Record<string, { encendido: boolean; funcion: string; potencia_pct?: number; instalado?: boolean }>): EstadoEstacion {
  const e = structuredClone(sim.estado());
  for (const id of Object.keys(e.actuadores)) if (!["atomizador_a", "atomizador_b", "ventilador", "calentador"].includes(id)) delete e.actuadores[id];
  for (const [id, x] of Object.entries(extras)) {
    e.actuadores[id] = {
      instalado: x.instalado ?? true,
      encendido: x.encendido,
      motivo: x.encendido ? "bajo_consigna" : "en_consigna",
      encendido_s: 0,
      bloqueo_restante_s: 0,
      funcion: x.funcion,
      ...(x.potencia_pct !== undefined ? { potencia_pct: x.potencia_pct } : {}),
    };
  }
  return e;
}

/** Guarda `minutos` lecturas por minuto desde `desde`, con las añadidas como diga `extras(i)`. */
function minutos(estacionId: number, desde: number, cuantos: number, extras: (i: number) => Parameters<typeof estadoCon>[0]) {
  for (let i = 0; i < cuantos; i++) {
    const m = muestrasVacias();
    const estado = estadoCon(extras(i));
    anotarMuestra(m, estado);
    guardarLectura(estacionId, estado, sim.consignas, desde + i * 60, actividadDe(m), db);
  }
}

const humedadYVentilador = (i: number) => ({
  atomizador_c: { encendido: i % 2 === 0, funcion: "humedad" },
  ventilador_c: { encendido: true, funcion: "extraccion", potencia_pct: 50 },
  luz: { encendido: false, funcion: "luz", instalado: false },
});

describe("muestras y lecturas", () => {
  it("anota las añadidas con su función y su carga; sin añadidas, el minuto es el de siempre", () => {
    const m = muestrasVacias();
    anotarMuestra(m, estadoCon({ atomizador_c: { encendido: true, funcion: "humedad" }, ventilador_c: { encendido: true, funcion: "extraccion", potencia_pct: 60 } }));
    anotarMuestra(m, estadoCon({ atomizador_c: { encendido: false, funcion: "humedad" }, ventilador_c: { encendido: false, funcion: "extraccion", potencia_pct: 0 } }));
    expect(actividadDe(m).extras).toEqual({
      atomizador_c: { funcion: "humedad", fraccion: 0.5, carga: null },
      ventilador_c: { funcion: "extraccion", fraccion: 0.5, carga: 0.3 },
    });

    const sola = muestrasVacias();
    anotarMuestra(sola, estadoCon({}));
    expect(actividadDe(sola)).not.toHaveProperty("extras");
    expect(Object.keys(actividadDe(sola)).sort()).toEqual(["atomizador_a", "atomizador_b", "calentador", "ventilador", "ventilador_carga"]);
  });

  it("guarda una fila por salida añadida instalada y minuto, y su resumen por hora", () => {
    minutos(caja.id, T0, 120, humedadYVentilador);
    minutos(otra.id, T0, 120, () => ({}));
    const filas = db.prepare("SELECT salida, funcion, COUNT(*) AS n, AVG(fraccion) AS f, AVG(carga) AS c FROM actividad_salidas GROUP BY salida ORDER BY salida").all();
    expect(filas).toEqual([
      { salida: "atomizador_c", funcion: "humedad", n: 120, f: 0.5, c: null },
      { salida: "ventilador_c", funcion: "extraccion", n: 120, f: 1, c: 0.5 },
    ]);
    // El mismo ts que su fila de lecturas.
    expect(db.prepare("SELECT COUNT(*) AS n FROM actividad_salidas a JOIN lecturas l ON l.estacion_id = a.estacion_id AND l.ts = a.ts").get()).toEqual({ n: 240 });

    expect(agregarHoras(caja.id, T0, T0 + 2 * HORA, T0 + 3 * HORA, db)).toBe(2);
    agregarHoras(otra.id, T0, T0 + 2 * HORA, T0 + 3 * HORA, db);
    const horas = db.prepare("SELECT estacion_id, hora, salida, funcion, fraccion_media, fraccion_n, carga_media, carga_n FROM actividad_salidas_hora ORDER BY hora, salida").all();
    expect(horas).toEqual([
      { estacion_id: caja.id, hora: T0, salida: "atomizador_c", funcion: "humedad", fraccion_media: 0.5, fraccion_n: 60, carga_media: null, carga_n: 0 },
      { estacion_id: caja.id, hora: T0, salida: "ventilador_c", funcion: "extraccion", fraccion_media: 1, fraccion_n: 60, carga_media: 0.5, carga_n: 60 },
      { estacion_id: caja.id, hora: T0 + HORA, salida: "atomizador_c", funcion: "humedad", fraccion_media: 0.5, fraccion_n: 60, carga_media: null, carga_n: 0 },
      { estacion_id: caja.id, hora: T0 + HORA, salida: "ventilador_c", funcion: "extraccion", fraccion_media: 1, fraccion_n: 60, carga_media: 0.5, carga_n: 60 },
    ]);
    // Rehacer una hora con un minuto más pisa su resumen.
    db.prepare("DELETE FROM actividad_salidas WHERE estacion_id = ? AND ts = ? AND salida = 'atomizador_c'").run(caja.id, T0);
    rehacerHoras(caja.id, [T0], T0 + 3 * HORA, db);
    expect(db.prepare("SELECT fraccion_n FROM actividad_salidas_hora WHERE hora = ? AND salida = 'atomizador_c'").get(T0)).toEqual({ fraccion_n: 60 });
    guardarLectura(caja.id, estadoCon({}), sim.consignas, T0 + 30, actividadDe((() => {
      const m = muestrasVacias();
      anotarMuestra(m, estadoCon({ atomizador_c: { encendido: true, funcion: "humedad" } }));
      return m;
    })()), db);
    rehacerHoras(caja.id, [T0], T0 + 3 * HORA, db);
    expect(db.prepare("SELECT fraccion_n FROM actividad_salidas_hora WHERE hora = ? AND salida = 'atomizador_c'").get(T0)).toEqual({ fraccion_n: 60 });

    expect(salidasGuardadas(caja.id, T0, T0 + 2 * HORA, db)).toEqual([
      { id: "atomizador_c", funcion: "humedad" },
      { id: "ventilador_c", funcion: "extraccion" },
    ]);
    expect(salidasGuardadas(otra.id, T0, T0 + 2 * HORA, db)).toEqual([]);
  });
});

describe("gráficas", () => {
  it("los puntos llevan las añadidas por minuto y por hora; sin añadidas, no llevan nada nuevo", () => {
    minutos(caja.id, T0, 180, humedadYVentilador);
    minutos(otra.id, T0, 180, () => ({}));
    agregarHoras(caja.id, T0, T0 + 2 * HORA, T0 + 3 * HORA, db);
    agregarHoras(otra.id, T0, T0 + 2 * HORA, T0 + 3 * HORA, db);

    const dia = leerHistorico(caja.id, "24h", T0 + 3 * HORA, db, UTC);
    expect(dia).toHaveLength(180);
    expect(dia[0].salidas).toEqual({ atomizador_c: 1, ventilador_c: 1 });
    expect(dia[1].salidas).toEqual({ atomizador_c: 0, ventilador_c: 1 });

    // 90 días: cubos de 3 h; dos horas resumidas y una abierta, todas con las añadidas.
    const largo = leerHistorico(caja.id, "90d", T0 + 3 * HORA, db, UTC);
    expect(largo).toHaveLength(1);
    expect(largo[0].salidas).toEqual({ atomizador_c: 0.5, ventilador_c: 1 });

    for (const rango of ["24h", "90d"] as const) {
      for (const p of leerHistorico(otra.id, rango, T0 + 3 * HORA, db, UTC)) expect(p).not.toHaveProperty("salidas");
    }
  });
});

describe("actividad, agua y energía", () => {
  it("cada salida añadida cuenta con su función: agua la de humedad y energía según la carga la de extracción", () => {
    minutos(caja.id, T0, 120, humedadYVentilador);
    const consumo = consumoVacio();
    consumo.atomizador_c = { potencia_w: 2, caudal_ml_h: 300 };
    consumo.ventilador_c = { potencia_w: 10, caudal_ml_h: null };
    expect(guardarConsumo(caja.id, consumo, db, { atomizador_c: "humedad", ventilador_c: "extraccion" })).toBe(true);
    expect(leerConsumo(caja.id, db)).toMatchObject({ atomizador_c: { potencia_w: 2, caudal_ml_h: 300 }, ventilador_c: { potencia_w: 10, caudal_ml_h: null } });

    const a = actividadEstacion(caja.id, T0, T0 + 2 * HORA, { db, zona: UTC });
    expect(a.salidas).toEqual(["atomizador_a", "atomizador_b", "atomizador_c", "ventilador", "ventilador_c", "calentador"]);
    expect(a.funciones).toMatchObject({ atomizador_c: "humedad", ventilador_c: "extraccion" });
    const c = a.total.salidas.atomizador_c!;
    expect(c.encendido_s).toBe(3_600);
    expect(c.encendidos).toBe(60);
    // 1 h encendido a 300 ml/h y 2 W.
    expect(c.agua_l).toBeCloseTo(0.3);
    expect(c.energia_kwh).toBeCloseTo(0.002);
    // El de extracción gira al 50 %: 2 h a 10 W, la mitad.
    const v = a.total.salidas.ventilador_c!;
    expect(v.encendido_s).toBe(7_200);
    expect(v.carga_s).toBe(3_600);
    expect(v.agua_l).toBeNull();
    expect(v.energia_kwh).toBeCloseTo(0.01);
    expect(a.total.agua_l).toBeCloseTo(0.3);

    // Lo mismo con las horas resumidas, cuando la retención ya ha borrado los minutos.
    agregarHoras(caja.id, T0, T0 + 2 * HORA, T0 + 3 * HORA, db);
    db.prepare("DELETE FROM lecturas").run();
    db.prepare("DELETE FROM actividad_salidas").run();
    const filas = filasActividad(caja.id, T0, T0 + 2 * HORA, db);
    expect(filas.every((f) => !f.minuto)).toBe(true);
    const h = actividadEstacion(caja.id, T0, T0 + 2 * HORA, { db, zona: UTC });
    expect(h.recortado).toBe(true);
    expect(h.total.salidas.atomizador_c!.encendido_s).toBe(3_600);
    expect(h.total.salidas.ventilador_c!.carga_s).toBe(3_600);
    expect(h.total.agua_l).toBeCloseTo(0.3);
  });

  it("una caja sin añadidas: las cuatro de siempre, nada más", () => {
    minutos(otra.id, T0, 60, () => ({}));
    const a = actividadEstacion(otra.id, T0, T0 + HORA, { db, zona: UTC });
    expect(Object.keys(a.total.salidas)).toEqual(["atomizador_a", "atomizador_b", "ventilador", "calentador"]);
    expect(a.salidas.every((s) => ["atomizador_a", "atomizador_b", "ventilador", "calentador"].includes(s))).toBe(true);
    expect(Object.keys(leerConsumo(otra.id, db))).toEqual(["atomizador_a", "atomizador_b", "ventilador", "calentador"]);
  });

  it("el caudal de una añadida que no es de humedad no se guarda", () => {
    const consumo = consumoVacio();
    consumo.luz = { potencia_w: 6, caudal_ml_h: 100 };
    guardarConsumo(caja.id, consumo, db, { luz: "luz" });
    expect(leerConsumo(caja.id, db).luz).toEqual({ potencia_w: 6, caudal_ml_h: null });
  });
});

describe("estadísticas y exportación", () => {
  it("las estadísticas llevan las añadidas con dato detrás de las de siempre", () => {
    minutos(caja.id, T0, 120, humedadYVentilador);
    minutos(otra.id, T0, 120, () => ({}));
    const e = estadisticasIntervalo(caja.id, T0, T0 + 2 * HORA, db);
    expect(Object.keys(e.actuadores)).toEqual(["atomizador_a", "atomizador_b", "ventilador", "calentador", "atomizador_c", "ventilador_c"]);
    expect(e.actuadores.atomizador_c).toEqual({ horas: 1, pct: 50, minutos: 120 });
    expect(Object.keys(estadisticasIntervalo(otra.id, T0, T0 + 2 * HORA, db).actuadores)).toEqual([
      "atomizador_a",
      "atomizador_b",
      "ventilador",
      "calentador",
    ]);
  });

  it("el CSV lleva una columna por añadida detrás; sin añadidas, la cabecera de siempre", async () => {
    minutos(caja.id, T0, 3, humedadYVentilador);
    minutos(otra.id, T0, 3, () => ({}));
    const csv = async (id: number) =>
      (await respuestaExportacion(String(id), new URLSearchParams("desde=2026-12-01&hasta=2026-12-01"), { db, zona: UTC, ahora_s: T0 + HORA }).text())
        .trimEnd()
        .split("\n");
    const lineas = await csv(caja.id);
    expect(lineas[0]).toBe(cabeceraCsv(["atomizador_c", "ventilador_c"]));
    expect(lineas[1].split(",").slice(-2)).toEqual(["1", "1"]);
    expect(lineas[2].split(",").slice(-2)).toEqual(["0", "1"]);
    expect((await csv(otra.id))[0]).toBe(CABECERA_CSV);
  });
});

describe("retención, relleno y mantenimiento", () => {
  it("la retención borra los minutos de las añadidas ya resumidos, no el resumen", async () => {
    const ahora = T0 + 3 * 86_400;
    minutos(caja.id, T0, 120, humedadYVentilador);
    const borradas = await aplicarRetencion(1, { db, ahora: () => ahora * 1000, pausa: async () => {} });
    expect(borradas).toBe(120);
    expect(db.prepare("SELECT COUNT(*) AS n FROM actividad_salidas").get()).toEqual({ n: 0 });
    expect(db.prepare("SELECT COUNT(*) AS n FROM actividad_salidas_hora").get()).toEqual({ n: 4 });
  });

  it("el relleno con el historial de la placa guarda las añadidas con la función del estado", async () => {
    const ahora_s = T0 + 10 * 60;
    const estado = estadoCon({
      atomizador_c: { encendido: false, funcion: "humedad" },
      luz: { encendido: false, funcion: "luz", instalado: false },
    });
    const pagina: HistorialEstacion = {
      uptime_s: 600,
      periodo_s: 60,
      siguiente_s: null,
      muestras: [1, 2, 3].map((k) => ({
        uptime_s: k * 60,
        temperatura_c: 21,
        humedad_pct: 90,
        co2_ppm: 700,
        actuadores: { atomizador_a: 0.5, atomizador_b: 0.5, ventilador: 0, calentador: 0 },
        extras: { atomizador_c: 0.25, luz: 1 },
      })),
    };
    const r = await rellenarConHistorial(caja.id, { historial: async () => pagina }, {
      uptime_s: 600,
      visto_s: ahora_s,
      instalados: instaladosDe(estado.actuadores),
      funciones: funcionesDe(estado.actuadores),
      db,
      ahora: () => ahora_s * 1000,
    });
    expect(r.minutos).toBe(3);
    // La luz no está instalada: no se guarda.
    expect(db.prepare("SELECT salida, funcion, fraccion FROM actividad_salidas ORDER BY ts").all()).toEqual([
      { salida: "atomizador_c", funcion: "humedad", fraccion: 0.25 },
      { salida: "atomizador_c", funcion: "humedad", fraccion: 0.25 },
      { salida: "atomizador_c", funcion: "humedad", fraccion: 0.25 },
    ]);
  });

  it("las horas de atomizador y de ventilador cuentan cualquiera de esa función; sin añadidas, igual que antes", () => {
    // Los de siempre apagados; el tercer atomizador la mitad y el de extracción siempre.
    minutos(caja.id, T0, 120, humedadYVentilador);
    minutos(otra.id, T0, 120, () => ({}));
    expect(horasDeActuador(caja.id, "atomizador", T0, T0 + 2 * HORA, db)).toBeCloseTo(1);
    expect(horasDeActuador(caja.id, "ventilador", T0, T0 + 2 * HORA, db)).toBeCloseTo(2);
    // Con lo resumido por hora, cuando ya no quedan minutos.
    agregarHoras(caja.id, T0, T0 + 2 * HORA, T0 + 3 * HORA, db);
    db.prepare("DELETE FROM lecturas WHERE estacion_id = ? AND ts < ?").run(caja.id, T0 + HORA);
    expect(horasDeActuador(caja.id, "atomizador", T0, T0 + 2 * HORA, db)).toBeCloseTo(1);
    expect(horasDeActuador(caja.id, "ventilador", T0, T0 + 2 * HORA, db)).toBeCloseTo(2);
    // La caja sin añadidas: lo de las cuatro de siempre.
    const esperado = db
      .prepare("SELECT SUM(MAX(COALESCE(atomizador_a_on, 0), COALESCE(atomizador_b_on, 0))) / 60.0 AS h FROM lecturas WHERE estacion_id = ?")
      .get(otra.id) as { h: number };
    expect(horasDeActuador(otra.id, "atomizador", T0, T0 + 2 * HORA, db)).toBeCloseTo(esperado.h);
  });
});
