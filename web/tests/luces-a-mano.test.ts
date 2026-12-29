// Luces a mano (docs/api.md, «GET /api/luces y PUT /api/luces», firmware 0.46.0): la validación, el
// simulador con las mismas salvaguardas que el firmware, la acción de la web y lo que se dice.

import type { DatabaseSync } from "node:sqlite";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { detalleLuzAMano, fraseLuces, lucesEnManual, resumenLucesAMano, resumenLuzEnManual, validarLuces } from "@/lib/api-estacion/luces-a-mano";
import { ClienteEstacion } from "@/lib/api-estacion/cliente";
import { CAPACIDADES } from "@/lib/api-estacion/tipos";
import { abrirBaseDeDatos } from "@/lib/db";
import { guardarEstacion, type Estacion } from "@/lib/estaciones";
import { listarEventos } from "@/lib/eventos";
import { contextoDe, explicarActuador } from "@/lib/explicacion";
import { opcionesSalida } from "@/lib/menu-salida";
import { recolector } from "@/lib/recolector";
import { EstacionSimulada, arrancarSimulador, type SimuladorEnMarcha } from "../simulador/estacion-simulada";

const compartida = vi.hoisted(() => ({ db: null as DatabaseSync | null }));
vi.mock("@/lib/db", async (original) => ({ ...(await original<typeof import("@/lib/db")>()), db: () => compartida.db! }));
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));

const CLAVE = "clave-de-actualizacion";
const LUCES = [
  { id: "luz_fria", funcion: "luz" as const, pin: 13, conmutador: "mosfet" as const, pidePwm: true },
  { id: "luz_roja", funcion: "luz" as const, pin: 16 },
];

function simulada(opciones: Partial<ConstructorParameters<typeof EstacionSimulada>[0]> = {}): EstacionSimulada {
  const e = new EstacionSimulada({ nombre: "x", aleatorio: () => 0.5, claveOta: CLAVE, salidasExtra: LUCES, ...opciones });
  e.paso(5);
  return e;
}

describe("cómo está una luz, sin su nombre (acciones rápidas)", () => {
  it("su horario, lo que le queda y si una salvaguarda la frena", () => {
    expect(detalleLuzAMano({ modo: "auto", restante_s: 0 })).toBe("Sigue su horario");
    expect(detalleLuzAMano({ modo: "encendido", restante_s: 700 })).toBe("Encendida a mano, quedan 12 min");
    expect(detalleLuzAMano({ modo: "apagado", restante_s: 60 })).toBe("Apagada a mano, quedan 1 min");
    expect(detalleLuzAMano({ modo: "encendido", restante_s: 700, frenada: true })).toBe("Pedida a mano, pero sin encender por seguridad, quedan 12 min");
  });
});

describe("el cuerpo de PUT /api/luces", () => {
  it("vale con una luz de la caja; el tiempo y el brillo, solo donde tienen sentido", () => {
    const cambio = { luz_fria: { modo: "encendido", duracion_s: 900, brillo_pct: 60 }, luz_roja: { modo: "auto" } };
    expect(validarLuces(cambio, ["luz_fria", "luz_roja"])).toEqual({ ok: true, cambio });
    for (const malo of [
      {}, null, [], { ventilador: { modo: "encendido" } }, { luz_fria: "encendido" }, { luz_fria: {} },
      { luz_fria: { modo: "encendido", duracion_s: 9 } }, { luz_fria: { modo: "encendido", duracion_s: 72_001 } },
      { luz_fria: { modo: "encendido", duracion_s: NaN } }, { luz_fria: { modo: "encendido", brillo_pct: 0 } },
      { luz_fria: { modo: "apagado", brillo_pct: 5 } }, { luz_fria: { modo: "auto", duracion_s: 60 } }, { luz_fria: { modo: "auto", x: 1 } },
    ]) {
      expect(validarLuces(malo, ["luz_fria"]), JSON.stringify(malo)).toMatchObject({ ok: false });
    }
  });
});

