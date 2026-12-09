// Prueba de salidas (docs/api.md, «/api/prueba»): el simulador la implementa como el
// firmware, el cliente la pide con la contraseña de actualización, el panel la ofrece solo
// con la capacidad, cada prueba deja un evento y la contraseña no se guarda en ningún sitio.

import type { DatabaseSync } from "node:sqlite";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SeccionPrueba } from "@/app/componentes/seccion-prueba";
import { TarjetaEstado } from "@/app/componentes/tarjeta-estado";
import { ClienteEstacion, comprobarEstado } from "@/lib/api-estacion/cliente";
import {
  PRUEBAS_DEL_PANEL,
  PRUEBA_ESPERA_S,
  duracionTotal_s,
  nivelDe,
  pruebaMaxima_s,
  validarPrueba,
} from "@/lib/api-estacion/prueba";
import { CAPACIDADES, IDS_ACTUADOR, type Prueba } from "@/lib/api-estacion/tipos";
import { abrirBaseDeDatos } from "@/lib/db";
import { buscarEstacion, claveOtaDe, guardarEstacion, guardarToken, type Estacion } from "@/lib/estaciones";
import { listarEventos, type Evento } from "@/lib/eventos";
import { EstacionSimulada, arrancarSimulador, type SimuladorEnMarcha } from "../simulador/estacion-simulada";

// Las acciones usan la conexión compartida: en los tests, la base de cada test.
const compartida = vi.hoisted(() => ({ db: null as DatabaseSync | null }));
vi.mock("@/lib/db", async (original) => ({
  ...(await original<typeof import("@/lib/db")>()),
  db: () => compartida.db!,
}));
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));

const acciones = () => import("@/app/estaciones/[id]/acciones");
const CLAVE = "clave-de-la-caja-1";
const SIN_PRUEBA: Prueba = { activa: false, actuador: null, restante_s: 0 };

function encendidos(e: EstacionSimulada): string[] {
  return IDS_ACTUADOR.filter((id) => e.actuadores[id].encendido);
}

/** Deja la caja por encima de sus consignas: el control no quiere encender nada. */
function reposar(e: EstacionSimulada): void {
  e.humedad_pct = 99;
  e.temperatura_c = 26;
  e.co2_ppm = 500;
  e.paso(1);
  expect(encendidos(e)).toEqual([]);
}

/** Una caja pasada la renovación del arranque y con todo apagado. */
function cajaEnReposo(opciones: { conCalentador?: boolean } = {}): EstacionSimulada {
  const e = new EstacionSimulada({ nombre: "x", aleatorio: () => 0.5, claveOta: CLAVE, ...opciones });
  for (let i = 0; i < 120; i++) e.paso(1);
  reposar(e);
  return e;
}

describe("validación de la prueba", () => {
  it("acepta de 1 a 10 s para el ventilador y de 1 a 5 s para lo que calienta o moja", () => {
    expect(validarPrueba({ actuador: "ventilador", duracion_s: 10 })).toEqual({
      ok: true,
      actuador: "ventilador",
      duracion_s: 10,
      repeticiones: 1,
    });
    expect(validarPrueba({ actuador: "ventilador", duracion_s: 1 }).ok).toBe(true);
    expect(validarPrueba({ actuador: "ventilador", duracion_s: 11 })).toEqual({
      ok: false,
      detalles: [{ campo: "duracion_s", motivo: "debe estar entre 1 y 10" }],
    });
    for (const actuador of ["atomizador_a", "atomizador_b", "calentador"] as const) {
      expect(pruebaMaxima_s(actuador)).toBe(5);
      expect(validarPrueba({ actuador, duracion_s: 5 }).ok).toBe(true);
      expect(validarPrueba({ actuador, duracion_s: 6 })).toEqual({
        ok: false,
        detalles: [{ campo: "duracion_s", motivo: "debe estar entre 1 y 5" }],
      });
      expect(validarPrueba({ actuador, duracion_s: 0 }).ok).toBe(false);
    }
  });

  it("las repeticiones suman y no pasan de tres", () => {
    expect(validarPrueba({ actuador: "calentador", duracion_s: 1, repeticiones: 3 }).ok).toBe(true);
    expect(validarPrueba({ actuador: "calentador", duracion_s: 2, repeticiones: 3 })).toEqual({
      ok: false,
      detalles: [{ campo: "repeticiones", motivo: "duracion_s por repeticiones no puede pasar de 5" }],
    });
    expect(validarPrueba({ actuador: "ventilador", duracion_s: 3, repeticiones: 3 }).ok).toBe(true);
    expect(validarPrueba({ actuador: "ventilador", duracion_s: 1, repeticiones: 4 }).ok).toBe(false);
    expect(validarPrueba({ actuador: "ventilador", duracion_s: 1, repeticiones: 0 }).ok).toBe(false);
    expect(duracionTotal_s(1, 3)).toBe(5);
    expect(duracionTotal_s(5, 1)).toBe(5);
  });

  it("rechaza lo que falta, lo que no es del tipo y los campos de más", () => {
    expect(validarPrueba({})).toEqual({
      ok: false,
      detalles: [
        { campo: "actuador", motivo: "falta" },
        { campo: "duracion_s", motivo: "falta" },
      ],
    });
    expect(validarPrueba({ actuador: "luz", duracion_s: 5 }).ok).toBe(false);
    expect(validarPrueba({ actuador: "ventilador", duracion_s: 2.5 }).ok).toBe(false);
    expect(validarPrueba({ actuador: "ventilador", duracion_s: "5" }).ok).toBe(false);
    expect(validarPrueba({ actuador: "ventilador", duracion_s: 5, potencia: 100 })).toEqual({
      ok: false,
      detalles: [{ campo: "potencia", motivo: "campo desconocido" }],
    });
    expect(validarPrueba(["ventilador"]).ok).toBe(false);
  });

  it("las dos pruebas del panel valen para todas las salidas", () => {
    for (const actuador of IDS_ACTUADOR) {
      for (const p of Object.values(PRUEBAS_DEL_PANEL)) {
        expect(validarPrueba({ actuador, duracion_s: p.duracion_s, repeticiones: p.repeticiones }).ok).toBe(true);
      }
    }
    expect(PRUEBAS_DEL_PANEL.encender).toMatchObject({ duracion_s: 5, repeticiones: 1 });
    expect(PRUEBAS_DEL_PANEL.parpadear).toMatchObject({ duracion_s: 1, repeticiones: 3 });
  });

  it("el nivel del pin sale de la polaridad", () => {
    expect(nivelDe({ activo_bajo: false }, true)).toBe("alto");
    expect(nivelDe({ activo_bajo: false }, false)).toBe("bajo");
    expect(nivelDe({ activo_bajo: true }, true)).toBe("bajo");
    expect(nivelDe({ activo_bajo: true }, false)).toBe("alto");
  });
});

