// Centro de alertas (src/lib/centro-alertas.ts y /actividad/alertas): los estados de una alerta
// (nueva, vista, pospuesta, resuelta), posponer con un reloj simulado (deja de contar, vuelve
// sola al vencer y se resuelve si la condición desaparece), lo que posponer calla y no calla en
// los canales de aviso, y las acciones de servidor (sesión, demo, mantenimiento y callar una
// regla en una caja, que nunca calla una grave).

import type { DatabaseSync } from "node:sqlite";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MotorAlertas, alertasActivas, alertasPendientes, mantenimientosPospuestos } from "@/lib/alertas";
import { callarRegla, reglasCalladas } from "@/lib/alertas-calladas";
import { CONSIGNAS_DE_FABRICA } from "@/lib/api-estacion/consignas";
import type { EstadoEstacion } from "@/lib/api-estacion/tipos";
import {
  HORA_VUELTA,
  centroAlertas,
  duracionAlerta,
  estadoAlerta,
  historialAlertas,
  mantenimientoDeAlerta,
  marcarAlertaVista,
  marcarTodasVistas,
  plazoPosponer,
  posponerAlerta,
  reanudarAlerta,
  textoResumenCentro,
  varianteTarjetaAlerta,
} from "@/lib/centro-alertas";
import { abrirBaseDeDatos } from "@/lib/db";
import { guardarEstacion, type Estacion } from "@/lib/estaciones";
import { UMBRALES_POR_DEFECTO, estadoMantenimiento, vencidosSinPosponer } from "@/lib/mantenimiento";
import { conexionDe, type EstadoVivo } from "@/lib/recolector";
import { tareaDeMantenimiento } from "@/lib/tareas";
import { partesLocales } from "@/lib/zona-horaria";
import { EstacionSimulada } from "../simulador/estacion-simulada";

// Las acciones de servidor usan la base compartida y las cabeceras de Next.
const compartida = vi.hoisted(() => ({ db: null as DatabaseSync | null, cookies: new Map<string, string>() }));
vi.mock("@/lib/db", async (original) => ({
  ...(await original<typeof import("@/lib/db")>()),
  db: () => compartida.db!,
}));
vi.mock("next/headers", () => ({
  cookies: async () => ({
    get: (k: string) => (compartida.cookies.has(k) ? { value: compartida.cookies.get(k)! } : undefined),
    set: (k: string, v: string) => void compartida.cookies.set(k, v),
    delete: (k: string) => void compartida.cookies.delete(k),
  }),
}));
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));
// Para pintar la página entera (su `AutoRefresco` y sus enlaces usan el router).
vi.mock("next/navigation", async (original) => ({
  ...(await original<typeof import("next/navigation")>()),
  usePathname: () => "/actividad/alertas",
  useRouter: () => ({ refresh: () => {}, push: () => {}, replace: () => {} }),
}));

const INICIO = Date.UTC(2026, 11, 1, 10, 0, 0);
const MIN = 60_000;
const HORA = 60 * MIN;
const ZONA = "Europe/Madrid";

let db: DatabaseSync;
let reloj: number;
let estacion: Estacion;
let sim: EstacionSimulada;
let vivo: EstadoVivo;

const s = () => Math.floor(reloj / 1000);
/** El motor compartido del proceso (`motorAlertas()`), que las acciones consultan para saber si hay canales. */
const del_proceso = globalThis as unknown as { __setopsAlertas?: MotorAlertas };

beforeEach(() => {
  delete process.env.SETOPS_CLAVE;
  delete process.env.SETOPS_DEMO;
  db = abrirBaseDeDatos(":memory:");
  compartida.db = db;
  compartida.cookies.clear();
  sim = new EstacionSimulada({ nombre: "caja1", aleatorio: () => 0.5 });
  estacion = guardarEstacion(sim.info(), "10.0.0.9", "manual", db).estacion;
  reloj = INICIO;
  // El alta, en INICIO y no en la fecha real (SQLite la pone con su `now`, que el reloj falso no
  // toca): si no, el aviso de limpieza a los 30 días del alta depende del día en que se corra.
  db.prepare("UPDATE estaciones SET creada_en = ? WHERE id = ?").run(new Date(INICIO).toISOString(), estacion.id);
  vivo = {
    estacionId: estacion.id,
    estado: null,
    consignas: structuredClone(CONSIGNAS_DE_FABRICA),
    ultimaRespuesta: null,
    consignasLeidas: null,
    ultimoIntento: null,
    error: null,
    avisoGrave: null,
  };
  vi.spyOn(console, "error").mockImplementation(() => {});
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(reloj);
});
afterEach(() => {
  vi.useRealTimers();
  db.close();
  compartida.db = null;
  delete del_proceso.__setopsAlertas;
  delete process.env.SETOPS_CLAVE;
  delete process.env.SETOPS_DEMO;
  vi.restoreAllMocks();
});

