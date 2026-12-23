// Pausa de mantenimiento (docs/api.md, «/api/pausa»): el simulador la implementa como el
// firmware, el cliente la pide y la termina, el panel la ofrece solo con la capacidad, y
// los eventos de pausar y reanudar quedan en el registro sin repetirse.

import type { DatabaseSync } from "node:sqlite";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SeccionPausa } from "@/app/componentes/seccion-pausa";
import { TarjetaEstado } from "@/app/componentes/tarjeta-estado";
import { ClienteEstacion, ErrorEstacion, comprobarEstado } from "@/lib/api-estacion/cliente";
import { MINUTOS_DE_PAUSA, PAUSA_MAXIMA_S, PAUSA_MINIMA_S, validarPausa } from "@/lib/api-estacion/pausa";
import { CAPACIDADES, IDS_ACTUADOR, type Pausa } from "@/lib/api-estacion/tipos";
import { abrirBaseDeDatos } from "@/lib/db";
import { guardarEstacion, guardarToken, type Estacion } from "@/lib/estaciones";
import { listarEventos, type Evento } from "@/lib/eventos";
import { Recolector } from "@/lib/recolector";
import { EstacionSimulada, arrancarSimulador, type SimuladorEnMarcha } from "../simulador/estacion-simulada";

// Las acciones usan la conexión compartida: en los tests, la base de cada test.
const compartida = vi.hoisted(() => ({ db: null as DatabaseSync | null }));
vi.mock("@/lib/db", async (original) => ({
  ...(await original<typeof import("@/lib/db")>()),
  db: () => compartida.db!,
}));
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));

const acciones = () => import("@/app/estaciones/[id]/acciones");
const TOKEN = "clave-secreta-123";

/** Caja seca, fría y cargada de CO₂: sin pausa lo tendría todo encendido. */
function cajaQueLoPideTodo(e: EstacionSimulada): void {
  // Si pilla a los atomizadores en el reposo de una ráfaga, hasta que empiece la siguiente.
  do {
    e.humedad_pct = 70;
    e.temperatura_c = 15;
    e.co2_ppm = 1500;
    e.paso(1);
  } while (e.actuadores.atomizador_a.motivo === "reposo");
}

function encendidos(e: EstacionSimulada): string[] {
  return IDS_ACTUADOR.filter((id) => e.actuadores[id].encendido);
}

describe("validación de la duración", () => {
  it("acepta enteros de 60 a 1800 s y nada más", () => {
    expect(validarPausa({ duracion_s: PAUSA_MINIMA_S })).toEqual({ ok: true, duracion_s: 60 });
    expect(validarPausa({ duracion_s: PAUSA_MAXIMA_S })).toEqual({ ok: true, duracion_s: 1800 });
    for (const minutos of MINUTOS_DE_PAUSA) expect(validarPausa({ duracion_s: minutos * 60 }).ok).toBe(true);
    const rango = [{ campo: "duracion_s", motivo: "debe estar entre 60 y 1800" }];
    expect(validarPausa({ duracion_s: 59 })).toEqual({ ok: false, detalles: rango });
    expect(validarPausa({ duracion_s: 1801 })).toEqual({ ok: false, detalles: rango });
    expect(validarPausa({ duracion_s: 600.5 })).toEqual({
      ok: false,
      detalles: [{ campo: "duracion_s", motivo: "debe ser un número entero" }],
    });
    expect(validarPausa({ duracion_s: "600" }).ok).toBe(false);
    expect(validarPausa({})).toEqual({ ok: false, detalles: [{ campo: "duracion_s", motivo: "falta" }] });
    expect(validarPausa({ duracion_s: 600, otro: 1 })).toEqual({
      ok: false,
      detalles: [{ campo: "otro", motivo: "campo desconocido" }],
    });
    expect(validarPausa([600]).ok).toBe(false);
  });
});

