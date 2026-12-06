// API de lectura para integraciones (docs/api-web.md): las rutas de /api/v1, su acceso
// con SETOPS_API_TOKEN o con la sesión de la web, que solo admiten GET y que nunca
// preguntan a una estación (todo sale de la memoria del recolector y de SQLite).

import type { DatabaseSync } from "node:sqlite";
import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { bearerDe, comprobarToken, rutaApiV1 } from "@/lib/api-v1-acceso";
import { detalleEstacion, historicoEstacion, idDeRuta, listaEstaciones, rangoDeConsulta } from "@/lib/api-v1";
import { crearCultivo } from "@/lib/cultivos";
import { abrirBaseDeDatos } from "@/lib/db";
import { guardarEstacion, type Estacion } from "@/lib/estaciones";
import { guardarLectura } from "@/lib/historico";
import { formatearMetricas, METRICAS, muestrasDeEstaciones } from "@/lib/metricas";
import type { EstadoVivo } from "@/lib/recolector";
import { COOKIE_SESION, crearValorSesion } from "@/lib/sesion";
import { proxy } from "@/proxy";
import { EstacionSimulada } from "../simulador/estacion-simulada";

const prueba = vi.hoisted(() => ({
  cookies: new Map<string, string>(),
  db: null as DatabaseSync | null,
  llamadasEstacion: 0,
}));

vi.mock("next/headers", () => ({
  cookies: async () => ({
    get: (nombre: string) => (prueba.cookies.has(nombre) ? { name: nombre, value: prueba.cookies.get(nombre)! } : undefined),
  }),
  headers: async () => new Headers(),
}));
vi.mock("@/lib/db", async (original) => ({
  ...(await original<typeof import("@/lib/db")>()),
  db: () => prueba.db!,
}));
// Un cliente de la estación que falla si alguien lo crea o lo usa: estas rutas no pueden
// hablar con ninguna estación.
vi.mock("@/lib/api-estacion/cliente", async (original) => {
  const real = await original<typeof import("@/lib/api-estacion/cliente")>();
  class ClienteQueFalla {
    constructor() {
      prueba.llamadasEstacion++;
      throw new Error("La API /api/v1 no puede preguntar a una estación");
    }
  }
  return { ...real, ClienteEstacion: ClienteQueFalla };
});

const TOKEN = "token-de-prueba-para-home-assistant-0123456789";
const CLAVE = "una clave larga de prueba";
const BASE = "http://setops.lan:3000";
const AHORA = Date.UTC(2026, 11, 4, 12, 0, 0);

let estacion: Estacion;
let vivo: EstadoVivo;
let fetchOriginal: typeof fetch;

/** El recolector del proceso, sustituido: solo `vivo` responde; lo que sondea falla. */
function recolectorFalso() {
  const falla = () => {
    prueba.llamadasEstacion++;
    throw new Error("La API /api/v1 no puede sondear una estación");
  };
  return {
    vivo: (id: number) => (id === estacion.id ? vivo : undefined),
    obtener: falla,
    instantanea: falla,
    sondearEstacion: falla,
    sondearDeNuevo: falla,
    vuelta: falla,
    instancia: "prueba",
  };
}

