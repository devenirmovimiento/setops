import type { DatabaseSync } from "node:sqlite";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { abrirBaseDeDatos } from "@/lib/db";
import { guardarEstacion, type Estacion } from "@/lib/estaciones";
import { escalaY, marcasX, tramos } from "@/lib/grafica";
import { leerHistorico } from "@/lib/historico";
import { partesLocales } from "@/lib/zona-horaria";
import { Recolector, UMBRAL_DESCONEXION_MS, avisosDe, conexionDe, type EstadoVivo } from "@/lib/recolector";
import { arrancarSimulador, type SimuladorEnMarcha } from "../simulador/estacion-simulada";

let sim: SimuladorEnMarcha;
let db: DatabaseSync;
let reloj: number;
let recolector: Recolector;
let estacion: Estacion;

const INICIO = Date.UTC(2026, 11, 1, 10, 0, 0);

beforeEach(async () => {
  sim = await arrancarSimulador({ nombre: "caja1", host: "127.0.0.1", reloj: false });
  // Sin historial en la placa: el relleno de huecos tiene sus tests (relleno-historial.test.ts).
  sim.estacion.conHistorial = false;
  db = abrirBaseDeDatos(":memory:");
  estacion = guardarEstacion(sim.estacion.info(), `127.0.0.1:${sim.puerto}`, "manual", db).estacion;
  reloj = INICIO;
  recolector = new Recolector({ db, ahora: () => reloj, cliente: { timeoutMs: 1000 } });
});
afterEach(async () => {
  await sim.parar();
  db.close();
});

const filas = () => (db.prepare("SELECT * FROM lecturas ORDER BY ts").all() as Record<string, unknown>[]);

