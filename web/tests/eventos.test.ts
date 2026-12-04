// Registro de eventos: tabla, paginación, transiciones que anota el recolector (con el
// simulador y un reloj simulado) y el cambio de consignas desde la acción del panel.

import type { DatabaseSync } from "node:sqlite";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CONSIGNAS_DE_FABRICA } from "@/lib/api-estacion/consignas";
import { valoresDesde } from "@/lib/consignas-formulario";
import { abrirBaseDeDatos } from "@/lib/db";
import { eliminarEstacion, guardarEstacion, type Estacion } from "@/lib/estaciones";
import { anotarCambioConsignas, anotarEvento, listarEventos, type Evento } from "@/lib/eventos";
import { Recolector } from "@/lib/recolector";
import { arrancarSimulador, type SimuladorEnMarcha } from "../simulador/estacion-simulada";

// La acción del panel usa la conexión compartida: en los tests, la base de cada test.
const compartida = vi.hoisted(() => ({ db: null as DatabaseSync | null }));
vi.mock("@/lib/db", async (original) => ({
  ...(await original<typeof import("@/lib/db")>()),
  db: () => compartida.db!,
}));
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));

const INICIO = Date.UTC(2026, 11, 1, 10, 0, 0);

let sim: SimuladorEnMarcha;
let db: DatabaseSync;
let reloj: number;
let recolector: Recolector;
let estacion: Estacion;

beforeEach(async () => {
  sim = await arrancarSimulador({ nombre: "caja1", host: "127.0.0.1", reloj: false });
  // Sin historial en la placa: el relleno de huecos tiene sus tests (relleno-historial.test.ts).
  sim.estacion.conHistorial = false;
  db = abrirBaseDeDatos(":memory:");
  compartida.db = db;
  estacion = guardarEstacion(sim.estacion.info(), `127.0.0.1:${sim.puerto}`, "manual", db).estacion;
  reloj = INICIO;
  recolector = new Recolector({ db, ahora: () => reloj, cliente: { timeoutMs: 1000 } });
});
afterEach(async () => {
  await sim.parar();
  db.close();
  compartida.db = null;
});

/** Eventos de la estación en orden de llegada, sin el de alta. */
function eventos(): Evento[] {
  return listarEventos(estacion.id, { porPagina: 1000 }, db)
    .eventos.filter((e) => e.tipo !== "alta")
    .reverse();
}
const tipos = () => eventos().map((e) => e.tipo);

/** `n` sondeos cada 10 s, avanzando a la vez la estación simulada y el reloj. */
async function sondeos(n: number, r: Recolector = recolector) {
  for (let i = 0; i < n; i++) {
    sim.estacion.paso(10);
    reloj += 10_000;
    await r.vuelta();
  }
}

/** Cambia la dirección de la estación en la tabla (el recolector la relee en cada vuelta). */
function direccion(d: string) {
  db.prepare("UPDATE estaciones SET direccion = ? WHERE id = ?").run(d, estacion.id);
}

describe("tabla y módulo de eventos", () => {
  it("el alta de una estación deja un evento", () => {
    const [alta] = listarEventos(estacion.id, {}, db).eventos;
    expect(alta).toMatchObject({ tipo: "alta", gravedad: "info", datos: { origen: "manual" } });
    expect(alta.mensaje).toMatch(/Dada de alta a mano/);
  });

  it("pagina del más nuevo al más viejo y ajusta la página pedida", () => {
    for (let i = 0; i < 120; i++) {
      anotarEvento(estacion.id, { tipo: "prueba", gravedad: "info", mensaje: `e${i}` }, 4_000_000_000 + i, db);
    }
    const p1 = listarEventos(estacion.id, { porPagina: 50 }, db);
    expect(p1).toMatchObject({ total: 121, pagina: 1, paginas: 3, porPagina: 50 });
    expect(p1.eventos).toHaveLength(50);
    expect(p1.eventos[0].mensaje).toBe("e119");
    const p3 = listarEventos(estacion.id, { pagina: 3, porPagina: 50 }, db);
    expect(p3.eventos).toHaveLength(21);
    expect(p3.eventos.at(-1)!.tipo).toBe("alta");
    // Sin solapes ni huecos entre páginas.
    const todos = [1, 2, 3].flatMap((pagina) => listarEventos(estacion.id, { pagina, porPagina: 50 }, db).eventos);
    expect(new Set(todos.map((e) => e.id)).size).toBe(121);
    expect(listarEventos(estacion.id, { pagina: 99, porPagina: 50 }, db).pagina).toBe(3);
    expect(listarEventos(estacion.id, { pagina: -1, porPagina: 50 }, db).pagina).toBe(1);
  });

  it("no anota nada de una estación que ya no existe y se borran con ella", () => {
    expect(anotarEvento(9999, { tipo: "prueba", gravedad: "info", mensaje: "x" }, 1, db)).toBeNull();
    anotarEvento(estacion.id, { tipo: "prueba", gravedad: "aviso", mensaje: "x", datos: { a: 1 } }, 4_000_000_000, db);
    expect(listarEventos(estacion.id, {}, db).eventos[0].datos).toEqual({ a: 1 });
    eliminarEstacion(estacion.id, db);
    expect((db.prepare("SELECT COUNT(*) AS n FROM eventos").get() as { n: number }).n).toBe(0);
  });

  it("rechaza una gravedad desconocida", () => {
    expect(() =>
      anotarEvento(estacion.id, { tipo: "x", gravedad: "rara" as "info", mensaje: "x" }, 1, db),
    ).toThrow();
  });
});

