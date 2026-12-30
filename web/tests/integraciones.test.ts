// Integraciones (/sistema/integraciones): el paquete de Home Assistant, el scrape_config de
// Prometheus y la tarjeta de Lovelace que genera src/lib/home-assistant.ts, el equipo de cada
// estación que arma src/lib/integraciones.ts y la página, que no enseña nunca el token.

import type { DatabaseSync } from "node:sqlite";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { parse, type Tags } from "yaml";
import { abrirBaseDeDatos } from "@/lib/db";
import { guardarEstacion } from "@/lib/estaciones";
import {
  automatizacionParada,
  entityIdDe,
  gruposDeEntidades,
  idEstable,
  normalizarBase,
  paqueteHomeAssistant,
  scrapePrometheus,
  secretosHomeAssistant,
  slugHomeAssistant,
  tarjetaLovelace,
  type EquipoEstacion,
} from "@/lib/home-assistant";
import { equiposDeEstaciones } from "@/lib/integraciones";
import type { EstadoVivo } from "@/lib/recolector";
import { EstacionSimulada } from "../simulador/estacion-simulada";

const prueba = vi.hoisted(() => ({ db: null as DatabaseSync | null, host: "setops.lan:3000" }));
vi.mock("@/lib/db", async (original) => ({
  ...(await original<typeof import("@/lib/db")>()),
  db: () => prueba.db!,
}));
vi.mock("next/headers", () => ({
  headers: async () => new Headers({ host: prueba.host }),
  cookies: async () => ({ get: () => undefined }),
}));
vi.mock("next/navigation", async (original) => ({
  ...(await original<typeof import("next/navigation")>()),
  usePathname: () => "/sistema/integraciones",
  useRouter: () => ({ refresh: () => {}, push: () => {}, replace: () => {} }),
}));

const TOKEN = "token-secreto-de-prueba-0123456789abcdef";
const BASE = "http://setops.lan:3000";

/** `!secret nombre` de Home Assistant, para poder leer el YAML con la librería. */
const SECRETO: Tags[number] = {
  tag: "!secret",
  resolve: (valor: string) => ({ secreto: valor }),
};
const leer = (texto: string) => parse(texto, { customTags: [SECRETO], strict: true, uniqueKeys: true });

interface SensorYaml {
  name: string;
  unique_id: string;
  value_template: string;
  availability?: string;
  unit_of_measurement?: string;
  device_class?: string;
  state_class?: string;
  json_attributes?: string[];
}
interface RecursoYaml {
  resource: string;
  scan_interval: number;
  headers?: { Authorization: { secreto: string } };
  sensor?: SensorYaml[];
  binary_sensor?: SensorYaml[];
}

/** Sin calentador: una caja que no lo lleva. */
const SIN_CALENTADOR: EquipoEstacion = {
  id: 1,
  mac: "24:6F:28:AA:BB:01",
  nombre: "Caja 1 · Gírgola",
  actuadores: ["atomizador_a", "atomizador_b", "ventilador"],
  sustrato: false,
  deposito: false,
  conocido: true,
};
/** Con sonda de sustrato y sensor de nivel del depósito. */
const CON_SONDA: EquipoEstacion = {
  id: 2,
  mac: "24:6F:28:AA:BB:02",
  nombre: "caja2",
  actuadores: ["atomizador_a", "atomizador_b", "ventilador", "calentador"],
  sustrato: true,
  deposito: true,
  conocido: true,
};

function recursos(texto: string): RecursoYaml[] {
  return leer(texto).rest as RecursoYaml[];
}
const todos = (r: RecursoYaml) => [...(r.sensor ?? []), ...(r.binary_sensor ?? [])];

