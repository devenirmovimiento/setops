// La web instalada como aplicación (src/lib/aplicacion.ts, web/README.md «Como aplicación»):
// qué abre el icono y cómo se elige, los accesos directos, el service worker (que solo guarda
// la página sin conexión) y esa página, que no enseña datos.

import { readFileSync } from "node:fs";
import path from "node:path";
import { runInNewContext } from "node:vm";
import { beforeEach, describe, expect, it, vi } from "vitest";

const peticion = vi.hoisted(() => ({
  cookies: new Map<string, string>(),
  puestas: [] as { nombre: string; valor: string; opciones: Record<string, unknown> }[],
  borradas: [] as string[],
}));
vi.mock("next/headers", () => ({
  cookies: async () => ({
    get: (nombre: string) => (peticion.cookies.has(nombre) ? { name: nombre, value: peticion.cookies.get(nombre)! } : undefined),
    set: (nombre: string, valor: string, opciones: Record<string, unknown>) => {
      peticion.puestas.push({ nombre, valor, opciones });
      peticion.cookies.set(nombre, valor);
    },
    delete: (nombre: string) => {
      peticion.borradas.push(nombre);
      peticion.cookies.delete(nombre);
    },
  }),
  headers: async () => new Headers(),
}));
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));

const {
  ACCESOS_DIRECTOS,
  COOKIE_AL_ABRIR,
  RUTA_ABRIR,
  RUTA_SIN_CONEXION,
  RUTA_SW,
  esOrigenSeguro,
  leerAlAbrir,
  paginaSinConexion,
  rutaAlAbrir,
  scriptServiceWorker,
} = await import("@/lib/aplicacion");
const { default: manifest } = await import("@/app/manifest");
const { GET: abrir } = await import("@/app/abrir/route");
const { GET: sw } = await import("@/app/sw.js/route");
const { GET: sinConexion } = await import("@/app/sin-conexion/route");
const { cambiarAlAbrir } = await import("@/app/acciones");
const { rutaLibre } = await import("@/lib/sesion");
const { valorEn } = await import("@/lib/paleta");

const WEB = path.resolve(__dirname, "..");

beforeEach(() => {
  delete process.env.SETOPS_CLAVE;
  delete process.env.SETOPS_DEMO;
  peticion.cookies.clear();
  peticion.puestas = [];
  peticion.borradas = [];
});

function datos(valor?: string): FormData {
  const d = new FormData();
  if (valor !== undefined) d.set("al_abrir", valor);
  return d;
}

describe("qué abre el icono", () => {
  it("el panel por defecto; las acciones rápidas solo con «rapido»", () => {
    expect(leerAlAbrir(undefined)).toBe("panel");
    expect(leerAlAbrir("RAPIDO")).toBe("panel");
    expect(leerAlAbrir("rapido")).toBe("rapido");
    expect(rutaAlAbrir("panel", false)).toBe("/");
    expect(rutaAlAbrir("panel", true)).toBe("/inicio");
    expect(rutaAlAbrir("rapido", false)).toBe("/rapido");
    expect(rutaAlAbrir("rapido", true)).toBe("/rapido");
  });

  it("/abrir redirige según la cookie del dispositivo, con una ruta relativa y sin caché", async () => {
    let r = await abrir();
    expect(r.status).toBe(307);
    expect(r.headers.get("location")).toBe("/");
    expect(r.headers.get("cache-control")).toBe("no-store");
    peticion.cookies.set(COOKIE_AL_ABRIR, "rapido");
    r = await abrir();
    expect(r.headers.get("location")).toBe("/rapido");
    process.env.SETOPS_DEMO = "si";
    peticion.cookies.clear();
    r = await abrir();
    expect(r.headers.get("location")).toBe("/inicio");
  });

  it("la acción guarda «rapido» un año, el panel borra la cookie y otra cosa no toca nada", async () => {
    await cambiarAlAbrir(datos("rapido"));
    expect(peticion.puestas).toEqual([
      { nombre: COOKIE_AL_ABRIR, valor: "rapido", opciones: expect.objectContaining({ path: "/", sameSite: "lax", httpOnly: true, maxAge: 365 * 24 * 60 * 60 }) },
    ]);
    for (const v of [undefined, "", "RAPIDO", "/tareas"]) await cambiarAlAbrir(datos(v));
    expect(peticion.cookies.get(COOKIE_AL_ABRIR)).toBe("rapido");
    await cambiarAlAbrir(datos("panel"));
    expect(peticion.borradas).toEqual([COOKIE_AL_ABRIR]);
  });

  it("la acción pide sesión y no escribe en la demo", async () => {
    process.env.SETOPS_CLAVE = "una clave larga de prueba";
    await expect(cambiarAlAbrir(datos("rapido"))).rejects.toThrow();
    delete process.env.SETOPS_CLAVE;
    process.env.SETOPS_DEMO = "si";
    await expect(cambiarAlAbrir(datos("rapido"))).rejects.toThrow();
    expect(peticion.puestas).toEqual([]);
  });

  it("/abrir pide sesión; el service worker y la página sin conexión, no", () => {
    expect(rutaLibre(RUTA_ABRIR)).toBe(false);
    expect(rutaLibre(RUTA_SW)).toBe(true);
    expect(rutaLibre(RUTA_SIN_CONEXION)).toBe(true);
  });
});

