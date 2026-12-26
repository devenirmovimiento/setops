// Dos procesos de la web sobre la misma SQLite (despliegue rodante): solo uno sondea,
// guarda lecturas y evalúa alertas; si se para, el otro toma el relevo en menos de un
// minuto. Cada «proceso» es un Recolector con su propia conexión al mismo archivo.

import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import type { DatabaseSync } from "node:sqlite";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MotorAlertas, alertasActivas } from "@/lib/alertas";
import { abrirBaseDeDatos } from "@/lib/db";
import { guardarEstacion, type Estacion } from "@/lib/estaciones";
import { CADUCIDAD_LIDER_MS, liderActual, soltarLiderazgo, tomarLiderazgo } from "@/lib/lider";
import { RECURSO_RECOLECTOR, Recolector } from "@/lib/recolector";
import { arrancarSimulador, type SimuladorEnMarcha } from "../simulador/estacion-simulada";

const INICIO = Date.UTC(2026, 11, 1, 10, 0, 0);
const TELEGRAM = { SETOPS_TELEGRAM_TOKEN: "123456:ABC-secreto", SETOPS_TELEGRAM_CHAT: "-100200300" };

let dir: string;
let ruta: string;
let sim: SimuladorEnMarcha;
let reloj: number;
let estacion: Estacion;
const conexiones: DatabaseSync[] = [];

/** Una conexión nueva al mismo archivo, como la de otro proceso. */
function conexion(): DatabaseSync {
  const c = abrirBaseDeDatos(ruta);
  conexiones.push(c);
  return c;
}

interface Proceso {
  recolector: Recolector;
  db: DatabaseSync;
  /** Peticiones a la estación y a Telegram de este proceso. */
  sondeos: () => number;
  telegramas: string[];
}

function proceso(nombre: string, env: Record<string, string> = {}): Proceso {
  const db = conexion();
  let sondeos = 0;
  const telegramas: string[] = [];
  const fetchEstacion = ((entrada: Parameters<typeof fetch>[0], init?: RequestInit) => {
    if (String(entrada).includes("/api/estado")) sondeos++;
    return fetch(entrada, init);
  }) as typeof fetch;
  const fetchCanales = (async (_url: Parameters<typeof fetch>[0], init?: RequestInit) => {
    telegramas.push(String(init?.body ?? ""));
    return new Response("{}");
  }) as typeof fetch;
  const alertas = new MotorAlertas({
    db,
    ahora: () => reloj,
    env: { ...TELEGRAM, SETOPS_ALERTA_SENSOR_MIN: "0", SETOPS_ALERTA_AGRUPAR_S: "0", ...env },
    fetch: fetchCanales,
  });
  const recolector = new Recolector({
    db,
    ahora: () => reloj,
    cliente: { timeoutMs: 1000, fetch: fetchEstacion },
    alertas,
    liderazgo: true,
    instancia: nombre,
  });
  return { recolector, db, sondeos: () => sondeos, telegramas };
}

/** Una vuelta de cada proceso que siga en marcha, 10 s después de la anterior. */
async function vueltas(procesos: Proceso[], cuantas: number) {
  for (let i = 0; i < cuantas; i++) {
    sim.estacion.paso(10);
    reloj += 10_000;
    for (const p of procesos) await p.recolector.vuelta();
    // Los avisos salen sin que la vuelta los espere: se les da un respiro.
    await new Promise((r) => setTimeout(r, 5));
  }
}

const lecturas = (db: DatabaseSync) =>
  db.prepare("SELECT ts FROM lecturas WHERE estacion_id = ? ORDER BY ts").all(estacion.id) as { ts: number }[];

