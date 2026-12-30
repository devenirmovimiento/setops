// ¿Puede esta caja con esta especie? (src/lib/encaje.ts y encaje-cajas.ts): el veredicto de cada
// variable con lo que la caja ha medido y con lo que se le pedía, los topes por construcción, los pocos
// datos, el mismo mes de otros años, lo que no cuenta (pausas, otro equipo), el orden de las cajas y
// cuántas consultas cuesta con 30 cajas y un año de datos.

import { DatabaseSync, StatementSync } from "node:sqlite";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { guardarFotoVista, registrarCambios } from "@/lib/composicion";
import { abrirBaseDeDatos } from "@/lib/db";
import type { EquipoClima } from "@/lib/encaje";
import { textoConseguido } from "@/lib/encaje";
import { encajeDeCajas, fasesEnLaCaja, olvidarEncaje, ordenarPorEncaje } from "@/lib/encaje-cajas";
import type { FaseEspecie } from "@/lib/especies";
import { equiposDeClima } from "@/lib/piezas-estacion";

const ZONA = "Europe/Madrid";
const HORA = 3_600;
const DIA = 86_400;
const AHORA = Date.UTC(2026, 11, 20, 11, 0) / 1000;

let db: DatabaseSync;
beforeEach(() => {
  db = abrirBaseDeDatos(":memory:");
});
afterEach(() => {
  vi.restoreAllMocks();
  db.close();
});

let macs = 0;
const estacion = (nombre: string): number =>
  Number(db.prepare("INSERT INTO estaciones (mac, nombre, direccion, origen) VALUES (?, ?, 'x', 'manual')").run(`AA:AA:AA:AA:AA:${++macs}`, nombre).lastInsertRowid);

interface Hora {
  t?: number;
  hr?: number;
  co2?: number;
  t_obj?: number | null;
  t_max?: number | null;
  hr_obj?: number | null;
  hr_max?: number | null;
  co2_max?: number | null;
}
/** Guarda una hora resumida cada hora de `[desde, hasta)`; `clima` recibe la hora UTC del día. */
function sembrar(id: number, desde: number, hasta: number, clima: (horaDelDia: number, ts: number) => Hora): void {
  const st = db.prepare(
    `INSERT INTO lecturas_hora (estacion_id, hora, minutos, temperatura_c_media, temperatura_c_min, temperatura_c_max, temperatura_c_n,
       humedad_pct_media, humedad_pct_min, humedad_pct_max, humedad_pct_n, co2_ppm_media, co2_ppm_min, co2_ppm_max, co2_ppm_n,
       t_objetivo_c_media, t_objetivo_c_n, t_banda_c_media, t_banda_c_n, t_maxima_c_media, hr_objetivo_pct_media, hr_objetivo_pct_n,
       hr_banda_pct_media, hr_banda_pct_n, hr_maxima_pct_media, co2_maximo_ppm_media, co2_maximo_ppm_n,
       atomizador_a_on_n, atomizador_b_on_n, ventilador_on_n, calentador_on_n)
     VALUES (?, ?, 60, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 60, 1, 60, ?, ?, 60, 3, 60, ?, ?, 60, 0, 0, 0, 0)`,
  );
  const trio = (v: number | undefined, d: number) => (v === undefined ? [null, null, null, 0] : [v, v - d, v + d, 60]);
  db.exec("BEGIN");
  for (let ts = Math.floor(desde / HORA) * HORA; ts < hasta; ts += HORA) {
    const h = clima((ts % DIA) / HORA, ts);
    st.run(id, ts, ...trio(h.t, 0.5), ...trio(h.hr, 2), ...trio(h.co2, 50), h.t_obj ?? null, h.t_max ?? null, h.hr_obj ?? null, h.hr_max ?? null, h.co2_max ?? null);
  }
  db.exec("COMMIT");
}
const ultimos = (id: number, dias: number, clima: Parameters<typeof sembrar>[3]) => sembrar(id, AHORA - dias * DIA, AHORA, clima);

const fase = (f: Partial<FaseEspecie>): FaseEspecie => ({ nombre: "Reposo", dias: null, temperatura: null, humedad: null, perfil: null, ...f });
const DE_SERIE: EquipoClima = { calor: true, frio: false, humedad: true, secado: false, extraccion: true, sensorCo2: true };

function encaje(id: number, f: Partial<FaseEspecie>, equipo: Partial<EquipoClima> = {}) {
  olvidarEncaje(db);
  return encajeDeCajas([fase(f)], [id], AHORA, ZONA, db, new Map([[id, { ...DE_SERIE, ...equipo }]])).get(id)!;
}
const variable = (...a: Parameters<typeof encaje>) => encaje(...a).variables[0];
/** De noche en Madrid en invierno: de 20 a 8, hora local. */
const esNoche = (h: number) => h >= 19 || h < 7;