describe("manifiesto de la aplicación", () => {
  const m = JSON.parse(JSON.stringify(manifest())) as {
    id: string;
    start_url: string;
    scope: string;
    icons: { src: string; sizes: string; type: string; purpose: string }[];
    shortcuts: { name: string; short_name: string; url: string; icons: { src: string }[] }[];
  };

  it("abre /abrir, con identidad y alcance fijos", () => {
    expect(m).toMatchObject({ id: "/", start_url: RUTA_ABRIR, scope: "/" });
  });

  it("trae accesos directos a Panel, Anotar y Tareas, con rutas de la web y su icono", () => {
    expect(m.shortcuts.map((a) => a.name)).toEqual(["Panel", "Anotar", "Tareas"]);
    expect(m.shortcuts.map((a) => a.url)).toEqual(ACCESOS_DIRECTOS.map((a) => a.url));
    for (const a of m.shortcuts) {
      expect(a.url.startsWith("/")).toBe(true);
      expect(a.short_name.length).toBeLessThanOrEqual(12);
      expect(a.icons.length).toBeGreaterThan(0);
      for (const i of a.icons) expect(m.icons.map((x) => x.src)).toContain(i.src);
    }
    // Las páginas existen.
    expect(readFileSync(path.join(WEB, "src/app/inicio/page.tsx"), "utf8")).toContain("PanelInicio");
    expect(readFileSync(path.join(WEB, "src/app/tareas/page.tsx"), "utf8").length).toBeGreaterThan(0);
    expect(readFileSync(path.join(WEB, "src/lib/acciones-rapidas.ts"), "utf8")).toContain('id: "anotar"');
  });

  it("iconos normales y enmascarables por separado, y el SVG para cualquier tamaño", () => {
    expect(m.icons).toContainEqual({ src: "/icon.svg", sizes: "any", type: "image/svg+xml", purpose: "any" });
    const png = m.icons.filter((i) => i.type === "image/png");
    expect(png.filter((i) => i.purpose === "any").map((i) => i.sizes)).toEqual(["192x192", "512x512"]);
    expect(png.filter((i) => i.purpose === "maskable").map((i) => i.sizes)).toEqual(["192x192", "512x512"]);
    expect(new Set(png.map((i) => i.src)).size).toBe(png.length);
  });
});