beforeEach(() => {
  vi.useFakeTimers({ now: AHORA, toFake: ["Date"] });
  delete process.env.SETOPS_CLAVE;
  delete process.env.SETOPS_API_TOKEN;
  prueba.cookies.clear();
  prueba.llamadasEstacion = 0;
  prueba.db = abrirBaseDeDatos(":memory:");
  const sim = new EstacionSimulada({ nombre: "caja1", aleatorio: () => 0.5 });
  estacion = guardarEstacion(sim.info(), "192.168.1.40", "manual", prueba.db).estacion;
  const estado = sim.estado();
  estado.control = { temperatura_c: 20, humedad_pct: 50, co2_ppm: 650 };
  vivo = {
    estacionId: estacion.id,
    estado,
    consignas: sim.consignas,
    ultimaRespuesta: AHORA - 4_000,
    consignasLeidas: AHORA - 30_000,
    ultimoIntento: AHORA - 4_000,
    error: null,
    avisoGrave: null,
  };
  for (let m = 5; m >= 1; m--) guardarLectura(estacion.id, estado, sim.consignas, AHORA / 1000 - m * 60, null, prueba.db);
  crearCultivo(estacion.id, { nombre: "Ostra gris", especie: "Pleurotus ostreatus", inicio: AHORA / 1000 - 3 * 86_400 }, prueba.db);
  prueba.db
    .prepare(
      `INSERT INTO alertas (estacion_id, regla, clave, estado, gravedad, titulo, mensaje, desde, activada_en)
       VALUES (?, 'humedad', '', 'activa', 'aviso', 'Humedad baja', 'La humedad lleva 30 min por debajo de la consigna', ?, ?)`,
    )
    .run(estacion.id, AHORA / 1000 - 1800, AHORA / 1000 - 600);
  (globalThis as { __setopsRecolector?: unknown }).__setopsRecolector = recolectorFalso();
  fetchOriginal = globalThis.fetch;
  globalThis.fetch = (() => {
    prueba.llamadasEstacion++;
    return Promise.reject(new Error("La API /api/v1 no puede hacer peticiones de red"));
  }) as typeof fetch;
});
afterEach(() => {
  vi.useRealTimers();
  globalThis.fetch = fetchOriginal;
  (globalThis as { __setopsRecolector?: unknown }).__setopsRecolector = undefined;
  delete process.env.SETOPS_CLAVE;
  delete process.env.SETOPS_API_TOKEN;
  prueba.db?.close();
});

const rutas = {
  lista: () => import("@/app/api/v1/estaciones/route"),
  detalle: () => import("@/app/api/v1/estaciones/[id]/route"),
  historico: () => import("@/app/api/v1/estaciones/[id]/historico/route"),
  metricas: () => import("@/app/api/v1/metricas/route"),
  tareas: () => import("@/app/api/v1/tareas/route"),
};

function pedir(ruta: string, opciones: { metodo?: string; token?: string; autorizacion?: string } = {}) {
  const cabeceras = new Headers();
  if (opciones.token !== undefined) cabeceras.set("authorization", `Bearer ${opciones.token}`);
  if (opciones.autorizacion !== undefined) cabeceras.set("authorization", opciones.autorizacion);
  // La cookie de sesión del navegador, la misma que ven las rutas por `cookies()`.
  const sesion = prueba.cookies.get(COOKIE_SESION);
  if (sesion !== undefined) cabeceras.set("cookie", `${COOKIE_SESION}=${sesion}`);
  return new NextRequest(new URL(ruta, BASE), { method: opciones.metodo ?? "GET", headers: cabeceras });
}

/** Pasa la petición por el proxy y, si sigue, por la ruta, como haría Next. */
async function llamar(ruta: string, opciones: Parameters<typeof pedir>[1] = {}): Promise<Response> {
  const peticion = pedir(ruta, opciones);
  const delProxy = proxy(peticion);
  if (delProxy.headers.get("x-middleware-next") !== "1") return delProxy;
  const url = new URL(ruta, BASE);
  const partes = url.pathname.split("/");
  const metodo = (opciones.metodo ?? "GET") as "GET" | "POST" | "PUT" | "PATCH" | "DELETE";
  if (url.pathname === "/api/v1/estaciones") return (await rutas.lista())[metodo](peticion);
  if (url.pathname === "/api/v1/metricas") return (await rutas.metricas())[metodo](peticion);
  if (url.pathname === "/api/v1/tareas") return (await rutas.tareas())[metodo](peticion);
  const params = Promise.resolve({ id: partes[4] });
  if (partes[5] === "historico") return (await rutas.historico())[metodo](peticion, { params });
  if (url.pathname === "/api/copia") {
    const { GET } = await import("@/app/api/copia/route");
    return GET();
  }
  return (await rutas.detalle())[metodo](peticion, { params });
}

const RUTAS_V1 = () => [
  "/api/v1/estaciones",
  `/api/v1/estaciones/${estacion.id}`,
  `/api/v1/estaciones/${estacion.id}/historico?rango=24h`,
  "/api/v1/metricas",
  "/api/v1/tareas",
];

