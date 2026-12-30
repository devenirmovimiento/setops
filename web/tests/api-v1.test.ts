// API de lectura para integraciones (docs/api-web.md): las rutas de /api/v1, su acceso
// con SETOPS_API_TOKEN o con la sesión de la web, que solo admiten GET y que nunca
// preguntan a una estación (todo sale de la memoria del recolector y de SQLite).

import type { DatabaseSync } from "node:sqlite";
import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { bearerDe, comprobarToken, rutaApiV1 } from "@/lib/api-v1-acceso";
import {
  detalleEstacion,
  historicoEstacion,
  idDeRuta,
  listaAlertas,
  listaCultivos,
  listaEstaciones,
  rangoDeConsulta,
  resumenGeneral,
} from "@/lib/api-v1";
import { anotar, cambiarPlazas, cerrarCultivo, crearCultivo, eliminarAnotacion } from "@/lib/cultivos";
import { abrirBaseDeDatos } from "@/lib/db";
import { guardarEstacion, type Estacion } from "@/lib/estaciones";
import { guardarLectura } from "@/lib/historico";
import { formatearMetricas, METRICAS, muestrasDeEstaciones } from "@/lib/metricas";
import { programar } from "@/lib/programaciones";
import type { EstadoVivo } from "@/lib/recolector";
import { crearTarea } from "@/lib/tareas";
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
  cultivos: () => import("@/app/api/v1/cultivos/route"),
  medidas: () => import("@/app/api/v1/cultivos/[id]/medidas/route"),
  alertas: () => import("@/app/api/v1/alertas/route"),
  resumen: () => import("@/app/api/v1/resumen/route"),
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
  const metodo = (opciones.metodo ?? "GET") as "GET" | "POST" | "PUT" | "PATCH" | "DELETE" | "OPTIONS";
  if (url.pathname === "/api/v1/estaciones") return (await rutas.lista())[metodo](peticion);
  if (url.pathname === "/api/v1/metricas") return (await rutas.metricas())[metodo](peticion);
  if (url.pathname === "/api/v1/tareas") return (await rutas.tareas())[metodo](peticion);
  if (url.pathname === "/api/v1/cultivos") return (await rutas.cultivos())[metodo](peticion);
  if (url.pathname === "/api/v1/alertas") return (await rutas.alertas())[metodo](peticion);
  if (url.pathname === "/api/v1/resumen") return (await rutas.resumen())[metodo](peticion);
  const params = Promise.resolve({ id: partes[4] });
  if (partes[5] === "medidas") return (await rutas.medidas())[metodo](peticion, { params });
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
  "/api/v1/cultivos",
  "/api/v1/cultivos/1/medidas",
  "/api/v1/alertas",
  "/api/v1/resumen",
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

  it("el 401 del proxy es el mismo que el de la ruta", async () => {
    for (const ruta of RUTAS_V1()) {
      // Sin Bearer ni sesión lo corta el proxy; con otro token, la ruta.
      const delProxy = proxy(pedir(ruta));
      expect(delProxy.headers.get("x-middleware-next"), ruta).toBeNull();
      const deLaRuta = await llamar(ruta, { token: "otro-token" });
      for (const r of [delProxy, deLaRuta]) {
        expect(r.status, ruta).toBe(401);
        expect(r.headers.get("cache-control"), ruta).toBe("no-store");
        expect(r.headers.get("www-authenticate"), ruta).toBe('Bearer realm="setops"');
      }
      expect(await delProxy.json(), ruta).toEqual(await deLaRuta.json());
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
  it("POST, PUT, PATCH, DELETE y OPTIONS responden 405 en todas las rutas", async () => {
    process.env.SETOPS_CLAVE = CLAVE;
    process.env.SETOPS_API_TOKEN = TOKEN;
    for (const ruta of RUTAS_V1()) {
      for (const metodo of ["POST", "PUT", "PATCH", "DELETE", "OPTIONS"]) {
        const r = await llamar(ruta, { metodo, token: TOKEN });
        expect(r.status, `${metodo} ${ruta}`).toBe(405);
        expect(r.headers.get("allow")).toBe("GET, HEAD");
      }
    }
  });

  it("405 también sin ninguna variable", async () => {
    for (const ruta of RUTAS_V1()) {
      expect((await llamar(ruta, { metodo: "POST" })).status, ruta).toBe(405);
      expect((await llamar(ruta, { metodo: "OPTIONS" })).status, ruta).toBe(405);
    }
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
        zona: null,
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
          alertas_pospuestas: 0,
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

describe("medidas de un cultivo", () => {
  it("las de su diario, de la más antigua a la más reciente, sin las de la papelera", async () => {
    const db = prueba.db!;
    const t = AHORA / 1000;
    const borrada = anotar(1, { tipo: "medida", medida: "peso", valor: 1, ts: t - 60 }, db);
    eliminarAnotacion(borrada.id, db);
    anotar(1, { tipo: "medida", medida: "peso", valor: 0.9, unidad_medida: "kg", ejemplar: "Bloque 1", ts: t - 3600 }, db);
    anotar(1, { tipo: "medida", medida: "Grosor del tallo", valor: 4, unidad_medida: "mm", ts: t - 2 * 86_400 }, db);
    anotar(1, { tipo: "nota", texto: "No es una medida" }, db);
    const r = await llamar("/api/v1/cultivos/1/medidas");
    expect(r.status).toBe(200);
    const cuerpo = await r.json();
    expect(cuerpo.cultivo).toMatchObject({ id: 1, nombre: "Ostra gris", fin: null });
    expect(cuerpo.medidas).toEqual([
      { id: 3, cuando: "2026-12-02T12:00:00.000Z", dia: 1, medida: "Grosor del tallo", nombre: "Grosor del tallo", valor: 4, unidad: "mm", ejemplar: null },
      { id: 2, cuando: "2026-12-04T11:00:00.000Z", dia: 3, medida: "peso", nombre: "Peso", valor: 0.9, unidad: "kg", ejemplar: "Bloque 1" },
    ]);
    expect((await llamar("/api/v1/cultivos/999/medidas")).status).toBe(404);
    expect((await llamar("/api/v1/cultivos/x/medidas")).status).toBe(404);
  });
});

describe("cultivos, alertas y resumen", () => {
  const H = 3600;
  const ahora_s = AHORA / 1000;

  it("/api/v1/cultivos trae cada cultivo en curso con su caja, su fase y el próximo cambio", async () => {
    const [ostra] = listaCultivos(AHORA, prueba.db!, "UTC").cultivos;
    programar(ostra.id, { perfil: "predefinido:girgola", cuando: ahora_s + 2 * 86_400, fase: { nombre: "Fructificación", dias: 10 } }, ahora_s, prueba.db!);
    anotar(ostra.id, { tipo: "cosecha", texto: "Primera oleada", ts: ahora_s - H, peso_g: 350 }, prueba.db!);
    // Uno que no manda en la misma caja, y uno cerrado que no sale.
    cambiarPlazas(estacion.id, 3, prueba.db!);
    crearCultivo(estacion.id, { nombre: "Shiitake", inicio: ahora_s - 86_400 }, prueba.db!);
    const cerrado = crearCultivo(estacion.id, { nombre: "Cerrado", inicio: ahora_s - 9 * 86_400 }, prueba.db!);
    cerrarCultivo(cerrado.id, ahora_s - H, prueba.db!);

    const r = await llamar("/api/v1/cultivos");
    expect(r.status).toBe(200);
    const cuerpo = await r.json();
    expect(cuerpo.generado_en).toBe(new Date(AHORA).toISOString());
    expect(cuerpo.cultivos.map((c: { nombre: string }) => c.nombre)).toEqual(["Ostra gris", "Shiitake"]);
    expect(cuerpo.cultivos[0]).toEqual({
      id: ostra.id,
      nombre: "Ostra gris",
      tipo: "seta",
      especie: "Pleurotus ostreatus",
      receta: null,
      inicio: new Date(AHORA - 3 * 86_400_000).toISOString(),
      dia: 3,
      cosechado_g: 350,
      cosechado_por_unidad: [],
      ejemplares: null,
      manda: true,
      fase: { nombre: "Inicio", dia: null, de: null },
      siguiente_fase: { nombre: "Fructificación", cuando: new Date(AHORA + 2 * 86_400_000).toISOString(), aplica: true },
      estacion: { id: estacion.id, nombre: "caja1" },
    });
    expect(cuerpo.cultivos[1]).toMatchObject({ manda: false, siguiente_fase: null, estacion: { id: estacion.id } });
  });

  it("el detalle de la estación trae también la fase y los sensores opcionales", async () => {
    const d = await (await llamar(`/api/v1/estaciones/${estacion.id}`)).json();
    expect(d.cultivo).toMatchObject({ nombre: "Ostra gris", fase: { nombre: "Inicio" }, siguiente_fase: null });
    expect(d.cultivo).not.toHaveProperty("manda");
    expect(d.cultivos[0]).toMatchObject({ manda: true, fase: { nombre: "Inicio" } });
    // La simulada sin sonda ni sensor de nivel instalado.
    expect(d.sustrato).toBeNull();
    vivo.estado!.sensores.sustrato = { ok: true, temperatura_c: 22.5, edad_s: 3 };
    vivo.estado!.sensores.deposito = { instalado: true, ok: false };
    const con = detalleEstacion(estacion.id, recolectorFalso(), AHORA, prueba.db!, "UTC")!;
    expect(con.sustrato).toEqual({ ok: true, temperatura_c: 22.5 });
    expect(con.deposito).toEqual({ ok: false, sin_agua: true });
    vivo.estado!.sensores.sustrato = { ok: false, temperatura_c: 22.5, edad_s: 300 };
    vivo.estado!.sensores.deposito = { instalado: false, ok: null };
    const mal = detalleEstacion(estacion.id, recolectorFalso(), AHORA, prueba.db!, "UTC")!;
    expect(mal.sustrato).toEqual({ ok: false, temperatura_c: null });
    expect(mal.deposito).toBeNull();
  });

  it("/api/v1/alertas trae las activas con su caja, las graves primero", async () => {
    prueba.db!
      .prepare(
        `INSERT INTO alertas (estacion_id, regla, clave, estado, gravedad, titulo, mensaje, desde, activada_en)
         VALUES (?, 'desconectada', '', 'activa', 'grave', 'Sin conexión', 'No responde', ?, ?),
                (?, 'co2', '', 'resuelta', 'aviso', 'CO2 alto', 'Ya pasó', ?, ?)`,
      )
      .run(estacion.id, ahora_s - 900, ahora_s - 300, estacion.id, ahora_s - 7200, ahora_s - 7000);
    const cuerpo = await (await llamar("/api/v1/alertas")).json();
    expect(cuerpo.resumen).toEqual({ activas: 2, graves: 1, pospuestas: 0 });
    expect(cuerpo.alertas.map((a: { titulo: string }) => a.titulo)).toEqual(["Sin conexión", "Humedad baja"]);
    expect(cuerpo.alertas[1]).toEqual({
      id: expect.any(Number),
      regla: "humedad",
      clave: "",
      gravedad: "aviso",
      titulo: "Humedad baja",
      mensaje: "La humedad lleva 30 min por debajo de la consigna",
      desde: new Date(AHORA - 1_800_000).toISOString(),
      activada_en: new Date(AHORA - 600_000).toISOString(),
      pospuesta_hasta: null,
      estacion: { id: estacion.id, nombre: "caja1" },
    });
  });

  it("/api/v1/resumen cuenta cajas, alertas, tareas y el próximo cambio de fase", async () => {
    const [ostra] = listaCultivos(AHORA, prueba.db!, "UTC").cultivos;
    programar(ostra.id, { perfil: "predefinido:girgola", cuando: ahora_s + 5 * H, fase: { nombre: "Fructificación", dias: null } }, ahora_s, prueba.db!);
    programar(ostra.id, { perfil: "predefinido:shiitake", cuando: ahora_s + 50 * H }, ahora_s, prueba.db!);
    crearTarea({ tipo: "general", titulo: "Vencida", vence: ahora_s - 2 * 86_400 }, "UTC", ahora_s, prueba.db!);
    crearTarea({ tipo: "general", titulo: "Hoy", vence: ahora_s }, "UTC", ahora_s, prueba.db!);
    crearTarea({ tipo: "compra", titulo: "Sin fecha" }, "UTC", ahora_s, prueba.db!);
    guardarEstacion({ ...new EstacionSimulada({ nombre: "caja2" }).info(), mac: "24:6F:28:AA:BB:98" }, "192.168.1.41", "manual", prueba.db!);

    const r = resumenGeneral(recolectorFalso(), AHORA, prueba.db!, "UTC");
    expect(r).toEqual({
      generado_en: new Date(AHORA).toISOString(),
      zona: "UTC",
      estaciones: { total: 2, conectadas: 1, desconectadas: 0 },
      alertas: { activas: 1, graves: 0, pospuestas: 0 },
      tareas: { vencidas: 1, hoy: 1, pendientes: 3 },
      cultivos_en_curso: 1,
      proximo_cambio_fase: {
        cuando: new Date(AHORA + 5 * H * 1000).toISOString(),
        fase: "Fructificación",
        aplica: true,
        cultivo: { id: ostra.id, nombre: "Ostra gris" },
        estacion: { id: estacion.id, nombre: "caja1" },
      },
    });
    // Por la ruta, con el mismo recolector del proceso.
    const cuerpo = await (await llamar("/api/v1/resumen")).json();
    expect(cuerpo.estaciones).toEqual({ total: 2, conectadas: 1, desconectadas: 0 });
    expect(cuerpo.proximo_cambio_fase.fase).toBe("Fructificación");
  });

  it("las pospuestas siguen contando como activas y se cuentan aparte en la API y en las métricas", async () => {
    prueba.db!
      .prepare(
        `INSERT INTO alertas (estacion_id, regla, clave, estado, gravedad, titulo, mensaje, desde, activada_en, pospuesta_hasta)
         VALUES (?, 'co2', '', 'activa', 'aviso', 'CO2 alto', 'Pospuesta hasta mañana', ?, ?, ?),
                (?, 'temperatura', '', 'activa', 'grave', 'Frío', 'Su posposición ya venció', ?, ?, ?)`,
      )
      .run(estacion.id, ahora_s - 900, ahora_s - 300, ahora_s + 86_400, estacion.id, ahora_s - 900, ahora_s - 300, ahora_s - 60);
    // Tres activas: la de siempre, la pospuesta y la que ya volvió.
    expect((await (await llamar("/api/v1/alertas")).json()).resumen).toEqual({ activas: 3, graves: 1, pospuestas: 1 });
    expect((await (await llamar("/api/v1/resumen")).json()).alertas).toEqual({ activas: 3, graves: 1, pospuestas: 1 });
    expect((await (await llamar("/api/v1/estaciones")).json()).estaciones[0].resumen).toMatchObject({ alertas_activas: 3, alertas_pospuestas: 1 });
    expect((await (await llamar(`/api/v1/estaciones/${estacion.id}`)).json()).alertas_activas).toHaveLength(3);
    const metricas = await (await llamar("/api/v1/metricas")).text();
    expect(metricas).toContain('setops_alertas_activas{estacion="caja1"} 3\n');
    expect(metricas).toContain('setops_alertas_pospuestas{estacion="caja1"} 1\n');
  });

  it("sin datos: listas vacías, ceros y null", async () => {
    prueba.db!.close();
    prueba.db = abrirBaseDeDatos(":memory:");
    expect(await (await llamar("/api/v1/cultivos")).json()).toMatchObject({ cultivos: [] });
    expect(await (await llamar("/api/v1/alertas")).json()).toMatchObject({ resumen: { activas: 0, graves: 0, pospuestas: 0 }, alertas: [] });
    expect(await (await llamar("/api/v1/tareas")).json()).toMatchObject({ resumen: { vencidas: 0, hoy: 0, pendientes: 0 }, tareas: [] });
    expect(await (await llamar("/api/v1/resumen")).json()).toMatchObject({
      estaciones: { total: 0, conectadas: 0, desconectadas: 0 },
      alertas: { activas: 0, graves: 0, pospuestas: 0 },
      tareas: { vencidas: 0, hoy: 0, pendientes: 0 },
      cultivos_en_curso: 0,
      proximo_cambio_fase: null,
    });
    expect(listaAlertas(AHORA, prueba.db!).alertas).toEqual([]);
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
        'setops_alertas_pospuestas{estacion="caja1"} 0',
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
      'setops_alertas_pospuestas{estacion="caja1"} 0',
      'setops_edad_dato_segundos{estacion="caja1"} 60',
    ]);
  });

  it("sin sondear todavía, solo las alertas", () => {
    expect(muestras({ ...recolectorFalso(), vivo: () => undefined })).toEqual([
      'setops_alertas_activas{estacion="caja1"} 1',
      'setops_alertas_pospuestas{estacion="caja1"} 0',
    ]);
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
