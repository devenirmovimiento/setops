// Mantenimiento de cada caja (src/lib/mantenimiento.ts): horas de uso desde el último
// mantenimiento con lecturas sintéticas (por minuto y resumidas por hora), umbrales por
// variable, la alerta `mantenimiento` del motor y «Hecho hoy», que la resuelve.

import type { DatabaseSync } from "node:sqlite";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MotorAlertas, alertasActivas, alertasResueltas, type EntradaAlertas } from "@/lib/alertas";
import { abrirBaseDeDatos } from "@/lib/db";
import { eliminarEstacion } from "@/lib/estaciones";
import { anotarEvento, listarEventos } from "@/lib/eventos";
import { agregarHoras } from "@/lib/historico";
import {
  UMBRALES_POR_DEFECTO,
  estadoMantenimiento,
  estadoMantenimientoEnCache,
  guardarDuracionDeposito,
  horasDeActuador,
  registrarMantenimiento,
  umbralesMantenimiento,
  validarDuracionDeposito,
  type EstadoMantenimiento,
} from "@/lib/mantenimiento";

// La acción de servidor usa la base compartida y las cabeceras de Next.
const compartida = vi.hoisted(() => ({ db: null as DatabaseSync | null }));
vi.mock("@/lib/db", async (original) => ({
  ...(await original<typeof import("@/lib/db")>()),
  db: () => compartida.db!,
}));
vi.mock("next/headers", () => ({ cookies: async () => ({ get: () => undefined }) }));
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));

const MIN = 60;
const HORA = 3_600;
const DIA = 86_400;
/** Alta de la estación: medianoche UTC del 1 de octubre de 2026. */
const ALTA = Date.UTC(2026, 9, 1) / 1000;

let db: DatabaseSync;
let caja: number;

beforeEach(() => {
  delete process.env.SETOPS_CLAVE;
  db = abrirBaseDeDatos(":memory:");
  compartida.db = db;
  caja = Number(
    db
      .prepare("INSERT INTO estaciones (mac, nombre, direccion, origen, creada_en) VALUES (?, 'caja1', 'x', 'manual', ?)")
      .run("AA:BB:CC:DD:EE:01", new Date(ALTA * 1000).toISOString()).lastInsertRowid,
  );
});
afterEach(() => {
  db.close();
  compartida.db = null;
  vi.restoreAllMocks();
});

/** `minutos` lecturas por minuto desde `desde_s`, con las fracciones de actividad dadas. */
function lecturas(desde_s: number, minutos: number, f: { a?: number; b?: number; v?: number }, estacion = caja) {
  const alta = db.prepare(
    "INSERT INTO lecturas (estacion_id, ts, humedad_pct, atomizador_a_on, atomizador_b_on, ventilador_on) VALUES (?, ?, 90, ?, ?, ?)",
  );
  for (let i = 0; i < minutos; i++) alta.run(estacion, desde_s + i * MIN, f.a ?? null, f.b ?? null, f.v ?? null);
}

const de = (estado: EstadoMantenimiento[], tipo: string) => estado.find((e) => e.tipo === tipo)!;

