// Contraseña opcional de acceso (README.md, «Contraseña de acceso»): sin SETOPS_CLAVE todo
// sigue abierto; con ella, el proxy pide sesión a todo salvo /api/salud, /entrar, el
// manifiesto y los iconos, la
// cookie va firmada y caduca, las acciones de servidor la comprueban por su cuenta y los
// fallos de contraseña tienen límite por IP.

import type { DatabaseSync } from "node:sqlite";
import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { abrirBaseDeDatos } from "@/lib/db";
import {
  COOKIE_SESION,
  DURACION_SESION_S,
  INTENTOS_POR_IP,
  LimiteIntentos,
  claveConfigurada,
  claveCorrecta,
  crearValorSesion,
  destinoSeguro,
  ipDe,
  opcionesCookie,
  sesionValida,
} from "@/lib/sesion";
import { ICONOS_MANIFIESTO } from "@/lib/icono";
import { proxy } from "@/proxy";

// Cookies y cabeceras de la petición que ven las acciones y las rutas.
const peticion = vi.hoisted(() => ({
  cookies: new Map<string, string>(),
  puestas: [] as { nombre: string; valor: string; opciones: Record<string, unknown> }[],
  cabeceras: new Headers(),
  lecturasCookies: 0,
  db: null as DatabaseSync | null,
  dbTocada: false,
}));
vi.mock("next/headers", () => ({
  cookies: async () => {
    peticion.lecturasCookies++;
    return {
      get: (nombre: string) => (peticion.cookies.has(nombre) ? { name: nombre, value: peticion.cookies.get(nombre)! } : undefined),
      set: (nombre: string, valor: string, opciones: Record<string, unknown>) => {
        peticion.puestas.push({ nombre, valor, opciones });
        peticion.cookies.set(nombre, valor);
      },
      delete: (nombre: string) => peticion.cookies.delete(nombre),
    };
  },
  headers: async () => peticion.cabeceras,
}));
vi.mock("@/lib/db", async (original) => ({
  ...(await original<typeof import("@/lib/db")>()),
  db: () => {
    peticion.dbTocada = true;
    return peticion.db!;
  },
}));
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));

const CLAVE = "una clave larga de prueba";
const AHORA = 1_800_000_000;

beforeEach(() => {
  delete process.env.SETOPS_CLAVE;
  peticion.cookies.clear();
  peticion.puestas = [];
  peticion.cabeceras = new Headers({ "x-forwarded-for": "192.168.1.50" });
  peticion.lecturasCookies = 0;
  peticion.db = abrirBaseDeDatos(":memory:");
  peticion.dbTocada = false;
  (globalThis as { __setopsLimiteIntentos?: unknown }).__setopsLimiteIntentos = undefined;
});
afterEach(() => {
  delete process.env.SETOPS_CLAVE;
  peticion.db?.close();
});

const BASE = "http://setops.lan:3000";
function pedir(ruta: string, opciones: { metodo?: string; cookie?: string } = {}) {
  const cabeceras = new Headers();
  if (opciones.cookie !== undefined) cabeceras.set("cookie", `${COOKIE_SESION}=${opciones.cookie}`);
  return new NextRequest(new URL(ruta, BASE), { method: opciones.metodo ?? "GET", headers: cabeceras });
}
/** `NextResponse.next()`: la petición sigue hacia la página o la ruta. */
const sigue = (r: Response) => r.headers.get("x-middleware-next") === "1";

const RUTAS = [
  "/",
  "/cultivos",
  "/estaciones/1",
  "/estaciones/1/eventos",
  "/estaciones/1/exportar.csv?desde=2026-11-01",
  "/api/copia",
];