/** Estado en consigna, con los cambios que se pidan. */
function estadoBueno(cambios: Partial<EstadoEstacion["control"]> = {}): EstadoEstacion {
  const e = sim.estado();
  e.uptime_s = 86_400;
  e.fallos = [];
  e.control = {
    humedad_pct: CONSIGNAS_DE_FABRICA.humedad.objetivo_pct,
    temperatura_c: CONSIGNAS_DE_FABRICA.temperatura.objetivo_c,
    co2_ppm: CONSIGNAS_DE_FABRICA.co2.maximo_ppm - 100,
    ...cambios,
  };
  return e;
}

// Sin espera para agrupar los avisos: eso tiene sus tests (avisos-agrupados.test.ts).
function motorCon(opciones: ConstructorParameters<typeof MotorAlertas>[0] = {}) {
  return new MotorAlertas({ db, ahora: () => reloj, env: {}, mantenimiento: { filtro_h: null, discos_h: null, calibracion_dias: null, sondas_agua_dias: null, contraste_humedad_dias: null, limpieza_dias: null, limpieza_deposito_dias: null }, ...opciones, config: { agruparMs: 0, ...opciones.config } });
}

/** Una vuelta del recolector: pasan `ms`, la estación responde `estado` (o no responde si es `null`). */
async function vuelta(motor: MotorAlertas, estado: EstadoEstacion | null, ms = 10_000) {
  reloj += ms;
  vi.setSystemTime(reloj);
  vivo.ultimoIntento = reloj;
  if (estado) {
    vivo.estado = estado;
    vivo.ultimaRespuesta = reloj;
    vivo.error = null;
  } else {
    vivo.error = "sin respuesta";
  }
  motor.evaluar([{ estacion, vivo, conexion: conexionDe(vivo, reloj) }], reloj);
  await motor.despachar(reloj);
}

async function durante(motor: MotorAlertas, ms: number, estado: () => EstadoEstacion | null, paso = 10_000) {
  for (let t = 0; t < ms; t += paso) await vuelta(motor, estado(), paso);
}

const seca = () => estadoBueno({ humedad_pct: 70 });

/** Deja activa la alerta de humedad (gravedad «aviso») y devuelve su id. */
async function activarHumedad(motor: MotorAlertas): Promise<number> {
  await vuelta(motor, estadoBueno());
  await durante(motor, 31 * MIN, seca, MIN);
  const [a] = alertasActivas(estacion.id, db);
  expect(a).toMatchObject({ regla: "humedad", gravedad: "aviso" });
  return a.id;
}

/** Deja activa la alerta de desconexión (grave) y devuelve su id. */
async function activarDesconexion(motor: MotorAlertas): Promise<number> {
  await vuelta(motor, estadoBueno());
  await durante(motor, 6 * MIN, () => null);
  const [a] = alertasActivas(estacion.id, db);
  expect(a).toMatchObject({ regla: "desconectada", gravedad: "grave" });
  return a.id;
}

const estado = (id: number) => estadoAlerta(db.prepare("SELECT * FROM alertas WHERE id = ?").get(id) as never, s());

describe("estados de una alerta", () => {
  it("nace nueva, pasa a vista al marcarla y sigue contando", async () => {
    const id = await activarHumedad(motorCon());
    expect(estado(id)).toBe("activa");
    expect(centroAlertas(s(), db)).toMatchObject({ nuevas: 1, pospuestas: [] });
    expect(marcarAlertaVista(id, s(), db)).toBe(true);
    expect(estado(id)).toBe("vista");
    const centro = centroAlertas(s(), db);
    expect(centro.nuevas).toBe(0);
    expect(centro.pendientes.map((a) => a.id)).toEqual([id]);
    expect(centro.pendientes[0].estacion_nombre).toBe("caja1");
    // Verla no la quita de la insignia: la condición sigue.
    expect(alertasPendientes(undefined, reloj, db)).toHaveLength(1);
    expect(textoResumenCentro(centro)).toBe("1 alerta activa");
  });

  it("«marcar todas vistas» marca solo las que no lo estaban", async () => {
    await activarHumedad(motorCon());
    expect(textoResumenCentro(centroAlertas(s(), db))).toBe("1 alerta activa, 1 sin ver");
    expect(marcarTodasVistas(s(), db)).toBe(1);
    expect(marcarTodasVistas(s() + 60, db)).toBe(0);
    expect(centroAlertas(s(), db).nuevas).toBe(0);
  });

  it("una que no existe o ya está resuelta ni se marca ni se pospone", async () => {
    const motor = motorCon();
    const id = await activarHumedad(motor);
    await vuelta(motor, estadoBueno());
    expect(estado(id)).toBe("resuelta");
    expect(marcarAlertaVista(id, s(), db)).toBe(false);
    expect(posponerAlerta(id, s() + 3600, { ahora_s: s(), db })).toBeNull();
    expect(posponerAlerta(9999, s() + 3600, { ahora_s: s(), db })).toBeNull();
    expect(reanudarAlerta(id, db)).toBe(false);
  });
});

