// Registro de arranques de la placa (`GET /api/registro`, src/lib/arranques.ts): la
// validación del cliente, y el recolector contra el simulador anotando cada arranque que
// no hubiera visto una sola vez, aunque la web se reinicie o esté apagada mientras tanto.

import type { DatabaseSync } from "node:sqlite";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ClienteEstacion, ErrorEstacion, comprobarRegistro } from "@/lib/api-estacion/cliente";
import { anotarArranques, arranquesNuevos, ultimoArranqueVisto } from "@/lib/arranques";
import { abrirBaseDeDatos } from "@/lib/db";
import { eliminarEstacion, guardarEstacion, type Estacion } from "@/lib/estaciones";
import { listarEventos } from "@/lib/eventos";
import { Recolector } from "@/lib/recolector";
import { arrancarSimulador, type SimuladorEnMarcha } from "../simulador/estacion-simulada";

const INICIO = Date.UTC(2026, 11, 1, 10, 0, 0);

let sim: SimuladorEnMarcha;
let db: DatabaseSync;
let reloj: number;
let estacion: Estacion;

const reinicios = () =>
  listarEventos(estacion.id, {}, db)
    .eventos.filter((e) => e.tipo === "reinicio")
    .reverse();

function nuevoRecolector(): Recolector {
  return new Recolector({ db, ahora: () => reloj, cliente: { timeoutMs: 1000 } });
}

/** Una vuelta del recolector con su lectura del registro terminada; luego pasan `segundos`. */
async function sondeo(recolector: Recolector, segundos = 10): Promise<void> {
  await recolector.vuelta();
  await recolector.registrosLeidos();
  sim.estacion.paso(segundos);
  reloj += segundos * 1000;
}

beforeEach(async () => {
  sim = await arrancarSimulador({ nombre: "caja1", host: "127.0.0.1", reloj: false });
  db = abrirBaseDeDatos(":memory:");
  estacion = guardarEstacion(sim.estacion.info(), `127.0.0.1:${sim.puerto}`, "manual", db).estacion;
  reloj = INICIO;
  vi.spyOn(console, "info").mockImplementation(() => {});
});
afterEach(async () => {
  vi.restoreAllMocks();
  await sim.parar();
  db.close();
});

describe("GET /api/registro en el cliente", () => {
  it("lee el registro del simulador y diagnostico.arranques en el estado", async () => {
    sim.estacion.paso(7200);
    sim.estacion.reiniciar("perro_guardian");
    const cliente = new ClienteEstacion(`127.0.0.1:${sim.puerto}`);
    expect(await cliente.registro()).toEqual({
      arranques: 2,
      reinicios: [
        { n: 1, motivo: "encendido", duracion_s: 7200 },
        { n: 2, motivo: "perro_guardian", duracion_s: null },
      ],
    });
    expect((await cliente.estado()).diagnostico?.arranques).toBe(2);
    expect((await cliente.info()).capacidades).toContain("registro");
  });

  it("guarda como mucho 16, del más viejo al más nuevo", async () => {
    for (let i = 0; i < 20; i++) sim.estacion.reiniciar("reinicio_pedido");
    const r = sim.estacion.registroArranques();
    expect(r.arranques).toBe(21);
    expect(r.reinicios.map((x) => x.n)).toEqual(Array.from({ length: 16 }, (_, i) => i + 6));
    expect(comprobarRegistro(r)).toEqual(r);
  });

  it.each([
    ["no es un objeto", []],
    ["sin arranques", { reinicios: [] }],
    ["más de 16", { arranques: 17, reinicios: Array.from({ length: 17 }, (_, i) => ({ n: i + 1, motivo: "otro", duracion_s: 1 })) }],
    ["números que no suben", { arranques: 2, reinicios: [{ n: 2, motivo: "otro", duracion_s: 1 }, { n: 2, motivo: "otro", duracion_s: null }] }],
    ["el último no es el contador", { arranques: 3, reinicios: [{ n: 2, motivo: "otro", duracion_s: null }] }],
    ["contador sin arranques", { arranques: 3, reinicios: [] }],
    ["duración negativa", { arranques: 1, reinicios: [{ n: 1, motivo: "otro", duracion_s: -1 }] }],
  ])("rechaza un registro que no vale: %s", (_, v) => {
    expect(() => comprobarRegistro(v)).toThrow(ErrorEstacion);
  });

  it("un registro vacío vale", () => {
    expect(comprobarRegistro({ arranques: 0, reinicios: [] })).toEqual({ arranques: 0, reinicios: [] });
  });
});

