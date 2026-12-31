// Identidad, refresco de la info, compatibilidad de la API y validación de respuestas
// de las estaciones (recolector, cliente y tabla `estaciones`).

import { DatabaseSync } from "node:sqlite";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { ClienteEstacion, ErrorEstacion, comprobarEstado } from "@/lib/api-estacion/cliente";
import { API_MINIMA, VERSION_API, apiCompatible } from "@/lib/api-estacion/tipos";
import { abrirBaseDeDatos } from "@/lib/db";
import { MIGRACIONES, aplicarMigraciones } from "@/lib/db/migraciones";
import {
  buscarEstacion,
  clienteDe,
  darDeAltaPorDireccion,
  esIncompatible,
  guardarEstacion,
  listarEstaciones,
  tieneCapacidad,
  type Estacion,
} from "@/lib/estaciones";
import { PERIODO_INFO_MS, Recolector, avisosDe, conexionDe } from "@/lib/recolector";
import {
  EstacionSimulada,
  arrancarSimulador,
  versionFirmwareSimulada,
  type SimuladorEnMarcha,
} from "../simulador/estacion-simulada";

// Respuestas JSON que se rompen a propósito campo a campo: sin tipo a propósito.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Crudo = Record<string, any>;

const INICIO = Date.UTC(2026, 11, 1, 10, 0, 0);

let sim: SimuladorEnMarcha;
let db: DatabaseSync;
let reloj: number;
let recolector: Recolector;
let estacion: Estacion;

beforeEach(async () => {
  sim = await arrancarSimulador({ nombre: "caja1", host: "127.0.0.1", reloj: false });
  // En consigna: recién arrancada se pasa un poco y saldría el aviso de condensación.
  sim.estacion.humedad_pct = 90;
  db = abrirBaseDeDatos(":memory:");
  estacion = guardarEstacion(sim.estacion.info(), `127.0.0.1:${sim.puerto}`, "manual", db).estacion;
  reloj = INICIO;
  recolector = new Recolector({ db, ahora: () => reloj });
});
afterEach(async () => {
  await sim.parar();
  db.close();
});

const lecturas = () => (db.prepare("SELECT COUNT(*) AS n FROM lecturas").get() as { n: number }).n;

/** fetch falso que responde con `cuerpos[ruta]` y apunta cada petición. */
function fetchFalso(cuerpos: Record<string, unknown>) {
  const peticiones: string[] = [];
  const f = (async (url: string | URL | Request, init?: RequestInit) => {
    const ruta = new URL(String(url)).pathname;
    peticiones.push(`${init?.method ?? "GET"} ${ruta}`);
    if (!(ruta in cuerpos)) return new Response(JSON.stringify({ error: { codigo: "no_encontrado", mensaje: ruta, detalles: [] } }), { status: 404 });
    return new Response(JSON.stringify(cuerpos[ruta]), { status: 200, headers: { "Content-Type": "application/json" } });
  }) as typeof fetch;
  return { f, peticiones };
}

describe("identidad", () => {
  it("si en la dirección responde otra MAC no guarda lecturas y avisa", async () => {
    const otra = await arrancarSimulador({ nombre: "caja9", host: "127.0.0.1", reloj: false });
    try {
      // La IP de caja1 ha pasado a otra estación (DHCP).
      db.prepare("UPDATE estaciones SET direccion = ? WHERE id = ?").run(`127.0.0.1:${otra.puerto}`, estacion.id);
      const movida = buscarEstacion(estacion.id, db)!;
      for (let i = 0; i < 3; i++) {
        await recolector.sondearEstacion(movida);
        reloj += 60_000;
      }
      expect(lecturas()).toBe(0);
      const vivo = recolector.vivo(estacion.id)!;
      expect(vivo.estado).toBeNull();
      expect(vivo.error).toBe(`En esta dirección responde otra estación (caja9, ${otra.estacion.mac})`);
      const avisos = avisosDe(vivo, reloj, movida);
      expect(avisos).toHaveLength(1);
      expect(avisos[0]).toMatchObject({ tipo: "otra_estacion", grave: true });
      expect(avisos[0].mensaje).toContain(otra.estacion.mac);
      // La fila sigue siendo la de caja1.
      expect(buscarEstacion(estacion.id, db)).toMatchObject({ nombre: "caja1", mac: estacion.mac });
    } finally {
      await otra.parar();
    }
  });

  it("con un firmware sin mac en /api/estado, la descubre por /api/info", async () => {
    const otra = new EstacionSimulada({ nombre: "caja9", aleatorio: () => 0.5 });
    const estado: Crudo = otra.estado();
    delete estado.mac;
    const { f } = fetchFalso({ "/api/estado": estado, "/api/info": otra.info() });
    const r = new Recolector({ db, ahora: () => reloj, cliente: { fetch: f } });
    const { avisos } = await r.instantanea(estacion);
    expect(avisos[0]).toMatchObject({ tipo: "otra_estacion" });
    expect(lecturas()).toBe(0);
  });

  it("cuando vuelve a responder la estación correcta, se quita el aviso y se guarda", async () => {
    const otra = await arrancarSimulador({ nombre: "caja9", host: "127.0.0.1", reloj: false });
    try {
      await recolector.sondearEstacion({ ...estacion, direccion: `127.0.0.1:${otra.puerto}` });
      expect(recolector.vivo(estacion.id)?.avisoGrave?.tipo).toBe("otra_estacion");
      await recolector.sondearEstacion(estacion);
      expect(recolector.vivo(estacion.id)?.avisoGrave).toBeNull();
      expect(avisosDe(recolector.vivo(estacion.id), reloj, estacion)).toEqual([]);
      expect(lecturas()).toBe(1);
    } finally {
      await otra.parar();
    }
  });
});

