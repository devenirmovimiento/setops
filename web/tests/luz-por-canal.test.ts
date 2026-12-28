// Cada luz con su programación (capacidad `luz_por_canal`, firmware 0.44.0): lo que valida y combina la
// web igual que la placa, el formulario, y los perfiles que reparten el brillo entre las luces azul,
// roja, cálida y fría, contra el simulador.

import type { DatabaseSync } from "node:sqlite";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { aplicarConsignas } from "@/lib/acciones-caja";
import { ClienteEstacion } from "@/lib/api-estacion/cliente";
import { combinarFunciones, luzDeSalida } from "@/lib/api-estacion/funciones";
import { nombreSalida, type FuncionesEstacion } from "@/lib/api-estacion/tipos";
import { abrirBaseDeDatos } from "@/lib/db";
import { guardarEstacion, type Estacion } from "@/lib/estaciones";
import { listarEventos } from "@/lib/eventos";
import { leerGrupoFunciones, mensajeDeDetalleFunciones, resumenLuces, valoresFuncionesDe } from "@/lib/funciones-formulario";
import { camposDeLuces, leerCamposLuces, lucesDePerfil, textoLucesPerfil, validarLucesPerfil, type LucesPerfil } from "@/lib/luces-perfil";
import { textoLuzDeCaja } from "@/lib/luz-caja";
import { preverLote } from "@/lib/lotes";
import { PERFILES_PREDEFINIDOS, PERFILES_SETAS, PerfilInvalido, actualizarPerfil, buscarPerfil, crearPerfil } from "@/lib/perfiles";
import { archivoDePerfiles, importarPerfiles } from "@/lib/perfiles-archivo";
import { TIPOS_LUZ, idDeTipoLuz, nombreCortoLuz, tipoDeLuz } from "@/lib/tipos-luz";
import { arrancarSimulador, type OpcionesSimulador, type SimuladorEnMarcha } from "../simulador/estacion-simulada";

const compartida = vi.hoisted(() => ({ db: null as DatabaseSync | null }));
vi.mock("@/lib/db", async (original) => ({
  ...(await original<typeof import("@/lib/db")>()),
  db: () => compartida.db!,
}));

const CUATRO = [
  { id: "luz_azul", funcion: "luz" as const, pin: 13 },
  { id: "luz_roja", funcion: "luz" as const, pin: 16 },
  { id: "luz_calida", funcion: "luz" as const, pin: 17 },
  { id: "luz_fria", funcion: "luz" as const, pin: 18 },
];
const ids = CUATRO.map((s) => s.id);
const LECHUGA = PERFILES_PREDEFINIDOS.find((p) => p.id === "predefinido:lechuga")!;
const GIRGOLA = PERFILES_PREDEFINIDOS.find((p) => p.id === "predefinido:girgola")!;

let db: DatabaseSync;
let sims: SimuladorEnMarcha[] = [];

beforeEach(() => {
  db = abrirBaseDeDatos(":memory:");
  compartida.db = db;
  (globalThis as { __setopsRecolector?: unknown }).__setopsRecolector = undefined;
});
afterEach(async () => {
  await Promise.all(sims.map((s) => s.parar()));
  sims = [];
  db.close();
});

async function caja(opciones: Partial<OpcionesSimulador> = {}): Promise<{ sim: SimuladorEnMarcha; estacion: Estacion; cliente: ClienteEstacion }> {
  const sim = await arrancarSimulador({ nombre: "caja1", host: "127.0.0.1", reloj: false, salidasExtra: CUATRO, ...opciones });
  sims.push(sim);
  const { estacion } = guardarEstacion(sim.estacion.info(), `127.0.0.1:${sim.puerto}`, "manual", db);
  return { sim, estacion, cliente: new ClienteEstacion(estacion.direccion, { versionApi: 1 }) };
}
const funciones = async (opciones?: Partial<OpcionesSimulador>): Promise<FuncionesEstacion> => (await caja(opciones)).cliente.funciones();
const combinar = (f: FuncionesEstacion, cambio: unknown) => combinarFunciones(f, cambio, Number.MAX_SAFE_INTEGER);

describe("el tipo de una luz lo dice su id", () => {
  it("con su nombre, también si hay más de una igual", () => {
    expect(ids.map(tipoDeLuz)).toEqual([...TIPOS_LUZ]);
    expect(["luz", "luz_2", "luz_azulada", "ventilador"].map(tipoDeLuz)).toEqual([null, null, null, null]);
    expect(["luz_calida", "luz_fria_2", "luz_roja", "atomizador_a"].map(nombreSalida)).toEqual(["Luz cálida", "Luz fría 2", "Luz roja", "Atomizador A"]);
    expect(nombreCortoLuz("luz_calida_2")).toBe("Cálida 2");
    expect(idDeTipoLuz("azul", ["luz_azul", "luz_azul_2"])).toBe("luz_azul_3");
    expect(idDeTipoLuz(null, ["ventilador"])).toBe("luz");
  });
});

