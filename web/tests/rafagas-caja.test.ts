// La ráfaga y el reposo de la niebla como ajustes de la caja (capacidad `rafagas_caja`, firmware
// 0.29.0) en el simulador: que imite al firmware nuevo (`conRafagasCaja`) y siga imitando al
// anterior sin la opción. Lo que hace la web con ellos, en tests/rafagas-caja-web.test.ts.

import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { horaDeLaWeb } from "@/lib/api-estacion/hora";
import { CAPACIDADES, MOTIVO_REPOSO } from "@/lib/api-estacion/tipos";
import { EstacionSimulada, arrancarSimulador, type SimuladorEnMarcha } from "../simulador/estacion-simulada";
import { CAPACIDAD_RAFAGAS_CAJA, migrarRafagaCaja, RAFAGA_CAJA_DE_FABRICA } from "../simulador/rafagas-caja";
import { CONSIGNAS_DE_FABRICA, sinRafagas } from "@/lib/api-estacion/consignas";

const simuladores: SimuladorEnMarcha[] = [];
const carpetas: string[] = [];
afterEach(async () => {
  for (const s of simuladores.splice(0)) await s.parar();
  for (const c of carpetas.splice(0)) rmSync(c, { recursive: true, force: true });
});

function carpetaTemporal(): string {
  const dir = mkdtempSync(path.join(process.env.TMPDIR ?? tmpdir(), "setops-"));
  carpetas.push(dir);
  return dir;
}

async function simulador(conRafagasCaja = true): Promise<SimuladorEnMarcha> {
  const sim = await arrancarSimulador({ nombre: "caja1", host: "127.0.0.1", reloj: false, conRafagasCaja });
  simuladores.push(sim);
  return sim;
}

async function pedir(sim: SimuladorEnMarcha, metodo: string, ruta: string, cuerpo?: unknown) {
  const r = await fetch(`http://127.0.0.1:${sim.puerto}${ruta}`, {
    method: metodo,
    headers: cuerpo === undefined ? {} : { "Content-Type": "application/json" },
    body: cuerpo === undefined ? undefined : JSON.stringify(cuerpo),
  });
  return { codigo: r.status, cuerpo: (await r.json()) as Cuerpo };
}

/** Lo que miran estos tests de las respuestas del simulador. */
interface Cuerpo {
  capacidades?: string[];
  humedad?: Record<string, number>;
  ciclo?: { noche: { humedad: Record<string, number> } };
  error?: { detalles: { campo: string; motivo: string }[] };
  [campo: string]: unknown;
}

const campos = (cuerpo: Cuerpo) => (cuerpo.error?.detalles ?? []).map((d) => d.campo);

