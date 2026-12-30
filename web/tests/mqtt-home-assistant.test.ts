// Entidades de Home Assistant por MQTT discovery (src/lib/mqtt-home-assistant.ts y
// src/lib/mqtt-publicador.ts): los mensajes de configuración salen de la misma lista que el
// paquete REST (mismos unique_id y entity_id), el estado es el JSON de /api/v1, lo de una caja
// quitada se borra, y la publicación de verdad contra un broker en memoria (aedes).

import { createServer, type Server } from "node:net";
import type { AddressInfo } from "node:net";
import type { DatabaseSync } from "node:sqlite";
import { Readable } from "node:stream";
import { Aedes } from "aedes";
import { connect, type MqttClient } from "mqtt";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { parse } from "yaml";
import { abrirBaseDeDatos } from "@/lib/db";
import { eliminarEstacion, guardarEstacion } from "@/lib/estaciones";
import { entityIdDe, gruposDeEntidades, paqueteHomeAssistant, slugHomeAssistant, type EquipoEstacion } from "@/lib/home-assistant";
import {
  CADUCIDAD_ESTADO_S,
  TEMA_DISPONIBLE,
  configDeEntidad,
  huellaEstado,
  mensajesDiscovery,
  mensajesEstado,
  planDiscovery,
  temaConfig,
  temaEstado,
} from "@/lib/mqtt-home-assistant";
import { PublicadorMqtt, REFRESCO_ESTADO_MS, SIN_VUELTAS_MS, configMqtt, urlSinCredenciales } from "@/lib/mqtt-publicador";
import type { EstadoVivo } from "@/lib/recolector";
import { EstacionSimulada } from "../simulador/estacion-simulada";

const O = { prefijo: "homeassistant", version: "9.9.9" };

const CAJA1: EquipoEstacion = {
  id: 1,
  mac: "24:6F:28:AA:BB:01",
  nombre: "Estación 1",
  actuadores: ["atomizador_a", "atomizador_b", "ventilador"],
  sustrato: false,
  deposito: false,
  conocido: true,
};
const CAJA2: EquipoEstacion = {
  id: 2,
  mac: "24:6F:28:AA:BB:02",
  nombre: "caja2",
  actuadores: ["atomizador_a", "atomizador_b", "ventilador", "calentador"],
  sustrato: true,
  deposito: true,
  conocido: true,
};

type Config = Record<string, unknown> & { unique_id: string; default_entity_id: string; name: string; device: { identifiers: string[]; name: string } };
const leer = (carga: string) => JSON.parse(carga) as Config;