describe("paquete de Home Assistant", () => {
  const paquete = paqueteHomeAssistant([SIN_CALENTADOR, CON_SONDA], { base: BASE, conToken: true });

  it("es YAML válido: un recurso por estación y tres generales", () => {
    const r = recursos(paquete);
    expect(r.map((x) => x.resource)).toEqual([
      `${BASE}/api/v1/estaciones/1`,
      `${BASE}/api/v1/estaciones/2`,
      `${BASE}/api/v1/resumen`,
      `${BASE}/api/v1/alertas`,
      `${BASE}/api/v1/tareas`,
    ]);
    expect(r.map((x) => x.scan_interval)).toEqual([30, 30, 60, 60, 60]);
    for (const x of r) {
      expect(x.headers).toEqual({ Authorization: { secreto: "setops_api" } });
      for (const s of todos(x)) {
        expect(s.name).toBeTruthy();
        expect(s.value_template).toMatch(/^\{\{ .+ \}\}$/);
      }
    }
  });

  it("no lleva ningún secreto: el token solo como !secret", () => {
    expect(paquete).not.toContain(TOKEN);
    expect(paquete).not.toMatch(/Bearer [^<]/);
    expect(paquete.match(/Authorization: !secret setops_api$/gm)).toHaveLength(5);
    expect(secretosHomeAssistant()).toBe('setops_api: "Bearer <el valor de SETOPS_API_TOKEN>"\n');
    // Sin token en la web, sin cabecera.
    const sin = paqueteHomeAssistant([SIN_CALENTADOR], { base: BASE, conToken: false });
    expect(sin).not.toContain("Authorization");
    expect(recursos(sin)[0]).not.toHaveProperty("headers");
  });

  it("es estable entre ejecuciones y sus unique_id salen de la MAC, no del nombre", () => {
    expect(paqueteHomeAssistant([SIN_CALENTADOR, CON_SONDA], { base: BASE, conToken: true })).toBe(paquete);
    const ids = recursos(paquete).flatMap((x) => todos(x).map((s) => s.unique_id));
    expect(new Set(ids).size).toBe(ids.length);
    const deCaja1 = recursos(paquete)[0];
    for (const s of todos(deCaja1)) expect(s.unique_id.startsWith("setops_246f28aabb01_")).toBe(true);
    // Renombrada en la web: cambian los nombres, no los identificadores.
    const renombrada = recursos(paqueteHomeAssistant([{ ...SIN_CALENTADOR, nombre: "Otra" }], { base: BASE, conToken: true }))[0];
    expect(todos(renombrada).map((s) => s.unique_id)).toEqual(todos(deCaja1).map((s) => s.unique_id));
    expect(todos(renombrada)[0].name).toBe("Otra temperatura");
    expect(idEstable({ id: 7, mac: "" })).toBe("setops_estacion_7");
  });

  it("las medidas llevan su device_class, su unidad y solo están disponibles con dato", () => {
    const caja1 = recursos(paquete)[0];
    const por = (clave: string) => todos(caja1).find((s) => s.unique_id === `setops_246f28aabb01_${clave}`)!;
    expect(por("temperatura")).toMatchObject({
      name: "Caja 1 · Gírgola temperatura",
      unit_of_measurement: "°C",
      device_class: "temperature",
      state_class: "measurement",
      value_template: "{{ value_json.control.temperatura_c }}",
      availability: "{{ value_json.conexion == 'conectada' and value_json.control.temperatura_c is not none }}",
    });
    expect(por("humedad")).toMatchObject({ unit_of_measurement: "%", device_class: "humidity" });
    expect(por("co2")).toMatchObject({ unit_of_measurement: "ppm", device_class: "carbon_dioxide" });
    expect(por("vpd")).toMatchObject({ unit_of_measurement: "kPa", device_class: "pressure" });
    expect(por("punto_rocio")).toMatchObject({ unit_of_measurement: "°C", device_class: "temperature" });
    expect(por("conectada")).toMatchObject({ device_class: "connectivity", value_template: "{{ value_json.conexion == 'conectada' }}" });
    expect(por("cultivo").value_template).toContain("value_json.cultivo.nombre");
    expect(por("fase").value_template).toContain("value_json.cultivo.fase.nombre");
    expect(por("proximo_cambio_fase")).toMatchObject({ device_class: "timestamp" });
    expect(por("alertas").value_template).toBe("{{ value_json.alertas_activas | count }}");
  });

  it("una salida por sensor binario: sin calentador no hay calentador; la sonda de sustrato y el depósito, solo si los lleva", () => {
    const [caja1, caja2] = recursos(paquete);
    expect(caja1.binary_sensor!.map((s) => s.unique_id)).toEqual([
      "setops_246f28aabb01_conectada",
      "setops_246f28aabb01_atomizador_a",
      "setops_246f28aabb01_atomizador_b",
      "setops_246f28aabb01_ventilador",
    ]);
    expect(caja1.binary_sensor![1]).toMatchObject({
      name: "Caja 1 · Gírgola atomizador A",
      device_class: "running",
      value_template: "{{ value_json.actuadores.atomizador_a.encendido }}",
    });
    expect(paquete).not.toContain("setops_246f28aabb01_calentador");
    expect(paquete).not.toContain("setops_246f28aabb01_sustrato");
    expect(caja2.binary_sensor!.map((s) => s.unique_id)).toContain("setops_246f28aabb02_calentador");
    expect(caja2.sensor!.find((s) => s.unique_id === "setops_246f28aabb02_sustrato")).toMatchObject({
      name: "caja2 temperatura del sustrato",
      value_template: "{{ value_json.sustrato.temperatura_c }}",
      unit_of_measurement: "°C",
      device_class: "temperature",
    });
    expect(caja2.binary_sensor!.find((s) => s.unique_id === "setops_246f28aabb02_deposito_sin_agua")).toMatchObject({
      device_class: "problem",
      value_template: "{{ value_json.deposito.sin_agua }}",
    });
  });

  it("los generales: cajas, tareas, alertas con su lista y próximo cambio de fase", () => {
    const [, , resumen, alertas, tareas] = recursos(paquete);
    expect(resumen.sensor!.map((s) => s.unique_id)).toEqual([
      "setops_cajas_conectadas",
      "setops_tareas_vencidas",
      "setops_tareas_hoy",
      "setops_cultivos_en_curso",
      "setops_proximo_cambio_fase",
    ]);
    expect(alertas.sensor![0]).toMatchObject({ unique_id: "setops_alertas_activas", json_attributes: ["alertas"] });
    expect(alertas.binary_sensor![0]).toMatchObject({ unique_id: "setops_alerta_grave", device_class: "problem" });
    expect(tareas.sensor![0]).toMatchObject({ unique_id: "setops_tareas_pendientes", json_attributes: ["tareas"] });
  });

  it("un nombre con comillas, dos puntos o salto de línea no rompe el YAML", () => {
    const raro = { ...SIN_CALENTADOR, nombre: 'Caja "rara": #1\nsegunda' };
    const r = recursos(paqueteHomeAssistant([raro], { base: BASE, conToken: true }));
    expect(r[0].sensor![0].name).toBe('Caja "rara": #1\nsegunda temperatura');
  });

  it("sin estaciones, solo los generales", () => {
    expect(recursos(paqueteHomeAssistant([], { base: BASE, conToken: false })).map((x) => x.resource)).toEqual([
      `${BASE}/api/v1/resumen`,
      `${BASE}/api/v1/alertas`,
      `${BASE}/api/v1/tareas`,
    ]);
  });
});

