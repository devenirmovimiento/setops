// Cambios de fase programados: con reloj simulado y una estación simulada de verdad
// (HTTP en 127.0.0.1). Se aplican una sola vez, reintentan con la estación caída
// durante 24 h, respetan la cancelación y no tocan los tiempos máximos.

import { DatabaseSync } from "node:sqlite";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { ClienteEstacion } from "@/lib/api-estacion/cliente";
import { cerrarCultivo, crearCultivo, listarAnotaciones } from "@/lib/cultivos";
import { abrirBaseDeDatos } from "@/lib/db";
import { MIGRACIONES, aplicarMigraciones } from "@/lib/db/migraciones";
import { guardarEstacion, type Estacion } from "@/lib/estaciones";
import { listarEventos } from "@/lib/eventos";
import { PERFILES_PREDEFINIDOS, guardarPerfil, eliminarPerfil } from "@/lib/perfiles";
import {
  MARGEN_REINTENTO_S,
  Planificador,
  ProgramacionInvalida,
  buscarProgramacion,
  cancelarProgramacion,
  listarProgramaciones,
  programar,
} from "@/lib/programaciones";
import { arrancarSimulador, type SimuladorEnMarcha } from "../simulador/estacion-simulada";

const INICIO = Date.UTC(2026, 11, 1, 9, 0) / 1000;
const DIA = 86_400;
const SHIITAKE = PERFILES_PREDEFINIDOS.find((p) => p.id === "predefinido:shiitake")!;

let sim: SimuladorEnMarcha | null = null;
let db: DatabaseSync;
let estacion: Estacion;
let cultivoId: number;
let ahora: number;
let planificador: Planificador;

async function arrancar(puerto = 0) {
  sim = await arrancarSimulador({ nombre: "caja1", host: "127.0.0.1", reloj: false, puerto });
  return sim;
}

function cliente() {
  return new ClienteEstacion(estacion.direccion, { versionApi: 1 });
}

beforeEach(async () => {
  const s = await arrancar();
  db = abrirBaseDeDatos(":memory:");
  estacion = guardarEstacion(s.estacion.info(), `127.0.0.1:${s.puerto}`, "manual", db).estacion;
  cultivoId = crearCultivo(estacion.id, { nombre: "Gírgola 1", inicio: INICIO }, db).id;
  ahora = INICIO;
  planificador = new Planificador({ db, ahora: () => ahora, timeoutMs: 1000 });
});

afterEach(async () => {
  if (sim) await sim.parar();
  sim = null;
  db.close();
});

describe("programar", () => {
  it("guarda la programación pendiente con el nombre del perfil", () => {
    const p = programar(cultivoId, { perfil: SHIITAKE.id, cuando: INICIO + 14 * DIA }, ahora, db);
    expect(p).toMatchObject({ estado: "pendiente", perfil: SHIITAKE.id, perfil_nombre: SHIITAKE.nombre, detalle: "" });
    expect(listarProgramaciones(cultivoId, db)).toHaveLength(1);
  });

  it("rechaza un perfil que no existe, una fecha pasada y un cultivo cerrado", () => {
    expect(() => programar(cultivoId, { perfil: "propio:99", cuando: INICIO + DIA }, ahora, db)).toThrow(
      ProgramacionInvalida,
    );
    expect(() => programar(cultivoId, { perfil: SHIITAKE.id, cuando: INICIO - 3600 }, ahora, db)).toThrow(
      /ya ha pasado/,
    );
    expect(() => programar(cultivoId, { perfil: SHIITAKE.id, cuando: NaN }, ahora, db)).toThrow(ProgramacionInvalida);
    cerrarCultivo(cultivoId, INICIO + 10, db);
    expect(() => programar(cultivoId, { perfil: SHIITAKE.id, cuando: INICIO + DIA }, ahora, db)).toThrow(/cerrado/);
  });

  it("la migración se aplica sola sobre una base con cultivos y no los toca", () => {
    const vieja = new DatabaseSync(":memory:");
    vieja.exec("PRAGMA foreign_keys = ON");
    aplicarMigraciones(vieja, MIGRACIONES.filter((m) => m.id < 9));
    vieja.prepare("INSERT INTO estaciones (mac, nombre, direccion, origen) VALUES ('AA:BB:CC:DD:EE:FF', 'c', 'x', 'manual')").run();
    // Con SQL y no con crearCultivo, que ya cuenta con el esquema de hoy (plazas, estancias).
    vieja.prepare("INSERT INTO cultivos (estacion_id, nombre, inicio) VALUES (1, 'A', ?)").run(INICIO);
    const c = { id: 1 };
    expect(aplicarMigraciones(vieja)[0]).toBe(9);
    expect(programar(c.id, { perfil: SHIITAKE.id, cuando: INICIO + DIA }, INICIO, vieja).cultivo_id).toBe(c.id);
    vieja.close();
  });

  it("se borra con el cultivo", () => {
    programar(cultivoId, { perfil: SHIITAKE.id, cuando: INICIO + DIA }, ahora, db);
    db.prepare("DELETE FROM cultivos WHERE id = ?").run(cultivoId);
    expect(db.prepare("SELECT COUNT(*) AS n FROM programaciones").get()).toEqual({ n: 0 });
  });
});