describe("posponer", () => {
  it("deja de contar hasta su hora y vuelve sola al vencer, como nueva", async () => {
    const motor = motorCon();
    const id = await activarHumedad(motor);
    marcarAlertaVista(id, s(), db);
    const hasta = s() + 3600;
    expect(posponerAlerta(id, hasta, { ahora_s: s(), db })).toMatchObject({ pospuesta_hasta: hasta, silenciada: 1 });
    expect(estado(id)).toBe("pospuesta");
    // Sigue activa para el motor y la API, pero no cuenta en la insignia ni en «Qué toca ahora».
    expect(alertasActivas(estacion.id, db)).toHaveLength(1);
    expect(alertasPendientes(undefined, reloj, db)).toEqual([]);
    expect(alertasPendientes(estacion.id, reloj, db)).toEqual([]);
    const centro = centroAlertas(s(), db);
    expect(centro.pendientes).toEqual([]);
    expect(centro.pospuestas.map((a) => a.id)).toEqual([id]);
    expect(textoResumenCentro(centro)).toBe("Ninguna alerta activa · 1 pospuesta");

    // La condición sigue: a los 59 min sigue pospuesta; al cumplirse la hora vuelve sin que nadie toque nada.
    await durante(motor, 59 * MIN, seca, MIN);
    expect(estado(id)).toBe("pospuesta");
    await durante(motor, 2 * MIN, seca, MIN);
    expect(estado(id)).toBe("activa");
    expect(alertasPendientes(undefined, reloj, db).map((a) => a.id)).toEqual([id]);
    expect(centroAlertas(s(), db)).toMatchObject({ nuevas: 1, pospuestas: [] });
  });

  it("si la condición desaparece estando pospuesta, pasa sola a resuelta y queda en el historial con lo que duró", async () => {
    const motor = motorCon();
    const id = await activarHumedad(motor);
    posponerAlerta(id, s() + 24 * 3600, { ahora_s: s(), db });
    await durante(motor, 10 * MIN, seca, MIN);
    expect(estado(id)).toBe("pospuesta");
    await vuelta(motor, estadoBueno());
    expect(estado(id)).toBe("resuelta");
    expect(centroAlertas(s(), db)).toMatchObject({ pendientes: [], pospuestas: [] });
    const [h] = historialAlertas(10, db);
    expect(h).toMatchObject({ id, estado: "resuelta", estacion_nombre: "caja1", pospuesta_hasta: null, silenciada: 0 });
    expect(duracionAlerta(h)).toBe(h.resuelta_en! - h.desde);
    expect(duracionAlerta(h)).toBeGreaterThan(40 * 60);
    // Si la condición vuelve, es una alerta nueva: no hereda la posposición.
    await durante(motor, 31 * MIN, seca, MIN);
    const [nueva] = alertasPendientes(estacion.id, reloj, db);
    expect(nueva.id).not.toBe(id);
    expect(estadoAlerta(nueva, s())).toBe("activa");
  });

  it("«reanudar» la devuelve a la cuenta antes de su hora", async () => {
    const id = await activarHumedad(motorCon());
    posponerAlerta(id, s() + 3600, { ahora_s: s(), db });
    expect(reanudarAlerta(id, db)).toBe(true);
    expect(estado(id)).toBe("activa");
    expect(alertasPendientes(undefined, reloj, db)).toHaveLength(1);
    expect(reanudarAlerta(id, db)).toBe(false);
  });

  it("no se pospone al pasado", async () => {
    const id = await activarHumedad(motorCon());
    expect(posponerAlerta(id, s(), { ahora_s: s(), db })).toBeNull();
    expect(estado(id)).toBe("activa");
  });

  it("plazos: una hora, mañana a las 8:00 de la web y un día concreto", () => {
    // 1 dic 2026, 11:00 en Madrid.
    const ahora = INICIO / 1000;
    expect(plazoPosponer("1h", null, ahora, ZONA)).toEqual({ ok: true, hasta: ahora + 3600 });
    const manana = plazoPosponer("manana", null, ahora, ZONA);
    expect(manana.ok && partesLocales(manana.hasta, ZONA)).toMatchObject({ anio: 2026, mes: 12, dia: 2, hora: HORA_VUELTA, minuto: 0 });
    // El 31 de diciembre, mañana es el 1 de enero.
    const finDeAnio = plazoPosponer("manana", null, Date.UTC(2026, 11, 31, 22) / 1000, ZONA);
    expect(finDeAnio.ok && partesLocales(finDeAnio.hasta, ZONA)).toMatchObject({ anio: 2027, mes: 1, dia: 1, hora: HORA_VUELTA });
    const fecha = plazoPosponer("fecha", "2026-12-20", ahora, ZONA);
    expect(fecha.ok && partesLocales(fecha.hasta, ZONA)).toMatchObject({ mes: 12, dia: 20, hora: HORA_VUELTA });
    expect(plazoPosponer("fecha", "", ahora, ZONA)).toMatchObject({ ok: false });
    expect(plazoPosponer("fecha", "2026-02-31", ahora, ZONA)).toEqual({ ok: false, mensaje: "Esa fecha no existe." });
    expect(plazoPosponer("fecha", "2026-12-01", ahora, ZONA)).toMatchObject({ ok: false, mensaje: expect.stringMatching(/ya ha pasado/) });
    expect(plazoPosponer("fecha", "2027-12-01", ahora, ZONA)).toMatchObject({ ok: false, mensaje: expect.stringMatching(/90 días/) });
    expect(plazoPosponer("siempre", null, ahora, ZONA)).toMatchObject({ ok: false });
    expect(plazoPosponer(null, null, ahora, ZONA)).toMatchObject({ ok: false });
  });
});