describe("acceso con SETOPS_CLAVE y SETOPS_API_TOKEN", () => {
  beforeEach(() => {
    process.env.SETOPS_CLAVE = CLAVE;
    process.env.SETOPS_API_TOKEN = TOKEN;
  });

  it("las rutas responden 200 con el token correcto y sin caché", async () => {
    for (const ruta of RUTAS_V1()) {
      const r = await llamar(ruta, { token: TOKEN });
      expect(r.status, ruta).toBe(200);
      expect(r.headers.get("cache-control"), ruta).toBe("no-store");
      const texto = await r.text();
      // El token no sale nunca en una respuesta.
      expect(texto, ruta).not.toContain(TOKEN);
    }
  });

  it("sin token, con otro token o con otro esquema responden 401", async () => {
    for (const ruta of RUTAS_V1()) {
      for (const opciones of [
        {},
        { token: "otro-token" },
        { token: TOKEN.slice(0, -1) },
        { token: `${TOKEN}x` },
        { autorizacion: `Basic ${TOKEN}` },
        { autorizacion: TOKEN },
      ]) {
        const r = await llamar(ruta, opciones);
        expect(r.status, `${ruta} ${JSON.stringify(opciones)}`).toBe(401);
        const texto = await r.text();
        expect(texto).not.toContain(TOKEN);
        expect(JSON.parse(texto)).toMatchObject({ error: "no_autorizado" });
      }
    }
  });

  it("el mismo token no abre /api/copia ni las páginas", async () => {
    const copia = await llamar("/api/copia", { token: TOKEN });
    expect(copia.status).toBe(401);
    // Y la ruta de la copia, aunque no pasara por el proxy, tampoco lo acepta.
    const { GET } = await import("@/app/api/copia/route");
    expect((await GET()).status).toBe(401);
    expect(proxy(pedir("/", { token: TOKEN })).status).toBe(307);
    expect(proxy(pedir(`/estaciones/${estacion.id}`, { token: TOKEN })).status).toBe(307);
    expect(proxy(pedir(`/estaciones/${estacion.id}/exportar.csv`, { token: TOKEN })).status).toBe(401);
    expect(proxy(pedir(`/estaciones/${estacion.id}`, { token: TOKEN, metodo: "POST" })).status).toBe(401);
    // Rutas que se parecen pero no son de /api/v1.
    expect(proxy(pedir("/api/v1estaciones", { token: TOKEN })).status).toBe(401);
    expect(proxy(pedir("/api/v1/../copia", { token: TOKEN })).status).toBe(401);
  });

  it("una sesión válida también vale, sin token", async () => {
    prueba.cookies.set(COOKIE_SESION, crearValorSesion(CLAVE));
    for (const ruta of RUTAS_V1()) {
      expect(proxy(pedir(ruta)).headers.get("x-middleware-next"), ruta).toBe("1");
      expect((await llamar(ruta)).status, ruta).toBe(200);
    }
  });

  it("un token equivocado da 401 aunque haya sesión", async () => {
    prueba.cookies.set(COOKIE_SESION, crearValorSesion(CLAVE));
    expect((await llamar("/api/v1/estaciones", { token: "otro-token" })).status).toBe(401);
  });
});

describe("acceso con solo SETOPS_CLAVE", () => {
  beforeEach(() => {
    process.env.SETOPS_CLAVE = CLAVE;
  });

  it("vale la sesión y un Bearer no abre nada", async () => {
    for (const ruta of RUTAS_V1()) {
      expect((await llamar(ruta, { token: TOKEN })).status, ruta).toBe(401);
      expect((await llamar(ruta)).status, ruta).toBe(401);
    }
    prueba.cookies.set(COOKIE_SESION, crearValorSesion(CLAVE));
    for (const ruta of RUTAS_V1()) expect((await llamar(ruta)).status, ruta).toBe(200);
  });
});

describe("acceso sin SETOPS_CLAVE", () => {
  it("sin ninguna variable está abierta, como el resto de la web", async () => {
    for (const ruta of RUTAS_V1()) expect((await llamar(ruta)).status, ruta).toBe(200);
  });

  it("con solo el token, sigue abierta pero un token equivocado da 401", async () => {
    process.env.SETOPS_API_TOKEN = TOKEN;
    for (const ruta of RUTAS_V1()) {
      expect((await llamar(ruta)).status, ruta).toBe(200);
      expect((await llamar(ruta, { token: TOKEN })).status, ruta).toBe(200);
      expect((await llamar(ruta, { token: "otro" })).status, ruta).toBe(401);
    }
  });
});

