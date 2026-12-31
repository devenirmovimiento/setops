// Avisos agrupados (src/lib/avisos-agrupados.ts): la ventana, lo que no espera, la mezcla de
// tipos, el tope por hora y lo que se conserva (posponer, callar y reintentos), con el motor de
// alertas de verdad, un reloj simulado y un fetch simulado.

import type { DatabaseSync } from "node:sqlite";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MotorAlertas, configuracionAlertas } from "@/lib/alertas";
import { callarRegla } from "@/lib/alertas-calladas";
import { CONSIGNAS_DE_FABRICA } from "@/lib/api-estacion/consignas";
import type { EstadoEstacion } from "@/lib/api-estacion/tipos";
import type { Notificacion } from "@/lib/canales-alerta";
import { posponerAlerta } from "@/lib/centro-alertas";
import { abrirBaseDeDatos } from "@/lib/db";
import { guardarEstacion, type Estacion } from "@/lib/estaciones";
import { guardarDireccionQr } from "@/lib/etiquetas";
import { crearCultivoConReceta } from "@/lib/recetas";
import { conexionDe, type EstadoVivo } from "@/lib/recolector";
import { EstacionSimulada, type OpcionesSimulador } from "../simulador/estacion-simulada";

const MIN = 60_000;
const HORA = 60 * MIN;
const ENV = { SETOPS_NTFY_URL: "http://ntfy.test/tema", SETOPS_WEBHOOK_URL: "http://gancho.test/x", SETOPS_TELEGRAM_TOKEN: "1:a", SETOPS_TELEGRAM_CHAT: "2" };

let db: DatabaseSync;
let reloj: number;
let cajas: { estacion: Estacion; vivo: EstadoVivo; sim: EstacionSimulada }[];
let enviados: { canal: string; cuerpo: string }[];
let rotos: Set<string>;

/** Lo que cada caja contesta en una vuelta: su estado, o `null` si no responde. */
type Responde = (i: number) => EstadoEstacion | null;

