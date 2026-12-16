import type { DatabaseSync } from "node:sqlite";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { BloqueActividad } from "@/app/componentes/actividad";
import { SeccionActividad } from "@/app/graficas/actividad";
import { enlaceAGraficas, leerEstado } from "@/lib/explorador";
import {
  calcularActividad,
  consumoVacio,
  datoDePartida,
  datosDePartida,
  diasDelPeriodo,
  duracionDelDeposito,
  leerPositivo,
  piezasDeCultivo,
  repartirConsumo,
  textoAgua,
  textoEnergia,
  type ConsumoSalidas,
  type FilaActividad,
} from "@/lib/actividad";
import {
  actividadEstacion,
  cargarActividadExplorador,
  consumoDeCultivo,
  consumoPorCultivo,
  filasActividad,
  guardarConsumo,
  guardarPrecioKwh,
  leerConsumo,
  leerPrecioKwh,
} from "@/lib/actividad-datos";
import { IDS_ACTUADOR, type EstadoEstacion, type IdActuador } from "@/lib/api-estacion/tipos";
import { abrirBaseDeDatos } from "@/lib/db";
import { actividadDe, agregarHoras, anotarMuestra, muestrasVacias } from "@/lib/historico";

const UTC = "UTC";
// 2026-12-01 00:00 UTC.
const T0 = Date.UTC(2026, 11, 1) / 1000;
const DIA = 86_400;

/** Una fila por minuto con las fracciones dadas (las que faltan, sin dato). */
function minuto(t: number, on: Partial<Record<IdActuador, number>>, extra: Partial<FilaActividad> = {}): FilaActividad {
  const todas = Object.fromEntries(IDS_ACTUADOR.map((id) => [id, on[id] ?? null])) as Record<IdActuador, number | null>;
  return {
    t,
    minuto: true,
    on: todas,
    n: Object.fromEntries(IDS_ACTUADOR.map((id) => [id, todas[id] === null ? 0 : 1])) as Record<IdActuador, number>,
    carga: null,
    cargaN: 0,
    atomizadorAlguno: Math.max(todas.atomizador_a ?? 0, todas.atomizador_b ?? 0),
    pide: { atomizador_a: 0, atomizador_b: 0, ventilador: 0, calentador: 0 },
    ...extra,
  };
}

/** Minutos seguidos desde `t`, con la fracción del ventilador de cada uno. */
function serieVentilador(t: number, fracciones: number[]): FilaActividad[] {
  return fracciones.map((f, i) => minuto(t + i * 60, { ventilador: f }));
}

