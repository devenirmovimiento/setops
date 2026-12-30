// El aviso de que setops ha estado parado (src/lib/parada.ts): lo detecta el recolector al volver a
// tomar su cerrojo, tras un corte y tras una parada ordenada, y sale por los canales.

import type { DatabaseSync } from "node:sqlite";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { canalWebhook, type Canal, type Notificacion } from "@/lib/canales-alerta";
import { listarActividad } from "@/lib/centro-actividad";
import { abrirBaseDeDatos } from "@/lib/db";
import { PARADA_LARGA_MS, anotarParada, entregarAvisoParada } from "@/lib/parada";
import { Recolector } from "@/lib/recolector";

const ZONA = "Europe/Madrid";
/** Las 14:28 en Madrid. */
const PARADA = Date.UTC(2026, 11, 1, 13, 28, 0);
const VUELTA = Date.UTC(2026, 11, 1, 14, 26, 0);

let db: DatabaseSync;
let reloj: number;
let enviados: Notificacion[];
let roto: boolean;
const canal: Canal = {
  nombre: "ntfy",
  enviar: async (n) => {
    if (roto) throw new Error("sin red");
    enviados.push(n);
  },
};

beforeEach(() => {
  db = abrirBaseDeDatos(":memory:");
  enviados = [];
  roto = false;
  reloj = PARADA;
  vi.spyOn(console, "info").mockImplementation(() => {});
  vi.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => {
  vi.restoreAllMocks();
  db.close();
});

/** Un proceso nuevo de la web sobre la misma base. */
const proceso = (instancia: string, canales: Canal[] = [canal]) =>
  new Recolector({ db, ahora: () => reloj, liderazgo: true, instancia, alVolverDeParada: (d, h) => anotarParada(d, h, { db, canales, zona: ZONA }) });
const entregar = () => entregarAvisoParada(reloj, { db, canales: [canal], zona: ZONA });
const sucesos = () => db.prepare("SELECT tipo, gravedad, mensaje FROM sucesos_web ORDER BY id").all();

describe("aviso de parada", () => {
  it.each([
    ["un corte de luz (el cerrojo se queda)", false],
    ["una parada ordenada (el cerrojo se suelta)", true],
  ])("tras %s avisa con el inicio y el final, una sola vez", async (_que, ordenada) => {
    const antes = proceso("a");
    await antes.vuelta();
    if (ordenada) antes.soltarLiderazgo();
    reloj = VUELTA;
    const despues = proceso("b");
    await despues.vuelta();
    reloj += 60_000;
    await entregar();
    expect(enviados).toHaveLength(1);
    expect(enviados[0]).toMatchObject({
      tipo: "parada",
      titulo: "setops ha estado parado",
      mensaje: expect.stringContaining("setops ha estado parado de 14:28 a 15:26 (58 min)"),
      parada: { desde: new Date(PARADA).toISOString(), hasta: new Date(VUELTA).toISOString() },
    });
    expect(sucesos()).toEqual([{ tipo: "parada", gravedad: "aviso", mensaje: "setops ha estado parado de 14:28 a 15:26 (58 min)" }]);
    await despues.vuelta();
    reloj += 60_000;
    await entregar();
    expect(enviados).toHaveLength(1);
  });

  it("no avisa en una instalación nueva, tras un reinicio corto ni con otro proceso al relevo", async () => {
    const a = proceso("a");
    await a.vuelta();
    a.soltarLiderazgo();
    reloj += PARADA_LARGA_MS;
    const b = proceso("b");
    await b.vuelta();
    for (let i = 0; i < 100; i++) {
      reloj += 10_000;
      await b.vuelta();
      await a.vuelta();
    }
    b.soltarLiderazgo();
    await a.vuelta();
    expect(a.esLider()).toBe(true);
    expect(sucesos()).toEqual([]);
  });

  it("lo ve también sin reiniciar: equipo suspendido, o la hora corregida después de arrancar", async () => {
    const a = proceso("a");
    await a.vuelta();
    reloj = VUELTA;
    await a.vuelta();
    expect(sucesos()).toHaveLength(1);
  });

  it("si la red aún no está, lo reintenta; con días distintos, dice el día", async () => {
    await proceso("a").vuelta();
    reloj = VUELTA + 24 * 3600_000;
    await proceso("b").vuelta();
    roto = true;
    reloj += 60_000;
    await entregar();
    expect(enviados).toHaveLength(0);
    roto = false;
    reloj += 5 * 60_000;
    await entregar();
    expect(enviados[0].mensaje).toMatch(/^setops ha estado parado del 1 dic, 14:28 al 2 dic, 15:26 /);
  });

  it("si no se entrega en un día, se abandona y queda en la actividad", async () => {
    await proceso("a").vuelta();
    reloj = VUELTA;
    await proceso("b").vuelta();
    roto = true;
    reloj += 24 * 3600_000;
    await entregar();
    expect(sucesos().map((s) => (s as { tipo: string }).tipo)).toEqual(["parada", "envio_abandonado"]);
  });

  it("sin canales queda en la actividad y no sale ninguna petición", async () => {
    await proceso("a", []).vuelta();
    reloj = VUELTA;
    await proceso("b", []).vuelta();
    expect(sucesos()).toHaveLength(1);
    expect(JSON.stringify(listarActividad({}, {}, db))).toContain("setops ha estado parado de 14:28 a 15:26");
    expect(db.prepare("SELECT 1 FROM ajustes_web WHERE clave = 'aviso_parada_pendiente'").get()).toBeUndefined();
  });

  it("el webhook lleva las dos horas", async () => {
    let cuerpo = "";
    const fetch_ = (async (_u: unknown, o?: RequestInit) => {
      cuerpo = String(o?.body);
      return new Response("ok");
    }) as typeof fetch;
    const webhook = canalWebhook(new URL("http://gancho.test/x"));
    anotarParada(PARADA, VUELTA, { db, canales: [webhook], zona: ZONA });
    await entregarAvisoParada(VUELTA + 60_000, { db, canales: [webhook], fetch: fetch_, zona: ZONA });
    expect(JSON.parse(cuerpo)).toMatchObject({ origen: "setops", tipo: "parada", alerta: null, parada: { desde: "2026-12-01T13:28:00.000Z", hasta: "2026-12-01T14:26:00.000Z" } });
  });
});