describe("simulador: prueba de una salida", () => {
  it("enciende solo esa salida con el motivo prueba y la apaga sola", () => {
    const e = cajaEnReposo();
    expect(e.estado().prueba).toEqual(SIN_PRUEBA);
    expect(e.probar("calentador", 5)).toEqual({ activa: true, actuador: "calentador", restante_s: 5 });
    expect(encendidos(e)).toEqual(["calentador"]);
    expect(e.estado().actuadores.calentador).toMatchObject({ encendido: true, motivo: "prueba" });
    for (let s = 1; s < 5; s++) {
      e.paso(1);
      expect(encendidos(e)).toEqual(["calentador"]);
      expect(e.estado().prueba).toEqual({ activa: true, actuador: "calentador", restante_s: 5 - s });
    }
    e.paso(1);
    expect(encendidos(e)).toEqual([]);
    expect(e.estado().prueba).toEqual(SIN_PRUEBA);
    expect(e.estado().actuadores.calentador.motivo).toBe("en_consigna");
  });

  it("no mira los sensores: enciende con los dos caídos", () => {
    const e = cajaEnReposo();
    e.fallar("sht45", true);
    e.fallar("scd40", true);
    e.paso(1);
    expect(e.estado().actuadores.atomizador_a.motivo).toBe("fallo_sensor");
    expect(e.probar("atomizador_a", 5)).toMatchObject({ activa: true });
    expect(encendidos(e)).toEqual(["atomizador_a"]);
    for (let s = 0; s < 5; s++) e.paso(1);
    expect(e.estado().actuadores.atomizador_a).toMatchObject({ encendido: false, motivo: "fallo_sensor" });
  });

  it("con repeticiones parpadea: 1 s encendido y 1 s apagado, tres veces", () => {
    const e = cajaEnReposo();
    expect(e.probar("ventilador", 1, 3)).toEqual({ activa: true, actuador: "ventilador", restante_s: 5 });
    const visto = [e.actuadores.ventilador.encendido];
    for (let s = 0; s < 5; s++) {
      e.paso(1);
      visto.push(e.actuadores.ventilador.encendido);
    }
    expect(visto).toEqual([true, false, true, false, true, false]);
    expect(e.estado().prueba).toEqual(SIN_PRUEBA);
  });

  it("una sola a la vez, y 60 s de espera para repetir la misma salida", () => {
    const e = cajaEnReposo();
    e.probar("ventilador", 10);
    e.paso(3);
    expect(e.probar("ventilador", 5)).toMatchObject({ ok: false, codigo: "prueba_en_curso" });
    expect(e.probar("calentador", 5)).toMatchObject({ ok: false, codigo: "prueba_en_curso" });
    expect(e.prueba()).toEqual({ activa: true, actuador: "ventilador", restante_s: 7 });
    e.paso(7);
    // Otra salida puede ya; la misma tiene que esperar.
    expect(e.probar("ventilador", 5)).toEqual({
      ok: false,
      codigo: "espera",
      mensaje: `Hay que esperar entre dos pruebas del mismo actuador; faltan ${PRUEBA_ESPERA_S} s`,
    });
    expect(e.probar("calentador", 1)).toMatchObject({ activa: true });
    for (let s = 0; s < PRUEBA_ESPERA_S - 1; s++) e.paso(1);
    expect(e.probar("ventilador", 5)).toMatchObject({ ok: false, codigo: "espera" });
    e.paso(1);
    expect(e.probar("ventilador", 5)).toMatchObject({ activa: true, actuador: "ventilador" });
  });

  it("no se admite bloqueado por tiempo máximo, no instalado ni en pausa", () => {
    const e = cajaEnReposo({ conCalentador: false });
    expect(e.probar("calentador", 5)).toMatchObject({ ok: false, codigo: "no_instalado" });

    // Atomizadores hasta su tiempo máximo: quedan en pausa de seguridad.
    e.humedad_pct = 60;
    e.sinAgua = true;
    for (let s = 0; s < e.consignas.tiempos_maximos.atomizadores_s + 2; s++) e.paso(1);
    expect(e.estado().actuadores.atomizador_a.motivo).toBe("tiempo_maximo");
    const bloqueado = e.probar("atomizador_a", 5);
    expect(bloqueado).toMatchObject({ ok: false, codigo: "bloqueado" });
    expect((bloqueado as { mensaje: string }).mensaje).toMatch(/faltan \d+ s/);
    expect(e.actuadores.atomizador_a.encendido).toBe(false);

    e.pausar(600);
    expect(e.probar("ventilador", 5)).toMatchObject({ ok: false, codigo: "en_pausa" });
    expect(encendidos(e)).toEqual([]);
    expect(e.prueba()).toEqual(SIN_PRUEBA);
  });

  it("pausar la caja corta la prueba en curso", () => {
    const e = cajaEnReposo();
    e.probar("calentador", 5);
    e.paso(1);
    e.pausar(60);
    expect(encendidos(e)).toEqual([]);
    expect(e.estado().prueba).toEqual(SIN_PRUEBA);
    expect(e.estado().actuadores.calentador.motivo).toBe("pausa");
  });

  it("el estado lleva el pin, la polaridad y el nivel de cada salida", () => {
    const e = cajaEnReposo();
    e.activoBajo = { ventilador: true, calentador: true };
    expect(e.estado().actuadores.ventilador.salida).toEqual({ pin: 27, activo_bajo: true, nivel: "alto" });
    expect(e.estado().actuadores.atomizador_a.salida).toEqual({ pin: 25, activo_bajo: false, nivel: "bajo" });
    e.probar("ventilador", 5);
    expect(e.estado().actuadores.ventilador.salida).toEqual({ pin: 27, activo_bajo: true, nivel: "bajo" });
    expect(e.estado().actuadores.calentador.salida).toEqual({ pin: 33, activo_bajo: true, nivel: "alto" });
    for (let s = 0; s < 5; s++) e.paso(1);
    e.probar("atomizador_b", 5);
    expect(e.estado().actuadores.atomizador_b.salida).toEqual({ pin: 26, activo_bajo: false, nivel: "alto" });
  });

  it("anuncia la capacidad, y sin ella no hay ni ruta ni grupos", () => {
    const e = cajaEnReposo();
    expect(e.info().capacidades).toContain(CAPACIDADES.prueba);
    e.conPrueba = false;
    expect(e.info().capacidades).not.toContain(CAPACIDADES.prueba);
    expect(e.estado().prueba).toBeUndefined();
    expect(e.estado().actuadores.ventilador.salida).toBeUndefined();
  });
});