describe("temperatura", () => {
  it("una caja que nunca baja de 21 °C no llega a unas noches de 12 °C, y lo dice", () => {
    const id = estacion("caja1");
    ultimos(id, 30, (h) => ({ t: esNoche(h) ? 21.5 : 23, t_obj: 22 }));
    const v = variable(id, { temperatura: { min: 20, max: 24 }, temperatura_noche: { min: 10, max: 14 } });
    expect(v).toMatchObject({ magnitud: "temperatura", veredicto: "no", ayuda: "frio", pide: "Reposo, de noche (10-14 °C)" });
    expect(v.motivo).toBe("sin aparato de frío no baja de la temperatura de la habitación: lo más frío que ha medido es 21 °C");
  });

  it("con aparato de frío y sin haberlo pedido nunca, no se sabe", () => {
    const id = estacion("caja1");
    ultimos(id, 30, () => ({ t: 21.5, t_obj: 22 }));
    const v = variable(id, { temperatura: { min: 10, max: 14 } }, { frio: true });
    expect(v).toMatchObject({ veredicto: "sin-datos", ayuda: null });
    expect(v.motivo).toContain("nunca se le ha pedido");
    // Tampoco subir a 28 °C, si la consigna ha sido siempre 22.
    expect(variable(id, { temperatura: { min: 27, max: 29 } })).toMatchObject({ veredicto: "sin-datos" });
    // Ni bajar a 17: el calentador la ha tenido a 22 todo el tiempo.
    const frio = estacion("caja2");
    ultimos(frio, 30, (h) => ({ t: h % 2 ? 21.2 : 22, t_obj: 22 }));
    expect(variable(frio, { temperatura: { min: 16, max: 18 } })).toMatchObject({ veredicto: "sin-datos" });
  });

  it("sin calentar se queda en la temperatura de la habitación: por debajo no llega", () => {
    const id = estacion("caja1");
    ultimos(id, 30, () => ({ t: 21.5, t_obj: 15 }));
    const v = variable(id, { temperatura: { min: 16, max: 18 } });
    expect(v).toMatchObject({ veredicto: "no", ayuda: "frio" });
    expect(v.motivo).toContain("sin calentar se ha quedado en 21,5 °C");
  });

  it("si se le ha pedido y no ha llegado, no llega; si lo clava, llega; si lo roza, justo", () => {
    const [floja, bien, justa] = ["floja", "bien", "justa"].map(estacion);
    ultimos(floja, 30, () => ({ t: 20, t_obj: 25 }));
    ultimos(bien, 30, (h) => (esNoche(h) ? { t: h === 19 ? 20 : 17, t_obj: 17 } : { t: 25, t_obj: 25 }));
    ultimos(justa, 30, (h) => ({ t: h % 2 ? 23.2 : 26.8, t_obj: 25 }));
    const pide = { temperatura: { min: 24, max: 26 } };
    expect(variable(floja, pide)).toMatchObject({ veredicto: "no", ayuda: "calentador", motivo: expect.stringContaining("solo ha estado dentro el 0 % del tiempo") });
    expect(variable(bien, { ...pide, temperatura_noche: { min: 16, max: 18 } })).toMatchObject({ veredicto: "llega" });
    expect(variable(justa, pide)).toMatchObject({ veredicto: "justo" });
  });

  it("con frío, 8 °C es el suelo aunque no haya histórico; sin él, los 15 °C de una habitación fresca", () => {
    const id = estacion("caja1");
    expect(variable(id, { temperatura: { min: 3, max: 8 } }, { frio: true })).toMatchObject({ veredicto: "no", motivo: expect.stringContaining("8 °C"), ayuda: null });
    expect(variable(id, { temperatura: { min: 10, max: 14 } })).toMatchObject({ veredicto: "no", ayuda: "frio" });
    expect(variable(id, { temperatura: { min: 10, max: 14 } }, { frio: null })).toMatchObject({ veredicto: "sin-datos" });
    // Una bodega que ya está a 12 °C puede, lleve lo que lleve.
    ultimos(id, 10, () => ({ t: 12 }));
    expect(variable(id, { temperatura: { min: 10, max: 14 } })).toMatchObject({ veredicto: "llega" });
  });

  it("dentro del ideal pero pasando del límite crítico, no pasa de justo", () => {
    const id = estacion("caja1");
    ultimos(id, 30, (h) => ({ t: h < 3 ? 33 : 24, t_obj: 24 }));
    expect(variable(id, { temperatura: { min: 22, max: 26 } })).toMatchObject({ veredicto: "llega" });
    expect(variable(id, { temperatura: { min: 22, max: 26 }, criticos: { temperatura: { min: 10, max: 30, aguante_min: null } } })).toMatchObject({ veredicto: "justo" });
  });
});