describe("refresco de la info", () => {
  it("al cambiar nombre y versión, actualiza la fila sin dar de alta otra", async () => {
    await recolector.vuelta();
    sim.estacion.nombre = "caja1-fructificacion";
    sim.estacion.version = "9.0.0";

    // Antes de 10 minutos no se vuelve a pedir la info.
    reloj += 60_000;
    sim.estacion.paso(60);
    await recolector.vuelta();
    expect(buscarEstacion(estacion.id, db)).toMatchObject({ nombre: "caja1", version_firmware: versionFirmwareSimulada() });

    reloj += PERIODO_INFO_MS;
    sim.estacion.paso(600);
    await recolector.vuelta();
    const filas = listarEstaciones(db);
    expect(filas).toHaveLength(1);
    expect(filas[0]).toMatchObject({
      id: estacion.id,
      mac: estacion.mac,
      nombre: "caja1-fructificacion",
      version_firmware: "9.0.0",
      version_api: 1,
      capacidades: ["consignas", "ota", "diagnostico", "ajustes", "calibracion_co2", "pausa", "prueba", "fuera_de_servicio", "rafagas_caja", "historial", "nombre", "registro", "deposito", "sustrato", "ventilador_pwm", "polaridad", "prueba_fuera_de_servicio", "placa", "correccion_sht45", "composicion", "composicion_pines", "salidas_extra", "hora", "luz", "recirculacion", "rellenado", "manual", "nvs", "autoajuste_rafaga", "diagnostico_red", "ciclo", "correccion_sustrato", "cambiar_clave", "piezas_ausentes", "lazos_apagables", "maximos_clima", "luz_regulable", "potencia_propia", "bh1750", "suelo", "riego", "modelos_sensor", "secado", "frio", "co2", "ph_ec", "luz_apagada", "luz_por_canal", "recuperacion_red", "luces_a_mano", "humedad_vpd", "clima_2", "aire_exterior", "desacuerdo_clima", "recirculacion_continua", "tramos"],
    });
  });

  it("vuelve a pedirla en cuanto la estación se reinicia", async () => {
    await recolector.vuelta();
    sim.estacion.version = "0.5.0";
    sim.estacion.uptime_s = 3; // reinicio: uptime_s baja
    reloj += 10_000;
    await recolector.vuelta();
    expect(buscarEstacion(estacion.id, db)?.version_firmware).toBe("0.5.0");
  });

  it("la pide al primer sondeo y rellena las capacidades de una fila sin ellas", async () => {
    db.prepare("UPDATE estaciones SET capacidades = NULL, nombre = 'vieja' WHERE id = ?").run(estacion.id);
    expect(buscarEstacion(estacion.id, db)?.capacidades).toBeNull();
    await recolector.vuelta();
    const fila = buscarEstacion(estacion.id, db)!;
    expect(fila).toMatchObject({ nombre: "caja1", capacidades: ["consignas", "ota", "diagnostico", "ajustes", "calibracion_co2", "pausa", "prueba", "fuera_de_servicio", "rafagas_caja", "historial", "nombre", "registro", "deposito", "sustrato", "ventilador_pwm", "polaridad", "prueba_fuera_de_servicio", "placa", "correccion_sht45", "composicion", "composicion_pines", "salidas_extra", "hora", "luz", "recirculacion", "rellenado", "manual", "nvs", "autoajuste_rafaga", "diagnostico_red", "ciclo", "correccion_sustrato", "cambiar_clave", "piezas_ausentes", "lazos_apagables", "maximos_clima", "luz_regulable", "potencia_propia", "bh1750", "suelo", "riego", "modelos_sensor", "secado", "frio", "co2", "ph_ec", "luz_apagada", "luz_por_canal", "recuperacion_red", "luces_a_mano", "humedad_vpd", "clima_2", "aire_exterior", "desacuerdo_clima", "recirculacion_continua", "tramos"] });
    expect(tieneCapacidad(fila, "consignas")).toBe(true);
    expect(tieneCapacidad(fila, "ota")).toBe(true);
    expect(tieneCapacidad(fila, "inexistente")).toBe(false);
  });
});