describe("mensajes de descubrimiento", () => {
  const mensajes = mensajesDiscovery(gruposDeEntidades([CAJA1, CAJA2]), O);

  it("tienen los mismos unique_id y entity_id que el paquete REST", () => {
    const paquete = parse(paqueteHomeAssistant([CAJA1, CAJA2], { base: "http://x", conToken: false })) as {
      rest: { sensor?: { name: string; unique_id: string }[]; binary_sensor?: { name: string; unique_id: string }[] }[];
    };
    const rest = paquete.rest.flatMap((r) => [
      ...(r.sensor ?? []).map((s) => ({ unique_id: s.unique_id, entity_id: `sensor.${slugHomeAssistant(s.name)}` })),
      ...(r.binary_sensor ?? []).map((s) => ({ unique_id: s.unique_id, entity_id: `binary_sensor.${slugHomeAssistant(s.name)}` })),
    ]);
    const mqtt = mensajes.map((m) => leer(m.carga)).map((c) => ({ unique_id: c.unique_id, entity_id: c.default_entity_id }));
    expect(mqtt.sort((a, b) => a.unique_id.localeCompare(b.unique_id))).toEqual(rest.sort((a, b) => a.unique_id.localeCompare(b.unique_id)));
    // Los que ya usa el panel de la persona.
    const ids = mqtt.map((m) => m.entity_id);
    expect(ids).toContain("sensor.estacion_1_temperatura");
    expect(ids).toContain("binary_sensor.estacion_1_conectada");
    expect(ids).toContain("sensor.setops_cultivos_en_curso");
  });

  it("un tema por entidad, bajo el prefijo y el nodo setops; nombre corto y el dispositivo de su caja", () => {
    const temp = mensajes.find((m) => m.tema === "homeassistant/sensor/setops/setops_246f28aabb01_temperatura/config")!;
    const c = leer(temp.carga);
    expect(c).toMatchObject({
      name: "temperatura",
      unique_id: "setops_246f28aabb01_temperatura",
      default_entity_id: "sensor.estacion_1_temperatura",
      state_topic: "setops/estaciones/setops_246f28aabb01",
      unit_of_measurement: "°C",
      device_class: "temperature",
      state_class: "measurement",
      availability_mode: "all",
      device: { identifiers: ["setops_246f28aabb01"], name: "Estación 1", via_device: "setops", serial_number: "24:6F:28:AA:BB:01" },
      origin: { name: "setops", sw: "9.9.9" },
    });
    expect(c.object_id).toBeUndefined();
    expect(c.value_template).toBe(
      "{{ (value_json.control.temperatura_c) if (value_json.conexion == 'conectada' and value_json.control.temperatura_c is not none) else 'None' }}",
    );
    expect(c.availability).toEqual([
      { topic: TEMA_DISPONIBLE },
      {
        topic: "setops/estaciones/setops_246f28aabb01",
        value_template: "{{ 'online' if (value_json.conexion == 'conectada' and value_json.control.temperatura_c is not none) else 'offline' }}",
      },
    ]);
    expect(new Set(mensajes.map((m) => m.tema)).size).toBe(mensajes.length);
  });

  it("todas caducan sin mensajes de estado, con margen sobre el refresco", () => {
    for (const m of mensajes) expect(leer(m.carga).expire_after).toBe(CADUCIDAD_ESTADO_S);
    expect(CADUCIDAD_ESTADO_S * 1000).toBeGreaterThanOrEqual(2 * REFRESCO_ESTADO_MS);
  });

  it("los binarios dicen True/False, como la plantilla; los generales van al dispositivo SetOps", () => {
    const g = gruposDeEntidades([CAJA2]);
    const conectada = g[0].entidades.find((d) => d.unique_id.endsWith("_conectada"))!;
    expect(configDeEntidad(conectada, g[0], O)).toMatchObject({
      payload_on: "True",
      payload_off: "False",
      device_class: "connectivity",
      value_template: "{{ value_json.conexion == 'conectada' }}",
      availability: [{ topic: TEMA_DISPONIBLE }],
    });
    const alertas = g.find((x) => x.ruta === "/api/v1/alertas")!;
    const activas = configDeEntidad(alertas.entidades[0], alertas, O);
    expect(activas).toMatchObject({
      name: "alertas activas",
      default_entity_id: "sensor.setops_alertas_activas",
      state_topic: "setops/general/alertas",
      json_attributes_topic: "setops/general/alertas",
      json_attributes_template: "{{ { 'alertas': value_json.alertas } | tojson }}",
      device: { identifiers: ["setops"], name: "SetOps", sw_version: "9.9.9" },
    });
    expect(entityIdDe(alertas.entidades[0])).toBe("sensor.setops_alertas_activas");
  });

  it("son estables: mismo equipo, mismos mensajes", () => {
    expect(mensajesDiscovery(gruposDeEntidades([CAJA1, CAJA2]), O)).toEqual(mensajes);
  });
});

describe("mensajes de estado", () => {
  it("uno por grupo, con el JSON de su ruta, y la huella sin la hora", () => {
    const grupos = gruposDeEntidades([CAJA1]);
    const m = mensajesEstado(grupos, (g) => (g.dispositivo.estacionId ? { id: g.dispositivo.estacionId, generado_en: "x", edad_dato_s: 3, conexion: "conectada" } : { ruta: g.ruta }));
    expect(m.map((x) => x.tema)).toEqual(["setops/estaciones/setops_246f28aabb01", "setops/general/resumen", "setops/general/alertas", "setops/general/tareas"]);
    expect(JSON.parse(m[0].carga)).toEqual({ id: 1, generado_en: "x", edad_dato_s: 3, conexion: "conectada" });
    expect(huellaEstado(m[0].carga)).toBe(huellaEstado(m[0].carga.replace('"x"', '"y"').replace(":3", ":40")));
    expect(huellaEstado(m[0].carga)).not.toBe(huellaEstado(m[0].carga.replace("conectada", "desconectada")));
    // Una caja que ya no existe (null) no publica nada.
    expect(mensajesEstado(grupos, () => null)).toEqual([]);
  });
});