describe("API del simulador y cliente", () => {
  let sim: SimuladorEnMarcha;
  let cliente: ClienteEstacion;
  let url: string;

  beforeEach(async () => {
    sim = await arrancarSimulador({ nombre: "caja1", host: "127.0.0.1", reloj: false, aleatorio: () => 0.5, claveOta: CLAVE });
    reposar(sim.estacion);
    cliente = new ClienteEstacion(`127.0.0.1:${sim.puerto}`);
    url = `http://127.0.0.1:${sim.puerto}/api/prueba`;
  });
  afterEach(() => sim.parar());

  const post = (cuerpo: string, cabeceras: Record<string, string> = {}) =>
    fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${CLAVE}`, ...cabeceras },
      body: cuerpo,
    });
  const codigo = async (r: Response) => ((await r.json()) as { error: { codigo: string } }).error.codigo;

  it("con la contraseña enciende la salida y responde con la prueba", async () => {
    const prueba = await cliente.probarSalida({ actuador: "ventilador", duracion_s: 10 }, CLAVE);
    expect(prueba).toEqual({ activa: true, actuador: "ventilador", restante_s: 10 });
    const estado = await cliente.estado();
    expect(estado.prueba).toEqual(prueba);
    expect(estado.actuadores.ventilador).toMatchObject({
      encendido: true,
      motivo: "prueba",
      salida: { pin: 27, activo_bajo: false, nivel: "alto" },
    });
  });

  it("401 con la contraseña incorrecta o sin ella, antes de mirar el cuerpo", async () => {
    for (const autorizacion of ["Bearer otra-clave-distinta", "Basic abc", ""]) {
      const r = await post('{"actuador":"ventilador","duracion_s":5}', { Authorization: autorizacion });
      expect(r.status).toBe(401);
      expect(r.headers.get("www-authenticate")).toBe("Bearer");
      expect(await codigo(r)).toBe("no_autorizado");
      expect((await post("{no es json", { Authorization: autorizacion })).status).toBe(401);
    }
    await expect(cliente.probarSalida({ actuador: "ventilador", duracion_s: 5 }, "otra-clave-distinta")).rejects.toMatchObject({
      codigo: "no_autorizado",
      estadoHttp: 401,
      message: "la contraseña de actualización no es correcta",
    });
    expect(sim.estacion.prueba().activa).toBe(false);
  });

  it("403 si la estación no tiene contraseña de actualización", async () => {
    sim.estacion.claveOta = null;
    const r = await post('{"actuador":"ventilador","duracion_s":5}');
    expect(r.status).toBe(403);
    expect(await codigo(r)).toBe("prueba_desactivada");
    await expect(cliente.probarSalida({ actuador: "ventilador", duracion_s: 5 }, CLAVE)).rejects.toMatchObject({
      codigo: "prueba_desactivada",
      estadoHttp: 403,
    });
    expect(sim.estacion.prueba().activa).toBe(false);
  });

  it("pide la contraseña aunque las demás escrituras vayan sin token, y no vale el token guardado", async () => {
    // De fábrica: pausar no pide nada; probar, sí.
    expect((await cliente.pausar(60)).activa).toBe(true);
    await cliente.reanudar();
    expect((await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: "{}" })).status).toBe(401);
    // El cliente manda la contraseña que se le pasa, no su token.
    const conOtroToken = new ClienteEstacion(`127.0.0.1:${sim.puerto}`, { token: "un-token-viejo-123" });
    const vistas: (string | undefined)[] = [];
    sim.servidor.on("request", (req) => vistas.push(req.headers.authorization));
    expect((await conOtroToken.probarSalida({ actuador: "calentador", duracion_s: 1 }, CLAVE)).activa).toBe(true);
    expect(vistas).toEqual([`Bearer ${CLAVE}`]);
  });

  it("422 con duraciones fuera de rango o campos que no valen", async () => {
    for (const cuerpo of [
      '{"actuador":"ventilador","duracion_s":11}',
      '{"actuador":"calentador","duracion_s":6}',
      '{"actuador":"atomizador_a","duracion_s":0}',
      '{"actuador":"calentador","duracion_s":2,"repeticiones":3}',
      '{"actuador":"luz","duracion_s":5}',
      '{"duracion_s":5}',
      "{}",
    ]) {
      const r = await post(cuerpo);
      expect(r.status, cuerpo).toBe(422);
      expect(await codigo(r)).toBe("prueba_invalida");
    }
    expect((await post("{no es json")).status).toBe(400);
    expect((await post('{"actuador":"ventilador","duracion_s":5}', { "Content-Type": "text/plain" })).status).toBe(415);
    expect(sim.estacion.prueba().activa).toBe(false);
  });

  it("409 con otra prueba en marcha, antes de 60 s, bloqueado, no instalado o en pausa", async () => {
    await cliente.probarSalida({ actuador: "ventilador", duracion_s: 5 }, CLAVE);
    await expect(cliente.probarSalida({ actuador: "calentador", duracion_s: 5 }, CLAVE)).rejects.toMatchObject({
      codigo: "prueba_en_curso",
      estadoHttp: 409,
    });
    sim.estacion.paso(5);
    await expect(cliente.probarSalida({ actuador: "ventilador", duracion_s: 5 }, CLAVE)).rejects.toMatchObject({
      codigo: "espera",
      estadoHttp: 409,
    });
    sim.estacion.aplicarAjustes({ ...sim.estacion.ajustes, calentador_instalado: false });
    await expect(cliente.probarSalida({ actuador: "calentador", duracion_s: 5 }, CLAVE)).rejects.toMatchObject({
      codigo: "no_instalado",
      estadoHttp: 409,
    });
    sim.estacion.pausar(60);
    await expect(cliente.probarSalida({ actuador: "atomizador_a", duracion_s: 5 }, CLAVE)).rejects.toMatchObject({
      codigo: "en_pausa",
      estadoHttp: 409,
    });
  });

  it.each(["GET", "PUT", "DELETE"])("%s da 405 con Allow", async (metodo) => {
    const r = await fetch(url, { method: metodo });
    expect(r.status).toBe(405);
    expect(r.headers.get("allow")).toBe("POST");
  });

  it("un firmware sin la capacidad responde 404 y su estado se sigue aceptando", async () => {
    sim.estacion.conPrueba = false;
    await expect(cliente.probarSalida({ actuador: "ventilador", duracion_s: 5 }, CLAVE)).rejects.toMatchObject({
      codigo: "no_encontrado",
      estadoHttp: 404,
    });
    const estado = await cliente.estado();
    expect(estado.prueba).toBeUndefined();
    expect(estado.actuadores.ventilador.salida).toBeUndefined();
  });

  it("no envía nada a una estación con una API que la web no entiende", async () => {
    const viejo = new ClienteEstacion(`127.0.0.1:${sim.puerto}`, { versionApi: 99 });
    await expect(viejo.probarSalida({ actuador: "ventilador", duracion_s: 5 }, CLAVE)).rejects.toMatchObject({
      codigo: "api_incompatible",
    });
    expect(sim.estacion.prueba().activa).toBe(false);
  });

  it("un grupo prueba o salida con otra forma es una respuesta inválida", () => {
    const estado = sim.estacion.estado();
    expect(() => comprobarEstado({ ...estado, prueba: { activa: true, actuador: 7, restante_s: 3 } })).toThrow(
      /prueba\.actuador/,
    );
    expect(() => comprobarEstado({ ...estado, prueba: { activa: true, actuador: null } })).toThrow(/prueba\.restante_s/);
    const ventilador = { ...estado.actuadores.ventilador, salida: { pin: 27, activo_bajo: false, nivel: "medio" } };
    expect(() => comprobarEstado({ ...estado, actuadores: { ...estado.actuadores, ventilador } })).toThrow(
      /ventilador\.salida\.nivel/,
    );
  });
});

describe("panel: sección, acción y evento", () => {
  let sim: SimuladorEnMarcha;
  let db: DatabaseSync;
  let estacion: Estacion;
  let peticiones: string[];

  beforeEach(async () => {
    sim = await arrancarSimulador({ nombre: "caja1", host: "127.0.0.1", reloj: false, aleatorio: () => 0.5, claveOta: CLAVE });
    reposar(sim.estacion);
    db = abrirBaseDeDatos(":memory:");
    compartida.db = db;
    estacion = guardarEstacion(sim.estacion.info(), `127.0.0.1:${sim.puerto}`, "manual", db).estacion;
    peticiones = [];
    sim.servidor.on("request", (req) => {
      // La hora la pone el recolector tras sondear (tiene sus tests en hora.test.ts).
      if (req.method !== "GET" && req.url !== "/api/hora") peticiones.push(`${req.method} ${req.url}`);
    });
    // El recolector del proceso guarda estado entre tests: uno nuevo para cada uno.
    delete (globalThis as { __setopsRecolector?: unknown }).__setopsRecolector;
  });
  afterEach(async () => {
    await sim.parar();
    db.close();
    compartida.db = null;
    delete (globalThis as { __setopsRecolector?: unknown }).__setopsRecolector;
  });

  function eventos(): Evento[] {
    return listarEventos(estacion.id, { porPagina: 1000 }, db)
      .eventos.filter((e) => e.tipo === "prueba_salida")
      .sort((a, b) => a.id - b.id);
  }

  function formulario(prueba: string, clave: string | null = CLAVE): FormData {
    const datos = new FormData();
    datos.set("estacion_id", String(estacion.id));
    datos.set("prueba", prueba);
    if (clave !== null) datos.set("clave", clave);
    return datos;
  }

  /** Todo lo que hay escrito en la base de datos, tabla a tabla. */
  function volcado(): string {
    const tablas = db.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all() as { name: string }[];
    return JSON.stringify(tablas.map((t) => [t.name, db.prepare(`SELECT * FROM "${t.name}"`).all()]));
  }

  function seccion(e: Pick<Estacion, "id" | "capacidades" | "version_api"> & Partial<Pick<Estacion, "tiene_clave_ota">>, conexion: "conectada" | "desconectada" = "conectada") {
    return renderToStaticMarkup(createElement(SeccionPrueba, { estacion: e, estado: sim.estacion.estado(), conexion }));
  }

  it("con la caja fuera de servicio se puede probar si el firmware lo admite; si no, los botones se desactivan y se dice por qué", () => {
    sim.estacion.cambiarServicio(true);
    const botones = (html: string) => [...html.matchAll(/<button[^>]*name="prueba"[^>]*>/g)].map((m) => m[0]);
    // El simulador anuncia `prueba_fuera_de_servicio`: botones activos y la nota de que sigue fuera de servicio.
    const admite = seccion({ ...estacion, capacidades: sim.estacion.info().capacidades });
    expect(admite).toContain('data-prueba-fuera="si"');
    expect(botones(admite).length).toBeGreaterThan(0);
    expect(botones(admite).filter((b) => b.includes("disabled"))).toEqual([]);
    // Un firmware anterior: desactivados, con el motivo.
    const viejo = seccion({ ...estacion, capacidades: [CAPACIDADES.prueba, CAPACIDADES.fuera_de_servicio] });
    expect(viejo).toContain('data-prueba-fuera="no"');
    expect(botones(viejo).every((b) => b.includes("disabled"))).toBe(true);
    expect(viejo).toContain("caja fuera de servicio");
  });

  it("con la contraseña guardada en la web no se pide: la prueba se envía con ella; escrita con «recordar», se guarda si vale", async () => {
    const { probarSalida } = await import("@/app/estaciones/[id]/acciones");
    // Sin guardar y sin escribir: no se enciende nada y se pide (una vez).
    const sin = await probarSalida(null, formulario("ventilador:encender", null));
    expect(sin.ok).toBe(false);
    expect(sin.mensaje).toContain("escribe la contraseña");
    expect(seccion(estacion)).toContain('data-clave="pedida"');
    expect(seccion(estacion)).toMatch(/<input id="prueba-clave"[^>]*required/);
    // Una mala con «recordar» no se guarda.
    const mala = formulario("ventilador:encender", "otra-clave-distinta");
    mala.set("recordar", "si");
    expect((await probarSalida(null, mala)).ok).toBe(false);
    expect(claveOtaDe(estacion.id, db)).toBeNull();
    // La buena con «recordar» se guarda…
    const buena = formulario("ventilador:encender");
    buena.set("recordar", "si");
    expect((await probarSalida(null, buena)).ok).toBe(true);
    expect(claveOtaDe(estacion.id, db)).toBe(CLAVE);
    // …y desde entonces basta el botón: otra salida, sin escribir nada.
    sim.estacion.paso(12);
    const sola = await probarSalida(null, formulario("calentador:encender", null));
    expect(sola.ok).toBe(true);
    const conClave = seccion({ ...estacion, tiene_clave_ota: true });
    expect(conClave).toContain('data-clave="guardada"');
    expect(conClave).not.toMatch(/<input id="prueba-clave"[^>]*required/);
    // La contraseña no queda en los eventos.
    expect(JSON.stringify(eventos())).not.toContain(CLAVE);
  });

  it("la sección sale solo con la capacidad, con la advertencia, la contraseña y los dos botones por salida", () => {
    sim.estacion.activoBajo = { ventilador: true };
    const html = seccion(estacion);
    expect(html).toContain("<h2>Probar las salidas</h2>");
    expect(html).toContain("Enciende la salida de verdad y sin mirar los sensores.");
    const clave = /<input id="prueba-clave"[^>]*>/.exec(html)?.[0] ?? "";
    expect(clave).toContain('name="clave"');
    expect(clave).toContain('type="password"');
    expect(clave).toContain('autoComplete="off"');
    expect(clave).not.toContain("value=");
    for (const id of IDS_ACTUADOR) {
      expect(html).toContain(`value="${id}:encender"`);
      expect(html).toContain(`value="${id}:parpadear"`);
    }
    expect(html.match(/>Encender 5 s<\/button>/g)).toHaveLength(4);
    expect(html.match(/>Parpadear 3 veces<\/button>/g)).toHaveLength(4);
    // El pin, la polaridad y el nivel de cada salida, para comparar con el LED del relé.
    const fila = (id: string) => new RegExp(`<tr data-salida="${id}"[^>]*>([\\s\\S]*?)</tr>`).exec(html)?.[1] ?? "";
    expect(fila("ventilador")).toContain('<td data-titulo="Pin">GPIO 27</td><td data-titulo="Se activa a nivel">bajo</td>');
    expect(fila("ventilador")).toContain('data-nivel="alto">alto (3,3 V)</td>');
    // Al probarla, el pin pasa al nivel de «Se activa a nivel»: lo dice una vez el título de la tabla.
    expect(html).toContain("al probarla, pasa a «Se activa a nivel»");
    expect(fila("calentador")).toContain('<td data-titulo="Pin">GPIO 33</td><td data-titulo="Se activa a nivel">alto</td>');
    expect(fila("calentador")).toContain('data-nivel="bajo">bajo (0 V)</td>');
    // Su estado con `EstadoActuador` (forma y palabra) y cómo debe estar el LED del relé.
    expect(fila("calentador")).toMatch(/<td data-titulo="Estado"><span[^>]*data-estado-salida="apagado"[\s\S]*?>○<\/span><span[^>]*data-estado-texto[^>]*>apagado<\/span><span[^>]*>[^<]*<\/span><\/span><small[^>]*>LED del relé o MOSFET apagado</);
    // Cada salida lleva en su fila sus botones de prueba.
    expect(fila("calentador")).toContain('value="calentador:encender" aria-label="Encender 5 s: Calentador"');
    expect(fila("calentador")).toContain('value="calentador:parpadear"');
    // Y qué significa cada resultado.
    expect(html).toContain("el relé no recibe la señal o necesita otra alimentación");
    expect(html).toContain("revisa COM y NO");

    expect(seccion({ ...estacion, capacidades: [CAPACIDADES.consignas, CAPACIDADES.pausa] })).toBe("");
    expect(seccion({ ...estacion, capacidades: null })).toBe("");
  });

  it("la sección no ofrece botones si la estación no responde, y los desactiva en pausa o con la salida bloqueada", () => {
    const desconectada = seccion(estacion, "desconectada");
    expect(desconectada).toContain("La estación no responde");
    expect(desconectada).not.toContain("<button");

    sim.estacion.probar("ventilador", 10);
    const enPrueba = seccion(estacion);
    expect(enPrueba).toContain('data-prueba="activa"');
    expect(enPrueba.match(/En prueba ahora mismo\./g)).toHaveLength(1);
    expect(enPrueba).toMatch(/data-estado-salida="en prueba"[\s\S]*?>◆<\/span><span[^>]*data-estado-texto[^>]*>en prueba/);
    expect(enPrueba).toContain("LED del relé o MOSFET encendido");
    // Una prueba dura segundos y el estado puede ir con retraso: no desactiva nada.
    expect(enPrueba).not.toContain('disabled=""');

    sim.estacion.pausar(600);
    const enPausa = seccion(estacion);
    expect(enPausa.match(/No ahora: caja en pausa\./g)).toHaveLength(4);
    expect(enPausa.match(/<button[^>]*disabled=""/g)).toHaveLength(8);

    // Con una salida en pausa de seguridad, solo sus dos botones.
    sim.estacion.reanudar();
    sim.estacion.actuadores.atomizador_a.bloqueo_restante_s = 200;
    const bloqueada = seccion(estacion);
    expect(bloqueada).toContain("No ahora: en pausa de seguridad 3 min 20 s.");
    expect(bloqueada.match(/<button[^>]*disabled=""/g)).toHaveLength(2);
    sim.estacion.actuadores.atomizador_a.bloqueo_restante_s = 0;

    // Una caja sin calentador no lo ofrece.
    sim.estacion.reanudar();
    sim.estacion.aplicarAjustes({ ...sim.estacion.ajustes, calentador_instalado: false });
    expect(seccion(estacion)).not.toContain('data-salida="calentador"');
  });

  it("la tarjeta de estado dice que la salida está en prueba y lo que le queda", () => {
    sim.estacion.probar("ventilador", 5);
    const html = renderToStaticMarkup(createElement(TarjetaEstado, { estado: sim.estacion.estado() }));
    expect(html).toMatch(/<span[^>]*data-detalle-salida[^>]*>Encendido por la prueba de salida \(quedan 5 s\)/);
  });

  it("la prueba se lanza, el panel la enseña ya y queda en los eventos", async () => {
    const { probarSalida } = await acciones();
    const { recolector } = await import("@/lib/recolector");
    const r = await probarSalida(null, formulario("ventilador:encender"));
    expect(r).toMatchObject({ ok: true });
    expect(r.mensaje).toBe("Ventilador de «caja1»: encendido 5 s; se apaga solo. Mira el LED de su relé y la carga.");
    expect(peticiones).toEqual(["POST /api/prueba"]);
    expect(sim.estacion.prueba()).toEqual({ activa: true, actuador: "ventilador", restante_s: 5 });
    expect(sim.estacion.actuadores.ventilador.encendido).toBe(true);
    // Sin esperar al siguiente sondeo.
    const vivo = recolector().vivo(estacion.id)!;
    expect(vivo.estado?.prueba).toEqual({ activa: true, actuador: "ventilador", restante_s: 5 });
    expect(vivo.estado?.actuadores.ventilador).toMatchObject({ encendido: true, motivo: "prueba" });

    expect(eventos()).toMatchObject([
      {
        tipo: "prueba_salida",
        gravedad: "info",
        mensaje: "Prueba de salida desde la web: Ventilador encendido 5 s",
        datos: { origen: "web", actuador: "ventilador", duracion_s: 5, repeticiones: 1 },
      },
    ]);
  });

  it("«parpadear 3 veces» manda tres repeticiones de 1 s y lo dice en su evento", async () => {
    const { probarSalida } = await acciones();
    const r = await probarSalida(null, formulario("calentador:parpadear"));
    expect(r.ok).toBe(true);
    expect(r.mensaje).toMatch(/Calentador de «caja1»: parpadea 3 veces y se queda apagado en 5 s/);
    const visto = [sim.estacion.actuadores.calentador.encendido];
    for (let s = 0; s < 5; s++) {
      sim.estacion.paso(1);
      visto.push(sim.estacion.actuadores.calentador.encendido);
    }
    expect(visto).toEqual([true, false, true, false, true, false]);
    expect(eventos().map((e) => e.mensaje)).toEqual([
      "Prueba de salida desde la web: Calentador encendido 3 veces, 1 s cada una",
    ]);
  });

  it("la contraseña no se guarda: ni como token, ni en los eventos, ni en ninguna tabla", async () => {
    const { probarSalida } = await acciones();
    expect((await probarSalida(null, formulario("ventilador:encender"))).ok).toBe(true);
    expect(buscarEstacion(estacion.id, db)?.tiene_token).toBe(false);
    expect(volcado()).not.toContain(CLAVE);
    // Tampoco la que no vale.
    const mala = await probarSalida(null, formulario("calentador:encender", "clave-equivocada-9"));
    expect(mala.ok).toBe(false);
    expect(volcado()).not.toContain("clave-equivocada-9");
    expect(JSON.stringify(mala)).not.toContain("clave-equivocada-9");
  });

  it("con la contraseña incorrecta no enciende nada, lo dice y no anota evento", async () => {
    const { probarSalida } = await acciones();
    const r = await probarSalida(null, formulario("ventilador:encender", "otra-clave-distinta"));
    expect(r).toMatchObject({
      ok: false,
      mensaje: "No se ha encendido nada: la contraseña de actualización no es correcta.",
    });
    expect(sim.estacion.prueba().activa).toBe(false);
    expect(eventos()).toEqual([]);
  });

  it("usa la contraseña del formulario, no el token guardado de la estación", async () => {
    guardarToken(estacion.id, "un-token-viejo-123", db);
    const { probarSalida } = await acciones();
    expect((await probarSalida(null, formulario("ventilador:encender"))).ok).toBe(true);
    // Y sin contraseña en el formulario no llega a enviarse, aunque haya token.
    for (const clave of [null, ""]) {
      const r = await probarSalida(null, formulario("calentador:encender", clave));
      expect(r.ok).toBe(false);
      expect(r.mensaje).toMatch(/escribe la contraseña de actualización/);
    }
    expect(peticiones).toEqual(["POST /api/prueba"]);
  });

  it("si la estación no tiene contraseña de actualización lo explica", async () => {
    sim.estacion.claveOta = null;
    const { probarSalida } = await acciones();
    const r = await probarSalida(null, formulario("ventilador:encender"));
    expect(r.ok).toBe(false);
    expect(r.mensaje).toMatch(/No se ha encendido nada: Esta estación no tiene contraseña de actualización/);
    expect(eventos()).toEqual([]);
  });

  it("los rechazos de la estación (espera, otra prueba en marcha) llegan con su motivo y sin evento", async () => {
    const { probarSalida } = await acciones();
    await probarSalida(null, formulario("ventilador:encender"));
    const otra = await probarSalida(null, formulario("calentador:encender"));
    expect(otra).toMatchObject({ ok: false, mensaje: "No se ha encendido nada: Ya hay una prueba en marcha; espera a que termine." });
    sim.estacion.paso(5);
    const repetida = await probarSalida(null, formulario("ventilador:parpadear"));
    expect(repetida.ok).toBe(false);
    expect(repetida.mensaje).toMatch(/Hay que esperar entre dos pruebas del mismo actuador; faltan 60 s\./);
    expect(eventos()).toHaveLength(1);
  });

  it.each(["ventilador:fundir", "luz:encender", "ventilador", "", "ventilador:constructor"])(
    "la prueba «%s» no existe y no llega a enviarse",
    async (prueba) => {
      const { probarSalida } = await acciones();
      const r = await probarSalida(null, formulario(prueba));
      expect(r).toMatchObject({ ok: false, mensaje: "No se ha encendido nada: esa prueba no existe." });
      expect(peticiones).toEqual([]);
    },
  );

  it("no envía nada a una estación sin la capacidad, ni a una que ya no existe", async () => {
    const { probarSalida } = await acciones();
    db.prepare("UPDATE estaciones SET capacidades = ? WHERE id = ?").run(JSON.stringify([CAPACIDADES.pausa]), estacion.id);
    const r = await probarSalida(null, formulario("ventilador:encender"));
    expect(r.ok).toBe(false);
    expect(r.mensaje).toMatch(/actualízalo/);
    const otra = formulario("ventilador:encender");
    otra.set("estacion_id", "9999");
    expect((await probarSalida(null, otra)).ok).toBe(false);
    expect(peticiones).toEqual([]);
  });

  it("si la estación no responde lo dice y no anota nada", async () => {
    const { probarSalida } = await acciones();
    await sim.parar();
    const r = await probarSalida(null, formulario("ventilador:encender"));
    expect(r.ok).toBe(false);
    expect(r.mensaje).toMatch(/^No se ha encendido nada: /);
    expect(eventos()).toEqual([]);
  });
});