describe("validación de /api/estado", () => {
  const bueno = () => new EstacionSimulada({ nombre: "caja1", aleatorio: () => 0.5 }).estado();

  it("acepta el estado del simulador e ignora los campos desconocidos", () => {
    const crudo = { ...bueno(), ota: { habilitado: false }, extra: 1 } as Record<string, unknown>;
    (crudo.actuadores as Record<string, unknown>).roto = "no es un actuador";
    const estado = comprobarEstado(crudo);
    expect(estado).not.toHaveProperty("ota");
    expect(estado).not.toHaveProperty("extra");
    expect(Object.keys(estado.actuadores)).not.toContain("roto");
    expect(Object.keys(estado.actuadores)).toHaveLength(4);
  });

  const casos: [string, (e: Crudo) => void][] = [
    ["sin uptime_s", (e) => delete e.uptime_s],
    ["uptime_s como texto", (e) => (e.uptime_s = "120")],
    ["control.humedad_pct ausente", (e) => delete e.control.humedad_pct],
    ["control.co2_ppm como texto", (e) => (e.control.co2_ppm = "700")],
    ["sin el SHT45", (e) => delete e.sensores.sht45],
    ["sensores.scd40.ok no booleano", (e) => (e.sensores.scd40.ok = 1)],
    ["un actuador sin motivo", (e) => delete e.actuadores.ventilador.motivo],
    ["falta el calentador", (e) => delete e.actuadores.calentador],
    ["fallos no es una lista", (e) => (e.fallos = {})],
    ["un fallo sin desde_s", (e) => (e.fallos = [{ sensor: "sht45", codigo: "crc", mensaje: "x" }])],
    ["un fallo que no es objeto", (e) => (e.fallos = ["sht45"])],
    ["mac no válida", (e) => (e.mac = "no-es-una-mac")],
    ["no es un objeto", () => {}],
  ];

  it.each(casos)("%s: respuesta_invalida", async (nombre, romper) => {
    const crudo: Crudo | unknown[] = nombre === "no es un objeto" ? [] : structuredClone(bueno());
    if (!Array.isArray(crudo)) romper(crudo);
    const { f } = fetchFalso({ "/api/estado": crudo });
    const error = await new ClienteEstacion("10.0.0.9", { fetch: f }).estado().catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ErrorEstacion);
    expect((error as ErrorEstacion).codigo).toBe("respuesta_invalida");
  });

  it("acepta los nulos documentados", () => {
    const crudo = structuredClone(bueno()) as unknown as Crudo;
    crudo.wifi_rssi_dbm = null;
    crudo.control = { temperatura_c: null, humedad_pct: null, co2_ppm: null };
    delete crudo.mac; // firmware anterior al campo
    const estado = comprobarEstado(crudo);
    expect(estado.control).toEqual({ temperatura_c: null, humedad_pct: null, co2_ppm: null });
    expect(estado.mac).toBeUndefined();
  });

  it("en el recolector, una respuesta rota queda en vivo.error y no lanza", async () => {
    const crudo = structuredClone(bueno()) as unknown as Crudo;
    crudo.control.humedad_pct = "mucha";
    const { f } = fetchFalso({ "/api/estado": crudo });
    const r = new Recolector({ db, ahora: () => reloj, cliente: { fetch: f } });
    const { vivo, conexion } = await r.instantanea(estacion);
    expect(vivo.error).toMatch(/control\.humedad_pct/);
    expect(conexion).toBe("desconectada");
    expect(lecturas()).toBe(0);
  });

  it("valida /api/consignas y descarta lo desconocido", async () => {
    const consignas = structuredClone(sim.estacion.consignas) as unknown as Crudo;
    consignas.nuevo_grupo = { x: 1 };
    consignas.humedad.extra = 3;
    const bien = fetchFalso({ "/api/consignas": consignas });
    const leidas = await new ClienteEstacion("10.0.0.9", { fetch: bien.f }).consignas();
    expect(leidas).not.toHaveProperty("nuevo_grupo");
    expect(leidas.humedad).toEqual({ objetivo_pct: 90, banda_pct: 5, regular: true, maxima_pct: null, vpd_objetivo_kpa: null, modo: "humedad" });

    delete consignas.co2.maximo_ppm;
    const mal = fetchFalso({ "/api/consignas": consignas });
    const error = await new ClienteEstacion("10.0.0.9", { fetch: mal.f }).consignas().catch((e: unknown) => e);
    expect((error as ErrorEstacion).codigo).toBe("respuesta_invalida");
  });

  it("un error al guardar la lectura no la deja en «comprobando…» y sale en vivo.error", async () => {
    db.exec("DROP TABLE lecturas");
    const { vivo, conexion, avisos } = await recolector.instantanea(estacion);
    expect(conexion).not.toBe("comprobando");
    expect(vivo.error).toMatch(/No se ha podido guardar la lectura/);
    expect(avisos.some((a) => a.tipo === "error_guardado" && a.grave)).toBe(true);
    expect(conexionDe(recolector.vivo(estacion.id), reloj)).toBe("conectada");
  });
});