describe("arranquesNuevos", () => {
  const registro = (desde: number, hasta: number) => ({
    arranques: hasta,
    reinicios: Array.from({ length: hasta - desde + 1 }, (_, i) => ({ n: desde + i, motivo: "otro", duracion_s: null })),
  });

  it("los posteriores al último visto, y cuántos ya no guarda la placa", () => {
    expect(arranquesNuevos(registro(1, 5), 3)).toMatchObject({ nuevos: [{ n: 4 }, { n: 5 }], perdidos: 0 });
    expect(arranquesNuevos(registro(10, 25), 3).perdidos).toBe(6);
    expect(arranquesNuevos(registro(1, 5), 5)).toEqual({ nuevos: [], perdidos: 0 });
  });

  it("si el contador de la placa es menor que lo visto (NVS borrada), todo es nuevo", () => {
    expect(arranquesNuevos(registro(1, 2), 40)).toMatchObject({ nuevos: [{ n: 1 }, { n: 2 }], perdidos: 0 });
  });
});

describe("el recolector anota los arranques no vistos", () => {
  it("la primera vez solo toma nota del número: los arranques de antes de vigilarla no se anotan", async () => {
    sim.estacion.reiniciar("perro_guardian");
    sim.estacion.reiniciar("caida_tension");
    expect(ultimoArranqueVisto(estacion.id, db)).toBeNull();
    await sondeo(nuevoRecolector());
    expect(ultimoArranqueVisto(estacion.id, db)).toBe(3);
    expect(reinicios()).toEqual([]);
  });

  it("cada reinicio se anota una sola vez, con su motivo y lo que duró el anterior", async () => {
    const recolector = nuevoRecolector();
    await sondeo(recolector, 3 * 3600 + 120);
    await sondeo(recolector);
    sim.estacion.reiniciar("perro_guardian");
    const vuelve = reloj;
    await sondeo(recolector, 30);
    for (let i = 0; i < 5; i++) await sondeo(recolector);
    expect(reinicios()).toHaveLength(1);
    const [e] = reinicios();
    expect(e).toMatchObject({
      gravedad: "aviso",
      mensaje: "Arranque n.º 2: perro guardián (el firmware se colgó) (el arranque anterior duró al menos 3 h)",
      datos: { n: 2, motivo: "perro_guardian", duracion_anterior_s: 3 * 3600 },
    });
    // Empezó al reiniciarse la caja, no cuando la web lo vio.
    expect(e.ts).toBe(Math.floor(vuelve / 1000));
    expect(ultimoArranqueVisto(estacion.id, db)).toBe(2);
    // El panel en profundidad enseña el último registro leído.
    expect(recolector.registroArranques(estacion.id)?.arranques).toBe(2);

    // Un reinicio pedido se anota como información.
    sim.estacion.reiniciar("reinicio_pedido");
    await sondeo(recolector);
    expect(reinicios().map((x) => [x.datos?.n, x.gravedad])).toEqual([
      [2, "aviso"],
      [3, "info"],
    ]);
  });

  it("con la web apagada se anotan después todos los que no vio, y un reinicio de la web no repite ninguno", async () => {
    await sondeo(nuevoRecolector());
    // La web se apaga; la caja se reinicia tres veces mientras.
    sim.estacion.paso(7200);
    sim.estacion.reiniciar("caida_tension");
    sim.estacion.paso(3600);
    sim.estacion.reiniciar("caida_tension");
    sim.estacion.paso(600);
    sim.estacion.reiniciar("panico");
    sim.estacion.paso(60);
    reloj += 7200_000 + 3600_000 + 660_000;

    const otra = nuevoRecolector();
    await sondeo(otra);
    await sondeo(otra);
    const vistos = reinicios();
    expect(vistos.map((e) => [e.datos?.n, e.datos?.motivo])).toEqual([
      [2, "caida_tension"],
      [3, "caida_tension"],
      [4, "panico"],
    ]);
    // Las horas salen de las duraciones que guarda la placa: aproximadas salvo la última.
    // `fin`: al leer el registro, tras el primer sondeo de 10 s y las tres horas largas apagada.
    const fin = Math.floor(INICIO / 1000) + 10 + 7200 + 3600 + 660;
    expect(vistos.map((e) => e.ts)).toEqual([fin - 60 - 3600, fin - 60, fin - 60]);
    expect(vistos.map((e) => e.datos?.hora_aproximada ?? false)).toEqual([true, true, false]);

    // Otra web más (otro reinicio de la web): nada nuevo.
    await sondeo(nuevoRecolector());
    expect(reinicios()).toHaveLength(3);
  });

  it("si la placa ha olvidado más de 16, el primero que se anota dice cuántos se perdieron", async () => {
    await sondeo(nuevoRecolector());
    for (let i = 0; i < 20; i++) sim.estacion.reiniciar("perro_guardian");
    await sondeo(nuevoRecolector());
    const vistos = reinicios();
    expect(vistos).toHaveLength(16);
    expect(vistos[0].datos).toMatchObject({ n: 6, perdidos: 4 });
    expect(vistos[0].mensaje).toMatch(/antes hubo 4 que la placa ya no guarda$/);
  });

  it("un firmware sin la capacidad sigue anotando el reinicio por la bajada del uptime", async () => {
    sim.estacion.conRegistro = false;
    const recolector = nuevoRecolector();
    await sondeo(recolector, 600);
    await sondeo(recolector);
    sim.estacion.reiniciar("perro_guardian");
    await sondeo(recolector);
    expect(reinicios()).toMatchObject([{ mensaje: expect.stringMatching(/^Se ha reiniciado \(llevaba 12 min encendida\)/) }]);
    expect(ultimoArranqueVisto(estacion.id, db)).toBeNull();
  });

  it("si la lectura del registro falla, no anota nada y lo reintenta pasado un minuto", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const recolector = nuevoRecolector();
    await sondeo(recolector);
    sim.estacion.reiniciar("perro_guardian");
    // La placa responde un registro que no vale.
    const bueno = sim.estacion.registroArranques.bind(sim.estacion);
    sim.estacion.registroArranques = () => ({ arranques: 5, reinicios: [] });
    await sondeo(recolector);
    sim.estacion.registroArranques = bueno;
    await sondeo(recolector);
    expect(reinicios()).toEqual([]);
    await sondeo(recolector, 60);
    await sondeo(recolector);
    expect(reinicios().map((e) => e.datos?.n)).toEqual([2]);
  });
});