describe("Prometheus, Lovelace y dirección base", () => {
  it("el scrape_config apunta a /api/v1/metricas, con https y ruta si la base las tiene", () => {
    expect(leer(scrapePrometheus(BASE, true))).toEqual({
      scrape_configs: [
        {
          job_name: "setops",
          scrape_interval: "30s",
          metrics_path: "/api/v1/metricas",
          authorization: { type: "Bearer", credentials_file: "/etc/prometheus/setops_token" },
          static_configs: [{ targets: ["setops.lan:3000"] }],
        },
      ],
    });
    const https = leer(scrapePrometheus("https://casa.example/setops", false)).scrape_configs[0];
    expect(https).toMatchObject({ metrics_path: "/setops/api/v1/metricas", scheme: "https", static_configs: [{ targets: ["casa.example"] }] });
    expect(https).not.toHaveProperty("authorization");
  });

  it("la tarjeta de Lovelace es YAML válido y usa entidades del paquete", () => {
    const tarjeta = leer(tarjetaLovelace(CON_SONDA));
    expect(tarjeta.type).toBe("vertical-stack");
    expect(tarjeta.cards.map((c: { type: string }) => c.type)).toEqual(["glance", "history-graph", "entities"]);
    expect(tarjeta.cards[0].entities).toEqual([
      "sensor.caja2_temperatura",
      "sensor.caja2_humedad",
      "sensor.caja2_co2",
      "sensor.caja2_vpd",
      "sensor.caja2_temperatura_del_sustrato",
    ]);
    const nombres = new Set(
      recursos(paqueteHomeAssistant([CON_SONDA], { base: BASE, conToken: true })).flatMap((r) => [
        ...(r.sensor ?? []).map((s) => `sensor.${slugHomeAssistant(s.name)}`),
        ...(r.binary_sensor ?? []).map((s) => `binary_sensor.${slugHomeAssistant(s.name)}`),
      ]),
    );
    for (const c of tarjeta.cards) for (const e of c.entities) expect(nombres.has(e), e).toBe(true);
    expect(tarjeta.cards[2].entities).toContain("binary_sensor.caja2_deposito_sin_agua");
    expect(tarjetaLovelace(CON_SONDA)).toBe(tarjetaLovelace(CON_SONDA));
  });

  it("slugHomeAssistant y normalizarBase", () => {
    expect(slugHomeAssistant("Caja 1 · Gírgola próximo cambio de fase")).toBe("caja_1_girgola_proximo_cambio_de_fase");
    expect(slugHomeAssistant("···")).toBe("unknown");
    expect(normalizarBase(" http://setops.lan:3000/ ")).toBe("http://setops.lan:3000");
    expect(normalizarBase("https://casa.example/setops//")).toBe("https://casa.example/setops");
    expect(normalizarBase("setops.lan:3000")).toBeNull();
    expect(normalizarBase("ftp://setops.lan")).toBeNull();
    expect(normalizarBase("http://usuario:clave@setops.lan")).toBeNull();
    expect(normalizarBase("http://setops.lan/?token=x")).toBeNull();
    expect(normalizarBase("")).toBeNull();
  });
});