describe("la cookie de sesión", () => {
  it("la variable vacía cuenta como sin contraseña", () => {
    expect(claveConfigurada({})).toBeNull();
    expect(claveConfigurada({ SETOPS_CLAVE: "" })).toBeNull();
    expect(claveConfigurada({ SETOPS_CLAVE: CLAVE })).toBe(CLAVE);
  });

  it("una sesión recién creada vale hasta que caduca a los 30 días", () => {
    const valor = crearValorSesion(CLAVE, AHORA);
    expect(valor).not.toContain(CLAVE);
    expect(sesionValida(valor, CLAVE, AHORA)).toBe(true);
    expect(sesionValida(valor, CLAVE, AHORA + DURACION_SESION_S - 1)).toBe(true);
    expect(sesionValida(valor, CLAVE, AHORA + DURACION_SESION_S)).toBe(false);
  });

  it("una cookie manipulada no vale", () => {
    const valor = crearValorSesion(CLAVE, AHORA);
    const [caduca, firma] = valor.split(".");
    // Alargar la caducidad sin poder firmarla.
    expect(sesionValida(`${Number(caduca) + 3600}.${firma}`, CLAVE, AHORA)).toBe(false);
    // Cambiar un carácter de la firma.
    const otra = firma.slice(0, -1) + (firma.endsWith("A") ? "B" : "A");
    expect(sesionValida(`${caduca}.${otra}`, CLAVE, AHORA)).toBe(false);
    // Basura, vacía o sin firma.
    for (const mala of ["", "x", caduca, `${caduca}.`, `.${firma}`, `${caduca}.${firma}.x`, `-1.${firma}`]) {
      expect(sesionValida(mala, CLAVE, AHORA)).toBe(false);
    }
    expect(sesionValida(undefined, CLAVE, AHORA)).toBe(false);
  });

  it("firmada con otra contraseña no vale: cambiar SETOPS_CLAVE cierra las sesiones", () => {
    expect(sesionValida(crearValorSesion("otra clave", AHORA), CLAVE, AHORA)).toBe(false);
  });

  it("una caducidad más lejana que 30 días no vale aunque esté bien firmada", () => {
    // Firmada «desde el futuro» (con un reloj adelantado): no se acepta.
    expect(sesionValida(crearValorSesion(CLAVE, AHORA + 3600), CLAVE, AHORA)).toBe(false);
  });

  it("compara la contraseña entera", () => {
    expect(claveCorrecta(CLAVE, CLAVE)).toBe(true);
    expect(claveCorrecta(CLAVE.slice(0, -1), CLAVE)).toBe(false);
    expect(claveCorrecta(`${CLAVE} `, CLAVE)).toBe(false);
    expect(claveCorrecta("", CLAVE)).toBe(false);
  });

  it("la cookie es HttpOnly, SameSite=Lax y de 30 días; Secure solo con HTTPS", () => {
    expect(opcionesCookie(false)).toEqual({ httpOnly: true, sameSite: "lax", secure: false, path: "/", maxAge: DURACION_SESION_S });
    expect(opcionesCookie(true).secure).toBe(true);
  });

  it("tras entrar solo se vuelve a rutas de esta web", () => {
    expect(destinoSeguro("/estaciones/2?rango=7d")).toBe("/estaciones/2?rango=7d");
    for (const malo of [null, "", "https://otro.example", "//otro.example", "/\\otro.example", "estaciones", "/entrar", "/entrar?desde=/"]) {
      expect(destinoSeguro(malo)).toBe("/");
    }
  });
});

describe("límite de intentos", () => {
  it("bloquea una IP tras 5 fallos durante 15 minutos y no a las demás", () => {
    const l = new LimiteIntentos();
    for (let i = 0; i < INTENTOS_POR_IP; i++) {
      expect(l.espera("10.0.0.1", AHORA)).toBe(0);
      l.fallo("10.0.0.1", AHORA);
    }
    expect(l.espera("10.0.0.1", AHORA)).toBe(15 * 60);
    expect(l.espera("10.0.0.1", AHORA + 15 * 60 - 1)).toBe(1);
    expect(l.espera("10.0.0.1", AHORA + 15 * 60)).toBe(0);
    expect(l.espera("10.0.0.2", AHORA)).toBe(0);
  });

  it("un acierto pone a cero los fallos de esa IP", () => {
    const l = new LimiteIntentos();
    for (let i = 0; i < INTENTOS_POR_IP - 1; i++) l.fallo("10.0.0.1", AHORA);
    l.acierto("10.0.0.1");
    l.fallo("10.0.0.1", AHORA);
    expect(l.espera("10.0.0.1", AHORA)).toBe(0);
  });

  it("con muchos fallos de IP distintas (cabecera falsificada) se bloquea a todos", () => {
    const l = new LimiteIntentos(5, 10);
    for (let i = 0; i < 10; i++) l.fallo(`10.0.1.${i}`, AHORA);
    expect(l.espera("10.0.2.1", AHORA)).toBeGreaterThan(0);
  });

  it("toma la IP de X-Forwarded-For o de X-Real-IP", () => {
    expect(ipDe(new Headers({ "x-forwarded-for": "10.1.1.1, 172.16.0.1" }))).toBe("10.1.1.1");
    expect(ipDe(new Headers({ "x-real-ip": "10.2.2.2" }))).toBe("10.2.2.2");
    expect(ipDe(new Headers())).toBe("desconocida");
  });
});

