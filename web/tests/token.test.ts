// Token opcional de las escrituras (docs/api.md, «Autenticación»): el simulador lo pide
// como el firmware, el cliente lo manda solo al escribir, el panel lo guarda y avisa con
// claridad cuando falta o no vale, y no aparece en ningún GET, evento ni registro.

import type { DatabaseSync } from "node:sqlite";
import { DatabaseSync as BaseDeDatos } from "node:sqlite";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ClienteEstacion, ErrorEstacion } from "@/lib/api-estacion/cliente";
import { CONSIGNAS_DE_FABRICA, sinRafagas } from "@/lib/api-estacion/consignas";
import { mensajeErrorCalibracion, valoresAjustesDesde } from "@/lib/ajustes-formulario";
import { valoresDesde } from "@/lib/consignas-formulario";
import { abrirBaseDeDatos } from "@/lib/db";
import { MIGRACIONES, aplicarMigraciones } from "@/lib/db/migraciones";
import {
  actualizarIdentidad,
  buscarEstacion,
  clienteDe,
  guardarEstacion,
  guardarToken,
  listarEstaciones,
  pideToken,
  tokenDe,
  type Estacion,
} from "@/lib/estaciones";
import { Recolector } from "@/lib/recolector";
import { SCD40_ESTABLE_TRAS_S, arrancarSimulador, type SimuladorEnMarcha } from "../simulador/estacion-simulada";

// Las acciones usan la conexión compartida: en los tests, la base de cada test.
const compartida = vi.hoisted(() => ({ db: null as DatabaseSync | null }));
vi.mock("@/lib/db", async (original) => ({
  ...(await original<typeof import("@/lib/db")>()),
  db: () => compartida.db!,
}));
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));

const acciones = () => import("@/app/estaciones/[id]/acciones");

const TOKEN = "clave-secreta-123";
const OTRO = "otra-clave-distinta";

let sim: SimuladorEnMarcha;
let db: DatabaseSync;
/** Hay simulador y base que cerrar al terminar el test. */
let enMarcha = false;
let estacion: Estacion;
/** Escrituras que llegan a la estación simulada, con su cabecera Authorization. */
let escrituras: { peticion: string; autorizacion: string | undefined }[];
/** Cabecera Authorization de cada GET que llega. */
let lecturas: (string | undefined)[];
/** Todo lo que la web escribe en la consola durante el test. */
let consola: string[];

async function arrancar(tokenEnEscrituras: boolean) {
  sim = await arrancarSimulador({
    nombre: "caja1",
    host: "127.0.0.1",
    reloj: false,
    aleatorio: () => 0.5,
    claveOta: TOKEN,
    tokenEnEscrituras,
  });
  db = abrirBaseDeDatos(":memory:");
  enMarcha = true;
  compartida.db = db;
  estacion = guardarEstacion(sim.estacion.info(), `127.0.0.1:${sim.puerto}`, "manual", db).estacion;
  escrituras = [];
  lecturas = [];
  sim.servidor.on("request", (req) => {
    if (req.method === "GET") lecturas.push(req.headers.authorization);
    else escrituras.push({ peticion: `${req.method} ${req.url}`, autorizacion: req.headers.authorization });
  });
}

beforeEach(() => {
  consola = [];
  for (const metodo of ["log", "info", "warn", "error"] as const) {
    vi.spyOn(console, metodo).mockImplementation((...args: unknown[]) => {
      consola.push(args.map(String).join(" "));
    });
  }
});
afterEach(async () => {
  vi.restoreAllMocks();
  if (enMarcha) {
    await sim.parar();
    db.close();
    enMarcha = false;
  }
  compartida.db = null;
});

function cliente(token?: string | null) {
  return new ClienteEstacion(`127.0.0.1:${sim.puerto}`, { timeoutMs: 2000, token });
}

function formularioConsignas(cambios: Record<string, string>): FormData {
  const datos = new FormData();
  datos.set("estacion_id", String(estacion.id));
  datos.set("original", JSON.stringify(CONSIGNAS_DE_FABRICA));
  for (const [ruta, valor] of Object.entries(valoresDesde(CONSIGNAS_DE_FABRICA))) datos.set(ruta, valor);
  for (const [ruta, valor] of Object.entries(cambios)) datos.set(ruta, valor);
  return datos;
}

function formularioToken(token: string | null): FormData {
  const datos = new FormData();
  datos.set("estacion_id", String(estacion.id));
  if (token === null) datos.set("quitar", "1");
  else datos.set("token", token);
  return datos;
}