describe("horas de uso", () => {
  it("suma las fracciones por minuto: atomizador el mayor de los dos, ventilador el suyo", () => {
    const t0 = ALTA + DIA;
    // 2 h con A al 50 % y B al 25 %; después 1 h con B al 100 %.
    lecturas(t0, 120, { a: 0.5, b: 0.25, v: 1 });
    lecturas(t0 + 2 * HORA, 60, { b: 1, v: 0.5 });
    expect(horasDeActuador(caja, "atomizador", t0, t0 + 4 * HORA, db)).toBeCloseTo(2 * 0.5 + 1, 6);
    expect(horasDeActuador(caja, "ventilador", t0, t0 + 4 * HORA, db)).toBeCloseTo(2 + 0.5, 6);
    // Solo lo que cae dentro del intervalo.
    expect(horasDeActuador(caja, "ventilador", t0 + 2 * HORA, t0 + 4 * HORA, db)).toBeCloseTo(0.5, 6);
    expect(horasDeActuador(caja, "ventilador", t0, t0, db)).toBe(0);
  });

  it("lo que la retención ha borrado sale de las horas resumidas, sin contarlo dos veces", () => {
    const t0 = ALTA + DIA; // inicio de hora
    lecturas(t0, 5 * 60, { v: 1 });
    expect(agregarHoras(caja, t0, t0 + 5 * HORA, t0 + 6 * HORA, db)).toBe(5);
    const antes = horasDeActuador(caja, "ventilador", t0, t0 + 6 * HORA, db);
    expect(antes).toBeCloseTo(5, 6);
    // La retención borra las 3 primeras horas por minuto y la mitad de la cuarta.
    db.prepare("DELETE FROM lecturas WHERE ts < ?").run(t0 + 3 * HORA + 30 * MIN);
    expect(horasDeActuador(caja, "ventilador", t0, t0 + 6 * HORA, db)).toBeCloseTo(5, 6);
    // Sin ninguna fila por minuto, todo sale de los resúmenes.
    db.exec("DELETE FROM lecturas");
    expect(horasDeActuador(caja, "ventilador", t0, t0 + 6 * HORA, db)).toBeCloseTo(5, 6);
  });

  it("las horas de uso desde el último mantenimiento cambian al apuntar uno nuevo", () => {
    const t0 = ALTA + DIA;
    lecturas(t0, 10 * 60, { a: 1, v: 0.5 }); // 10 h de atomizador y 5 h de ventilador
    const ahora = (t0 + 10 * HORA) * 1000;
    let estado = estadoMantenimiento(caja, { db, ahora });
    expect(de(estado, "discos")).toMatchObject({ ultimo: null, desde: ALTA });
    expect(de(estado, "discos").uso).toBeCloseTo(10, 6);
    expect(de(estado, "deposito").uso).toBeCloseTo(10, 6);
    expect(de(estado, "filtro").uso).toBeCloseTo(5, 6);

    // Se rellena el depósito a las 6 h: el depósito cuenta desde ahí, los discos no.
    registrarMantenimiento(caja, "deposito", "lleno hasta arriba", { db, ahora: (t0 + 6 * HORA) * 1000 });
    estado = estadoMantenimiento(caja, { db, ahora });
    expect(de(estado, "deposito").ultimo).toMatchObject({ fecha: t0 + 6 * HORA, nota: "lleno hasta arriba" });
    expect(de(estado, "deposito").uso).toBeCloseTo(4, 6);
    expect(de(estado, "discos").uso).toBeCloseTo(10, 6);

    // Y otro relleno ahora: cero.
    registrarMantenimiento(caja, "deposito", "", { db, ahora });
    expect(de(estadoMantenimiento(caja, { db, ahora }), "deposito").uso).toBe(0);
  });

  it("los días de la calibración cuentan también las recalibraciones del panel", () => {
    const ahora = (ALTA + 100 * DIA) * 1000;
    expect(de(estadoMantenimiento(caja, { db, ahora }), "calibracion_co2").uso).toBeCloseTo(100, 6);
    // Una recalibración incierta (aviso) no cuenta; una hecha (info), sí.
    anotarEvento(caja, { tipo: "calibracion_co2", gravedad: "aviso", mensaje: "incierta" }, ALTA + 80 * DIA, db);
    expect(de(estadoMantenimiento(caja, { db, ahora }), "calibracion_co2").uso).toBeCloseTo(100, 6);
    anotarEvento(caja, { tipo: "calibracion_co2", gravedad: "info", mensaje: "hecha" }, ALTA + 90 * DIA, db);
    const c = de(estadoMantenimiento(caja, { db, ahora }), "calibracion_co2");
    expect(c.ultimo).toMatchObject({ origen: "calibracion" });
    expect(c.uso).toBeCloseTo(10, 6);
    expect(c.falta).toBeCloseTo(170, 6);
  });

  it("umbrales por defecto, por variable y el del depósito de cada caja", () => {
    expect(umbralesMantenimiento({})).toEqual({ umbrales: UMBRALES_POR_DEFECTO, avisos: [] });
    expect(UMBRALES_POR_DEFECTO).toEqual({ filtro_h: 500, discos_h: 3_000, calibracion_dias: 180, sondas_agua_dias: 60, contraste_humedad_dias: 180, limpieza_dias: 30, limpieza_deposito_dias: 3 });
    const { umbrales, avisos } = umbralesMantenimiento({
      SETOPS_MANTENIMIENTO_FILTRO_H: "250,5",
      SETOPS_MANTENIMIENTO_DISCOS_H: "no",
      SETOPS_MANTENIMIENTO_LIMPIEZA_DIAS: "-3",
    });
    expect(umbrales).toEqual({ filtro_h: 250.5, discos_h: null, calibracion_dias: 180, sondas_agua_dias: 60, contraste_humedad_dias: 180, limpieza_dias: 30, limpieza_deposito_dias: 3 });
    expect(avisos).toEqual(["SETOPS_MANTENIMIENTO_LIMPIEZA_DIAS no es un valor válido: se usa el de por defecto (30)."]);

    const ahora = (ALTA + DIA) * 1000;
    expect(de(estadoMantenimiento(caja, { db, ahora }), "deposito")).toMatchObject({ umbral: null, falta: null, vencido: false });
    expect(validarDuracionDeposito("")).toEqual({ ok: true, horas: null });
    expect(validarDuracionDeposito("12,5")).toEqual({ ok: true, horas: 12.5 });
    expect(validarDuracionDeposito("0").ok).toBe(false);
    expect(validarDuracionDeposito("muchas").ok).toBe(false);
    guardarDuracionDeposito(caja, 12.5, db);
    expect(de(estadoMantenimiento(caja, { db, ahora }), "deposito")).toMatchObject({ umbral: 12.5, falta: 12.5 });
  });

  it("la caché del panel se invalida al apuntar un mantenimiento", () => {
    const ahora = (ALTA + 40 * DIA) * 1000;
    expect(de(estadoMantenimientoEnCache(caja, { db, ahora }), "limpieza").vencido).toBe(true);
    registrarMantenimiento(caja, "limpieza", "", { db, ahora });
    expect(de(estadoMantenimientoEnCache(caja, { db, ahora: ahora + 1000 }), "limpieza").vencido).toBe(false);
  });
});