describe("compatibilidad de la API", () => {
  it("el rango declarado incluye la versión actual", () => {
    expect(API_MINIMA).toBeLessThanOrEqual(VERSION_API);
    expect(apiCompatible(VERSION_API)).toBe(true);
    expect(apiCompatible(VERSION_API + 1)).toBe(false);
    expect(apiCompatible(API_MINIMA - 1)).toBe(false);
    expect(apiCompatible(null)).toBe(true);
  });

  it("una estación con api fuera de rango se da de alta incompatible y no se le envían consignas", async () => {
    const info = { nombre: "futura", mac: "24:6F:28:00:00:99", version: "9.0.0", api: VERSION_API + 1, capacidades: ["consignas"] };
    const { f, peticiones } = fetchFalso({ "/api/info": info, "/api/consignas": sim.estacion.consignas });
    const { estacion: futura, nueva } = await darDeAltaPorDireccion("10.0.0.99", "manual", { db, fetch: f });
    expect(nueva).toBe(true);
    expect(esIncompatible(futura)).toBe(true);

    const avisos = avisosDe(undefined, reloj, futura);
    expect(avisos[0]).toMatchObject({ tipo: "incompatible", grave: true });
    expect(avisos[0].mensaje).toMatch(/actualiza la web/);

    const error = await clienteDe(futura, { fetch: f }, db)
      .cambiarConsignas({ humedad: { objetivo_pct: 92 } })
      .catch((e: unknown) => e);
    expect((error as ErrorEstacion).codigo).toBe("api_incompatible");
    expect(peticiones.filter((p) => p.startsWith("PUT"))).toEqual([]);
  });

  it("una estación vieja dice que hay que actualizar su firmware", () => {
    const avisos = avisosDe(undefined, reloj, { version_api: API_MINIMA - 1 });
    expect(avisos[0].mensaje).toMatch(/actualiza el firmware/);
  });

  it("una estación compatible sí recibe las consignas", async () => {
    const nuevas = await clienteDe(estacion, {}, db).cambiarConsignas({ humedad: { objetivo_pct: 92 } });
    expect(nuevas.humedad.objetivo_pct).toBe(92);
  });
});

describe("migración de capacidades", () => {
  it("se aplica sola sobre una base con las migraciones anteriores y conserva las estaciones", () => {
    const vieja = new DatabaseSync(":memory:");
    const anteriores = MIGRACIONES.filter((m) => m.id < 4);
    aplicarMigraciones(vieja, anteriores);
    vieja
      .prepare("INSERT INTO estaciones (mac, nombre, direccion, origen, version_api) VALUES (?, ?, ?, ?, ?)")
      .run("24:6F:28:A1:B2:C3", "caja1", "192.168.1.40", "manual", 1);

    expect(aplicarMigraciones(vieja)).toEqual(MIGRACIONES.filter((m) => m.id >= 4).map((m) => m.id));
    const filas = listarEstaciones(vieja);
    expect(filas).toHaveLength(1);
    expect(filas[0]).toMatchObject({ nombre: "caja1", capacidades: null });
    expect(tieneCapacidad(filas[0], "consignas")).toBe(false);
    vieja.close();
  });
});
