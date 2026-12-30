// El aviso anticipado (`limite_cerca`, src/lib/aviso-anticipado.ts y src/lib/alertas.ts): la
// estimación con series hechas a mano, y la alerta en el motor: cuándo sale, cuándo la sustituye la
// crítica, cómo se apaga y se calla. Contra cajas simuladas, en aviso-anticipado-ensayo.test.ts.

import type { DatabaseSync } from "node:sqlite";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { MotorAlertas, alertasActivas, alertasResueltas, configuracionAlertas } from "@/lib/alertas";
import { callarRegla, esReglaCallable, volverAAvisar } from "@/lib/alertas-calladas";
import { CONSIGNAS_DE_FABRICA } from "@/lib/api-estacion/consignas";
import type { FuncionSalida } from "@/lib/api-estacion/tipos";
import { anticipar, hastaDondeDeja, lecturasParaTendencia, tendenciaDe, type HastaDondeDeja, type LecturaTendencia } from "@/lib/aviso-anticipado";
import { esUrgente } from "@/lib/avisos-agrupados";
import { crearCultivo, sacarDeLaCaja } from "@/lib/cultivos";
import { abrirBaseDeDatos } from "@/lib/db";
import { guardarEspecie } from "@/lib/especies-propias";
import { guardarEstacion, type Estacion } from "@/lib/estaciones";
import { anotarEvento } from "@/lib/eventos";
import type { EstadoVivo } from "@/lib/recolector";
import { detalleAlerta } from "@/lib/titulo-alerta";
import { EstacionSimulada } from "../simulador/estacion-simulada";

const AHORA = 1_000_000 * 60;
const SIN_FRENO: HastaDondeDeja = { min: null, max: null };
/** Una hora de lecturas; `de(i)` da el valor del minuto i, de 0 a 59 (ahora). */
const serie = (de: (i: number) => number, baja = 0, sube = 0): LecturaTendencia[] =>
  Array.from({ length: 60 }, (_, i) => ({ ts: AHORA - (59 - i) * 60, valor: de(i), baja, sube }));
const veredicto = (l: LecturaTendencia[], limites = { min: 10 as number | null, max: 30 as number | null }, deja = SIN_FRENO, m: "temperatura" | "humedad" = "temperatura") => {
  const t = tendenciaDe(m, l, AHORA);
  return t && anticipar(t, limites, deja, 90);
};