describe("proxy sin SETOPS_CLAVE", () => {
  it("deja pasar todas las rutas, también las acciones (POST), como antes", () => {
    for (const ruta of [...RUTAS, "/api/salud", "/entrar"]) {
      expect(sigue(proxy(pedir(ruta))), ruta).toBe(true);
    }
    expect(sigue(proxy(pedir("/estaciones/1", { metodo: "POST" })))).toBe(true);
  });

  it("las rutas de archivos responden sin pedir cookie", async () => {
    const { GET } = await import("@/app/api/copia/route");
    const r = await GET();
    expect(r.status).toBe(200);
    expect(peticion.lecturasCookies).toBe(0);
    await r.arrayBuffer();
  });
});

describe("proxy con SETOPS_CLAVE", () => {
  beforeEach(() => {
    process.env.SETOPS_CLAVE = CLAVE;
  });

  it("una página sin cookie redirige a /entrar recordando a dónde iba", () => {
    const portada = proxy(pedir("/"));
    expect(portada.status).toBe(307);
    expect(portada.headers.get("location")).toBe(`${BASE}/entrar`);

    const panel = proxy(pedir("/estaciones/2?rango=7d"));
    expect(panel.status).toBe(307);
    const destino = new URL(panel.headers.get("location")!);
    expect(destino.pathname).toBe("/entrar");
    expect(destino.searchParams.get("desde")).toBe("/estaciones/2?rango=7d");
  });

  it("la exportación CSV y la copia sin cookie responden 401", async () => {
    for (const ruta of ["/estaciones/1/exportar.csv", "/estaciones/1/exportar.csv?desde=2026-11-01", "/api/copia"]) {
      const r = proxy(pedir(ruta));
      expect(r.status, ruta).toBe(401);
      expect(await r.json()).toMatchObject({ error: "no_autorizado" });
    }
  });

  it("una acción de servidor (POST a una página) sin cookie responde 401", () => {
    expect(proxy(pedir("/", { metodo: "POST" })).status).toBe(401);
    expect(proxy(pedir("/estaciones/1", { metodo: "POST" })).status).toBe(401);
  });

  it("/api/salud y /entrar quedan libres", async () => {
    expect(sigue(proxy(pedir("/api/salud")))).toBe(true);
    expect(sigue(proxy(pedir("/entrar")))).toBe(true);
    expect(sigue(proxy(pedir("/entrar?desde=/cultivos")))).toBe(true);
    // Y la propia ruta de salud responde 200 sin cookie.
    const { GET } = await import("@/app/api/salud/route");
    const r = await GET();
    expect(r.status).toBe(200);
    expect(await r.json()).toMatchObject({ ok: true });
  });

  it("el manifiesto y los iconos quedan libres, y nada más", () => {
    for (const ruta of [
      "/manifest.webmanifest",
      "/icon.svg",
      "/icon.svg?1a2b3c4d",
      "/apple-icon.png",
      "/apple-icon.png?1a2b3c4d",
      ...ICONOS_MANIFIESTO.map((i) => i.src),
    ]) {
      expect(sigue(proxy(pedir(ruta))), ruta).toBe(true);
    }
    // Lo que se les parece sigue protegido.
    for (const ruta of ["/icono-1024.png", "/manifest.json", "/estaciones/1/icon.svg", "/icon.svg/../estaciones/1"]) {
      expect(proxy(pedir(ruta)).status, ruta).toBe(307);
    }
    expect(proxy(pedir("/api/manifest.webmanifest")).status).toBe(401);
  });

  it("con una cookie válida pasa todo", () => {
    const cookie = crearValorSesion(CLAVE);
    for (const ruta of RUTAS) expect(sigue(proxy(pedir(ruta, { cookie }))), ruta).toBe(true);
    expect(sigue(proxy(pedir("/estaciones/1", { metodo: "POST", cookie })))).toBe(true);
  });

  it("una cookie manipulada, caducada o de otra contraseña no vale", () => {
    const ahora = Math.floor(Date.now() / 1000);
    const buena = crearValorSesion(CLAVE, ahora);
    const [caduca, firma] = buena.split(".");
    const malas = [
      `${Number(caduca) + 60}.${firma}`,
      crearValorSesion(CLAVE, ahora - DURACION_SESION_S - 1),
      crearValorSesion("otra clave distinta", ahora),
      "1",
      "",
    ];
    for (const cookie of malas) {
      expect(proxy(pedir("/", { cookie })).status, cookie).toBe(307);
      expect(proxy(pedir("/api/copia", { cookie })).status, cookie).toBe(401);
    }
  });

  it("las rutas de archivos también rechazan sin cookie si no pasan por el proxy", async () => {
    const copia = await import("@/app/api/copia/route");
    expect((await copia.GET()).status).toBe(401);
    const exportar = await import("@/app/estaciones/[id]/exportar.csv/route");
    const r = await exportar.GET(new Request(`${BASE}/estaciones/1/exportar.csv`), { params: Promise.resolve({ id: "1" }) });
    expect(r.status).toBe(401);
    expect(peticion.dbTocada).toBe(false);

    peticion.cookies.set(COOKIE_SESION, crearValorSesion(CLAVE));
    const conSesion = await copia.GET();
    expect(conSesion.status).toBe(200);
    await conSesion.arrayBuffer();
  });

  it("todas las exportaciones CSV comprueban la sesión por su cuenta", async () => {
    const { globSync } = await import("node:fs");
    const raiz = new URL("../src/app/", import.meta.url).pathname;
    const rutas = globSync("**/*.csv/route.ts", { cwd: raiz });
    expect(rutas.length).toBeGreaterThanOrEqual(7);
    for (const archivo of rutas) {
      const modulo = (await import(/* @vite-ignore */ `${raiz}${archivo}`)) as {
        GET: (peticion: Request, contexto: { params: Promise<{ id: string }> }) => Response | Promise<Response>;
      };
      const ruta = `/${archivo.replace(/\/route\.ts$/, "").replace("[id]", "1")}`;
      const r = await modulo.GET(new Request(`${BASE}${ruta}`), { params: Promise.resolve({ id: "1" }) });
      expect(r.status, ruta).toBe(401);
    }
    expect(peticion.dbTocada).toBe(false);
  });
});

