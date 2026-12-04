// Relleno de los huecos del histórico con el historial de la estación
// (src/lib/relleno-historial.ts): con el simulador, que guarda y sirve `/api/historial`
// como el firmware, y un recolector con el reloj en la mano.

import type { DatabaseSync } from "node:sqlite";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ClienteEstacion } from "@/lib/api-estacion/cliente";
import { abrirBaseDeDatos } from "@/lib/db";
import { guardarEstacion, type Estacion } from "@/lib/estaciones";
import { listarEventos } from "@/lib/eventos";
import { CacheHistorico, agregarHoras, historicoEnCache, leerHistorico, olvidarHistoricoEnCache, rehacerHoras } from "@/lib/historico";
import { Recolector } from "@/lib/recolector";
import { ORIGEN_PLACA, rellenarConHistorial } from "@/lib/relleno-historial";
import { arrancarSimulador, type SimuladorEnMarcha } from "../simulador/estacion-simulada";

let sim: SimuladorEnMarcha;
let db: DatabaseSync;
let reloj: number;
let estacion: Estacion;

/** Las 10:00:00 UTC: los minutos y las horas caen en punto. */
const INICIO = Date.UTC(2026, 11, 1, 10, 0, 0);

interface Fila {
  id: number;
  ts: number;
  temperatura_c: number | null;
  humedad_pct: number | null;
  co2_ppm: number | null;
  hr_objetivo_pct: number | null;
  ventilador_on: number | null;
  calentador_on: number | null;
  wifi_rssi_dbm: number | null;
  uptime_s: number | null;
  origen: string | null;
}

const filas = () => db.prepare("SELECT * FROM lecturas ORDER BY ts, id").all() as unknown as Fila[];
const dePlaca = () => filas().filter((f) => f.origen === ORIGEN_PLACA);
const minutosOcupados = () => filas().map((f) => Math.floor(f.ts / 60));
const horas = () =>
  db.prepare("SELECT hora, minutos, humedad_pct_media, humedad_pct_n FROM lecturas_hora ORDER BY hora").all() as {
    hora: number;
    minutos: number;
    humedad_pct_media: number | null;
    humedad_pct_n: number;
  }[];
const eventos = (tipo: string) => listarEventos(estacion.id, {}, db).eventos.filter((e) => e.tipo === tipo);

function nuevoRecolector(): Recolector {
  return new Recolector({ db, ahora: () => reloj, cliente: { timeoutMs: 1000 } });
}

/** La web en marcha: un sondeo cada 10 s durante `segundos`, con la caja avanzando a la vez. */
async function webEnMarcha(recolector: Recolector, segundos: number): Promise<void> {
  for (let s = 0; s < segundos; s += 10) {
    await recolector.vuelta();
    await recolector.rellenosTerminados();
    sim.estacion.paso(10);
    reloj += 10_000;
  }
}

/** La web apagada (o sin red hasta la caja): la caja sigue y el reloj corre. */
function webApagada(segundos: number): void {
  for (let s = 0; s < segundos; s += 10) sim.estacion.paso(10);
  reloj += segundos * 1000;
}

beforeEach(async () => {
  sim = await arrancarSimulador({ nombre: "caja1", host: "127.0.0.1", reloj: false });
  // La caja acaba de arrancar: sin muestras anteriores al test.
  sim.estacion.reiniciar("encendido");
  db = abrirBaseDeDatos(":memory:");
  estacion = guardarEstacion(sim.estacion.info(), `127.0.0.1:${sim.puerto}`, "manual", db).estacion;
  reloj = INICIO;
  vi.spyOn(console, "info").mockImplementation(() => {});
});
afterEach(async () => {
  vi.restoreAllMocks();
  olvidarHistoricoEnCache();
  await sim.parar();
  db.close();
});