describe("el simulador, como la placa", () => {
  it("la enciende sin hora y vuelve sola a su horario; las demás no cambian", () => {
    const e = simulada();
    expect(e.info().capacidades).toContain(CAPACIDADES.luces_a_mano);
    expect(e.estado().luces_a_mano).toMatchObject({ luz_fria: { modo: "auto", restante_s: 0 }, luz_roja: { modo: "auto" } });
    e.cambiarLuces({ luz_fria: { modo: "encendido", duracion_s: 60, brillo_pct: 40 } });
    e.paso(59);
    expect(e.estado().actuadores.luz_fria).toMatchObject({ encendido: true, motivo: "manual", potencia_pct: 40 });
    expect(e.estado().luces_a_mano!.luz_fria.restante_s).toBe(1);
    expect(e.estado().actuadores.luz_roja.encendido).toBe(false);
    e.paso(2);
    expect(e.estado().actuadores.luz_fria).toMatchObject({ encendido: false, motivo: "sin_hora" });
  });

  it("vale en pausa y fuera de servicio, pero no salta el corte por temperatura, y un reinicio la olvida", () => {
    const e = simulada();
    e.cambiarLuces({ luz_roja: { modo: "encendido" } });
    e.pausar(600);
    e.paso(1);
    expect(e.estado().actuadores.luz_roja.encendido).toBe(true);
    e.temperatura_c = 45;
    for (let i = 0; i < 20; i++) e.paso(1);
    expect(e.estado().actuadores.luz_roja).toMatchObject({ encendido: false, motivo: "sobretemperatura" });
    e.reiniciar("software");
    expect(e.lucesAMano().luz_roja.modo).toBe("auto");
  });

  it("un firmware anterior no la conoce", () => {
    const e = simulada({ sinLucesAMano: true });
    expect(e.info().capacidades).not.toContain(CAPACIDADES.luces_a_mano);
    expect(e.estado().luces_a_mano).toBeUndefined();
  });
});

describe("el resumen de la tarjeta", () => {
  const luz = (nombre: string, modo: "auto" | "encendido" | "apagado" = "auto", restante_s = 0) => ({ nombre, modo, restante_s });
  it("dice cuáles están a mano y cuánto les queda, juntando las que están igual", () => {
    expect(resumenLucesAMano([luz("Luz azul")])).toBe("Sigue su horario");
    expect(resumenLucesAMano([luz("Luz azul"), luz("Luz roja")])).toBe("Todas siguen su horario");
    expect(resumenLucesAMano([luz("Luz azul", "encendido", 700), luz("Luz roja")])).toBe("Luz azul encendida, quedan 12 min");
    expect(resumenLucesAMano([luz("Luz azul", "encendido", 720), luz("Luz roja", "encendido", 715), luz("Luz cálida", "apagado", 180), luz("Luz fría")])).toBe(
      "Luz azul y luz roja encendidas, quedan 12 min; Luz cálida apagada, quedan 3 min",
    );
    expect(resumenLucesAMano([luz("Luz azul", "apagado", 720), luz("Luz roja", "apagado", 720)])).toBe("Todas apagadas, quedan 12 min");
  });

  it("el brillo no se ofrece si ninguna se regula, y se avisa si solo algunas", async () => {
    const { alcanceBrillo } = await import("@/app/componentes/luces-a-mano");
    expect([[false], [false, false], [true, true], [true, false], [undefined], [undefined, false]].map(alcanceBrillo)).toEqual(["ninguna", "ninguna", "todas", "algunas", "algunas", "algunas"]);
  });
});

