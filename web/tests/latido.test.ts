// El latido saliente (src/lib/latido.ts): solo sale con el recolector vivo y guardando lecturas,
// y su dirección no aparece en el registro, en el registro de errores ni en la página.

import type { DatabaseSync } from "node:sqlite";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { EstadoDelLatido } from "@/app/sistema/estado-latido";
import { abrirBaseDeDatos } from "@/lib/db";
import { guardarEstacion, type Estacion } from "@/lib/estaciones";
import { Latido, PERIODO_LATIDO_MS, REINTENTO_LATIDO_MS, SIN_VUELTAS_MS, iniciarLatido, latido } from "@/lib/latido";
import { Recolector } from "@/lib/recolector";
import { componerRegistro } from "@/lib/registro-errores";
import { anotarErrorWeb } from "@/lib/errores-web";
import { VARIABLES_DESPLIEGUE, estadoVariable } from "@/lib/variables-despliegue";
import { arrancarSimulador, type SimuladorEnMarcha } from "../simulador/estacion-simulada";

const URL_SECRETA = "http://ana:clave-larga@kuma.lan:3001/api/push/TOKEN-SECRETO?status=up";
const PARTES_SECRETAS = ["kuma", "TOKEN-SECRETO", "clave-larga", "api/push"];
const INICIO = Date.UTC(2026, 11, 1, 10, 0, 0);

let sim: SimuladorEnMarcha;
let db: DatabaseSync;
let reloj: number;
let recolector: Recolector;
let caja: Estacion;
let responder: () => Promise<Response>;
const fetch_ = vi.fn<typeof fetch>(() => responder());
const global_ = globalThis as { __setopsLatido?: unknown };

beforeEach(async () => {
  sim = await arrancarSimulador({ nombre: "caja1", host: "127.0.0.1", reloj: false });
  sim.estacion.conHistorial = false;
  db = abrirBaseDeDatos(":memory:");
  caja = guardarEstacion(sim.estacion.info(), `127.0.0.1:${sim.puerto}`, "manual", db).estacion;
  reloj = INICIO;
  recolector = new Recolector({ db, ahora: () => reloj });
  responder = async () => new Response("ok");
  fetch_.mockClear();
  delete global_.__setopsLatido;
});
afterEach(async () => {
  vi.restoreAllMocks();
  delete global_.__setopsLatido;
  await sim.parar();
  db.close();
});

/** Un latido enganchado al recolector, con lo que hay que esperar de cada vuelta. */
function enganchar(url = URL_SECRETA): { l: Latido; vuelta: (ms?: number) => Promise<void> } {
  const l = new Latido({ url, fuente: recolector, db: () => db, ahora: () => reloj, fetch: fetch_ });
  let envio: Promise<void> = Promise.resolve();
  recolector.alTerminarVuelta((sondea) => void (envio = l.trasVuelta(sondea)));
  return {
    l,
    vuelta: async (ms = 10_000) => {
      reloj += ms;
      await recolector.vuelta();
      await envio;
    },
  };
}

