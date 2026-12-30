// Motor de alertas: cada regla con un reloj simulado (se activa tras su espera, no antes,
// y se resuelve al volver a la normalidad), la repetición de avisos, los canales con un
// fetch simulado y el enganche con el recolector contra el simulador.

import type { DatabaseSync } from "node:sqlite";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MotorAlertas, alertasActivas, alertasResueltas, configuracionAlertas, type Alerta } from "@/lib/alertas";
import { REGLAS_CALLABLES, callarRegla, reglasCalladas, volverAAvisar } from "@/lib/alertas-calladas";
import { canalesDesdeEntorno } from "@/lib/canales-alerta";
import { listarActividad } from "@/lib/centro-actividad";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { EstadoCanales } from "@/app/sistema/estado-canales";
import { CONSIGNAS_DE_FABRICA } from "@/lib/api-estacion/consignas";
import type { EstadoEstacion } from "@/lib/api-estacion/tipos";
import { abrirBaseDeDatos } from "@/lib/db";
import { guardarEstacion, type Estacion } from "@/lib/estaciones";
import { anotarEvento } from "@/lib/eventos";
import { ultimaLecturaGuardada } from "@/lib/historico";
import { Recolector, conexionDe, type EstadoVivo } from "@/lib/recolector";
import { EstacionSimulada, arrancarSimulador } from "../simulador/estacion-simulada";

const INICIO = Date.UTC(2026, 11, 1, 10, 0, 0);
const MIN = 60_000;
const HORA = 60 * MIN;

const ENTORNO_CANALES = {
  SETOPS_NTFY_URL: "https://ntfy.ejemplo.test/setops-secreto",
  SETOPS_WEBHOOK_URL: "http://10.0.0.5:9000/gancho?clave=secreta",
  SETOPS_TELEGRAM_TOKEN: "123456:ABC-secreto",
  SETOPS_TELEGRAM_CHAT: "-100200300",
};

type Peticion = { url: string; metodo: string; cabeceras: Record<string, string>; cuerpo: string };

/** `fetch` simulado: apunta cada petición y responde lo que diga `responder` (200 si nada). */
function fetchSimulado(responder: (url: string) => Response | Error = () => new Response("ok")) {
  const peticiones: Peticion[] = [];
  const f = (async (entrada: Parameters<typeof fetch>[0], init?: RequestInit) => {
    const url = String(entrada);
    peticiones.push({
      url,
      metodo: init?.method ?? "GET",
      cabeceras: Object.fromEntries(new Headers(init?.headers).entries()),
      cuerpo: String(init?.body ?? ""),
    });
    const r = responder(url);
    if (r instanceof Error) throw r;
    return r;
  }) as typeof fetch;
  return { fetch: f, peticiones };
}

let db: DatabaseSync;
let reloj: number;
let estacion: Estacion;
let sim: EstacionSimulada;
let vivo: EstadoVivo;
let errores: { mock: { calls: unknown[][] } };