describe("humedad, VPD y CO₂", () => {
  it("más del 98 % no se le puede pedir", () => {
    const v = variable(estacion("caja1"), { humedad: { min: 99, max: 100 } });
    expect(v).toMatchObject({ veredicto: "no", ayuda: null });
    expect(v.motivo).toContain("98 %");
  });

  it("para decir que no baja la humedad hace falta habérselo pedido con un máximo", () => {
    const [sin, con] = ["sin", "con"].map(estacion);
    ultimos(sin, 30, () => ({ hr: 80, hr_obj: 50 }));
    ultimos(con, 30, () => ({ hr: 80, hr_obj: 50, hr_max: 58 }));
    const pide = { humedad: { min: 40, max: 60 } };
    expect(variable(sin, pide)).toMatchObject({ veredicto: "sin-datos" });
    expect(variable(con, pide)).toMatchObject({ veredicto: "no", ayuda: "deshumidificador" });
    expect(variable(con, pide, { secado: true })).toMatchObject({ veredicto: "no", ayuda: null });
  });

  it("sin atomizadores no sube de la de la habitación", () => {
    const id = estacion("caja1");
    ultimos(id, 30, () => ({ t: 22, hr: 45 }));
    expect(variable(id, { humedad: { min: 80, max: 90 } }, { humedad: false })).toMatchObject({ veredicto: "no", ayuda: "atomizadores" });
    expect(variable(id, { vpd: { min: 0.3, max: 0.6 } }, { humedad: false })).toMatchObject({ magnitud: "vpd", veredicto: "no", ayuda: "atomizadores" });
    expect(variable(id, { vpd: { min: 0.3, max: 0.6 } })).toMatchObject({ veredicto: "sin-datos" });
  });

  it("sin sensor de CO₂ no se sabe, y ayudaría uno", () => {
    const id = estacion("caja1");
    ultimos(id, 30, () => ({ co2: 1800, co2_max: 1000 }));
    const pide = { co2: { min: 400, max: 1000 } };
    expect(variable(id, pide, { sensorCo2: false })).toMatchObject({ veredicto: "sin-datos", ayuda: "sensor_co2" });
    expect(variable(id, pide)).toMatchObject({ veredicto: "no", ayuda: null });
    expect(variable(id, pide, { extraccion: false })).toMatchObject({ veredicto: "no", ayuda: "ventilador" });
  });
});

describe("de dónde salen los datos", () => {
  const PIDE = { temperatura: { min: 23, max: 25 } };

  it("con menos de 3 días lo dice", () => {
    const id = estacion("caja1");
    expect(variable(id, PIDE).motivo).toContain("todavía no hay datos");
    ultimos(id, 1, () => ({ t: 24, t_obj: 24 }));
    expect(variable(id, PIDE)).toMatchObject({ veredicto: "sin-datos", motivo: "solo hay 2 días de datos, y hacen falta 3" });
  });

  it("cuenta el mismo mes de otros años y no los demás meses", () => {
    const [mismo, otro] = ["mismo", "otro"].map(estacion);
    sembrar(mismo, Date.UTC(2025, 11, 5) / 1000, Date.UTC(2025, 11, 25) / 1000, () => ({ t: 24, t_obj: 24 }));
    sembrar(otro, Date.UTC(2026, 6, 5) / 1000, Date.UTC(2026, 6, 25) / 1000, () => ({ t: 24, t_obj: 24 }));
    expect(variable(mismo, PIDE)).toMatchObject({ veredicto: "llega" });
    expect(variable(otro, PIDE)).toMatchObject({ veredicto: "sin-datos" });
  });

  it("no cuentan las horas fuera de servicio ni lo de antes de montar otro equipo", () => {
    const [parada, nueva] = ["parada", "nueva"].map(estacion);
    for (const id of [parada, nueva]) ultimos(id, 30, () => ({ t: 18, t_obj: 24 }));
    expect(variable(parada, PIDE)).toMatchObject({ veredicto: "no" });
    db.prepare("INSERT INTO eventos (estacion_id, ts, tipo, gravedad, mensaje) VALUES (?, ?, 'fuera_de_servicio', 'info', 'x')").run(parada, AHORA - 29.9 * DIA);
    expect(variable(parada, PIDE)).toMatchObject({ veredicto: "sin-datos" });
    const calentador = (instalada: boolean) => ({ instalada, funcion: "calor" });
    registrarCambios(nueva, [{ elemento: "calentador", antes: calentador(false), despues: calentador(true) }] as never, "web", AHORA - DIA, db);
    expect(variable(nueva, PIDE).motivo).toContain("días de datos");
  });

  it("dice los percentiles, la diferencia entre día y noche y lo que oscila", () => {
    const id = estacion("caja1");
    ultimos(id, 30, (h) => (esNoche(h) ? { t: 18, t_obj: 18 } : { t: 24, t_obj: 24 }));
    const [c] = encaje(id, PIDE).conseguido;
    expect(c).toMatchObject({ p5: 18, p95: 24, oscila: 0.5 });
    expect(c.dia_noche).toBeCloseTo(6, 5);
    expect(textoConseguido(c)).toBe("Temperatura: de 18 a 24 °C casi siempre; 6 °C menos de noche; se aleja 0,5 °C de la consigna");
  });

  it("el equipo sale de la última composición vista; sin ella no se sabe", () => {
    const [vista, nunca] = ["vista", "nunca"].map(estacion);
    guardarFotoVista(vista, { calentador: { instalada: true, funcion: "calor" }, nevera: { instalada: true, funcion: "frio" } }, AHORA, db);
    const equipos = equiposDeClima([vista, nunca], db);
    expect(equipos.get(vista)).toMatchObject({ calor: true, frio: true, secado: false });
    expect(equipos.get(nunca)).toEqual({ calor: null, frio: null, humedad: null, secado: null, extraccion: null, sensorCo2: null });
  });
});

