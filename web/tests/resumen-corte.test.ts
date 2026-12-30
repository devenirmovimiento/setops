// El resumen de un corte (src/lib/resumen-corte.ts) que anota el recolector al volver a ver una caja
// de la que faltan más de 30 minutos: con el simulador y su historial, y el reloj en la mano.

import type { DatabaseSync } from "node:sqlite";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { crearCultivo } from "@/lib/cultivos";
import { abrirBaseDeDatos } from "@/lib/db";
import { guardarEspecie } from "@/lib/especies-propias";
import { guardarEstacion, type Estacion } from "@/lib/estaciones";
import { listarEventos } from "@/lib/eventos";
import { olvidarHistoricoEnCache } from "@/lib/historico";
import { Recolector } from "@/lib/recolector";
import { arrancarSimulador, type SimuladorEnMarcha } from "../simulador/estacion-simulada";

const INICIO = Date.UTC(2026, 11, 1, 10, 0, 0);
let sim: SimuladorEnMarcha;
let db: DatabaseSync;
let reloj: number;
let estacion: Estacion;

const resumenes = () => listarEventos(estacion.id, {}, db).eventos.filter((e) => e.tipo === "resumen_corte");
const recolector = () => new Recolector({ db, ahora: () => reloj });

async function webEnMarcha(r: Recolector, segundos: number): Promise<void> {
  for (let s = 0; s < segundos; s += 10) {
    await r.vuelta();
    await r.rellenosTerminados();
    sim.estacion.paso(10);
    reloj += 10_000;
  }
}
function webApagada(segundos: number): void {
  for (let s = 0; s < segundos; s += 10) sim.estacion.paso(10);
  reloj += segundos * 1000;
}

beforeEach(async () => {
  sim = await arrancarSimulador({ nombre: "caja1", host: "127.0.0.1", reloj: false });
  sim.estacion.reiniciar("encendido");
  db = abrirBaseDeDatos(":memory:");
  estacion = guardarEstacion(sim.estacion.info(), `127.0.0.1:${sim.puerto}`, "manual", db).estacion;
  reloj = INICIO;
  vi.spyOn(console, "info").mockImplementation(() => {});
  vi.spyOn(console, "warn").mockImplementation(() => {});
});
afterEach(async () => {
  vi.restoreAllMocks();
  olvidarHistoricoEnCache();
  await sim.parar();
  db.close();
});

describe("resumen de un corte", () => {
  it("al volver de una hora sin ver la caja: cuánto duró, lo recuperado y lo peor, una sola vez", async () => {
    await webEnMarcha(recolector(), 300);
    webApagada(3_600);
    await webEnMarcha(recolector(), 180);
    const [r, ...mas] = resumenes();
    expect(mas).toEqual([]);
    expect(r.gravedad).toBe("info");
    expect(r.mensaje).toMatch(/^1 h( \d+ min)? sin lecturas, de 11:04 a 12:05\. Recuperados .* del historial de la placa\. Lo peor de ese rato: /);
    expect(r.mensaje).toMatch(/Temperatura .* °C \(consigna .* °C\); Humedad|Humedad .* % \(consigna .* %\)/);
    const datos = typeof r.datos === "string" ? JSON.parse(r.datos) : r.datos;
    expect(datos.recuperados_min).toBeGreaterThanOrEqual(59);
  });

  it("un corte de menos de 30 minutos no se resume, ni la primera vez que se ve una caja", async () => {
    await webEnMarcha(recolector(), 300);
    expect(resumenes()).toEqual([]);
    webApagada(1_500);
    await webEnMarcha(recolector(), 120);
    expect(resumenes()).toEqual([]);
  });

  it("si en el corte se pasó de un límite crítico, lo dice y es grave", async () => {
    guardarEspecie(
      { nombre: "Alpina", cientifico: "", tipo: "planta", notas: { dificultad: null }, fases: [{ nombre: "Crecimiento", dias: null, temperatura: null, humedad: null, perfil: null, criticos: { temperatura: { min: null, max: 5, aguante_min: null } } }] },
      null,
      db,
    );
    crearCultivo(estacion.id, { nombre: "A", especie: "Alpina", tipo: "planta", inicio: INICIO / 1000 - 3_600 }, db);
    await webEnMarcha(recolector(), 120);
    webApagada(3_600);
    await webEnMarcha(recolector(), 120);
    const [r] = resumenes();
    expect(r.gravedad).toBe("grave");
    expect(r.mensaje).toContain("(límite crítico 5 °C)");
  });

  it("si la placa se reinició entretanto, lo dice", async () => {
    await webEnMarcha(recolector(), 300);
    webApagada(3_600);
    sim.estacion.reiniciar("encendido");
    await webEnMarcha(recolector(), 120);
    const [r] = resumenes();
    expect(r.mensaje).toContain("No se ha podido recuperar nada del historial de la placa, que se ha reiniciado entretanto. Al volver:");
  });
});