describe("plan de descubrimiento", () => {
  const retenidosDe = (equipos: EquipoEstacion[]) => new Map(mensajesDiscovery(gruposDeEntidades(equipos), O).map((m) => [m.tema, m.carga]));

  it("al quitar una caja borra su configuración y su estado retenido; lo demás, igual", () => {
    const retenidos = retenidosDe([CAJA1, CAJA2]);
    const plan = planDiscovery([CAJA1], gruposDeEntidades([CAJA1]), retenidos, O);
    const deCaja2 = [...retenidos.keys()].filter((t) => t.includes("setops_246f28aabb02_"));
    expect(deCaja2.length).toBeGreaterThan(10);
    expect(plan.borrar.sort()).toEqual([...deCaja2, "setops/estaciones/setops_246f28aabb02"].sort());
    // Lo de la caja 1 ya está igual.
    expect(plan.publicar.every((m) => retenidos.get(m.tema) === m.carga)).toBe(true);
  });

  it("una salida que desaparece se borra; renombrar la caja no cambia los temas", () => {
    const retenidos = retenidosDe([CAJA2]);
    const sinCalentador = { ...CAJA2, nombre: "Otra", actuadores: CAJA2.actuadores.filter((a) => a !== "calentador") };
    const plan = planDiscovery([sinCalentador], gruposDeEntidades([sinCalentador]), retenidos, O);
    expect(plan.borrar).toEqual([temaConfig("homeassistant", { dominio: "binary_sensor", unique_id: "setops_246f28aabb02_calentador" })]);
    const temp = plan.publicar.find((m) => m.tema.endsWith("setops_246f28aabb02_temperatura/config"))!;
    expect(leer(temp.carga).device.name).toBe("Otra");
    expect(leer(temp.carga).default_entity_id).toBe("sensor.otra_temperatura");
  });

  it("una caja sin leer aún conserva lo que tenía; si no tenía nada, sale con el equipo de siempre", () => {
    const retenidos = retenidosDe([CAJA2]);
    const sinLeer = { ...CAJA2, actuadores: ["atomizador_a", "atomizador_b", "ventilador", "calentador"], sustrato: false, deposito: false, conocido: false };
    const plan = planDiscovery([sinLeer], gruposDeEntidades([sinLeer]), retenidos, O);
    expect(plan.borrar).toEqual([]);
    expect(plan.publicar.some((m) => m.tema.includes("setops_246f28aabb02_"))).toBe(false);
    const nueva = planDiscovery([sinLeer], gruposDeEntidades([sinLeer]), new Map(), O);
    expect(nueva.publicar.filter((m) => m.tema.includes("setops_246f28aabb02_")).length).toBeGreaterThan(10);
  });

  it("no toca lo que no es de setops", () => {
    const retenidos = new Map([["homeassistant/sensor/setops/otra_cosa/config", JSON.stringify({ state_topic: "zigbee2mqtt/x", device: { identifiers: ["x"] } })]]);
    expect(planDiscovery([], gruposDeEntidades([]), retenidos, O).borrar).toEqual(["homeassistant/sensor/setops/otra_cosa/config"]);
  });
});

describe("configuración por variables", () => {
  it("sin URL no hay nada; con ella, prefijo por defecto y credenciales aparte", () => {
    expect(configMqtt({})).toBeNull();
    expect(configMqtt({ SETOPS_MQTT_URL: "http://x" })).toBeNull();
    expect(configMqtt({ SETOPS_MQTT_URL: "mqtt://broker:1883", SETOPS_MQTT_USUARIO: "u", SETOPS_MQTT_CLAVE: "c" })).toEqual({
      url: "mqtt://broker:1883",
      usuario: "u",
      clave: "c",
      prefijo: "homeassistant",
    });
    expect(configMqtt({ SETOPS_MQTT_URL: "mqtts://b", SETOPS_MQTT_PREFIJO: "/ha/" })?.prefijo).toBe("ha");
    expect(urlSinCredenciales("mqtt://u:secreta@broker:1883")).toBe("mqtt://broker:1883");
  });
});