describe("relleno del histórico con el historial de la estación", () => {
  it("tras un hueco de 30 minutos en la web, recupera las lecturas con su hora y origen «placa»", async () => {
    await webEnMarcha(nuevoRecolector(), 300); // 10:00–10:04
    expect(minutosOcupados()).toHaveLength(5);
    expect(dePlaca()).toHaveLength(0);

    // La web se apaga media hora. Lo que midió la caja en ese rato, minuto a minuto.
    const antes_s = reloj / 1000;
    const uptimeAntes = sim.estacion.estado().uptime_s;
    webApagada(1800);
    const medido = new Map(sim.estacion.historial().muestras.map((m) => [m.uptime_s, m]));

    // Vuelve a arrancar: otro recolector, sin memoria del anterior.
    await webEnMarcha(nuevoRecolector(), 120);

    const recuperadas = dePlaca();
    expect(recuperadas).toHaveLength(30);
    for (const f of recuperadas) {
      // La muestra con `uptime_s = u` ocurrió `u − uptimeAntes` segundos después de apagar.
      const esperado_s = antes_s + (f.uptime_s! - uptimeAntes);
      expect(Math.abs(f.ts - esperado_s)).toBeLessThanOrEqual(60);
      expect(f.ts).toBeGreaterThanOrEqual(antes_s - 60);
      expect(f.ts).toBeLessThanOrEqual(antes_s + 1800);
      const muestra = medido.get(f.uptime_s!)!;
      expect(f).toMatchObject({
        temperatura_c: muestra.temperatura_c,
        humedad_pct: muestra.humedad_pct,
        co2_ppm: muestra.co2_ppm,
        ventilador_on: muestra.actuadores.ventilador,
        // No se sabe qué consignas había ni los datos secundarios.
        hr_objetivo_pct: null,
        wifi_rssi_dbm: null,
      });
    }
    // Ni un minuto sin fila ni un minuto con dos, de las 10:00 a ahora.
    const minutos = minutosOcupados();
    expect(new Set(minutos).size).toBe(minutos.length);
    expect(minutos).toEqual(Array.from({ length: minutos.length }, (_, i) => INICIO / 60_000 + i));
    expect(minutos).toHaveLength(5 + 30 + 2);
    // Las normales siguen sin origen.
    expect(filas().filter((f) => f.origen === null)).toHaveLength(7);

    const [evento] = eventos("historial_recuperado");
    expect(evento).toMatchObject({ gravedad: "info", datos: { minutos: 30 } });
    expect(evento.mensaje).toContain("30 min");
    expect(eventos("historial_recuperado")).toHaveLength(1);
  });

  it("un actuador no instalado queda vacío, como en las lecturas normales", async () => {
    await webEnMarcha(nuevoRecolector(), 60);
    webApagada(600);
    await webEnMarcha(nuevoRecolector(), 60);
    const recuperadas = dePlaca();
    expect(recuperadas.length).toBeGreaterThan(0);
    const instalado = sim.estacion.estado().actuadores.calentador.instalado;
    for (const f of recuperadas) {
      if (instalado) expect(typeof f.calentador_on).toBe("number");
      else expect(f.calentador_on).toBeNull();
    }
  });

  it("no duplica ni sobrescribe ninguna fila, y repetir el relleno no cambia nada", async () => {
    await webEnMarcha(nuevoRecolector(), 300);
    const normales = JSON.stringify(filas());
    webApagada(1800);
    await webEnMarcha(nuevoRecolector(), 60);

    // Las filas que ya estaban siguen idénticas.
    const idsNormales = (JSON.parse(normales) as Fila[]).map((f) => f.id);
    expect(JSON.stringify(filas().filter((f) => idsNormales.includes(f.id)))).toBe(normales);

    const tras = JSON.stringify(filas());
    const horasTras = JSON.stringify(horas());
    const cliente = new ClienteEstacion(estacion.direccion, { timeoutMs: 1000 });
    const pedir = vi.spyOn(cliente, "historial");
    const estado = sim.estacion.estado();
    // Otra vez, y otra con el reloj un segundo corrido (el arranque se estima al segundo).
    for (const desfase of [0, 1_000, -1_000]) {
      const r = await rellenarConHistorial(estacion.id, cliente, {
        uptime_s: estado.uptime_s,
        visto_s: reloj / 1000,
        db,
        ahora: () => reloj + desfase,
      });
      expect(r.minutos).toBe(0);
    }
    // Sin minutos que falten no se le pide nada a la estación.
    expect(pedir).not.toHaveBeenCalled();
    expect(JSON.stringify(filas())).toBe(tras);
    expect(JSON.stringify(horas())).toBe(horasTras);
    expect(eventos("historial_recuperado")).toHaveLength(1);

    // Aunque se le pida todo desde el principio (un minuto borrado a mano obliga a
    // pedirlo), lo que ya está no se toca ni se repite: solo vuelve el minuto que falta.
    const victima = dePlaca()[10];
    db.prepare("DELETE FROM lecturas WHERE id = ?").run(victima.id);
    const r = await rellenarConHistorial(estacion.id, cliente, {
      uptime_s: estado.uptime_s,
      visto_s: reloj / 1000,
      db,
      ahora: () => reloj + 1_000,
    });
    expect(pedir).toHaveBeenCalled();
    expect(r.minutos).toBe(1);
    const minutos = minutosOcupados();
    expect(new Set(minutos).size).toBe(minutos.length);
    expect(dePlaca()).toHaveLength(30);
    expect(dePlaca().find((f) => f.uptime_s === victima.uptime_s)).toMatchObject({ humedad_pct: victima.humedad_pct });
  });

  it("tras un reinicio de la estación solo se recupera lo posterior", async () => {
    await webEnMarcha(nuevoRecolector(), 300); // 10:00–10:04
    // Web apagada 30 minutos; a los 20, la caja se reinicia y pierde su historial.
    webApagada(1200);
    sim.estacion.reiniciar("encendido");
    const reinicio_s = reloj / 1000;
    webApagada(600);
    await webEnMarcha(nuevoRecolector(), 60);

    const recuperadas = dePlaca();
    // Diez minutos desde el reinicio: diez muestras (la última puede ser del minuto en curso).
    expect(recuperadas.length).toBeGreaterThanOrEqual(9);
    expect(recuperadas.length).toBeLessThanOrEqual(10);
    for (const f of recuperadas) {
      expect(f.ts).toBeGreaterThan(reinicio_s);
      expect(f.ts).toBe(reinicio_s + f.uptime_s!);
    }
    // De los 20 minutos anteriores al reinicio no hay nada: siguen siendo un hueco.
    const hueco = filas().filter((f) => f.ts >= INICIO / 1000 + 300 && f.ts <= reinicio_s);
    expect(hueco).toHaveLength(0);
    expect(eventos("historial_recuperado")[0].datos).toMatchObject({ minutos: recuperadas.length });
  });

  it("los resúmenes por hora de las horas rellenadas incluyen los minutos nuevos", async () => {
    // 10:40–10:49 con la web; apagada hasta las 12:20 (pasa por la hora de las 11 entera).
    reloj = INICIO + 40 * 60_000;
    await webEnMarcha(nuevoRecolector(), 600);
    webApagada(90 * 60);
    const recolector = nuevoRecolector();
    await webEnMarcha(recolector, 60);

    const h10 = INICIO / 1000;
    // La hora de las 10 la resumió el recolector al volver, con sus 10 minutos, y el
    // relleno la ha rehecho con los 20; la de las 11 no existía y ahora está entera.
    expect(horas()).toMatchObject([
      { hora: h10, minutos: 20, humedad_pct_n: 20 },
      { hora: h10 + 3600, minutos: 60, humedad_pct_n: 60 },
    ]);
    const media = (desde: number) =>
      (
        db
          .prepare("SELECT AVG(humedad_pct) AS m FROM lecturas WHERE ts >= ? AND ts < ?")
          .get(desde, desde + 3600) as { m: number }
      ).m;
    expect(horas()[0].humedad_pct_media).toBeCloseTo(media(h10), 6);
    expect(horas()[1].humedad_pct_media).toBeCloseTo(media(h10 + 3600), 6);

    // La hora en curso (las 12) se resume al cerrarse, con los minutos recuperados dentro.
    webApagada(0);
    await webEnMarcha(recolector, 41 * 60);
    expect(horas()[2]).toMatchObject({ hora: h10 + 7200, minutos: 60 });
  });

  it("una reconexión vuelve a pedirlo, y un fallo se reintenta en la siguiente", async () => {
    const recolector = nuevoRecolector();
    await webEnMarcha(recolector, 120);
    expect(dePlaca()).toHaveLength(0);

    // La caja se queda sin red 10 minutos: la web sigue sondeando y no ve nada.
    sim.estacion.sinRed = true;
    await webEnMarcha(recolector, 600);
    sim.estacion.sinRed = false;
    // Vuelve, pero el historial falla esta vez: no se recupera nada…
    const aviso = vi.spyOn(console, "warn").mockImplementation(() => {});
    const pedir = vi.spyOn(ClienteEstacion.prototype, "historial").mockRejectedValueOnce(new Error("tiempo agotado"));
    await webEnMarcha(recolector, 60);
    expect(pedir).toHaveBeenCalledTimes(1);
    expect(aviso).toHaveBeenCalledWith(expect.stringContaining("no se ha podido rellenar"));
    expect(eventos("reconexion")).toHaveLength(1);
    expect(dePlaca()).toHaveLength(0);
    // …ni se insiste mientras siga conectada.
    await webEnMarcha(recolector, 120);
    expect(pedir).toHaveBeenCalledTimes(1);
    expect(dePlaca()).toHaveLength(0);

    // Otra desconexión y otra vuelta: ahora sí, y con todo lo que faltaba (también lo de antes).
    sim.estacion.sinRed = true;
    await webEnMarcha(recolector, 300);
    sim.estacion.sinRed = false;
    await webEnMarcha(recolector, 60);
    expect(eventos("reconexion")).toHaveLength(2);
    expect(dePlaca()).toHaveLength(10 + 5);
    const minutos = minutosOcupados();
    expect(new Set(minutos).size).toBe(minutos.length);
    expect(minutos[minutos.length - 1] - minutos[0] + 1).toBe(minutos.length);
    expect(eventos("historial_recuperado")).toHaveLength(1);
  });

  it("con un firmware sin la capacidad `historial` no se pide nada", async () => {
    sim.estacion.conHistorial = false;
    estacion = guardarEstacion(sim.estacion.info(), estacion.direccion, "manual", db).estacion;
    await webEnMarcha(nuevoRecolector(), 60);
    webApagada(600);
    const aviso = vi.spyOn(console, "warn").mockImplementation(() => {});
    await webEnMarcha(nuevoRecolector(), 60);
    expect(aviso).not.toHaveBeenCalled();
    expect(dePlaca()).toHaveLength(0);
    expect(filas()).toHaveLength(2);
  });

  it("no recupera más de las últimas 24 h ni el minuto en curso", async () => {
    await webEnMarcha(nuevoRecolector(), 60);
    // Dos días apagada: la caja solo guarda 24 h.
    webApagada(48 * 3600);
    await webEnMarcha(nuevoRecolector(), 60);
    const recuperadas = dePlaca();
    expect(recuperadas.length).toBeGreaterThanOrEqual(1438);
    expect(recuperadas.length).toBeLessThanOrEqual(1440);
    const vuelta_s = INICIO / 1000 + 60 + 48 * 3600;
    for (const f of recuperadas) {
      expect(f.ts).toBeGreaterThanOrEqual(vuelta_s - 86_400);
      expect(f.ts).toBeLessThan(vuelta_s);
    }
    const minutos = minutosOcupados();
    expect(new Set(minutos).size).toBe(minutos.length);
  });

  it("vacía la caché del histórico de esa estación", async () => {
    await webEnMarcha(nuevoRecolector(), 120);
    webApagada(1800);
    // El panel ha pedido las 24 h justo antes de que vuelva la web a rellenar.
    const cache = new CacheHistorico((id, rango, ahora_s, _db, zona) => leerHistorico(id, rango, ahora_s, db, zona));
    (globalThis as unknown as { __setopsCacheHistorico?: CacheHistorico }).__setopsCacheHistorico = cache;
    const ahora_s = () => reloj / 1000;
    expect(historicoEnCache(estacion.id, "24h", ahora_s(), "UTC")).toHaveLength(2);

    const cliente = new ClienteEstacion(estacion.direccion, { timeoutMs: 1000 });
    const r = await rellenarConHistorial(estacion.id, cliente, {
      uptime_s: sim.estacion.estado().uptime_s,
      visto_s: ahora_s(),
      db,
      ahora: () => reloj,
    });
    expect(r).toMatchObject({ minutos: 30, paginas: 1, horas: 0 });
    // En el mismo minuto, la caché ya da lo recuperado.
    expect(historicoEnCache(estacion.id, "24h", ahora_s(), "UTC")).toHaveLength(32);
  });

  it("las 24 h enteras llegan en páginas de 240", async () => {
    await webEnMarcha(nuevoRecolector(), 60);
    webApagada(20 * 3600);
    const cliente = new ClienteEstacion(estacion.direccion, { timeoutMs: 1000 });
    const pedir = vi.spyOn(cliente, "historial");
    const r = await rellenarConHistorial(estacion.id, cliente, {
      uptime_s: sim.estacion.estado().uptime_s,
      visto_s: reloj / 1000,
      db,
      ahora: () => reloj,
    });
    expect(r.minutos).toBe(20 * 60);
    expect(r.paginas).toBe(Math.ceil(sim.estacion.historial().muestras.length / 240));
    expect(r.paginas).toBeGreaterThanOrEqual(5);
    for (const [opciones] of pedir.mock.calls) expect(opciones).toMatchObject({ limite: 240 });
    // Las horas cerradas del hueco quedan resumidas.
    expect(r.horas).toBe(20);
  });
});