describe("alerta de mantenimiento", () => {
  const entrada = (): EntradaAlertas => ({ estacion: { id: caja, nombre: "caja1" }, vivo: undefined, conexion: "comprobando" });
  const activas = () => alertasActivas(caja, db).map((a) => `${a.regla}:${a.clave}`);
  /** Motor sin canales, con solo el recordatorio del filtro (los demás, apagados). */
  const motorCon = (reloj: { t: number }) =>
    new MotorAlertas({
      db,
      env: {},
      canales: [],
      ahora: () => reloj.t,
      mantenimiento: { filtro_h: 3, discos_h: null, calibracion_dias: null, sondas_agua_dias: null, contraste_humedad_dias: null, limpieza_dias: null, limpieza_deposito_dias: null },
    });

  it("salta al pasar el umbral y se resuelve al marcar «Hecho hoy»", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const t0 = ALTA + DIA;
    const reloj = { t: (t0 + 2 * HORA) * 1000 };
    const motor = motorCon(reloj);
    lecturas(t0, 2 * 60, { v: 1 }); // 2 h de ventilador
    motor.evaluar([entrada()]);
    expect(activas()).toEqual([]);

    // Pasa de 3 h: aviso, aunque la estación no responda (sale de lo guardado).
    lecturas(t0 + 2 * HORA, 70, { v: 1 });
    reloj.t = (t0 + 2 * HORA + 70 * MIN) * 1000;
    motor.evaluar([entrada()]);
    expect(activas()).toEqual(["mantenimiento:filtro"]);
    const alerta = alertasActivas(caja, db)[0];
    expect(alerta).toMatchObject({ gravedad: "aviso", titulo: "toca cambiar el filtro HEPA", aviso_pendiente: "activada" });
    expect(alerta.mensaje).toMatch(/^Filtro HEPA: 3,2 h de ventilador desde el alta de la estación .*el recordatorio es a las 3 h de ventilador$/);
    // Se notifica por los canales (sin canales, se da por hecho).
    await motor.despachar();
    expect(alertasActivas(caja, db)[0].notificada_en).not.toBeNull();

    // «Hecho hoy» desde la acción de servidor: resuelta al momento y con su evento.
    const { marcarMantenimiento } = await import("../src/app/estaciones/[id]/acciones-mantenimiento");
    const datos = new FormData();
    datos.set("estacion_id", String(caja));
    datos.set("tipo", "filtro");
    datos.set("nota", "  HEPA H13 nuevo  ");
    const r = await marcarMantenimiento(null, datos);
    expect(r).toMatchObject({ ok: true });
    expect(activas()).toEqual([]);
    expect(alertasResueltas(caja, 10, db)).toMatchObject([{ regla: "mantenimiento", clave: "filtro", aviso_pendiente: "resuelta" }]);
    expect(listarEventos(caja, {}, db).eventos[0]).toMatchObject({
      tipo: "mantenimiento",
      mensaje: "Mantenimiento: cambiar el filtro HEPA (HEPA H13 nuevo)",
      datos: { tipo: "filtro", nota: "HEPA H13 nuevo" },
    });

    // El motor no la vuelve a dar en la vuelta siguiente, aunque guardara el veredicto de antes.
    reloj.t += 10_000;
    motor.evaluar([entrada()]);
    expect(activas()).toEqual([]);
  });

  it("se resuelve sola si deja de cumplirse (umbral más alto) y no salta sin umbral", () => {
    const t0 = ALTA + DIA;
    const reloj = { t: (t0 + 4 * HORA) * 1000 };
    lecturas(t0, 4 * 60, { v: 1 });
    const motor = motorCon(reloj);
    motor.evaluar([entrada()]);
    expect(activas()).toEqual(["mantenimiento:filtro"]);
    const otro = new MotorAlertas({
      db,
      env: { SETOPS_MANTENIMIENTO_FILTRO_H: "no", SETOPS_MANTENIMIENTO_LIMPIEZA_DIAS: "no", SETOPS_MANTENIMIENTO_CALIBRACION_DIAS: "no" },
      canales: [],
      ahora: () => reloj.t,
    });
    otro.evaluar([entrada()]);
    expect(activas()).toEqual([]);
  });

  it("la acción rechaza un tipo que no existe o una estación que no está", async () => {
    const { marcarMantenimiento, guardarDeposito } = await import("../src/app/estaciones/[id]/acciones-mantenimiento");
    const datos = new FormData();
    datos.set("estacion_id", String(caja));
    datos.set("tipo", "aceite");
    expect(await marcarMantenimiento(null, datos)).toMatchObject({ ok: false, mensaje: "Ese mantenimiento no existe." });
    datos.set("estacion_id", "999");
    datos.set("tipo", "filtro");
    expect(await marcarMantenimiento(null, datos)).toMatchObject({ ok: false });
    const deposito = new FormData();
    deposito.set("estacion_id", String(caja));
    deposito.set("deposito_horas", "36");
    expect(await guardarDeposito(null, deposito)).toMatchObject({ ok: true });
    expect(db.prepare("SELECT deposito_horas FROM estaciones WHERE id = ?").get(caja)).toEqual({ deposito_horas: 36 });
    deposito.set("deposito_horas", "-1");
    expect(await guardarDeposito(null, deposito)).toMatchObject({ ok: false });
  });
});