beforeEach(async () => {
  dir = mkdtempSync(path.join(process.env.TMPDIR ?? tmpdir(), "setops-lider-"));
  ruta = path.join(dir, "setops.db");
  sim = await arrancarSimulador({ nombre: "caja1", host: "127.0.0.1", reloj: false });
  // Sin historial en la placa: el relleno de huecos tiene sus tests (relleno-historial.test.ts).
  sim.estacion.conHistorial = false;
  estacion = guardarEstacion(sim.estacion.info(), `127.0.0.1:${sim.puerto}`, "manual", conexion()).estacion;
  reloj = INICIO;
  vi.spyOn(console, "info").mockImplementation(() => {});
});
afterEach(async () => {
  await sim.parar();
  for (const c of conexiones.splice(0)) c.close();
  rmSync(dir, { recursive: true, force: true });
  vi.restoreAllMocks();
});

describe("cerrojo", () => {
  it("solo lo tiene uno; lo renueva el suyo y otro lo toma cuando caduca o se suelta", () => {
    const db = conexion();
    expect(tomarLiderazgo(db, "r", "a", INICIO)).toBe(true);
    expect(tomarLiderazgo(db, "r", "b", INICIO + 1)).toBe(false);
    expect(tomarLiderazgo(db, "r", "a", INICIO + 20_000)).toBe(true);
    expect(tomarLiderazgo(db, "r", "b", INICIO + 20_000 + CADUCIDAD_LIDER_MS)).toBe(false);
    expect(liderActual(db, "r", INICIO + 20_000 + CADUCIDAD_LIDER_MS)).toMatchObject({ instancia: "a" });
    expect(tomarLiderazgo(db, "r", "b", INICIO + 20_001 + CADUCIDAD_LIDER_MS)).toBe(true);
    expect(liderActual(db, "r", INICIO + 20_001 + CADUCIDAD_LIDER_MS)).toMatchObject({ instancia: "b" });
    soltarLiderazgo(db, "r", "a"); // No es suyo: no lo suelta.
    expect(tomarLiderazgo(db, "r", "a", INICIO + 30_000 + CADUCIDAD_LIDER_MS)).toBe(false);
    soltarLiderazgo(db, "r", "b");
    expect(liderActual(db, "r", INICIO + 30_000 + CADUCIDAD_LIDER_MS)).toBeNull();
    expect(tomarLiderazgo(db, "r", "a", INICIO + 30_000 + CADUCIDAD_LIDER_MS)).toBe(true);
  });
});