describe("simulador en pausa", () => {
  let e: EstacionSimulada;
  beforeEach(() => {
    e = new EstacionSimulada({ nombre: "x", aleatorio: () => 0.5 });
    for (let i = 0; i < 120; i++) e.paso(1);
  });

  it("apaga todo al momento con el motivo pausa y lo dice en el estado", () => {
    cajaQueLoPideTodo(e);
    expect(encendidos(e)).toEqual([...IDS_ACTUADOR]);
    expect(e.estado().pausa).toEqual({ activa: false, restante_s: 0 });

    expect(e.pausar(600)).toEqual({ activa: true, restante_s: 600 });
    const estado = e.estado();
    for (const id of IDS_ACTUADOR) {
      expect(estado.actuadores[id]).toMatchObject({ encendido: false, motivo: "pausa", encendido_s: 0 });
    }
    expect(estado.actuadores.ventilador.potencia_pct).toBe(0);
    expect(estado.pausa).toEqual({ activa: true, restante_s: 600 });

    // Nada se enciende mientras dura, ni la renovación periódica.
    for (let s = 1; s < 600; s++) {
      e.paso(1);
      expect(encendidos(e)).toEqual([]);
    }
    expect(e.estado().pausa).toEqual({ activa: true, restante_s: 1 });
  });

  it("se termina sola y el lazo vuelve a decidir", () => {
    cajaQueLoPideTodo(e);
    e.pausar(60);
    for (let s = 0; s < 59; s++) e.paso(1);
    expect(encendidos(e)).toEqual([]);
    e.paso(1);
    expect(e.estado().pausa).toEqual({ activa: false, restante_s: 0 });
    expect(encendidos(e)).toEqual([...IDS_ACTUADOR]);
    expect(e.actuadores.atomizador_a.motivo).toBe("bajo_consigna");
  });

  it("pedirla otra vez la alarga y nunca la acorta; reanudar la termina", () => {
    e.pausar(600);
    for (let s = 0; s < 100; s++) e.paso(1);
    expect(e.pausar(1800).restante_s).toBe(1800);
    expect(e.pausar(60).restante_s).toBe(1800);
    cajaQueLoPideTodo(e);
    expect(encendidos(e)).toEqual([]);
    expect(e.reanudar()).toEqual({ activa: false, restante_s: 0 });
    expect(encendidos(e)).toEqual([...IDS_ACTUADOR]);
  });

  it("al terminar decide desde apagado: dentro de la banda no enciende", () => {
    cajaQueLoPideTodo(e);
    e.pausar(60);
    // Durante la pausa la caja vuelve a la banda (por debajo del objetivo, pero dentro).
    e.humedad_pct = 88;
    e.temperatura_c = 20.5;
    e.co2_ppm = 750;
    e.reanudar();
    expect(e.actuadores.atomizador_a).toMatchObject({ encendido: false, motivo: "en_consigna" });
    expect(e.actuadores.calentador).toMatchObject({ encendido: false, motivo: "en_consigna" });
    expect(e.actuadores.ventilador.motivo).not.toBe("co2_alto");
  });

  it("la renovación que cortó la pausa se hace entera al terminar", () => {
    const c = e.consignas.renovacion;
    e.co2_ppm = 500;
    // Hasta la mitad de la siguiente renovación.
    while (!(e.actuadores.ventilador.motivo === "renovacion" && e.actuadores.ventilador.encendido_s >= c.duracion_s / 2)) {
      e.co2_ppm = 500;
      e.paso(1);
    }
    e.pausar(120);
    for (let s = 0; s < 120; s++) {
      e.co2_ppm = 500;
      e.paso(1);
    }
    expect(e.actuadores.ventilador).toMatchObject({ encendido: true, motivo: "renovacion" });
    let segundos = 0;
    while (e.actuadores.ventilador.encendido) {
      e.co2_ppm = 500;
      e.paso(1);
      segundos++;
    }
    expect(segundos).toBe(c.duracion_s);
  });

  it("un actuador bloqueado por tiempo máximo no acorta su bloqueo por la pausa", () => {
    e.sinAgua = true;
    e.humedad_pct = 70;
    const a = e.actuadores.atomizador_a;
    while (a.motivo !== "tiempo_maximo") e.paso(1);
    const bloqueo = a.bloqueo_restante_s;
    expect(bloqueo).toBe(e.consignas.tiempos_maximos.pausa_s);

    e.pausar(60);
    expect(e.estado().actuadores.atomizador_a).toMatchObject({ motivo: "pausa", bloqueo_restante_s: bloqueo });
    for (let s = 0; s < 60; s++) e.paso(1);
    // Fin de la pausa: sigue bloqueado lo que le faltaba.
    expect(a).toMatchObject({ encendido: false, motivo: "tiempo_maximo", bloqueo_restante_s: bloqueo - 60 });
  });

  it("sin la capacidad no anuncia nada ni manda el grupo", () => {
    e.conPausa = false;
    expect(e.info().capacidades).not.toContain(CAPACIDADES.pausa);
    expect("pausa" in e.estado()).toBe(false);
  });
});

