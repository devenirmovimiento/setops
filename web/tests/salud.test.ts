// Salud de una placa (src/lib/salud.ts y el bloque «Salud» de «Placa y composición», /estaciones/<id>/composicion): las
// agregaciones con datos sintéticos (fallos sueltos, un hueco largo, sin datos), la señal
// WiFi de cada hora con su migración, la comparación entre cajas y lo que pinta el bloque.

import type { DatabaseSync } from "node:sqlite";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { BloqueSalud } from "@/app/placas/salud";
import { abrirBaseDeDatos } from "@/lib/db";
import { MIGRACIONES, aplicarMigraciones } from "@/lib/db/migraciones";
import { anotarEvento } from "@/lib/eventos";
import { HORA_S, agregarHoras } from "@/lib/historico";
import {
  DIAS_SALUD,
  HORAS_MINIMAS_DERIVA,
  compararHoras,
  huecosDe,
  leerSalud,
  leerSerieWifi,
  marcasReinicios,
  saludDeLaPlaca,
  saludDeSensor,
  type FilaSensor,
  type HoraComparable,
} from "@/lib/salud";

vi.mock("next/navigation", async (original) => ({
  ...(await original<typeof import("next/navigation")>()),
  usePathname: () => "/placas/1",
  useRouter: () => ({ refresh: () => {}, push: () => {}, replace: () => {} }),
}));

/** Un instante redondo (inicio de hora), lejos de cualquier cambio de hora. */
const AHORA = 1_780_000_000 - (1_780_000_000 % HORA_S) + 30 * 60;
const MIN = 60;

/** Una fila por minuto desde `desde` durante `minutos`; `valida(i)` dice cuáles traen dato. */
function filas(desde: number, minutos: number, valida: (i: number) => boolean = () => true): FilaSensor[] {
  return Array.from({ length: minutos }, (_, i) => ({ ts: desde + i * MIN, valida: valida(i) }));
}

describe("huecos de un sensor", () => {
  it("sin datos no hay huecos ni porcentaje", () => {
    expect(huecosDe([], AHORA)).toEqual([]);
    expect(saludDeSensor("sht45", [], AHORA)).toMatchObject({ lecturas: 0, validas: 0, validas_pct: null, huecos_total: 0, huecos: [] });
  });

  it("los fallos sueltos bajan el porcentaje pero no son huecos", () => {
    const desde = AHORA - 100 * MIN;
    // Tres lecturas sin dato, separadas: ningún rato de más de 5 min sin dato válido.
    const s = saludDeSensor("scd40", filas(desde, 101, (i) => ![10, 40, 70].includes(i)), AHORA);
    expect(s.lecturas).toBe(101);
    expect(s.validas).toBe(98);
    expect(s.validas_pct).toBeCloseTo((100 * 98) / 101, 6);
    expect(s.huecos_total).toBe(0);
  });

  it("un hueco largo con el sensor sin dato: de la última válida a la siguiente", () => {
    const desde = AHORA - 300 * MIN;
    // Minutos 100 a 219 sin dato: el hueco va del minuto 99 al 220.
    const [hueco, ...resto] = huecosDe(filas(desde, 301, (i) => i < 100 || i >= 220), AHORA);
    expect(resto).toEqual([]);
    expect(hueco).toEqual({ desde: desde + 99 * MIN, hasta: desde + 220 * MIN, duracion_s: 121 * MIN, sin_dato: 120, abierto: false });
  });

  it("un hueco sin lecturas de la caja (web o estación paradas) lleva sin_dato a 0", () => {
    const desde = AHORA - 200 * MIN;
    const datos = [...filas(desde, 50), ...filas(desde + 150 * MIN, 51)];
    expect(huecosDe(datos, AHORA)).toEqual([
      { desde: desde + 49 * MIN, hasta: desde + 150 * MIN, duracion_s: 101 * MIN, sin_dato: 0, abierto: false },
    ]);
  });

  it("ordena del más largo al más corto, guarda tres y marca el que sigue abierto", () => {
    const desde = AHORA - 1000 * MIN;
    const sinDato = (i: number) => (i >= 100 && i < 110) || (i >= 300 && i < 360) || (i >= 500 && i < 520) || (i >= 700 && i < 730) || i >= 990;
    const s = saludDeSensor("sht45", filas(desde, 1001, (i) => !sinDato(i)), AHORA);
    expect(s.huecos_total).toBe(5);
    expect(s.huecos.map((h) => h.duracion_s / MIN)).toEqual([61, 31, 21]);
    const todos = huecosDe(filas(desde, 1001, (i) => !sinDato(i)), AHORA);
    expect(todos.at(-1)).toMatchObject({ desde: desde + 989 * MIN, hasta: AHORA, abierto: true, sin_dato: 11 });
    expect(todos.filter((h) => h.abierto)).toHaveLength(1);
  });

  it("si empieza sin dato, el hueco cuenta desde la primera lectura", () => {
    const desde = AHORA - 60 * MIN;
    expect(huecosDe(filas(desde, 61, (i) => i >= 20), AHORA)).toEqual([
      { desde, hasta: desde + 20 * MIN, duracion_s: 20 * MIN, sin_dato: 20, abierto: false },
    ]);
  });
});