describe("dos recolectores sobre la misma base", () => {
  it("solo uno sondea, guarda lecturas y notifica; el otro toma el relevo en menos de un minuto", async () => {
    const viejo = proceso("viejo");
    await vueltas([viejo], 3);
    const nuevo = proceso("nuevo");
    // Un fallo de sensor que alerta al momento: activación y resolución, una vez cada una.
    sim.estacion.fallar("sht45", true);
    await vueltas([viejo, nuevo], 6);
    sim.estacion.fallar("sht45", false);
    await vueltas([viejo, nuevo], 6);

    expect(viejo.recolector.esLider()).toBe(true);
    expect(nuevo.recolector.esLider()).toBe(false);
    expect(nuevo.sondeos()).toBe(0);
    expect(viejo.sondeos()).toBe(15);
    // 150 s desde 10:00:10: una lectura por minuto (10:00, 10:01 y 10:02), sin repetidas.
    const ts = lecturas(viejo.db).map((l) => l.ts);
    expect(ts).toHaveLength(3);
    expect(new Set(ts.map((t) => Math.floor(t / 60))).size).toBe(3);
    expect(viejo.telegramas).toHaveLength(2);
    expect(nuevo.telegramas).toHaveLength(0);
    const alertas = viejo.db.prepare("SELECT estado FROM alertas").all();
    expect(alertas).toEqual([{ estado: "resuelta" }]);

    // El viejo se cuelga sin soltar el cerrojo: el nuevo lo toma en cuanto caduca.
    let relevoEn: number | null = null;
    const parada = reloj;
    for (let i = 0; i < 6 && relevoEn === null; i++) {
      await vueltas([nuevo], 1);
      if (nuevo.recolector.esLider()) relevoEn = reloj - parada;
    }
    expect(relevoEn).not.toBeNull();
    expect(relevoEn!).toBeLessThan(60_000);
    expect(liderActual(nuevo.db, RECURSO_RECOLECTOR, reloj)).toMatchObject({ instancia: "nuevo" });

    // Sigue el histórico sin repetir minutos y sin volver a notificar lo ya notificado.
    await vueltas([nuevo], 12);
    const despues = lecturas(nuevo.db).map((l) => l.ts);
    expect(new Set(despues.map((t) => Math.floor(t / 60))).size).toBe(despues.length);
    expect(despues.length).toBeGreaterThan(ts.length + 1);
    expect(nuevo.telegramas).toHaveLength(0);
    expect(nuevo.sondeos()).toBeGreaterThan(0);
  });

  it("con reglas distintas en cada proceso, las alertas no parpadean", async () => {
    // El incidente: el viejo con la regla de sensor encendida y el nuevo con ella apagada.
    const viejo = proceso("viejo");
    const nuevo = proceso("nuevo", { SETOPS_ALERTA_SENSOR_MIN: "no" });
    sim.estacion.fallar("sht45", true);
    await vueltas([viejo, nuevo], 12);
    expect(alertasActivas(estacion.id, viejo.db)).toMatchObject([{ regla: "fallo_sensor", clave: "sht45" }]);
    expect(viejo.db.prepare("SELECT COUNT(*) AS n FROM alertas").get()).toEqual({ n: 1 });
    expect(viejo.telegramas).toHaveLength(1);
    expect(nuevo.telegramas).toHaveLength(0);
  });

  it("al parar, el que sondea suelta el cerrojo y el otro sigue en la vuelta siguiente", async () => {
    const viejo = proceso("viejo");
    const nuevo = proceso("nuevo");
    await vueltas([viejo, nuevo], 2);
    expect(nuevo.recolector.esLider()).toBe(false);
    viejo.recolector.parar();
    await vueltas([nuevo], 1);
    expect(nuevo.recolector.esLider()).toBe(true);
  });

  it("el que espera enseña el estado en sus páginas sin escribir lecturas ni eventos", async () => {
    const viejo = proceso("viejo");
    const nuevo = proceso("nuevo");
    await vueltas([viejo, nuevo], 1);
    const antes = {
      lecturas: lecturas(viejo.db).length,
      eventos: viejo.db.prepare("SELECT COUNT(*) AS n FROM eventos").get(),
    };
    sim.estacion.fallar("sht45", true);
    for (let i = 0; i < 3; i++) {
      reloj += 30_000;
      sim.estacion.paso(30);
      const { conexion: estado } = await nuevo.recolector.instantanea(estacion);
      expect(estado).toBe("conectada");
      // El viejo sigue renovando el cerrojo, pero sin sondear en este rato.
      tomarLiderazgo(viejo.db, RECURSO_RECOLECTOR, "viejo", reloj);
    }
    expect(nuevo.sondeos()).toBe(3);
    expect(lecturas(viejo.db)).toHaveLength(antes.lecturas);
    expect(viejo.db.prepare("SELECT COUNT(*) AS n FROM eventos").get()).toEqual(antes.eventos);
  });

  it("avisa al acabar cada vuelta de si este proceso sondeó (lo usa el publicador de MQTT)", async () => {
    const viejo = proceso("viejo");
    const nuevo = proceso("nuevo");
    const avisos: string[] = [];
    viejo.recolector.alTerminarVuelta((s) => avisos.push(`viejo:${s}`));
    const dejar = nuevo.recolector.alTerminarVuelta((s) => avisos.push(`nuevo:${s}`));
    nuevo.recolector.alTerminarVuelta(() => {
      throw new Error("un oyente que falla no para nada");
    });
    vi.spyOn(console, "warn").mockImplementation(() => {});
    await vueltas([viejo, nuevo], 1);
    expect(avisos).toEqual(["viejo:true", "nuevo:false"]);
    viejo.recolector.parar();
    await vueltas([nuevo], 1);
    expect(avisos.at(-1)).toBe("nuevo:true");
    dejar();
    await vueltas([nuevo], 1);
    expect(avisos).toHaveLength(3);
  });
});