describe("la programación de cada luz, como en la placa", () => {
  it("de fábrica todas siguen la común; la que estrena la suya parte de ella", async () => {
    const f = await funciones();
    expect(f.luces).toEqual({ luz_azul: null, luz_roja: null, luz_calida: null, luz_fria: null });
    const r = combinar(f, { luz: { encender_min: 360, apagada: true }, luces: { luz_roja: { brillo_pct: 40 } } });
    if (!r.ok) throw new Error(JSON.stringify(r.detalles));
    expect(r.funciones.luces!.luz_roja).toEqual({ encender_min: 360, apagar_min: 1200, brillo_pct: 40, rampa_min: 0, apagada: false });
    expect(luzDeSalida(r.funciones, "luz_roja")).toMatchObject({ brillo_pct: 40, corte_c: 35 });
    expect(luzDeSalida(r.funciones, "luz_azul").apagada).toBe(true);
    const vuelta = combinar(r.funciones, { luces: { luz_roja: null } });
    expect(vuelta.ok && vuelta.funciones.luces!.luz_roja).toBeNull();
  });

  it("rechaza todo o nada lo que no vale, y el simulador contesta lo mismo", async () => {
    const { cliente } = await caja();
    const f = await cliente.funciones();
    for (const [luces, campo] of [
      [{ ventilador: { brillo_pct: 50 } }, "luces.ventilador"],
      [{ luz_azul: 3 }, "luces.luz_azul"],
      [{ luz_azul: { corte_c: 30 } }, "luces.luz_azul.corte_c"],
      [{ luz_azul: { brillo_pct: 4 } }, "luces.luz_azul.brillo_pct"],
      [{ luz_azul: { apagada: "si" } }, "luces.luz_azul.apagada"],
      [{ luz_azul: { encender_min: 600, apagar_min: 600 } }, "luces.luz_azul.apagar_min"],
    ] as const) {
      const r = combinar(f, { luces });
      expect(r.ok ? [] : r.detalles.map((d) => d.campo), campo).toEqual([campo]);
      await expect(cliente.cambiarFunciones({ luces } as never)).rejects.toMatchObject({ codigo: "funcion_invalida" });
    }
    expect((await cliente.funciones()).luces).toEqual(f.luces);
  });

  it("cada una enciende a su hora y a su brillo", async () => {
    const { sim, cliente } = await caja({ salidasExtra: CUATRO.map((s) => ({ ...s, conmutador: "mosfet" as const, pidePwm: true })) });
    await cliente.cambiarFunciones({
      luz: { encender_min: 0, apagar_min: 1200 },
      luces: { luz_azul: { encender_min: 600, apagar_min: 700, brillo_pct: 20 }, luz_roja: { brillo_pct: 45 }, luz_fria: { apagada: true } },
    });
    await cliente.ponerHora({ epoch_s: Date.UTC(2026, 11, 1, 5, 0) / 1000, desfase_min: 0, cambio: null });
    for (let i = 0; i < 5; i++) sim.estacion.paso(1);
    const a = (await cliente.estado()).actuadores;
    expect(ids.map((id) => [a[id].encendido, a[id].potencia_pct])).toEqual([
      [false, 0],
      [true, 45],
      [true, 100],
      [false, 0],
    ]);
    expect(a.luz_fria.motivo).toBe("fuera_de_horario");
  });

  it("un firmware anterior no trae el grupo y lo rechaza", async () => {
    const { cliente } = await caja({ sinLuzPorCanal: true });
    expect((await cliente.funciones()).luces).toBeUndefined();
    expect((await cliente.info()).capacidades).not.toContain("luz_por_canal");
    await expect(cliente.cambiarFunciones({ luces: { luz_azul: null } })).rejects.toMatchObject({ codigo: "funcion_invalida" });
  });
});