describe("con la estación", () => {
  it("los mantenimientos se borran con la estación", () => {
    registrarMantenimiento(caja, "limpieza", "", { db });
    registrarMantenimiento(caja, "filtro", "", { db });
    expect(db.prepare("SELECT COUNT(*) AS n FROM mantenimientos").get()).toEqual({ n: 2 });
    expect(eliminarEstacion(caja, db)).toBe(true);
    expect(db.prepare("SELECT COUNT(*) AS n FROM mantenimientos").get()).toEqual({ n: 0 });
    // Y apuntar en una estación que ya no existe no deja nada.
    expect(registrarMantenimiento(caja, "limpieza", "", { db })).toBeNull();
    expect(db.prepare("SELECT COUNT(*) AS n FROM mantenimientos").get()).toEqual({ n: 0 });
  });

  it("la sección del panel enseña el uso, lo que falta y lo vencido", async () => {
    const { SeccionMantenimiento, AvisosMantenimiento } = await import("../src/app/componentes/seccion-mantenimiento");
    const ahora = (ALTA + 40 * DIA) * 1000;
    const estado = estadoMantenimiento(caja, { db, ahora });
    const html = renderToStaticMarkup(SeccionMantenimiento({ estacionId: caja, estado, deposito_h: null, zona: "Europe/Madrid" }));
    expect(html).toContain('id="mantenimiento"');
    expect(html).toMatch(/data-tipo="limpieza" data-vencido="true"/);
    expect(html).toMatch(/<strong>Toca ya<\/strong> · 10 días de más/);
    expect(html).toMatch(/>Faltan 140 días</);
    expect(html).toContain(" · aviso a los 180 días");
    expect(html).toContain("Sin recordatorio: define abajo lo que aguanta el depósito.");
    expect(html.match(/>Hecho hoy</g)).toHaveLength(7);
    expect(html).toMatch(/data-tipo="contraste_humedad"/);
    const avisos = renderToStaticMarkup(AvisosMantenimiento({ estado, enlace: "/estaciones/1?vista=profundo#mantenimiento" }));
    expect(avisos).toMatch(/<strong[^>]*>Toca limpiar la caja<\/strong>/);
    expect(avisos).toContain(">Apuntarlo</a>");
    expect(avisos).toContain('href="/estaciones/1?vista=profundo#mantenimiento"');
    expect(AvisosMantenimiento({ estado: estadoMantenimiento(caja, { db, ahora: (ALTA + DIA) * 1000 }), enlace: "" })).toBeNull();
  });
});

