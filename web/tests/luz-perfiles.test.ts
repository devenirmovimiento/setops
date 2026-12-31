// El horario de luz de los perfiles (src/lib/horario-luz.ts y luz-caja.ts) contra el simulador: el
// cambio de fase programado lo pone con las consignas, una caja sin luz lo dice sin fallar y un
// perfil sin horario no la toca. Y a mano, por lotes, en los archivos y en lo que se lee.

import { DatabaseSync } from "node:sqlite";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { aplicarConsignas } from "@/lib/acciones-caja";
import { ClienteEstacion } from "@/lib/api-estacion/cliente";
import { FUNCIONES_DE_FABRICA, LUZ_REGULABLE_DE_FABRICA, luzDentro } from "@/lib/api-estacion/funciones";
import { leerCampoBrillo } from "@/lib/brillo-luz";
import { crearCultivo } from "@/lib/cultivos";
import { abrirBaseDeDatos } from "@/lib/db";
import { MIGRACIONES, aplicarMigraciones } from "@/lib/db/migraciones";
import { guardarEstacion, listarEstaciones, type Estacion } from "@/lib/estaciones";
import { listarEventos } from "@/lib/eventos";
import { nodosDeReceta } from "@/lib/flujo";
import { NOTA_LUZ_APAGADA, TRAMO_LUZ_APAGADA, camposDeLuz, horarioDePlaca, leerCamposLuz, luzParaPlaca, textoHorarioLuz, validarHorarioLuz, type HorarioLuz } from "@/lib/horario-luz";
import { preverLote } from "@/lib/lotes";
import { hayCajaSinLuzApagada, textoLuzDeCaja } from "@/lib/luz-caja";
import { PERFILES_PREDEFINIDOS, PERFILES_SETAS, buscarPerfil, guardarPerfil, listarPerfiles, type Perfil } from "@/lib/perfiles";
import { archivoDePerfiles, importarPerfiles } from "@/lib/perfiles-archivo";
import { Planificador, buscarProgramacion, programar } from "@/lib/programaciones";
import { guardarReceta } from "@/lib/recetas";
import { archivoDeReceta, importarReceta } from "@/lib/recetas-archivo";
import { arrancarSimulador, type SimuladorEnMarcha } from "../simulador/estacion-simulada";

const compartida = vi.hoisted(() => ({ db: null as DatabaseSync | null }));
vi.mock("@/lib/db", async (original) => ({
  ...(await original<typeof import("@/lib/db")>()),
  db: () => compartida.db!,
}));

const INICIO = Date.UTC(2026, 11, 1, 9, 0) / 1000;
const DIA = 86_400;
const VEGETATIVO: HorarioLuz = { encender_min: 6 * 60, apagar_min: 0 };
const FLORACION: HorarioLuz = { encender_min: 8 * 60, apagar_min: 20 * 60 };
/** La luz de la placa con ese horario: el brillo, la rampa y el corte siguen como estaban, los de fábrica. */
const enLaPlaca = (horario: HorarioLuz) => ({ ...LUZ_REGULABLE_DE_FABRICA, apagada: false, ...(horario as object) });
// Distintas de las que trae el simulador, para que haya algo que escribir.
const CONSIGNAS = { ...PERFILES_PREDEFINIDOS[1].consignas, co2: { maximo_ppm: 1111 } };

let db: DatabaseSync;
let sims: SimuladorEnMarcha[] = [];
let ahora: number;
let alPonerLuz: ReturnType<typeof vi.fn<(id: number, f: unknown) => void>>;
let planificador: Planificador;

async function caja(conLuz: boolean, puerto = 0, sinLuzApagada = false): Promise<{ sim: SimuladorEnMarcha; estacion: Estacion }> {
  const sim = await arrancarSimulador({
    nombre: conLuz ? "con-luz" : "sin-luz",
    host: "127.0.0.1",
    reloj: false,
    puerto,
    sinLuzApagada,
    ...(conLuz ? { salidasExtra: [{ id: "luz_1", funcion: "luz" as const, pin: 13 }] } : {}),
  });
  sims.push(sim);
  return { sim, estacion: guardarEstacion(sim.estacion.info(), `127.0.0.1:${sim.puerto}`, "manual", db).estacion };
}