describe("API de la estación simulada y cliente", () => {
  let sim: SimuladorEnMarcha;
  let cliente: ClienteEstacion;
  let url: string;

  beforeEach(async () => {
    sim = await arrancarSimulador({ nombre: "caja1", host: "127.0.0.1", reloj: false, aleatorio: () => 0.5, claveOta: TOKEN });
    url = `http://127.0.0.1:${sim.puerto}/api/pausa`;
    cliente = new ClienteEstacion(`127.0.0.1:${sim.puerto}`);
  });
  afterEach(() => sim.parar());

  const post = (cuerpo: string, cabeceras: Record<string, string> = { "Content-Type": "application/json" }) =>
    fetch(url, { method: "POST", headers: cabeceras, body: cuerpo });

  it("anuncia la capacidad y el estado lleva el grupo pausa", async () => {
    expect((await cliente.info()).capacidades).toContain(CAPACIDADES.pausa);
    expect((await cliente.estado()).pausa).toEqual({ activa: false, restante_s: 0 });
  });

  it("pausar apaga los actuadores y reanudar los devuelve", async () => {
    cajaQueLoPideTodo(sim.estacion);
    expect(await cliente.pausar(600)).toEqual({ activa: true, restante_s: 600 });
    const estado = await cliente.estado();
    expect(estado.pausa).toEqual({ activa: true, restante_s: 600 });
    for (const id of IDS_ACTUADOR) expect(estado.actuadores[id]).toMatchObject({ encendido: false, motivo: "pausa" });

    expect(await cliente.reanudar()).toEqual({ activa: false, restante_s: 0 });
    expect((await cliente.estado()).actuadores.atomizador_a).toMatchObject({ encendido: true, motivo: "bajo_consigna" });
    // Reanudar sin pausa en curso no es un error.
    expect(await cliente.reanudar()).toEqual({ activa: false, restante_s: 0 });
  });

  it.each([59, 1801, 0, -600, 86_400, 600.5])("duracion_s %s da 422 y no pausa nada", async (duracion_s) => {
    await expect(cliente.pausar(duracion_s)).rejects.toMatchObject({
      codigo: "pausa_invalida",
      estadoHttp: 422,
      detalles: [expect.objectContaining({ campo: "duracion_s" })],
    });
    expect(sim.estacion.pausa().activa).toBe(false);
  });

  it("un cuerpo sin duracion_s, con otros campos o que no es JSON no pausa nada", async () => {
    expect((await post("{}")).status).toBe(422);
    expect((await post('{"minutos":10}')).status).toBe(422);
    expect((await post('{"duracion_s":"600"}')).status).toBe(422);
    expect((await post("{no es json")).status).toBe(400);
    expect((await post('{"duracion_s":600}', { "Content-Type": "text/plain" })).status).toBe(415);
    expect(sim.estacion.pausa().activa).toBe(false);
  });

  it.each(["GET", "PUT", "PATCH"])("%s da 405 con Allow", async (metodo) => {
    const r = await fetch(url, { method: metodo });
    expect(r.status).toBe(405);
    expect(r.headers.get("allow")).toBe("POST, DELETE");
    expect(((await r.json()) as { error: { codigo: string } }).error.codigo).toBe("metodo_no_permitido");
  });

  it("con token, pausar y reanudar dan 401 sin él y funcionan con él", async () => {
    sim.estacion.tokenEnEscrituras = true;
    for (const autorizacion of [undefined, "Bearer otra-clave-distinta"]) {
      const cabeceras = { "Content-Type": "application/json", ...(autorizacion ? { Authorization: autorizacion } : {}) };
      const r = await post('{"duracion_s":600}', cabeceras);
      expect(r.status).toBe(401);
      expect(r.headers.get("www-authenticate")).toBe("Bearer");
      // Antes de mirar el cuerpo: tampoco dice si la duración valdría.
      expect((await post('{"duracion_s":5}', cabeceras)).status).toBe(401);
    }
    await expect(cliente.pausar(600)).rejects.toMatchObject({ codigo: "no_autorizado", estadoHttp: 401 });
    expect(sim.estacion.pausa().activa).toBe(false);

    const conToken = new ClienteEstacion(`127.0.0.1:${sim.puerto}`, { token: TOKEN });
    expect((await conToken.pausar(600)).activa).toBe(true);
    // Tampoco se termina sin token una pausa en curso.
    expect((await fetch(url, { method: "DELETE" })).status).toBe(401);
    await expect(cliente.reanudar()).rejects.toBeInstanceOf(ErrorEstacion);
    expect(sim.estacion.pausa().activa).toBe(true);
    expect((await conToken.reanudar()).activa).toBe(false);
    // Las lecturas siguen abiertas.
    expect((await cliente.estado()).pausa).toEqual({ activa: false, restante_s: 0 });
  });

  it("un firmware sin la capacidad responde 404 y su estado se sigue aceptando", async () => {
    sim.estacion.conPausa = false;
    await expect(cliente.pausar(600)).rejects.toMatchObject({ codigo: "no_encontrado", estadoHttp: 404 });
    expect((await cliente.estado()).pausa).toBeUndefined();
  });

  it("no envía nada a una estación con una API que la web no entiende", async () => {
    const viejo = new ClienteEstacion(`127.0.0.1:${sim.puerto}`, { versionApi: 99 });
    await expect(viejo.pausar(600)).rejects.toMatchObject({ codigo: "api_incompatible" });
    await expect(viejo.reanudar()).rejects.toMatchObject({ codigo: "api_incompatible" });
  });

  it("un grupo pausa con otra forma es una respuesta inválida", () => {
    const estado = sim.estacion.estado();
    expect(() => comprobarEstado({ ...estado, pausa: { activa: "si", restante_s: 3 } })).toThrow(/pausa\.activa/);
    expect(() => comprobarEstado({ ...estado, pausa: { activa: true } })).toThrow(/pausa\.restante_s/);
  });
});