describe("recolector", () => {
  it("guarda una lectura por minuto con las consignas en uso", async () => {
    // 10 sondeos cada 10 s: minutos 0 y 1 → dos lecturas.
    for (let i = 0; i < 10; i++) {
      await recolector.vuelta();
      sim.estacion.paso(10);
      reloj += 10_000;
    }
    const guardadas = filas();
    expect(guardadas).toHaveLength(2);
    expect(guardadas[0]).toMatchObject({
      estacion_id: estacion.id,
      ts: INICIO / 1000,
      hr_objetivo_pct: 90,
      hr_banda_pct: 5,
      co2_maximo_ppm: 800,
      t_objetivo_c: 21,
      t_banda_c: 1.5,
      fallos: 0,
    });
    expect(typeof guardadas[0].humedad_pct).toBe("number");
    expect(typeof guardadas[0].co2_ppm).toBe("number");
    expect(conexionDe(recolector.vivo(estacion.id), reloj)).toBe("conectada");
  });

  it("al cerrar cada hora la resume en lecturas_hora", async () => {
    // Lecturas a las 10:58 y 10:59; la de las 11:00 cierra la hora de las 10.
    reloj = INICIO + 3600_000 - 120_000;
    for (let i = 0; i < 3; i++) {
      await recolector.vuelta();
      sim.estacion.paso(60);
      reloj += 60_000;
    }
    expect(filas()).toHaveLength(3);
    const horas = db.prepare("SELECT * FROM lecturas_hora").all() as Record<string, unknown>[];
    expect(horas).toHaveLength(1);
    expect(horas[0]).toMatchObject({ estacion_id: estacion.id, hora: INICIO / 1000, minutos: 2, hr_objetivo_pct_media: 90 });
    expect(typeof horas[0].humedad_pct_media).toBe("number");
  });

  it("guarda la fracción del minuto encendido de cada actuador y los datos secundarios", async () => {
    // El calentador se fuerza encendido en 3 de los 6 sondeos del segundo minuto.
    const estadoReal = sim.estacion.estado.bind(sim.estacion);
    let calentador = false;
    sim.estacion.estado = () => {
      const e = estadoReal();
      e.actuadores.calentador = { ...e.actuadores.calentador, instalado: true, encendido: calentador };
      e.actuadores.atomizador_b = { ...e.actuadores.atomizador_b, instalado: false, encendido: false };
      return e;
    };
    await recolector.vuelta(); // t = 0: primera lectura, con una sola muestra.
    for (const encendido of [true, false, true, false, true, false]) {
      sim.estacion.paso(10);
      reloj += 10_000;
      calentador = encendido;
      await recolector.vuelta(); // t = 10…60: la de t = 60 guarda.
    }
    const guardadas = filas();
    expect(guardadas).toHaveLength(2);
    expect(guardadas[0].calentador_on).toBe(0);
    expect(guardadas[1]).toMatchObject({ ts: INICIO / 1000 + 60, calentador_on: 0.5, atomizador_b_on: null });
    for (const c of ["atomizador_a_on", "ventilador_on"]) {
      expect(guardadas[1][c]).toBeGreaterThanOrEqual(0);
      expect(guardadas[1][c]).toBeLessThanOrEqual(1);
    }
    const estado = recolector.vivo(estacion.id)!.estado!;
    expect(guardadas[1]).toMatchObject({
      scd40_temperatura_c: estado.sensores.scd40.temperatura_c,
      scd40_humedad_pct: estado.sensores.scd40.humedad_pct,
      wifi_rssi_dbm: estado.wifi_rssi_dbm,
      uptime_s: Math.floor(estado.uptime_s),
    });
    expect(typeof guardadas[1].scd40_temperatura_c).toBe("number");
    expect(typeof guardadas[1].uptime_s).toBe("number");
    // El minuto siguiente empieza de cero: no arrastra las muestras ya guardadas.
    calentador = true;
    for (let i = 0; i < 6; i++) {
      sim.estacion.paso(10);
      reloj += 10_000;
      await recolector.vuelta();
    }
    expect(filas()[2].calentador_on).toBe(1);
  });

  it("no repite el minuto tras reiniciar la web", async () => {
    await recolector.vuelta();
    const otro = new Recolector({ db, ahora: () => reloj + 20_000 });
    await otro.vuelta();
    expect(filas()).toHaveLength(1);
  });

  it("da la estación por desconectada si deja de responder, en menos de un minuto", async () => {
    await recolector.vuelta();
    await sim.parar();
    let desconectadaA: number | null = null;
    for (let t = 0; t <= 60_000; t += 10_000) {
      reloj = INICIO + t;
      if (t > 0) await recolector.vuelta();
      if (conexionDe(recolector.vivo(estacion.id), reloj) === "desconectada") {
        desconectadaA = t;
        break;
      }
    }
    expect(desconectadaA).not.toBeNull();
    expect(desconectadaA!).toBeLessThanOrEqual(UMBRAL_DESCONEXION_MS + 10_000);
    const avisos = avisosDe(recolector.vivo(estacion.id), reloj);
    expect(avisos[0]).toMatchObject({ tipo: "desconectada" });
    expect(avisos[0].mensaje).toMatch(/No responde desde hace/);
    // Se conserva el último estado conocido, pero no se guardan lecturas mientras está caída.
    expect(recolector.vivo(estacion.id)?.estado).not.toBeNull();
    expect(filas()).toHaveLength(1);
  });

  it("un fallo suelto no la da por desconectada", async () => {
    await recolector.vuelta();
    const vivo = { ...recolector.vivo(estacion.id)!, error: "tiempo agotado", ultimoIntento: reloj + 10_000 };
    expect(conexionDe(vivo, reloj + 10_000)).toBe("conectada");
  });

  it("avisa de un sensor que falla", async () => {
    sim.estacion.fallar("sht45", true);
    sim.estacion.paso(1);
    await recolector.vuelta();
    const avisos = avisosDe(recolector.vivo(estacion.id), reloj);
    expect(avisos).toHaveLength(1);
    expect(avisos[0]).toMatchObject({ tipo: "fallo_sensor" });
    expect(avisos[0].mensaje).toMatch(/^SHT45: /);
    expect(filas()[0]).toMatchObject({ humedad_pct: null, temperatura_c: null, fallos: 1 });
  });

  it("instantanea sondea al momento una estación recién dada de alta", async () => {
    const { conexion, vivo } = await recolector.instantanea(estacion);
    expect(conexion).toBe("conectada");
    expect(vivo.estado?.nombre).toBe("caja1");
  });

  it("sin sondeos todavía, la conexión está pendiente y no hay avisos", () => {
    expect(conexionDe(undefined)).toBe("comprobando");
    const vivo: EstadoVivo = {
      estacionId: 1,
      estado: null,
      consignas: null,
      ultimaRespuesta: null,
      consignasLeidas: null,
      ultimoIntento: null,
      error: null,
    };
    expect(avisosDe(vivo)).toEqual([]);
  });

  it("al quitar una estación se borra su histórico", async () => {
    await recolector.vuelta();
    db.prepare("DELETE FROM estaciones WHERE id = ?").run(estacion.id);
    expect(filas()).toHaveLength(0);
  });
});