describe("posponer y los canales de aviso", () => {
  const conWebhook = () => {
    const tipos: string[] = [];
    const fetch = (async (_url: unknown, init?: RequestInit) => {
      tipos.push((JSON.parse(String(init?.body)) as { tipo: string }).tipo);
      return new Response("ok");
    }) as typeof globalThis.fetch;
    return { tipos, motor: motorCon({ env: { SETOPS_WEBHOOK_URL: "http://10.0.0.5/gancho" }, fetch }) };
  };

  it("una alerta de gravedad «aviso» pospuesta no se recuerda hasta que vence; al vencer, sí, y al resolverse, también", async () => {
    const { tipos, motor } = conWebhook();
    const id = await activarHumedad(motor);
    expect(tipos).toEqual(["activada"]);
    posponerAlerta(id, s() + 8 * 3600, { ahora_s: s(), db });
    // Pasan las 6 h del recordatorio con la alerta pospuesta: nada.
    await durante(motor, 7 * HORA, seca, 5 * MIN);
    expect(tipos).toEqual(["activada"]);
    // Vence a las 8 h: el recordatorio que tocaba sale entonces.
    await durante(motor, HORA + 5 * MIN, seca, 5 * MIN);
    expect(tipos).toEqual(["activada", "recordatorio"]);
    await vuelta(motor, estadoBueno());
    expect(tipos).toEqual(["activada", "recordatorio", "resuelta"]);
  });

  it("el aviso de que se ha resuelto sale aunque esté pospuesta", async () => {
    const { tipos, motor } = conWebhook();
    const id = await activarHumedad(motor);
    posponerAlerta(id, s() + 24 * 3600, { ahora_s: s(), db });
    await vuelta(motor, estadoBueno());
    expect(tipos).toEqual(["activada", "resuelta"]);
  });

  it("una grave pospuesta se sigue recordando por el canal, salvo que se pida silenciarla", async () => {
    const { tipos, motor } = conWebhook();
    const id = await activarDesconexion(motor);
    expect(tipos).toEqual(["activada"]);
    expect(posponerAlerta(id, s() + 24 * 3600, { ahora_s: s(), db })).toMatchObject({ silenciada: 0 });
    // Pospuesta en la web: no cuenta en la insignia…
    expect(alertasPendientes(undefined, reloj, db)).toEqual([]);
    // …pero a las 6 h el canal la recuerda.
    await durante(motor, 6 * HORA + 5 * MIN, () => null, 5 * MIN);
    expect(tipos).toEqual(["activada", "recordatorio"]);
    // Pidiéndolo, también calla en el canal.
    expect(posponerAlerta(id, s() + 24 * 3600, { ahora_s: s(), db, silenciar: true })).toMatchObject({ silenciada: 1 });
    await durante(motor, 7 * HORA, () => null, 5 * MIN);
    expect(tipos).toEqual(["activada", "recordatorio"]);
  });
});