describe("el formulario de cada luz", () => {
  it("manda solo lo tocado; estrenar horario lo manda entero y volver al común, null", async () => {
    const f = await funciones();
    const v = valoresFuncionesDe(f).luces;
    expect(v.luz_azul).toEqual({ modo: "comun", encender: "08:00", apagar: "20:00", brillo: "100", rampa: "0" });
    const leer = (luces: typeof v, vistos = f) => leerGrupoFunciones("luces", luces, vistos);
    expect(leer(v)).toMatchObject({ ok: true, cambio: {} });

    const r = leer({ ...v, luz_azul: { ...v.luz_azul, modo: "propia", brillo: "60" }, luz_fria: { ...v.luz_fria, modo: "apagada" } });
    if (!r.ok) throw new Error("no vale");
    expect(r.cambio).toEqual({
      luces: { luz_azul: { apagada: false, encender_min: 480, apagar_min: 1200, brillo_pct: 60, rampa_min: 0 }, luz_fria: { apagada: true } },
    });
    expect(resumenLuces(r.funciones)).toBe(
      "Luz azul de 08:00 a 20:00 (12 h), al 60 %; Luz roja con el horario común; Luz cálida con el horario común; Luz fría siempre apagada",
    );
    const con = valoresFuncionesDe(r.funciones).luces;
    expect(leer({ ...con, luz_azul: { ...con.luz_azul, brillo: "70" }, luz_fria: { ...con.luz_fria, modo: "comun" } }, r.funciones)).toMatchObject({
      cambio: { luces: { luz_azul: { brillo_pct: 70 }, luz_fria: null } },
    });
  });

  it("dice qué luz y qué campo no valen", async () => {
    const f = await funciones();
    const v = valoresFuncionesDe(f).luces;
    const r = leerGrupoFunciones("luces", { ...v, luz_calida: { ...v.luz_calida, modo: "propia", encender: "25:00", brillo: "120" } }, f);
    expect(r.ok ? [] : r.detalles.map(mensajeDeDetalleFunciones)).toEqual(["Luz cálida, enciende a las: escribe una hora como 08:00"]);
    const alto = leerGrupoFunciones("luces", { ...v, luz_calida: { ...v.luz_calida, modo: "propia", brillo: "120" } }, f);
    expect(alto.ok ? [] : alto.detalles.map(mensajeDeDetalleFunciones)).toEqual(["Luz cálida, brillo: debe estar entre 5 y 100"]);
  });
});