describe("solo GET", () => {
  it("POST, PUT, PATCH y DELETE responden 405 en todas las rutas", async () => {
    process.env.SETOPS_CLAVE = CLAVE;
    process.env.SETOPS_API_TOKEN = TOKEN;
    for (const ruta of RUTAS_V1()) {
      for (const metodo of ["POST", "PUT", "PATCH", "DELETE"]) {
        const r = await llamar(ruta, { metodo, token: TOKEN });
        expect(r.status, `${metodo} ${ruta}`).toBe(405);
        expect(r.headers.get("allow")).toBe("GET, HEAD");
      }
    }
  });

  it("405 también sin ninguna variable", async () => {
    for (const ruta of RUTAS_V1()) expect((await llamar(ruta, { metodo: "POST" })).status, ruta).toBe(405);
  });
});

describe("no se pregunta a ninguna estación", () => {
  it("todas las rutas responden con el cliente de la estación y la red rotos", async () => {
    process.env.SETOPS_API_TOKEN = TOKEN;
    process.env.SETOPS_CLAVE = CLAVE;
    for (const ruta of RUTAS_V1()) expect((await llamar(ruta, { token: TOKEN })).status, ruta).toBe(200);
    // Una estación aún sin sondear sale como «comprobando», sin sondearla.
    const otra = guardarEstacion(new EstacionSimulada({ nombre: "caja2" }).info(), "192.168.1.41", "manual", prueba.db!).estacion;
    const r = await llamar(`/api/v1/estaciones/${otra.id}`, { token: TOKEN });
    expect(r.status).toBe(200);
    expect(await r.json()).toMatchObject({ conexion: "comprobando", ultimo_dato: null, edad_dato_s: null, actuadores: {} });
    expect(prueba.llamadasEstacion).toBe(0);
  });
});

describe("contenido de las respuestas", () => {
  it("la lista trae id, nombre, MAC, conexión y resumen", async () => {
    const cuerpo = await (await llamar("/api/v1/estaciones")).json();
    expect(cuerpo.generado_en).toBe(new Date(AHORA).toISOString());
    expect(cuerpo.estaciones).toEqual([
      {
        id: estacion.id,
        nombre: "caja1",
        nombre_red: "caja1",
        mac: estacion.mac,
        conexion: "conectada",
        ultimo_dato: new Date(AHORA - 4_000).toISOString(),
        edad_dato_s: 4,
        resumen: {
          temperatura_c: 20,
          humedad_pct: 50,
          co2_ppm: 650,
          vpd_kpa: expect.closeTo(1.169, 2),
          en_pausa: false,
          alertas_activas: 1,
          cultivo: { nombre: "Ostra gris", dia: 3 },
          cultivos_en_curso: 1,
        },
      },
    ]);
  });

  it("el detalle trae control, actuadores con motivo, consignas, alertas y cultivo", async () => {
    const d = await (await llamar(`/api/v1/estaciones/${estacion.id}`)).json();
    expect(d).toMatchObject({
      id: estacion.id,
      nombre: "caja1",
      mac: estacion.mac,
      conexion: "conectada",
      edad_dato_s: 4,
      control: { temperatura_c: 20, humedad_pct: 50, co2_ppm: 650 },
      consignas: { humedad: { objetivo_pct: 90 } },
      consignas_leidas_en: new Date(AHORA - 30_000).toISOString(),
      alertas_activas: [{ regla: "humedad", gravedad: "aviso", titulo: "Humedad baja" }],
      cultivo: { nombre: "Ostra gris", especie: "Pleurotus ostreatus", dia: 3, cosechado_g: 0 },
    });
    expect(d.control.vpd_kpa).toBeCloseTo(1.17, 1);
    expect(d.control.punto_rocio_c).toBeCloseTo(9.3, 1);
    expect(Object.keys(d.actuadores)).toEqual(expect.arrayContaining(["atomizador_a", "atomizador_b", "ventilador", "calentador"]));
    for (const a of Object.values(d.actuadores) as Record<string, unknown>[]) {
      expect(typeof a.motivo).toBe("string");
      expect(typeof a.encendido).toBe("boolean");
      expect(a).not.toHaveProperty("salida");
    }
    // Ni el token de la estación ni su dirección interna de escritura.
    expect(JSON.stringify(d)).not.toContain("token");
  });

  it("la edad del dato crece y la estación pasa a desconectada sin que se la sondee", () => {
    vivo.ultimaRespuesta = AHORA - 60_000;
    const d = detalleEstacion(estacion.id, recolectorFalso(), AHORA, prueba.db!, "UTC")!;
    expect(d.conexion).toBe("desconectada");
    expect(d.edad_dato_s).toBe(60);
    expect(d.avisos.map((a) => a.tipo)).toContain("desconectada");
  });

  it("el histórico trae los puntos de leerHistorico", async () => {
    const r = await llamar(`/api/v1/estaciones/${estacion.id}/historico`);
    const h = await r.json();
    expect(h).toMatchObject({ id: estacion.id, rango: "24h", cubo_s: 60, hasta_s: AHORA / 1000, desde_s: AHORA / 1000 - 86_400 });
    expect(h.puntos).toHaveLength(5);
    expect(h.puntos[0]).toMatchObject({ temperatura_c: 20, humedad_pct: 50, co2_ppm: 650, hr_objetivo_pct: 90 });
    expect(historicoEstacion(estacion.id, "1a", AHORA, prueba.db!, "UTC")!.cubo_s).toBe(86_400);
  });

  it("rango no válido da 400, y una estación que no existe, 404", async () => {
    expect((await llamar(`/api/v1/estaciones/${estacion.id}/historico?rango=2h`)).status).toBe(400);
    expect((await llamar("/api/v1/estaciones/999")).status).toBe(404);
    expect((await llamar("/api/v1/estaciones/999/historico")).status).toBe(404);
    expect((await llamar("/api/v1/estaciones/abc")).status).toBe(404);
  });

  it("listaEstaciones y detalleEstacion funcionan sin estado en memoria", () => {
    const vacio = { vivo: () => undefined };
    expect(listaEstaciones(vacio, AHORA, prueba.db!, "UTC").estaciones[0]).toMatchObject({
      conexion: "comprobando",
      resumen: { temperatura_c: null, vpd_kpa: null },
    });
    expect(detalleEstacion(estacion.id, vacio, AHORA, prueba.db!, "UTC")).toMatchObject({ control: { vpd_kpa: null } });
  });
});