describe("calcularActividad", () => {
  it("pinta las salidas por función: el atomizador C junto a A y B, no detrás del calentador", () => {
    const filas = [0, 1].map((i) =>
      minuto(
        T0 + i * 60,
        { atomizador_a: 1, atomizador_b: 1, ventilador: 1, calentador: 1 },
        {
          on: { atomizador_a: 1, atomizador_b: 1, ventilador: 1, calentador: 1, atomizador_c: 1, luz: 1, ventilador_c: 1 },
          n: { atomizador_a: 1, atomizador_b: 1, ventilador: 1, calentador: 1, atomizador_c: 1, luz: 1, ventilador_c: 1 },
          funciones: { atomizador_c: "humedad", luz: "luz", ventilador_c: "extraccion" },
        },
      ),
    );
    const r = calcularActividad(filas, { desde_s: T0, hasta_s: T0 + 3_600, zona: UTC });
    expect(Object.keys(r.total.salidas)).toEqual(["atomizador_a", "atomizador_b", "atomizador_c", "ventilador", "ventilador_c", "calentador", "luz"]);
    expect(Object.keys(r.dias[0]!.salidas)).toEqual(Object.keys(r.total.salidas));
  });

  it("cuenta tiempo, encendidos, ciclo de trabajo y duración media por minuto", () => {
    // Dos encendidos: uno de 3 min y otro de medio minuto, en 10 min con dato.
    const filas = serieVentilador(T0, [0, 1, 1, 1, 0, 0, 0.5, 0, 0, 0]);
    const r = calcularActividad(filas, { desde_s: T0, hasta_s: T0 + DIA, zona: UTC });
    const v = r.total.salidas.ventilador;
    expect(v.encendido_s).toBe(210);
    expect(v.con_dato_s).toBe(600);
    expect(v.ciclo).toBeCloseTo(0.35);
    expect(v.encendidos).toBe(2);
    expect(v.media_s).toBe(105);
    expect(v.encendidos_parcial).toBe(false);
    expect(r.salidas).toEqual(["ventilador"]);
    expect(r.recortado).toBe(false);
  });

  it("con huecos: el ciclo es sobre el tiempo con dato y un hueco corta el encendido", () => {
    // Encendido 2 min, hueco de 1 h (web apagada) y sigue encendido 2 min más.
    const filas = [...serieVentilador(T0, [1, 1]), ...serieVentilador(T0 + 3_600, [1, 1, 0, 0])];
    const r = calcularActividad(filas, { desde_s: T0, hasta_s: T0 + DIA, zona: UTC });
    const v = r.total.salidas.ventilador;
    expect(v.con_dato_s).toBe(360);
    expect(v.encendido_s).toBe(240);
    expect(v.ciclo).toBeCloseTo(240 / 360);
    // No se sabe si siguió encendido durante el hueco: cuenta como dos.
    expect(v.encendidos).toBe(2);
    // Un minuto sin dato de esa salida también corta.
    const conNulo = [minuto(T0, { ventilador: 1 }), minuto(T0 + 60, {}), minuto(T0 + 120, { ventilador: 1 })];
    expect(calcularActividad(conNulo, { desde_s: T0, hasta_s: T0 + DIA, zona: UTC }).total.salidas.ventilador.encendidos).toBe(2);
  });

  it("reparte por días locales: el encendido cuenta en el día en que empieza", () => {
    const filas = serieVentilador(T0 + DIA - 120, [1, 1, 1, 1]);
    const r = calcularActividad(filas, { desde_s: T0, hasta_s: T0 + 2 * DIA, zona: UTC });
    expect(r.dias.map((d) => d.dia)).toEqual(["2026-12-01", "2026-12-02"]);
    expect(r.dias[0].salidas.ventilador.encendidos).toBe(1);
    expect(r.dias[0].salidas.ventilador.encendido_s).toBe(120);
    expect(r.dias[1].salidas.ventilador.encendidos).toBe(0);
    expect(r.dias[1].salidas.ventilador.encendido_s).toBe(120);
    expect(r.total.salidas.ventilador.encendidos).toBe(1);
  });

  it("los días siguen el reloj de la zona (Madrid: medianoche a las 23:00 UTC en invierno)", () => {
    const dias = diasDelPeriodo(T0, T0 + DIA, "Europe/Madrid");
    expect(dias.map((d) => [d.dia, d.hasta_s - d.desde_s])).toEqual([
      ["2026-12-01", 23 * 3_600],
      ["2026-12-02", 3_600],
    ]);
  });

  it("de las horas resumidas saca el tiempo pero no los encendidos", () => {
    const hora: FilaActividad = {
      ...minuto(T0, {}),
      minuto: false,
      on: { atomizador_a: 0.25, atomizador_b: null, ventilador: null, calentador: null },
      n: { atomizador_a: 60, atomizador_b: 0, ventilador: 0, calentador: 0 },
      atomizadorAlguno: 15,
    };
    const r = calcularActividad([hora, minuto(T0 + 3_600, { atomizador_a: 1 })], { desde_s: T0, hasta_s: T0 + DIA, zona: UTC });
    const a = r.total.salidas.atomizador_a;
    expect(a.encendido_s).toBe(15 * 60 + 60);
    expect(a.con_dato_s).toBe(61 * 60);
    expect(a.encendidos).toBe(1);
    expect(a.encendidos_parcial).toBe(true);
    expect(a.media_s).toBe(60);
    expect(r.recortado).toBe(true);
    expect(r.total.atomizador_alguno_s).toBe(16 * 60);
  });

  it("sin consumo puesto no estima nada; con él, energía, agua y coste", () => {
    const filas = Array.from({ length: 60 }, (_, i) =>
      minuto(T0 + i * 60, { atomizador_a: 1, atomizador_b: 0.5, ventilador: 0, calentador: 0.5 }),
    );
    const sin = calcularActividad(filas, { desde_s: T0, hasta_s: T0 + DIA, zona: UTC });
    expect(sin.total.energia_kwh).toBeNull();
    expect(sin.total.agua_l).toBeNull();
    expect(sin.total.coste).toBeNull();

    const consumo: ConsumoSalidas = {
      ...consumoVacio(),
      atomizador_a: { potencia_w: 2, caudal_ml_h: 300 },
      atomizador_b: { potencia_w: null, caudal_ml_h: 300 },
      calentador: { potencia_w: 100, caudal_ml_h: null },
    };
    const con = calcularActividad(filas, { desde_s: T0, hasta_s: T0 + DIA, zona: UTC, consumo, precio_kwh: 0.2 });
    // Atomizador A: 1 h a 2 W; calentador: 30 min a 100 W.
    expect(con.total.salidas.atomizador_a.energia_kwh).toBeCloseTo(0.002);
    expect(con.total.salidas.calentador.energia_kwh).toBeCloseTo(0.05);
    expect(con.total.salidas.atomizador_b.energia_kwh).toBeNull();
    expect(con.total.energia_kwh).toBeCloseTo(0.052);
    // 1 h a 300 ml/h más media hora a 300 ml/h.
    expect(con.total.agua_l).toBeCloseTo(0.45);
    expect(con.total.coste).toBeCloseTo(0.0104);
    expect(con.dias[0].energia_kwh).toBeCloseTo(0.052);
    // El caudal no se aplica a lo que no es atomizador.
    const raro = { ...consumo, calentador: { potencia_w: 100, caudal_ml_h: 50 } };
    expect(calcularActividad(filas, { desde_s: T0, hasta_s: T0 + DIA, zona: UTC, consumo: raro }).total.salidas.calentador.agua_l).toBeNull();
  });

  it("el ventilador a potencia parcial por PWM gasta según su carga", () => {
    // 60 min encendido al 50 %; luego 60 min de filas antiguas sin carga (todo o nada).
    const conPwm = serieVentilador(T0, Array(60).fill(1)).map((f) => ({ ...f, carga: 0.5, cargaN: 1 }));
    const sinCarga = serieVentilador(T0 + 3_600, Array(60).fill(1));
    const consumo = { ...consumoVacio(), ventilador: { potencia_w: 10, caudal_ml_h: null } };
    const r = calcularActividad([...conPwm, ...sinCarga], { desde_s: T0, hasta_s: T0 + DIA, zona: UTC, consumo });
    const v = r.total.salidas.ventilador;
    expect(v.encendido_s).toBe(7_200);
    expect(v.carga_s).toBe(1_800 + 3_600);
    expect(v.energia_kwh).toBeCloseTo(0.015);
    // Una hora resumida en la que no todos los minutos traían carga: todo o nada.
    const hora: FilaActividad = {
      ...minuto(T0, {}),
      minuto: false,
      on: { atomizador_a: null, atomizador_b: null, ventilador: 1, calentador: null },
      n: { atomizador_a: 0, atomizador_b: 0, ventilador: 60, calentador: 0 },
      carga: 0.5,
      cargaN: 30,
    };
    expect(calcularActividad([hora], { desde_s: T0, hasta_s: T0 + DIA, zona: UTC, consumo }).total.salidas.ventilador.carga_s).toBe(3_600);
    expect(datoDePartida("ventilador", consumo.ventilador, "energia")).toBe("a 10 W a plena potencia, proporcional a la del PWM");
  });

  it("destaca la salida que no paró en un día entero y la que no se encendió cuando debía", () => {
    const filas: FilaActividad[] = [];
    for (let i = 0; i < 24 * 60; i++) {
      filas.push(
        minuto(T0 + i * 60, { ventilador: 1, calentador: 0, atomizador_a: i % 10 === 0 ? 1 : 0 }, {
          pide: { atomizador_a: 0, atomizador_b: 0, ventilador: 0, calentador: i < 60 ? 1 : 0 },
        }),
      );
    }
    const r = calcularActividad(filas, { desde_s: T0, hasta_s: T0 + DIA, zona: UTC });
    expect(r.senales.map((s) => [s.salida, s.tipo])).toEqual([
      ["ventilador", "sin_parar"],
      ["calentador", "sin_encender"],
    ]);
    expect(r.senales[1].texto).toBe(
      "Calentador: no se encendió en todo el periodo, aunque la temperatura estuvo por debajo de su consigna durante 1 h.",
    );
    // Sin que su variable lo pidiera, no encenderse es lo normal.
    const tranquilo = filas.map((f) => ({ ...f, pide: { ...f.pide, calentador: 0 } }));
    expect(calcularActividad(tranquilo, { desde_s: T0, hasta_s: T0 + DIA, zona: UTC }).senales.map((s) => s.tipo)).toEqual(["sin_parar"]);
  });
});