describe("equipo de las estaciones y página", () => {
  let vivos: Map<number, EstadoVivo>;

  beforeEach(() => {
    delete process.env.SETOPS_API_TOKEN;
    delete process.env.SETOPS_CLAVE;
    prueba.db = abrirBaseDeDatos(":memory:");
    vivos = new Map();
    (globalThis as { __setopsRecolector?: unknown }).__setopsRecolector = { vivo: (id: number) => vivos.get(id) };
  });
  afterEach(() => {
    delete process.env.SETOPS_API_TOKEN;
    delete process.env.SETOPS_CLAVE;
    (globalThis as { __setopsRecolector?: unknown }).__setopsRecolector = undefined;
    prueba.db?.close();
  });

  function alta(nombre: string, mac: string, cambiar?: (estado: NonNullable<EstadoVivo["estado"]>) => void) {
    const sim = new EstacionSimulada({ nombre });
    const e = guardarEstacion({ ...sim.info(), mac }, "192.168.1.40", "manual", prueba.db!).estacion;
    if (cambiar) {
      const estado = sim.estado();
      cambiar(estado);
      vivos.set(e.id, { estacionId: e.id, estado, consignas: sim.consignas, ultimaRespuesta: Date.now(), consignasLeidas: null, ultimoIntento: Date.now(), error: null, avisoGrave: null });
    }
    return e;
  }

  it("la automatización que avisa si setops se para mira una entidad que existe en el paquete y en MQTT", () => {
    const { automation } = parse(automatizacionParada()) as { automation: { triggers: Record<string, unknown>[]; actions: Record<string, unknown>[] }[] };
    expect(automation).toHaveLength(1);
    const [estado, arranque] = automation[0].triggers;
    expect(estado).toMatchObject({ trigger: "state", to: ["unavailable", "unknown"], for: "00:10:00" });
    expect(gruposDeEntidades([]).flatMap((g) => g.entidades.map(entityIdDe))).toContain(estado.entity_id);
    expect(arranque).toMatchObject({ trigger: "homeassistant", event: "start" });
    expect(automation[0].actions.at(-1)).toMatchObject({ action: "persistent_notification.create" });
  });

  it("equiposDeEstaciones lee salidas instaladas y sensores opcionales del último estado", () => {
    const a = alta("caja1", "24:6F:28:AA:BB:01", (s) => {
      s.actuadores.calentador.instalado = false;
    });
    const b = alta("caja2", "24:6F:28:AA:BB:02", (s) => {
      s.sensores.sustrato = { ok: true, temperatura_c: 21, edad_s: 2 };
      s.sensores.deposito = { instalado: true, ok: true };
    });
    const c = alta("caja3", "24:6F:28:AA:BB:03");
    expect(equiposDeEstaciones({ vivo: (id) => vivos.get(id) }, prueba.db!)).toEqual([
      { id: a.id, mac: "24:6F:28:AA:BB:01", nombre: "caja1", actuadores: ["atomizador_a", "atomizador_b", "ventilador"], sustrato: false, deposito: false, conocido: true },
      { id: b.id, mac: "24:6F:28:AA:BB:02", nombre: "caja2", actuadores: ["atomizador_a", "atomizador_b", "ventilador", "calentador"], sustrato: true, deposito: true, conocido: true },
      { id: c.id, mac: "24:6F:28:AA:BB:03", nombre: "caja3", actuadores: ["atomizador_a", "atomizador_b", "ventilador", "calentador"], sustrato: false, deposito: false, conocido: false },
    ]);
  });

  it("la página dice si hay token sin enseñarlo y trae el paquete con !secret", async () => {
    process.env.SETOPS_API_TOKEN = TOKEN;
    alta("caja1", "24:6F:28:AA:BB:01", (s) => {
      s.actuadores.calentador.instalado = false;
    });
    alta("caja2", "24:6F:28:AA:BB:02");
    const { default: Integraciones, metadata } = await import("@/app/sistema/integraciones/page");
    expect(metadata.title).toBe("Integraciones · Sistema");
    const html = renderToStaticMarkup(await Integraciones());
    expect(html).not.toContain(TOKEN);
    expect(html).toContain('data-token-api="definido"');
    expect(html).toContain("Authorization: !secret setops_api");
    expect(html).toContain(`value="${BASE}"`);
    expect(html).toContain("http://setops.lan:3000/api/v1/estaciones/");
    expect(html).toContain("setops_246f28aabb01_temperatura");
    expect(html).not.toContain("setops_246f28aabb01_calentador");
    expect(html).toContain("caja2 no ha respondido");
    expect(html).toContain("scrape_configs:");
    expect(html).toContain("type: vertical-stack");
    expect(html).toContain('data-calendario-integraciones="disponible"');
    expect(html).toContain("calendario.ics?token=••••••••");
    expect(html).toContain('href="/sistema#calendario"');
  });

  it("sin token ni estaciones lo dice, y el paquete va sin cabecera", async () => {
    process.env.SETOPS_CLAVE = "una clave larga de prueba";
    const { default: Integraciones } = await import("@/app/sistema/integraciones/page");
    const html = renderToStaticMarkup(await Integraciones());
    expect(html).toContain('data-token-api="sin-definir"');
    expect(html).toContain("data-sin-estaciones");
    expect(html).not.toContain("Authorization");
    expect(html).toContain('data-calendario-integraciones="sin-token"');
  });

  it("sin MQTT explica cómo configurarlo; con él, si está conectado y cuántas entidades publica", async () => {
    const { default: Integraciones } = await import("@/app/sistema/integraciones/page");
    const global_ = globalThis as { __setopsMqtt?: unknown };
    try {
      global_.__setopsMqtt = null;
      let html = renderToStaticMarkup(await Integraciones());
      expect(html).toContain('data-mqtt="sin-configurar"');
      expect(html).toContain("SETOPS_MQTT_URL");
      global_.__setopsMqtt = {
        estado: () => ({ broker: "mqtt://broker.lan:1883", prefijo: "homeassistant", conectado: true, publica: true, entidades: 21, ultimaPublicacion: Date.now(), ultimoError: null }),
      };
      html = renderToStaticMarkup(await Integraciones());
      expect(html).toContain('data-mqtt="conectado"');
      expect(html).toContain("21 entidades publicadas");
      expect(html).toContain("mqtt://broker.lan:1883");
      global_.__setopsMqtt = {
        estado: () => ({ broker: "mqtt://broker.lan:1883", prefijo: "homeassistant", conectado: false, publica: true, entidades: 0, ultimaPublicacion: null, ultimoError: "connect ECONNREFUSED" }),
      };
      html = renderToStaticMarkup(await Integraciones());
      expect(html).toContain('data-mqtt="desconectado"');
      expect(html).toContain("connect ECONNREFUSED");
    } finally {
      delete global_.__setopsMqtt;
    }
  });
});