describe("métricas de Prometheus", () => {
  /** Las líneas de muestra (sin comentarios) que da la memoria del recolector. */
  const muestras = (fuente = recolectorFalso()) =>
    formatearMetricas(muestrasDeEstaciones(fuente, AHORA, prueba.db!))
      .split("\n")
      .filter((l) => l && !l.startsWith("#"));

  it("responde en texto 0.0.4, con HELP y TYPE una vez por métrica", async () => {
    const r = await llamar("/api/v1/metricas");
    expect(r.status).toBe(200);
    expect(r.headers.get("content-type")).toBe("text/plain; version=0.0.4; charset=utf-8");
    expect(r.headers.get("cache-control")).toBe("no-store");
    const texto = await r.text();
    expect(texto.endsWith("\n")).toBe(true);
    const lineas = texto.slice(0, -1).split("\n");
    for (const nombre of Object.keys(METRICAS)) {
      expect(lineas.filter((l) => l.startsWith(`# HELP ${nombre} `))).toHaveLength(1);
      expect(lineas.filter((l) => l === `# TYPE ${nombre} gauge`)).toHaveLength(1);
    }
    for (const l of lineas.filter((l) => !l.startsWith("#"))) {
      expect(l).toMatch(/^setops_[a-z0-9_]+\{estacion="caja1"(,actuador="[a-z_]+")?\} -?\d+(\.\d+)?$/);
    }
    expect(lineas).toEqual(
      expect.arrayContaining([
        'setops_humedad_pct{estacion="caja1"} 50',
        'setops_temperatura_c{estacion="caja1"} 20',
        'setops_co2_ppm{estacion="caja1"} 650',
        'setops_vpd_kpa{estacion="caja1"} 1.169',
        'setops_conectada{estacion="caja1"} 1',
        'setops_alertas_activas{estacion="caja1"} 1',
        'setops_edad_dato_segundos{estacion="caja1"} 4',
      ]),
    );
    expect(lineas.some((l) => l.startsWith('setops_actuador_encendido{estacion="caja1",actuador="calentador"} '))).toBe(true);
  });

  it("omite los valores nulos o no finitos y los actuadores sin instalar", () => {
    vivo.estado!.control = { temperatura_c: null, humedad_pct: null, co2_ppm: Number.NaN };
    vivo.estado!.wifi_rssi_dbm = null;
    vivo.estado!.actuadores.calentador.instalado = false;
    const texto = muestras().join("\n");
    for (const nombre of ["humedad_pct", "temperatura_c", "co2_ppm", "vpd_kpa", "wifi_rssi_dbm"]) {
      expect(texto).not.toContain(`setops_${nombre}`);
    }
    expect(texto).not.toContain("calentador");
    expect(texto).not.toMatch(/NaN|null|undefined/);
    expect(texto).toContain("setops_uptime_segundos");
  });

  it("desconectada no repite las últimas medidas", () => {
    vivo.ultimaRespuesta = AHORA - 60_000;
    expect(muestras()).toEqual([
      'setops_conectada{estacion="caja1"} 0',
      'setops_alertas_activas{estacion="caja1"} 1',
      'setops_edad_dato_segundos{estacion="caja1"} 60',
    ]);
  });

  it("sin sondear todavía, solo las alertas", () => {
    expect(muestras({ ...recolectorFalso(), vivo: () => undefined })).toEqual(['setops_alertas_activas{estacion="caja1"} 1']);
  });

  it("escapa las etiquetas", () => {
    const texto = formatearMetricas([{ metrica: "setops_conectada", etiquetas: { estacion: 'a"b\\c\nd' }, valor: 1 }]);
    expect(texto).toContain('setops_conectada{estacion="a\\"b\\\\c\\nd"} 1\n');
  });

  it("con dos estaciones del mismo nombre, añade el id para no repetir series", () => {
    const otra = guardarEstacion(
      { ...new EstacionSimulada({ nombre: "caja1" }).info(), mac: "24:6F:28:AA:BB:99" },
      "192.168.1.41",
      "manual",
      prueba.db!,
    ).estacion;
    const lineas = muestras();
    expect(lineas).toContain(`setops_alertas_activas{estacion="caja1",id="${estacion.id}"} 1`);
    expect(lineas).toContain(`setops_alertas_activas{estacion="caja1",id="${otra.id}"} 0`);
  });
});