/** Todo lo que hay en la base salvo la columna del token, como texto. */
function baseSinLaColumnaDelToken(): string {
  const tablas = (db.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all() as { name: string }[]).map(
    (t) => t.name,
  );
  return JSON.stringify(
    tablas.map((t) =>
      (db.prepare(`SELECT * FROM "${t}"`).all() as Record<string, unknown>[]).map((fila) =>
        t === "estaciones" ? { ...fila, token: undefined } : fila,
      ),
    ),
  );
}

describe("simulador con token y cliente", () => {
  beforeEach(() => arrancar(true));

  it("anuncia auth token y los GET siguen abiertos, sin enseñarlo", async () => {
    const c = cliente();
    const info = await c.info();
    expect(info.auth).toBe("token");
    const cuerpos = [info, await c.estado(), await c.consignas(), await c.ajustes()];
    expect(JSON.stringify(cuerpos)).not.toContain(TOKEN);
    // Tampoco en crudo, con los campos que el cliente no conoce.
    for (const ruta of ["/api/info", "/api/estado", "/api/consignas", "/api/ajustes"]) {
      const r = await fetch(`http://127.0.0.1:${sim.puerto}${ruta}`);
      expect(r.status).toBe(200);
      expect(await r.text()).not.toContain(TOKEN);
    }
  });

  it("sin token, las tres escrituras dan 401 con WWW-Authenticate y no cambian nada", async () => {
    const base = `http://127.0.0.1:${sim.puerto}`;
    const json = { "Content-Type": "application/json" };
    const peticiones: [string, string, string][] = [
      ["PUT", "/api/consignas", '{"humedad":{"objetivo_pct":85}}'],
      ["PUT", "/api/ajustes", '{"altitud_m":650}'],
      ["POST", "/api/calibracion/co2", '{"referencia_ppm":420}'],
    ];
    for (const [method, ruta, body] of peticiones) {
      for (const autorizacion of [undefined, `Bearer ${OTRO}`, `Basic ${TOKEN}`, TOKEN]) {
        const r = await fetch(base + ruta, {
          method,
          body,
          headers: autorizacion ? { ...json, Authorization: autorizacion } : json,
        });
        expect(r.status).toBe(401);
        expect(r.headers.get("www-authenticate")).toBe("Bearer");
        const cuerpo = await r.text();
        expect(JSON.parse(cuerpo).error.codigo).toBe("no_autorizado");
        expect(cuerpo).not.toContain(TOKEN);
      }
    }
    expect(sim.estacion.consignas).toEqual(sinRafagas(CONSIGNAS_DE_FABRICA));
    expect(sim.estacion.ajustes.altitud_m).toBe(0);
  });

  it("el cliente sin token falla con no_autorizado y un mensaje que dice qué hacer", async () => {
    const error = (await cliente()
      .cambiarConsignas({ humedad: { objetivo_pct: 85 } })
      .catch((e: unknown) => e)) as ErrorEstacion;
    expect(error).toBeInstanceOf(ErrorEstacion);
    expect(error.codigo).toBe("no_autorizado");
    expect(error.estadoHttp).toBe(401);
    expect(error.message).toMatch(/pide un token/);
    expect(error.message).toMatch(/no tiene ninguno guardado/);
    expect(sim.estacion.consignas.humedad.objetivo_pct).toBe(90);
  });

  it("el cliente con un token que no vale lo dice, sin repetir el token", async () => {
    const error = (await cliente(OTRO)
      .cambiarAjustes({ altitud_m: 650 })
      .catch((e: unknown) => e)) as ErrorEstacion;
    expect(error.codigo).toBe("no_autorizado");
    expect(error.message).toMatch(/ha rechazado el token guardado/);
    expect(error.message).not.toContain(OTRO);
    expect(sim.estacion.ajustes.altitud_m).toBe(0);
  });

  it("el cliente con el token correcto escribe, y solo lo manda en las escrituras", async () => {
    const c = cliente(TOKEN);
    await c.info();
    await c.estado();
    await c.consignas();
    await c.ajustes();
    expect((await c.cambiarConsignas({ humedad: { objetivo_pct: 85 } })).humedad.objetivo_pct).toBe(85);
    expect((await c.cambiarAjustes({ altitud_m: 650 })).altitud_m).toBe(650);
    sim.estacion.paso(SCD40_ESTABLE_TRAS_S);
    expect((await c.calibrarCo2(420)).referencia_ppm).toBe(420);

    expect(lecturas).toHaveLength(4);
    expect(lecturas.every((a) => a === undefined)).toBe(true);
    expect(escrituras).toEqual([
      { peticion: "PUT /api/consignas", autorizacion: `Bearer ${TOKEN}` },
      { peticion: "PUT /api/ajustes", autorizacion: `Bearer ${TOKEN}` },
      { peticion: "POST /api/calibracion/co2", autorizacion: `Bearer ${TOKEN}` },
    ]);
  });

  it("un método equivocado o una ruta que no existe no piden token", async () => {
    const base = `http://127.0.0.1:${sim.puerto}`;
    expect((await fetch(`${base}/api/consignas`, { method: "DELETE" })).status).toBe(405);
    expect((await fetch(`${base}/api/nada`, { method: "PUT" })).status).toBe(404);
  });
});