describe("cuándo late", () => {
  it("con el recolector vivo, uno cada periodo; con él parado, ninguno aunque la web siga", async () => {
    const { l, vuelta } = enganchar();
    await vuelta();
    expect(fetch_).toHaveBeenCalledTimes(1);
    for (let t = 0; t < PERIODO_LATIDO_MS - 10_000; t += 10_000) await vuelta();
    expect(fetch_).toHaveBeenCalledTimes(1);
    await vuelta();
    expect(fetch_).toHaveBeenCalledTimes(2);
    expect(l.estado()).toMatchObject({ detenido: null, fallos: 0, ultimoOk: reloj });

    // El recolector deja de dar vueltas: pasa una hora y no sale nada más.
    reloj += 3600_000;
    expect(fetch_).toHaveBeenCalledTimes(2);
    expect(l.estado().detenido).toBe("el recolector está parado");
  });

  it("si las lecturas de una caja que responde no se guardan, no late; al arreglarse, vuelve", async () => {
    const { l, vuelta } = enganchar();
    await vuelta();
    vi.spyOn(console, "error").mockImplementation(() => {});
    db.exec("CREATE TRIGGER lleno BEFORE INSERT ON lecturas BEGIN SELECT RAISE(FAIL, 'database or disk is full'); END");
    for (let i = 0; i < 5; i++) await vuelta(60_000);
    const antes = fetch_.mock.calls.length;
    for (let i = 0; i < 10; i++) await vuelta(60_000);
    expect(fetch_).toHaveBeenCalledTimes(antes);
    expect(l.estado().detenido).toBe("no se guardan las lecturas de «caja1»");
    db.exec("DROP TRIGGER lleno");
    await vuelta(60_000);
    expect(fetch_).toHaveBeenCalledTimes(antes + 1);
    expect(l.estado().detenido).toBeNull();
  });

  it("una caja apagada no lo para: de eso avisa la web", async () => {
    const { vuelta } = enganchar();
    db.prepare("UPDATE estaciones SET direccion = '127.0.0.1:1' WHERE id = ?").run(caja.id);
    await vuelta();
    expect(fetch_).toHaveBeenCalledTimes(1);
  });

  it("no late el proceso que no sondea", async () => {
    const { l } = enganchar();
    await l.trasVuelta(false);
    expect(fetch_).not.toHaveBeenCalled();
    expect(l.estado().sondea).toBe(false);
  });

  it("si el reloj se atrasa de golpe, no espera a que alcance la hora de antes", async () => {
    const l = new Latido({ url: URL_SECRETA, fuente: { vivo: () => undefined }, db: () => db, ahora: () => reloj, fetch: fetch_ });
    await l.trasVuelta(true);
    reloj -= 3600_000;
    await l.trasVuelta(true);
    expect(fetch_).toHaveBeenCalledTimes(2);
  });

  it("es un GET sin cuerpo ni datos, con las credenciales en su cabecera", async () => {
    const { vuelta } = enganchar();
    await vuelta();
    const [direccion, opciones] = fetch_.mock.calls[0];
    expect(direccion).toBe("http://kuma.lan:3001/api/push/TOKEN-SECRETO?status=up");
    expect(opciones?.method ?? "GET").toBe("GET");
    expect(opciones?.body).toBeUndefined();
    expect(Object.keys(opciones?.headers ?? {})).toEqual(["Authorization"]);
  });
});

describe("sin configurar", () => {
  it("sin la variable, o en modo demo, no se engancha ni pide nada", () => {
    const alTerminarVuelta = vi.fn();
    const fuente = { alTerminarVuelta, vivo: () => undefined };
    for (const env of [{}, { SETOPS_LATIDO_URL: "  " }, { SETOPS_LATIDO_URL: URL_SECRETA, SETOPS_DEMO: "si" }]) {
      delete global_.__setopsLatido;
      iniciarLatido(fuente, env);
      expect(latido()).toBeNull();
    }
    expect(alTerminarVuelta).not.toHaveBeenCalled();
    delete global_.__setopsLatido;
    iniciarLatido(fuente, { SETOPS_LATIDO_URL: URL_SECRETA });
    expect(alTerminarVuelta).toHaveBeenCalledTimes(1);
  });
});