describe("al quitar una estación", () => {
  it("el recolector olvida su registro de arranques y su pausa", async () => {
    const recolector = nuevoRecolector();
    await sondeo(recolector);
    expect(recolector.registroArranques(estacion.id)).toBeDefined();
    recolector.pausar(estacion.id);
    expect(eliminarEstacion(estacion.id, db)).toBe(true);
    await recolector.vuelta();
    expect(recolector.registroArranques(estacion.id)).toBeUndefined();
    expect(recolector.enPausaPorActualizacion(estacion.id)).toBe(false);
  });
});

describe("anotarArranques", () => {
  it("es idempotente y no hace nada con una estación quitada", () => {
    const registro = { arranques: 2, reinicios: [{ n: 1, motivo: "encendido", duracion_s: 10 }, { n: 2, motivo: "otro", duracion_s: null }] };
    db.prepare("UPDATE estaciones SET ultimo_arranque = 1 WHERE id = ?").run(estacion.id);
    const opciones = { uptime_s: 5, ahora_ms: INICIO, db };
    expect(anotarArranques(estacion.id, registro, opciones).anotados).toBe(1);
    expect(anotarArranques(estacion.id, registro, opciones).anotados).toBe(0);
    expect(anotarArranques(9999, registro, opciones)).toEqual({ anotados: 0, perdidos: 0 });
    expect(reinicios()).toHaveLength(1);
  });
});