describe("tarjetas con barra de progreso", () => {
  /** Un estado de mantenimiento a mano, sin pasar por la base. */
  const estadoDe = (
    tipo: EstadoMantenimiento["tipo"],
    uso: number,
    umbral: number | null,
    unidad: EstadoMantenimiento["unidad"] = "h_ventilador",
  ): EstadoMantenimiento => ({
    tipo,
    nombre: `Mantenimiento ${tipo}`,
    accion: tipo,
    unidad,
    ultimo: { fecha: Date.UTC(2026, 11, 9, 10) / 1000, nota: "", origen: "mantenimiento" },
    desde: Date.UTC(2026, 11, 9, 10) / 1000,
    uso,
    umbral,
    falta: umbral === null ? null : umbral - uso,
    vencido: umbral !== null && uso >= umbral,
  });
  const pintar = async (estado: EstadoMantenimiento[]) => {
    const { SeccionMantenimiento } = await import("../src/app/componentes/seccion-mantenimiento");
    return renderToStaticMarkup(SeccionMantenimiento({ estacionId: caja, estado, deposito_h: null, zona: "Europe/Madrid" }));
  };
  /** El trozo de una tarjeta, por su tipo. */
  const tarjeta = (html: string, tipo: string) => new RegExp(`<li[^>]*data-tipo="${tipo}"[\\s\\S]*?</li>`).exec(html)?.[0] ?? "";

  it("al 4 % (19 de 500 h), la barra dice 4; vencida, 100 y «toca ya»; sin umbral, sin barra", async () => {
    const html = await pintar([estadoDe("filtro", 19, 500), estadoDe("limpieza", 40, 30, "dias"), estadoDe("deposito", 3, null, "h_atomizador")]);
    const filtro = tarjeta(html, "filtro");
    expect(filtro).toMatch(/role="progressbar"[^>]*aria-valuenow="4"/);
    expect(filtro).toMatch(/data-barra-progreso="4"/);
    expect(filtro).toMatch(/data-tono="normal"/);
    // La frase, a lo que la barra no dice: lo que falta, y en secundario el uso, desde cuándo y el aviso.
    expect(filtro).toContain(">Faltan 481 h</p>");
    expect(filtro).toMatch(/<span data-uso="true">19 h de ventilador<\/span> desde el <time[^>]*>9 dic 2026<\/time> · aviso a las 500 h/);
    const limpieza = tarjeta(html, "limpieza");
    expect(limpieza).toMatch(/role="progressbar"[^>]*aria-valuenow="100"/);
    expect(limpieza).toMatch(/aria-valuetext="100 %, toca ya"/);
    expect(limpieza).toMatch(/aria-hidden="true">toca ya<\/span>/);
    expect(limpieza).toMatch(/data-tono="aviso"/);
    const deposito = tarjeta(html, "deposito");
    expect(deposito).not.toContain("progressbar");
    expect(deposito).toContain("Sin recordatorio: define abajo lo que aguanta el depósito.");
  });

  it("desde el 80 % sale «pronto», en el tono del aviso", async () => {
    const html = await pintar([estadoDe("filtro", 420, 500)]);
    expect(html).toMatch(/aria-valuenow="84"/);
    expect(html).toMatch(/aria-valuetext="84 %, pronto"/);
    expect(html).toMatch(/>84 % · pronto<\/span>/);
    expect(html).toMatch(/data-tono="aviso"/);
  });

  it("las vencidas van primero; después, de más a menos avanzadas, y lo que no tiene umbral al final", async () => {
    const html = await pintar([
      estadoDe("deposito", 3, null, "h_atomizador"),
      estadoDe("filtro", 19, 500),
      estadoDe("discos", 2_700, 3_000, "h_atomizador"),
      estadoDe("calibracion_co2", 200, 180, "dias"),
      estadoDe("limpieza", 40, 30, "dias"),
    ]);
    const orden = [...html.matchAll(/<li[^>]*data-tipo="([^"]+)"/g)].map((m) => m[1]);
    expect(orden).toEqual(["calibracion_co2", "limpieza", "discos", "filtro", "deposito"]);
  });
});