describe("el brillo de cada luz en un perfil", () => {
  const REPARTO: LucesPerfil = { azul: 60, roja: 100, calida: 0, fria: 5, tramo: null };

  it("todos los de serie valen; en los de setas la roja y la cálida van apagadas y la incubación, a oscuras", () => {
    for (const p of PERFILES_PREDEFINIDOS) expect(validarLucesPerfil(p.luces, p.luz), p.id).toEqual({ ok: true, luces: p.luces });
    for (const p of PERFILES_SETAS) expect([p.luz, p.luces!.roja, p.luces!.calida], p.id).toEqual([null, 0, 0]);
    expect(textoLucesPerfil(PERFILES_SETAS.find((p) => p.id === "predefinido:incubacion")!.luces!)).toBe("luces de color apagadas");
  });

  it("se lee y se escribe en el formulario; sin luz en el perfil pide sus horas", () => {
    const horario = { encender_min: 360, apagar_min: 1320 };
    const campos = camposDeLuces(REPARTO);
    expect(leerCamposLuces((c) => campos[c], horario)).toEqual({ ok: true, luces: REPARTO });
    expect(leerCamposLuces(() => "", null)).toEqual({ ok: true, luces: null });
    expect(leerCamposLuces((c) => campos[c], "apagada")).toEqual({ ok: true, luces: null });
    const error = (r: ReturnType<typeof validarLucesPerfil>) => (r.ok ? [] : r.detalles.map((d) => d.campo));
    expect(error(validarLucesPerfil(REPARTO, null))).toEqual(["luces.encender_min"]);
    expect(error(validarLucesPerfil({ ...REPARTO, azul: 3, fria: 101 }, horario))).toEqual(["luces.azul", "luces.fria"]);
    expect(error(validarLucesPerfil({ ...REPARTO, tramo: { encender_min: 0, apagar_min: 0 } }, horario))).toEqual(["luces.apagar_min"]);
  });

  it("al aplicarlo, cada luz recibe sus horas y su brillo, y queda en los eventos", async () => {
    const { estacion, cliente } = await caja();
    await cliente.cambiarFunciones({ luces: { luz_azul: { rampa_min: 30 } } });
    const r = await aplicarConsignas(estacion, LECHUGA.consignas as never, LECHUGA);
    expect(r.mensaje).toContain("Horario de luz: luz 16 h (06:00–22:00); azul 60 %, roja 100 %, cálida 60 %, fría 100 %.");
    const f = await cliente.funciones();
    expect(f.luces!.luz_azul).toEqual({ encender_min: 360, apagar_min: 1320, brillo_pct: 60, rampa_min: 30, apagada: false });
    expect(ids.map((id) => f.luces![id]!.brillo_pct)).toEqual([60, 100, 60, 100]);
    const evento = listarEventos(estacion.id, {}, db).eventos.find((e) => e.tipo === "funciones")!;
    expect(evento.mensaje).toContain("(antes, luz 12 h (08:00–20:00); azul 100 %, roja 100 %, cálida 100 %, fría 100 %)");
    // Repetirlo no escribe nada.
    expect((await aplicarConsignas(estacion, LECHUGA.consignas as never, LECHUGA)).mensaje).toContain("Ya tenía su horario de luz");
  });

  it("uno de setas no toca el horario común, solo las luces de colores", async () => {
    const { estacion, cliente } = await caja();
    const antes = (await cliente.funciones()).luz;
    const r = await aplicarConsignas(estacion, GIRGOLA.consignas as never, GIRGOLA);
    expect(r.mensaje).toContain("Luces: azul 30 %, roja apagada, cálida apagada, fría 40 %");
    const f = await cliente.funciones();
    expect(f.luz).toEqual(antes);
    expect(ids.map((id) => (f.luces![id]!.apagada ? 0 : f.luces![id]!.brillo_pct))).toEqual([30, 0, 0, 40]);
  });

  it("en una caja sin luces de colores, o con un firmware anterior, no hace ni dice nada de ellas", async () => {
    for (const opciones of [{ salidasExtra: [{ id: "luz", funcion: "luz" as const, pin: 13 }] }, { sinLuzPorCanal: true }, { salidasExtra: [] }]) {
      const { estacion, cliente } = await caja(opciones);
      const antes = await cliente.funciones();
      const r = await aplicarConsignas(estacion, GIRGOLA.consignas as never, GIRGOLA);
      expect(r.ok).toBe(true);
      expect(r.mensaje).not.toMatch(/luces|luz/i);
      expect(await cliente.funciones()).toEqual(antes);
    }
  });

  it("«siempre apagada» apaga también las que van por su cuenta, y otro horario les cambia solo las horas", async () => {
    const f = await funciones();
    const r = combinar(f, { luces: { luz_azul: { brillo_pct: 50 }, luz_roja: { apagada: true } } });
    if (!r.ok) throw new Error("no vale");
    expect(lucesDePerfil(r.funciones, { luz: "apagada" }, { ...f.luz, apagada: true })).toEqual({ luz_azul: { apagada: true } });
    const horas = { encender_min: 420, apagar_min: 1260 };
    expect(lucesDePerfil(r.funciones, { luz: horas }, { ...f.luz, ...horas })).toEqual({ luz_azul: horas, luz_roja: horas });
    expect(lucesDePerfil(f, { luz: horas }, { ...f.luz, ...horas })).toBeUndefined();
  });

  it("la vista previa de un lote dice qué cambia", async () => {
    const { estacion } = await caja();
    const [vista] = await preverLote({ accion: "perfil", perfil: GIRGOLA }, [estacion]);
    expect(vista.cambios).toContain("Luces: azul 100 %, roja 100 %, cálida 100 %, fría 100 % → azul 30 %, roja apagada, cálida apagada, fría 40 %, luz 12 h (08:00–20:00)");
  });

  it("se guarda con el perfil, viaja en su archivo y no se pierde al editar sin decirlo", () => {
    const datos = { nombre: "Mío", descripcion: "", consignas: LECHUGA.consignas, noche: null, luz: LECHUGA.luz, luces: REPARTO };
    const p = crearPerfil(datos, db);
    expect(buscarPerfil(p.id, db)!.luces).toEqual(REPARTO);
    expect(actualizarPerfil(1, { ...datos, luces: undefined }, db).luces).toEqual(REPARTO);
    const otra = abrirBaseDeDatos(":memory:");
    importarPerfiles(JSON.stringify(archivoDePerfiles([p])), {}, otra);
    expect(buscarPerfil("propio:1", otra)!.luces).toEqual(REPARTO);
    otra.close();
    expect(actualizarPerfil(1, { ...datos, luces: null }, db).luces).toBeNull();
    expect(() => crearPerfil({ ...datos, nombre: "Otro", luz: null }, db)).toThrow(PerfilInvalido);
  });
});

describe("cómo se dice la luz de una caja", () => {
  it("si cada una va a su hora, una por una; las apagadas no quitan la cuenta atrás de las demás", async () => {
    const { cliente } = await caja();
    const estado = await cliente.estado();
    const f = await cliente.funciones();
    const t = Date.UTC(2026, 11, 1, 9, 0) / 1000;
    const distintas = combinar(f, { luces: { luz_azul: { encender_min: 600, apagar_min: 660 } } });
    expect(distintas.ok && textoLuzDeCaja(estado, distintas.funciones, t, "UTC")).toBe(
      "luz azul, 1 h (10:00–11:00); luz roja, 12 h (08:00–20:00); luz cálida, 12 h (08:00–20:00); luz fría, 12 h (08:00–20:00)",
    );
    const una = combinar(f, { luces: { luz_azul: { apagada: true } } });
    expect(una.ok && textoLuzDeCaja(estado, una.funciones, t, "UTC")).toMatch(/^luz 12 h \(08:00–20:00\)/);
  });
});