describe("la dirección es un secreto", () => {
  it("no sale en el registro, en el registro de errores, en el estado ni en la página, falle como falle", async () => {
    const escrito: string[] = [];
    for (const nivel of ["log", "info", "warn", "error"] as const) {
      vi.spyOn(console, nivel).mockImplementation((...a: unknown[]) => {
        escrito.push(a.map(String).join(" "));
        // Como `vigilarConsola`: lo que avisa el servidor va al registro de errores.
        anotarErrorWeb({ origen: "servidor", mensaje: a.map(String).join(" ") }, Math.floor(reloj / 1000), db);
      });
    }
    const fallos: (() => Promise<Response>)[] = [
      async () => new Response("no", { status: 404 }),
      async () => {
        throw Object.assign(new TypeError(`fetch failed ${URL_SECRETA}`), { cause: { code: "ENOTFOUND", hostname: "kuma.lan" } });
      },
      async () => {
        throw new TypeError(`Failed to parse URL from ${URL_SECRETA}`);
      },
    ];
    const paginas: string[] = [];
    for (const f of fallos) {
      const { l, vuelta } = enganchar();
      responder = f;
      await vuelta();
      expect(l.estado().fallos).toBe(1);
      const pagina = renderToStaticMarkup(EstadoDelLatido({ estado: l.estado(), ahora_s: reloj / 1000 }));
      expect(pagina).toContain('data-latido="falla"');
      paginas.push(pagina, JSON.stringify(l.estado()));
      responder = async () => new Response("ok");
      await vuelta(REINTENTO_LATIDO_MS);
      expect(l.estado()).toMatchObject({ fallos: 0, error: null });
    }
    // Una que no vale tampoco se repite.
    const rara = new Latido({ url: "ftp://kuma.lan/TOKEN-SECRETO", fuente: recolector, ahora: () => reloj });
    new Latido({ url: "http://a%ZZ:clave-larga@kuma.lan/", fuente: recolector, ahora: () => reloj });
    paginas.push(renderToStaticMarkup(EstadoDelLatido({ estado: rara.estado(), ahora_s: reloj / 1000 })));

    expect(escrito.filter((t) => t.includes("Latido"))).toHaveLength(6);
    expect(paginas[0]).toContain("respondió HTTP 404");
    expect(paginas[2]).toContain("no se pudo conectar (ENOTFOUND)");
    const errores = JSON.stringify(db.prepare("SELECT * FROM errores_web").all());
    expect(errores).toContain("Latido");
    // Aunque alguien lo hubiera escrito en un error, el registro que se envía lo tapa.
    anotarErrorWeb({ origen: "/sistema", mensaje: `algo con ${URL_SECRETA}` }, Math.floor(reloj / 1000), db);
    const registro = componerRegistro({}, { db, ahora_s: Math.floor(reloj / 1000), env: { SETOPS_LATIDO_URL: URL_SECRETA }, vivo: () => undefined, zona: "UTC" }).texto;
    expect(registro).toContain("Latido");
    const variable = estadoVariable(VARIABLES_DESPLIEGUE.find((v) => v.nombre === "SETOPS_LATIDO_URL")!, { SETOPS_LATIDO_URL: URL_SECRETA });
    expect(variable).toBe("Definida");
    for (const texto of [...escrito, ...paginas, errores, registro]) for (const s of PARTES_SECRETAS) expect(texto).not.toContain(s);
  });
});

describe("en Sistema", () => {
  const base = { invalida: false, sondea: true, detenido: null, ultimoOk: null, fallos: 0, fallandoDesde: null, error: null };
  const html = (e: Parameters<typeof EstadoDelLatido>[0]["estado"]) => renderToStaticMarkup(EstadoDelLatido({ estado: e, ahora_s: INICIO / 1000 }));
  it("dice cómo va en cada caso", () => {
    expect(html(null)).toContain('data-latido="sin-configurar"');
    expect(html(base)).toContain("sin envíos todavía");
    expect(html({ ...base, ultimoOk: INICIO - 60_000 })).toMatch(/data-latido="bien".*último envío hace 1 min/);
    expect(html({ ...base, sondea: false })).toContain('data-latido="otro-proceso"');
    expect(html({ ...base, detenido: "el recolector está parado" })).toContain("no se envía</strong>: el recolector está parado");
    expect(html({ ...base, invalida: true })).toContain("no es una dirección http(s) válida");
  });
  it("sin ninguna vuelta desde que arrancó, dice que el recolector está parado", () => {
    const l = new Latido({ url: URL_SECRETA, fuente: recolector, ahora: () => reloj });
    expect(l.estado().detenido).toBeNull();
    reloj += SIN_VUELTAS_MS + 1;
    expect(l.estado().detenido).toBe("el recolector está parado");
  });
});