const conLuz = (nombre: string, luz: HorarioLuz | null): Perfil => guardarPerfil(nombre, CONSIGNAS, db, null, luz).perfil;
const eventos = (e: Estacion, tipo: string) => listarEventos(e.id, {}, db).eventos.filter((x) => x.tipo === tipo);
const luzDe = async (e: Estacion) => (await new ClienteEstacion(e.direccion, { versionApi: 1 }).funciones()).luz;

beforeEach(() => {
  db = abrirBaseDeDatos(":memory:");
  compartida.db = db;
  (globalThis as { __setopsRecolector?: unknown }).__setopsRecolector = undefined;
  ahora = INICIO;
  alPonerLuz = vi.fn();
  planificador = new Planificador({ db, ahora: () => ahora, alPonerLuz });
});

afterEach(async () => {
  await Promise.all(sims.map((s) => s.parar().catch(() => {})));
  sims = [];
  db.close();
});

describe("el horario", () => {
  it("se dice en horas, también cruzando la medianoche", () => {
    expect(textoHorarioLuz(VEGETATIVO)).toBe("luz 18 h (06:00–00:00)");
    expect(textoHorarioLuz({ encender_min: 1200, apagar_min: 435 })).toBe("luz 11 h 15 min (20:00–07:15)");
    expect(textoHorarioLuz("apagada")).toBe("luz siempre apagada");
  });

  it("respeta los límites de la placa: un tramo de 1 min a 20 h", () => {
    expect(validarHorarioLuz({ encender_min: 0, apagar_min: 1200 })).toMatchObject({ ok: true });
    expect(validarHorarioLuz({ encender_min: 0, apagar_min: 1201 })).toMatchObject({ ok: false });
    expect(validarHorarioLuz({ encender_min: 480, apagar_min: 480 })).toMatchObject({ ok: false });
    expect(validarHorarioLuz({ encender_min: -1, apagar_min: 480 })).toMatchObject({ ok: false });
    expect(validarHorarioLuz(TRAMO_LUZ_APAGADA)).toMatchObject({ ok: true });
    expect(() => conLuz("Mala", { encender_min: 0, apagar_min: 1300 })).toThrow();
  });

  it("va y vuelve por los campos del formulario", () => {
    for (const luz of [null, "apagada", VEGETATIVO] as const) {
      const c = camposDeLuz(luz);
      expect(leerCamposLuz(c.luz_modo, c["luz.encender_min"], c["luz.apagar_min"])).toEqual({ ok: true, luz });
    }
    expect(leerCamposLuz("horario", "", "20:00")).toMatchObject({ ok: false, detalles: [{ campo: "luz.encender_min" }] });
  });

  it("un formulario sin esos campos conserva el que tuviera el perfil", () => {
    conLuz("Vegetativo", VEGETATIVO);
    expect(guardarPerfil("Vegetativo", CONSIGNAS, db).perfil.luz).toEqual(VEGETATIVO);
    expect(guardarPerfil("Vegetativo", CONSIGNAS, db, null, null).perfil.luz).toBeNull();
  });

  it("los perfiles de setas de serie no llevan horario, y la migración 60 no se lo pone a los que ya había", () => {
    expect(PERFILES_SETAS.every((p) => p.luz === null)).toBe(true);
    const vieja = new DatabaseSync(":memory:");
    aplicarMigraciones(vieja, MIGRACIONES.filter((m) => m.id < 60));
    vieja
      .prepare(
        `INSERT INTO perfiles (nombre, hr_objetivo_pct, hr_banda_pct, co2_maximo_ppm, t_objetivo_c, t_banda_c, renovacion_periodo_s, renovacion_duracion_s)
         VALUES ('Mío', 90, 3, 1000, 18, 1, 1800, 60)`,
      )
      .run();
    expect(aplicarMigraciones(vieja)[0]).toBe(60);
    expect(listarPerfiles(vieja).find((p) => p.propio)).toMatchObject({ nombre: "Mío", luz: null });
    vieja.close();
  });
});