describe("acciones de servidor", () => {
  const modulos = {
    portada: () => import("@/app/acciones"),
    cultivos: () => import("@/app/cultivos/acciones"),
    estacion: () => import("@/app/estaciones/[id]/acciones"),
  };

  // Acciones que no exigen sesión a propósito: solo guardan una preferencia de
  // presentación en una cookie (el tema, la densidad…) y tienen que funcionar también en /entrar (la de los atajos
  // de teclado, como la de la barra, no toca la base de datos).
  const SIN_SESION = new Set(["portada.cambiarTema", "portada.cambiarDensidad", "portada.cambiarVista", "portada.cambiarBarra", "portada.cambiarAtajos"]);

  it("todas rechazan las llamadas sin sesión, sin tocar la base de datos", async () => {
    process.env.SETOPS_CLAVE = CLAVE;
    const { SinSesion } = await import("@/lib/sesion-servidor");
    let comprobadas = 0;
    for (const [nombre, cargar] of Object.entries(modulos)) {
      for (const [exportada, valor] of Object.entries(await cargar())) {
        if (typeof valor !== "function" || SIN_SESION.has(`${nombre}.${exportada}`)) continue;
        const datos = new FormData();
        datos.set("id", "1");
        datos.set("estacion_id", "1");
        datos.set("cultivo_id", "1");
        const llamada = (valor as (...a: unknown[]) => Promise<unknown>).length >= 2 ? valor(null, datos) : valor(datos);
        await expect(llamada, `${nombre}.${exportada}`).rejects.toBeInstanceOf(SinSesion);
        comprobadas++;
      }
    }
    expect(comprobadas).toBeGreaterThanOrEqual(18);
    expect(peticion.dbTocada).toBe(false);

    // Con una cookie manipulada, tampoco.
    const [caduca, firma] = crearValorSesion(CLAVE).split(".");
    peticion.cookies.set(COOKIE_SESION, `${Number(caduca) + 60}.${firma}`);
    const { eliminar } = await modulos.portada();
    await expect(eliminar(new FormData())).rejects.toBeInstanceOf(SinSesion);
  });

  it("con sesión válida, o sin contraseña, se ejecutan", async () => {
    const { eliminar } = await modulos.portada();
    await expect(eliminar(new FormData())).resolves.toBeUndefined();
    expect(peticion.lecturasCookies).toBe(0);

    process.env.SETOPS_CLAVE = CLAVE;
    peticion.cookies.set(COOKIE_SESION, crearValorSesion(CLAVE));
    await expect(eliminar(new FormData())).resolves.toBeUndefined();
  });
});