describe("desde la web", () => {
  let db: DatabaseSync;
  let sim: SimuladorEnMarcha;
  let estacion: Estacion;
  const formulario = (campos: Record<string, string>) => {
    const f = new FormData();
    for (const [k, v] of Object.entries({ estacion_id: String(estacion.id), duracion_s: "900", brillo_pct: "100", ...campos })) f.set(k, v);
    return f;
  };
  const acciones = () => import("@/app/estaciones/[id]/acciones");

  beforeEach(async () => {
    db = abrirBaseDeDatos(":memory:");
    compartida.db = db;
    (globalThis as { __setopsRecolector?: unknown }).__setopsRecolector = undefined;
    sim = await arrancarSimulador({ nombre: "caja1", host: "127.0.0.1", reloj: false, claveOta: CLAVE, salidasExtra: LUCES });
    estacion = guardarEstacion(sim.estacion.info(), `127.0.0.1:${sim.puerto}`, "manual", db).estacion;
    await recolector().sondearDeNuevo(estacion);
  });
  afterEach(async () => {
    await sim.parar();
    db.close();
  });

  it("pide la contraseña una vez, la enciende el tiempo pedido y lo apunta", async () => {
    const { cambiarLucesAMano, accionMenuSalida } = await acciones();
    expect(await cambiarLucesAMano(null, formulario({ orden_luz: "luz_fria:encendido" }))).toMatchObject({ ok: false, mensaje: expect.stringContaining("contraseña") });
    const r = await cambiarLucesAMano(null, formulario({ orden_luz: "luz_fria:encendido", brillo_pct: "70", clave: CLAVE, recordar: "si" }));
    expect(r).toMatchObject({ ok: true, mensaje: expect.stringContaining("encendida a mano durante 15 min; después vuelve sola a su horario") });
    expect(sim.estacion.lucesAMano().luz_fria).toEqual({ modo: "encendido", restante_s: 900, brillo_pct: 70 });
    expect(listarEventos(estacion.id, {}, db).eventos.some((e) => /encendida a mano desde la web al 70 %, durante 15 min/.test(e.mensaje))).toBe(true);
    // Ya sin escribirla, y también desde el menú de la luz.
    expect(await accionMenuSalida(null, formulario({ orden_luz: "luz_fria:auto" }))).toMatchObject({ ok: true, mensaje: expect.stringContaining("vuelve a su horario") });
    expect(sim.estacion.lucesAMano().luz_fria.modo).toBe("auto");
  });

  it("sin contraseña devuelve la orden y lo elegido para repetirla, nunca la contraseña", async () => {
    const { cambiarLucesAMano, accionMenuSalida } = await acciones();
    const orden = { orden_luz: "luz_fria:encendido", duracion_s: "3600", brillo_pct: "40" };
    const falta = await cambiarLucesAMano(null, formulario(orden));
    expect(falta).toMatchObject({ pideClave: { motivo: "falta", campo: "orden_luz", valor: "luz_fria:encendido", recordar: true }, elegido: { duracion_s: "3600", brillo_pct: "40" } });
    const mala = await cambiarLucesAMano(null, formulario({ ...orden, clave: "no-es-esta-clave" }));
    expect(mala).toMatchObject({ ok: false, pideClave: { motivo: "repetir", valor: "luz_fria:encendido", recordar: false } });
    expect(JSON.stringify(mala)).not.toContain("no-es-esta-clave");
    // El menú, igual, con el modo manual y con la prueba.
    expect(await accionMenuSalida(null, formulario({ modo: "ventilador:encendido" }))).toMatchObject({ pideClave: { motivo: "falta", campo: "modo", valor: "ventilador:encendido" } });
    expect(await accionMenuSalida(null, formulario({ prueba: "ventilador:encender" }))).toMatchObject({ pideClave: { motivo: "falta", campo: "prueba", valor: "ventilador:encender" } });
    const bien = await cambiarLucesAMano(null, formulario({ ...orden, clave: CLAVE }));
    expect(bien.ok).toBe(true);
    expect(bien.pideClave).toBeUndefined();
  });

  it("todas a la vez, y dice si alguna no enciende por seguridad", async () => {
    const { cambiarLucesAMano } = await acciones();
    expect((await cambiarLucesAMano(null, formulario({ orden_luz: "todas:encendido", clave: CLAVE }))).mensaje).toMatch(/encendidas a mano durante 15 min; después vuelven solas/);
    expect(Object.values(sim.estacion.lucesAMano()).map((l) => l.modo)).toEqual(["encendido", "encendido"]);
    sim.estacion.temperatura_c = 45;
    for (let i = 0; i < 20; i++) sim.estacion.paso(1);
    expect((await cambiarLucesAMano(null, formulario({ orden_luz: "todas:encendido", clave: CLAVE }))).mensaje).toContain("sin encender por seguridad");
  });

  it("rechaza lo que no es una luz de la caja, un brillo imposible o una contraseña mala", async () => {
    const { cambiarLucesAMano } = await acciones();
    for (const campos of <Record<string, string>[]>[{ orden_luz: "ventilador:encendido" }, { orden_luz: "luz_fria:si" }, { orden_luz: "luz_fria:encendido", duracion_s: "" }, { orden_luz: "luz_fria:encendido", brillo_pct: "400" }]) {
      expect(await cambiarLucesAMano(null, formulario({ clave: CLAVE, ...campos }))).toMatchObject({ ok: false });
    }
    expect(await cambiarLucesAMano(null, formulario({ orden_luz: "luz_fria:encendido", clave: "no-es-esta-clave" }))).toMatchObject({ ok: false });
    expect(sim.estacion.lucesAMano().luz_fria.modo).toBe("auto");
  });

  it("el estado se lee con lo que le queda, y así se explica", async () => {
    sim.estacion.cambiarLuces({ luz_fria: { modo: "encendido", duracion_s: 720 } });
    const estado = await new ClienteEstacion(estacion.direccion, { versionApi: 1 }).estado();
    expect(lucesEnManual(estado).map(resumenLuzEnManual)).toEqual([expect.stringMatching(/encendida a mano \(quedan 12 min\)$/)]);
    expect(explicarActuador("luz_fria", estado.actuadores.luz_fria, contextoDe(estado)).frase).toContain("vuelve a su horario en 12 min");
    const opciones = opcionesSalida(estacion, estado, "conectada", "luz_fria");
    expect(opciones?.luz).toEqual({ disponible: true, modo: "encendido", restante_s: 720 });
    expect(opciones?.prueba).toMatchObject({ pega: expect.stringContaining("está a mano") });
    expect(opcionesSalida({ ...estacion, capacidades: estacion.capacidades!.filter((c) => c !== "luces_a_mano") }, estado, "conectada", "luz_fria")?.luz).toMatchObject({ disponible: false });
    expect(fraseLuces(["luz_fria"], { luz_fria: { modo: "apagado", restante_s: 3600, brillo_pct: null } })).toMatch(/apagada a mano durante 1 h;/);
  });
});