describe("cambio de fase programado", () => {
  it("cambia el fotoperiodo con las consignas y lo deja en el registro de la caja", async () => {
    const { sim, estacion } = await caja(true);
    const cultivo = crearCultivo(estacion.id, { nombre: "Tomate", inicio: INICIO }, db).id;
    const una = programar(cultivo, { perfil: conLuz("Vegetativo", VEGETATIVO).id, cuando: INICIO + DIA }, ahora, db);
    const otra = programar(cultivo, { perfil: conLuz("Floración", FLORACION).id, cuando: INICIO + 30 * DIA }, ahora, db);

    ahora = INICIO + DIA + 30;
    expect((await planificador.vuelta()).aplicadas).toEqual([una.id]);
    expect(sim.estacion.funciones.luz).toEqual(enLaPlaca(VEGETATIVO));
    expect(await new ClienteEstacion(estacion.direccion, { versionApi: 1 }).consignas()).toMatchObject({ co2: { maximo_ppm: CONSIGNAS.co2.maximo_ppm } });

    ahora = INICIO + 30 * DIA + 30;
    expect((await planificador.vuelta()).aplicadas).toEqual([otra.id]);
    expect(await luzDe(estacion)).toEqual(enLaPlaca(FLORACION));
    expect(buscarProgramacion(otra.id, db)).toMatchObject({ estado: "aplicada", detalle: "" });
    expect(eventos(estacion, "funciones").map((e) => e.mensaje)).toEqual([
      "Horario de luz del perfil «Floración»: luz 12 h (08:00–20:00) (antes, luz 18 h (06:00–00:00))",
      expect.stringContaining("Horario de luz del perfil «Vegetativo»: luz 18 h (06:00–00:00) (antes,"),
    ]);
    expect(alPonerLuz).toHaveBeenCalledTimes(2);
  });

  it("también el de una receta, y su flujo dice las horas de luz de cada fase", async () => {
    const { sim, estacion } = await caja(true);
    const receta = guardarReceta(
      { nombre: "Albahaca", tipo: "planta", descripcion: "", fases: [{ nombre: "Vegetativa", perfil: conLuz("Vegetativo", VEGETATIVO).id, dias: null }] } as never,
      null,
      db,
    );
    const perfiles = new Map(listarPerfiles(db).map((p) => [p.id, p]));
    expect(nodosDeReceta(receta, perfiles)[0].luz).toEqual(VEGETATIVO);
    const cultivo = crearCultivo(estacion.id, { nombre: "Albahaca 1", inicio: INICIO }, db).id;
    programar(cultivo, { perfil: receta.fases[0].perfil, cuando: INICIO }, ahora, db);
    await planificador.vuelta();
    expect(sim.estacion.funciones.luz).toEqual(enLaPlaca(VEGETATIVO));
  });

  it("una caja sin luz no falla: recibe las consignas y se avisa", async () => {
    const { estacion } = await caja(false);
    const cultivo = crearCultivo(estacion.id, { nombre: "Tomate", inicio: INICIO }, db).id;
    const p = programar(cultivo, { perfil: conLuz("Vegetativo", VEGETATIVO).id, cuando: INICIO }, ahora, db);
    expect((await planificador.vuelta()).aplicadas).toEqual([p.id]);
    expect(buscarProgramacion(p.id, db)).toMatchObject({ estado: "aplicada", detalle: expect.stringContaining("no tiene salida de luz") });
    expect(eventos(estacion, "fase_programada")[0].mensaje).toContain("no tiene salida de luz");
    expect(eventos(estacion, "funciones")).toEqual([]);
    expect((await new ClienteEstacion(estacion.direccion, { versionApi: 1 }).consignas()).co2.maximo_ppm).toBe(CONSIGNAS.co2.maximo_ppm);
  });

  it("un perfil sin horario no toca la luz", async () => {
    const { sim, estacion } = await caja(true);
    const antes = structuredClone(sim.estacion.funciones.luz);
    const pedidas: string[] = [];
    const espia = new Planificador({
      db,
      ahora: () => ahora,
      fetch: ((u: string | URL | Request, o?: RequestInit) => {
        pedidas.push(`${o?.method ?? "GET"} ${new URL(String(u)).pathname}`);
        return fetch(u, o);
      }) as typeof fetch,
    });
    const cultivo = crearCultivo(estacion.id, { nombre: "Gírgola", inicio: INICIO }, db).id;
    const p = programar(cultivo, { perfil: conLuz("Sin horario", null).id, cuando: INICIO }, ahora, db);
    expect((await espia.vuelta()).aplicadas).toEqual([p.id]);
    expect(pedidas).toContain("PUT /api/consignas");
    expect(pedidas).not.toContain("PUT /api/funciones");
    expect(eventos(estacion, "funciones")).toEqual([]);
    expect(sim.estacion.funciones.luz).toEqual(antes);
  });

  it("con la caja caída se reintenta, y al volver pone la luz y las consignas", async () => {
    const { sim, estacion } = await caja(true);
    const cultivo = crearCultivo(estacion.id, { nombre: "Tomate", inicio: INICIO }, db).id;
    const p = programar(cultivo, { perfil: conLuz("Germinación", "apagada").id, cuando: INICIO }, ahora, db);
    await sim.parar();
    expect((await planificador.vuelta()).reintentos).toEqual([p.id]);
    expect(eventos(estacion, "funciones")).toEqual([]);
    const { sim: vuelta } = await caja(true, sim.puerto);
    ahora += 60;
    expect((await planificador.vuelta()).aplicadas).toEqual([p.id]);
    expect(vuelta.estacion.funciones.luz).toEqual({ ...enLaPlaca(TRAMO_LUZ_APAGADA), apagada: true });
  });

  it("con variante de noche, el ciclo que queda en la placa no pisa el horario de luz", async () => {
    const { sim, estacion } = await caja(true);
    const noche = { activa: true, dia_desde: 480, noche_desde: 1260, consignas: { ...CONSIGNAS, co2: { maximo_ppm: 1500 } } };
    const perfil = guardarPerfil("Con noche", CONSIGNAS, db, noche, VEGETATIVO).perfil;
    const cultivo = crearCultivo(estacion.id, { nombre: "Tomate", inicio: INICIO }, db).id;
    programar(cultivo, { perfil: perfil.id, cuando: INICIO }, ahora, db);
    expect((await planificador.vuelta()).aplicadas).toHaveLength(1);
    expect(sim.estacion.funciones).toMatchObject({ luz: VEGETATIVO, ciclo: { activo: true, dia_desde_min: 480, noche_desde_min: 1260 } });
  });

  it("si las consignas fallan con la luz ya puesta, el reintento no repite el cambio de luz", async () => {
    const { sim, estacion } = await caja(true);
    const cultivo = crearCultivo(estacion.id, { nombre: "Tomate", inicio: INICIO }, db).id;
    const p = programar(cultivo, { perfil: conLuz("Vegetativo", VEGETATIVO).id, cuando: INICIO }, ahora, db);
    let cortar = true;
    const medio = new Planificador({
      db,
      ahora: () => ahora,
      fetch: (async (u: string | URL | Request, o?: RequestInit) => {
        if (cortar && String(u).includes("/api/consignas") && o?.method === "PUT") throw new TypeError("fetch failed");
        return fetch(u, o);
      }) as typeof fetch,
    });
    expect((await medio.vuelta()).reintentos).toEqual([p.id]);
    expect(sim.estacion.funciones.luz).toEqual(enLaPlaca(VEGETATIVO));
    cortar = false;
    ahora += 60;
    expect((await medio.vuelta()).aplicadas).toEqual([p.id]);
    expect(eventos(estacion, "funciones")).toHaveLength(1);
  });
});