interface Almacen {
  createRetainedStreamCombi(temas: string[]): AsyncIterable<{ topic: string; payload: Buffer }>;
  storeRetained(paquete: { cmd: "publish"; topic: string; payload: Buffer; qos: 0 | 1 | 2; retain: boolean; dup: boolean }): Promise<void>;
}

describe("publicación de verdad (broker en memoria)", () => {
  let broker: Aedes;
  let servidor: Server;
  let url: string;
  let db: DatabaseSync;
  const vivos = new Map<number, EstadoVivo>();
  const fuente = { vivo: (id: number) => vivos.get(id) };
  const publicadores: PublicadorMqtt[] = [];

  beforeEach(async () => {
    broker = await Aedes.createBroker();
    servidor = createServer(broker.handle);
    await new Promise<void>((r) => servidor.listen(0, "127.0.0.1", () => r()));
    url = `mqtt://127.0.0.1:${(servidor.address() as AddressInfo).port}`;
    db = abrirBaseDeDatos(":memory:");
    vivos.clear();
  });
  afterEach(async () => {
    await Promise.all(publicadores.splice(0).map((p) => p.parar()));
    await new Promise<void>((r) => broker.close(() => r()));
    await new Promise<void>((r) => servidor.close(() => r()));
    db.close();
  });

  function alta(nombre: string, mac: string) {
    const sim = new EstacionSimulada({ nombre });
    const e = guardarEstacion({ ...sim.info(), mac }, "192.168.1.40", "manual", db).estacion;
    vivos.set(e.id, { estacionId: e.id, estado: sim.estado(), consignas: sim.consignas, ultimaRespuesta: Date.now(), consignasLeidas: null, ultimoIntento: Date.now(), error: null, avisoGrave: null });
    return e;
  }

  /** Donde el broker guarda lo retenido (sus tipos no lo enseñan). */
  const almacen = () => (broker as unknown as { persistence: Almacen }).persistence;

  /**
   * Lo retenido en el broker: lo que recibiría Home Assistant al suscribirse. Se lee del propio
   * broker, no con un cliente: MQTT no avisa de cuándo ha llegado todo lo retenido, y un cliente que
   * espera un rato fijo ve la lista a medias si la máquina va cargada.
   */
  async function retenido(): Promise<Map<string, string>> {
    const vistos = new Map<string, string>();
    const paquetes = almacen().createRetainedStreamCombi(["homeassistant/#", "setops/#"]);
    for await (const { topic, payload } of paquetes) vistos.set(topic, payload.toString());
    return vistos;
  }

  /** Si ya está retenido todo lo que `p` ha publicado: cada configuración y el último estado. */
  async function todoRetenido(p: PublicadorMqtt): Promise<boolean> {
    const temas = [...(await retenido()).keys()];
    const { entidades } = p.estado();
    return entidades > 0 && temas.filter((t) => t.startsWith("homeassistant/")).length === entidades && temas.includes("setops/general/tareas");
  }

  async function hasta(condicion: () => boolean | Promise<boolean>, ms = 4000) {
    const fin = Date.now() + ms;
    while (!(await condicion())) {
      if (Date.now() > fin) throw new Error("no llega");
      await new Promise((r) => setTimeout(r, 50));
    }
  }

  it("publica configuración, estado y online retenidos, y borra lo de una caja quitada", async () => {
    const a = alta("Estación 1", "24:6F:28:AA:BB:01");
    const b = alta("caja2", "24:6F:28:AA:BB:02");
    const p = new PublicadorMqtt({ config: { url, prefijo: "homeassistant" }, fuente, db: () => db, zona: () => "Europe/Madrid", esperaRetenidosMs: 50, intervaloMinimoMs: 0 });
    publicadores.push(p);
    p.trasVuelta(true);
    await hasta(() => todoRetenido(p));

    let r = await retenido();
    expect(r.get(TEMA_DISPONIBLE)).toBe("online");
    const temp = leer(r.get("homeassistant/sensor/setops/setops_246f28aabb01_temperatura/config")!);
    expect(temp.default_entity_id).toBe("sensor.estacion_1_temperatura");
    const estado = JSON.parse(r.get("setops/estaciones/setops_246f28aabb01")!);
    expect(estado).toMatchObject({ id: a.id, nombre: "Estación 1", conexion: "conectada" });
    expect(typeof estado.control.temperatura_c).toBe("number");
    expect(JSON.parse(r.get("setops/general/resumen")!).estaciones.total).toBe(2);
    expect(r.has("setops/general/alertas")).toBe(true);
    expect(r.has("setops/general/tareas")).toBe(true);
    const deCaja2 = [...r.keys()].filter((t) => t.includes("setops_246f28aabb02"));
    expect(deCaja2.length).toBeGreaterThan(10);
    expect(p.estado()).toMatchObject({ conectado: true, publica: true, ultimoError: null });
    expect(p.estado().entidades).toBe([...r.keys()].filter((t) => t.startsWith("homeassistant/")).length);

    // Se quita la caja 2: fuera su configuración y su estado.
    eliminarEstacion(b.id, db);
    vivos.delete(b.id);
    // Una vuelta tras otra, como el recolector: el publicador sabe lo que hay retenido por lo que el
    // broker le devuelve, y eso puede llegar después de la primera.
    await hasta(async () => {
      p.trasVuelta(true);
      return ![...(await retenido()).keys()].some((t) => t.includes("setops_246f28aabb02"));
    });
    r = await retenido();
    expect(r.has("homeassistant/sensor/setops/setops_246f28aabb01_temperatura/config")).toBe(true);
    expect(r.has(temaEstado(gruposDeEntidades([{ ...CAJA2 }])[0]))).toBe(false);
  });

  it("una web reiniciada borra lo de una caja quitada mientras estaba parada", async () => {
    alta("Estación 1", "24:6F:28:AA:BB:01");
    const b = alta("caja2", "24:6F:28:AA:BB:02");
    const opciones = { config: { url, prefijo: "homeassistant" }, fuente, db: () => db, zona: () => "Europe/Madrid", esperaRetenidosMs: 100, intervaloMinimoMs: 0 };
    const primera = new PublicadorMqtt(opciones);
    primera.trasVuelta(true);
    await hasta(() => todoRetenido(primera));
    await primera.parar();
    const parada = await retenido();
    expect(parada.get(TEMA_DISPONIBLE)).toBe("offline");
    expect([...parada.keys()].some((t) => t.includes("setops_246f28aabb02"))).toBe(true);

    eliminarEstacion(b.id, db);
    vivos.delete(b.id);
    const segunda = new PublicadorMqtt(opciones);
    publicadores.push(segunda);
    // Una vuelta tras otra, como el recolector. El broker confirma la suscripción antes de mandar lo
    // retenido: si tarda más que `esperaRetenidosMs`, la primera publicación aún no sabe de la caja
    // quitada y la borra la vuelta siguiente. Con una sola vuelta no se borraba nunca.
    await hasta(async () => {
      segunda.trasVuelta(true);
      const r = await retenido();
      return r.get(TEMA_DISPONIBLE) === "online" && ![...r.keys()].some((t) => t.includes("setops_246f28aabb02"));
    });
  });

  it("lo retenido que llega después de la primera publicación se borra en la vuelta siguiente", async () => {
    alta("Estación 1", "24:6F:28:AA:BB:01");
    // Una caja que ya no está, retenida de antes, y un broker que tarda en mandar lo retenido.
    const viejo = mensajesDiscovery(gruposDeEntidades([CAJA2]), O).find((m) => m.tema.includes("setops_246f28aabb02"))!;
    await almacen().storeRetained({ cmd: "publish", topic: viejo.tema, payload: Buffer.from(viejo.carga), qos: 1, retain: true, dup: false });
    let soltar = () => {};
    const suelto = new Promise<void>((r) => (soltar = r));
    const original = almacen().createRetainedStreamCombi.bind(almacen());
    almacen().createRetainedStreamCombi = (temas) =>
      Readable.from(
        (async function* () {
          await suelto;
          yield* original(temas);
        })(),
      );
    const p = new PublicadorMqtt({ config: { url, prefijo: "homeassistant" }, fuente, db: () => db, zona: () => "Europe/Madrid", esperaRetenidosMs: 0, intervaloMinimoMs: 0 });
    publicadores.push(p);
    p.trasVuelta(true);
    await hasta(() => p.estado().ultimaPublicacion !== null);
    almacen().createRetainedStreamCombi = original;
    expect((await retenido()).has(viejo.tema)).toBe(true);

    soltar();
    await hasta(async () => {
      p.trasVuelta(true);
      return !(await retenido()).has(viejo.tema);
    });
  });

  describe("disponibilidad cuando algo se para", () => {
    let reloj = Date.now();
    let cliente: MqttClient;
    let otro = false;
    const abierto = async () => {
      alta("Estación 1", "24:6F:28:AA:BB:01");
      const p = new PublicadorMqtt({
        config: { url, prefijo: "homeassistant" },
        fuente,
        db: () => db,
        zona: () => "Europe/Madrid",
        ahora: () => reloj,
        esperaRetenidosMs: 0,
        intervaloMinimoMs: 0,
        otroSondea: () => otro,
        conectar: (u, o) => (cliente = connect(u, o)),
      });
      publicadores.push(p);
      p.trasVuelta(true);
      await hasta(async () => (await disponible()) === "online");
      return p;
    };
    const disponible = async () => (await retenido()).get(TEMA_DISPONIBLE);
    beforeEach(() => {
      reloj = Date.now();
      otro = false;
    });

    it("si el proceso muere, el broker dice offline (LWT)", async () => {
      await abierto();
      cliente.stream.destroy();
      await hasta(() => !cliente.connected);
      await hasta(async () => (await disponible()) === "offline");
    });

    it("con el recolector parado y la web viva, dice offline; al volver, online", async () => {
      const p = await abierto();
      reloj += SIN_VUELTAS_MS;
      p.vigilar();
      expect(await disponible()).toBe("online");
      reloj += 1;
      p.vigilar();
      await hasta(async () => (await disponible()) === "offline");
      expect(p.estado().conectado).toBe(true);
      p.trasVuelta(true);
      await hasta(async () => (await disponible()) === "online");
    });

    it("al dejar de sondear dice offline si no lo hace nadie, y nada si sondea otro proceso", async () => {
      const p = await abierto();
      p.trasVuelta(false);
      await hasta(async () => (await disponible()) === "offline");
      p.trasVuelta(true);
      await hasta(async () => (await disponible()) === "online");
      otro = true;
      p.trasVuelta(false);
      await hasta(() => broker.connectedClients === 0);
      expect(await disponible()).toBe("online");
    });

    it("un offline tardío del proceso anterior no deja las entidades caídas", async () => {
      const p = await abierto();
      await hasta(() => p.estado().ultimaPublicacion !== null);
      const viejo = connect(url);
      await viejo.publishAsync(TEMA_DISPONIBLE, "offline", { qos: 1, retain: true });
      await viejo.endAsync();
      await hasta(async () => (await disponible()) === "online");
    });
  });

  it("sin broker no rompe nada: lo apunta y reintenta", async () => {
    const p = new PublicadorMqtt({ config: { url: "mqtt://127.0.0.1:1", prefijo: "homeassistant" }, fuente, db: () => db });
    publicadores.push(p);
    p.trasVuelta(true);
    await hasta(() => p.estado().ultimoError !== null);
    expect(p.estado()).toMatchObject({ conectado: false, entidades: 0 });
    // Un proceso que deja de sondear cierra la conexión.
    p.trasVuelta(false);
    expect(p.estado().publica).toBe(false);
  });
});