describe("simulador sin token: todo como antes", () => {
  beforeEach(() => arrancar(false));

  it("anuncia auth ninguna y acepta las escrituras con o sin cabecera", async () => {
    expect((await cliente().info()).auth).toBe("ninguna");
    expect(pideToken(estacion)).toBe(false);
    expect((await cliente().cambiarConsignas({ humedad: { objetivo_pct: 85 } })).humedad.objetivo_pct).toBe(85);
    expect((await cliente(OTRO).cambiarAjustes({ altitud_m: 650 })).altitud_m).toBe(650);
    // Sin token guardado, la web no manda la cabecera.
    expect(escrituras[0].autorizacion).toBeUndefined();
  });

  it("una contraseña de actualización sin la casilla de la API no protege las escrituras", async () => {
    expect(sim.estacion.claveOta).toBe(TOKEN);
    expect(sim.estacion.token()).toBeNull();
    sim.estacion.tokenEnEscrituras = true;
    expect(sim.estacion.token()).toBe(TOKEN);
    // Y la casilla sin contraseña tampoco: no hay qué pedir.
    sim.estacion.claveOta = null;
    expect(sim.estacion.token()).toBeNull();
    expect(sim.estacion.info().auth).toBe("ninguna");
  });
});

describe("panel de una estación que pide token", () => {
  beforeEach(() => arrancar(true));

  it("la estación queda marcada: pide token y la web no tiene ninguno", () => {
    expect(estacion.auth).toBe("token");
    expect(pideToken(estacion)).toBe(true);
    expect(estacion.tiene_token).toBe(false);
    expect(tokenDe(estacion.id, db)).toBeNull();
  });

  it("sin token guardado, cambiar las consignas falla con un mensaje claro y no cambia nada", async () => {
    const { cambiarConsignas } = await acciones();
    const r = await cambiarConsignas(null, formularioConsignas({ "humedad.objetivo_pct": "85" }));
    expect(r.ok).toBe(false);
    expect(r.mensaje).toMatch(/No se han podido cambiar las consignas/);
    expect(r.mensaje).toMatch(/pide un token/);
    expect(r.mensaje).toMatch(/«Token de la estación»/);
    expect(r.mensaje).toMatch(/sigue con las que tenía/);
    expect(sim.estacion.consignas).toEqual(sinRafagas(CONSIGNAS_DE_FABRICA));
    expect(escrituras).toEqual([{ peticion: "PUT /api/consignas", autorizacion: undefined }]);
  });

  it("con el token guardado, cambiar las consignas funciona", async () => {
    const { cambiarConsignas, guardarTokenEstacion } = await acciones();
    const guardado = await guardarTokenEstacion(null, formularioToken(TOKEN));
    expect(guardado).toMatchObject({ ok: true });
    expect(guardado.mensaje).toMatch(/lo acepta/);
    expect(tokenDe(estacion.id, db)).toBe(TOKEN);
    expect(buscarEstacion(estacion.id, db)!.tiene_token).toBe(true);
    // La comprobación es un cambio vacío: la estación sigue con lo que tenía.
    expect(sim.estacion.consignas).toEqual(sinRafagas(CONSIGNAS_DE_FABRICA));

    const r = await cambiarConsignas(null, formularioConsignas({ "humedad.objetivo_pct": "85" }));
    expect(r.ok).toBe(true);
    expect(r.mensaje).toMatch(/Consignas guardadas/);
    expect(sim.estacion.consignas.humedad.objetivo_pct).toBe(85);
    expect(escrituras.at(-1)).toEqual({ peticion: "PUT /api/consignas", autorizacion: `Bearer ${TOKEN}` });
  });

  it("los ajustes y la calibración piden lo mismo y funcionan con el token", async () => {
    const { cambiarAjustes, calibrarCo2, guardarTokenEstacion } = await acciones();
    const original = sim.estacion.ajustes;
    const ajustes = () => {
      const datos = new FormData();
      datos.set("estacion_id", String(estacion.id));
      datos.set("original", JSON.stringify(original));
      const v = valoresAjustesDesde(original);
      if (v.calentador_instalado) datos.set("calentador_instalado", "on");
      datos.set("altitud_m", "650");
      if (v.co2_autocalibracion) datos.set("co2_autocalibracion", "on");
      return datos;
    };
    const calibracion = () => {
      const datos = new FormData();
      datos.set("estacion_id", String(estacion.id));
      datos.set("referencia_ppm", "420");
      datos.set("confirmar", "on");
      return datos;
    };
    sim.estacion.paso(SCD40_ESTABLE_TRAS_S);

    const sinAjustes = await cambiarAjustes(null, ajustes());
    expect(sinAjustes.ok).toBe(false);
    expect(sinAjustes.mensaje).toMatch(/pide un token/);
    const sinCalibrar = await calibrarCo2(null, calibracion());
    expect(sinCalibrar).toMatchObject({ ok: false, codigo: "no_autorizado" });
    expect(sinCalibrar.mensaje).toMatch(/No se ha calibrado nada/);
    expect(sinCalibrar.mensaje).toMatch(/pide un token/);
    expect(sim.estacion.ajustes.altitud_m).toBe(0);

    await guardarTokenEstacion(null, formularioToken(TOKEN));
    expect((await cambiarAjustes(null, ajustes())).ok).toBe(true);
    expect(sim.estacion.ajustes.altitud_m).toBe(650);
    expect((await calibrarCo2(null, calibracion())).ok).toBe(true);
  });

  it("un token que la estación no acepta no se guarda", async () => {
    const { guardarTokenEstacion } = await acciones();
    const r = await guardarTokenEstacion(null, formularioToken(OTRO));
    expect(r.ok).toBe(false);
    expect(r.mensaje).toMatch(/no acepta ese token/);
    expect(r.mensaje).not.toContain(OTRO);
    expect(tokenDe(estacion.id, db)).toBeNull();

    // Uno con forma imposible ni se le pregunta.
    const antes = escrituras.length;
    for (const malo of ["", "corto", "con espacios dentro", "contraseña-con-eñe"]) {
      expect((await guardarTokenEstacion(null, formularioToken(malo))).ok).toBe(false);
    }
    expect(escrituras).toHaveLength(antes);
    expect(tokenDe(estacion.id, db)).toBeNull();
  });

  it("si la estación cambia de contraseña, el token guardado deja de valer y se dice", async () => {
    const { cambiarConsignas, guardarTokenEstacion } = await acciones();
    await guardarTokenEstacion(null, formularioToken(TOKEN));
    sim.estacion.claveOta = OTRO;
    const r = await cambiarConsignas(null, formularioConsignas({ "humedad.objetivo_pct": "85" }));
    expect(r.ok).toBe(false);
    expect(r.mensaje).toMatch(/ha rechazado el token guardado/);
    expect(r.mensaje).not.toContain(TOKEN);
    expect(sim.estacion.consignas.humedad.objetivo_pct).toBe(90);
  });

  it("si la estación no responde, el token se guarda sin comprobar y se avisa", async () => {
    const { guardarTokenEstacion } = await acciones();
    await sim.parar();
    const r = await guardarTokenEstacion(null, formularioToken(TOKEN));
    expect(r.ok).toBe(true);
    expect(r.mensaje).toMatch(/no se ha podido comprobar/);
    expect(tokenDe(estacion.id, db)).toBe(TOKEN);
  });

  it("quitar el token lo borra de la base", async () => {
    const { guardarTokenEstacion } = await acciones();
    await guardarTokenEstacion(null, formularioToken(TOKEN));
    const r = await guardarTokenEstacion(null, formularioToken(null));
    expect(r.ok).toBe(true);
    expect(tokenDe(estacion.id, db)).toBeNull();
    expect(buscarEstacion(estacion.id, db)!.tiene_token).toBe(false);
  });

  it("el token no sale de su columna: ni en la estación que ven las páginas, ni en eventos, ni en la consola", async () => {
    const { cambiarConsignas, cambiarAjustes, guardarTokenEstacion } = await acciones();
    const resultados: unknown[] = [];
    resultados.push(await guardarTokenEstacion(null, formularioToken(OTRO)));
    resultados.push(await guardarTokenEstacion(null, formularioToken(TOKEN)));
    resultados.push(await cambiarConsignas(null, formularioConsignas({ "humedad.objetivo_pct": "85" })));
    // Un rechazo de la estación con el token puesto, y un token que deja de valer.
    resultados.push(await cambiarConsignas(null, formularioConsignas({ "tiempos_maximos.calentador_s": "99999" })));
    sim.estacion.claveOta = OTRO;
    resultados.push(await cambiarConsignas(null, formularioConsignas({ "humedad.objetivo_pct": "80" })));
    const datos = new FormData();
    datos.set("estacion_id", String(estacion.id));
    datos.set("original", JSON.stringify(sim.estacion.ajustes));
    datos.set("altitud_m", "700");
    resultados.push(await cambiarAjustes(null, datos));
    sim.estacion.claveOta = TOKEN;

    // El recolector sondea y refresca la identidad con el token guardado.
    const recolector = new Recolector({ db, cliente: { timeoutMs: 1000 } });
    await recolector.sondearEstacion(buscarEstacion(estacion.id, db)!);

    expect(tokenDe(estacion.id, db)).toBe(TOKEN);
    expect(JSON.stringify(resultados)).not.toContain(TOKEN);
    expect(JSON.stringify(resultados)).not.toContain(OTRO);
    expect(JSON.stringify(listarEstaciones(db))).not.toContain(TOKEN);
    expect(JSON.stringify(buscarEstacion(estacion.id, db))).not.toContain(TOKEN);
    expect(baseSinLaColumnaDelToken()).not.toContain(TOKEN);
    expect(consola.join("\n")).not.toContain(TOKEN);
    expect(consola.join("\n")).not.toContain(OTRO);
    // Los sondeos no lo han mandado.
    expect(lecturas.every((a) => a === undefined)).toBe(true);
  });

  it("clienteDe lleva el token guardado y refrescar la identidad no lo pisa", async () => {
    guardarToken(estacion.id, TOKEN, db);
    actualizarIdentidad(estacion.id, { ...sim.estacion.info(), nombre: "renombrada" }, db);
    guardarEstacion(sim.estacion.info(), `127.0.0.1:${sim.puerto}`, "mdns", db);
    expect(tokenDe(estacion.id, db)).toBe(TOKEN);
    const nuevas = await clienteDe(estacion, {}, db).cambiarConsignas({ co2: { maximo_ppm: 1000 } });
    expect(nuevas.co2.maximo_ppm).toBe(1000);
  });

  it("si la estación deja de pedir token, la web se entera al refrescar su info", () => {
    sim.estacion.tokenEnEscrituras = false;
    const alDia = actualizarIdentidad(estacion.id, sim.estacion.info(), db)!;
    expect(alDia.auth).toBe("ninguna");
    expect(pideToken(alDia)).toBe(false);
  });
});

describe("mensajes y migración", () => {
  it("la calibración sin token dice que no se ha calibrado nada", () => {
    expect(mensajeErrorCalibracion("no_autorizado", "la estación pide un token")).toBe(
      "No se ha calibrado nada: la estación pide un token.",
    );
  });

  it("la migración se aplica sobre una base anterior: estaciones sin auth leído y sin token", () => {
    const vieja = new BaseDeDatos(":memory:");
    aplicarMigraciones(vieja, MIGRACIONES.filter((m) => m.id < 9));
    vieja
      .prepare("INSERT INTO estaciones (mac, nombre, direccion, origen, version_api) VALUES (?, ?, ?, ?, ?)")
      .run("24:6F:28:A1:B2:C3", "caja1", "192.168.1.40", "manual", 1);
    expect(aplicarMigraciones(vieja)).toEqual(MIGRACIONES.filter((m) => m.id >= 9).map((m) => m.id));
    const [fila] = listarEstaciones(vieja);
    expect(fila).toMatchObject({ nombre: "caja1", auth: null, tiene_token: false });
    expect(pideToken(fila)).toBe(false);
    expect("token" in fila).toBe(false);
    vieja.close();
  });
});