describe("«siempre apagada»", () => {
  const minutos = Array.from({ length: 1440 }, (_, m) => m);

  it("con la capacidad `luz_apagada` la luz no enciende ningún minuto, y otro perfil la vuelve a encender", async () => {
    const { sim, estacion } = await caja(true);
    const r = await aplicarConsignas(estacion, {}, conLuz("Germinación", "apagada"));
    expect(r).toMatchObject({ ok: true, mensaje: expect.stringContaining("Horario de luz: luz siempre apagada.") });
    expect(sim.estacion.funciones.luz.apagada).toBe(true);
    expect(minutos.filter((m) => luzDentro(sim.estacion.funciones.luz, m))).toEqual([]);
    expect((await aplicarConsignas(estacion, {}, conLuz("Germinación", "apagada"))).mensaje).toContain("Ya tenía su horario de luz");
    await aplicarConsignas(estacion, {}, conLuz("Vegetativo", VEGETATIVO));
    expect(sim.estacion.funciones.luz).toEqual(enLaPlaca(VEGETATIVO));
  });

  it("a un firmware anterior le sigue mandando el tramo mínimo, sin el campo que no conoce", async () => {
    const { sim, estacion } = await caja(true, 0, true);
    expect((await aplicarConsignas(estacion, {}, conLuz("Germinación", "apagada"))).ok).toBe(true);
    expect(sim.estacion.funciones.luz).toEqual({ ...LUZ_REGULABLE_DE_FABRICA, ...TRAMO_LUZ_APAGADA });
    expect(minutos.filter((m) => luzDentro(sim.estacion.funciones.luz, m))).toEqual([720]);
    await expect(new ClienteEstacion(estacion.direccion, { versionApi: 1 }).cambiarFunciones({ luz: { apagada: true } })).rejects.toMatchObject({
      codigo: "funcion_invalida",
    });
  });

  it("una placa actualizada con el tramo mínimo puesto pasa a apagada del todo al aplicar el perfil", async () => {
    const { sim, estacion } = await caja(true);
    Object.assign(sim.estacion.funciones.luz, TRAMO_LUZ_APAGADA);
    expect(horarioDePlaca(sim.estacion.funciones.luz)).toEqual(TRAMO_LUZ_APAGADA);
    expect((await aplicarConsignas(estacion, {}, conLuz("Germinación", "apagada"))).mensaje).toContain("Horario de luz: luz siempre apagada.");
    expect(sim.estacion.funciones.luz.apagada).toBe(true);
  });

  it("va y vuelve entre el perfil y la placa, con la capacidad y sin ella", () => {
    for (const conCapacidad of [true, false]) {
      for (const luz of ["apagada", VEGETATIVO] as const) expect(horarioDePlaca(luzParaPlaca(luz, conCapacidad))).toEqual(luz);
    }
  });

  it("la nota de «1 min al día» solo sale con un firmware anterior", async () => {
    const estado = { actuadores: { luz_1: { funcion: "luz", encendido: false, motivo: "fuera_de_horario", instalado: true } } } as never;
    const con = { luz: { ...FUNCIONES_DE_FABRICA.luz, apagada: true } };
    expect(textoLuzDeCaja(estado, con, INICIO, "UTC")).toBe("luz siempre apagada");
    expect(textoLuzDeCaja(estado, { luz: TRAMO_LUZ_APAGADA }, INICIO, "UTC")).toBe(`luz siempre apagada (${NOTA_LUZ_APAGADA})`);
    const { estacion: nueva } = await caja(true);
    expect(hayCajaSinLuzApagada([])).toBe(false);
    expect(hayCajaSinLuzApagada([nueva])).toBe(false);
    expect(hayCajaSinLuzApagada([nueva, { capacidades: ["luz"] }])).toBe(true);
    expect(hayCajaSinLuzApagada([{ capacidades: ["consignas"] }])).toBe(false);
  });
});