/** Horas seguidas de una caja en consigna, con la humedad, la temperatura y el CO₂ dados. */
function horas(n: number, valores: (i: number) => Partial<HoraComparable>): HoraComparable[] {
  return Array.from({ length: n }, (_, i) => ({
    hora: AHORA - (n - i) * HORA_S,
    humedad: 90,
    hr_objetivo: 90,
    hr_banda: 5,
    temperatura: 21,
    t_objetivo: 21,
    t_banda: 2,
    co2: 700,
    co2_maximo: 1000,
    ...valores(i),
  }));
}

describe("comparación entre cajas", () => {
  it("una diferencia sostenida se señala como deriva; una pequeña o que cambia de lado, no", () => {
    const propias = horas(48, (i) => ({ humedad: 93.5, temperatura: 21.2, co2: i % 2 ? 950 : 450 }));
    const otras = horas(48, () => ({ humedad: 89.5, temperatura: 21, co2: 700 }));
    const [humedad, temperatura, co2] = compararHoras(propias, otras);
    expect(humedad).toMatchObject({ variable: "humedad", horas: 48, mismo_signo: 1, deriva: true });
    expect(humedad.media).toBeCloseTo(4, 6);
    // 0,2 °C de media: por debajo del umbral aunque vaya siempre hacia el mismo lado.
    expect(temperatura).toMatchObject({ horas: 48, mismo_signo: 1, deriva: false });
    // ±250 ppm alternando: media 0, la mitad hacia cada lado.
    expect(co2).toMatchObject({ horas: 48, deriva: false });
    expect(co2.media).toBeCloseTo(0, 6);
  });

  it("solo cuentan las horas con las dos cajas en consigna y el mismo objetivo", () => {
    const propias = horas(40, (i) => ({
      humedad: i < 10 ? 70 : 94, // las 10 primeras, fuera de consigna
      hr_objetivo: i >= 30 ? 85 : 90, // las 10 últimas, con otro objetivo (y 94 fuera de 85 ± 5)
      co2: i === 0 ? null : 700,
    }));
    const otras = horas(40, () => ({ humedad: 90 })).slice(5); // a la otra le faltan 5 horas
    const [humedad, , co2] = compararHoras(propias, otras);
    expect(humedad.horas).toBe(20);
    expect(humedad.media).toBeCloseTo(4, 6);
    // Con menos horas de las necesarias no se dice nada, por grande que sea la diferencia.
    expect(humedad.horas).toBeLessThan(HORAS_MINIMAS_DERIVA);
    expect(humedad.deriva).toBe(false);
    expect(co2.horas).toBe(35);
  });

  it("sin horas en común no hay media", () => {
    expect(compararHoras(horas(5, () => ({})), [])).toEqual([
      { variable: "humedad", horas: 0, media: null, mismo_signo: null, deriva: false },
      { variable: "temperatura", horas: 0, media: null, mismo_signo: null, deriva: false },
      { variable: "co2", horas: 0, media: null, mismo_signo: null, deriva: false },
    ]);
  });
});