describe("transiciones que anota el recolector", () => {
  it("un fallo de sensor que dura varios sondeos da un evento de inicio y uno de fin", async () => {
    await recolector.vuelta();
    sim.estacion.fallar("sht45", true);
    await sondeos(6);
    sim.estacion.fallar("sht45", false);
    await sondeos(6);
    const fallos = eventos().filter((e) => e.tipo.startsWith("fallo_sensor"));
    expect(fallos.map((e) => e.tipo)).toEqual(["fallo_sensor_inicio", "fallo_sensor_fin"]);
    expect(fallos[0]).toMatchObject({ gravedad: "aviso", datos: { sensor: "sht45" } });
    expect(fallos[0].mensaje).toMatch(/^SHT45: /);
    expect(fallos[1]).toMatchObject({ gravedad: "info", datos: { sensor: "sht45", duracion_s: 60 } });
    expect(fallos[1].ts - fallos[0].ts).toBe(60);
  });

  it("desconexión y reconexión dan un evento cada una, aunque falle varios sondeos", async () => {
    await sondeos(2);
    direccion("127.0.0.1:1");
    await sondeos(6);
    direccion(`127.0.0.1:${sim.puerto}`);
    await sondeos(3);
    expect(tipos()).toEqual(["desconexion", "reconexion"]);
    const [caida, vuelta] = eventos();
    expect(caida.gravedad).toBe("grave");
    // Dos sondeos fallidos (25 s de umbral): no se anota con el primero.
    expect(caida.ts).toBe(INICIO / 1000 + 50);
    expect(vuelta).toMatchObject({ gravedad: "info", datos: { sin_respuesta_s: 70 } });
  });

  it("un fallo suelto no anota desconexión", async () => {
    await sondeos(2);
    direccion("127.0.0.1:1");
    await sondeos(1);
    direccion(`127.0.0.1:${sim.puerto}`);
    await sondeos(2);
    expect(tipos()).toEqual([]);
  });

  it("reiniciar el recolector no anota nada, ni con un sensor fallando", async () => {
    sim.estacion.fallar("scd40", true);
    await sondeos(3);
    expect(tipos()).toEqual([]);
    // La web se reinicia: un recolector nuevo con la misma base y la estación en marcha.
    const otro = new Recolector({ db, ahora: () => reloj, cliente: { timeoutMs: 1000 } });
    await sondeos(6, otro);
    expect(tipos()).toEqual([]);
  });

  it("tras reiniciar la web con la estación caída no anota nada hasta que vuelve", async () => {
    direccion("127.0.0.1:1");
    await sondeos(6);
    expect(tipos()).toEqual([]);
    direccion(`127.0.0.1:${sim.puerto}`);
    await sondeos(1);
    expect(tipos()).toEqual(["reconexion"]);
  });

  it("anota el reinicio de la estación y el cambio de firmware", async () => {
    // Sin el registro de arranques, el reinicio se ve por la bajada del uptime; con él, lo
    // anota el registro (arranques.test.ts).
    sim.estacion.conRegistro = false;
    await sondeos(2);
    sim.estacion.uptime_s = 3;
    const estadoReal = sim.estacion.estado.bind(sim.estacion);
    sim.estacion.estado = () => ({ ...estadoReal(), version: "9.9.9" });
    await sondeos(2);
    expect(tipos()).toEqual(["reinicio", "firmware"]);
    const [reinicio, firmware] = eventos();
    expect(reinicio.gravedad).toBe("aviso");
    expect(firmware.datos).toMatchObject({ nuevo: "9.9.9" });
    expect(firmware.mensaje).toMatch(/→ 9\.9\.9$/);
  });

  it("anota cuando un actuador llega a su tiempo máximo, una vez por vez", async () => {
    const estadoReal = sim.estacion.estado.bind(sim.estacion);
    let motivo = "en_consigna";
    sim.estacion.estado = () => {
      const e = estadoReal();
      e.actuadores.calentador = { ...e.actuadores.calentador, instalado: true, motivo, bloqueo_restante_s: 300 };
      return e;
    };
    await sondeos(1);
    motivo = "tiempo_maximo";
    await sondeos(3);
    motivo = "en_consigna";
    await sondeos(1);
    motivo = "tiempo_maximo";
    await sondeos(1);
    const maximos = eventos().filter((e) => e.tipo === "tiempo_maximo");
    expect(maximos).toHaveLength(2);
    expect(maximos[0]).toMatchObject({ gravedad: "aviso", datos: { actuador: "calentador" } });
    expect(maximos[0].mensaje).toMatch(/^Calentador: /);
  });

  it("anota que responde otra estación y cuando vuelve la correcta", async () => {
    await sondeos(1);
    const estadoReal = sim.estacion.estado.bind(sim.estacion);
    sim.estacion.estado = () => ({ ...estadoReal(), mac: "02:00:00:00:00:99" });
    await sondeos(4);
    sim.estacion.estado = estadoReal;
    await sondeos(1);
    expect(tipos()).toEqual(["otra_estacion", "otra_estacion_fin"]);
    expect(eventos()[0]).toMatchObject({ gravedad: "grave", datos: { mac: "02:00:00:00:00:99" } });
  });
});