beforeEach(() => {
  db = abrirBaseDeDatos(":memory:");
  reloj = Date.UTC(2026, 11, 1, 10, 0, 0);
  cajas = [];
  enviados = [];
  rotos = new Set();
  vi.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => {
  db.close();
  vi.restoreAllMocks();
});

function crearCajas(cuantas: number, opciones: Partial<OpcionesSimulador> = {}) {
  for (let i = 0; i < cuantas; i++) {
    const sim = new EstacionSimulada({ nombre: `caja${i + 1}`, aleatorio: () => 0.5, ...opciones });
    const estacion = guardarEstacion(sim.info(), `10.0.0.${i + 1}`, "manual", db).estacion;
    const vivo: EstadoVivo = {
      estacionId: estacion.id,
      estado: null,
      consignas: structuredClone(CONSIGNAS_DE_FABRICA),
      ultimaRespuesta: null,
      consignasLeidas: null,
      ultimoIntento: null,
      error: null,
      avisoGrave: null,
    };
    cajas.push({ estacion, vivo, sim });
  }
  expect(new Set(cajas.map((c) => c.estacion.id)).size).toBe(cuantas);
}

const nuevoMotor = (env: Record<string, string> = {}) =>
  new MotorAlertas({
    db,
    ahora: () => reloj,
    env: { ...ENV, ...env },
    mantenimiento: { filtro_h: null, discos_h: null, calibracion_dias: null, sondas_agua_dias: null, contraste_humedad_dias: null, limpieza_dias: null, limpieza_deposito_dias: null },
    fetch: (async (entrada: Parameters<typeof fetch>[0], init?: RequestInit) => {
      const canal = String(entrada).includes("ntfy") ? "ntfy" : String(entrada).includes("gancho") ? "webhook" : "telegram";
      if (rotos.has(canal)) return new Response("no", { status: 503 });
      enviados.push({ canal, cuerpo: String(init?.body) });
      return new Response("ok");
    }) as typeof fetch,
  });

const bien = (i: number): EstadoEstacion => {
  const e = cajas[i].sim.estado();
  e.uptime_s = 86_400;
  e.fallos = [];
  e.control = {
    humedad_pct: CONSIGNAS_DE_FABRICA.humedad.objetivo_pct,
    temperatura_c: CONSIGNAS_DE_FABRICA.temperatura.objetivo_c,
    co2_ppm: CONSIGNAS_DE_FABRICA.co2.maximo_ppm - 100,
  };
  return e;
};
const seca = (i: number) => {
  const e = bien(i);
  e.control.humedad_pct = 70;
  return e;
};
const sinAgua = (i: number) => {
  const e = bien(i);
  e.fallos = [{ sensor: "deposito", codigo: "sin_agua", mensaje: "sin agua", desde_s: e.uptime_s - 3600 }];
  return e;
};
const nadie: Responde = () => null;

async function vuelta(motor: MotorAlertas, responde: Responde, ms = 10_000) {
  reloj += ms;
  cajas.forEach(({ vivo }, i) => {
    const estado = responde(i);
    vivo.ultimoIntento = reloj;
    if (estado) Object.assign(vivo, { estado, ultimaRespuesta: reloj, error: null });
    else vivo.error = "sin respuesta";
  });
  motor.evaluar(cajas.map(({ estacion, vivo }) => ({ estacion, vivo, conexion: conexionDe(vivo, reloj) })), reloj);
  await motor.despachar(reloj);
}
async function durante(motor: MotorAlertas, ms: number, responde: Responde, paso = 10_000) {
  for (let t = 0; t < ms; t += paso) await vuelta(motor, responde, paso);
}

const webhooks = () => enviados.filter((e) => e.canal === "webhook").map((e) => JSON.parse(e.cuerpo) as Notificacion);
const pendientes = () => Number((db.prepare("SELECT COUNT(*) AS n FROM alertas WHERE aviso_pendiente IS NOT NULL").get() as { n: number }).n);

describe("ventana", () => {
  it("treinta cajas que caen a la vez, y no en la misma vuelta, son un mensaje por canal; al volver, otro", async () => {
    crearCajas(30);
    guardarDireccionQr("http://setops.lan:3000", db);
    const motor = nuevoMotor();
    // Cada una deja de responder en una vuelta distinta de las tres primeras.
    let v = 0;
    const caen: Responde = (i) => (i % 3 >= v ? bien(i) : null);
    for (; v <= 3; v++) await vuelta(motor, caen);
    await durante(motor, 10 * MIN, nadie);
    expect(enviados.map((e) => e.canal).sort()).toEqual(["ntfy", "telegram", "webhook"]);
    const [n] = webhooks();
    expect(n).toMatchObject({ tipo: "activada", gravedad: "grave", titulo: "30 cajas sin conexión: caja1, caja2, caja3 y 27 más", alerta: null, estacion: null });
    expect(n.grupo).toMatchObject({ regla: "desconectada", cajas: 30, ruta: "/actividad/alertas" });
    expect(n.grupo!.alertas).toHaveLength(30);
    expect(n.grupo!.alertas[1]).toMatchObject({ regla: "desconectada", estado: "activa", estacion: { nombre: "caja2" } });
    const lineas = n.mensaje.split("\n");
    expect(lineas).toHaveLength(12);
    expect(lineas[0]).toBe("caja1: La estación no responde: sin respuesta.");
    expect(lineas.slice(-2)).toEqual(["… y 20 más.", "Todas: http://setops.lan:3000/actividad/alertas"]);
    expect(pendientes()).toBe(0);

    // El recordatorio de las 6 h, también junto.
    await durante(motor, 6 * HORA, nadie, MIN);
    expect(webhooks().slice(1).map((x) => x.titulo)).toEqual(["Sigue — 30 cajas sin conexión: caja1, caja2, caja3 y 27 más"]);

    await durante(motor, 3 * MIN, bien);
    expect(enviados).toHaveLength(9);
    expect(webhooks()[2]).toMatchObject({ tipo: "resuelta", titulo: "Resuelto — 30 cajas sin conexión: caja1, caja2, caja3 y 27 más" });
    expect(webhooks()[2].mensaje).toMatch(/^caja1: vuelve a la normalidad tras 6 h/);
  });

  it("una suelta sale igual que siempre al acabar la ventana, contada desde que se activó", async () => {
    crearCajas(2);
    const motor = nuevoMotor({ SETOPS_ALERTA_AGRUPAR_S: "60" });
    await durante(motor, 30 * MIN + 10_000, (i) => (i === 0 ? seca(i) : bien(i)));
    expect(pendientes()).toBe(1);
    await durante(motor, 50_000, (i) => (i === 0 ? seca(i) : bien(i)));
    expect(enviados).toEqual([]);
    // La hora está en la base: un reinicio de la web a media ventana no la empieza de cero.
    await vuelta(nuevoMotor({ SETOPS_ALERTA_AGRUPAR_S: "60" }), (i) => (i === 0 ? seca(i) : bien(i)));
    expect(enviados).toHaveLength(3);
    expect(webhooks()[0]).toMatchObject({ titulo: "caja1: humedad fuera de consigna", alerta: { regla: "humedad" }, estacion: { nombre: "caja1" } });
    expect(webhooks()[0].grupo).toBeUndefined();
  });

  it("alertas de tipos distintos no se mezclan, y con cuatro cajas salen los cuatro nombres", async () => {
    crearCajas(6);
    const motor = nuevoMotor({ SETOPS_ALERTA_DESCONEXION_MIN: "30" });
    await vuelta(motor, bien);
    await durante(motor, 33 * MIN, (i) => (i < 4 ? seca(i) : null));
    expect(webhooks().map((n) => n.titulo).sort()).toEqual([
      "2 cajas sin conexión: caja5 y caja6",
      "Humedad fuera de consigna en 4 cajas: caja1, caja2, caja3 y caja4",
    ]);
    // Sin dirección guardada en Sistema no hay enlace que valga: dice dónde está.
    expect(webhooks()[0].mensaje).toContain("Todas, en la web: Actividad › Alertas.");
  });

  it("un título que empieza por «pH» no sale como «PH»", async () => {
    crearCajas(2, { sondasAgua: true });
    const inicio = Math.floor(reloj / 1000) - 5 * 86_400;
    for (const { estacion, sim } of cajas) {
      for (let s = 0; s < 5; s++) sim.paso(1);
      sim.agua.ph = 8;
      crearCultivoConReceta(estacion.id, { nombre: "Lechugas", inicio }, "predefinida:lechuga", "Europe/Madrid", inicio, db);
    }
    const motor = nuevoMotor({ SETOPS_ALERTA_DESCONEXION_MIN: "60" });
    await durante(motor, 40 * MIN, bien);
    expect(webhooks().map((n) => n.titulo)).toContain("pH del agua fuera de su franja en 2 cajas: caja1 y caja2");
  });

  it("con «no», un mensaje por alerta y sin espera", async () => {
    crearCajas(3);
    const motor = nuevoMotor({ SETOPS_ALERTA_AGRUPAR_S: "no" });
    await vuelta(motor, bien);
    await durante(motor, 5 * MIN, nadie);
    expect(webhooks().map((n) => n.titulo)).toEqual(["caja1: sin conexión", "caja2: sin conexión", "caja3: sin conexión"]);
  });
});

describe("graves que no esperan", () => {
  it("sin agua sale en la vuelta en que se activa; las que coinciden, en un solo mensaje", async () => {
    crearCajas(3);
    const motor = nuevoMotor();
    await vuelta(motor, (i) => (i === 0 ? sinAgua(i) : bien(i)));
    expect(webhooks().map((n) => n.titulo)).toEqual(["caja1: depósito sin agua"]);
    await vuelta(motor, sinAgua);
    expect(webhooks().map((n) => n.titulo)).toEqual(["caja1: depósito sin agua", "Depósito sin agua en 2 cajas: caja2 y caja3"]);
    // La resolución no corre prisa: espera a la ventana.
    await vuelta(motor, bien);
    expect(webhooks()).toHaveLength(2);
    await durante(motor, 80_000, bien);
    expect(webhooks()[2].titulo).toBe("Resuelto — depósito sin agua en 3 cajas: caja1, caja2 y caja3");
  });
});

describe("tope por hora", () => {
  it("al alcanzarlo sale un solo «Hay N avisos más»; lo de después espera, y lo urgente no", async () => {
    crearCajas(6);
    const motor = nuevoMotor({ SETOPS_ALERTA_AGRUPAR_S: "no", SETOPS_ALERTA_TOPE_HORA: "2" });
    await vuelta(motor, bien);
    await durante(motor, 5 * MIN, (i) => (i < 5 ? null : bien(i)));
    const titulos = () => webhooks().map((n) => n.titulo);
    expect(titulos()).toEqual(["caja1: sin conexión", "caja2: sin conexión", "Hay 3 avisos más"]);
    expect(webhooks()[2]).toMatchObject({ tipo: "tope", gravedad: "grave", tope: { avisos: 3, por_hora: 2, ruta: "/actividad/alertas" } });
    expect(webhooks()[2].mensaje).toMatch(/tope de 2 mensajes.*\ncaja3: sin conexión\.\ncaja4: sin conexión\.\ncaja5: sin conexión\.\n/);
    expect(pendientes()).toBe(0);
    const tope = reloj;

    // Vuelven: cinco resoluciones que no caben. La cuenta está en la base, así que un motor
    // nuevo (la web reiniciada) tampoco las manda. La caja sin agua sí avisa.
    const otro = nuevoMotor({ SETOPS_ALERTA_AGRUPAR_S: "no", SETOPS_ALERTA_TOPE_HORA: "2" });
    await durante(otro, 10 * MIN, (i) => (i === 5 ? sinAgua(i) : bien(i)));
    expect(titulos().slice(3)).toEqual(["caja6: depósito sin agua"]);
    expect(pendientes()).toBe(5);

    // Al haber hueco sale lo que esperaba, sin perder nada.
    await durante(otro, tope + HORA - reloj, (i) => (i === 5 ? sinAgua(i) : bien(i)));
    expect(titulos().slice(4)).toEqual(["caja1: resuelto — sin conexión", "Hay 4 avisos más"]);
    expect(pendientes()).toBe(0);
  });

  it("con «no» no hay tope", async () => {
    crearCajas(25);
    const motor = nuevoMotor({ SETOPS_ALERTA_AGRUPAR_S: "no", SETOPS_ALERTA_TOPE_HORA: "no" });
    await vuelta(motor, bien);
    await durante(motor, 5 * MIN, nadie);
    expect(webhooks()).toHaveLength(25);
  });
});

describe("lo que se conserva", () => {
  it("un canal caído reintenta el grupo entero sin repetirlo en los demás", async () => {
    crearCajas(3);
    const motor = nuevoMotor();
    rotos.add("ntfy");
    await vuelta(motor, bien);
    await durante(motor, 7 * MIN, nadie);
    expect(enviados.map((e) => e.canal).sort()).toEqual(["telegram", "webhook"]);
    expect(pendientes()).toBe(3);
    rotos.clear();
    await durante(motor, 10 * MIN, nadie);
    expect(enviados.map((e) => e.canal).sort()).toEqual(["ntfy", "telegram", "webhook"]);
    expect(pendientes()).toBe(0);
  });

  it("una pospuesta no entra en el recordatorio de su grupo, tampoco si se pospone a media ventana", async () => {
    crearCajas(3);
    const motor = nuevoMotor({ SETOPS_ALERTA_REPETIR_H: "1" });
    await durante(motor, 32 * MIN, seca);
    const ids = (db.prepare("SELECT id FROM alertas ORDER BY id").all() as { id: number }[]).map((a) => a.id);
    const s = () => Math.floor(reloj / 1000);
    posponerAlerta(ids[0], s() + 8 * 3600, { ahora_s: s(), db });
    while (pendientes() === 0) await vuelta(motor, seca);
    expect(pendientes()).toBe(2);
    posponerAlerta(ids[1], s() + 8 * 3600, { ahora_s: s(), db });
    await durante(motor, 2 * MIN, seca);
    expect(webhooks().map((n) => [n.tipo, n.titulo])).toEqual([
      ["activada", "Humedad fuera de consigna en 3 cajas: caja1, caja2 y caja3"],
      ["recordatorio", "caja3: sigue — humedad fuera de consigna"],
    ]);
  });

  it("una regla callada en una caja no entra en el grupo", async () => {
    crearCajas(3);
    const motor = nuevoMotor();
    callarRegla(cajas[1].estacion.id, "humedad", { ahora_s: Math.floor(reloj / 1000), db });
    await durante(motor, 33 * MIN, seca);
    expect(webhooks().map((n) => n.titulo)).toEqual(["Humedad fuera de consigna en 2 cajas: caja1 y caja3"]);
  });
});

it("un valor que no vale en sus variables deja el de por defecto y avisa", () => {
  const { config, avisos } = configuracionAlertas({ SETOPS_ALERTA_AGRUPAR_S: "-3", SETOPS_ALERTA_TOPE_HORA: "0" });
  expect(config).toMatchObject({ agruparMs: 75_000, topeHora: 20 });
  expect(avisos.map((a) => a.split(" ")[0])).toEqual(["SETOPS_ALERTA_AGRUPAR_S", "SETOPS_ALERTA_TOPE_HORA"]);
});