describe("depósito y textos", () => {
  it("pasa las horas de atomizador del depósito a días al ritmo del periodo", () => {
    // 3 h de atomizador en 2 días con dato: 1,5 h al día; un depósito de 30 h dura 20 días.
    expect(duracionDelDeposito(30, 3 * 3_600, 2 * DIA)).toEqual({ horasAlDia: 1.5, dias: 20 });
    expect(duracionDelDeposito(null, 3_600, DIA)).toBeNull();
    expect(duracionDelDeposito(30, 0, DIA)).toBeNull();
  });

  it("escribe las estimaciones con su unidad y su dato de partida", () => {
    expect(textoEnergia(0.052)).toBe("52 Wh");
    expect(textoEnergia(1.234)).toBe("1,23 kWh");
    expect(textoAgua(0.45)).toBe("450 ml");
    expect(textoAgua(2.5)).toBe("2,50 L");
    const consumo = { ...consumoVacio(), atomizador_a: { potencia_w: 2.5, caudal_ml_h: 300 }, calentador: { potencia_w: 24, caudal_ml_h: null } };
    expect(datosDePartida(consumo)).toBe("Atomizador A a 2,5 W y 300 ml/h; Calentador a 24 W");
  });

  it("valida los números del formulario", () => {
    expect(leerPositivo("", 100, "Potencia")).toEqual({ ok: true, valor: null });
    expect(leerPositivo(" 2,5 ", 100, "Potencia")).toEqual({ ok: true, valor: 2.5 });
    expect(leerPositivo("0", 100, "Potencia").ok).toBe(false);
    expect(leerPositivo("abc", 100, "Potencia").ok).toBe(false);
    expect(leerPositivo("101", 100, "Potencia").ok).toBe(false);
  });
});