describe("con la base de datos", () => {
  let db: DatabaseSync;

  beforeEach(() => {
    db = abrirBaseDeDatos(":memory:");
  });
  afterEach(() => db.close());

  function estacion(nombre: string, base: DatabaseSync = db): number {
    const r = base
      .prepare("INSERT INTO estaciones (mac, nombre, direccion, origen) VALUES (?, ?, ?, 'manual')")
      .run(`AA:BB:CC:00:00:${nombre.length.toString(16).padStart(2, "0")}${nombre.slice(-1)}`, nombre, `${nombre}.local`);
    return Number(r.lastInsertRowid);
  }

  interface Lectura {
    humedad?: number | null;
    temperatura?: number | null;
    co2?: number | null;
    rssi?: number | null;
    sustrato?: number | null;
    hr_objetivo?: number;
  }

  function lectura(id: number, ts: number, l: Lectura = {}, base: DatabaseSync = db): void {
    base
      .prepare(
        `INSERT INTO lecturas (estacion_id, ts, temperatura_c, humedad_pct, co2_ppm, hr_objetivo_pct, hr_banda_pct,
                               co2_maximo_ppm, t_objetivo_c, t_banda_c, wifi_rssi_dbm, sustrato_c)
         VALUES (?, ?, ?, ?, ?, ?, 5, 1000, 21, 2, ?, ?)`,
      )
      .run(
        id,
        ts,
        l.temperatura === undefined ? 21 : l.temperatura,
        l.humedad === undefined ? 90 : l.humedad,
        l.co2 === undefined ? 700 : l.co2,
        l.hr_objetivo ?? 90,
        l.rssi === undefined ? -60 : l.rssi,
        l.sustrato ?? null,
      );
  }

  it("sin nada guardado: sensores sin lecturas, sin señal y sin comparación con una sola caja", () => {
    const id = estacion("caja1");
    const salud = leerSalud(id, { ahora_s: AHORA, db });
    expect(salud.desde).toBe(AHORA - DIAS_SALUD * 86_400);
    expect(salud.primera_lectura).toBeNull();
    expect(salud.sensores.map((s) => [s.id, s.lecturas, s.validas_pct])).toEqual([
      ["sht45", 0, null],
      ["scd40", 0, null],
    ]);
    expect(salud.bus).toEqual({ fallos: 0, recuperaciones: 0 });
    expect(salud.wifi).toEqual({ serie: [], media_dbm: null, minimo_dbm: null, datos_desde: null, desconexiones: 0, sin_respuesta_s: 0 });
    expect(salud.reinicios).toEqual([]);
    expect(salud.comparaciones).toEqual([]);
  });

  it("cuenta por sensor las lecturas válidas, los huecos y los fallos y recuperaciones de sus eventos", () => {
    const id = estacion("caja1");
    const desde = AHORA - 240 * MIN;
    for (let i = 0; i <= 240; i += 1) {
      lectura(id, desde + i * MIN, {
        // El SCD40 sin dato 60 minutos seguidos; el SHT45, uno suelto.
        co2: i >= 100 && i < 160 ? null : 700,
        humedad: i === 30 ? null : 90,
        temperatura: i === 30 ? null : 21,
      });
    }
    // Lo de antes del periodo y lo de otra estación no cuentan.
    lectura(id, AHORA - (DIAS_SALUD + 1) * 86_400, { co2: null });
    const otra = estacion("caja2");
    lectura(otra, desde, { co2: null, humedad: null });
    const evento = (estacionId: number, tipo: string, datos: Record<string, unknown>, ts = AHORA - 3_600) =>
      anotarEvento(estacionId, { tipo, gravedad: "aviso", mensaje: tipo, datos }, ts, db);
    evento(id, "fallo_sensor_inicio", { sensor: "scd40", codigo: "sin_respuesta" });
    evento(id, "fallo_sensor_fin", { sensor: "scd40", codigo: "sin_respuesta" });
    evento(id, "fallo_sensor_inicio", { sensor: "scd40", codigo: "sin_respuesta" });
    evento(id, "fallo_sensor_inicio", { sensor: "bus", codigo: "bus_sda_bajo" });
    evento(id, "fallo_sensor_fin", { sensor: "bus", codigo: "bus_sda_bajo" });
    // Un actuador sin efecto firma con su id: no es de ningún sensor.
    evento(id, "fallo_sensor_inicio", { sensor: "atomizador_a", codigo: "sin_efecto" });
    evento(id, "fallo_sensor_inicio", { sensor: "sht45", codigo: "sin_respuesta" }, AHORA - (DIAS_SALUD + 1) * 86_400);
    evento(otra, "fallo_sensor_inicio", { sensor: "sht45", codigo: "sin_respuesta" });

    const salud = leerSalud(id, { ahora_s: AHORA, db });
    expect(salud.primera_lectura).toBe(desde);
    const [sht45, scd40, ...resto] = salud.sensores;
    expect(resto).toEqual([]);
    expect(sht45).toMatchObject({ lecturas: 241, validas: 240, fallos: 0, recuperaciones: 0, huecos_total: 0 });
    expect(scd40).toMatchObject({ lecturas: 241, validas: 181, fallos: 2, recuperaciones: 1, huecos_total: 1 });
    expect(scd40.huecos[0]).toMatchObject({ desde: desde + 99 * MIN, duracion_s: 61 * MIN, sin_dato: 60, abierto: false });
    expect(salud.bus).toEqual({ fallos: 1, recuperaciones: 1 });
  });

  it("la sonda del sustrato solo sale si dio algún dato, y solo cuenta mientras la caja la lleva", () => {
    const id = estacion("caja1");
    const desde = AHORA - 120 * MIN;
    // La sonda se activa en el minuto 30 y deja de dar dato en el 90.
    for (let i = 0; i <= 120; i += 1) lectura(id, desde + i * MIN, { sustrato: i >= 30 && i < 90 ? 23.5 : null });
    const sinSaber = leerSalud(id, { ahora_s: AHORA, db }).sensores.find((s) => s.id === "sustrato");
    expect(sinSaber).toMatchObject({ nombre: "Sonda del sustrato", lecturas: 60, validas: 60, huecos_total: 0 });
    const instalada = leerSalud(id, { ahora_s: AHORA, db, sustratoInstalado: true }).sensores.find((s) => s.id === "sustrato");
    expect(instalada).toMatchObject({ lecturas: 91, validas: 60, huecos_total: 1 });
    expect(instalada!.huecos[0]).toMatchObject({ desde: desde + 89 * MIN, hasta: AHORA, abierto: true, sin_dato: 31 });
  });

  it("la señal WiFi sale por horas (resumidas y en curso), con las desconexiones y los reinicios", () => {
    const id = estacion("caja1");
    const hora0 = AHORA - 30 * MIN - 3 * HORA_S; // inicio de una hora, tres antes de la que está en curso
    for (let i = 0; i < 60; i += 1) lectura(id, hora0 + i * MIN, { rssi: i < 30 ? -60 : -70 });
    // Una hora recuperada del historial de la placa: sin señal.
    for (let i = 0; i < 60; i += 1) lectura(id, hora0 + HORA_S + i * MIN, { rssi: null });
    for (let i = 0; i < 60; i += 1) lectura(id, hora0 + 2 * HORA_S + i * MIN, { rssi: -80 });
    // La hora en curso, sin resumir.
    for (let i = 0; i < 30; i += 1) lectura(id, hora0 + 3 * HORA_S + i * MIN, { rssi: -50 });
    expect(agregarHoras(id, hora0, AHORA, AHORA, db)).toBe(3);
    expect(db.prepare("SELECT hora, wifi_rssi_dbm_media AS media, wifi_rssi_dbm_min AS minimo, wifi_rssi_dbm_max AS maximo, wifi_rssi_dbm_n AS n FROM lecturas_hora ORDER BY hora").all()).toEqual([
      { hora: hora0, media: -65, minimo: -70, maximo: -60, n: 60 },
      { hora: hora0 + HORA_S, media: null, minimo: null, maximo: null, n: 0 },
      { hora: hora0 + 2 * HORA_S, media: -80, minimo: -80, maximo: -80, n: 60 },
    ]);
    expect(leerSerieWifi(id, AHORA - 86_400, AHORA, db).map((p) => [p.t, p.v])).toEqual([
      [hora0, -65],
      [hora0 + 2 * HORA_S, -80],
      [hora0 + 3 * HORA_S, -50],
    ]);

    const evento = (tipo: string, datos: Record<string, unknown>, ts: number) =>
      anotarEvento(id, { tipo, gravedad: "info", mensaje: tipo, datos }, ts, db);
    evento("desconexion", { error: "sin respuesta" }, hora0 + 100);
    evento("reconexion", { sin_respuesta_s: 400 }, hora0 + 500);
    evento("desconexion", { error: "sin respuesta" }, hora0 + 900);
    evento("reinicio", { n: 7, motivo: "perro_guardian", hora_aproximada: true }, hora0 + 1_000);
    evento("reinicio", { n: 8, motivo: "reinicio_pedido" }, hora0 + 2_000);
    // Firmware sin registro de arranques: el evento no trae motivo.
    evento("reinicio", { uptime_s: 3 }, hora0 + 3_000);

    const { wifi, reinicios } = leerSalud(id, { ahora_s: AHORA, db });
    expect(wifi.serie).toHaveLength(3);
    // Media ponderada por lecturas: (60·−65 + 60·−80 + 30·−50) / 150.
    expect(wifi.media_dbm).toBeCloseTo(-68, 6);
    expect(wifi.minimo_dbm).toBe(-80);
    expect(wifi.datos_desde).toBe(hora0);
    expect(wifi.desconexiones).toBe(2);
    expect(wifi.sin_respuesta_s).toBe(400);
    expect(reinicios).toEqual([
      { t: hora0 + 1_000, motivo: "perro guardián (el firmware se colgó)", anormal: true, aproximada: true },
      { t: hora0 + 2_000, motivo: "pedido (configuración o firmware nuevos)", anormal: false, aproximada: false },
      { t: hora0 + 3_000, motivo: null, anormal: true, aproximada: false },
    ]);
    expect(marcasReinicios(reinicios).map((m) => [m.tipo, m.etiqueta])).toEqual([
      ["reinicio", "Reinicio: perro guardián (el firmware se colgó) (hora aproximada)"],
      ["reinicio", "Reinicio: pedido (configuración o firmware nuevos)"],
      ["reinicio", "Reinicio"],
    ]);
  });

  it("la migración 26 completa las horas ya resumidas con la señal de las filas por minuto que queden", () => {
    const vieja = abrirBaseSin26();
    try {
      const id = estacion("caja1", vieja);
      const hora0 = AHORA - 30 * MIN - 2 * HORA_S;
      for (let i = 0; i < 60; i += 1) lectura(id, hora0 + i * MIN, { rssi: -55 - (i % 2) * 10 }, vieja);
      // Dos horas ya resumidas con el esquema de antes; de la segunda, la retención borró los minutos.
      const resumir = vieja.prepare(
        `INSERT INTO lecturas_hora (estacion_id, hora, minutos, temperatura_c_n, humedad_pct_n, co2_ppm_n, hr_objetivo_pct_n,
                                    hr_banda_pct_n, co2_maximo_ppm_n, t_objetivo_c_n, t_banda_c_n, atomizador_a_on_n,
                                    atomizador_b_on_n, ventilador_on_n, calentador_on_n)
         VALUES (?, ?, 60, 60, 60, 60, 60, 60, 60, 60, 60, 0, 0, 0, 0)`,
      );
      resumir.run(id, hora0);
      resumir.run(id, hora0 + HORA_S);
      expect(aplicarMigraciones(vieja)).toEqual(MIGRACIONES.filter((m) => m.id >= 26).map((m) => m.id));
      expect(vieja.prepare("SELECT hora, wifi_rssi_dbm_media AS media, wifi_rssi_dbm_min AS minimo, wifi_rssi_dbm_max AS maximo, wifi_rssi_dbm_n AS n FROM lecturas_hora ORDER BY hora").all()).toEqual([
        { hora: hora0, media: -60, minimo: -65, maximo: -55, n: 60 },
        { hora: hora0 + HORA_S, media: null, minimo: null, maximo: null, n: 0 },
      ]);
      expect(leerSalud(id, { ahora_s: AHORA, db: vieja }).wifi.datos_desde).toBe(hora0);
    } finally {
      vieja.close();
    }
  });

  function abrirBaseSin26(): DatabaseSync {
    // `abrirBaseDeDatos` aplica todas; aquí hace falta el esquema de justo antes.
    const { DatabaseSync: Base } = process.getBuiltinModule("node:sqlite");
    const vieja = new Base(":memory:");
    vieja.exec("PRAGMA foreign_keys = ON;");
    aplicarMigraciones(vieja, MIGRACIONES.filter((m) => m.id < 26));
    return vieja;
  }

  /** Dos cajas con `n` horas cerradas en consigna; la segunda mide `delta` menos de humedad. */
  function dosCajas(n: number, delta: number): { a: number; b: number } {
    const a = estacion("caja1");
    const b = estacion("caja2");
    const inicio = AHORA - 30 * MIN - n * HORA_S;
    for (let h = 0; h < n; h += 1) {
      // Con cuatro lecturas por hora basta para el resumen.
      for (let i = 0; i < 4; i += 1) {
        lectura(a, inicio + h * HORA_S + i * 15 * MIN, { humedad: 92 });
        lectura(b, inicio + h * HORA_S + i * 15 * MIN, { humedad: 92 - delta });
      }
    }
    agregarHoras(a, inicio, AHORA, AHORA, db);
    agregarHoras(b, inicio, AHORA, AHORA, db);
    return { a, b };
  }

  it("con dos cajas, compara sus horas resumidas y señala una deriva sostenida", () => {
    const { a, b } = dosCajas(36, 3.5);
    const [comparacion, ...resto] = leerSalud(a, { ahora_s: AHORA, db }).comparaciones;
    expect(resto).toEqual([]);
    expect(comparacion.otra).toEqual({ id: b, nombre: "caja2" });
    const [humedad, temperatura, co2] = comparacion.variables;
    expect(humedad).toMatchObject({ horas: 36, deriva: true });
    expect(humedad.media).toBeCloseTo(3.5, 6);
    expect(temperatura).toMatchObject({ horas: 36, media: 0, deriva: false });
    expect(co2).toMatchObject({ horas: 36, media: 0, deriva: false });
    // Vista desde la otra caja, la misma diferencia con el signo contrario.
    const desdeB = leerSalud(b, { ahora_s: AHORA, db }).comparaciones[0];
    expect(desdeB.otra.nombre).toBe("caja1");
    expect(desdeB.variables[0].media).toBeCloseTo(-3.5, 6);
    expect(desdeB.variables[0].deriva).toBe(true);
  });

  it("la ficha reutiliza durante un minuto la salud ya calculada de cada estación", () => {
    const id = estacion("caja1");
    lectura(id, Math.floor(Date.now() / 1000) - 120);
    const primera = saludDeLaPlaca(id, { db });
    expect(primera.sensores[0].lecturas).toBe(1);
    lectura(id, Math.floor(Date.now() / 1000) - 60);
    expect(saludDeLaPlaca(id, { db })).toBe(primera);
    // Otra pregunta (la caja lleva sonda) u otra base no comparten memoria.
    expect(saludDeLaPlaca(id, { db, sustratoInstalado: true }).sensores[0].lecturas).toBe(2);
    vi.useFakeTimers({ now: Date.now() + 61_000 });
    try {
      expect(saludDeLaPlaca(id, { db }).sensores[0].lecturas).toBe(2);
    } finally {
      vi.useRealTimers();
    }
  });

  const pintar = (id: number, vista: "diario" | "profundo" = "diario", sustratoInstalado: boolean | null = null) =>
    renderToStaticMarkup(
      createElement(BloqueSalud, {
        salud: leerSalud(id, { ahora_s: AHORA, db, sustratoInstalado }),
        nombre: "caja1",
        vista,
        zona: "Europe/Madrid",
      }),
    );
  const texto = (html: string) => html.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");
  const filaSensor = (html: string, id: string) =>
    [...(new RegExp(`<tr data-salud-sensor="${id}">(.*?)</tr>`).exec(html)?.[1] ?? "").matchAll(/<t[dh][^>]*>(.*?)<\/t[dh]>/g)].map((m) =>
      texto(m[1]).trim(),
    );

  it("el bloque sin datos lo dice, sin tabla de sensores ni comparación", () => {
    const html = pintar(estacion("caja1"));
    expect(html).toContain('<section id="salud"');
    expect(html).toContain("data-salud-sin-lecturas");
    expect(html).not.toContain("data-salud-sensores");
    expect(html).toContain("Señal WiFi: sin datos en este periodo");
    expect(texto(html)).toContain("Todavía no hay datos de la señal guardados.");
    expect(texto(html)).toContain("La estación no ha dejado de responder a la web ninguna vez.");
    expect(texto(html)).toContain("No se ha anotado ningún reinicio de la placa.");
    expect(html).not.toContain("salud-comparacion");
  });

  it("el bloque con datos: tabla de sensores, gráfica de la señal con los reinicios y «hay datos desde»", () => {
    const id = estacion("caja1");
    const desde = AHORA - 5 * 86_400;
    // Cinco días de lecturas cada 5 min, con el SCD40 sin dato dos horas del segundo día.
    for (let t = desde; t <= AHORA; t += 5 * MIN) {
      const caido = t >= desde + 86_400 && t < desde + 86_400 + 2 * HORA_S;
      lectura(id, t, { co2: caido ? null : 700, rssi: -62 });
    }
    agregarHoras(id, desde, AHORA, AHORA, db);
    anotarEvento(id, { tipo: "fallo_sensor_inicio", gravedad: "aviso", mensaje: "x", datos: { sensor: "scd40" } }, desde + 86_400, db);
    anotarEvento(id, { tipo: "fallo_sensor_fin", gravedad: "info", mensaje: "x", datos: { sensor: "scd40" } }, desde + 86_400 + 2 * HORA_S, db);
    anotarEvento(id, { tipo: "desconexion", gravedad: "grave", mensaje: "x", datos: {} }, desde + 3 * 86_400, db);
    anotarEvento(id, { tipo: "reconexion", gravedad: "info", mensaje: "x", datos: { sin_respuesta_s: 600 } }, desde + 3 * 86_400 + 600, db);
    anotarEvento(id, { tipo: "reinicio", gravedad: "aviso", mensaje: "x", datos: { n: 4, motivo: "caida_tension" } }, desde + 2 * 86_400, db);

    const html = pintar(id);
    expect(filaSensor(html, "sht45").slice(0, 5)).toEqual(["SHT45", expect.stringMatching(/^100,0 % 1441 de 1441$/), "0", "0", "0"]);
    expect(filaSensor(html, "sht45")[5]).toBe("ninguno");
    const scd40 = filaSensor(html, "scd40");
    expect(scd40[1]).toMatch(/^98,3 % 1417 de 1441$/);
    expect(scd40.slice(2, 5)).toEqual(["1", "1", "1"]);
    expect(scd40[5]).toMatch(/^2 h 5 min desde el /);
    expect(filaSensor(html, "bus").slice(1)).toEqual(["—", "0", "0", "—", "—"]);
    expect(html).not.toContain('data-salud-sensor="sustrato"');
    // La gráfica es la compartida, con su tabla alternativa y los reinicios como marcas.
    expect(html).toContain('<figure class="grafica wifi">');
    expect(html).toContain("Ver los datos en una tabla (media de cada hora)");
    expect(html).toMatch(/aria-label="Señal WiFi: histórico\. Reinicios: Reinicio: caída de tensión, /);
    expect(html).toContain('class="marca-cultivo marca-reinicio"');
    const frase = texto(html);
    expect(frase).toContain("Señal media de -62 dBm (buena); la peor lectura, -62 dBm.");
    expect(frase).toMatch(/Hay lecturas guardadas desde el \d+ \w+ \d{4} : lo de antes no cuenta\./);
    expect(frase).toMatch(/Hay datos de la señal desde el \d+ \w+ \d{4} \./);
    expect(frase).toContain("La estación ha dejado de responder a la web 1 vez (10 min en total).");
    expect(frase).toContain("La placa ha arrancado 1 vez, 1 de ellas por un motivo que no es normal");
    // El detalle de cada hueco, solo en profundidad.
    expect(html).not.toContain("data-salud-huecos");
    const profundo = pintar(id, "profundo");
    expect(texto(/<ul class="huecos-salud"[^>]*>(.*?)<\/ul>/.exec(profundo)?.[1] ?? "")).toMatch(
      /^ SCD40: 2 h 5 min, del .* al .*; el sensor no daba dato en 24 lecturas guardadas\. $/,
    );
  });

  it("el bloque con dos cajas enseña la comparación y avisa de la deriva con prudencia", () => {
    const { a, b } = dosCajas(36, 3.5);
    const html = pintar(a);
    expect(html).toContain(`data-comparacion="${b}"`);
    expect(html).toContain(`href="/estaciones/${b}/composicion"`);
    expect(html).toMatch(/<tr data-variable="humedad" data-deriva="true">.*?<td>36<\/td><td class="sin-partir">\+3,5 %<\/td>.*?posible deriva/);
    expect(html).toMatch(/<tr data-variable="temperatura" data-deriva="false">.*?<td class="sin-partir">0,0 °C<\/td>.*?sin indicio/);
    const aviso = texto(/<p data-deriva-aviso="true">(.*?)<\/p>/.exec(html)?.[1] ?? "");
    expect(aviso).toContain("Humedad: la diferencia con caja2 se mantiene");
    expect(aviso).toContain("es solo un indicio, no un diagnóstico");
    // Sin diferencia no hay aviso.
    db.exec("UPDATE lecturas_hora SET humedad_pct_media = 92");
    expect(pintar(a)).not.toContain("data-deriva-aviso");
  });
});