describe("histórico", () => {
  function sembrar(segundos: number, cada: number) {
    const insertar = db.prepare(
      "INSERT INTO lecturas (estacion_id, ts, humedad_pct, co2_ppm, temperatura_c, hr_objetivo_pct, hr_banda_pct) VALUES (?, ?, ?, ?, ?, 90, 5)",
    );
    const fin = INICIO / 1000;
    for (let t = fin - segundos + cada; t <= fin; t += cada) insertar.run(estacion.id, t, 90, 700, 21);
  }

  it("24 h: un punto por minuto y nada fuera del rango", () => {
    sembrar(2 * 86_400, 60);
    const puntos = leerHistorico(estacion.id, "24h", INICIO / 1000, db);
    expect(puntos).toHaveLength(1440);
    expect(puntos[0].t).toBeGreaterThan(INICIO / 1000 - 86_400 - 60);
    expect(puntos.at(-1)).toMatchObject({ humedad_pct: 90, hr_objetivo_pct: 90, hr_banda_pct: 5, co2_maximo_ppm: null });
  });

  it("7 días: promedia la actividad de los actuadores en cada cubo", () => {
    const fin = INICIO / 1000;
    const insertar = db.prepare(
      "INSERT INTO lecturas (estacion_id, ts, calentador_on, ventilador_on, atomizador_a_on) VALUES (?, ?, ?, ?, ?)",
    );
    // Cuatro minutos del mismo cubo de 10 min; la fila sin dato (anterior a la migración) no cuenta.
    const cubo = fin - 600;
    [
      [0, 1, 0.25],
      [0.5, 1, 0.25],
      [1, 0, null],
      [null, null, null],
    ].forEach(([c, v, a], i) => insertar.run(estacion.id, cubo + 60 * (i + 1), c, v, a));
    const puntos = leerHistorico(estacion.id, "7d", fin, db);
    expect(puntos).toHaveLength(1);
    expect(puntos[0].t).toBe(cubo);
    expect(puntos[0].calentador_on).toBeCloseTo(0.5);
    expect(puntos[0].ventilador_on).toBeCloseTo(2 / 3);
    expect(puntos[0].atomizador_a_on).toBeCloseTo(0.25);
    expect(puntos[0].atomizador_b_on).toBeNull();
  });

  it("7 y 30 días: promedia en cubos de 10 y 30 min", () => {
    sembrar(31 * 86_400, 60);
    expect(leerHistorico(estacion.id, "7d", INICIO / 1000, db)).toHaveLength(7 * 144 + 1); // + el cubo en curso
    expect(leerHistorico(estacion.id, "30d", INICIO / 1000, db)).toHaveLength(30 * 48 + 1);
  });
});

describe("geometría de las gráficas", () => {
  it("corta la línea en los huecos y en los nulos", () => {
    const serie = [
      { t: 0, v: 1 },
      { t: 60, v: 2 },
      { t: 600, v: 3 },
      { t: 660, v: null },
      { t: 720, v: 4 },
    ];
    expect(tramos(serie, 180).map((tr) => tr.map((p) => p.v))).toEqual([[1, 2], [3], [4]]);
  });

  it("escala Y con marcas redondas y rango mínimo", () => {
    const y = escalaY([88.2, 91.7], 10);
    expect(y.min).toBeLessThanOrEqual(85);
    expect(y.max).toBeGreaterThanOrEqual(95);
    expect(y.marcas[0]).toBe(y.min);
    expect(y.marcas.at(-1)).toBe(y.max);
  });

  it("marcas X: cada 4 h en 24 h y diarias en 7 días", () => {
    const fin = INICIO / 1000;
    // Con una zona explícita, no la del proceso: el mismo resultado en cualquier máquina.
    const zona = "Europe/Madrid";
    const horas = marcasX(fin - 86_400, fin, zona);
    expect(horas.length).toBeGreaterThanOrEqual(6);
    expect(horas.every((t) => partesLocales(t, zona).hora % 4 === 0)).toBe(true);
    expect(marcasX(fin - 7 * 86_400, fin, zona)).toHaveLength(7);
  });
});
