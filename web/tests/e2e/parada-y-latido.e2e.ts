// Que alguien avise si es setops lo que se para, de extremo a extremo: la web arranca con un
// monitor de latidos de mentira, un webhook y un broker MQTT en memoria, sobre una base cuyo
// recolector dejó de trabajar hace una hora. Llegan el latido y el aviso de la parada; la
// dirección del latido no sale en ninguna página, y al parar la web el broker dice `offline`.

import { createServer, type Server } from "node:http";
import { createServer as createServerTcp, type AddressInfo, type Server as ServidorTcp } from "node:net";
import { Aedes } from "aedes";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { arrancarEntorno, type EntornoE2E } from "./entorno";

let e: EntornoE2E;
let monitor: Server;
let broker: Aedes;
let tcp: ServidorTcp;
let parada = false;
const latidos: { metodo?: string; cuerpo: string }[] = [];
const avisos: { tipo: string; mensaje: string; parada?: { desde: string; hasta: string } }[] = [];
const disponible: string[] = [];
const INICIO = Date.now() - 3600_000;

beforeAll(async () => {
  monitor = createServer((peticion, respuesta) => {
    let cuerpo = "";
    peticion.on("data", (d: Buffer) => (cuerpo += d.toString()));
    peticion.on("end", () => {
      if (peticion.url === "/api/push/token-secreto") latidos.push({ metodo: peticion.method, cuerpo });
      else avisos.push(JSON.parse(cuerpo));
      respuesta.end("ok");
    });
  });
  await new Promise<void>((listo) => monitor.listen(0, "127.0.0.1", listo));
  broker = await Aedes.createBroker();
  broker.on("publish", (p) => {
    if (p.topic === "setops/disponible") disponible.push(p.payload.toString());
  });
  tcp = createServerTcp(broker.handle);
  await new Promise<void>((listo) => tcp.listen(0, "127.0.0.1", listo));
  const puerto = (s: { address(): unknown }) => (s.address() as AddressInfo).port;
  e = await arrancarEntorno(
    [{ nombre: "caja1" }],
    (db) => void db.prepare("INSERT INTO lider (recurso, instancia, renovado_en) VALUES ('recolector', 'anterior', ?)").run(INICIO),
    {
      SETOPS_LATIDO_URL: `http://127.0.0.1:${puerto(monitor)}/api/push/token-secreto`,
      SETOPS_WEBHOOK_URL: `http://127.0.0.1:${puerto(monitor)}/aviso`,
      SETOPS_MQTT_URL: `mqtt://127.0.0.1:${puerto(tcp)}`,
    },
  );
}, 600_000);

afterAll(async () => {
  if (!parada) await e?.parar();
  await new Promise<void>((listo) => broker.close(() => listo()));
  await Promise.all([monitor, tcp].map((s) => new Promise((listo) => s.close(listo))));
});

async function hasta(condicion: () => boolean, plazoMs: number) {
  const fin = Date.now() + plazoMs;
  while (!condicion()) {
    if (Date.now() > fin) throw new Error("no llega");
    await new Promise((r) => setTimeout(r, 250));
  }
}

describe("si es setops lo que se para", () => {
  it("late sin mandar datos, y la dirección no sale en ninguna página", { timeout: 120_000 }, async () => {
    await hasta(() => latidos.length > 0, 60_000);
    expect(latidos[0]).toEqual({ metodo: "GET", cuerpo: "" });
    const sistema = (await (await e.pedir("/sistema")).text()).replaceAll("<!-- -->", "");
    expect(sistema).toContain('data-latido="bien"');
    for (const ruta of ["/sistema", "/sistema/errores", "/sistema/errores/descargar", "/sistema/integraciones", "/api/salud", "/actividad"]) {
      const r = await e.pedir(ruta);
      expect(r.status, ruta).toBe(200);
      expect(await r.text(), ruta).not.toContain("token-secreto");
    }
  });

  it("cuenta por los canales entre qué horas ha estado parado", { timeout: 150_000 }, async () => {
    await hasta(() => avisos.some((a) => a.tipo === "parada"), 120_000);
    const aviso = avisos.find((a) => a.tipo === "parada")!;
    expect(aviso.mensaje).toMatch(/^setops ha estado parado del? .+ al? .+/);
    expect(Math.abs(Date.parse(aviso.parada!.desde) - INICIO)).toBeLessThan(1_000);
    expect(Date.parse(aviso.parada!.hasta)).toBeGreaterThan(INICIO + 3600_000 - 1_000);
    expect(await (await e.pedir("/actividad")).text()).toContain("setops ha estado parado");
  });

  it("al parar la web, las entidades de Home Assistant quedan como no disponibles", { timeout: 60_000 }, async () => {
    expect(disponible.at(-1)).toBe("online");
    parada = true;
    await e.parar();
    await hasta(() => disponible.at(-1) === "offline", 10_000);
  });
});