describe("la estimación", () => {
  it("una subida sostenida llega, con el ritmo y el tiempo", () => {
    const l = serie((i) => 26.3 + (1.5 * i) / 60);
    expect(tendenciaDe("temperatura", l, AHORA)!.porHora).toBeCloseTo(1.5);
    const v = veredicto(l, { min: 10, max: 29.5 });
    expect(v).toMatchObject({ que: "llega", lado: "max" });
    expect((v as { faltan_min: number }).faltan_min).toBeCloseTo(71, -0.5);
    // Y hacia abajo.
    expect(veredicto(serie((i) => 13 - (1.5 * i) / 60))).toMatchObject({ que: "llega", lado: "min" });
  });

  it("falta más que el plazo, no hay límite por ese lado o ya se ha pasado: no llega o no se sabe", () => {
    const l = serie((i) => 20 + (1.5 * i) / 60);
    expect(veredicto(l)).toEqual({ que: "no_llega" });
    expect(veredicto(l, { min: 10, max: null })).toEqual({ que: "no_llega" });
    expect(veredicto(l, { min: 10, max: 21 })).toEqual({ que: "dudoso" });
    // Entre una vez y vez y media el plazo, ni da ni quita.
    expect(veredicto(l, { min: 10, max: 24.3 })).toEqual({ que: "dudoso" });
  });

  it("un pico, un escalón ya parado o el vaivén de los actuadores no son una tendencia", () => {
    expect(veredicto(serie((i) => (i >= 50 && i < 56 ? 29 : 27)))!.que).not.toBe("llega");
    expect(veredicto(serie((i) => (i < 25 ? 26 : 29)))!.que).not.toBe("llega");
    for (const periodo of [4, 12, 25, 40]) {
      for (let desfase = 0; desfase < periodo; desfase++) {
        expect(veredicto(serie((i) => 28.5 + Math.abs((((i + desfase) % periodo) / periodo) * 2 - 1)))!.que, `${periodo}/${desfase}`).not.toBe("llega");
      }
    }
  });

  it("si frena y se queda antes del límite, no llega; si no, llega aunque frene", () => {
    // 29,3 °C de asíntota.
    expect(veredicto(serie((i) => 29.3 - 4 * Math.exp(-i / 30)))!.que).not.toBe("llega");
    expect(veredicto(serie((i) => 34 - 9 * Math.exp(-i / 90)))!.que).toBe("llega");
  });

  it("con lo que corrige trabajando y ya frenando, nada; si no frena, avisa", () => {
    const frenando = (i: number) => 34 - 9 * Math.exp(-i / 90);
    expect(veredicto(serie(frenando, 0.5))!.que).not.toBe("llega");
    // Lo que la sube no la corrige.
    expect(veredicto(serie(frenando, 0, 0.5))!.que).toBe("llega");
    expect(veredicto(serie((i) => 27.5 + (1.5 * i) / 60, 1))!.que).toBe("llega");
  });

  it("no cuenta hasta donde la caja la deja ir a propósito", () => {
    const sube = serie((i) => 17 + (2 * i) / 60);
    expect(veredicto(sube, { min: 10, max: 21 })!.que).toBe("llega");
    expect(veredicto(sube, { min: 10, max: 21 }, { min: 18, max: 20 })!.que).toBe("no_llega");
    // Si la propia caja la deja pasar del límite, sí.
    expect(veredicto(sube, { min: 10, max: 21 }, { min: 18, max: 22 })!.que).toBe("llega");

    const con = (...tiene: FuncionSalida[]) => (f: readonly FuncionSalida[]) => tiene.some((x) => f.includes(x));
    const c = { objetivo: 21, banda: 1.5, maximo: 26 };
    expect(hastaDondeDeja("temperatura", c, con("calor", "frio"))).toEqual({ min: 19.5, max: 26 });
    expect(hastaDondeDeja("temperatura", c, con())).toEqual({ min: 21, max: 21 });
    expect(hastaDondeDeja("temperatura", { ...c, maximo: null }, con("extraccion"))).toEqual({ min: 21, max: 21 });
    expect(hastaDondeDeja("humedad", { objetivo: null, banda: 5, maximo: 90 }, con("humedad", "secado"))).toEqual({ min: null, max: 90 });
  });

  it("sin lecturas bastantes, o con la última vieja, no dice nada", () => {
    const l = serie((i) => 27 + i / 30);
    expect(tendenciaDe("temperatura", l.slice(10), AHORA)).toBeNull();
    expect(tendenciaDe("temperatura", l.slice(0, 55), AHORA)).toBeNull();
    expect(tendenciaDe("temperatura", l.filter((_, i) => i % 15 !== 0), AHORA)).not.toBeNull();
    expect(tendenciaDe("temperatura", [], AHORA)).toBeNull();
  });
});