describe("planificador", () => {
  it("no aplica nada antes de la hora y, vencida, la aplica una sola vez con anotación y evento", async () => {
    const p = programar(cultivoId, { perfil: SHIITAKE.id, cuando: INICIO + 14 * DIA }, ahora, db);

    ahora = INICIO + 14 * DIA - 60;
    expect((await planificador.vuelta()).aplicadas).toEqual([]);
    expect(buscarProgramacion(p.id, db)!.estado).toBe("pendiente");

    ahora = INICIO + 14 * DIA + 30;
    // Dos vueltas a la vez (un tic que se solapa) y otra después: una sola aplicación.
    const [a, b] = await Promise.all([planificador.vuelta(), planificador.vuelta()]);
    expect(a.aplicadas).toEqual([p.id]);
    expect(b).toBe(a);
    ahora += 60;
    expect((await planificador.vuelta()).aplicadas).toEqual([]);

    expect(buscarProgramacion(p.id, db)).toMatchObject({ estado: "aplicada", actualizada_en: INICIO + 14 * DIA + 30 });
    const consignas = await cliente().consignas();
    expect(consignas.humedad).toMatchObject(SHIITAKE.consignas.humedad);
    expect(consignas.co2).toEqual({ ...SHIITAKE.consignas.co2, minimo_ppm: null, regular: true });
    expect(consignas.temperatura).toEqual({ ...SHIITAKE.consignas.temperatura, regular: true, maxima_c: null });
    expect(consignas.renovacion).toEqual({ ...SHIITAKE.consignas.renovacion, regular: true });

    const fases = listarAnotaciones(cultivoId, db).filter((x) => x.tipo === "fase");
    expect(fases).toHaveLength(1);
    expect(fases[0]).toMatchObject({ ts: INICIO + 14 * DIA + 30, texto: `${SHIITAKE.nombre} (programado)` });

    const eventos = listarEventos(estacion.id, {}, db).eventos.filter((e) => e.tipo === "fase_programada");
    expect(eventos).toHaveLength(1);
    expect(eventos[0].mensaje).toContain(SHIITAKE.nombre);
    expect(eventos[0].datos).toMatchObject({ programacion: p.id, nuevo: { "humedad.objetivo_pct": 87 } });
  });

  it("la de un cultivo que comparte caja y no manda solo se anota: las consignas no se tocan", async () => {
    const antes = await cliente().consignas();
    const otro = crearCultivo(estacion.id, { nombre: "Segundo bloque", inicio: INICIO }, db);
    expect(otro.manda).toBe(0);
    const p = programar(otro.id, { perfil: SHIITAKE.id, cuando: INICIO + DIA }, ahora, db);
    ahora = INICIO + DIA;
    expect((await planificador.vuelta()).aplicadas).toEqual([p.id]);

    expect(await cliente().consignas()).toEqual(antes);
    expect(buscarProgramacion(p.id, db)).toMatchObject({ estado: "aplicada" });
    expect(buscarProgramacion(p.id, db)!.detalle).toMatch(/Solo anotada: en la caja manda «.+»/);
    const fases = listarAnotaciones(otro.id, db).filter((x) => x.tipo === "fase");
    expect(fases).toHaveLength(1);
    expect(fases[0].texto).toContain("sin cambiar las consignas");
    const evento = listarEventos(estacion.id, {}, db).eventos.find((e) => e.tipo === "fase_programada")!;
    expect(evento.datos).toMatchObject({ programacion: p.id, cultivo: otro.id, solo_anotada: true });
    // El que manda sigue aplicando las suyas.
    const q = programar(cultivoId, { perfil: SHIITAKE.id, cuando: INICIO + 2 * DIA }, ahora, db);
    ahora = INICIO + 2 * DIA;
    expect((await planificador.vuelta()).aplicadas).toEqual([q.id]);
    expect((await cliente().consignas()).humedad).toMatchObject(SHIITAKE.consignas.humedad);
  });

  it("habla con la estación usando su propia base, sin abrir la compartida", async () => {
    // Antes pedía el token de la estación a db() y, con dos workers de vitest migrando a la
    // vez web/datos/setops.db, la vuelta fallaba en silencio y no aplicaba nada.
    const global_ = globalThis as unknown as { __setopsDb?: DatabaseSync };
    global_.__setopsDb?.close();
    global_.__setopsDb = undefined;
    const p = programar(cultivoId, { perfil: SHIITAKE.id, cuando: INICIO + DIA }, ahora, db);
    ahora = INICIO + DIA;
    expect((await planificador.vuelta()).aplicadas).toEqual([p.id]);
    expect(global_.__setopsDb).toBeUndefined();
  });

  it("con la estación caída reintenta en cada vuelta y la aplica al volver", async () => {
    const puerto = sim!.puerto;
    const p = programar(cultivoId, { perfil: SHIITAKE.id, cuando: INICIO + DIA }, ahora, db);
    await sim!.parar();
    sim = null;

    ahora = INICIO + DIA;
    expect((await planificador.vuelta()).reintentos).toEqual([p.id]);
    ahora += 60;
    expect((await planificador.vuelta()).reintentos).toEqual([p.id]);
    const pendiente = buscarProgramacion(p.id, db)!;
    expect(pendiente.estado).toBe("pendiente");
    expect(pendiente.detalle).toMatch(/127\.0\.0\.1/);
    expect(listarAnotaciones(cultivoId, db)).toHaveLength(0);

    await arrancar(puerto);
    ahora = INICIO + DIA + 5 * 3600;
    expect((await planificador.vuelta()).aplicadas).toEqual([p.id]);
    expect(buscarProgramacion(p.id, db)).toMatchObject({ estado: "aplicada", detalle: "" });
    expect((await cliente().consignas()).humedad).toMatchObject(SHIITAKE.consignas.humedad);
    const evento = listarEventos(estacion.id, {}, db).eventos.find((e) => e.tipo === "fase_programada")!;
    expect(evento.mensaje).toContain("300 min de retraso");
  });

  it("pasadas 24 h sin respuesta queda fallida, con evento y sin aplicarse después", async () => {
    const puerto = sim!.puerto;
    const p = programar(cultivoId, { perfil: SHIITAKE.id, cuando: INICIO + DIA }, ahora, db);
    await sim!.parar();
    sim = null;

    ahora = INICIO + DIA + 60;
    expect((await planificador.vuelta()).reintentos).toEqual([p.id]);
    ahora = INICIO + DIA + MARGEN_REINTENTO_S + 60;
    expect((await planificador.vuelta()).fallidas).toEqual([p.id]);
    const fallida = buscarProgramacion(p.id, db)!;
    expect(fallida.estado).toBe("fallida");
    expect(fallida.detalle).toMatch(/pasadas 24 h/);

    await arrancar(puerto);
    const antes = await cliente().consignas();
    ahora += 60;
    expect(await planificador.vuelta()).toEqual({ aplicadas: [], fallidas: [], reintentos: [], canceladas: [] });
    expect(await cliente().consignas()).toEqual(antes);
    expect(listarAnotaciones(cultivoId, db)).toHaveLength(0);
    expect(listarEventos(estacion.id, {}, db).eventos.map((e) => e.tipo)).toContain("fase_programada_fallida");
  });

  it("tras reiniciar la web aplica lo vencido hace menos de 24 h y marca fallido lo más antiguo", async () => {
    const reciente = programar(cultivoId, { perfil: SHIITAKE.id, cuando: INICIO + 2 * DIA }, ahora, db);
    const antigua = programar(cultivoId, { perfil: "predefinido:melena", cuando: INICIO + DIA }, ahora, db);
    // La web estuvo apagada: el primer planificador que arranca es este, ya pasada la hora.
    ahora = INICIO + 2 * DIA + 20 * 3600;
    const r = await new Planificador({ db, ahora: () => ahora, timeoutMs: 1000 }).vuelta();
    expect(r.fallidas).toEqual([antigua.id]);
    expect(r.aplicadas).toEqual([reciente.id]);
    expect(buscarProgramacion(antigua.id, db)!.detalle).toMatch(/no se aplica tarde/);
    expect((await cliente().consignas()).humedad).toMatchObject(SHIITAKE.consignas.humedad);
  });

  it("una programación cancelada no se aplica", async () => {
    const p = programar(cultivoId, { perfil: SHIITAKE.id, cuando: INICIO + DIA }, ahora, db);
    const antes = await cliente().consignas();
    expect(cancelarProgramacion(p.id, ahora, db)!.estado).toBe("cancelada");
    ahora = INICIO + DIA + 60;
    expect((await planificador.vuelta()).aplicadas).toEqual([]);
    expect(buscarProgramacion(p.id, db)!.estado).toBe("cancelada");
    expect(await cliente().consignas()).toEqual(antes);
    expect(listarAnotaciones(cultivoId, db)).toHaveLength(0);
    // Cancelar algo ya resuelto no lo cambia.
    const q = programar(cultivoId, { perfil: SHIITAKE.id, cuando: ahora }, ahora, db);
    await planificador.vuelta();
    expect(cancelarProgramacion(q.id, ahora, db)!.estado).toBe("aplicada");
  });

  it("el perfil aplicado no cambia tiempos_maximos", async () => {
    const propios = await cliente().cambiarConsignas({ tiempos_maximos: { calentador_s: 900, atomizadores_s: 240 } });
    expect(propios.tiempos_maximos).toMatchObject({ calentador_s: 900, atomizadores_s: 240 });
    const p = programar(cultivoId, { perfil: SHIITAKE.id, cuando: INICIO + DIA }, ahora, db);
    ahora = INICIO + DIA;
    expect((await planificador.vuelta()).aplicadas).toEqual([p.id]);
    const despues = await cliente().consignas();
    expect(despues.tiempos_maximos).toEqual(propios.tiempos_maximos);
    expect(despues.humedad).toMatchObject(SHIITAKE.consignas.humedad);
  });

  it("si el cultivo se cierra antes, se cancela; si el perfil propio se borra, falla", async () => {
    const { perfil } = guardarPerfil("Mi fase", SHIITAKE.consignas, db);
    const p = programar(cultivoId, { perfil: perfil.id, cuando: INICIO + DIA }, ahora, db);
    eliminarPerfil(Number(perfil.id.split(":")[1]), db);
    ahora = INICIO + DIA;
    expect((await planificador.vuelta()).fallidas).toEqual([p.id]);
    expect(buscarProgramacion(p.id, db)!.detalle).toMatch(/perfil ya no existe/);

    const q = programar(cultivoId, { perfil: SHIITAKE.id, cuando: INICIO + 2 * DIA }, ahora, db);
    cerrarCultivo(cultivoId, INICIO + DIA + 10, db);
    ahora = INICIO + 2 * DIA;
    expect((await planificador.vuelta()).canceladas).toEqual([q.id]);
    expect(buscarProgramacion(q.id, db)!.estado).toBe("cancelada");
  });
});