describe("service worker", () => {
  const script = scriptServiceWorker();

  it("es JavaScript válido y solo guarda la página sin conexión", () => {
    expect(() => new Function(script)).not.toThrow();
    // Una sola cosa entra en la caché: la página sin conexión.
    expect([...script.matchAll(/cache\.(add|addAll|put)\(/g)].length).toBe(1);
    expect(script).toContain(`const PAGINA = "${RUTA_SIN_CONEXION}"`);
    expect(script).toMatch(/cache\.add\(new Request\(PAGINA/);
    expect(script).not.toMatch(/\.put\(/);
  });

  it("solo atiende navegaciones GET: los datos en vivo y las acciones ni pasan por él", () => {
    expect(script).toContain('peticion.mode !== "navigate" || peticion.method !== "GET") return;');
  });

  it("la red primero; la página sin conexión solo si la red falla", async () => {
    // Un entorno de service worker mínimo, para ejecutar el script de verdad.
    const oyentes: Record<string, (e: unknown) => void> = {};
    const guardada = new Response("sin conexión");
    let red: () => Promise<Response> = async () => new Response("en vivo");
    const entorno = {
      self: {
        addEventListener: (tipo: string, f: (e: unknown) => void) => (oyentes[tipo] = f),
        skipWaiting: async () => {},
        registration: {},
        clients: { claim: async () => {} },
      },
      caches: { match: async (ruta: string) => (ruta === RUTA_SIN_CONEXION ? guardada : undefined) },
      fetch: () => red(),
      Request,
      Response,
    };
    runInNewContext(script, entorno);
    const navegar = async (mode: string, method = "GET") => {
      let respuesta: Promise<Response> | null = null;
      oyentes.fetch({ request: { mode, method }, preloadResponse: Promise.resolve(undefined), respondWith: (p: Promise<Response>) => (respuesta = p) });
      return respuesta ? await (respuesta as Promise<Response>) : null;
    };
    expect(await (await navegar("navigate"))!.text()).toBe("en vivo");
    red = async () => {
      throw new TypeError("Failed to fetch");
    };
    expect(await (await navegar("navigate"))!.text()).toBe("sin conexión");
    // Ni las peticiones de datos ni un formulario enviado sin JavaScript.
    expect(await navegar("cors")).toBeNull();
    expect(await navegar("navigate", "POST")).toBeNull();
  });

  it("cambia cuando cambia la página sin conexión (la huella va en el nombre de la caché)", () => {
    expect(script).toMatch(/const CACHE = PREFIJO \+ "[0-9a-f]{12}"/);
  });

  it("/sw.js se sirve como JavaScript, sin caché", async () => {
    const r = sw();
    expect(r.headers.get("content-type")).toMatch(/^text\/javascript/);
    expect(r.headers.get("cache-control")).toBe("no-cache");
    expect(await r.text()).toBe(script);
  });

  it("se registra solo en un contexto seguro y en producción", () => {
    const fuente = readFileSync(path.join(WEB, "src/app/componentes/registro-service-worker.tsx"), "utf8");
    expect(fuente).toContain("window.isSecureContext");
    expect(fuente).toContain('process.env.NODE_ENV !== "production"');
    expect(fuente).toMatch(/serviceWorker\.register\(conRutaBase\(RUTA_SW\)/);
    // Y es el único sitio que lo registra.
    const layout = readFileSync(path.join(WEB, "src/app/layout.tsx"), "utf8");
    expect(layout.match(/<RegistroServiceWorker \/>/g)?.length).toBe(2);
  });
});

describe("página sin conexión", () => {
  const html = paginaSinConexion();

  it("dice qué pasa y qué comprobar, y no enseña datos", () => {
    expect(html).toContain("<title>Sin conexión · setops</title>");
    expect(html).toContain("No llego a la web de setops");
    expect(html).toContain("red de casa");
    expect(html).toContain('<a href="">Volver a intentarlo</a>');
    // Autónoma: sin scripts, hojas ni imágenes de fuera (no hay red cuando se enseña).
    expect(html).not.toMatch(/<script|<link|<img|src=|url\(/);
  });

  it("con los colores de la paleta en los dos temas", () => {
    for (const nombre of ["fondo", "tinta", "primario"] as const) {
      expect(html).toContain(`light-dark(${valorEn(nombre, "claro")}, ${valorEn(nombre, "oscuro")})`);
    }
    expect(html).toContain(`<meta name="theme-color" media="(prefers-color-scheme: dark)" content="${valorEn("fondo", "oscuro")}">`);
  });

  it("/sin-conexion la sirve como HTML", async () => {
    const r = sinConexion();
    expect(r.headers.get("content-type")).toMatch(/^text\/html/);
    expect(await r.text()).toBe(html);
  });
});

describe("cuándo se puede instalar", () => {
  it("por HTTPS o en la propia máquina; por HTTP en la red, no", () => {
    for (const o of ["https://setops.lan", "https://cajas.example.org:8443", "http://localhost:3000", "http://127.0.0.1:3000", "http://[::1]:3000", "http://setops.localhost"]) {
      expect(esOrigenSeguro(o), o).toBe(true);
    }
    for (const o of ["http://setops.lan:3000", "http://192.168.1.20:3000", "http://100.64.0.3", "ftp://localhost", "no es una url"]) {
      expect(esOrigenSeguro(o), o).toBe(false);
    }
  });
});