describe("rehacerHoras", () => {
  it("pisa el resumen de una hora cerrada, crea el que falta y deja la hora en curso", () => {
    const h = INICIO / 1000;
    const insertar = db.prepare("INSERT INTO lecturas (estacion_id, ts, humedad_pct) VALUES (?, ?, ?)");
    insertar.run(estacion.id, h + 60, 80);
    expect(agregarHoras(estacion.id, h, h + 3600, h + 3600, db)).toBe(1);
    expect(horas()).toMatchObject([{ hora: h, minutos: 1, humedad_pct_media: 80 }]);
    insertar.run(estacion.id, h + 120, 90);
    insertar.run(estacion.id, h + 3600 + 60, 70);
    insertar.run(estacion.id, h + 7200 + 60, 60);

    const ahora_s = h + 7200 + 600;
    expect(rehacerHoras(estacion.id, [h + 120, h + 30, h + 3600 + 60, h + 7200 + 60], ahora_s, db)).toBe(2);
    expect(horas()).toMatchObject([
      { hora: h, minutos: 2, humedad_pct_media: 85, humedad_pct_n: 2 },
      { hora: h + 3600, minutos: 1, humedad_pct_media: 70 },
    ]);
    // Idempotente.
    expect(rehacerHoras(estacion.id, [h], ahora_s, db)).toBe(1);
    expect(horas()[0]).toMatchObject({ minutos: 2, humedad_pct_media: 85 });
  });

  it("no estropea una hora cuyas filas por minuto ya borró la retención", () => {
    const h = INICIO / 1000;
    const insertar = db.prepare("INSERT INTO lecturas (estacion_id, ts, humedad_pct) VALUES (?, ?, 88)");
    for (let m = 0; m < 60; m++) insertar.run(estacion.id, h + m * 60);
    agregarHoras(estacion.id, h, h + 3600, h + 3600, db);
    // La retención borra las filas por minuto; después aparece una suelta en esa hora.
    db.exec("DELETE FROM lecturas");
    db.prepare("INSERT INTO lecturas (estacion_id, ts, humedad_pct) VALUES (?, ?, 10)").run(estacion.id, h + 60);
    expect(rehacerHoras(estacion.id, [h], h + 7200, db)).toBe(0);
    expect(horas()).toMatchObject([{ hora: h, minutos: 60, humedad_pct_media: 88 }]);
    // Sin ninguna fila tampoco la borra.
    db.exec("DELETE FROM lecturas");
    expect(rehacerHoras(estacion.id, [h], h + 7200, db)).toBe(0);
    expect(horas()).toHaveLength(1);
  });
});
