// La alerta grave por límite crítico de la especie (`limite_critico`, src/lib/alertas.ts y
// src/lib/limites-caja.ts): su espera, con el lazo apagado, con varios cultivos, sin mensajes
// repetidos con la de consigna, en pausa, sin datos, fuera de servicio y tras reiniciar la web.

import type { DatabaseSync } from "node:sqlite";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CRITICO_POR_DEFECTO_MS, MotorAlertas, alertasActivas, alertasResueltas, configuracionAlertas } from "@/lib/alertas";
import { callarRegla, esReglaCallable } from "@/lib/alertas-calladas";
import { listaAlertas } from "@/lib/api-v1";
import { CONSIGNAS_DE_FABRICA } from "@/lib/api-estacion/consignas";
import type { EstadoEstacion } from "@/lib/api-estacion/tipos";
import { centroAlertas } from "@/lib/centro-alertas";
import { anotar, cerrarCultivo, crearCultivo, sacarDeLaCaja } from "@/lib/cultivos";
import { abrirBaseDeDatos } from "@/lib/db";
import { ESPECIES, type FaseEspecie } from "@/lib/especies";
import { guardarEspecie } from "@/lib/especies-propias";
import { guardarEstacion, type Estacion } from "@/lib/estaciones";
import { anotarEvento } from "@/lib/eventos";
import { faseDeEspecie, frenteAlCritico } from "@/lib/limites-caja";
import { conexionDe, type EstadoVivo } from "@/lib/recolector";
import { detalleAlerta } from "@/lib/titulo-alerta";
import { EstacionSimulada } from "../simulador/estacion-simulada";

const INICIO = Date.UTC(2026, 11, 1, 10, 0, 0);
const PASO = 10_000;
const MIN = 60_000;
const SIN_MANTENIMIENTO = { SETOPS_MANTENIMIENTO_CALIBRACION_DIAS: "no", SETOPS_MANTENIMIENTO_LIMPIEZA_DIAS: "no" };

let db: DatabaseSync;
let reloj: number;
let estacion: Estacion;
let sim: EstacionSimulada;
let vivo: EstadoVivo;
let mensajes: { titulo: string; tipo: string; gravedad: string; mensaje: string }[];