describe("panel: botones, eventos y recolector", () => {
  let sim: SimuladorEnMarcha;
  let db: DatabaseSync;
  let estacion: Estacion;
  let peticiones: string[];

  beforeEach(async () => {
    sim = await arrancarSimulador({ nombre: "caja1", host: "127.0.0.1", reloj: false, aleatorio: () => 0.5, claveOta: TOKEN });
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
    // Por orden de anotación.
    return listarEventos(estacion.id, { porPagina: 1000 }, db)
      .eventos.filter((e) => e.tipo === "pausa" || e.tipo === "pausa_fin")
      .sort((a, b) => a.id - b.id);
  }

  function formulario(campos: Record<string, string>): FormData {
    const datos = new FormData();
    datos.set("estacion_id", String(estacion.id));
    for (const [nombre, valor] of Object.entries(campos)) datos.set(nombre, valor);
    return datos;
  }

  it("el botón pausa la caja, el de reanudar la devuelve y quedan los dos eventos", async () => {
    const { pausarCaja } = await acciones();
    const { recolector } = await import("@/lib/recolector");
    cajaQueLoPideTodo(sim.estacion);
    // El panel ya la estaba viendo, con todo encendido.
    await recolector().sondearEstacion(estacion);
    expect(recolector().vivo(estacion.id)?.estado?.actuadores.atomizador_a.encendido).toBe(true);

    const r = await pausarCaja(null, formulario({ minutos: "10" }));
    expect(r).toMatchObject({ ok: true });
    expect(r.mensaje).toMatch(/«caja1» en pausa 10 min/);
    expect(peticiones).toEqual(["POST /api/pausa"]);
    expect(sim.estacion.pausa()).toEqual({ activa: true, restante_s: 600 });
    expect(encendidos(sim.estacion)).toEqual([]);
    // El panel lo enseña ya, sin esperar al siguiente sondeo.
    const vivo = recolector().vivo(estacion.id)!;
    expect(vivo.estado?.pausa).toEqual({ activa: true, restante_s: 600 });
    expect(vivo.estado?.actuadores.atomizador_a).toMatchObject({ encendido: false, motivo: "pausa" });

    const fin = await pausarCaja(null, formulario({ reanudar: "1" }));
    expect(fin).toMatchObject({ ok: true, mensaje: "«caja1» vuelve a regular." });
    expect(peticiones).toEqual(["POST /api/pausa", "DELETE /api/pausa"]);
    expect(sim.estacion.pausa().activa).toBe(false);
    expect(recolector().vivo(estacion.id)?.estado?.pausa?.activa).toBe(false);
    expect(recolector().vivo(estacion.id)?.estado?.actuadores.atomizador_a.encendido).toBe(true);

    // Un evento al pausar y otro al reanudar, y el recolector no los repite.
    expect(eventos()).toMatchObject([
      {
        tipo: "pausa",
        gravedad: "info",
        mensaje: "Caja pausada desde la web durante 10 min: atomizadores, ventilador y calentador apagados",
        datos: { origen: "web", duracion_s: 600, restante_s: 600 },
      },
      { tipo: "pausa_fin", gravedad: "info", mensaje: "Caja reanudada desde la web: vuelve a regular", datos: { origen: "web" } },
    ]);
  });

  it("alargar la pausa anota otro evento, y pedir menos de lo que queda no la acorta", async () => {
    const { pausarCaja } = await acciones();
    await pausarCaja(null, formulario({ minutos: "10" }));
    for (let s = 0; s < 60; s++) sim.estacion.paso(1);
    const larga = await pausarCaja(null, formulario({ minutos: "30" }));
    expect(larga.mensaje).toMatch(/en pausa 30 min/);
    expect(sim.estacion.pausa().restante_s).toBe(1800);
    const corta = await pausarCaja(null, formulario({ minutos: "10" }));
    expect(corta).toMatchObject({ ok: true });
    expect(corta.mensaje).toMatch(/ya estaba en una pausa más larga: le quedan unos 30 min/);
    expect(sim.estacion.pausa().restante_s).toBe(1800);
    expect(eventos().map((e) => e.mensaje)).toEqual([
      "Caja pausada desde la web durante 10 min: atomizadores, ventilador y calentador apagados",
      "Caja pausada desde la web durante 30 min: atomizadores, ventilador y calentador apagados",
      "Pausa de 10 min pedida desde la web: la caja ya estaba en una más larga y le quedan 30 min",
    ]);
  });

  it.each(["0", "31", "2,5", "muchos", ""])("«%s» minutos no llega a enviarse", async (minutos) => {
    const { pausarCaja } = await acciones();
    const r = await pausarCaja(null, formulario({ minutos }));
    expect(r.ok).toBe(false);
    expect(r.mensaje).toMatch(/de 1 a 30 minutos/);
    expect(peticiones).toEqual([]);
    expect(eventos()).toEqual([]);
  });

  it("no envía nada a una estación sin la capacidad, ni a una que ya no existe", async () => {
    const { pausarCaja } = await acciones();
    db.prepare("UPDATE estaciones SET capacidades = ? WHERE id = ?").run(
      JSON.stringify([CAPACIDADES.consignas]),
      estacion.id,
    );
    const r = await pausarCaja(null, formulario({ minutos: "10" }));
    expect(r.ok).toBe(false);
    expect(r.mensaje).toMatch(/actualízalo/);
    const otra = formulario({ minutos: "10" });
    otra.set("estacion_id", "9999");
    expect((await pausarCaja(null, otra)).ok).toBe(false);
    expect(peticiones).toEqual([]);
  });

  it("con token: sin él guardado falla con un mensaje claro y con él funciona", async () => {
    sim.estacion.tokenEnEscrituras = true;
    const { pausarCaja } = await acciones();
    const sin = await pausarCaja(null, formulario({ minutos: "10" }));
    expect(sin.ok).toBe(false);
    expect(sin.mensaje).toMatch(/No se ha podido pausar: .*Token de la estación/);
    expect(sin.mensaje).not.toContain(TOKEN);
    expect(sim.estacion.pausa().activa).toBe(false);
    expect(eventos()).toEqual([]);

    guardarToken(estacion.id, TOKEN, db);
    expect((await pausarCaja(null, formulario({ minutos: "10" }))).ok).toBe(true);
    expect(sim.estacion.pausa().activa).toBe(true);
    expect(JSON.stringify(eventos())).not.toContain(TOKEN);
  });

  it("si la estación no responde lo dice y no anota nada", async () => {
    const { pausarCaja } = await acciones();
    await sim.parar();
    const r = await pausarCaja(null, formulario({ minutos: "10" }));
    expect(r.ok).toBe(false);
    expect(r.mensaje).toMatch(/No se ha podido pausar: .*La caja sigue regulando/);
    expect(eventos()).toEqual([]);
  });

  describe("lo que anota el recolector", () => {
    let reloj: number;
    let recolector: Recolector;
    const cliente = () => new ClienteEstacion(`127.0.0.1:${sim.puerto}`);

    beforeEach(() => {
      // Desde la hora real: las acciones del panel anotan sus eventos con ella.
      reloj = Date.now();
      recolector = new Recolector({ db, ahora: () => reloj });
    });

    /** Pasan `segundos` en la estación y en la web, y el recolector sondea. */
    async function sondeo(segundos = 10) {
      for (let s = 0; s < segundos; s++) sim.estacion.paso(1);
      reloj += segundos * 1000;
      await recolector.sondearEstacion(estacion);
    }

    it("la pausa pedida desde la web que se acaba sola deja su evento de fin, una sola vez", async () => {
      const { pausarCaja } = await acciones();
      await sondeo();
      await pausarCaja(null, formulario({ minutos: "1" }));
      await sondeo();
      expect(eventos().map((e) => e.tipo)).toEqual(["pausa"]);
      await sondeo(60);
      await sondeo();
      expect(eventos()).toMatchObject([
        { tipo: "pausa", datos: { origen: "web" } },
        { tipo: "pausa_fin", mensaje: "Fin de la pausa de mantenimiento: la caja vuelve a regular", datos: { origen: "estacion" } },
      ]);
    });

    it("la reanudada desde la web no se anota dos veces", async () => {
      const { pausarCaja } = await acciones();
      await sondeo();
      await pausarCaja(null, formulario({ minutos: "10" }));
      await sondeo();
      await pausarCaja(null, formulario({ reanudar: "1" }));
      await sondeo();
      await sondeo();
      expect(eventos().map((e) => `${e.tipo}:${(e.datos as { origen: string }).origen}`)).toEqual([
        "pausa:web",
        "pausa_fin:web",
      ]);
    });

    it("una pausa empezada por otro lado también queda en el registro", async () => {
      await sondeo();
      await cliente().pausar(120);
      await sondeo();
      await sondeo(120);
      expect(eventos()).toMatchObject([
        { tipo: "pausa", datos: { origen: "estacion", restante_s: 110 } },
        { tipo: "pausa_fin", datos: { origen: "estacion" } },
      ]);
      expect(eventos()[0].mensaje).toMatch(/no pedida desde la web.*quedan 1 min 50 s/);
    });

    it("al arrancar la web con la caja ya en pausa no inventa el principio, pero anota el fin", async () => {
      await cliente().pausar(60);
      await sondeo();
      expect(eventos()).toEqual([]);
      await sondeo(60);
      expect(eventos().map((e) => e.tipo)).toEqual(["pausa_fin"]);
    });

    it("un actuador bloqueado antes de la pausa no cuenta como otro tiempo máximo al terminar", async () => {
      const tiemposMaximos = () =>
        listarEventos(estacion.id, { porPagina: 1000 }, db).eventos.filter((e) => e.tipo === "tiempo_maximo");
      sim.estacion.sinAgua = true;
      sim.estacion.humedad_pct = 70;
      await sondeo(1);
      while (sim.estacion.actuadores.atomizador_a.motivo !== "tiempo_maximo") await sondeo(1);
      const antes = tiemposMaximos().length;
      expect(antes).toBeGreaterThan(0);
      await cliente().pausar(60);
      await sondeo(30);
      await sondeo(40);
      expect(sim.estacion.actuadores.atomizador_a.motivo).toBe("tiempo_maximo");
      expect(tiemposMaximos()).toHaveLength(antes);
    });
  });
});

describe("lo que se ve en el panel", () => {
  const render = (capacidades: string[] | null, pausa?: Pausa, version_api = 1, conexion: "conectada" | "desconectada" = "conectada") =>
    renderToStaticMarkup(
      createElement(SeccionPausa, { estacion: { id: 1, capacidades, version_api }, pausa, conexion }),
    );

  it("sin la capacidad, el bloque no existe", () => {
    expect(render([CAPACIDADES.consignas, CAPACIDADES.ajustes])).toBe("");
    expect(render([])).toBe("");
  });

  it("con la capacidad ofrece 10, 20 y 30 minutos, y «Reanudar» solo en pausa", () => {
    const html = render([CAPACIDADES.pausa], { activa: false, restante_s: 0 });
    expect(html).toContain("Pausar la caja");
    for (const minutos of [10, 20, 30]) {
      expect(html).toMatch(new RegExp(`<button (?=[^>]*type="submit")(?=[^>]*value="${minutos}")(?=[^>]*name="minutos")[^>]*>Pausar ${minutos} min</button>`));
    }
    expect(html).not.toContain("Reanudar");
    expect(html).toContain('data-pausa="no"');
    // Sin estado leído todavía se ofrece igual.
    expect(render([CAPACIDADES.pausa])).toContain("Pausar 10 min");
  });

  it("en pausa dice lo que queda, ofrece reanudar y solo deja alargar a más de lo que queda", () => {
    const html = render([CAPACIDADES.pausa], { activa: true, restante_s: 725 });
    expect(html).toContain('data-pausa="activa"');
    expect(html).toMatch(/La caja está en pausa:.*en unos 12 min 5 s/);
    expect(html).toMatch(/<button[^>]*name="reanudar"[^>]*>Reanudar<\/button>/);
    expect(html).toMatch(/<button[^>]*disabled=""[^>]*>Alargar a 10 min<\/button>/);
    expect(html).toMatch(/<button(?![^>]*\sdisabled=)[^>]*>Alargar a 20 min<\/button>/);
    expect(html).toMatch(/<button(?![^>]*\sdisabled=)[^>]*>Alargar a 30 min<\/button>/);
  });

  it("con una estación incompatible o que no responde no ofrece botones", () => {
    const incompatible = render([CAPACIDADES.pausa], undefined, 99);
    expect(incompatible).not.toContain("<form");
    expect(incompatible).toMatch(/actualiza la web/);
    const caida = render([CAPACIDADES.pausa], { activa: true, restante_s: 300 }, 1, "desconectada");
    expect(caida).not.toContain("<form");
    expect(caida).toMatch(/no responde/);
  });

  it("la tarjeta dice que cada salida está parada por la pausa y lo que queda", () => {
    const e = new EstacionSimulada({ nombre: "x", aleatorio: () => 0.5 });
    for (let i = 0; i < 120; i++) e.paso(1);
    expect(renderToStaticMarkup(createElement(TarjetaEstado, { estado: e.estado() }))).not.toContain("pausa");
    e.pausar(600);
    const html = renderToStaticMarkup(createElement(TarjetaEstado, { estado: e.estado() }));
    expect(html).toMatch(/En pausa de mantenimiento: todo apagado, vuelve a regular en unos 10 min\./);
    expect(
      html.match(/<span[^>]*data-detalle-salida[^>]*>Parado por la pausa de mantenimiento; vuelve en unos 10 min</g),
    ).toHaveLength(4);
    expect(html).not.toContain(">encendido<");
  });
});
