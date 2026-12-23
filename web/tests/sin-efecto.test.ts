// Actuador sin efecto (depósito vacío): el simulador lo reproduce con `sinAgua` como el
// firmware, el cliente lo acepta, y la web lo muestra en la tarjeta, en los avisos y en
// el registro de eventos con el nombre del actuador.

import type { DatabaseSync } from "node:sqlite";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { TarjetaEstado } from "@/app/componentes/tarjeta-estado";
import { ClienteEstacion } from "@/lib/api-estacion/cliente";
import { abrirBaseDeDatos } from "@/lib/db";
import { guardarEstacion, type Estacion } from "@/lib/estaciones";
import { listarEventos } from "@/lib/eventos";
import { Recolector, avisosDe } from "@/lib/recolector";
import {
  BLOQUEO_SIN_EFECTO_S,
  EstacionSimulada,
  arrancarSimulador,
  type SimuladorEnMarcha,
} from "../simulador/estacion-simulada";

/** Avanza segundo a segundo hasta que se cumpla `hasta` (o falla si pasan `limite_s`). */
function avanzarHasta(e: EstacionSimulada, hasta: () => boolean, limite_s = 4 * 3600): number {
  for (let s = 0; s < limite_s; s++) {
    if (hasta()) return s;
    e.paso(1);
  }
  throw new Error("no se llegó a la condición esperada");
}

describe("simulador sin agua", () => {
  it("tres ciclos al máximo sin subir la humedad dejan los atomizadores en sin_efecto 30 min", () => {
    const e = new EstacionSimulada({ nombre: "x", aleatorio: () => 0.5, sinAgua: true });
    // Niebla seguida: cada apagado es un tope.
    e.ajustes.atomizadores_autoajuste = false;
    e.rafagaCaja.atomizadores_reposo_s = 0;
    const a = e.actuadores.atomizador_a;
    let topes = 0;
    let antes = false;
    avanzarHasta(e, () => {
      if (antes && !a.encendido) topes++;
      antes = a.encendido;
      // Ningún tramo pasa del tiempo máximo.
      expect(a.encendido_s).toBeLessThanOrEqual(e.consignas.tiempos_maximos.atomizadores_s);
      return a.motivo === "sin_efecto";
    });
    expect(topes).toBe(3);
    expect(e.actuadores.atomizador_b.motivo).toBe("sin_efecto");
    expect(a.bloqueo_restante_s).toBe(BLOQUEO_SIN_EFECTO_S);
    const desde = e.uptime_s;

    const estado = e.estado();
    expect(estado.actuadores.atomizador_a).toMatchObject({ encendido: false, motivo: "sin_efecto" });
    expect(estado.fallos).toEqual([
      expect.objectContaining({ sensor: "atomizador_a", codigo: "sin_efecto", desde_s: desde }),
      expect.objectContaining({ sensor: "atomizador_b", codigo: "sin_efecto", desde_s: desde }),
    ]);
    expect(estado.fallos[0].mensaje).toMatch(/depósito/);

    // Media hora apagados; después, un solo ciclo de reintento y otro bloqueo largo.
    for (let s = 1; s < BLOQUEO_SIN_EFECTO_S; s++) {
      e.paso(1);
      expect(a.encendido).toBe(false);
      expect(a.motivo).toBe("sin_efecto");
    }
    e.paso(1);
    expect(a).toMatchObject({ encendido: true, motivo: "bajo_consigna" });
    // Durante el reintento el aviso sigue: aún no se sabe si vuelve a tener efecto.
    expect(e.estado().fallos).toHaveLength(2);
    avanzarHasta(e, () => !a.encendido);
    expect(a).toMatchObject({ motivo: "sin_efecto", bloqueo_restante_s: BLOQUEO_SIN_EFECTO_S });
    expect(e.estado().fallos[0].desde_s).toBe(desde);
  });

  it("al rellenar el depósito, el reintento tiene efecto y se quita el aviso", () => {
    const e = new EstacionSimulada({ nombre: "x", aleatorio: () => 0.5, sinAgua: true });
    const a = e.actuadores.atomizador_a;
    avanzarHasta(e, () => a.motivo === "sin_efecto");
    e.sinAgua = false;
    avanzarHasta(e, () => a.encendido);
    // Con ráfagas el efecto se sabe al llegar a consigna, tras las que hagan falta.
    avanzarHasta(e, () => !a.encendido && a.motivo !== "reposo");
    expect(a.motivo).toBe("en_consigna");
    expect(e.estado().fallos).toEqual([]);
  });

  it("con agua nunca hay sin_efecto, aunque no llegue a consigna", () => {
    const e = new EstacionSimulada({ nombre: "x", aleatorio: () => 0.5 });
    // Una consigna inalcanzable: los atomizadores agotan su máximo una y otra vez.
    e.consignas.humedad.objetivo_pct = 99;
    e.consignas.humedad.banda_pct = 1;
    for (let s = 0; s < 6 * 3600; s++) {
      e.paso(1);
      expect(e.actuadores.atomizador_a.motivo).not.toBe("sin_efecto");
    }
    expect(e.estado().fallos).toEqual([]);
  });

  it("un calentador que no calienta acaba igual en sin_efecto", () => {
    const e = new EstacionSimulada({ nombre: "x", aleatorio: () => 0.5 });
    const c = e.actuadores.calentador;
    avanzarHasta(e, () => {
      e.temperatura_c = 10; // por mucho que esté encendido, la caja no se calienta
      return c.motivo === "sin_efecto";
    });
    expect(c.bloqueo_restante_s).toBe(BLOQUEO_SIN_EFECTO_S);
    expect(e.estado().fallos).toContainEqual(
      expect.objectContaining({ sensor: "calentador", codigo: "sin_efecto", mensaje: "El calentador no sube la temperatura" }),
    );
  });
});