beforeEach(() => {
  db = abrirBaseDeDatos(":memory:");
  sim = new EstacionSimulada({ nombre: "caja1", aleatorio: () => 0.5 });
  estacion = guardarEstacion(sim.info(), "10.0.0.9", "manual", db).estacion;
  reloj = INICIO;
  mensajes = [];
  vivo = {
    estacionId: estacion.id,
    estado: null,
    consignas: structuredClone(CONSIGNAS_DE_FABRICA),
    ultimaRespuesta: null,
    consignasLeidas: null,
    ultimoIntento: null,
    error: null,
    avisoGrave: null,
  };
  vi.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => {
  db.close();
  vi.restoreAllMocks();
});

type Cambios = Partial<EstadoEstacion["control"]> & { pausa?: boolean; fuera?: boolean };

function estado({ pausa, fuera, ...control }: Cambios = {}): EstadoEstacion {
  const e = sim.estado();
  e.uptime_s = 86_400;
  e.fallos = [];
  e.control = { humedad_pct: 90, temperatura_c: 21, co2_ppm: 700, ...control };
  if (pausa) e.pausa = { activa: true, restante_s: 600 } as EstadoEstacion["pausa"];
  if (fuera) e.fuera_de_servicio = true;
  return e;
}

const motorCon = (env: Record<string, string> = {}) =>
  new MotorAlertas({
    db,
    ahora: () => reloj,
    env: { ...SIN_MANTENIMIENTO, SETOPS_WEBHOOK_URL: "http://10.0.0.5/gancho", SETOPS_ALERTA_AGRUPAR_S: "0", SETOPS_ALERTA_REPETIR_H: "2", ...env },
    fetch: (async (_url: unknown, init?: RequestInit) => {
      mensajes.push(JSON.parse(String(init?.body)));
      return new Response("ok");
    }) as typeof fetch,
  });

/** Vueltas cada 10 s durante `minutos`; `null`, la caja no responde. */
async function durante(motor: MotorAlertas, minutos: number, cambios: Cambios | null = {}) {
  for (let t = 0; t < minutos * MIN; t += PASO) {
    reloj += PASO;
    vivo.ultimoIntento = reloj;
    if (cambios) Object.assign(vivo, { estado: estado(cambios), ultimaRespuesta: reloj, error: null });
    else vivo.error = "sin respuesta";
    motor.evaluar([{ estacion, vivo, conexion: conexionDe(vivo, reloj) }], reloj);
    await motor.despachar(reloj);
  }
}

const s = () => Math.floor(reloj / 1000);
const reglas = () => alertasActivas(estacion.id, db).map((a) => a.regla).sort();
const criticas = () => alertasActivas(estacion.id, db).filter((a) => a.regla === "limite_critico");

const fase = (nombre: string, criticos?: FaseEspecie["criticos"], perfil: string | null = null): FaseEspecie => ({
  nombre,
  dias: null,
  temperatura: null,
  humedad: null,
  perfil,
  ...(criticos ? { criticos } : {}),
});
const FRIO = { temperatura: { min: 10, max: 32, aguante_min: 60 } };
const especie = (nombre: string, ...fases: FaseEspecie[]) =>
  guardarEspecie({ nombre, cientifico: "", tipo: "planta", notas: { dificultad: null }, fases }, null, db);
const cultivo = (nombre: string, deEspecie: string) =>
  crearCultivo(estacion.id, { nombre, especie: deEspecie, tipo: "planta", inicio: Math.floor(INICIO / 1000) - 86_400 }, db);

describe("salta y se resuelve", () => {
  it("a los minutos que aguanta la fase, grave, con el cultivo, el valor y el límite; y se resuelve con margen", async () => {
    especie("Orquídea", fase("Inducción", FRIO));
    cultivo("Orquídea 1", "Orquídea");
    const motor = motorCon({ SETOPS_ALERTA_CONSIGNA_MIN: "no" });
    await durante(motor, 60, { temperatura_c: 8.5 });
    expect(reglas()).toEqual([]);
    await durante(motor, 1, { temperatura_c: 8.5 });
    expect(criticas()).toMatchObject([{ gravedad: "grave", titulo: "temperatura fuera del límite crítico de «Orquídea 1»" }]);
    const { titulo, mensaje } = criticas()[0];
    expect(mensaje).toBe("Temperatura 8,5 °C, por debajo del límite crítico de «Orquídea 1»: 10 °C en la fase «Inducción», que aguanta 1 h");
    expect(detalleAlerta(titulo, mensaje)).toMatch(/^8,5 °C, por debajo/);
    expect(mensajes).toMatchObject([{ tipo: "activada", gravedad: "grave" }]);
    // La ven el centro de alertas y la API como cualquier otra grave.
    expect(centroAlertas(s(), db).pendientes[0].regla).toBe("limite_critico");
    expect(listaAlertas(reloj, db).resumen).toMatchObject({ activas: 1, graves: 1 });
    // Dentro, pero sin el margen: sigue.
    await durante(motor, 5, { temperatura_c: 10.3 });
    expect(criticas()).toHaveLength(1);
    await durante(motor, 1, { temperatura_c: 10.6 });
    expect(criticas()).toEqual([]);
    expect(mensajes.map((m) => m.tipo)).toEqual(["activada", "resuelta"]);
  });

  it("también con el lazo de esa variable apagado, y con el VPD, que no tiene consigna", async () => {
    especie("Helecho", fase("Crecimiento", { humedad: { min: 85, max: null, aguante_min: 20 }, vpd: { min: null, max: 0.6, aguante_min: 40 } }));
    cultivo("Helecho", "Helecho");
    vivo.consignas!.humedad.regular = false;
    const motor = motorCon();
    await durante(motor, 21, { humedad_pct: 60 });
    expect(criticas().map((a) => a.clave.split(":")[0])).toEqual(["humedad"]);
    await durante(motor, 21, { humedad_pct: 60 });
    expect(criticas().map((a) => a.clave.split(":")[0])).toEqual(["humedad", "vpd"]);
    expect(reglas()).toEqual(["limite_critico", "limite_critico"]);
    expect(criticas()[1].titulo).toBe("VPD fuera del límite crítico de «Helecho»");
  });

  it("si la fase no dice cuánto aguanta, SETOPS_ALERTA_CRITICO_MIN (15); `no` la apaga entera, y no se puede callar", async () => {
    expect(CRITICO_POR_DEFECTO_MS).toBe(15 * MIN);
    expect(configuracionAlertas({ SETOPS_ALERTA_CRITICO_MIN: "5" }).config.criticoMs).toBe(5 * MIN);
    expect(configuracionAlertas({ SETOPS_ALERTA_CRITICO_MIN: "mucho" })).toMatchObject({ config: { criticoMs: 15 * MIN }, avisos: [expect.stringContaining("SETOPS_ALERTA_CRITICO_MIN")] });
    especie("Orquídea", fase("Inducción", { temperatura: { min: 10, max: null, aguante_min: null } }));
    cultivo("Orquídea 1", "Orquídea");
    const motor = motorCon();
    await durante(motor, 15, { temperatura_c: 5 });
    expect(reglas()).toEqual([]);
    await durante(motor, 1, { temperatura_c: 5 });
    expect(reglas()).toEqual(["limite_critico"]);
    expect(criticas()[0].mensaje).not.toContain("aguanta");
    expect(esReglaCallable("limite_critico")).toBe(false);
    expect(callarRegla(estacion.id, "limite_critico", { ahora_s: s(), db })).toMatchObject({ ok: false });
    await durante(motorCon({ SETOPS_ALERTA_CRITICO_MIN: "no" }), 1, { temperatura_c: 5 });
    expect(criticas()).toEqual([]);
  });
});

describe("todos los cultivos de la caja, no solo el que manda", () => {
  it("avisa del que no manda, junta los de la misma especie y fase, y deja de avisar al cerrarlos", async () => {
    especie("Resistente", fase("Crecimiento", { temperatura: { min: 2, max: null, aguante_min: 5 } }));
    especie("Orquídea", fase("Inducción", FRIO));
    expect(cultivo("Manda", "Resistente").manda).toBe(1);
    db.prepare("UPDATE estaciones SET plazas = 4 WHERE id = ?").run(estacion.id);
    const a = cultivo("Orquídea 1", "Orquídea");
    const b = cultivo("Orquídea 2", "Orquídea");
    expect([a.manda, b.manda]).toEqual([0, 0]);
    const motor = motorCon();
    await durante(motor, 61, { temperatura_c: 8 });
    expect(criticas()).toHaveLength(1);
    expect(criticas()[0].titulo).toContain("«Orquídea 1» y «Orquídea 2»");
    cerrarCultivo(a.id, s(), db);
    await durante(motor, 1, { temperatura_c: 8 });
    expect(criticas()).toHaveLength(1);
    cerrarCultivo(b.id, s(), db);
    await durante(motor, 1, { temperatura_c: 8 });
    expect(criticas()).toEqual([]);
  });

  it("el que pasa su fase fuera de la caja no cuenta: el clima de la caja no es el suyo", async () => {
    especie("Orquídea", fase("Inducción", { temperatura: { min: 10, max: null, aguante_min: 5 } }));
    const c = cultivo("Orquídea 1", "Orquídea");
    const motor = motorCon();
    db.prepare("UPDATE cultivos SET fuera_desde = ? WHERE id = ?").run(s(), c.id);
    await durante(motor, 10, { temperatura_c: 8 });
    expect(criticas()).toEqual([]);
    db.prepare("UPDATE cultivos SET fuera_desde = NULL WHERE id = ?").run(c.id);
    await durante(motor, 10, { temperatura_c: 8 });
    expect(criticas()).toHaveLength(1);
  });

  it("el que está fuera de la caja (un reposo en la ventana) no cuenta: al sacarlo, se resuelve", async () => {
    especie("Orquídea", fase("Inducción", FRIO));
    const { id } = cultivo("Orquídea 1", "Orquídea");
    const motor = motorCon({ SETOPS_ALERTA_CONSIGNA_MIN: "no" });
    await durante(motor, 61, { temperatura_c: 8.5 });
    expect(criticas()).toHaveLength(1);
    sacarDeLaCaja(id, s(), db);
    await durante(motor, 61, { temperatura_c: 8.5 });
    expect(criticas()).toEqual([]);
  });

  it("los límites son los de la fase en curso: al pasar a otra que aguanta el frío, se resuelve", async () => {
    especie("Orquídea", fase("Inducción", { temperatura: { min: 10, max: null, aguante_min: 5 } }), fase("Reposo", { temperatura: { min: 2, max: null, aguante_min: 5 } }));
    const c = cultivo("Orquídea 1", "Orquídea");
    const motor = motorCon();
    // Sin fase anotada no se sabe en cuál de las dos está.
    await durante(motor, 10, { temperatura_c: 6 });
    expect(criticas()).toEqual([]);
    anotar(c.id, { ts: s(), tipo: "fase", texto: "Inducción" }, db);
    await durante(motor, 6, { temperatura_c: 6 });
    expect(criticas()).toHaveLength(1);
    anotar(c.id, { ts: s(), tipo: "fase", texto: "Reposo" }, db);
    await durante(motor, 1, { temperatura_c: 6 });
    expect(criticas()).toEqual([]);
  });
});

describe("no repite mensaje con la de consigna", () => {
  const preparar = (aguante_min: number) => {
    especie("Orquídea", fase("Inducción", { temperatura: { min: 10, max: 32, aguante_min } }));
    cultivo("Orquídea 1", "Orquídea");
  };
  const titulos = () => mensajes.map((m) => `${m.tipo}: ${m.titulo}`);
  const GRAVE = "caja1: temperatura fuera del límite crítico de «Orquídea 1»";

  it.each([10, 30])("la crítica a los %i min: la de consigna ni salta, ni se recuerda, ni se resuelve", async (aguante) => {
    preparar(aguante);
    const motor = motorCon();
    await durante(motor, 125 + aguante, { temperatura_c: 8 });
    expect(reglas()).toEqual(["limite_critico"]);
    await durante(motor, 1, { temperatura_c: 21 });
    expect(reglas()).toEqual([]);
    expect(titulos()).toEqual([`activada: ${GRAVE}`, `recordatorio: ${GRAVE.replace("caja1: ", "caja1: sigue — ")}`, `resuelta: ${GRAVE.replace("caja1: ", "caja1: resuelto — ")}`]);
  });

  it("si la de consigna salió antes, la crítica llega y desde ahí solo habla ella", async () => {
    preparar(60);
    const motor = motorCon();
    await durante(motor, 185, { temperatura_c: 8 });
    expect(reglas()).toEqual(["limite_critico", "temperatura"]);
    await durante(motor, 1, { temperatura_c: 21 });
    expect(reglas()).toEqual([]);
    expect(mensajes.map((m) => [m.tipo, m.gravedad])).toEqual([
      ["activada", "aviso"],
      ["activada", "grave"],
      ["recordatorio", "grave"],
      ["resuelta", "grave"],
    ]);
  });

  it("si la de consigna aún esperaba a agruparse, sale solo la crítica", async () => {
    preparar(31);
    const motor = motorCon({ SETOPS_ALERTA_AGRUPAR_S: "300" });
    await durante(motor, 40, { temperatura_c: 8 });
    expect(reglas()).toEqual(["limite_critico", "temperatura"]);
    expect(titulos()).toEqual([`activada: ${GRAVE}`]);
  });

  it("la de otra variable sigue avisando", async () => {
    preparar(10);
    await durante(motorCon(), 32, { temperatura_c: 8, humedad_pct: 60 });
    expect(reglas()).toEqual(["humedad", "limite_critico"]);
    expect(mensajes).toHaveLength(2);
  });
});

describe("cuando el tiempo no cuenta", () => {
  beforeEach(() => {
    especie("Orquídea", fase("Inducción", FRIO));
    cultivo("Orquídea 1", "Orquídea");
  });
  const frio = { temperatura_c: 8 };

  it.each<[string, Cambios | null]>([
    ["la pausa de mantenimiento", { ...frio, pausa: true }],
    ["el sensor sin lectura", { temperatura_c: null }],
  ])("%s ni cuenta ni borra lo que llevaba", async (_que, cambios) => {
    const motor = motorCon({ SETOPS_ALERTA_CONSIGNA_MIN: "no" });
    await durante(motor, 40, frio);
    await durante(motor, 120, cambios);
    expect(criticas()).toEqual([]);
    await durante(motor, 19, frio);
    expect(criticas()).toEqual([]);
    await durante(motor, 2, frio);
    expect(criticas()).toHaveLength(1);
    // Y una activa no se resuelve por lo que pase entonces.
    await durante(motor, 5, cambios);
    expect(criticas()).toHaveLength(1);
  });

  it("sin conexión, igual: al volver sigue donde estaba", async () => {
    const motor = motorCon({ SETOPS_ALERTA_CONSIGNA_MIN: "no", SETOPS_ALERTA_DESCONEXION_MIN: "no" });
    await durante(motor, 40, frio);
    await durante(motor, 60, null);
    await durante(motor, 15, frio);
    expect(criticas()).toEqual([]);
    await durante(motor, 6, frio);
    expect(criticas()).toHaveLength(1);
  });

  it("volver dentro sí empieza de cero", async () => {
    const motor = motorCon({ SETOPS_ALERTA_CONSIGNA_MIN: "no" });
    await durante(motor, 50, frio);
    await durante(motor, 1, { temperatura_c: 21 });
    await durante(motor, 50, frio);
    expect(criticas()).toEqual([]);
  });

  it("fuera de servicio no avisa y resuelve lo activo", async () => {
    const motor = motorCon();
    await durante(motor, 61, frio);
    expect(criticas()).toHaveLength(1);
    await durante(motor, 1, { ...frio, fuera: true });
    expect(criticas()).toEqual([]);
    await durante(motor, 90, { ...frio, fuera: true });
    expect(criticas()).toEqual([]);
  });

  describe("al reiniciar la web, la espera sale de las lecturas guardadas", () => {
    /** Lecturas por minuto de los últimos `minutos`, sin las del hueco. */
    const lecturas = (minutos: number, valor: (hace: number) => number | null) => {
      const meter = db.prepare("INSERT INTO lecturas (estacion_id, ts, temperatura_c, humedad_pct) VALUES (?, ?, ?, 90)");
      for (let hace = minutos; hace > 0; hace--) {
        const v = valor(hace);
        if (v !== null) meter.run(estacion.id, s() - hace * 60, v);
      }
    };
    const env = { SETOPS_ALERTA_CONSIGNA_MIN: "no" };

    it("50 min fuera antes de reiniciar: avisa a los 10", async () => {
      lecturas(300, (hace) => (hace > 50 ? 21 : 8));
      const motor = motorCon(env);
      await durante(motor, 9, frio);
      expect(criticas()).toEqual([]);
      await durante(motor, 2, frio);
      expect(criticas()).toHaveLength(1);
    });

    it.each<[string, () => void]>([
      ["un hueco de más de 10 min", () => lecturas(300, (hace) => (hace > 20 && hace < 35 ? null : 8))],
      [
        "una pausa",
        () => {
          lecturas(300, () => 8);
          anotarEvento(estacion.id, { tipo: "pausa_fin", gravedad: "info", mensaje: "Fin de la pausa" }, s() - 20 * 60, db);
        },
      ],
      [
        "un cambio de fase",
        () => {
          lecturas(300, () => 8);
          const { id } = db.prepare("SELECT id FROM cultivos").get() as { id: number };
          anotar(id, { ts: s() - 20 * 60, tipo: "fase", texto: "Inducción" }, db);
        },
      ],
    ])("no pasa de %s", async (_que, preparar) => {
      preparar();
      const motor = motorCon(env);
      await durante(motor, 38, frio);
      expect(criticas()).toEqual([]);
      await durante(motor, 4, frio);
      expect(criticas()).toHaveLength(1);
    });
  });
});

describe("sin límites en la especie", () => {
  it("solo avisa la de consigna, como siempre", async () => {
    especie("Lechuga mía", fase("Crecimiento"));
    cultivo("Lechugas", "Lechuga mía");
    const motor = motorCon();
    await durante(motor, 31, { temperatura_c: 2 });
    expect(reglas()).toEqual(["temperatura"]);
    await durante(motor, 1);
    expect(mensajes.map((m) => m.tipo)).toEqual(["activada", "resuelta"]);
    expect(alertasResueltas(estacion.id, 5, db)).toHaveLength(1);
  });
});

describe("piezas sueltas", () => {
  it("la fase del cultivo se casa por nombre, por perfil si es de una sola, o si no hay más que una", () => {
    const fases = [fase("Incubación", undefined, "a"), fase("Fructificación", undefined, "b"), fase("Reposo", undefined, "b")];
    expect(faseDeEspecie(fases, "fructificacion, 2.ª vuelta", null)).toBe(1);
    expect(faseDeEspecie(fases, "Otra", "a")).toBe(0);
    expect(faseDeEspecie(fases, "Otra", "b")).toBeNull();
    expect(faseDeEspecie(fases, "Inicio", null)).toBeNull();
    expect(faseDeEspecie(fases.slice(0, 1), "Inicio", null)).toBe(0);
    expect(faseDeEspecie([], "Inicio", null)).toBeNull();
    expect(ESPECIES.every((e) => e.fases.every((f) => !f.criticos))).toBe(true);
  });

  it("el margen para volver cabe siempre entre los límites", () => {
    expect(frenteAlCritico("humedad", 100, { min: 99, max: null })).toBe("dentro");
    expect(frenteAlCritico("humedad", 99.1, { min: 99, max: null })).toBe("margen");
    expect(frenteAlCritico("temperatura", 20.5, { min: 20, max: 21 })).toBe("dentro");
    expect(frenteAlCritico("temperatura", 32, { min: 10, max: 32 })).toBe("margen");
    expect(frenteAlCritico("temperatura", 32.1, { min: 10, max: 32 })).toBe("max");
  });
});
