// Informe semanal (src/lib/informes.ts y /informes): el cálculo de la semana ISO en la zona
// de SETOPS_TZ (también con cambio de hora y en el cambio de año), el informe y su texto, el
// planificador con reloj simulado (una sola vez, también entre dos procesos y tras
// reiniciar, y nada con SETOPS_INFORME_SEMANAL=no o sin canales) y la página con y sin datos.

import type { DatabaseSync } from "node:sqlite";
import { createElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { consumoVacio } from "@/lib/actividad";
import { guardarConsumo, guardarPrecioKwh } from "@/lib/actividad-datos";
import type { Canal, Notificacion } from "@/lib/canales-alerta";
import { canalNtfy } from "@/lib/canales-alerta";
import { listarActividad } from "@/lib/centro-actividad";
import { anotar, cerrarCultivo, crearCultivo } from "@/lib/cultivos";
import { abrirBaseDeDatos } from "@/lib/db";
import { anotarEvento } from "@/lib/eventos";
import {
  AJUSTE_INFORME_PENDIENTE,
  AJUSTE_ULTIMA_SEMANA,
  PlanificadorInforme,
  informeSemanal,
  leerAjusteWeb,
  leerSemana,
  notificacionInforme,
  rangoSemana,
  semanaDe,
  semanaPorEnviar,
  semanaRelativa,
  textoInforme,
  ultimaSemanaCompleta,
} from "@/lib/informes";
import { instanteLocal } from "@/lib/zona-horaria";

const compartida = vi.hoisted(() => ({ db: null as DatabaseSync | null }));
vi.mock("@/lib/db", async (original) => ({
  ...(await original<typeof import("@/lib/db")>()),
  db: () => compartida.db!,
}));

const MADRID = "Europe/Madrid";
const HORA = 3600;
const madrid = (anio: number, mes: number, dia: number, hora = 0, minuto = 0) =>
  instanteLocal(anio, mes, dia, hora, MADRID) + minuto * 60;

let db: DatabaseSync;
beforeEach(() => {
  db = abrirBaseDeDatos(":memory:");
  compartida.db = db;
  db.prepare("INSERT INTO estaciones (mac, nombre, direccion, origen) VALUES ('AA:BB:CC:DD:EE:01', 'caja1', '10.0.0.1', 'manual')").run();
  db.prepare("INSERT INTO estaciones (mac, nombre, direccion, origen) VALUES ('AA:BB:CC:DD:EE:02', 'caja2', '10.0.0.2', 'manual')").run();
});
afterEach(() => {
  db.close();
  compartida.db = null;
});

describe("semanas", () => {
  it("de lunes a domingo, a medianoche de la zona", () => {
    // Miércoles 25 de noviembre de 2026, 15:00 en Madrid (UTC+1).
    const s = semanaDe(madrid(2026, 11, 25, 15), MADRID);
    expect(s.clave).toBe("2026-W48");
    expect(s.lunes).toEqual({ anio: 2026, mes: 11, dia: 23 });
    expect(s.domingo).toEqual({ anio: 2026, mes: 11, dia: 29 });
    expect(s.desde_s).toBe(Date.UTC(2026, 10, 22, 23) / 1000);
    expect(s.hasta_s - s.desde_s).toBe(7 * 24 * HORA);
    expect(rangoSemana(s)).toBe("del 23 al 29 de noviembre de 2026");
    // El domingo a las 23:59 aún es de esa semana; el lunes a las 00:00, de la siguiente.
    expect(semanaDe(madrid(2026, 11, 29, 23, 59), MADRID).clave).toBe("2026-W48");
    expect(semanaDe(madrid(2026, 11, 30, 0), MADRID).clave).toBe("2026-W49");
    // En UTC ese mismo lunes a las 00:00 de Madrid todavía es domingo.
    expect(semanaDe(madrid(2026, 11, 30, 0), "UTC").clave).toBe("2026-W48");
  });

  it("la semana del cambio de hora dura 167 h en marzo y 169 h en octubre", () => {
    const marzo = leerSemana("2026-W13", MADRID)!;
    expect(marzo.lunes).toEqual({ anio: 2026, mes: 3, dia: 23 });
    expect(marzo.hasta_s - marzo.desde_s).toBe(167 * HORA);
    expect(marzo.hasta_s).toBe(Date.UTC(2026, 2, 29, 22) / 1000); // lunes 30 a las 00:00 de verano
    const octubre = leerSemana("2026-W43", MADRID)!;
    expect(octubre.hasta_s - octubre.desde_s).toBe(169 * HORA);
    // El domingo del cambio, a las 12:00, es de esa semana.
    expect(semanaDe(madrid(2026, 10, 25, 12), MADRID).clave).toBe("2026-W43");
    expect(rangoSemana(semanaRelativa(octubre, 2, MADRID))).toBe("del 2 al 8 de noviembre de 2026");
  });

  it("cambio de año, semana 53, mes partido y lo que no es una semana", () => {
    // 2026 empieza en jueves: el 1 de enero es de la semana 1 y el año tiene 53.
    expect(semanaDe(madrid(2026, 1, 1, 12), MADRID).clave).toBe("2026-W01");
    expect(semanaDe(madrid(2025, 12, 29, 12), MADRID).clave).toBe("2026-W01");
    expect(semanaDe(madrid(2027, 1, 1, 12), MADRID).clave).toBe("2026-W53");
    const s53 = leerSemana("2026-W53", MADRID)!;
    expect(rangoSemana(s53)).toBe("del 28 de diciembre de 2026 al 3 de enero de 2027");
    expect(semanaRelativa(s53, 1, MADRID).clave).toBe("2027-W01");
    expect(rangoSemana(leerSemana("2026-W49", MADRID)!)).toBe("del 30 de noviembre al 6 de diciembre de 2026");
    // 2025 empieza en miércoles: no tiene semana 53.
    expect(leerSemana("2025-W53", MADRID)).toBeNull();
    expect(leerSemana("2026-W00", MADRID)).toBeNull();
    expect(leerSemana("2026-48", MADRID)).toBeNull();
    expect(leerSemana(undefined, MADRID)).toBeNull();
    expect(leerSemana("2026-w48", MADRID)?.clave).toBe("2026-W48");
  });

  it("la última semana completa es la anterior a la que está en curso", () => {
    expect(ultimaSemanaCompleta(madrid(2026, 12, 4, 10), MADRID).clave).toBe("2026-W48");
    expect(ultimaSemanaCompleta(madrid(2026, 11, 30, 0, 1), MADRID).clave).toBe("2026-W48");
  });

  it("toca enviar del lunes a las 08:00 al miércoles a las 08:00", () => {
    expect(semanaPorEnviar(madrid(2026, 11, 30, 7, 59), MADRID)).toBeNull();
    expect(semanaPorEnviar(madrid(2026, 11, 30, 8), MADRID)?.clave).toBe("2026-W48");
    expect(semanaPorEnviar(madrid(2026, 12, 2, 8), MADRID)?.clave).toBe("2026-W48");
    expect(semanaPorEnviar(madrid(2026, 12, 2, 8, 1), MADRID)).toBeNull();
    expect(semanaPorEnviar(madrid(2026, 12, 5, 8), MADRID)).toBeNull();
  });
});

const CONSIGNAS = { hr_objetivo_pct: 90, hr_banda_pct: 5, co2_maximo_ppm: 800, t_objetivo_c: 21, t_banda_c: 1.5 };

/** Una semana de lecturas por minuto de caja1: humedad en consigna 3 de cada 4 minutos. */
function sembrarSemana(desde: number, hasta: number) {
  const st = db.prepare(
    `INSERT INTO lecturas (estacion_id, ts, humedad_pct, temperatura_c, co2_ppm, hr_objetivo_pct, hr_banda_pct,
       co2_maximo_ppm, t_objetivo_c, t_banda_c, atomizador_a_on, ventilador_on)
     VALUES (1, ?, ?, 21, 600, ?, ?, ?, ?, ?, ?, 0)`,
  );
  db.exec("BEGIN");
  for (let t = desde, i = 0; t < hasta; t += 60, i++) {
    st.run(t, i % 4 === 0 ? 80 : 90, ...Object.values(CONSIGNAS), i % 2);
  }
  db.exec("COMMIT");
}

function alerta(estacion: number, titulo: string, ts: number, gravedad: "aviso" | "grave" = "aviso") {
  db.prepare(
    `INSERT INTO alertas (estacion_id, regla, clave, estado, gravedad, titulo, mensaje, desde, activada_en, resuelta_en)
     VALUES (?, 'humedad', ?, 'resuelta', ?, ?, 'x', ?, ?, ?)`,
  ).run(estacion, String(ts), gravedad, titulo, ts - 600, ts, ts + 600);
}

describe("informeSemanal y su texto", () => {
  const semana = () => leerSemana("2026-W48", MADRID)!;
  const despues = madrid(2026, 12, 1, 9);

  it("reúne clima, actuadores, alertas, reinicios y el cultivo de esa semana", () => {
    const s = semana();
    sembrarSemana(s.desde_s, s.hasta_s);
    alerta(1, "Humedad baja", s.desde_s + 3 * HORA, "grave");
    alerta(1, "Sin conexión", s.desde_s + 50 * HORA);
    alerta(1, "De la semana anterior", s.desde_s - HORA);
    anotarEvento(1, { tipo: "reinicio", gravedad: "aviso", mensaje: "r" }, s.desde_s + 10 * HORA, db);
    const cultivo = crearCultivo(1, { nombre: "Gírgola", inicio: s.desde_s - 10 * 86_400 }, db);
    anotar(cultivo.id, { tipo: "cosecha", peso_g: 250, ts: s.desde_s + 2 * 86_400 }, db);
    anotar(cultivo.id, { tipo: "cosecha", peso_g: 100, ts: s.desde_s + 4 * 86_400 }, db);
    anotar(cultivo.id, { tipo: "cosecha", peso_g: 999, ts: s.desde_s - 86_400 }, db);

    const i = informeSemanal(1, s, { db, zona: MADRID, ahora_s: despues })!;
    expect(i.en_curso).toBe(false);
    expect(i.estadisticas.cobertura_pct).toBe(100);
    expect(i.estadisticas.humedad.en_consigna_pct).toBe(75);
    expect(i.estadisticas.actuadores.atomizador_a.horas).toBeCloseTo(84, 5);
    expect(i.estadisticas.reinicios).toBe(1);
    expect(i.alertas.map((a) => a.titulo)).toEqual(["Humedad baja", "Sin conexión"]);
    // Del 13 de noviembre al domingo 29: día 16.
    expect(i.cultivo).toMatchObject({ nombre: "Gírgola", dia: 16, cerrado: false, cosechado_g: 350, cosechas: 2 });

    const { titulo, mensaje } = textoInforme(i);
    expect(titulo).toBe("caja1: informe de la semana del 23 al 29 de noviembre de 2026");
    expect(mensaje.split("\n")).toEqual([
      "Datos del 100 % del tiempo.",
      "Humedad: media 87,5 % (80,0–90,0), en consigna el 75 % del tiempo.",
      "Temperatura: media 21,0 °C (21,0–21,0), en consigna el 100 % del tiempo.",
      "CO₂: media 600 ppm (600–600), bajo el máximo el 100 % del tiempo.",
      "Horas encendido: Atomizador A 84,0 h, Ventilador 0,0 h.",
      "Alertas: 2 (Humedad baja; Sin conexión).",
      "Reinicios: 1. Desconexiones: 0. Fallos de sensor: 0.",
      "Cultivo «Gírgola»: día 16, 2 cosechas esta semana, 350 g.",
    ]);

    const n = notificacionInforme(i, despues * 1000);
    expect(n).toMatchObject({
      tipo: "informe",
      alerta: null,
      estacion: { id: 1, nombre: "caja1", mac: "AA:BB:CC:DD:EE:01" },
      informe: { semana: "2026-W48", ruta: "/informes?semana=2026-W48" },
    });
  });

  it("resume la actividad de las salidas y, con su consumo puesto, el agua y la energía estimadas", () => {
    const s = semana();
    sembrarSemana(s.desde_s, s.hasta_s);
    const sin = informeSemanal(1, s, { db, zona: MADRID, ahora_s: despues })!;
    expect(sin.actividad?.lineas[0]).toMatch(/^Atomizador A: 3 d 12 h encendido, \d+ encendidos, 50 % del tiempo$/);
    expect(sin.actividad?.energia_kwh).toBeNull();
    expect(textoInforme(sin).mensaje).not.toContain("Estimado");

    guardarConsumo(1, { ...consumoVacio(), atomizador_a: { potencia_w: 2, caudal_ml_h: 300 } }, db);
    guardarPrecioKwh(0.2, db);
    const con = informeSemanal(1, s, { db, zona: MADRID, ahora_s: despues })!;
    // 84 h de atomizador: a 2 W, 0,168 kWh; a 300 ml/h, 25,2 L.
    expect(con.actividad?.energia_kwh).toBeCloseTo(0.168);
    expect(con.actividad?.agua_l).toBeCloseTo(25.2);
    expect(textoInforme(con).mensaje.split("\n")).toContain(
      "Estimado: ≈ 0,17 kWh (unos 0,03 de electricidad), ≈ 25,2 L de agua, con Atomizador A a 2 W y 300 ml/h.",
    );
  });

  it("sin datos ni cultivo, y con un cultivo cerrado a mitad de semana", () => {
    const s = semana();
    const vacio = textoInforme(informeSemanal(2, s, { db, zona: MADRID, ahora_s: despues })!);
    expect(vacio.mensaje.split("\n")).toEqual([
      "Sin lecturas guardadas esta semana: la web no recogió datos de esta estación.",
      "Alertas: ninguna.",
      "Reinicios: 0. Desconexiones: 0. Fallos de sensor: 0.",
      "Sin cultivo en curso.",
    ]);

    const c = crearCultivo(2, { nombre: "Shiitake", inicio: s.desde_s - 3 * 86_400 }, db);
    cerrarCultivo(c.id, s.desde_s + 2 * 86_400 + HORA, db);
    const i = informeSemanal(2, s, { db, zona: MADRID, ahora_s: despues })!;
    expect(i.cultivo).toMatchObject({ nombre: "Shiitake", dia: 5, cerrado: true, cosechas: 0 });
    expect(textoInforme(i).mensaje).toContain("Cultivo «Shiitake»: cerrado el día 5, sin cosechas esta semana.");
    expect(informeSemanal(99, s, { db, zona: MADRID })).toBeNull();
  });

  it("de la semana en curso cuenta lo que va de ella", () => {
    const s = semana();
    const i = informeSemanal(2, s, { db, zona: MADRID, ahora_s: s.desde_s + 86_400 })!;
    expect(i.en_curso).toBe(true);
    expect(i.estadisticas.hasta_s).toBe(s.desde_s + 86_400);
    expect(textoInforme(i).mensaje.split("\n")[0]).toBe("La semana aún no ha terminado: cuenta lo que va de ella.");
  });

  it("ntfy lo manda con prioridad baja y su etiqueta", async () => {
    const i = informeSemanal(2, semana(), { db, zona: MADRID, ahora_s: despues })!;
    const peticiones: RequestInit[] = [];
    const fetch_ = (async (_url: string, init: RequestInit) => {
      peticiones.push(init);
      return new Response("ok");
    }) as unknown as typeof fetch;
    await canalNtfy(new URL("https://ntfy.example/setops")).enviar(notificacionInforme(i, despues * 1000), {
      fetch: fetch_,
      timeoutMs: 1000,
    });
    const cabeceras = peticiones[0].headers as Record<string, string>;
    expect(cabeceras.Priority).toBe("low");
    expect(cabeceras.Tags).toBe("bar_chart");
  });
});

describe("PlanificadorInforme", () => {
  /** Canal falso que apunta lo que recibe; falla las primeras `fallar` veces. */
  function canal(nombre = "falso", fallar = 0): Canal & { recibidas: Notificacion[] } {
    const recibidas: Notificacion[] = [];
    let fallos = 0;
    return {
      nombre,
      recibidas,
      async enviar(n) {
        if (fallos < fallar) {
          fallos++;
          throw new Error("caído");
        }
        recibidas.push(n);
      },
    };
  }

  function planificador(reloj: { ms: number }, canales: Canal[], env: Record<string, string> = {}, instancia?: string) {
    return new PlanificadorInforme({
      db,
      ahora: () => reloj.ms,
      env,
      canales,
      zona: MADRID,
      instancia,
      esperar: () => Promise.resolve(),
    });
  }

  it("envía una vez el lunes a las 08:00, un mensaje por estación, y no repite al reiniciar", async () => {
    const reloj = { ms: madrid(2026, 11, 29, 20) * 1000 };
    const c = canal();
    const p = planificador(reloj, [c]);
    expect(await p.vuelta()).toEqual({ estado: "fuera_de_plazo" });
    reloj.ms = madrid(2026, 11, 30, 7, 59) * 1000;
    expect(await p.vuelta()).toEqual({ estado: "fuera_de_plazo" });
    reloj.ms = madrid(2026, 11, 30, 8) * 1000;
    expect(await p.vuelta()).toMatchObject({ estado: "enviado", semana: "2026-W48", estaciones: 2, fallos: [] });
    expect(c.recibidas.map((n) => n.estacion?.nombre)).toEqual(["caja1", "caja2"]);
    expect(c.recibidas.every((n) => n.tipo === "informe" && n.informe?.semana === "2026-W48")).toBe(true);
    expect(leerAjusteWeb(AJUSTE_ULTIMA_SEMANA, db)).toBe("2026-W48");

    reloj.ms += 60_000;
    expect(await p.vuelta()).toEqual({ estado: "ya_enviado", semana: "2026-W48" });
    // Un proceso nuevo (la web reiniciada) sobre la misma base tampoco lo repite.
    const reiniciado = planificador(reloj, [c]);
    expect(await reiniciado.vuelta()).toEqual({ estado: "ya_enviado", semana: "2026-W48" });
    expect(c.recibidas).toHaveLength(2);

    // La semana siguiente, otra vez.
    reloj.ms = madrid(2026, 12, 7, 8, 30) * 1000;
    expect(await reiniciado.vuelta()).toMatchObject({ estado: "enviado", semana: "2026-W49" });
    expect(c.recibidas).toHaveLength(4);
  });

  it("dos procesos a la vez: solo uno lo envía", async () => {
    const reloj = { ms: madrid(2026, 11, 30, 8, 1) * 1000 };
    const a = canal("a");
    const b = canal("b");
    const resultados = await Promise.all([
      planificador(reloj, [a], {}, "proceso-a").vuelta(),
      planificador(reloj, [b], {}, "proceso-b").vuelta(),
    ]);
    expect(resultados.filter((r) => r.estado === "enviado")).toHaveLength(1);
    expect(a.recibidas.length + b.recibidas.length).toBe(2);
  });

  it("si la web estaba apagada el lunes, lo manda al arrancar dentro de los dos días", async () => {
    const reloj = { ms: madrid(2026, 12, 1, 18) * 1000 };
    const c = canal();
    expect(await planificador(reloj, [c]).vuelta()).toMatchObject({ estado: "enviado", semana: "2026-W48" });

    const tarde = canal();
    db.prepare("DELETE FROM ajustes_web").run();
    reloj.ms = madrid(2026, 12, 2, 9) * 1000;
    expect(await planificador(reloj, [tarde]).vuelta()).toEqual({ estado: "fuera_de_plazo" });
    expect(tarde.recibidas).toHaveLength(0);
  });

  it("con SETOPS_INFORME_SEMANAL=no o sin canales no envía nada", async () => {
    const reloj = { ms: madrid(2026, 11, 30, 8, 5) * 1000 };
    const c = canal();
    expect(await planificador(reloj, [c], { SETOPS_INFORME_SEMANAL: "no" }).vuelta()).toEqual({ estado: "apagado" });
    expect(await planificador(reloj, []).vuelta()).toEqual({ estado: "sin_canales" });
    expect(c.recibidas).toHaveLength(0);
    expect(leerAjusteWeb(AJUSTE_ULTIMA_SEMANA, db)).toBeNull();
  });

  it("reintenta un canal que falla y cuenta el que no sale", async () => {
    const reloj = { ms: madrid(2026, 11, 30, 8, 5) * 1000 };
    const errores = vi.spyOn(console, "error").mockImplementation(() => {});
    const flojo = canal("flojo", 1);
    const caido = canal("caido", 100);
    const r = await planificador(reloj, [flojo, caido]).vuelta();
    errores.mockRestore();
    expect(flojo.recibidas).toHaveLength(2);
    expect(r).toMatchObject({ estado: "enviado" });
    if (r.estado !== "enviado") throw new Error();
    expect(r.fallos.map((f) => `${f.canal}:${f.estacion}`)).toEqual(["caido:caja1", "caido:caja2"]);
  });
});

describe("PlanificadorInforme: reintentos en las vueltas siguientes", () => {
  /** Canal que falla mientras el reloj no llega a `vuelve` (ms) y apunta lo que recibe. */
  function caidoHasta(nombre: string, reloj: { ms: number }, vuelve: number) {
    const c = { nombre, intentos: 0, recibidas: [] as Notificacion[] } as Canal & { intentos: number; recibidas: Notificacion[] };
    c.enviar = async (n) => {
      c.intentos++;
      if (reloj.ms < vuelve) throw new Error("caído");
      c.recibidas.push(n);
    };
    return c;
  }
  function bien(nombre: string): Canal & { recibidas: Notificacion[] } {
    const recibidas: Notificacion[] = [];
    return { nombre, recibidas, enviar: async (n) => void recibidas.push(n) };
  }
  /** Planificador cuya espera entre intentos avanza el reloj falso. */
  function planificador(reloj: { ms: number }, canales: Canal[], instancia?: string) {
    return new PlanificadorInforme({
      db,
      ahora: () => reloj.ms,
      env: {},
      canales,
      zona: MADRID,
      instancia,
      esperar: async (ms) => {
        reloj.ms += ms;
      },
    });
  }

  it("con un canal caído dos minutos a las 08:00, el informe llega cuando vuelve, una sola vez por canal y estación", async () => {
    const reloj = { ms: madrid(2026, 11, 30, 8) * 1000 };
    const ntfy = caidoHasta("ntfy", reloj, madrid(2026, 11, 30, 8, 2) * 1000);
    const otro = bien("webhook");
    const errores = vi.spyOn(console, "error").mockImplementation(() => {});
    const p = planificador(reloj, [ntfy, otro]);
    const r = await p.vuelta();
    expect(r).toMatchObject({ estado: "enviado", semana: "2026-W48" });
    if (r.estado !== "enviado") throw new Error();
    // Las estaciones salen una tras otra: la segunda, ya con el canal de vuelta a las 08:02.
    expect(r.fallos.map((f) => `${f.canal}:${f.estacion}`)).toEqual(["ntfy:caja1"]);
    expect(otro.recibidas).toHaveLength(2);
    const pendiente = JSON.parse(leerAjusteWeb(AJUSTE_INFORME_PENDIENTE, db)!);
    expect(pendiente).toMatchObject({ periodo: "2026-W48", reintentos: 0 });

    // Con el canal de vuelta, en la primera vuelta en que toca; dos procesos, uno solo lo hace.
    let reintentos = 0;
    for (let m = 2; m < 120; m++) {
      reloj.ms = madrid(2026, 11, 30, 8, m) * 1000;
      const rs = await Promise.all([p.vuelta(), planificador(reloj, [ntfy, otro], `otro-${m}`).vuelta()]);
      for (const x of rs.filter((x) => x.estado === "reintentado")) {
        reintentos++;
        expect(x).toMatchObject({ semana: "2026-W48", quedan: [] });
        if (x.estado === "reintentado") expect(x.entregados.map((e) => e.estacion)).toEqual(["caja1"]);
      }
    }
    errores.mockRestore();
    expect(reintentos).toBe(1);
    expect(ntfy.recibidas.map((n) => n.estacion?.nombre)).toEqual(["caja2", "caja1"]);
    expect(ntfy.recibidas.every((n) => n.informe?.semana === "2026-W48")).toBe(true);
    expect(otro.recibidas).toHaveLength(2);
    expect(leerAjusteWeb(AJUSTE_INFORME_PENDIENTE, db)).toBeNull();
  });

  it("si no vuelve en los dos días, queda un suceso en /actividad y no se reintenta más", async () => {
    const reloj = { ms: madrid(2026, 11, 30, 8) * 1000 };
    const ntfy = caidoHasta("ntfy", reloj, Infinity);
    const errores = vi.spyOn(console, "error").mockImplementation(() => {});
    const p = planificador(reloj, [ntfy, bien("webhook")]);
    await p.vuelta();
    for (reloj.ms = madrid(2026, 11, 30, 8, 5) * 1000; reloj.ms <= madrid(2026, 12, 2, 8) * 1000; reloj.ms += 5 * 60_000) {
      expect((await p.vuelta()).estado).toMatch(/^(ya_enviado|reintentado)$/);
    }
    const intentos = ntfy.intentos;
    expect(intentos).toBeGreaterThan(6);
    // Dos días a media hora como mucho entre reintentos, por dos estaciones.
    expect(intentos).toBeLessThan(2 * (6 + 2 * 48) + 6);
    reloj.ms = madrid(2026, 12, 2, 8, 5) * 1000;
    expect(await p.vuelta()).toMatchObject({ estado: "abandonado", semana: "2026-W48" });
    for (; reloj.ms < madrid(2026, 12, 4) * 1000; reloj.ms += 30 * 60_000) await p.vuelta();
    errores.mockRestore();
    expect(ntfy.intentos).toBe(intentos);
    const [suceso] = listarActividad({ tipos: ["canal"] }, { limite: 10 }, db).entradas;
    expect(suceso).toMatchObject({ nombre: "Envío abandonado", gravedad: "aviso" });
    expect(suceso.texto).toMatch(
      /^No se ha entregado el informe semanal 2026-W48 de «caja1» por ntfy \(no se pudo conectar\), de «caja2» por ntfy \(no se pudo conectar\): se acabó su plazo tras \d+ reintentos$/,
    );
  });
});

describe("página /informes", () => {
  async function pagina(semana?: string): Promise<string> {
    const { default: Informes } = await import("@/app/informes/page");
    const nodo = (await Informes({ searchParams: Promise.resolve(semana ? { semana } : {}) })) as ReactNode;
    return renderToStaticMarkup(createElement("div", null, nodo));
  }

  beforeEach(() => {
    vi.stubEnv("SETOPS_TZ", MADRID);
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(madrid(2026, 12, 4, 10) * 1000);
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllEnvs();
  });

  it("sin datos: la última semana completa, una sección por estación y los enlaces de semana", async () => {
    const html = await pagina();
    expect(html).toContain("<h1>Informe semanal</h1>");
    expect(html).toContain('data-semana="2026-W48"');
    expect(html).toContain("del 23 al 29 de noviembre de 2026");
    expect(html).toContain('href="/informes?semana=2026-W47"');
    expect(html).toContain('href="/informes?semana=2026-W49"');
    expect(html.match(/data-informe-estacion="/g)).toHaveLength(2);
    expect(html).toContain("Sin lecturas guardadas esa semana");
    // Sin migas: la cabecera dice dónde estás.
    expect(html).not.toContain('aria-label="Migas de pan"');
    expect(html).toMatch(/<h1>Informe semanal<\/h1>/);
  });

  it("con datos: clima, actuadores, alertas y cultivo", async () => {
    const s = leerSemana("2026-W48", MADRID)!;
    sembrarSemana(s.desde_s, s.hasta_s);
    alerta(1, "Humedad baja", s.desde_s + 3 * HORA);
    const cultivo = crearCultivo(1, { nombre: "Gírgola", inicio: s.desde_s - 10 * 86_400 }, db);
    anotar(cultivo.id, { tipo: "cosecha", peso_g: 250, ts: s.desde_s + 2 * 86_400 }, db);
    const html = await pagina("2026-W48");
    // La tabla común (TablaDatos), con la misma cabecera y caja que las demás.
    expect(html).toMatch(/<div[^>]*role="region" aria-label="Informe de caja1"><div data-slot="table-container"[^>]*><table (?=[^>]*data-slot="table")[^>]*role="table">/);
    expect(html).toMatch(/<tr[^>]*data-dato-informe="datos"><th (?=[^>]*scope="row")[^>]*>Datos<\/th>/);
    expect(html).toContain("87,5 %");
    expect(html).toContain("Atomizador A");
    expect(html).toContain("Humedad baja");
    expect(html).toContain(`href="/cultivos/${cultivo.id}"`);
    expect(html).toContain("1 cosecha esa semana (250 g)");
  });

  it("la semana en curso no enlaza a la siguiente; una futura o mal escrita avisa", async () => {
    const actual = await pagina("2026-W49");
    expect(actual).toContain("Aún no ha terminado");
    expect(actual).not.toContain('href="/informes?semana=2026-W50"');
    expect(await pagina("2027-W10")).toContain("Esa semana todavía no ha empezado.");
    const mal = await pagina("semana-48");
    expect(mal).toContain("no es una semana");
    expect(mal).toContain('data-semana="2026-W48"');
  });

  it("sin estaciones", async () => {
    db.prepare("DELETE FROM estaciones").run();
    expect(await pagina()).toContain("Todavía no hay estaciones.");
  });
});