describe("a mano y por lotes", () => {
  it("se aplica con las consignas, aunque las consignas no cambien", async () => {
    const { sim, estacion } = await caja(true);
    const perfil = conLuz("Vegetativo", VEGETATIVO);
    const r = await aplicarConsignas(estacion, {}, perfil);
    expect(r).toMatchObject({ ok: true, mensaje: expect.stringContaining("Horario de luz: luz 18 h (06:00–00:00).") });
    expect(sim.estacion.funciones.luz).toEqual(enLaPlaca(VEGETATIVO));
    expect((await aplicarConsignas(estacion, {}, perfil)).mensaje).toContain("Ya tenía su horario de luz");
    expect(eventos(estacion, "funciones")).toHaveLength(1);
  });

  it("no toca el brillo, la rampa ni el corte que tenga puestos la luz", async () => {
    const { sim, estacion } = await caja(true);
    const suyos = { brillo_pct: 60, rampa_min: 30, corte_c: 30 };
    await new ClienteEstacion(estacion.direccion, { versionApi: 1 }).cambiarFunciones({ luz: suyos });
    expect((await aplicarConsignas(estacion, {}, conLuz("Vegetativo", VEGETATIVO))).ok).toBe(true);
    expect(sim.estacion.funciones.luz).toEqual({ ...(VEGETATIVO as object), ...suyos, apagada: false });
  });

  it("con brillo en el perfil, lo pone con el horario o solo, y no enciende una luz apagada", async () => {
    const { sim, estacion } = await caja(true);
    const con = (nombre: string, luz: HorarioLuz | null, brillo: number) => guardarPerfil(nombre, CONSIGNAS, db, null, luz, null, null, null, brillo).perfil;
    const previa = JSON.stringify(await preverLote({ accion: "perfil", perfil: con("Tenue", VEGETATIVO, 40) }, listarEstaciones(db)));
    expect(previa).toMatch(/Brillo de la luz: 100 % → 40 %|Se pone también el brillo de su luz \(40 %\)/);
    expect((await aplicarConsignas(estacion, {}, con("Tenue", VEGETATIVO, 40))).mensaje).toContain("Horario de luz: luz 18 h (06:00–00:00); luz al 40 % de brillo.");
    expect(sim.estacion.funciones.luz).toEqual({ ...enLaPlaca(VEGETATIVO), brillo_pct: 40 });
    await aplicarConsignas(estacion, {}, conLuz("Germinación", "apagada"));
    expect((await aplicarConsignas(estacion, {}, con("Solo brillo", null, 70))).mensaje).toContain("Luces: luz al 70 % de brillo.");
    expect(sim.estacion.funciones.luz).toMatchObject({ brillo_pct: 70, apagada: true });
    expect((await aplicarConsignas(estacion, {}, con("Solo brillo", null, 70))).mensaje).toContain("Ya tenía sus luces así");
  });

  it("el brillo del perfil: sus límites, el formulario y el archivo", () => {
    const con = (luz: HorarioLuz | null, brillo: number | null | undefined) => guardarPerfil("Mío", CONSIGNAS, db, null, luz, null, null, null, brillo).perfil;
    for (const malo of [0, 4, 101, 50.5]) expect(() => con(null, malo)).toThrow(/fuera de rango/);
    expect(con(null, 5).luz_brillo_pct).toBe(5);
    // Sin decirlo, conserva el suyo; con la luz siempre apagada, no hay brillo que valga.
    expect(con(null, undefined).luz_brillo_pct).toBe(5);
    expect(con("apagada", 60).luz_brillo_pct).toBeNull();
    expect(leerCampoBrillo(" ", null)).toEqual({ ok: true, brillo: null });
    expect(leerCampoBrillo("60", null)).toEqual({ ok: true, brillo: 60 });
    expect(leerCampoBrillo("mucho", null)).toMatchObject({ ok: false, detalles: [{ campo: "luz.brillo_pct" }] });
    const archivo = archivoDePerfiles([con(VEGETATIVO, 60)]);
    const otra = abrirBaseDeDatos(":memory:");
    importarPerfiles(JSON.stringify({ ...archivo, version: 5 }), {}, otra);
    expect(listarPerfiles(otra).find((p) => p.propio)!.luz_brillo_pct).toBeNull();
    importarPerfiles(JSON.stringify(archivo), { mío: "sustituir" }, otra);
    expect(listarPerfiles(otra).find((p) => p.propio)!.luz_brillo_pct).toBe(60);
    otra.close();
  });

  it("en una caja sin luz cambia las consignas y lo dice", async () => {
    const { estacion } = await caja(false);
    const r = await aplicarConsignas(estacion, { co2: { maximo_ppm: 1234 } }, conLuz("Vegetativo", VEGETATIVO));
    expect(r).toMatchObject({ ok: true, consignas: { co2: { maximo_ppm: 1234 } }, mensaje: expect.stringContaining("no tiene salida de luz") });
  });

  it("la vista previa del lote enseña el cambio de horario o que la caja no lleva luz", async () => {
    await caja(true);
    await caja(false);
    const perfil = conLuz("Vegetativo", VEGETATIVO);
    const previa = JSON.stringify(await preverLote({ accion: "perfil", perfil }, listarEstaciones(db)));
    expect(previa).toMatch(/Horario de luz: luz .* → luz 18 h \(06:00–00:00\)|Se pone también su horario de luz/);
    expect(previa).toContain("No tiene salida de luz");
  });
});