describe("la web ante un actuador sin efecto", () => {
  const INICIO = Date.UTC(2026, 11, 1, 10, 0, 0);
  let sim: SimuladorEnMarcha;
  let db: DatabaseSync;
  let reloj: number;
  let recolector: Recolector;
  let estacion: Estacion;

  beforeEach(async () => {
    sim = await arrancarSimulador({ nombre: "caja1", host: "127.0.0.1", reloj: false, sinAgua: true });
    db = abrirBaseDeDatos(":memory:");
    estacion = guardarEstacion(sim.estacion.info(), `127.0.0.1:${sim.puerto}`, "manual", db).estacion;
    reloj = INICIO;
    recolector = new Recolector({ db, ahora: () => reloj, cliente: { timeoutMs: 1000 } });
  });
  afterEach(async () => {
    await sim.parar();
    db.close();
  });

  /** Sondeos cada 10 s hasta que se cumpla `hasta`. */
  async function sondearHasta(hasta: () => boolean) {
    for (let i = 0; i < 2000; i++) {
      await recolector.vuelta();
      if (hasta()) return;
      sim.estacion.paso(10);
      reloj += 10_000;
    }
    throw new Error("no se llegó a la condición esperada");
  }

  it("el cliente acepta el motivo y los fallos de actuador", async () => {
    avanzarHasta(sim.estacion, () => sim.estacion.actuadores.atomizador_a.motivo === "sin_efecto");
    const estado = await new ClienteEstacion(`127.0.0.1:${sim.puerto}`).estado();
    expect(estado.actuadores.atomizador_a.motivo).toBe("sin_efecto");
    expect(estado.fallos.map((f) => `${f.sensor}:${f.codigo}`)).toEqual([
      "atomizador_a:sin_efecto",
      "atomizador_b:sin_efecto",
    ]);
  });

  it("la tarjeta lo marca como alerta y explica el bloqueo, con lo que queda y la pista del depósito", async () => {
    avanzarHasta(sim.estacion, () => sim.estacion.actuadores.atomizador_a.motivo === "sin_efecto");
    sim.estacion.paso(60);
    const estado = await new ClienteEstacion(`127.0.0.1:${sim.puerto}`).estado();
    const html = renderToStaticMarkup(createElement(TarjetaEstado, { estado }));
    expect(html).toMatch(/<li[^>]*data-tono="alerta"[^>]*><svg[^>]*data-icono-salida="atomizador"[\s\S]*?<\/svg><span[^>]*>Atomizador A<\/span>/);
    expect(html).toContain("Bloqueado 29 min: llegó a su tiempo máximo sin subir la humedad (¿depósito vacío?)");
  });

  it("avisa con el nombre del actuador y sin dar los sensores por caídos", async () => {
    await sondearHasta(() => (recolector.vivo(estacion.id)?.estado?.fallos.length ?? 0) > 0);
    const avisos = avisosDe(recolector.vivo(estacion.id), reloj);
    expect(avisos.map((a) => a.tipo)).toEqual(["fallo_sensor", "fallo_sensor"]);
    expect(avisos[0].mensaje).toMatch(/^Atomizador A: El atomizador A no sube la humedad: revisa el agua del depósito \(desde hace /);
    expect(avisos[1].mensaje).toMatch(/^Atomizador B: /);
  });

  it("anota en el registro cuándo empieza y cuándo vuelve a tener efecto", async () => {
    await recolector.vuelta();
    await sondearHasta(() => (recolector.vivo(estacion.id)?.estado?.fallos.length ?? 0) > 0);
    sim.estacion.sinAgua = false;
    await sondearHasta(() => recolector.vivo(estacion.id)?.estado?.fallos.length === 0);
    const eventos = listarEventos(estacion.id, { porPagina: 1000 }, db)
      .eventos.filter((e) => e.tipo.startsWith("fallo_sensor"))
      .reverse();
    expect(eventos.map((e) => e.tipo)).toEqual([
      "fallo_sensor_inicio",
      "fallo_sensor_inicio",
      "fallo_sensor_fin",
      "fallo_sensor_fin",
    ]);
    expect(eventos[0]).toMatchObject({ gravedad: "aviso", datos: { sensor: "atomizador_a", codigo: "sin_efecto" } });
    expect(eventos[0].mensaje).toMatch(/^Atomizador A: El atomizador A no sube la humedad/);
    expect(eventos[2].mensaje).toMatch(/^Atomizador A: vuelve a tener efecto tras /);
  });
});