describe("acciones del centro", () => {
  const formulario = (campos: Record<string, string>) => {
    const f = new FormData();
    for (const [k, v] of Object.entries(campos)) f.set(k, v);
    return f;
  };
  const acciones = () => import("../src/app/actividad/alertas/acciones");
  const aviso = async () => {
    const { leerAviso, COOKIE_AVISO } = await import("@/lib/aviso-temporal");
    return leerAviso(compartida.cookies.get(COOKIE_AVISO));
  };

  it("marcar vista, posponer y reanudar desde sus formularios", async () => {
    const id = await activarHumedad(motorCon());
    const { marcarVista, posponer, reanudar, marcarVistas } = await acciones();
    await marcarVista(formulario({ id: String(id) }));
    expect(estado(id)).toBe("vista");
    await posponer(formulario({ id: String(id), plazo: "1h" }));
    expect(estado(id)).toBe("pospuesta");
    expect((await aviso())?.texto).toMatch(/^Pospuesta hasta el /);
    expect((await aviso())?.error).toBeFalsy();
    await reanudar(formulario({ id: String(id) }));
    expect(estado(id)).toBe("activa");
    await marcarVistas();
    expect(estado(id)).toBe("vista");
  });

  it("un plazo que no vale no pospone y lo dice", async () => {
    const id = await activarHumedad(motorCon());
    const { posponer } = await acciones();
    await posponer(formulario({ id: String(id), plazo: "fecha", fecha: "" }));
    expect(estado(id)).toBe("activa");
    expect(await aviso()).toMatchObject({ error: true, texto: expect.stringMatching(/^No se ha pospuesto/) });
    await posponer(formulario({ id: String(id), plazo: "fecha", fecha: "2026-12-05" }));
    expect(estado(id)).toBe("pospuesta");
  });

  it("al posponer una grave avisa de que el canal la sigue recordando (si hay canal); con la casilla, la silencia", async () => {
    const id = await activarDesconexion(motorCon());
    const { posponer } = await acciones();
    // Sin canales no hay nada que recordar: no lo dice.
    del_proceso.__setopsAlertas = motorCon();
    await posponer(formulario({ id: String(id), plazo: "manana" }));
    expect((await aviso())?.texto).toMatch(/^Pospuesta hasta el [^.]*\.$/);
    del_proceso.__setopsAlertas = motorCon({ env: { SETOPS_WEBHOOK_URL: "http://10.0.0.5/gancho" } });
    await posponer(formulario({ id: String(id), plazo: "manana" }));
    expect((await aviso())?.texto).toMatch(/Es grave: se sigue recordando por el canal de aviso\.$/);
    expect(alertasActivas(estacion.id, db)[0].silenciada).toBe(0);
    await posponer(formulario({ id: String(id), plazo: "manana", silenciar: "1" }));
    expect((await aviso())?.texto).not.toMatch(/Es grave/);
    expect(alertasActivas(estacion.id, db)[0].silenciada).toBe(1);
  });

  it("«No avisar más de esto en caja1» calla la regla de esa alerta en su caja; el motor la resuelve y «Volver a avisar» la devuelve", async () => {
    const motor = motorCon();
    const id = await activarHumedad(motor);
    const { noAvisarMas, volverAvisar } = await acciones();
    await noAvisarMas(formulario({ id: String(id) }));
    expect(reglasCalladas(estacion.id, db)).toMatchObject([{ regla: "humedad", desde: s(), nota: expect.stringMatching(/^humedad fuera de consigna: Humedad /) }]);
    expect((await aviso())?.texto).toBe("caja1 ya no avisa de «Humedad fuera de consigna». Se vuelve a activar en su «Configuración».");
    // La acción no resuelve nada a mano: lo hace el motor en su siguiente vuelta.
    expect(estado(id)).toBe("activa");
    await vuelta(motor, seca());
    expect(estado(id)).toBe("resuelta");
    await durante(motor, 2 * HORA, seca, MIN);
    expect(alertasActivas(estacion.id, db)).toEqual([]);

    await volverAvisar(formulario({ estacion_id: String(estacion.id), regla: "humedad" }));
    expect(reglasCalladas(estacion.id, db)).toEqual([]);
    expect((await aviso())?.texto).toBe("caja1 vuelve a avisar de «Humedad fuera de consigna»: su espera empieza de cero.");
    await durante(motor, 29 * MIN, seca, MIN);
    expect(alertasActivas(estacion.id, db)).toEqual([]);
    await durante(motor, 3 * MIN, seca, MIN);
    expect(alertasActivas(estacion.id, db)).toMatchObject([{ regla: "humedad" }]);
  });

  it("no hay forma de callar una regla grave: ni con el formulario de una alerta grave ni con campos de más", async () => {
    const id = await activarDesconexion(motorCon());
    const { noAvisarMas } = await acciones();
    await noAvisarMas(formulario({ id: String(id) }));
    expect(await aviso()).toMatchObject({ error: true, texto: expect.stringMatching(/^No se ha cambiado nada: De esa alerta no se puede dejar de avisar/) });
    // Un formulario manipulado: la regla y la caja no salen del formulario, sino de la alerta.
    await noAvisarMas(formulario({ id: String(id), regla: "wifi_debil", estacion_id: String(estacion.id), gravedad: "aviso" }));
    await noAvisarMas(formulario({ id: "no-es-un-id", regla: "desconectada" }));
    await noAvisarMas(formulario({ id: "99999" }));
    await noAvisarMas(formulario({ regla: "desconectada", estacion_id: String(estacion.id) }));
    expect(db.prepare("SELECT COUNT(*) AS n FROM alertas_calladas").get()).toEqual({ n: 0 });
    // Tampoco una de mantenimiento ni la sonda del sustrato (regla `fallo_sensor`, que también da graves).
    for (const regla of ["mantenimiento", "fallo_sensor", "bomba_bloqueada", "reinicio"]) {
      const r = db
        .prepare(
          "INSERT INTO alertas (estacion_id, regla, clave, estado, gravedad, titulo, mensaje, desde, activada_en) VALUES (?, ?, 'x', 'activa', 'aviso', 't', 'm', ?, ?)",
        )
        .run(estacion.id, regla, s(), s());
      await noAvisarMas(formulario({ id: String(r.lastInsertRowid) }));
      expect((await aviso())?.error, regla).toBe(true);
    }
    expect(db.prepare("SELECT COUNT(*) AS n FROM alertas_calladas").get()).toEqual({ n: 0 });
    expect(estado(id)).toBe("activa");
  });

  it("piden sesión: con contraseña y sin sesión no hacen nada", async () => {
    const id = await activarHumedad(motorCon());
    process.env.SETOPS_CLAVE = "una-clave-larga";
    const a = await acciones();
    callarRegla(estacion.id, "sin_hora", { ahora_s: s(), db });
    const f = () => formulario({ id: String(id), plazo: "1h", estacion_id: String(estacion.id), tipo: "limpieza", regla: "sin_hora" });
    for (const accion of [a.marcarVista, a.posponer, a.reanudar, a.apuntarMantenimiento, a.noAvisarMas, a.volverAvisar]) {
      await expect(accion(f())).rejects.toMatchObject({ name: "SinSesion" });
    }
    await expect(a.marcarVistas()).rejects.toMatchObject({ name: "SinSesion" });
    expect(estado(id)).toBe("activa");
    expect(reglasCalladas(estacion.id, db)).toMatchObject([{ regla: "sin_hora" }]);
  });

  it("se rechazan en la demo", async () => {
    const id = await activarHumedad(motorCon());
    process.env.SETOPS_DEMO = "si";
    const a = await acciones();
    callarRegla(estacion.id, "sin_hora", { ahora_s: s(), db });
    const f = () => formulario({ id: String(id), plazo: "1h", estacion_id: String(estacion.id), tipo: "limpieza", regla: "sin_hora" });
    for (const accion of [a.marcarVista, a.posponer, a.reanudar, a.apuntarMantenimiento, a.noAvisarMas, a.volverAvisar]) {
      await expect(accion(f())).rejects.toMatchObject({ name: "SoloLectura" });
    }
    await expect(a.marcarVistas()).rejects.toMatchObject({ name: "SoloLectura" });
    expect(estado(id)).toBe("activa");
    expect(reglasCalladas(estacion.id, db)).toMatchObject([{ regla: "sin_hora" }]);
    expect(db.prepare("SELECT COUNT(*) AS n FROM mantenimientos").get()).toEqual({ n: 0 });
  });

  it("un aviso de mantenimiento entra en el centro, con «Crear tarea» y «Apuntarlo», que lo resuelve", async () => {
    // La limpieza vence a los 30 días del alta.
    const motor = motorCon({ mantenimiento: { filtro_h: null, discos_h: null, calibracion_dias: null, sondas_agua_dias: null, contraste_humedad_dias: null, limpieza_dias: 30, limpieza_deposito_dias: null } });
    // El alta se guarda con la hora real: se fija en INICIO para que la cuenta no dependa del día.
    db.prepare("UPDATE estaciones SET creada_en = ? WHERE id = ?").run(new Date(INICIO).toISOString(), estacion.id);
    reloj += 40 * 24 * HORA;
    await vuelta(motor, estadoBueno());
    const [alerta] = centroAlertas(s(), db).pendientes;
    expect(alerta).toMatchObject({ regla: "mantenimiento", clave: "limpieza", titulo: "toca limpiar la caja" });
    expect(mantenimientoDeAlerta(alerta)).toBe("limpieza");
    expect(mantenimientoDeAlerta({ regla: "humedad", clave: "" })).toBeNull();

    const { crearTareaMantenimiento } = await import("../src/app/estaciones/[id]/acciones-mantenimiento");
    await crearTareaMantenimiento(formulario({ estacion_id: String(estacion.id), tipo: "limpieza" }));
    expect(tareaDeMantenimiento(estacion.id, "limpieza", db)).toMatchObject({ titulo: "Limpiar la caja" });

    const { apuntarMantenimiento } = await acciones();
    await apuntarMantenimiento(formulario({ estacion_id: String(estacion.id), tipo: "limpieza" }));
    expect(estado(alerta.id)).toBe("resuelta");
    expect(tareaDeMantenimiento(estacion.id, "limpieza", db)).toBeNull();
    expect((await aviso())?.texto).toBe("Apuntado en caja1: limpiar la caja, hoy.");
    expect(historialAlertas(10, db).map((a) => a.id)).toEqual([alerta.id]);
  });

  it("el aviso de «Ahora» lo apunta con «Hecho hoy» y, con su alerta pospuesta, no avisa hasta que vence el plazo", async () => {
    const { AvisosMantenimiento } = await import("../src/app/componentes/seccion-mantenimiento");
    const motor = motorCon({ mantenimiento: { filtro_h: null, discos_h: null, calibracion_dias: null, sondas_agua_dias: null, contraste_humedad_dias: null, limpieza_dias: 30, limpieza_deposito_dias: null } });
    reloj += 40 * 24 * HORA;
    await vuelta(motor, estadoBueno());
    const [alerta] = centroAlertas(s(), db).pendientes;
    expect(alerta).toMatchObject({ regla: "mantenimiento", clave: "limpieza" });
    // Lo que lee «Ahora» (contexto.ts y panel.tsx), con el reloj de cada momento.
    const ahora = () => {
      // Con los umbrales del motor de este test: sin el recordatorio de limpiar el depósito.
      const estado = estadoMantenimiento(estacion.id, { db, ahora: reloj, umbrales: { ...UMBRALES_POR_DEFECTO, limpieza_deposito_dias: null } });
      const pospuestos = mantenimientosPospuestos(alertasActivas(estacion.id, db), s());
      return {
        marca: vencidosSinPosponer(estado, pospuestos).length,
        html: renderToStaticMarkup(
          AvisosMantenimiento({ estado, enlace: "/estaciones/1/mantenimiento", estacionId: estacion.id, pospuestos, zona: ZONA }),
        ),
      };
    };

    // Vencido: el aviso ámbar con su título, el detalle aparte y «Hecho hoy» en un formulario
    // (sin JavaScript se envía igual), «Crear tarea» y «Con nota o repuesto».
    let vista = ahora();
    expect(vista.marca).toBe(1);
    expect(vista.html).toContain("data-mantenimiento-vencido");
    expect(vista.html).toMatch(/<strong[^>]*>Toca limpiar la caja<\/strong><p[^>]*>Limpieza de la caja: /);
    const form = /<form[^>]*data-hecho-hoy="limpieza"[^>]*>([\s\S]*?)<\/form>/.exec(vista.html)?.[1] ?? "";
    expect(form).toMatch(/<button[^>]*aria-label="Hecho hoy: Limpieza de la caja"[^>]*type="submit"[^>]*>Hecho hoy<\/button>/);
    expect(vista.html).toContain('data-crear-tarea="limpieza"');
    expect(vista.html).toMatch(/<a[^>]*href="\/estaciones\/1\/mantenimiento"[^>]*>Con nota o repuesto<\/a>/);
    expect(vista.html).not.toContain("data-mantenimiento-pospuesto");

    // Pospuesta: sin aviso ni marca, una línea discreta con hasta cuándo y el centro de alertas.
    posponerAlerta(alerta.id, s() + 2 * HORA / 1000, { ahora_s: s(), db });
    vista = ahora();
    expect(vista.marca).toBe(0);
    expect(vista.html).not.toContain("data-mantenimiento-vencido");
    expect(vista.html).not.toContain("Hecho hoy");
    expect(vista.html.replaceAll("<!-- -->", "")).toMatch(
      /<p[^>]*data-mantenimiento-pospuesto="limpieza">Limpieza de la caja: pospuesto hasta el [^<]+ · <a[^>]*href="\/actividad\/alertas"[^>]*>Reanudar en el centro de alertas<\/a><\/p>/,
    );

    // Al vencer el plazo, vuelve el aviso.
    reloj += 2 * HORA + 1000;
    vi.setSystemTime(reloj);
    vista = ahora();
    expect(vista.marca).toBe(1);
    expect(vista.html).toContain('data-hecho-hoy="limpieza"');
    expect(vista.html).not.toContain("data-mantenimiento-pospuesto");

    // Enviar el formulario (sus campos, tal cual) lo apunta y resuelve la alerta.
    const datos = new FormData();
    for (const [, nombre, valor] of form.matchAll(/<input type="hidden" name="([^"]+)" value="([^"]*)"\/>/g)) datos.set(nombre, valor);
    expect(Object.fromEntries(datos)).toEqual({ estacion_id: String(estacion.id), tipo: "limpieza" });
    const { apuntarMantenimiento } = await acciones();
    await apuntarMantenimiento(datos);
    expect(estado(alerta.id)).toBe("resuelta");
    expect((await aviso())?.texto).toBe("Apuntado en caja1: limpiar la caja, hoy.");
    expect(ahora().html).toBe("");
  });
});