describe("la alerta", () => {
  const MIN = 60_000;
  let db: DatabaseSync;
  let reloj: number;
  let estacion: Estacion;
  let sim: EstacionSimulada;
  let vivo: EstadoVivo;
  let cultivoId: number;
  let mensajes: { tipo: string; gravedad: string; titulo: string; mensaje: string }[];

  beforeEach(() => {
    db = abrirBaseDeDatos(":memory:");
    sim = new EstacionSimulada({ nombre: "caja1", aleatorio: () => 0.5 });
    estacion = guardarEstacion(sim.info(), "10.0.0.9", "manual", db).estacion;
    reloj = Date.UTC(2026, 11, 1, 10);
    mensajes = [];
    vivo = { estacionId: estacion.id, estado: null, consignas: structuredClone(CONSIGNAS_DE_FABRICA), ultimaRespuesta: null, consignasLeidas: null, ultimoIntento: null, error: null, avisoGrave: null };
    guardarEspecie(
      { nombre: "Orquídea", cientifico: "", tipo: "planta", notas: { dificultad: null }, fases: [{ nombre: "Crecimiento", dias: null, temperatura: null, humedad: null, perfil: null, criticos: { temperatura: { min: 10, max: 30, aguante_min: 20 } } }] },
      null,
      db,
    );
    cultivoId = crearCultivo(estacion.id, { nombre: "Orquídea 1", especie: "Orquídea", tipo: "planta", inicio: reloj / 1000 - 86_400 }, db).id;
  });
  afterEach(() => db.close());

  const motorCon = (env: Record<string, string> = {}) =>
    new MotorAlertas({
      db,
      ahora: () => reloj,
      env: { SETOPS_MANTENIMIENTO_CALIBRACION_DIAS: "no", SETOPS_MANTENIMIENTO_LIMPIEZA_DIAS: "no", SETOPS_ALERTA_CONSIGNA_MIN: "no", SETOPS_WEBHOOK_URL: "http://10.0.0.5/gancho", SETOPS_ALERTA_AGRUPAR_S: "0", ...env },
      fetch: (async (_url: unknown, init?: RequestInit) => {
        mensajes.push(JSON.parse(String(init?.body)));
        return new Response("ok");
      }) as typeof fetch,
    });

  /** Una lectura guardada y una vuelta por minuto; `de(i)`, la temperatura del minuto i. */
  async function minutos(motor: MotorAlertas, cuantos: number, de: (i: number) => number, cambios: { pausa?: boolean; fuera?: boolean; sinConexion?: boolean } = {}) {
    for (let i = 1; i <= cuantos; i++) {
      reloj += MIN;
      const temperatura_c = Math.round(de(i) * 10) / 10;
      const e = sim.estado();
      e.uptime_s = 86_400;
      e.fallos = [];
      e.control = { humedad_pct: 90, temperatura_c, co2_ppm: 700 };
      if (cambios.pausa) e.pausa = { activa: true, restante_s: 600 } as typeof e.pausa;
      if (cambios.fuera) e.fuera_de_servicio = true;
      Object.assign(vivo, { estado: e, ultimaRespuesta: reloj, ultimoIntento: reloj });
      if (!cambios.sinConexion) db.prepare("INSERT INTO lecturas (estacion_id, ts, temperatura_c, humedad_pct) VALUES (?, ?, ?, 90)").run(estacion.id, reloj / 1000, temperatura_c);
      motor.evaluar([{ estacion, vivo, conexion: cambios.sinConexion ? "comprobando" : "conectada" }], reloj);
      await motor.despachar(reloj);
    }
  }
  const activas = () => alertasActivas(estacion.id, db);
  const reglas = () => activas().map((a) => a.regla).sort();
  /** 1,5 °C por hora desde 26 °C: llega a 30 °C a los 160 min. */
  const sube = (i: number) => 26 + (1.5 * i) / 60;

  it("avisa antes de llegar, con el ritmo y el tiempo, y no es grave ni urgente", async () => {
    const motor = motorCon();
    await minutos(motor, 65, sube);
    expect(reglas()).toEqual([]);
    await minutos(motor, 20, (i) => sube(65 + i));
    expect(reglas()).toEqual(["limite_cerca"]);
    const [a] = activas();
    expect(a.gravedad).toBe("aviso");
    expect(a.titulo).toBe("temperatura cerca del límite crítico de «Orquídea 1»");
    expect(a.mensaje).toMatch(/^Temperatura 27,\d °C y subiendo 1,[4-6] °C por hora; a este ritmo llega al límite crítico de «Orquídea 1» \(30 °C en la fase «Crecimiento»\) en unos 1 h 2\d min$/);
    expect(detalleAlerta(a.titulo, a.mensaje)).toMatch(/^27,\d °C y subiendo/);
    expect(esUrgente({ regla: a.regla, gravedad: a.gravedad, aviso_pendiente: "activada" })).toBe(false);
    expect(mensajes.map((m) => [m.tipo, m.gravedad])).toEqual([["activada", "aviso"]]);
  });

  it("si deja de subir, se resuelve; mientras se sigue acercando, no sale dos veces", async () => {
    const motor = motorCon();
    await minutos(motor, 100, sube);
    expect(reglas()).toEqual(["limite_cerca"]);
    await minutos(motor, 60, (i) => sube(100) - i / 60);
    expect(reglas()).toEqual([]);
    expect(mensajes.map((m) => m.tipo)).toEqual(["activada", "resuelta"]);
  });

  it("si acaba en la crítica, esta la sustituye sin otro mensaje", async () => {
    const motor = motorCon();
    await minutos(motor, 170, sube);
    // Pasada del límite, pero aún no los minutos que aguanta: el aviso sigue.
    expect(reglas()).toEqual(["limite_cerca"]);
    await minutos(motor, 25, (i) => sube(170 + i));
    expect(reglas()).toEqual(["limite_critico"]);
    expect(alertasResueltas(estacion.id, 5, db).map((a) => a.regla)).toEqual(["limite_cerca"]);
    await minutos(motor, 30, (i) => sube(195 + i));
    expect(reglas()).toEqual(["limite_critico"]);
    expect(mensajes.map((m) => [m.tipo, m.gravedad])).toEqual([["activada", "aviso"], ["activada", "grave"]]);
  });

  it("se apaga y cambia de plazo con SETOPS_ALERTA_ANTICIPADO_MIN, y se calla en una caja", async () => {
    const plazo = (v: string) => configuracionAlertas({ SETOPS_ALERTA_ANTICIPADO_MIN: v });
    expect(configuracionAlertas({}).config.anticipadoMs).toBe(90 * MIN);
    expect(plazo("30").config.anticipadoMs).toBe(30 * MIN);
    expect(plazo("no").config.anticipadoMs).toBeNull();
    expect(plazo("0")).toMatchObject({ config: { anticipadoMs: 90 * MIN }, avisos: [expect.stringContaining("SETOPS_ALERTA_ANTICIPADO_MIN")] });

    await minutos(motorCon({ SETOPS_ALERTA_ANTICIPADO_MIN: "no" }), 100, sube);
    expect(reglas()).toEqual([]);
    await minutos(motorCon({ SETOPS_ALERTA_ANTICIPADO_MIN: "30" }), 10, (i) => sube(100 + i));
    expect(reglas()).toEqual([]);
    const motor = motorCon();
    await minutos(motor, 1, () => sube(111));
    expect(reglas()).toEqual(["limite_cerca"]);

    expect(esReglaCallable("limite_cerca")).toBe(true);
    expect(callarRegla(estacion.id, "limite_cerca", { ahora_s: reloj / 1000, db })).toMatchObject({ ok: true });
    await minutos(motor, 5, (i) => sube(111 + i));
    expect(reglas()).toEqual([]);
    volverAAvisar(estacion.id, "limite_cerca", db);
    await minutos(motor, 2, (i) => sube(116 + i));
    expect(reglas()).toEqual(["limite_cerca"]);
    // Y apagarla resuelve la que hubiera.
    await minutos(motorCon({ SETOPS_ALERTA_ANTICIPADO_MIN: "no" }), 1, () => sube(119));
    expect(reglas()).toEqual([]);
  });

  it("en pausa o sin conexión sigue como estaba; fuera de servicio o sin el cultivo en la caja, se resuelve", async () => {
    const motor = motorCon();
    await minutos(motor, 100, sube);
    await minutos(motor, 5, () => 20, { pausa: true });
    await minutos(motor, 5, () => 20, { sinConexion: true });
    expect(reglas()).toEqual(["limite_cerca"]);
    await minutos(motor, 1, () => 20, { fuera: true });
    expect(reglas()).toEqual([]);
    await minutos(motor, 80, (i) => sube(20 + i));
    expect(reglas()).toEqual(["limite_cerca"]);
    sacarDeLaCaja(cultivoId, reloj / 1000, db);
    await minutos(motor, 1, () => sube(101));
    expect(reglas()).toEqual([]);
  });

  it("no mira las lecturas de antes de una pausa, y se evalúa una vez por minuto como mucho", async () => {
    await minutos(motorCon({ SETOPS_ALERTA_ANTICIPADO_MIN: "no" }), 100, sube);
    anotarEvento(estacion.id, { tipo: "pausa_fin", gravedad: "info", mensaje: "Fin de la pausa" }, reloj / 1000 - 1200, db);
    const motor = motorCon();
    await minutos(motor, 1, () => sube(101));
    expect(reglas()).toEqual([]);
    db.exec("DELETE FROM eventos");
    const evaluar = () => motor.evaluar([{ estacion, vivo, conexion: "conectada" }], reloj);
    reloj += 10_000;
    evaluar();
    expect(reglas()).toEqual([]);
    reloj += 50_000;
    evaluar();
    expect(reglas()).toEqual(["limite_cerca"]);
  });

  it("lee lo que sube y lo que baja de las salidas de siempre y de las añadidas", () => {
    const ts = reloj / 1000;
    db.prepare("INSERT INTO lecturas (estacion_id, ts, temperatura_c, humedad_pct, ventilador_on, calentador_on, atomizador_b_on) VALUES (?, ?, 25, 80, 0.2, 0.5, 0.4)").run(estacion.id, ts);
    const extra = db.prepare("INSERT INTO actividad_salidas (estacion_id, ts, salida, funcion, fraccion) VALUES (?, ?, ?, ?, ?)");
    extra.run(estacion.id, ts, "frio_a", "frio", 0.9);
    extra.run(estacion.id, ts, "secado_a", "secado", 0.7);
    extra.run(estacion.id, ts, "luz", "luz", 1);
    expect(lecturasParaTendencia(estacion.id, "temperatura", 0, ts, db)).toEqual([{ ts, valor: 25, baja: 0.9, sube: 0.5 }]);
    expect(lecturasParaTendencia(estacion.id, "humedad", 0, ts, db)).toEqual([{ ts, valor: 80, baja: 0.7, sube: 0.4 }]);
  });
});