describe("entrar y salir", () => {
  const acciones = () => import("@/app/entrar/acciones");
  const formulario = (clave: string, desde = "/") => {
    const datos = new FormData();
    datos.set("clave", clave);
    datos.set("desde", desde);
    return datos;
  };
  /** `redirect()` de Next lanza un error con el destino en `digest`. */
  async function destinoDe(promesa: Promise<unknown>): Promise<string> {
    try {
      await promesa;
    } catch (e) {
      const digest = (e as { digest?: string }).digest ?? "";
      if (digest.startsWith("NEXT_REDIRECT")) return digest.split(";")[2];
      throw e;
    }
    throw new Error("No ha redirigido");
  }

  beforeEach(() => {
    process.env.SETOPS_CLAVE = CLAVE;
  });

  it("la contraseña correcta crea una sesión válida y vuelve a donde iba", async () => {
    const { entrar } = await acciones();
    const consola = vi.spyOn(console, "warn").mockImplementation(() => {});
    expect(await destinoDe(entrar(null, formulario(CLAVE, "/estaciones/2")))).toBe("/estaciones/2");
    expect(peticion.puestas).toHaveLength(1);
    const [puesta] = peticion.puestas;
    expect(puesta.nombre).toBe(COOKIE_SESION);
    expect(puesta.opciones).toMatchObject({ httpOnly: true, sameSite: "lax", secure: false, maxAge: DURACION_SESION_S });
    expect(sesionValida(puesta.valor, CLAVE)).toBe(true);
    expect(puesta.valor).not.toContain(CLAVE);
    // Y con esa cookie el proxy deja pasar.
    expect(sigue(proxy(pedir("/", { cookie: puesta.valor })))).toBe(true);
    expect(consola).not.toHaveBeenCalled();
    consola.mockRestore();
  });

  it("detrás de un proxy HTTPS la cookie lleva Secure; un destino externo se ignora", async () => {
    peticion.cabeceras.set("x-forwarded-proto", "https");
    const { entrar } = await acciones();
    expect(await destinoDe(entrar(null, formulario(CLAVE, "https://otro.example/")))).toBe("/");
    expect(peticion.puestas[0].opciones.secure).toBe(true);
  });

  it("la contraseña incorrecta no crea sesión ni se escribe en el registro", async () => {
    const { entrar } = await acciones();
    const avisos: string[] = [];
    const consola = vi.spyOn(console, "warn").mockImplementation((...a) => void avisos.push(a.join(" ")));
    const r = await entrar(null, formulario("no es esta"));
    expect(r).toEqual({ mensaje: "La contraseña no es correcta." });
    expect(peticion.puestas).toHaveLength(0);
    expect(avisos.join("\n")).not.toContain("no es esta");
    expect(avisos.join("\n")).toContain("192.168.1.50");
    consola.mockRestore();
  });

  it("tras 5 fallos esa IP no puede entrar ni con la buena hasta que pase la ventana", async () => {
    const { entrar } = await acciones();
    const consola = vi.spyOn(console, "warn").mockImplementation(() => {});
    for (let i = 0; i < INTENTOS_POR_IP; i++) await entrar(null, formulario(`mala ${i}`));
    const r = await entrar(null, formulario(CLAVE));
    expect(r?.mensaje).toMatch(/Demasiados intentos fallidos.*15 minutos/);
    expect(peticion.puestas).toHaveLength(0);
    // Otra IP sí puede.
    peticion.cabeceras.set("x-forwarded-for", "192.168.1.51");
    expect(await destinoDe(entrar(null, formulario(CLAVE)))).toBe("/");
    consola.mockRestore();
  });

  it("salir borra la cookie y lleva a /entrar", async () => {
    peticion.cookies.set(COOKIE_SESION, crearValorSesion(CLAVE));
    const { salir } = await acciones();
    expect(await destinoDe(salir())).toBe("/entrar");
    expect(peticion.cookies.has(COOKIE_SESION)).toBe(false);
  });

  it("sin SETOPS_CLAVE entrar no hace nada y lleva a la portada", async () => {
    delete process.env.SETOPS_CLAVE;
    const { entrar } = await acciones();
    expect(await destinoDe(entrar(null, formulario("lo que sea")))).toBe("/");
    expect(peticion.puestas).toHaveLength(0);
  });
});