describe("el tono de cada tarjeta", () => {
  it("la que sigue en pie va con el de su gravedad; la pospuesta y la resuelta, sin tono", () => {
    expect(varianteTarjetaAlerta("activa", "grave")).toBe("peligro");
    expect(varianteTarjetaAlerta("vista", "grave")).toBe("peligro");
    expect(varianteTarjetaAlerta("activa", "aviso")).toBe("aviso");
    expect(varianteTarjetaAlerta("vista", "aviso")).toBe("aviso");
    expect(varianteTarjetaAlerta("pospuesta", "grave")).toBe("normal");
    expect(varianteTarjetaAlerta("pospuesta", "aviso")).toBe("normal");
    expect(varianteTarjetaAlerta("resuelta", "grave")).toBe("normal");
  });

  it("la página pinta la grave en tono peligro (tarjeta-peligro), la de aviso en tono aviso (tarjeta-aviso) y la pospuesta sin tono, con el título en mayúscula", async () => {
    const { default: Pagina } = await import("../src/app/actividad/alertas/page");
    const tarjeta = async (id: number) => {
      const html = renderToStaticMarkup(await Pagina({ searchParams: Promise.resolve({}) }));
      const li = new RegExp(`<li [^>]*data-alerta="${id}"[^>]*>`).exec(html);
      expect(li).not.toBeNull();
      return { tono: /data-tono="([^"]+)"/.exec(li![0])?.[1] ?? null, html };
    };
    const id = await activarHumedad(motorCon());
    let t = await tarjeta(id);
    expect(t.tono).toBe("aviso");
    // El título se guarda en minúscula y se enseña con mayúscula inicial.
    expect(t.html).toContain(">Humedad fuera de consigna<");
    expect(t.html).not.toContain(">humedad fuera de consigna<");

    db.prepare("UPDATE alertas SET gravedad = 'grave' WHERE id = ?").run(id);
    t = await tarjeta(id);
    expect(t.tono).toBe("peligro");

    // Vista sigue en pie: mismo tono.
    marcarAlertaVista(id, s(), db);
    expect((await tarjeta(id)).tono).toBe("peligro");

    posponerAlerta(id, s() + 3600, { ahora_s: s(), db });
    t = await tarjeta(id);
    expect(t.tono).toBeNull();
  });
});