describe("reparto por cultivo", () => {
  it("parte cada estancia en ratos según los cultivos que compartían la caja", () => {
    const estancias = [
      // El 1 está en la caja 10 del día 0 al 4 y se traslada a la 20.
      { cultivo_id: 1, estacion_id: 10, desde: 0, hasta: 4 * DIA },
      { cultivo_id: 1, estacion_id: 20, desde: 4 * DIA, hasta: null },
      // El 2 comparte la caja 10 del día 2 al 6.
      { cultivo_id: 2, estacion_id: 10, desde: 2 * DIA, hasta: 6 * DIA },
      // El 3, en otra caja: no cuenta.
      { cultivo_id: 3, estacion_id: 30, desde: 0, hasta: null },
    ];
    expect(piezasDeCultivo(1, estancias, 0, 10 * DIA, 8 * DIA)).toEqual([
      { estacion_id: 10, desde_s: 0, hasta_s: 2 * DIA, compartida: 1 },
      { estacion_id: 10, desde_s: 2 * DIA, hasta_s: 4 * DIA, compartida: 2 },
      { estacion_id: 20, desde_s: 4 * DIA, hasta_s: 8 * DIA, compartida: 1 },
    ]);
    // Recortado al periodo pedido.
    expect(piezasDeCultivo(2, estancias, 3 * DIA, 5 * DIA, 8 * DIA)).toEqual([
      { estacion_id: 10, desde_s: 3 * DIA, hasta_s: 4 * DIA, compartida: 2 },
      { estacion_id: 10, desde_s: 4 * DIA, hasta_s: 5 * DIA, compartida: 1 },
    ]);
  });

  it("divide lo de cada rato entre los que lo compartían", () => {
    const total = (energia: number | null, agua: number | null) =>
      ({
        ...calcularActividad([], { desde_s: 0, hasta_s: 1, zona: UTC }).total,
        energia_kwh: energia,
        agua_l: agua,
        coste: energia === null ? null : energia * 0.5,
      });
    const r = repartirConsumo([
      { pieza: { estacion_id: 10, desde_s: 0, hasta_s: 1, compartida: 1 }, total: total(1, 2) },
      { pieza: { estacion_id: 10, desde_s: 1, hasta_s: 2, compartida: 2 }, total: total(1, null) },
    ]);
    expect(r.energia_kwh).toBeCloseTo(1.5);
    expect(r.agua_l).toBeCloseTo(2);
    expect(r.coste).toBeCloseTo(0.75);
    expect(r.compartido).toBe(true);
  });
});