describe("lo que se lee en «Ahora»", () => {
  const estado = (motivo: string) => ({ actuadores: { luz_1: { funcion: "luz", encendido: true, motivo, instalado: true } } }) as never;

  it("dice el horario y cuánto falta para el cambio", () => {
    const f = { luz: { ...(VEGETATIVO as { encender_min: number; apagar_min: number }) } };
    const a_las = (h: number, m = 0) => Date.UTC(2026, 11, 1, h, m) / 1000;
    expect(textoLuzDeCaja(estado("horario"), f, a_las(20, 40), "UTC")).toBe("luz 18 h (06:00–00:00), se apaga en 3 h 20 min");
    expect(textoLuzDeCaja(estado("fuera_de_horario"), f, a_las(5), "UTC")).toBe("luz 18 h (06:00–00:00), se enciende en 1 h");
  });

  it("sin cuenta atrás si no manda el horario, y nada si la caja no lleva luz", () => {
    const f = { luz: { encender_min: 480, apagar_min: 1200 } };
    expect(textoLuzDeCaja(estado("manual"), f, INICIO, "UTC")).toBe("luz 12 h (08:00–20:00)");
    expect(textoLuzDeCaja({ actuadores: {} } as never, f, INICIO, "UTC")).toBeNull();
  });
});