describe("utilidades", () => {
  it("bearerDe, rutaApiV1, idDeRuta y rangoDeConsulta", () => {
    expect(bearerDe("Bearer abc")).toBe("abc");
    expect(bearerDe("bearer  abc ")).toBe("abc");
    expect(bearerDe("Bearer")).toBeNull();
    expect(bearerDe("Bearer a b")).toBeNull();
    expect(bearerDe("Basic abc")).toBeNull();
    expect(bearerDe(null)).toBeNull();
    expect(rutaApiV1("/api/v1")).toBe(true);
    expect(rutaApiV1("/api/v1/estaciones")).toBe(true);
    expect(rutaApiV1("/api/v10")).toBe(false);
    expect(rutaApiV1("/api/copia")).toBe(false);
    expect(idDeRuta("12")).toBe(12);
    expect(idDeRuta("012")).toBeNull();
    expect(idDeRuta("-1")).toBeNull();
    expect(idDeRuta("1e3")).toBeNull();
    expect(rangoDeConsulta(null)).toBe("24h");
    expect(rangoDeConsulta("7d")).toBe("7d");
    expect(rangoDeConsulta("toString")).toBeNull();
  });

  it("comprobarToken solo cuenta con SETOPS_API_TOKEN definida", () => {
    const con = (v: string) => new Headers({ authorization: v });
    expect(comprobarToken(con(`Bearer ${TOKEN}`), {})).toBe("sin_token");
    expect(comprobarToken(con(`Bearer ${TOKEN}`), { SETOPS_API_TOKEN: "  " })).toBe("sin_token");
    expect(comprobarToken(con(`Bearer ${TOKEN}`), { SETOPS_API_TOKEN: TOKEN })).toBe("token");
    expect(comprobarToken(con("Bearer otro"), { SETOPS_API_TOKEN: TOKEN })).toBe("token_invalido");
    expect(comprobarToken(new Headers(), { SETOPS_API_TOKEN: TOKEN })).toBe("sin_token");
  });
});