describe("actividad desde la base", () => {
  let db: DatabaseSync;
  beforeEach(() => {
    db = abrirBaseDeDatos(":memory:");
    db.prepare("INSERT INTO estaciones (mac, nombre, direccion, origen) VALUES ('AA:BB:CC:DD:EE:01', 'caja1', 'x', 'manual')").run();
    db.prepare("INSERT INTO estaciones (mac, nombre, direccion, origen) VALUES ('AA:BB:CC:DD:EE:02', 'caja2', 'y', 'manual')").run();
  });
  afterEach(() => db.close());

  function insertar(estacion: number, ts: number, valores: Record<string, number | null>) {
    const columnas = ["estacion_id", "ts", ...Object.keys(valores)];
    db.prepare(`INSERT INTO lecturas (${columnas.join(", ")}) VALUES (${columnas.map(() => "?").join(", ")})`).run(
      estacion,
      ts,
      ...Object.values(valores),
    );
  }

  it("guarda la carga del ventilador con la potencia del PWM de cada sondeo", () => {
    const muestras = muestrasVacias();
    const estado = (encendido: boolean, potencia_pct?: number) =>
      ({
        actuadores: {
          atomizador_a: { instalado: true, encendido: false },
          atomizador_b: { instalado: true, encendido: false },
          ventilador: { instalado: true, encendido, potencia_pct },
          calentador: { instalado: false, encendido: false },
        },
      }) as unknown as EstadoEstacion;
    anotarMuestra(muestras, estado(true, 50));
    anotarMuestra(muestras, estado(true, 50));
    anotarMuestra(muestras, estado(true)); // firmware sin PWM: todo o nada
    anotarMuestra(muestras, estado(false, 0));
    const a = actividadDe(muestras);
    expect(a.ventilador).toBe(0.75);
    expect(a.ventilador_carga).toBeCloseTo(0.5);
    expect(a.calentador).toBeNull();
  });

  it("lee el consumo y el precio, y los guarda", () => {
    expect(leerConsumo(1, db)).toEqual(consumoVacio());
    const consumo = { ...consumoVacio(), ventilador: { potencia_w: 3.5, caudal_ml_h: 99 }, atomizador_a: { potencia_w: null, caudal_ml_h: 250 } };
    expect(guardarConsumo(1, consumo, db)).toBe(true);
    // El caudal del ventilador no se guarda.
    expect(leerConsumo(1, db).ventilador).toEqual({ potencia_w: 3.5, caudal_ml_h: null });
    expect(leerConsumo(1, db).atomizador_a).toEqual({ potencia_w: null, caudal_ml_h: 250 });
    expect(leerConsumo(2, db)).toEqual(consumoVacio());
    guardarConsumo(1, consumoVacio(), db);
    expect(db.prepare("SELECT COUNT(*) AS n FROM consumo_salidas").get()).toEqual({ n: 0 });
    expect(guardarConsumo(99, consumo, db)).toBe(false);

    expect(leerPrecioKwh(db)).toBeNull();
    guardarPrecioKwh(0.18, db);
    expect(leerPrecioKwh(db)).toBe(0.18);
    guardarPrecioKwh(null, db);
    expect(leerPrecioKwh(db)).toBeNull();
  });

  it("junta las horas resumidas que la retención dejó y los minutos que quedan", () => {
    // Un día entero por minuto, con el atomizador A una de cada cuatro filas; se resume y
    // se borran las 12 primeras horas (retención).
    for (let i = 0; i < 24 * 60; i++) {
      insertar(1, T0 + i * 60, {
        atomizador_a_on: i % 4 === 0 ? 1 : 0,
        ventilador_on: 1,
        ventilador_carga: 0.5,
        humedad_pct: 80,
        hr_objetivo_pct: 90,
        hr_banda_pct: 5,
      });
    }
    agregarHoras(1, T0, T0 + DIA, T0 + 2 * DIA, db);
    db.prepare("DELETE FROM lecturas WHERE ts < ?").run(T0 + 12 * 3_600);
    const filas = filasActividad(1, T0, T0 + DIA, db, { porMinuto: true });
    expect(filas.filter((f) => !f.minuto)).toHaveLength(12);
    expect(filas.filter((f) => f.minuto)).toHaveLength(12 * 60);

    guardarConsumo(1, { ...consumoVacio(), ventilador: { potencia_w: 10, caudal_ml_h: null }, atomizador_a: { potencia_w: null, caudal_ml_h: 600 } }, db);
    db.prepare("UPDATE estaciones SET deposito_horas = 12 WHERE id = 1").run();
    const r = actividadEstacion(1, T0, T0 + DIA, { db, zona: UTC });
    const a = r.total.salidas.atomizador_a;
    expect(a.encendido_s).toBeCloseTo(6 * 3_600);
    expect(a.ciclo).toBeCloseTo(0.25);
    expect(a.encendidos_parcial).toBe(true);
    // Solo los de la mitad que queda por minuto: uno de cada cuatro minutos.
    expect(a.encendidos).toBe(12 * 15);
    expect(r.recortado).toBe(true);
    // 24 h de ventilador al 50 % a 10 W = 0,12 kWh; 6 h de atomizador a 600 ml/h = 3,6 L.
    expect(r.total.energia_kwh).toBeCloseTo(0.12);
    expect(r.total.agua_l).toBeCloseTo(3.6);
    // La humedad estuvo todo el día por debajo de su banda.
    expect(a.pedido_s).toBe(DIA);
    // 6 h de atomizador al día con un depósito de 12 h: dos días.
    expect(r.deposito).toEqual({ horas: 12, horasAlDia: 6, dias: 2 });
  });

  it("reparte por cultivo lo de cada caja según sus estancias", () => {
    // Las dos cajas, con el calentador encendido todo el tiempo y 60 W cada una, dos días.
    for (const e of [1, 2]) {
      for (let i = 0; i < 2 * 24 * 60; i++) insertar(e, T0 + i * 60, { calentador_on: 1 });
      guardarConsumo(e, { ...consumoVacio(), calentador: { potencia_w: 60, caudal_ml_h: null } }, db);
    }
    const cultivo = (nombre: string, estacion: number) =>
      Number(
        db
          .prepare("INSERT INTO cultivos (estacion_id, nombre, especie, inicio) VALUES (?, ?, 'ostra', ?)")
          .run(estacion, nombre, T0).lastInsertRowid,
      );
    const a = cultivo("A", 1);
    const b = cultivo("B", 1);
    const estancia = (c: number, e: number, desde: number, hasta: number | null) =>
      db.prepare("INSERT INTO estancias (cultivo_id, estacion_id, desde, hasta) VALUES (?, ?, ?, ?)").run(c, e, desde, hasta);
    // A: caja 1 el primer día y caja 2 el segundo. B: caja 1 los dos días.
    estancia(a, 1, T0, T0 + DIA);
    estancia(a, 2, T0 + DIA, null);
    estancia(b, 1, T0, null);

    const ahora_s = T0 + 2 * DIA;
    const deA = consumoDeCultivo(a, { db, zona: UTC, ahora_s });
    // Día 1: mitad de 1,44 kWh (comparte la caja 1 con B); día 2: 1,44 kWh solo en la caja 2.
    expect(deA.energia_kwh).toBeCloseTo(0.72 + 1.44);
    expect(deA.compartido).toBe(true);
    const deB = consumoDeCultivo(b, { db, zona: UTC, ahora_s });
    expect(deB.energia_kwh).toBeCloseTo(0.72 + 1.44);
    // Entre los dos no pasan de lo que gastó la caja 1 más lo de A en la caja 2.
    expect((deA.energia_kwh ?? 0) + (deB.energia_kwh ?? 0)).toBeCloseTo(2 * 1.44 + 1.44);

    const enCaja1 = consumoPorCultivo(1, T0, T0 + 2 * DIA, { db, zona: UTC, ahora_s });
    expect(enCaja1.map((c) => [c.nombre, Number(c.energia_kwh?.toFixed(2))])).toEqual([
      ["A", 0.72],
      ["B", 2.16],
    ]);
  });
});