describe("archivos", () => {
  it("los perfiles van y vuelven con su horario; en la versión 1 no se lee", () => {
    conLuz("Vegetativo", VEGETATIVO);
    conLuz("Germinación", "apagada");
    const archivo = archivoDePerfiles(listarPerfiles(db).filter((p) => p.propio));
    const otra = abrirBaseDeDatos(":memory:");
    importarPerfiles(JSON.stringify(archivo), {}, otra);
    const luces = (d: DatabaseSync) => Object.fromEntries(listarPerfiles(d).filter((p) => p.propio).map((p) => [p.nombre, p.luz]));
    expect(luces(otra)).toEqual({ Vegetativo: VEGETATIVO, Germinación: "apagada" });
    otra.close();
    const antigua = abrirBaseDeDatos(":memory:");
    importarPerfiles(JSON.stringify({ ...archivo, version: 1 }), {}, antigua);
    expect(luces(antigua)).toEqual({ Vegetativo: null, Germinación: null });
    antigua.close();
  });

  it("la receta lleva el de cada fase y avisa si el perfil de aquí tiene otro, sin cambiarlo", () => {
    const perfil = conLuz("Vegetativo", VEGETATIVO);
    const receta = guardarReceta({ nombre: "Albahaca", descripcion: "", fases: [{ nombre: "Vegetativa", perfil: perfil.id, dias: null }] } as never, null, db);
    const archivo = archivoDeReceta(receta, db);
    expect(archivo.fases[0].luz).toEqual(VEGETATIVO);

    const otra = abrirBaseDeDatos(":memory:");
    const local = guardarPerfil("Vegetativo", CONSIGNAS, otra, null, FLORACION).perfil;
    const leida = importarReceta(JSON.stringify(archivo), otra);
    expect(leida.luzDistinta).toEqual([
      "«Vegetativa»: luz 18 h (06:00–00:00) en el archivo y luz 12 h (08:00–20:00) en tu perfil «Vegetativo»",
    ]);
    expect(buscarPerfil(local.id, otra)!.luz).toEqual(FLORACION);
    expect(importarReceta(JSON.stringify({ ...archivo, nombre: "Antigua", version: 3 }), otra).luzDistinta).toEqual([]);
    expect(() =>
      importarReceta(JSON.stringify({ ...archivo, nombre: "Mala", fases: [{ ...archivo.fases[0], luz: { encender_min: 0, apagar_min: 1300 } }] }), otra),
    ).toThrow(/horario de luz/);
    otra.close();
  });
});