describe("cambio de consignas", () => {
  it("anotarCambioConsignas guarda solo los campos cambiados, con anterior y nuevo", () => {
    const nuevas = structuredClone(CONSIGNAS_DE_FABRICA);
    expect(anotarCambioConsignas(estacion.id, CONSIGNAS_DE_FABRICA, nuevas, 4_000_000_000, db)).toBeNull();
    nuevas.humedad.objetivo_pct = 85;
    nuevas.co2.maximo_ppm = 1000;
    anotarCambioConsignas(estacion.id, CONSIGNAS_DE_FABRICA, nuevas, 4_000_000_000, db);
    const [e] = listarEventos(estacion.id, {}, db).eventos;
    expect(e).toMatchObject({
      tipo: "consignas",
      datos: {
        anterior: { "humedad.objetivo_pct": 90, "co2.maximo_ppm": 800 },
        nuevo: { "humedad.objetivo_pct": 85, "co2.maximo_ppm": 1000 },
      },
    });
    expect(Object.keys(e.datos!.nuevo as object)).toHaveLength(2);
    expect(e.mensaje).toBe("Consignas cambiadas desde la web: HR objetivo 90 → 85 %, CO₂ máximo 800 → 1000 ppm");
  });

  it("la acción del panel deja un evento con los valores anterior y nuevo", async () => {
    const { cambiarConsignas } = await import("@/app/estaciones/[id]/acciones");
    const original = CONSIGNAS_DE_FABRICA; // el simulador arranca con las de fábrica
    const datos = new FormData();
    datos.set("estacion_id", String(estacion.id));
    datos.set("original", JSON.stringify(original));
    for (const [ruta, valor] of Object.entries(valoresDesde(original))) datos.set(ruta, valor);
    datos.set("temperatura.objetivo_c", "23,5");
    const r = await cambiarConsignas(null, datos);
    expect(r.ok).toBe(true);
    const e = eventos().find((x) => x.tipo === "consignas")!;
    expect(e.datos).toEqual({
      anterior: { "temperatura.objetivo_c": original.temperatura.objetivo_c },
      nuevo: { "temperatura.objetivo_c": 23.5 },
    });
    expect(e.mensaje).toMatch(/Temperatura objetivo 21 → 23,5 °C/);
  });
});