describe("bloque «Actividad»", () => {
  const filas = Array.from({ length: 3 * 24 * 60 }, (_, i) =>
    minuto(T0 + i * 60, { atomizador_a: i % 10 === 0 ? 1 : 0, ventilador: i % 60 < 15 ? 1 : 0 }),
  );
  const periodo = { desde_s: T0, hasta_s: T0 + 3 * DIA, zona: UTC };

  it("sin potencia ni caudal enseña solo los tiempos e invita a ponerlos", () => {
    const html = renderToStaticMarkup(
      createElement(BloqueActividad, { id: "a", actividad: calcularActividad(filas, periodo), enlaceConsumo: "/placas/1#consumo" }),
    );
    expect(html).toContain("data-sin-consumo");
    expect(html).toContain('href="/placas/1#consumo"');
    expect(html).not.toContain("≈");
    expect(html).not.toContain("Energía estimada por día");
    // Una gráfica de barras por salida con dato, y la tabla por día.
    expect([...html.matchAll(/data-grafica="([^"]+)"/g)].map((m) => m[1])).toEqual(["a-atomizador_a", "a-ventilador"]);
    expect(html).toContain("Ver cada día en una tabla");
    expect(html).toMatch(/<tr (?=[^>]*role="row")[^>]*data-salida-actividad="ventilador"><th (?=[^>]*scope="row")[^>]*role="rowheader">Ventilador<\/th><td[^>]*>18 h<\/td><td[^>]*><span>72<\/span><\/td><td[^>]*>25 %<\/td><td[^>]*>15 min<\/td>/);
  });

  it("con consumo, lo estimado va marcado y con su dato de partida", () => {
    const consumo = { ...consumoVacio(), ventilador: { potencia_w: 24, caudal_ml_h: null }, atomizador_a: { potencia_w: null, caudal_ml_h: 300 } };
    const html = renderToStaticMarkup(
      createElement(BloqueActividad, { id: "a", actividad: calcularActividad(filas, { ...periodo, consumo }) }),
    );
    // 18 h a 24 W = 0,43 kWh; 432 min de atomizador a 300 ml/h = 2,16 L.
    expect(html).toContain("≈ 0,43 kWh");
    expect(html).toMatch(/<small[^>]*data-dato-partida[^>]*>a 24 W a plena potencia, proporcional a la del PWM<\/small>/);
    expect(html).toMatch(/<small[^>]*data-dato-partida[^>]*>a 300 ml\/h<\/small>/);
    expect(html).toContain("Estimación del periodo:");
    expect(html).toContain("Energía estimada por día");
    expect(html).toContain("Agua estimada por día");
    // Sin precio, se invita a ponerlo en Sistema.
    expect(html).toContain('href="/sistema#consumo"');
  });

  it("sin datos de las salidas lo dice", () => {
    const html = renderToStaticMarkup(createElement(BloqueActividad, { id: "a", actividad: calcularActividad([], periodo) }));
    expect(html).toContain("data-actividad-vacia");
  });
});

describe("explorador: tipo actividad", () => {
  let db: DatabaseSync;
  beforeEach(() => {
    db = abrirBaseDeDatos(":memory:");
    db.prepare("INSERT INTO estaciones (mac, nombre, direccion, origen) VALUES ('AA:BB:CC:DD:EE:01', 'caja1', 'x', 'manual')").run();
  });
  afterEach(() => db.close());

  it("se pide con ?tipo=actividad y empieza en 30 días", () => {
    expect(leerEstado({ tipo: "actividad" }).tipo).toBe("actividad");
    expect(enlaceAGraficas({ estaciones: [1], rango: "7d", tipo: "actividad" })).toContain("tipo=actividad");
    const st = db.prepare("INSERT INTO lecturas (estacion_id, ts, calentador_on) VALUES (1, ?, 1)");
    for (let i = 0; i < 120; i++) st.run(T0 + i * 60);
    const ahora_s = T0 + 2 * DIA;
    const datos = cargarActividadExplorador({ tipo: "actividad", e: "1" }, { db, zona: UTC, ahora_s });
    expect(datos.visible.hasta_s - datos.visible.desde_s).toBe(30 * DIA);
    expect(datos.cajas).toHaveLength(1);
    expect(datos.cajas[0].actividad.total.salidas.calentador.encendido_s).toBe(7_200);
    const html = renderToStaticMarkup(createElement(SeccionActividad, { datos, zona: UTC }));
    expect(html).toContain('data-tipo="actividad"');
    expect(html).toContain('data-actividad-caja="1"');
    expect(html).toContain("2 h");
  });
});