describe("simulador del firmware 0.29.0 (conRafagasCaja)", () => {
  it("anuncia rafagas_caja y no rafagas, y la ráfaga va en los ajustes y no en las consignas", async () => {
    const sim = await simulador();
    const info = await pedir(sim, "GET", "/api/info");
    expect(info.cuerpo.capacidades).toContain(CAPACIDAD_RAFAGAS_CAJA);
    expect(info.cuerpo.capacidades).not.toContain(CAPACIDADES.rafagas);
    // En el mismo sitio de la lista que tenía `rafagas`, como el firmware.
    expect(info.cuerpo.capacidades!.indexOf(CAPACIDAD_RAFAGAS_CAJA)).toBe(8);

    const ajustes = await pedir(sim, "GET", "/api/ajustes");
    expect(ajustes.cuerpo).toMatchObject({ atomizadores_rafaga_s: 30, atomizadores_reposo_s: 90 });
    // Detrás de `atomizadores_autoajuste`, como los saca el firmware.
    const orden = Object.keys(ajustes.cuerpo);
    expect(orden.indexOf("atomizadores_rafaga_s")).toBe(orden.indexOf("atomizadores_autoajuste") + 1);

    const consignas = await pedir(sim, "GET", "/api/consignas");
    expect(consignas.cuerpo.humedad).toEqual({ objetivo_pct: 90, banda_pct: 5, regular: true, maxima_pct: null, vpd_objetivo_kpa: null, modo: "humedad" });
    const funciones = await pedir(sim, "GET", "/api/funciones");
    expect(funciones.cuerpo.ciclo!.noche.humedad).toEqual({ objetivo_pct: 90, banda_pct: 5, regular: true, maxima_pct: null, vpd_objetivo_kpa: null, modo: "humedad" });
  });

  it("sin la opción imita el firmware anterior: rafagas y la ráfaga en las consignas", async () => {
    const sim = await simulador(false);
    const info = await pedir(sim, "GET", "/api/info");
    expect(info.cuerpo.capacidades).toContain(CAPACIDADES.rafagas);
    expect(info.cuerpo.capacidades).not.toContain(CAPACIDAD_RAFAGAS_CAJA);
    expect((await pedir(sim, "GET", "/api/ajustes")).cuerpo).not.toHaveProperty("atomizadores_reposo_s");
    expect((await pedir(sim, "GET", "/api/consignas")).cuerpo.humedad).toMatchObject({ rafaga_s: 120, reposo_s: 0 });
  });

  it("la ráfaga y el reposo se cambian en los ajustes, con sus rangos", async () => {
    const sim = await simulador();
    const bien = await pedir(sim, "PUT", "/api/ajustes", { atomizadores_rafaga_s: 20, atomizadores_reposo_s: 0 });
    expect(bien.codigo).toBe(200);
    expect(bien.cuerpo).toMatchObject({ atomizadores_rafaga_s: 20, atomizadores_reposo_s: 0 });
    expect(sim.estacion.rafagaCaja).toEqual({ atomizadores_rafaga_s: 20, atomizadores_reposo_s: 0 });

    const mal = await pedir(sim, "PUT", "/api/ajustes", {
      atomizadores_rafaga_s: 4,
      atomizadores_reposo_s: 10.5,
      altitud_m: 99999,
    });
    expect(mal.codigo).toBe(422);
    expect(campos(mal.cuerpo).sort()).toEqual(["altitud_m", "atomizadores_rafaga_s", "atomizadores_reposo_s"]);
    expect(sim.estacion.rafagaCaja.atomizadores_rafaga_s).toBe(20);

    // En las consignas, de día y de noche, ya son campos desconocidos.
    const consignas = await pedir(sim, "PUT", "/api/consignas", { humedad: { rafaga_s: 30 } });
    expect(consignas.codigo).toBe(422);
    expect(campos(consignas.cuerpo)).toEqual(["humedad.rafaga_s"]);
    const noche = await pedir(sim, "PUT", "/api/funciones", { ciclo: { noche: { humedad: { reposo_s: 30 } } } });
    expect(noche.codigo).toBe(422);
    expect(campos(noche.cuerpo)).toEqual(["ciclo.noche.humedad.reposo_s"]);
  });

  it("el reposo es menor que la pausa de día y de noche, desde los ajustes y desde las consignas", async () => {
    const sim = await simulador();
    // Desde los ajustes: con la pausa de fábrica (300 s) de día y de noche.
    let r = await pedir(sim, "PUT", "/api/ajustes", { atomizadores_reposo_s: 300 });
    expect(r.codigo).toBe(422);
    expect(campos(r.cuerpo)).toEqual(["atomizadores_reposo_s", "atomizadores_reposo_s"]);
    // Desde las consignas de día: la pausa no baja hasta el reposo (90 s).
    r = await pedir(sim, "PUT", "/api/consignas", { tiempos_maximos: { pausa_s: 90 } });
    expect(r.codigo).toBe(422);
    expect(campos(r.cuerpo)).toEqual(["tiempos_maximos.pausa_s"]);
    expect(sim.estacion.consignas.tiempos_maximos.pausa_s).toBe(300);
    expect((await pedir(sim, "PUT", "/api/consignas", { tiempos_maximos: { pausa_s: 91 } })).codigo).toBe(200);
    // Desde las de noche, igual.
    r = await pedir(sim, "PUT", "/api/funciones", { ciclo: { noche: { tiempos_maximos: { pausa_s: 60 } } } });
    expect(r.codigo).toBe(422);
    expect(campos(r.cuerpo)).toEqual(["ciclo.noche.tiempos_maximos.pausa_s"]);
    expect((await pedir(sim, "PUT", "/api/funciones", { ciclo: { noche: { tiempos_maximos: { pausa_s: 120 } } } })).codigo).toBe(200);
    // Con la de día en 91 y la de noche en 120, un reposo de 100 choca solo con la de día.
    r = await pedir(sim, "PUT", "/api/ajustes", { atomizadores_reposo_s: 100 });
    expect(r.codigo).toBe(422);
    expect(r.cuerpo.error!.detalles.map((d) => d.motivo)).toEqual([
      "debe ser menor que tiempos_maximos.pausa_s de las consignas de día (91)",
    ]);
    expect((await pedir(sim, "PUT", "/api/ajustes", { atomizadores_reposo_s: 90 })).codigo).toBe(200);
  });

  it("el lazo usa la ráfaga y el reposo de la caja de día y de noche", () => {
    const e = new EstacionSimulada({ nombre: "x", aleatorio: () => 0.5, sinAgua: true, conRafagasCaja: true });
    e.rafagaCaja = { atomizadores_rafaga_s: 10, atomizadores_reposo_s: 30 };
    e.humedad_pct = 60;
    e.funciones.ciclo!.activo = true;
    e.funciones.ciclo!.noche = { ...e.funciones.ciclo!.noche, humedad: { objetivo_pct: 85, banda_pct: 5 } };
    // De noche (22:00 en Madrid en invierno).
    e.reloj.poner(horaDeLaWeb(Date.UTC(2026, 0, 15, 21, 0), "Europe/Madrid"), e.uptime_s);
    expect(e.tramoEnVigor()).toBe("noche");
    const a = e.actuadores.atomizador_a;
    const tramos: { encendido: boolean; s: number }[] = [];
    for (let s = 0; s < 80; s++) {
      e.paso(1);
      const ultimo = tramos.at(-1);
      if (ultimo && ultimo.encendido === a.encendido) ultimo.s++;
      else tramos.push({ encendido: a.encendido, s: 1 });
    }
    expect(tramos.slice(0, 3)).toEqual([
      { encendido: true, s: 10 },
      { encendido: false, s: 30 },
      { encendido: true, s: 10 },
    ]);
    expect(a.motivo === MOTIVO_REPOSO || a.encendido).toBe(true);
  });

  it("al arrancar sobre lo guardado por un firmware anterior, la ráfaga afinada pasa a los ajustes", () => {
    const dir = carpetaTemporal();
    const archivoConsignas = path.join(dir, "caja1.consignas.json");
    const archivoAjustes = path.join(dir, "caja1.ajustes.json");
    const antiguas = structuredClone(CONSIGNAS_DE_FABRICA);
    antiguas.humedad.rafaga_s = 15;
    antiguas.humedad.reposo_s = 45;
    antiguas.humedad.objetivo_pct = 88;
    writeFileSync(archivoConsignas, JSON.stringify(antiguas));
    writeFileSync(archivoAjustes, JSON.stringify({ altitud_m: 300 }));
    const e = new EstacionSimulada({ nombre: "caja1", archivoConsignas, archivoAjustes, conRafagasCaja: true });
    expect(e.rafagaCaja).toEqual({ atomizadores_rafaga_s: 15, atomizadores_reposo_s: 45 });
    expect(e.consignas.humedad).toEqual({ objetivo_pct: 88, banda_pct: 5, regular: true, maxima_pct: null, vpd_objetivo_kpa: null, modo: "humedad" });
    // Y queda guardado: las consignas sin la ráfaga y los ajustes con ella.
    expect(JSON.parse(readFileSync(archivoConsignas, "utf8")).humedad).toEqual({ objetivo_pct: 88, banda_pct: 5, regular: true, maxima_pct: null, vpd_objetivo_kpa: null, modo: "humedad" });
    expect(JSON.parse(readFileSync(archivoAjustes, "utf8"))).toMatchObject({
      altitud_m: 300,
      atomizadores_rafaga_s: 15,
      atomizadores_reposo_s: 45,
    });
    // Un segundo arranque no cambia nada.
    const otra = new EstacionSimulada({ nombre: "caja1", archivoConsignas, archivoAjustes, conRafagasCaja: true });
    expect(otra.rafagaCaja).toEqual({ atomizadores_rafaga_s: 15, atomizadores_reposo_s: 45 });
  });

  it("una caja que venía con la niebla seguida queda con las ráfagas de fábrica", () => {
    const dir = carpetaTemporal();
    const archivoConsignas = path.join(dir, "caja1.consignas.json");
    writeFileSync(archivoConsignas, JSON.stringify(CONSIGNAS_DE_FABRICA)); // rafaga_s 120, reposo_s 0
    const e = new EstacionSimulada({ nombre: "caja1", archivoConsignas, conRafagasCaja: true });
    expect(e.rafagaCaja).toEqual(RAFAGA_CAJA_DE_FABRICA);
    expect(JSON.parse(readFileSync(archivoConsignas, "utf8")).humedad).toEqual({ objetivo_pct: 90, banda_pct: 5, regular: true, maxima_pct: null, vpd_objetivo_kpa: null, modo: "humedad" });
  });

  it("la migración recorta el reposo a la pausa más corta menos 1", () => {
    const dia = sinRafagas(CONSIGNAS_DE_FABRICA);
    const noche = structuredClone(dia);
    noche.tiempos_maximos.pausa_s = 60;
    expect(migrarRafagaCaja(RAFAGA_CAJA_DE_FABRICA, { atomizadores_rafaga_s: 20, atomizadores_reposo_s: 150 }, dia, noche)).toEqual({
      atomizadores_rafaga_s: 20,
      atomizadores_reposo_s: 59,
    });
    expect(migrarRafagaCaja(RAFAGA_CAJA_DE_FABRICA, null, dia, noche)).toEqual({ atomizadores_rafaga_s: 30, atomizadores_reposo_s: 59 });
    expect(migrarRafagaCaja(RAFAGA_CAJA_DE_FABRICA, null, dia, null)).toEqual(RAFAGA_CAJA_DE_FABRICA);
  });
});