describe("la insignia de la barra", () => {
  it("cuenta solo las activas no pospuestas y lleva al centro de alertas", async () => {
    const { ContadorAlertas } = await import("../src/app/componentes/contador-alertas");
    const html = async () => {
      const nodo = await ContadorAlertas();
      return nodo ? renderToStaticMarkup(nodo) : "";
    };
    expect(await html()).toBe("");
    const id = await activarHumedad(motorCon());
    expect(await html()).toContain("1 alerta activa");
    expect(await html()).toContain('href="/actividad/alertas"');
    marcarAlertaVista(id, s(), db);
    expect(await html()).toContain("1 alerta activa");
    posponerAlerta(id, s() + 3600, { ahora_s: s(), db });
    expect(await html()).toBe("");
    // Al vencer vuelve a contar sola.
    reloj += HORA + 1000;
    vi.setSystemTime(reloj);
    expect(await html()).toContain("1 alerta activa");
  });

  it("lleva el tono de su gravedad: ámbar con avisos, rojo con alguna grave", async () => {
    const { ContadorAlertas } = await import("../src/app/componentes/contador-alertas");
    const html = async () => {
      const nodo = await ContadorAlertas();
      return nodo ? renderToStaticMarkup(nodo) : "";
    };
    await activarHumedad(motorCon());
    expect(await html()).toContain('data-gravedad="aviso"');
    db.prepare("UPDATE alertas SET gravedad = 'grave' WHERE estado = 'activa'").run();
    expect(await html()).toContain('data-gravedad="grave"');
  });
});
