// `GET /api/copia/<nombre>` (src/app/api/copia/[nombre]/route.ts): una copia programada de
// `SETOPS_COPIAS_DIR`, solo con sesión, solo nombres de copia y nunca en la demo. Y
// `GET /api/salud`, pública: sin sesión no lleva el texto de los errores (rutas del servidor).

import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { NextRequest } from "next/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { COOKIE_SESION, crearValorSesion } from "@/lib/sesion";
import { reiniciarCopiasProgramadas } from "@/lib/copias-programadas";
import { proxy } from "@/proxy";

const peticion = vi.hoisted(() => ({ cookies: new Map<string, string>() }));
vi.mock("next/headers", () => ({
  cookies: async () => ({
    get: (nombre: string) => (peticion.cookies.has(nombre) ? { name: nombre, value: peticion.cookies.get(nombre)! } : undefined),
  }),
  headers: async () => new Headers(),
}));

const CLAVE = "clave-de-prueba";
const NOMBRE = "setops-copia-2026-12-05-0330.db";

const carpetas: string[] = [];
function carpetaTemporal(): string {
  const dir = mkdtempSync(path.join(process.env.TMPDIR ?? tmpdir(), "setops-ruta-copia-"));
  carpetas.push(dir);
  return dir;
}
afterEach(() => {
  vi.unstubAllEnvs();
  peticion.cookies.clear();
  reiniciarCopiasProgramadas();
  for (const c of carpetas.splice(0)) rmSync(c, { recursive: true, force: true });
});

async function pedirCopia(nombre: string): Promise<Response> {
  const { GET } = await import("@/app/api/copia/[nombre]/route");
  return GET(new Request(`http://localhost/api/copia/${encodeURIComponent(nombre)}`), { params: Promise.resolve({ nombre }) });
}

describe("GET /api/copia/<nombre>", () => {
  it("con sesión descarga la copia; sin sesión, 401", async () => {
    const dir = carpetaTemporal();
    writeFileSync(path.join(dir, NOMBRE), "contenido de la copia");
    vi.stubEnv("SETOPS_COPIAS_DIR", dir);
    vi.stubEnv("SETOPS_CLAVE", CLAVE);

    expect((await pedirCopia(NOMBRE)).status).toBe(401);

    peticion.cookies.set(COOKIE_SESION, crearValorSesion(CLAVE));
    const r = await pedirCopia(NOMBRE);
    expect(r.status).toBe(200);
    expect(r.headers.get("content-disposition")).toBe(`attachment; filename="${NOMBRE}"`);
    expect(await r.text()).toBe("contenido de la copia");
  });

  it("un nombre fuera de patrón o con travesía de directorios da 404", async () => {
    const dir = carpetaTemporal();
    writeFileSync(path.join(dir, "setops.db"), "la base");
    writeFileSync(path.join(path.dirname(dir), NOMBRE), "fuera de la carpeta");
    vi.stubEnv("SETOPS_COPIAS_DIR", dir);
    try {
      for (const nombre of ["setops.db", `../${NOMBRE}`, `..%2F${NOMBRE}`, `${NOMBRE}/..`, "..", NOMBRE]) {
        expect((await pedirCopia(nombre)).status, nombre).toBe(404);
      }
    } finally {
      rmSync(path.join(path.dirname(dir), NOMBRE), { force: true });
    }
  });

  it("en la demo, 403 en la ruta y en el proxy", async () => {
    const dir = carpetaTemporal();
    writeFileSync(path.join(dir, NOMBRE), "x");
    vi.stubEnv("SETOPS_COPIAS_DIR", dir);
    vi.stubEnv("SETOPS_DEMO", "1");
    expect((await pedirCopia(NOMBRE)).status).toBe(403);
    expect(proxy(new NextRequest(`http://localhost/api/copia/${NOMBRE}`)).status).toBe(403);
  });

  it("el proxy pide la sesión con SETOPS_CLAVE", () => {
    vi.stubEnv("SETOPS_CLAVE", CLAVE);
    expect(proxy(new NextRequest(`http://localhost/api/copia/${NOMBRE}`)).status).toBe(401);
  });
});

describe("GET /api/salud", () => {
  it("sin sesión no lleva el motivo del fallo de la copia (ni su ruta); con sesión, sí", async () => {
    const dir = carpetaTemporal();
    // Un archivo donde debería estar la carpeta: no se puede leer.
    const destino = path.join(dir, "ruta-secreta-del-servidor");
    writeFileSync(destino, "x");
    vi.stubEnv("SETOPS_COPIAS_DIR", destino);
    const { GET } = await import("@/app/api/salud/route");

    const sinClave = await GET();
    expect(sinClave.status).toBe(200);
    const texto = await sinClave.text();
    expect(texto).not.toContain("ruta-secreta-del-servidor");
    expect(JSON.parse(texto)).toMatchObject({ ok: true, version: expect.any(String), copia: { configuradas: true, ok: false } });
    expect(JSON.parse(texto).copia).not.toHaveProperty("error");

    vi.stubEnv("SETOPS_CLAVE", CLAVE);
    expect(await (await GET()).text()).not.toContain("ruta-secreta-del-servidor");

    peticion.cookies.set(COOKIE_SESION, crearValorSesion(CLAVE));
    const conSesion = (await (await GET()).json()) as { copia: { error: string } };
    expect(conSesion.copia.error).toContain("ruta-secreta-del-servidor");
  });
});