beforeEach(() => {
  db = abrirBaseDeDatos(":memory:");
  sim = new EstacionSimulada({ nombre: "caja1", aleatorio: () => 0.5 });
  estacion = guardarEstacion(sim.info(), "10.0.0.9", "manual", db).estacion;
  reloj = INICIO;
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
  errores = vi.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => {
  db.close();
  vi.restoreAllMocks();
});

/** Estado en consigna (HR 90 ± 5 %, CO₂ máx. 800 ppm y 21 ± 1,5 °C de fábrica), con los cambios que se pidan. */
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

/** Sin espera para agrupar: la ventana y el tope tienen sus tests (avisos-agrupados.test.ts). */
function motorCon(opciones: ConstructorParameters<typeof MotorAlertas>[0] = {}) {
  return new MotorAlertas({ db, ahora: () => reloj, env: {}, ...opciones, config: { agruparMs: 0, ...opciones.config } });
}

/**
 * Una vuelta del recolector vista por el motor: pasan `ms`, la estación responde con
 * `estado` (o no responde si es `null`), se evalúan las reglas y salen los avisos.
 */
async function vuelta(motor: MotorAlertas, estado: EstadoEstacion | null, ms = 10_000) {
  reloj += ms;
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

/** Vueltas cada 10 s durante `ms` con el mismo estado. */
async function durante(motor: MotorAlertas, ms: number, estado: () => EstadoEstacion | null) {
  for (let t = 0; t < ms; t += 10_000) await vuelta(motor, estado());
}

const activas = () => alertasActivas(estacion.id, db);
const reglas = () => activas().map((a) => (a.clave ? `${a.regla}:${a.clave}` : a.regla));
const resueltas = () => alertasResueltas(estacion.id, 50, db);

describe("reglas calladas en una caja", () => {
  const debil = () => ({ ...estadoBueno(), wifi_rssi_dbm: -86 });
  const s = () => Math.floor(reloj / 1000);

  it("callar «WiFi débil» en caja2 resuelve su alerta y no vuelve a saltar; en caja1 sigue saltando", async () => {
    const sim2 = new EstacionSimulada({ nombre: "caja2", aleatorio: () => 0.5 });
    const caja2 = guardarEstacion(sim2.info(), "10.0.0.10", "manual", db).estacion;
    expect(caja2.id).not.toBe(estacion.id);
    const vivo2: EstadoVivo = { ...structuredClone(vivo), estacionId: caja2.id };
    const motor = motorCon();
    const vueltaDeLasDos = async () => {
      reloj += 10_000;
      for (const v of [vivo, vivo2]) Object.assign(v, { ultimoIntento: reloj, ultimaRespuesta: reloj, estado: debil(), error: null });
      motor.evaluar(
        [
          { estacion, vivo, conexion: conexionDe(vivo, reloj) },
          { estacion: caja2, vivo: vivo2, conexion: conexionDe(vivo2, reloj) },
        ],
        reloj,
      );
      await motor.despachar(reloj);
    };
    const de = (id: number) => alertasActivas(id, db).map((a) => a.regla);
    for (let t = 0; t <= 31 * MIN; t += 10_000) await vueltaDeLasDos();
    expect(de(estacion.id)).toEqual(["wifi_debil"]);
    expect(de(caja2.id)).toEqual(["wifi_debil"]);

    expect(callarRegla(caja2.id, "wifi_debil", { ahora_s: s(), nota: "en el garaje", db })).toMatchObject({ ok: true, nueva: true });
    await vueltaDeLasDos();
    expect(de(caja2.id)).toEqual([]);
    expect(alertasResueltas(caja2.id, 5, db)).toMatchObject([{ regla: "wifi_debil", estado: "resuelta", resuelta_en: s() }]);
    expect(de(estacion.id)).toEqual(["wifi_debil"]);

    // Sigue pasando durante horas: en caja2 no vuelve a saltar.
    for (let t = 0; t < 2 * HORA; t += 10_000) await vueltaDeLasDos();
    expect(de(caja2.id)).toEqual([]);
    expect(alertasResueltas(caja2.id, 5, db)).toHaveLength(1);
    expect(de(estacion.id)).toEqual(["wifi_debil"]);
  });

  it("«volver a avisar» la devuelve y la espera empieza de cero", async () => {
    const motor = motorCon();
    callarRegla(estacion.id, "wifi_debil", { ahora_s: s(), db });
    await durante(motor, 2 * HORA, debil);
    expect(activas()).toEqual([]);
    expect(volverAAvisar(estacion.id, "wifi_debil", db)).toBe(true);
    expect(volverAAvisar(estacion.id, "wifi_debil", db)).toBe(false);
    const vuelta_s = s() + 10;
    // Lleva dos horas débil, pero cuenta desde que se volvió a avisar: 30 min.
    await durante(motor, 30 * MIN, debil);
    expect(activas()).toEqual([]);
    await vuelta(motor, debil());
    expect(reglas()).toEqual(["wifi_debil"]);
    expect(activas()[0].desde).toBe(vuelta_s);
  });

  it("también empieza de cero una regla que trae su propio «desde» (sin hora)", async () => {
    const sinHora = () => {
      const e = estadoBueno();
      e.fallos = [{ sensor: "hora", codigo: "sin_hora", mensaje: "sin hora", desde_s: 0 }] as EstadoEstacion["fallos"];
      return e;
    };
    const motor = motorCon();
    await vuelta(motor, sinHora());
    // Sin hora desde el arranque (hace un día): salta sin esperar más.
    expect(reglas()).toEqual(["sin_hora"]);
    callarRegla(estacion.id, "sin_hora", { ahora_s: s(), db });
    await vuelta(motor, sinHora());
    expect(activas()).toEqual([]);
    volverAAvisar(estacion.id, "sin_hora", db);
    await durante(motor, 15 * MIN, sinHora);
    expect(activas()).toEqual([]);
    await vuelta(motor, sinHora());
    expect(reglas()).toEqual(["sin_hora"]);
  });

  it("callada con la caja sin responder: lo activo se resuelve igual", async () => {
    const motor = motorCon({ config: { desconexionMs: null } });
    await durante(motor, 31 * MIN, debil);
    expect(reglas()).toEqual(["wifi_debil"]);
    callarRegla(estacion.id, "wifi_debil", { ahora_s: s(), db });
    await vuelta(motor, null);
    expect(activas()).toEqual([]);
  });

  it("una regla grave no se calla: ni con `callarRegla` ni con una fila escrita a mano en la base", async () => {
    for (const regla of ["desconectada", "fallo_sensor", "bomba_bloqueada", "reinicio", "mantenimiento", "no_existe", "", null, 7]) {
      expect(callarRegla(estacion.id, regla, { ahora_s: s(), db }), String(regla)).toMatchObject({ ok: false });
    }
    expect(callarRegla(9999, "wifi_debil", { ahora_s: s(), db })).toMatchObject({ ok: false });
    expect(db.prepare("SELECT COUNT(*) AS n FROM alertas_calladas").get()).toEqual({ n: 0 });

    db.prepare("INSERT INTO alertas_calladas (estacion_id, regla, desde) VALUES (?, 'desconectada', ?)").run(estacion.id, s());
    expect(reglasCalladas(estacion.id, db)).toEqual([]);
    const motor = motorCon();
    await vuelta(motor, estadoBueno());
    await durante(motor, 5 * MIN + 10_000, () => null);
    expect(reglas()).toEqual(["desconectada"]);
  });

  it("lo que se puede callar nunca nace grave: ninguna de las reglas graves está en la lista", () => {
    // Las condiciones de gravedad «grave» de `evaluarEstacion`.
    for (const grave of ["desconectada", "fallo_sensor", "bomba_bloqueada", "reinicio"]) {
      expect(Object.keys(REGLAS_CALLABLES)).not.toContain(grave);
    }
    expect(Object.keys(REGLAS_CALLABLES)).not.toContain("mantenimiento");
  });

  it("callar dos veces conserva la fecha, y las calladas se borran con la estación", () => {
    const antes = s();
    callarRegla(estacion.id, "humedad", { ahora_s: antes, nota: "  una nota  ", db });
    expect(callarRegla(estacion.id, "humedad", { ahora_s: antes + 500, db })).toMatchObject({ ok: true, nueva: false });
    expect(reglasCalladas(estacion.id, db)).toEqual([{ estacion_id: estacion.id, regla: "humedad", desde: antes, nota: "una nota" }]);
    db.prepare("DELETE FROM estaciones WHERE id = ?").run(estacion.id);
    expect(db.prepare("SELECT COUNT(*) AS n FROM alertas_calladas").get()).toEqual({ n: 0 });
  });
});

describe("reglas, cada una con su espera", () => {
  it("estación desconectada: salta a los 5 min sin respuesta y se resuelve al volver", async () => {
    const motor = motorCon();
    await vuelta(motor, estadoBueno());
    await durante(motor, 5 * MIN - 10_000, () => null);
    expect(activas()).toEqual([]);
    await vuelta(motor, null);
    expect(reglas()).toEqual(["desconectada"]);
    expect(activas()[0]).toMatchObject({ gravedad: "grave", titulo: "sin conexión", desde: Math.floor(INICIO / 1000) + 10 });
    await vuelta(motor, estadoBueno());
    expect(activas()).toEqual([]);
    expect(resueltas()).toMatchObject([{ regla: "desconectada", estado: "resuelta", resuelta_en: Math.floor(reloj / 1000) }]);
  });

  it("estación que no ha respondido nunca: cuenta desde que la web la vigila", async () => {
    const motor = motorCon();
    await durante(motor, 5 * MIN, () => null);
    expect(activas()).toEqual([]);
    await vuelta(motor, null);
    expect(reglas()).toEqual(["desconectada"]);
  });

  it("un sondeo fallido suelto no cuenta ni deja nada a medias", async () => {
    const motor = motorCon();
    await vuelta(motor, estadoBueno());
    for (let i = 0; i < 60; i++) {
      await vuelta(motor, null);
      await vuelta(motor, estadoBueno());
    }
    expect(activas()).toEqual([]);
    expect(resueltas()).toEqual([]);
  });

  it("actuador sin efecto: es un fallo más, con el nombre del actuador en el aviso", async () => {
    const motor = motorCon();
    const e = estadoBueno();
    e.fallos = [
      {
        sensor: "atomizador_a",
        codigo: "sin_efecto",
        mensaje: "El atomizador A no sube la humedad: revisa el agua del depósito",
        desde_s: 86_400 - 300,
      },
    ];
    await vuelta(motor, e);
    expect(reglas()).toEqual(["fallo_sensor:atomizador_a"]);
    expect(activas()[0]).toMatchObject({ gravedad: "grave", titulo: "atomizador A sin efecto" });
    expect(activas()[0].mensaje).toBe(
      "Atomizador A: El atomizador A no sube la humedad: revisa el agua del depósito (sin_efecto)",
    );
    await vuelta(motor, estadoBueno());
    expect(activas()).toEqual([]);
  });

  it("depósito sin agua: un fallo más, con título propio, que no avisa con la caja fuera de servicio", async () => {
    const motor = motorCon();
    const sinAgua = () => {
      const e = estadoBueno();
      e.fallos = [
        {
          sensor: "deposito",
          codigo: "sin_agua",
          mensaje: "El flotador no detecta agua; los atomizadores quedan apagados hasta rellenarlo",
          desde_s: 86_400 - 300,
        },
      ];
      return e;
    };
    await vuelta(motor, sinAgua());
    expect(reglas()).toEqual(["fallo_sensor:deposito"]);
    expect(activas()[0]).toMatchObject({ gravedad: "grave", titulo: "depósito sin agua" });
    expect(activas()[0].mensaje).toBe(
      "Depósito: El flotador no detecta agua; los atomizadores quedan apagados hasta rellenarlo (sin_agua)",
    );
    // Una caja que no se usa tiene el depósito vacío: no es para avisar.
    await vuelta(motor, { ...sinAgua(), fuera_de_servicio: true });
    expect(activas()).toEqual([]);
    await vuelta(motor, sinAgua());
    expect(reglas()).toEqual(["fallo_sensor:deposito"]);
    await vuelta(motor, estadoBueno());
    expect(activas()).toEqual([]);
  });

  it("fallo de sensor: salta cuando lleva 5 min activo y se resuelve cuando vuelve a leer", async () => {
    const motor = motorCon();
    const conFallo = (desde_s: number) => {
      const e = estadoBueno({ humedad_pct: null, temperatura_c: null });
      e.fallos = [{ sensor: "sht45", codigo: "sin_respuesta", mensaje: "El SHT45 no responde en 0x44", desde_s }];
      return e;
    };
    // La estación dice desde cuándo falla (uptime 86 400 s): hace 4 min 50 s no basta.
    await vuelta(motor, conFallo(86_400 - 290));
    expect(activas()).toEqual([]);
    await vuelta(motor, conFallo(86_400 - 300));
    expect(reglas()).toEqual(["fallo_sensor:sht45"]);
    expect(activas()[0]).toMatchObject({ gravedad: "grave", titulo: "fallo del sensor SHT45" });
    await vuelta(motor, estadoBueno());
    expect(activas()).toEqual([]);
    expect(resueltas()).toHaveLength(1);
  });

  it("fallo del bus I²C: una alerta propia, con la línea y el GPIO, que se resuelve sola", async () => {
    const motor = motorCon();
    const mensaje = "El SCL (GPIO22) no tiene nada conectado (sin resistencia de subida): revisa el cable SCL y la masa común";
    const e = estadoBueno({ humedad_pct: null, temperatura_c: null, co2_ppm: null });
    e.fallos = [
      { sensor: "bus", codigo: "bus_scl_sin_subida", mensaje, desde_s: 86_400 - 300 },
      { sensor: "sht45", codigo: "sin_respuesta", mensaje: "El SHT45 no responde en 0x44", desde_s: 86_400 - 320 },
      { sensor: "scd40", codigo: "sin_respuesta", mensaje: "El SCD40 no responde en 0x62", desde_s: 86_400 - 320 },
    ];
    await vuelta(motor, e);
    expect(reglas()).toEqual(expect.arrayContaining(["fallo_sensor:bus", "fallo_sensor:sht45", "fallo_sensor:scd40"]));
    const delBus = activas().find((a) => a.clave === "bus");
    expect(delBus).toMatchObject({
      gravedad: "grave",
      titulo: "fallo del bus I²C de los sensores",
      mensaje: `Bus I²C: ${mensaje} (bus_scl_sin_subida)`,
    });
    await vuelta(motor, estadoBueno());
    expect(activas()).toEqual([]);
  });

  it.each([
    ["humedad", { humedad_pct: 84.9 }, /Humedad 84,9 %, por debajo de 85 %/],
    ["humedad", { humedad_pct: 95.1 }, /Humedad 95,1 %, por encima de 95 %/],
    ["temperatura", { temperatura_c: 19.4 }, /Temperatura 19,4 °C, por debajo de 19,5 °C/],
    ["temperatura", { temperatura_c: 22.6 }, /Temperatura 22,6 °C, por encima de 22,5 °C/],
    ["co2", { co2_ppm: 801 }, /CO₂ 801 ppm, por encima del máximo de 800 ppm/],
  ] as const)("%s fuera de consigna (%o): salta a los 30 min y se resuelve al volver", async (regla, cambios, texto) => {
    expect(CONSIGNAS_DE_FABRICA).toMatchObject({
      humedad: { objetivo_pct: 90, banda_pct: 5 },
      temperatura: { objetivo_c: 21, banda_c: 1.5 },
      co2: { maximo_ppm: 800 },
    });
    const motor = motorCon();
    await vuelta(motor, estadoBueno());
    await durante(motor, 30 * MIN, () => estadoBueno(cambios));
    expect(activas()).toEqual([]);
    await vuelta(motor, estadoBueno(cambios));
    expect(reglas()).toEqual([regla]);
    expect(activas()[0].mensaje).toMatch(texto);
    expect(activas()[0].gravedad).toBe("aviso");
    await vuelta(motor, estadoBueno());
    expect(activas()).toEqual([]);
    expect(resueltas()).toMatchObject([{ regla, estado: "resuelta" }]);
  });

  it("en el borde de la banda y en el máximo de CO₂ no hay alerta", async () => {
    const motor = motorCon();
    await durante(motor, 40 * MIN, () => estadoBueno({ humedad_pct: 85, temperatura_c: 22.5, co2_ppm: 800 }));
    expect(activas()).toEqual([]);
  });

  it("volver a consigna un momento reinicia la espera", async () => {
    const motor = motorCon();
    await durante(motor, 20 * MIN, () => estadoBueno({ humedad_pct: 70 }));
    await vuelta(motor, estadoBueno());
    await durante(motor, 20 * MIN, () => estadoBueno({ humedad_pct: 70 }));
    expect(activas()).toEqual([]);
    await durante(motor, 10 * MIN + 10_000, () => estadoBueno({ humedad_pct: 70 }));
    expect(reglas()).toEqual(["humedad"]);
  });

  it("sin lectura o sin conexión, una alerta de consigna no se da por resuelta", async () => {
    const motor = motorCon();
    await durante(motor, 31 * MIN, () => estadoBueno({ humedad_pct: 70 }));
    expect(reglas()).toEqual(["humedad"]);
    await vuelta(motor, estadoBueno({ humedad_pct: null }));
    expect(reglas()).toEqual(["humedad"]);
    await durante(motor, 6 * MIN, () => null);
    expect(reglas().sort()).toEqual(["desconectada", "humedad"]);
    await vuelta(motor, estadoBueno());
    expect(activas()).toEqual([]);
  });

  it("el tiempo en pausa de mantenimiento no cuenta para las alertas de consigna", async () => {
    const enPausa = (cambios: Partial<EstadoEstacion["control"]>) => ({
      ...estadoBueno(cambios),
      pausa: { activa: true, restante_s: 600 },
    });
    const motor = motorCon();
    // 20 min fuera de consigna, 30 min de pausa con la caja abierta y otros 20 min fuera.
    await durante(motor, 20 * MIN, () => estadoBueno({ humedad_pct: 70 }));
    await durante(motor, 30 * MIN, () => enPausa({ humedad_pct: 60, temperatura_c: 15, co2_ppm: 1500 }));
    expect(activas()).toEqual([]);
    await durante(motor, 20 * MIN, () => estadoBueno({ humedad_pct: 70 }));
    expect(activas()).toEqual([]);
    // La espera empieza de cero al terminar la pausa: salta a los 30 min de reanudar.
    await durante(motor, 10 * MIN + 10_000, () => estadoBueno({ humedad_pct: 70 }));
    expect(reglas()).toEqual(["humedad"]);

    // Una alerta que ya estaba activa no se resuelve por lo que se lea durante la pausa.
    await durante(motor, 10 * MIN, () => enPausa({ humedad_pct: 90 }));
    expect(reglas()).toEqual(["humedad"]);
    await vuelta(motor, estadoBueno());
    expect(activas()).toEqual([]);
  });

  it("actuador en tiempo máximo 3 veces en una hora: salta a la tercera y se resuelve al salir de la hora", async () => {
    const motor = motorCon();
    const maximo = (actuador: string) =>
      anotarEvento(
        estacion.id,
        { tipo: "tiempo_maximo", gravedad: "aviso", mensaje: "x", datos: { actuador, bloqueo_restante_s: 300 } },
        Math.floor(reloj / 1000),
        db,
      );
    await vuelta(motor, estadoBueno());
    maximo("atomizador_a");
    await durante(motor, 20 * MIN, estadoBueno);
    maximo("atomizador_a");
    maximo("calentador");
    await durante(motor, 20 * MIN, estadoBueno);
    expect(activas()).toEqual([]);
    maximo("atomizador_a");
    await vuelta(motor, estadoBueno());
    expect(reglas()).toEqual(["tiempo_maximo:atomizador_a"]);
    expect(activas()[0].mensaje).toMatch(/^Atomizador A ha llegado a su tiempo máximo encendido 3 veces en 1 h/);
    // El primero sale de la ventana de una hora a los 60 min de anotarse.
    await durante(motor, 19 * MIN, estadoBueno);
    expect(reglas()).toEqual(["tiempo_maximo:atomizador_a"]);
    await durante(motor, 2 * MIN, estadoBueno);
    expect(activas()).toEqual([]);
    expect(resueltas()).toMatchObject([{ regla: "tiempo_maximo", clave: "atomizador_a" }]);
  });

  it("tiempo máximo una y otra vez de una salida añadida: con su nombre y lo que hace", async () => {
    const motor = motorCon();
    const conLuz = () => {
      const e = estadoBueno();
      e.actuadores.luz = { instalado: true, encendido: true, motivo: "horario", encendido_s: 0, bloqueo_restante_s: 0, funcion: "luz" };
      return e;
    };
    for (let i = 0; i < 3; i++) {
      anotarEvento(
        estacion.id,
        { tipo: "tiempo_maximo", gravedad: "aviso", mensaje: "x", datos: { actuador: "luz", bloqueo_restante_s: 300 } },
        Math.floor(reloj / 1000),
        db,
      );
      await durante(motor, 5 * MIN, conLuz);
    }
    expect(reglas()).toEqual(["tiempo_maximo:luz"]);
    expect(activas()[0].titulo).toBe("luz en tiempo máximo una y otra vez");
    expect(activas()[0].mensaje).toMatch(/^Luz ha llegado a su tiempo máximo encendido 3 veces en 1 h: la luz no se apaga a su hora/);
  });

  it("reinicios repetidos: más de 3 arranques en 24 h; salta al cuarto, se resuelve al salir de la ventana", async () => {
    const motor = motorCon();
    const arranque = (hace_ms = 0) =>
      anotarEvento(estacion.id, { tipo: "reinicio", gravedad: "aviso", mensaje: "x" }, Math.floor((reloj - hace_ms) / 1000), db);
    await vuelta(motor, estadoBueno());
    // Uno de hace 25 h no cuenta.
    arranque(25 * HORA);
    arranque(20 * HORA);
    arranque(10 * HORA);
    arranque();
    await vuelta(motor, estadoBueno());
    expect(activas()).toEqual([]);
    arranque();
    // Aunque la estación no responda: se mira en los eventos.
    await vuelta(motor, null);
    expect(activas()).toMatchObject([
      { regla: "reinicios_repetidos", gravedad: "aviso", titulo: "se reinicia una y otra vez" },
    ]);
    expect(activas()[0].mensaje).toMatch(/^La estación ha arrancado 4 veces en 24 h/);
    // El de hace 20 h sale de la ventana a las 4 h: quedan 3.
    await vuelta(motor, estadoBueno(), 4 * HORA + MIN);
    expect(activas()).toEqual([]);
    expect(resueltas()).toMatchObject([{ regla: "reinicios_repetidos" }]);
  });

  it("SETOPS_ALERTA_REINICIOS_VECES cambia el umbral y con «no» apaga la regla", async () => {
    expect(configuracionAlertas({ SETOPS_ALERTA_REINICIOS_VECES: "1" }).config.reiniciosVeces).toBe(1);
    expect(configuracionAlertas({ SETOPS_ALERTA_REINICIOS_VECES: "no" }).config.reiniciosVeces).toBeNull();
    const malo = configuracionAlertas({ SETOPS_ALERTA_REINICIOS_VECES: "2,5" });
    expect(malo.config.reiniciosVeces).toBe(3);
    expect(malo.avisos).toHaveLength(1);
    for (let i = 0; i < 2; i++) {
      anotarEvento(estacion.id, { tipo: "reinicio", gravedad: "aviso", mensaje: "x" }, Math.floor(reloj / 1000), db);
    }
    await vuelta(motorCon({ env: { SETOPS_ALERTA_REINICIOS_VECES: "1" } }), estadoBueno());
    expect(reglas()).toEqual(["reinicios_repetidos"]);
    await vuelta(motorCon({ env: { SETOPS_ALERTA_REINICIOS_VECES: "no" } }), estadoBueno());
    expect(activas()).toEqual([]);
  });

  it.each([
    ["perro_guardian", "reinicio por perro guardián"],
    ["caida_tension", "reinicio por caída de tensión"],
  ])("reinicio por %s: salta al verlo y se resuelve cuando aguanta 30 min en marcha", async (motivo, titulo) => {
    const motor = motorCon();
    const reiniciada = (uptime_s: number) => {
      const e = estadoBueno();
      e.uptime_s = uptime_s;
      e.diagnostico = { ...e.diagnostico!, motivo_reinicio: motivo };
      return e;
    };
    await vuelta(motor, estadoBueno());
    expect(activas()).toEqual([]);
    await vuelta(motor, reiniciada(8));
    expect(activas()).toMatchObject([{ regla: "reinicio", gravedad: "grave", titulo }]);
    await vuelta(motor, reiniciada(1790));
    expect(reglas()).toEqual(["reinicio"]);
    await vuelta(motor, reiniciada(1800));
    expect(activas()).toEqual([]);
    expect(resueltas()).toHaveLength(1);
  });

  it("un reinicio normal, o un firmware sin diagnóstico, no da alerta", async () => {
    const motor = motorCon();
    const e = estadoBueno();
    e.uptime_s = 5;
    await vuelta(motor, e);
    const sinDiagnostico = estadoBueno();
    sinDiagnostico.uptime_s = 15;
    delete sinDiagnostico.diagnostico;
    await vuelta(motor, sinDiagnostico);
    expect(activas()).toEqual([]);
  });

  it("tras reiniciar la web, una alerta activa sigue activa si sigue mal y se resuelve si ya no", async () => {
    await durante(motorCon(), 31 * MIN, () => estadoBueno({ co2_ppm: 1500 }));
    expect(reglas()).toEqual(["co2"]);
    const otro = motorCon();
    await vuelta(otro, estadoBueno({ co2_ppm: 1500 }));
    expect(reglas()).toEqual(["co2"]);
    expect(resueltas()).toEqual([]);
    await vuelta(otro, estadoBueno());
    expect(activas()).toEqual([]);
  });

  it("al quitar la estación se borran sus alertas", async () => {
    const motor = motorCon();
    await durante(motor, 6 * MIN, () => null);
    expect(reglas()).toEqual(["desconectada"]);
    db.prepare("DELETE FROM estaciones WHERE id = ?").run(estacion.id);
    expect(db.prepare("SELECT COUNT(*) AS n FROM alertas").get()).toEqual({ n: 0 });
    motor.evaluar([], reloj);
  });
});

describe("configuración", () => {
  it("las esperas se cambian con SETOPS_ALERTA_* y una regla se apaga con «no»", async () => {
    const motor = motorCon({ env: { SETOPS_ALERTA_CONSIGNA_MIN: "2", SETOPS_ALERTA_DESCONEXION_MIN: "no" } });
    await durante(motor, 2 * MIN, () => estadoBueno({ humedad_pct: 70 }));
    expect(activas()).toEqual([]);
    await vuelta(motor, estadoBueno({ humedad_pct: 70 }));
    expect(reglas()).toEqual(["humedad"]);
    await durante(motor, 20 * MIN, () => null);
    expect(reglas()).toEqual(["humedad"]);
  });

  it("lee minutos, veces y horas, y avisa de lo que no vale sin repetir el valor", () => {
    const { config, avisos } = configuracionAlertas({
      SETOPS_ALERTA_DESCONEXION_MIN: "1,5",
      SETOPS_ALERTA_SENSOR_MIN: "0",
      SETOPS_ALERTA_CONSIGNA_MIN: "valor-raro",
      SETOPS_ALERTA_TIEMPO_MAXIMO_VECES: "5",
      SETOPS_ALERTA_TIEMPO_MAXIMO_VENTANA_MIN: "120",
      SETOPS_ALERTA_REINICIO_MIN: "no",
      SETOPS_ALERTA_REPETIR_H: "12",
    });
    expect(config).toEqual({
      desconexionMs: 90_000,
      sensorMs: 0,
      anticipadoMs: 5_400_000,
      consignaMs: 30 * MIN,
      tiempoMaximoVeces: 5,
      tiempoMaximoVentanaMs: 2 * HORA,
      reinicioMs: null,
      reiniciosVeces: 3,
      repetirMs: 12 * HORA,
      agruparMs: 75_000,
      topeHora: 20,
      congeladoMs: 45 * MIN,
      discrepanciaMs: 30 * MIN,
      contrasteMs: 30 * MIN,
      co2NoBajaMs: 30 * MIN,
      wifiMs: 30 * MIN,
      atomizadoresVeces: 2,
      sustratoMs: 30 * MIN,
      sustratoC: 30,
      bombaMs: 0,
      sinHoraMs: 15 * MIN,
      luzCortadaMs: 10 * MIN,
      luzMedidaMs: 15 * MIN,
      luzLux: 100,
      dliDias: 3,
      sueloMs: 30 * MIN,
      sueloPct: 30,
      aguaMs: 30 * MIN,
      aguaSinCalibrarMs: 60 * MIN,
      riegoMs: 0,
      co2ValvulaMs: 0,
    });
    expect(avisos).toHaveLength(1);
    expect(avisos[0]).toMatch(/^SETOPS_ALERTA_CONSIGNA_MIN /);
    expect(avisos[0]).not.toContain("valor-raro");
  });

  it("sin variables no hay canales; Telegram a medias o una dirección rara quedan apagados con aviso", () => {
    expect(canalesDesdeEntorno({})).toEqual({ canales: [], avisos: [] });
    const { canales, avisos } = canalesDesdeEntorno({
      SETOPS_NTFY_URL: "ftp://secreto.test/tema",
      SETOPS_TELEGRAM_TOKEN: "123:secreto",
    });
    expect(canales).toEqual([]);
    expect(avisos).toHaveLength(2);
    expect(avisos.join(" ")).not.toMatch(/secreto/);
    expect(canalesDesdeEntorno(ENTORNO_CANALES).canales.map((c) => c.nombre)).toEqual(["ntfy", "webhook", "telegram"]);
  });
});

describe("anomalías", () => {
  type Lectura = {
    humedad_pct?: number | null;
    temperatura_c?: number | null;
    co2_ppm?: number | null;
    atomizador_a_on?: number | null;
    atomizador_b_on?: number | null;
    ventilador_on?: number | null;
    calentador_on?: number | null;
    hr_objetivo_pct?: number | null;
    /** Una salida añadida en ese minuto (`actividad_salidas`). */
    extra?: { salida: string; funcion: string; fraccion: number };
  };

  /** Guarda una lectura por minuto, como las del recolector, con valores normales salvo lo que se pida. */
  function lectura(ts_ms: number, l: Lectura = {}) {
    const v = {
      humedad_pct: 90,
      temperatura_c: 21,
      co2_ppm: 700,
      atomizador_a_on: 0,
      atomizador_b_on: 0,
      ventilador_on: 0,
      calentador_on: 0,
      hr_objetivo_pct: 90,
      ...l,
    };
    db.prepare(
      `INSERT INTO lecturas (estacion_id, ts, humedad_pct, temperatura_c, co2_ppm, atomizador_a_on, atomizador_b_on,
                             ventilador_on, calentador_on, hr_objetivo_pct)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ).run(
      estacion.id,
      Math.floor(ts_ms / 1000),
      v.humedad_pct,
      v.temperatura_c,
      v.co2_ppm,
      v.atomizador_a_on,
      v.atomizador_b_on,
      v.ventilador_on,
      v.calentador_on,
      v.hr_objetivo_pct,
    );
    if (l.extra) {
      db.prepare("INSERT INTO actividad_salidas (estacion_id, ts, salida, funcion, fraccion) VALUES (?, ?, ?, ?, ?)").run(
        estacion.id,
        Math.floor(ts_ms / 1000),
        l.extra.salida,
        l.extra.funcion,
        l.extra.fraccion,
      );
    }
  }

  /** Pasan `minutos`: una lectura guardada y una vuelta del motor en cada uno. `de(i)` da la del minuto i. */
  async function minutos(motor: MotorAlertas, cuantos: number, de: (i: number) => Lectura, estado = estadoBueno) {
    for (let i = 0; i < cuantos; i++) {
      lectura(reloj + MIN, de(i));
      await vuelta(motor, estado(), MIN);
    }
  }

  /** Lecturas ya guardadas de los `cuantos` minutos anteriores a `hasta` (sin mover el reloj). */
  function historia(hasta: number, cuantos: number, de: (i: number) => Lectura) {
    for (let i = 0; i < cuantos; i++) lectura(hasta - (cuantos - 1 - i) * MIN, de(i));
  }

  /** Valores que se mueven, como los de un sensor vivo. */
  const viva = (i: number): Lectura => ({ humedad_pct: 90 + (i % 3) * 0.1, temperatura_c: 21 + (i % 2) * 0.1 });

  it("sensor congelado: la humedad repite el mismo valor 45 min con los atomizadores encendidos", async () => {
    const motor = motorCon();
    // Caso normal: atomizadores a ratos y una humedad que se mueve.
    await minutos(motor, 60, (i) => ({ ...viva(i), atomizador_a_on: i % 5 === 0 ? 0.5 : 0 }));
    expect(activas()).toEqual([]);
    // El mismo valor exacto sin ningún actuador de humedad encendido tampoco es alerta (aire quieto).
    await minutos(motor, 60, (i) => ({ humedad_pct: 88.4, temperatura_c: 21 + (i % 2) * 0.1 }));
    expect(activas()).toEqual([]);
    // Congelada con el atomizador trabajando: salta cuando toda la ventana es el mismo valor.
    await minutos(motor, 44, () => ({ humedad_pct: 88.4, atomizador_b_on: 0.3 }));
    expect(reglas()).toEqual(["sensor_congelado:humedad"]);
    expect(activas()[0]).toMatchObject({ gravedad: "aviso", titulo: "humedad congelada: el sensor repite el mismo valor" });
    expect(activas()[0].mensaje).toMatch(/lleva 45 min en 88,4 % exactos/);
    // Vuelve a moverse: resuelta.
    await minutos(motor, 1, () => ({ humedad_pct: 88.6, atomizador_b_on: 0.3 }));
    expect(activas()).toEqual([]);
    expect(resueltas()).toMatchObject([{ regla: "sensor_congelado", clave: "humedad", estado: "resuelta" }]);
  });

  it("sensor congelado: la temperatura, con el calentador; una lectura sin valor no cuenta como congelada", async () => {
    const motor = motorCon();
    await minutos(motor, 45, (i) => ({ ...viva(i), temperatura_c: 19.8, calentador_on: 1 }));
    expect(reglas()).toEqual(["sensor_congelado:temperatura"]);
    // Sensor caído (sin valor): eso es de la regla de fallo de sensor, no de esta.
    await minutos(motor, 1, (i) => ({ ...viva(i), temperatura_c: null, calentador_on: 1 }));
    expect(activas()).toEqual([]);
  });

  it("sensor congelado: con menos lecturas que la ventana no salta, y la ventana se cambia con su variable", async () => {
    const motor = motorCon();
    await minutos(motor, 30, () => ({ humedad_pct: 88.4, atomizador_a_on: 1 }));
    expect(activas()).toEqual([]);
    const corto = motorCon({ env: { SETOPS_ALERTA_CONGELADO_MIN: "20" } });
    await vuelta(corto, estadoBueno());
    expect(reglas()).toEqual(["sensor_congelado:humedad"]);
  });

  it("los sensores discrepan: más de 3 °C entre el SHT45 y el SCD40 durante 30 min; la humedad no se compara", async () => {
    const con = (tSht: number, tScd: number, hScd = 90) => () => {
      const e = estadoBueno();
      e.sensores.sht45 = { ...e.sensores.sht45, ok: true, temperatura_c: tSht, humedad_pct: 95 };
      e.sensores.scd40 = { ...e.sensores.scd40, ok: true, temperatura_c: tScd, humedad_pct: hScd };
      return e;
    };
    const motor = motorCon();
    // Normal: 3 °C justos o una humedad muy distinta no son discrepancia.
    await durante(motor, 40 * MIN, con(21, 24, 60));
    expect(activas()).toEqual([]);
    await durante(motor, 30 * MIN, con(21, 24.5));
    expect(activas()).toEqual([]);
    await vuelta(motor, con(21, 24.5)());
    expect(reglas()).toEqual(["sensores_discrepan"]);
    expect(activas()[0]).toMatchObject({ gravedad: "aviso" });
    expect(activas()[0].mensaje).toMatch(/SHT45 da 21 °C y el SCD40 24,5 °C: se llevan 3,5 °C/);
    // Con un sensor caído no hay con qué comparar: ni se resuelve ni se repite la cuenta.
    const caido = con(21, 24.5)();
    caido.sensores.scd40.ok = false;
    await vuelta(motor, caido);
    expect(reglas()).toEqual(["sensores_discrepan"]);
    await vuelta(motor, con(21, 22)());
    expect(activas()).toEqual([]);
    expect(resueltas()).toMatchObject([{ regla: "sensores_discrepan", estado: "resuelta" }]);
  });

  it("los sensores discrepan: volver a coincidir un momento reinicia la espera", async () => {
    const con = (tScd: number) => () => {
      const e = estadoBueno();
      e.sensores.sht45 = { ...e.sensores.sht45, ok: true, temperatura_c: 21 };
      e.sensores.scd40 = { ...e.sensores.scd40, ok: true, temperatura_c: tScd };
      return e;
    };
    const motor = motorCon();
    await durante(motor, 29 * MIN, con(17));
    await vuelta(motor, con(21)());
    await durante(motor, 29 * MIN, con(17));
    expect(activas()).toEqual([]);
  });

  it("CO₂ que no baja: ventilador encendido más del 80 % de 30 min sin que el CO₂ baje 50 ppm", async () => {
    const motor = motorCon();
    // Normal: el ventilador casi siempre encendido y el CO₂ bajando.
    await minutos(motor, 40, (i) => ({ ...viva(i), co2_ppm: 1500 - i * 10, ventilador_on: 1 }));
    expect(activas()).toEqual([]);
    // Normal: el CO₂ no baja, pero el ventilador solo ha estado encendido la mitad del tiempo.
    await minutos(motor, 40, (i) => ({ ...viva(i), co2_ppm: 1100, ventilador_on: 0.5 }));
    expect(activas()).toEqual([]);
    // Ventilador al 90 % y el CO₂ clavado: salta cuando la media de los 30 min pasa del 80 %
    // (con 22 min al 90 % y 8 al 50 % es el 79 %; con 23, el 81 %).
    await minutos(motor, 22, (i) => ({ ...viva(i), co2_ppm: 1100 + (i % 2) * 5, ventilador_on: 0.9 }));
    expect(activas()).toEqual([]);
    await minutos(motor, 1, (i) => ({ ...viva(i), co2_ppm: 1100 + (i % 2) * 5, ventilador_on: 0.9 }));
    expect(reglas()).toEqual(["co2_no_baja"]);
    expect(activas()[0]).toMatchObject({ gravedad: "aviso", titulo: "el CO₂ no baja con el ventilador encendido" });
    expect(activas()[0].mensaje).toMatch(/encendido el 81 % de los últimos 30 min/);
    // Empieza a bajar: resuelta.
    await minutos(motor, 6, (i) => ({ ...viva(i), co2_ppm: 1090 - i * 12, ventilador_on: 0.9 }));
    expect(activas()).toEqual([]);
    expect(resueltas()).toMatchObject([{ regla: "co2_no_baja", estado: "resuelta" }]);
  });

  it("por función: un atomizador añadido cuenta para el sensor congelado y uno de extracción para el CO₂ que no baja", async () => {
    const motor = motorCon();
    // Los de siempre apagados; el tercer atomizador trabajando y la humedad clavada.
    await minutos(motor, 45, () => ({ humedad_pct: 88.4, extra: { salida: "atomizador_c", funcion: "humedad", fraccion: 0.3 } }));
    expect(reglas()).toEqual(["sensor_congelado:humedad"]);
    // Un ventilador interior (recirculación) encendido no es de extracción: no cuenta.
    const otro = motorCon({ env: { SETOPS_ALERTA_CONGELADO_MIN: "no" } });
    await minutos(otro, 40, (i) => ({ ...viva(i), co2_ppm: 1100, extra: { salida: "ventilador_int", funcion: "recirculacion", fraccion: 1 } }));
    expect(reglas().filter((r) => r === "co2_no_baja")).toEqual([]);
    // Uno de extracción añadido, sí, aunque el de siempre esté apagado.
    await minutos(otro, 30, (i) => ({ ...viva(i), co2_ppm: 1100, extra: { salida: "ventilador_c", funcion: "extraccion", fraccion: 0.9 } }));
    expect(reglas()).toContain("co2_no_baja");
    expect(activas().find((a) => a.regla === "co2_no_baja")!.mensaje).toMatch(/^Los ventiladores de renovación han estado encendidos el 8\d % de los últimos 30 min/);
  });

  it("CO₂ que no baja: cerca del aire de fuera no puede bajar más y no es alerta; con pocas lecturas, tampoco", async () => {
    const motor = motorCon();
    await minutos(motor, 40, (i) => ({ ...viva(i), co2_ppm: 480, ventilador_on: 1 }));
    expect(activas()).toEqual([]);
    const otro = motorCon();
    db.exec("DELETE FROM lecturas");
    await minutos(otro, 20, (i) => ({ ...viva(i), co2_ppm: 1100, ventilador_on: 1 }));
    expect(activas()).toEqual([]);
  });

  it("WiFi débil: por debajo de −80 dBm durante 30 min", async () => {
    const con = (rssi: number | null) => () => ({ ...estadoBueno(), wifi_rssi_dbm: rssi });
    const motor = motorCon();
    await durante(motor, 40 * MIN, con(-80));
    expect(activas()).toEqual([]);
    await durante(motor, 30 * MIN, con(-86));
    expect(activas()).toEqual([]);
    await vuelta(motor, con(-86)());
    expect(reglas()).toEqual(["wifi_debil"]);
    expect(activas()[0]).toMatchObject({ gravedad: "aviso", titulo: "señal WiFi débil" });
    expect(activas()[0].mensaje).toMatch(/-86 dBm, por debajo de -80 dBm/);
    // Sin dato de señal no hay veredicto; con buena señal, resuelta.
    await vuelta(motor, con(null)());
    expect(reglas()).toEqual(["wifi_debil"]);
    await vuelta(motor, con(-65)());
    expect(activas()).toEqual([]);
    expect(resueltas()).toMatchObject([{ regla: "wifi_debil", estado: "resuelta" }]);
  });

  /**
   * Siete días anteriores con los atomizadores encendidos `fraccion` del tiempo, de 4 h antes
   * a 8 h después de la hora de ahora: cubre las mismas 3 h aunque el test avance el reloj.
   */
  function semanaDeAtomizadores(fraccion: (dia: number) => number, consigna: (dia: number) => number = () => 90) {
    for (let dia = 1; dia <= 7; dia++) {
      historia(reloj + 8 * HORA - dia * 24 * HORA, 12 * 60, (i) => ({
        ...viva(i),
        atomizador_a_on: fraccion(dia),
        hr_objetivo_pct: consigna(dia),
      }));
    }
  }

  it("atomizadores forzados: más del doble que la mediana de las mismas 3 h de los 7 días anteriores", async () => {
    // Mediana de 0,1 × 180 = 18 min por tramo (un día raro no la mueve).
    semanaDeAtomizadores((dia) => (dia === 3 ? 0.9 : 0.1));
    const motor = motorCon();
    // Normal: hoy trabajan algo más, sin llegar al doble.
    historia(reloj, 120, (i) => ({ ...viva(i), atomizador_a_on: 0.15 }));
    await minutos(motor, 60, (i) => ({ ...viva(i), atomizador_a_on: 0.15 }));
    expect(activas()).toEqual([]);
    // Ahora no paran: en cuanto las últimas 3 h suman más de 36 min, salta.
    await minutos(motor, 60, (i) => ({ ...viva(i), atomizador_a_on: 0.6 }));
    expect(reglas()).toEqual(["atomizadores_forzados"]);
    expect(activas()[0]).toMatchObject({ gravedad: "aviso", titulo: "los atomizadores trabajan mucho más de lo habitual" });
    expect(activas()[0].mensaje).toMatch(/frente a 18 min de mediana a esta hora en los 7 días anteriores con la misma consigna de humedad \(90 %\)/);
    // Vuelven a lo de siempre: resuelta cuando la ventana deja de pasar del doble.
    await minutos(motor, 180, (i) => ({ ...viva(i), atomizador_a_on: 0.1 }));
    expect(activas()).toEqual([]);
    expect(resueltas()).toMatchObject([{ regla: "atomizadores_forzados", estado: "resuelta" }]);
  });

  it("atomizadores forzados: no compara con días de otra consigna ni salta sin días bastantes", async () => {
    // Solo dos días con la consigna de hoy (90 %): no hay mediana que valga.
    semanaDeAtomizadores(() => 0.1, (dia) => (dia <= 2 ? 90 : 85));
    const motor = motorCon();
    historia(reloj, 179, (i) => ({ ...viva(i), atomizador_a_on: 0.8 }));
    await minutos(motor, 1, (i) => ({ ...viva(i), atomizador_a_on: 0.8 }));
    expect(activas()).toEqual([]);
    // Sin ningún día anterior (estación recién dada de alta), tampoco.
    db.exec("DELETE FROM lecturas");
    historia(reloj, 179, (i) => ({ ...viva(i), atomizador_a_on: 0.8 }));
    await minutos(motor, 1, (i) => ({ ...viva(i), atomizador_a_on: 0.8 }));
    expect(activas()).toEqual([]);
  });

  it("atomizadores forzados: el factor se cambia con su variable", async () => {
    semanaDeAtomizadores(() => 0.1);
    historia(reloj, 179, (i) => ({ ...viva(i), atomizador_a_on: 0.25 }));
    lectura(reloj + MIN, { atomizador_a_on: 0.25 });
    await vuelta(motorCon({ env: { SETOPS_ALERTA_ATOMIZADORES_VECES: "3" } }), estadoBueno(), MIN);
    expect(activas()).toEqual([]);
    await vuelta(motorCon(), estadoBueno(), MIN);
    expect(reglas()).toEqual(["atomizadores_forzados"]);
  });

  it("las reglas que leen lecturas se evalúan como mucho una vez por minuto y estación", async () => {
    const motor = motorCon();
    historia(reloj, 45, () => ({ humedad_pct: 88.4, atomizador_a_on: 1 }));
    const preparar = vi.spyOn(db, "prepare");
    const consultas = () => preparar.mock.calls.filter(([sql]) => /FROM lecturas/.test(String(sql))).length;
    await vuelta(motor, estadoBueno());
    expect(reglas()).toEqual(["sensor_congelado:humedad"]);
    const primera = consultas();
    expect(primera).toBeGreaterThan(0);
    // Cinco vueltas más de 10 s: ninguna consulta nueva y la alerta sigue activa.
    for (let i = 0; i < 5; i++) await vuelta(motor, estadoBueno());
    expect(consultas()).toBe(primera);
    expect(reglas()).toEqual(["sensor_congelado:humedad"]);
    // Al cumplirse el minuto se vuelven a leer.
    await vuelta(motor, estadoBueno());
    expect(consultas()).toBe(primera * 2);
  });

  it("con la estación desconectada no se evalúan ni se resuelven", async () => {
    const motor = motorCon({ config: { desconexionMs: null } });
    await minutos(motor, 45, () => ({ humedad_pct: 88.4, atomizador_a_on: 1 }));
    expect(reglas()).toEqual(["sensor_congelado:humedad"]);
    // Sin respuesta y sin lecturas nuevas: la ventana se vacía, pero la alerta sigue.
    await durante(motor, 60 * MIN, () => null);
    expect(reglas()).toEqual(["sensor_congelado:humedad"]);
    // Tampoco salta nada nuevo mientras no responde, aunque las lecturas guardadas lo cumplan.
    historia(reloj, 45, () => ({ humedad_pct: 88.4, temperatura_c: 19.8, calentador_on: 1, atomizador_a_on: 1 }));
    await vuelta(motor, null);
    expect(reglas()).toEqual(["sensor_congelado:humedad"]);
    await vuelta(motor, estadoBueno());
    expect(reglas().sort()).toEqual(["sensor_congelado:humedad", "sensor_congelado:temperatura"]);
  });

  it("con la caja fuera de servicio se resuelven las que dependen de un actuador; las otras dos siguen", async () => {
    const debil = () => ({ ...estadoBueno(), wifi_rssi_dbm: -90 });
    const motor = motorCon({ config: { wifiMs: 0 } });
    await minutos(motor, 45, () => ({ humedad_pct: 88.4, atomizador_a_on: 1 }), debil);
    expect(reglas().sort()).toEqual(["sensor_congelado:humedad", "wifi_debil"]);
    await vuelta(motor, { ...debil(), fuera_de_servicio: true });
    expect(reglas()).toEqual(["wifi_debil"]);
  });

  it.each([
    ["SETOPS_ALERTA_CONGELADO_MIN", "sensor_congelado:humedad"],
    ["SETOPS_ALERTA_DISCREPANCIA_MIN", "sensores_discrepan"],
    ["SETOPS_ALERTA_CO2_NO_BAJA_MIN", "co2_no_baja"],
    ["SETOPS_ALERTA_WIFI_MIN", "wifi_debil"],
    ["SETOPS_ALERTA_ATOMIZADORES_VECES", "atomizadores_forzados"],
  ])("con %s=no la regla no salta, y lo que tuviera activo se resuelve", async (variable, regla) => {
    // Un estado y unas lecturas que cumplen las cinco a la vez.
    const malo = () => {
      const e = { ...estadoBueno(), wifi_rssi_dbm: -90 };
      e.sensores.sht45 = { ...e.sensores.sht45, ok: true, temperatura_c: 21 };
      e.sensores.scd40 = { ...e.sensores.scd40, ok: true, temperatura_c: 26 };
      return e;
    };
    semanaDeAtomizadores(() => 0.1);
    historia(reloj, 180, () => ({ humedad_pct: 88.4, co2_ppm: 1100, ventilador_on: 1, atomizador_a_on: 0.9 }));
    const todas = motorCon({ config: { discrepanciaMs: 0, wifiMs: 0 } });
    await vuelta(todas, malo(), 0);
    expect(reglas().sort()).toEqual(
      ["atomizadores_forzados", "co2_no_baja", "sensor_congelado:humedad", "sensores_discrepan", "wifi_debil"].sort(),
    );
    // Las esperas de las otras siguen a cero, pero por variable: `config` pisaría el «no».
    const sinEsa = motorCon({
      env: { SETOPS_ALERTA_DISCREPANCIA_MIN: "0", SETOPS_ALERTA_WIFI_MIN: "0", [variable]: "no" },
    });
    expect(sinEsa.avisos).toEqual([]);
    await vuelta(sinEsa, malo(), 0);
    expect(reglas()).not.toContain(regla);
    expect(reglas()).toHaveLength(4);
    expect(resueltas().map((a) => (a.clave ? `${a.regla}:${a.clave}` : a.regla))).toEqual([regla]);
  });

  it("un valor que no vale en su variable deja el de por defecto y avisa, sin repetir el valor", () => {
    const { config, avisos } = configuracionAlertas({
      SETOPS_ALERTA_CONGELADO_MIN: "2",
      SETOPS_ALERTA_DISCREPANCIA_MIN: "media-hora",
      SETOPS_ALERTA_CO2_NO_BAJA_MIN: "-5",
      SETOPS_ALERTA_WIFI_MIN: "x9",
      SETOPS_ALERTA_ATOMIZADORES_VECES: "1",
    });
    expect(config).toMatchObject({
      congeladoMs: 45 * MIN,
      discrepanciaMs: 30 * MIN,
      contrasteMs: 30 * MIN,
      co2NoBajaMs: 30 * MIN,
      wifiMs: 30 * MIN,
      atomizadoresVeces: 2,
    });
    expect(avisos.map((a) => a.split(" ")[0])).toEqual([
      "SETOPS_ALERTA_CONGELADO_MIN",
      "SETOPS_ALERTA_DISCREPANCIA_MIN",
      "SETOPS_ALERTA_CO2_NO_BAJA_MIN",
      "SETOPS_ALERTA_WIFI_MIN",
      "SETOPS_ALERTA_ATOMIZADORES_VECES",
    ]);
    for (const aviso of avisos) expect(aviso).toMatch(/no es un valor válido: se usa el de por defecto/);
    expect(avisos.join(" ")).not.toMatch(/media-hora|x9/);
    // Y los que valen se leen: minutos con decimales y un factor con coma.
    expect(
      configuracionAlertas({
        SETOPS_ALERTA_CONGELADO_MIN: "60",
        SETOPS_ALERTA_DISCREPANCIA_MIN: "0",
        SETOPS_ALERTA_CO2_NO_BAJA_MIN: "20",
        SETOPS_ALERTA_WIFI_MIN: "12,5",
        SETOPS_ALERTA_ATOMIZADORES_VECES: "2,5",
      }).config,
    ).toMatchObject({ congeladoMs: HORA, discrepanciaMs: 0, co2NoBajaMs: 20 * MIN, wifiMs: 12.5 * MIN, atomizadoresVeces: 2.5 });
  });
});

describe("notificaciones", () => {
  /** Lleva la estación a una alerta de humedad recién activada (30 min fuera de consigna). */
  const activarHumedad = (motor: MotorAlertas) =>
    durante(motor, 30 * MIN + 10_000, () => estadoBueno({ humedad_pct: 70 }));

  it("sin ninguna variable de canal no sale ninguna petición, y la alerta se ve igual", async () => {
    const global_ = vi.spyOn(globalThis, "fetch").mockRejectedValue(new Error("no debería llamarse"));
    const motor = motorCon({ env: {} });
    expect(motor.canales()).toEqual([]);
    await activarHumedad(motor);
    expect(reglas()).toEqual(["humedad"]);
    await durante(motor, 7 * HORA, () => estadoBueno({ humedad_pct: 70 }));
    await vuelta(motor, estadoBueno());
    expect(resueltas()).toHaveLength(1);
    expect(await motor.probar()).toEqual([]);
    expect(global_).not.toHaveBeenCalled();
    expect(db.prepare("SELECT COUNT(*) AS n FROM alertas WHERE aviso_pendiente IS NOT NULL").get()).toEqual({ n: 0 });
  });

  it("cada canal recibe el cuerpo esperado al activarse la alerta", async () => {
    const { fetch, peticiones } = fetchSimulado();
    const motor = motorCon({ env: ENTORNO_CANALES, fetch });
    await activarHumedad(motor);
    expect(peticiones).toHaveLength(3);
    const [ntfy, webhook, telegram] = peticiones;
    const mensaje = "Humedad 70 %, por debajo de 85 % (consigna 90 ± 5 %).";

    expect(ntfy).toMatchObject({ url: "https://ntfy.ejemplo.test/setops-secreto", metodo: "POST", cuerpo: mensaje });
    expect(ntfy.cabeceras).toMatchObject({
      title: "caja1: humedad fuera de consigna",
      priority: "default",
      tags: "warning",
      "content-type": "text/plain; charset=utf-8",
    });

    expect(webhook).toMatchObject({ url: "http://10.0.0.5:9000/gancho?clave=secreta", metodo: "POST" });
    expect(webhook.cabeceras["content-type"]).toBe("application/json; charset=utf-8");
    const alerta = activas()[0];
    expect(JSON.parse(webhook.cuerpo)).toEqual({
      origen: "setops",
      tipo: "activada",
      gravedad: "aviso",
      titulo: "caja1: humedad fuera de consigna",
      mensaje,
      ts: new Date(reloj).toISOString(),
      alerta: {
        id: alerta.id,
        regla: "humedad",
        clave: "",
        estado: "activa",
        desde: new Date(INICIO + 10_000).toISOString(),
        activada_en: new Date(INICIO + 30 * MIN + 10_000).toISOString(),
        resuelta_en: null,
      },
      estacion: { id: estacion.id, nombre: "caja1", mac: estacion.mac, direccion: "10.0.0.9" },
    });

    expect(telegram).toMatchObject({ url: "https://api.telegram.org/bot123456:ABC-secreto/sendMessage", metodo: "POST" });
    expect(JSON.parse(telegram.cuerpo)).toEqual({
      chat_id: "-100200300",
      text: `caja1: humedad fuera de consigna\n${mensaje}`,
      disable_web_page_preview: true,
    });
  });

  it("ntfy: título con caracteres no ASCII en RFC 2047, prioridad alta si es grave y credenciales fuera de la dirección", async () => {
    const { fetch, peticiones } = fetchSimulado();
    const motor = motorCon({ env: { SETOPS_NTFY_URL: "https://ana:cl%40ve@ntfy.ejemplo.test/setops" }, fetch });
    await durante(motor, 6 * MIN, () => null);
    expect(peticiones).toHaveLength(1);
    const [p] = peticiones;
    expect(p.url).toBe("https://ntfy.ejemplo.test/setops");
    expect(p.cabeceras.authorization).toBe(`Basic ${Buffer.from("ana:cl@ve").toString("base64")}`);
    expect(p.cabeceras.title).toBe(`=?UTF-8?B?${Buffer.from("caja1: sin conexión").toString("base64")}?=`);
    expect(p.cabeceras).toMatchObject({ priority: "high", tags: "rotating_light" });
    expect(p.cuerpo).toBe("La estación no responde: sin respuesta.");
  });

  it("una alerta activa no se vuelve a notificar antes de 6 h, sí a las 6 h y sí al resolverse", async () => {
    const { fetch, peticiones } = fetchSimulado();
    const motor = motorCon({ env: { SETOPS_WEBHOOK_URL: "http://10.0.0.5/gancho" }, fetch });
    const tipos = () => peticiones.map((p) => (JSON.parse(p.cuerpo) as { tipo: string }).tipo);
    await activarHumedad(motor);
    expect(tipos()).toEqual(["activada"]);
    const notificada = reloj;

    await durante(motor, 6 * HORA - 10_000, () => estadoBueno({ humedad_pct: 71 }));
    expect(reloj).toBe(notificada + 6 * HORA - 10_000);
    expect(tipos()).toEqual(["activada"]);

    await vuelta(motor, estadoBueno({ humedad_pct: 72 }));
    expect(tipos()).toEqual(["activada", "recordatorio"]);
    const recordatorio = JSON.parse(peticiones[1].cuerpo) as { titulo: string; mensaje: string };
    expect(recordatorio.titulo).toBe("caja1: sigue — humedad fuera de consigna");
    // El recordatorio lleva el valor de ahora, no el de cuando se activó.
    expect(recordatorio.mensaje).toMatch(/^Humedad 72 %, .* Sigue así desde hace 6 h 30 min\.$/);

    await durante(motor, 2 * HORA, () => estadoBueno({ humedad_pct: 72 }));
    expect(tipos()).toEqual(["activada", "recordatorio"]);

    await vuelta(motor, estadoBueno());
    expect(tipos()).toEqual(["activada", "recordatorio", "resuelta"]);
    const resuelta = JSON.parse(peticiones[2].cuerpo) as { titulo: string; mensaje: string; alerta: Alerta };
    expect(resuelta.titulo).toBe("caja1: resuelto — humedad fuera de consigna");
    expect(resuelta.mensaje).toMatch(/^Vuelve a la normalidad tras 8 h 30 min\. Era: Humedad 72 %/);
    expect(resuelta.alerta).toMatchObject({ estado: "resuelta", resuelta_en: new Date(reloj).toISOString() });

    await durante(motor, 7 * HORA, estadoBueno);
    expect(peticiones).toHaveLength(3);
  });

  it("un canal que falla no impide los demás; lo suyo se reintenta en la siguiente vuelta, sin repetir a los que ya lo tienen", async () => {
    let ntfyRoto = true;
    const { fetch, peticiones } = fetchSimulado((url) =>
      url.includes("ntfy") && ntfyRoto ? new Response("no", { status: 500 }) : new Response("ok"),
    );
    const motor = motorCon({ env: ENTORNO_CANALES, fetch });
    const a = (canal: string) => peticiones.filter((p) => p.url.includes(canal)).length;
    await activarHumedad(motor);
    expect([a("ntfy"), a("gancho"), a("telegram")]).toEqual([1, 1, 1]);
    expect(activas()[0]).toMatchObject({ aviso_pendiente: "activada", canales_hechos: '["webhook","telegram"]', notificada_en: null });
    expect(errores).toHaveBeenCalledTimes(1);

    // Siguiente vuelta: reintento solo a ntfy, que vuelve a fallar.
    await vuelta(motor, estadoBueno({ humedad_pct: 70 }));
    expect([a("ntfy"), a("gancho"), a("telegram")]).toEqual([2, 1, 1]);
    // A partir de ahí los reintentos se espacian (30 s): la vuelta siguiente no insiste.
    await vuelta(motor, estadoBueno({ humedad_pct: 70 }));
    expect(a("ntfy")).toBe(2);

    ntfyRoto = false;
    await vuelta(motor, estadoBueno({ humedad_pct: 70 }));
    expect(a("ntfy")).toBe(2);
    await vuelta(motor, estadoBueno({ humedad_pct: 70 }));
    expect([a("ntfy"), a("gancho"), a("telegram")]).toEqual([3, 1, 1]);
    expect(activas()[0]).toMatchObject({ aviso_pendiente: null, canales_hechos: null, notificada_en: Math.floor(reloj / 1000) });
  });

  it("los errores de envío no llevan al registro los valores de las variables", async () => {
    const red = Object.assign(new TypeError("fetch failed"), {
      cause: Object.assign(new Error("getaddrinfo ENOTFOUND ntfy.ejemplo.test"), { code: "ENOTFOUND" }),
    });
    const { fetch } = fetchSimulado((url) =>
      url.includes("ntfy") ? red : url.includes("telegram") ? new Response("no", { status: 401 }) : new DOMException("x", "TimeoutError"),
    );
    const motor = motorCon({ env: ENTORNO_CANALES, fetch });
    await activarHumedad(motor);
    const prueba = await motor.probar();
    expect(prueba).toEqual([
      { canal: "ntfy", ok: false, error: "no se pudo conectar (ENOTFOUND)" },
      { canal: "webhook", ok: false, error: "sin respuesta en 5 s" },
      { canal: "telegram", ok: false, error: "respondió HTTP 401" },
    ]);
    const registro = errores.mock.calls.map((c) => c.join(" ")).join("\n");
    expect(registro).toMatch(/no se ha podido notificar por ntfy \(intento 1\)/);
    // Lo que ve la web: el estado de cada canal en /sistema y los sucesos de /actividad.
    expect(motor.estadoCanales().map((e) => [e.canal, e.error])).toEqual([
      ["ntfy", "no se pudo conectar (ENOTFOUND)"],
      ["webhook", "sin respuesta en 5 s"],
      ["telegram", "respondió HTTP 401"],
    ]);
    const estado = JSON.stringify(motor.estadoCanales());
    const sucesos = JSON.stringify(db.prepare("SELECT mensaje, datos FROM sucesos_web").all());
    expect(sucesos).toContain("El canal telegram no entrega los avisos: respondió HTTP 401");
    for (const texto of [registro, estado, sucesos]) {
      for (const secreto of ["ntfy.ejemplo.test", "setops-secreto", "10.0.0.5", "clave=secreta", "ABC-secreto", "100200300"]) {
        expect(texto).not.toContain(secreto);
      }
    }
  });

  it("estadoCanales: sin envíos, el primer fallo de la racha a la actividad, los reintentos no, y la vuelta", async () => {
    let ntfyRoto = false;
    const { fetch } = fetchSimulado((url) => (url.includes("ntfy") && ntfyRoto ? new Response("no", { status: 502 }) : new Response("ok")));
    const motor = motorCon({ env: { SETOPS_NTFY_URL: ENTORNO_CANALES.SETOPS_NTFY_URL, SETOPS_WEBHOOK_URL: ENTORNO_CANALES.SETOPS_WEBHOOK_URL }, fetch });
    const sucesos = () => db.prepare("SELECT ts, tipo, gravedad, mensaje FROM sucesos_web ORDER BY id").all() as { ts: number; tipo: string; gravedad: string; mensaje: string }[];
    const sinEnvios = { ultimoOk: null, fallos: 0, fallandoDesde: null, error: null };
    const html = (envia: boolean) => renderToStaticMarkup(createElement(EstadoCanales, { estados: motor.estadoCanales(), envia, ahora_s: Math.floor(reloj / 1000) }));
    expect(html(true)).toContain("<strong>ntfy</strong>: sin envíos todavía.");
    // Si el proceso que pinta no es el que envía, lo dice en vez de un «sin envíos» que no sería verdad.
    expect(html(false)).toContain('data-estado-canales="otro-proceso"');
    expect(html(false)).not.toContain("sin envíos");
    expect(motor.estadoCanales()).toEqual([
      { canal: "ntfy", ...sinEnvios },
      { canal: "webhook", ...sinEnvios },
    ]);
    // La notificación de prueba no cuenta: da su resultado aparte.
    await motor.probar();
    expect(motor.estadoCanales()[0]).toMatchObject(sinEnvios);

    await activarHumedad(motor);
    const primerEnvio = reloj;
    expect(motor.estadoCanales()).toEqual([
      { canal: "ntfy", ultimoOk: primerEnvio, fallos: 0, fallandoDesde: null, error: null },
      { canal: "webhook", ultimoOk: primerEnvio, fallos: 0, fallandoDesde: null, error: null },
    ]);
    expect(sucesos()).toEqual([]);

    // ntfy deja de entregar: la resolución no le llega, y se reintenta varias veces.
    ntfyRoto = true;
    await vuelta(motor, estadoBueno());
    const caida = reloj;
    for (let i = 0; i < 5; i++) await vuelta(motor, estadoBueno(), MIN);
    const ntfy = motor.estadoCanales()[0];
    expect(ntfy).toMatchObject({ canal: "ntfy", ultimoOk: primerEnvio, fallandoDesde: caida, error: "respondió HTTP 502" });
    expect(ntfy.fallos).toBeGreaterThan(1);
    // En /sistema: falla, desde cuándo y por qué, con el aviso; el otro canal, bien.
    const pagina = () => renderToStaticMarkup(createElement(EstadoCanales, { estados: motor.estadoCanales(), envia: true, ahora_s: Math.floor(reloj / 1000) }));
    expect(pagina()).toMatch(
      new RegExp(`data-salud-canal="falla"[^>]*>.*<strong>ntfy</strong> falla desde hace 5 min: respondió HTTP 502 \\(${ntfy.fallos} intentos seguidos fallidos; último envío bueno hace 5 min\\)`),
    );
    expect(pagina()).toMatch(/role="status"[^>]*data-tono="aviso"|data-tono="aviso"[^>]*data-estado-canal="ntfy"/);
    expect(pagina()).toContain('data-salud-canal="bien"><strong>webhook</strong>: entrega bien (último envío hace 5 min).');
    expect(motor.estadoCanales()[1]).toMatchObject({ canal: "webhook", fallos: 0, fallandoDesde: null, ultimoOk: caida });
    // Solo el primer fallo de la racha va a la actividad.
    expect(sucesos()).toEqual([
      { ts: Math.floor(caida / 1000), tipo: "canal_fallo", gravedad: "aviso", mensaje: "El canal ntfy no entrega los avisos: respondió HTTP 502" },
    ]);

    // Vuelve: el estado lo dice y la actividad apunta la recuperación, una vez.
    ntfyRoto = false;
    await durante(motor, 15 * MIN, estadoBueno);
    const recuperado = motor.estadoCanales()[0];
    expect(recuperado).toMatchObject({ canal: "ntfy", fallos: 0, fallandoDesde: null, error: null });
    expect(recuperado.ultimoOk).toBeGreaterThan(caida);
    expect(pagina()).not.toContain("falla");
    expect(pagina()).toMatch(/<strong>ntfy<\/strong>: entrega bien \(último envío hace/);
    expect(sucesos().map((x) => x.tipo)).toEqual(["canal_fallo", "canal_recuperado"]);
    expect(sucesos()[1]).toMatchObject({ gravedad: "info", ts: Math.floor(recuperado.ultimoOk! / 1000) });
    expect(sucesos()[1].mensaje).toMatch(/^El canal ntfy vuelve a entregar los avisos tras \S+ (min|s) fallando \(\d+ intentos fallidos\)$/);

    // Y salen en el centro de actividad, con su nombre y el enlace a los canales.
    const actividad = listarActividad({ tipos: ["canal"] }, { limite: 50 }, db).entradas;
    expect(actividad.map((e) => [e.nombre, e.gravedad, e.enlace?.href])).toEqual([
      ["Canal de aviso recuperado", "info", "/sistema#alertas"],
      ["Canal de aviso caído", "aviso", "/sistema#alertas"],
    ]);

    // Un fallo nuevo, otra racha: otro suceso.
    ntfyRoto = true;
    reloj += HORA;
    await activarHumedad(motor);
    expect(sucesos().map((x) => x.tipo)).toEqual(["canal_fallo", "canal_recuperado", "canal_fallo"]);
  });

  it("un aviso que no se puede entregar en 24 h se abandona", async () => {
    const { fetch, peticiones } = fetchSimulado(() => new Response("no", { status: 503 }));
    const motor = motorCon({ env: { SETOPS_WEBHOOK_URL: "http://10.0.0.5/gancho" }, fetch, config: { repetirMs: null } });
    await activarHumedad(motor);
    for (let t = 0; t < 24 * HORA + 10 * MIN; t += 5 * MIN) await vuelta(motor, estadoBueno({ humedad_pct: 70 }), 5 * MIN);
    expect(activas()[0]).toMatchObject({ aviso_pendiente: null });
    const enviadas = peticiones.length;
    await durante(motor, HORA, () => estadoBueno({ humedad_pct: 70 }));
    expect(peticiones).toHaveLength(enviadas);
    // En la actividad: el primer fallo y el abandono, con la alerta y el canal, sin la dirección.
    const sucesos = db.prepare("SELECT tipo, gravedad, mensaje, datos FROM sucesos_web ORDER BY id").all() as {
      tipo: string;
      gravedad: string;
      mensaje: string;
      datos: string;
    }[];
    expect(sucesos.map((x) => [x.tipo, x.gravedad])).toEqual([
      ["canal_fallo", "aviso"],
      ["aviso_abandonado", "grave"],
    ]);
    expect(sucesos[1].mensaje).toBe(`Se abandona el aviso «activada» de «caja1: ${activas()[0].titulo}» tras 24 h sin poder entregarlo por webhook`);
    expect(JSON.parse(sucesos[1].datos)).toEqual({ alerta: activas()[0].id, aviso: "activada", canales: ["webhook"] });
    expect(JSON.stringify(sucesos)).not.toContain("10.0.0.5");
    expect(listarActividad({ tipos: ["canal"] }, { limite: 10 }, db).entradas[0]).toMatchObject({ nombre: "Aviso abandonado", gravedad: "grave" });
  });

  it("la notificación de prueba sale por todos los canales", async () => {
    const { fetch, peticiones } = fetchSimulado();
    const motor = motorCon({ env: ENTORNO_CANALES, fetch });
    expect(await motor.probar()).toEqual([
      { canal: "ntfy", ok: true, error: null },
      { canal: "webhook", ok: true, error: null },
      { canal: "telegram", ok: true, error: null },
    ]);
    expect(peticiones.map((p) => p.url)).toHaveLength(3);
    expect(peticiones[0].cabeceras).toMatchObject({
      title: `=?UTF-8?B?${Buffer.from("setops: notificación de prueba").toString("base64")}?=`,
      tags: "test_tube",
    });
    expect(JSON.parse(peticiones[1].cuerpo)).toMatchObject({ origen: "setops", tipo: "prueba", alerta: null, estacion: null });
  });
});

describe("con el recolector y el simulador", () => {
  it("el recolector alimenta al motor, y un canal caído o colgado no impide el sondeo ni el histórico", async () => {
    // La estación de los demás tests tiene una dirección inventada: aquí solo se sondea la simulada.
    db.prepare("DELETE FROM estaciones WHERE id = ?").run(estacion.id);
    const enMarcha = await arrancarSimulador({ nombre: "caja2", host: "127.0.0.1", reloj: false });
    try {
      const real = guardarEstacion(enMarcha.estacion.info(), `127.0.0.1:${enMarcha.puerto}`, "manual", db).estacion;
      let colgadas = 0;
      const { fetch, peticiones } = fetchSimulado((url) => (url.includes("ntfy") ? new Error("roto") : new Response("ok")));
      // El webhook no contesta nunca: solo lo corta el tiempo máximo de la petición.
      const cuelga = ((entrada: Parameters<typeof fetch>[0], init?: RequestInit) => {
        if (!String(entrada).includes("gancho")) return fetch(entrada, init);
        colgadas++;
        return new Promise<Response>((_, rechazar) => {
          init!.signal!.addEventListener("abort", () => rechazar(init!.signal!.reason as Error));
        });
      }) as typeof fetch;
      const motor = motorCon({
        env: { ...ENTORNO_CANALES, SETOPS_ALERTA_SENSOR_MIN: "1", SETOPS_ALERTA_DESCONEXION_MIN: "no" },
        fetch: cuelga,
        timeoutMs: 300,
      });
      const recolector = new Recolector({ db, ahora: () => reloj, alertas: motor });
      const sondeos = async (cuantos: number) => {
        for (let i = 0; i < cuantos; i++) {
          enMarcha.estacion.paso(10);
          reloj += 10_000;
          await recolector.vuelta();
          // Los avisos salen sin que la vuelta los espere: se les da un respiro para apuntarlos.
          await new Promise((r) => setTimeout(r, 5));
        }
      };
      await sondeos(2);
      enMarcha.estacion.fallar("sht45", true);
      await sondeos(5);
      expect(alertasActivas(real.id, db)).toEqual([]);
      await sondeos(3);
      expect(alertasActivas(real.id, db)).toMatchObject([{ regla: "fallo_sensor", clave: "sht45" }]);
      // ntfy falla y el webhook sigue colgado, pero Telegram ya tiene el aviso.
      expect(peticiones.filter((p) => p.url.includes("ntfy"))).toHaveLength(1);
      expect(colgadas).toBe(1);
      expect(peticiones.filter((p) => p.url.includes("telegram"))).toHaveLength(1);

      // Con ese envío aún colgado, el sondeo y el histórico siguen a su ritmo.
      await sondeos(12);
      expect(recolector.vivo(real.id)?.ultimaRespuesta).toBe(reloj);
      expect(ultimaLecturaGuardada(real.id, db)).toBeGreaterThan(Math.floor((reloj - 70_000) / 1000));
      expect(alertasActivas(real.id, db)[0]).toMatchObject({ aviso_pendiente: "activada", canales_hechos: '["telegram"]' });

      // Cuando el webhook agota su tiempo, el aviso queda pendiente para los dos que faltan.
      await new Promise((r) => setTimeout(r, 400));
      expect(errores.mock.calls.map((c) => String(c[0])).join("\n")).toMatch(/por webhook \(intento 1\): sin respuesta en 0 s/);

      enMarcha.estacion.fallar("sht45", false);
      await sondeos(1);
      expect(alertasActivas(real.id, db)).toEqual([]);
      expect(alertasResueltas(real.id, 5, db)).toHaveLength(1);
    } finally {
      await enMarcha.parar();
    }
  });
});