describe("las fases y el orden", () => {
  it("una fase que la receta pasa fuera de la caja no cuenta", () => {
    const especie = { fases: [fase({ nombre: "Crecimiento" }), fase({ nombre: "Reposo" })] };
    const de = (nombre: string, fuera: boolean) => ({ nombre, perfil: "x", fuera });
    const receta = { fases: [de("Crecimiento", false), de("Reposo", true)] } as never;
    expect(fasesEnLaCaja(especie, receta).map((f) => f.nombre)).toEqual(["Crecimiento"]);
    expect(fasesEnLaCaja(especie, null)).toHaveLength(2);
  });

  it("ordena por lo que no llega, lo que no se sabe y lo justo, con sitio primero", () => {
    const [fria, desconocida, buena, llena] = ["fria", "desconocida", "buena", "llena"].map(estacion);
    ultimos(fria, 10, () => ({ t: 18, t_obj: 24 }));
    for (const id of [buena, llena]) ultimos(id, 10, () => ({ t: 24, t_obj: 24 }));
    const cajas = [fria, desconocida, llena, buena].map((id) => ({ id, libre: id !== llena }));
    const encajes = encajeDeCajas([fase({ temperatura: { min: 23, max: 25 } })], cajas.map((c) => c.id), AHORA, ZONA, db);
    expect(ordenarPorEncaje(cajas, encajes).map((c) => c.id)).toEqual([buena, desconocida, fria, llena]);
    // Una especie sin límites no dice nada, y no cambia el orden.
    expect(encajeDeCajas([fase({})], cajas.map((c) => c.id), AHORA, ZONA, db).size).toBe(0);
    expect(ordenarPorEncaje(cajas, new Map())).toEqual(cajas);
  });
});

describe("con muchas cajas", () => {
  it("30 cajas con un año de datos cuestan las mismas consultas que dos, y ninguna la segunda vez", { timeout: 60_000 }, () => {
    const ids = Array.from({ length: 30 }, (_, i) => estacion(`caja${i + 1}`));
    for (const id of ids) sembrar(id, AHORA - 396 * DIA, AHORA, (h) => ({ t: 20 + (h % 5), hr: 80 + (h % 7), co2: 800, t_obj: 22, hr_obj: 85, co2_max: 1000 }));
    let consultas = 0;
    for (const metodo of ["get", "all"] as const) {
      const original = StatementSync.prototype[metodo] as (...a: unknown[]) => unknown;
      vi.spyOn(StatementSync.prototype, metodo).mockImplementation(function (this: StatementSync, ...a: unknown[]) {
        consultas++;
        return original.apply(this, a) as never;
      } as never);
    }
    const contar = (lista: number[]) => {
      consultas = 0;
      expect(encajeDeCajas([fase({ temperatura: { min: 20, max: 24 }, humedad: { min: 80, max: 90 } })], lista, AHORA, ZONA, db).size).toBe(lista.length);
      return consultas;
    };
    const dos = contar(ids.slice(0, 2));
    const todas = contar(ids);
    expect(todas).toBe(dos);
    expect(todas).toBeLessThanOrEqual(4);
    // La segunda vez, solo la composición de las que no han respondido.
    expect(contar(ids)).toBeLessThanOrEqual(1);
  });
});
