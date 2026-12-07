// El actualizador (actualizador/logica.mjs, fuera de web/: se importa desde aquí para que lo
// cubra ci/propio sin tocar el CI), con un Docker, un .env y una web falsos: camino feliz con
// relevo, pull que falla, versión que no sana (vuelta atrás con restauración), versión menor
// o mal formada, dos peticiones a la vez, token malo y nada más que tres operaciones.

import { createHash, timingSafeEqual } from "node:crypto";
import { describe, expect, it } from "vitest";
import {
  BLOQUEO_MS,
  FALLOS_ANTES_DE_BLOQUEAR,
  atender,
  crearActualizador,
  crearControlAcceso,
  leerConfig,
  leerEnv,
  reescribirEnv,
  type ConfigActualizador,
  type ResultadoDocker,
} from "../../actualizador/logica.mjs";

const TOKEN = "t".repeat(40);
const ENV_INICIAL = "# Instalación de setops\nSETOPS_WEB_VERSION=0.2.0\nSETOPS_ACTUALIZADOR_VERSION=0.2.0\nSETOPS_CLAVE=secreta\n";
const COPIA = "setops-antes-de-0.3.0-20261207-101500.db";

function config(extra: Partial<ConfigActualizador> = {}): ConfigActualizador {
  return {
    ...leerConfig({ SETOPS_ACTUALIZADOR_TOKEN: TOKEN, SETOPS_PROYECTO_DIR: "/srv/setops", SETOPS_COMPOSE_PROYECTO: "setops" }),
    ...extra,
  };
}

interface Mundo {
  env: string;
  estado: Record<string, unknown> | null;
  llamadas: string[][];
  /** Versión con la que contesta la web; `null`, no contesta. */
  web: { ok: boolean; version: string | null } | null;
  /** Qué hace `up -d web` con la web según la versión del .env. */
  arranca: (version: string) => { ok: boolean; version: string | null } | null;
  falla: (args: string[]) => ResultadoDocker | null;
  reloj: number;
}

function mundo(parcial: Partial<Mundo> = {}) {
  const m: Mundo = {
    env: ENV_INICIAL,
    estado: null,
    llamadas: [],
    web: { ok: true, version: "0.2.0" },
    arranca: (version) => ({ ok: true, version }),
    falla: () => null,
    reloj: 0,
    ...parcial,
  };
  const deps = {
    docker: async (args: string[]) => {
      m.llamadas.push(args);
      const f = m.falla(args);
      if (f) return f;
      const sub = args[0] === "compose" ? args.slice(7) : args;
      if (sub[0] === "up" && sub.at(-1) === "web") m.web = m.arranca(leerEnv(m.env).SETOPS_WEB_VERSION);
      if (sub[0] === "stop") m.web = null;
      if (sub[0] === "logs") return { codigo: 0, salida: "Error: migración 99 rota\n" };
      return { codigo: 0, salida: "" };
    },
    leerEnv: async () => m.env,
    escribirEnv: async (t: string) => {
      m.env = t;
    },
    leerEstado: async () => m.estado,
    guardarEstado: async (e: Record<string, unknown>) => {
      m.estado = JSON.parse(JSON.stringify(e));
    },
    salud: async () => m.web,
    dormir: async (ms: number) => {
      m.reloj += ms;
    },
    ahora: () => m.reloj,
  };
  return { m, deps };
}

/** Las órdenes sin el prefijo de Compose («compose -p setops --project-directory … -f …»). */
const ordenes = (m: Mundo) => m.llamadas.map((a) => (a[0] === "compose" ? ["compose", ...a.slice(7)] : a).join(" "));

const sha = (t: string) => createHash("sha256").update(t).digest();
const comparar = (a: string, b: string) => timingSafeEqual(sha(a), sha(b));

describe("configuración y .env", () => {
  it("no arranca con un token corto ni sin la carpeta del proyecto", () => {
    expect(() => leerConfig({ SETOPS_ACTUALIZADOR_TOKEN: "corto", SETOPS_PROYECTO_DIR: "/x" })).toThrow(/32/);
    expect(() => leerConfig({ SETOPS_ACTUALIZADOR_TOKEN: TOKEN, SETOPS_PROYECTO_DIR: "relativa" })).toThrow(/absoluta/);
    expect(() => leerConfig({ SETOPS_ACTUALIZADOR_TOKEN: TOKEN, SETOPS_PROYECTO_DIR: "/x", SETOPS_SERVICIO: "web; rm -rf /" })).toThrow();
    expect(config()).toMatchObject({ servicio: "web", imagen: "ghcr.io/devenirmovimiento/setops-web", urlWeb: "http://web:3000" });
  });

  it("reescribe solo las variables pedidas, respeta el resto y no acepta valores que no sean versiones", () => {
    const nuevo = reescribirEnv(ENV_INICIAL, { SETOPS_WEB_VERSION: "0.3.0", SETOPS_WEB_VERSION_ANTERIOR: "0.2.0" });
    expect(nuevo).toBe(
      "# Instalación de setops\nSETOPS_WEB_VERSION=0.3.0\nSETOPS_ACTUALIZADOR_VERSION=0.2.0\nSETOPS_CLAVE=secreta\nSETOPS_WEB_VERSION_ANTERIOR=0.2.0\n",
    );
    expect(leerEnv(nuevo)).toMatchObject({ SETOPS_WEB_VERSION: "0.3.0", SETOPS_CLAVE: "secreta" });
    expect(() => reescribirEnv(ENV_INICIAL, { SETOPS_WEB_VERSION: "0.3.0\nSETOPS_CLAVE=x" })).toThrow();
    expect(() => reescribirEnv(ENV_INICIAL, { "MAL NOMBRE": "0.3.0" })).toThrow();
  });
});

describe("actualizar", () => {
  it("camino feliz: baja las imágenes, cambia el .env, espera a la versión nueva y se releva", async () => {
    const { m, deps } = mundo();
    const a = crearActualizador(config(), deps);
    const r = await a.actualizar({ version: "0.3.0", copia: COPIA });
    expect(r.estado).toBe(202);
    await a.enCurso;
    expect(ordenes(m)).toEqual([
      "pull ghcr.io/devenirmovimiento/setops-web:0.3.0",
      "pull ghcr.io/devenirmovimiento/setops-actualizador:0.3.0",
      "compose up -d --no-deps web",
      "compose run -d --rm --no-deps actualizador relevo",
    ]);
    // El prefijo fijo de Compose: proyecto y carpeta de la configuración, nunca de la petición.
    expect(m.llamadas[2].slice(0, 7)).toEqual(["compose", "-p", "setops", "--project-directory", "/srv/setops", "-f", "/srv/setops/docker-compose.yml"]);
    expect(leerEnv(m.env)).toMatchObject({ SETOPS_WEB_VERSION: "0.3.0", SETOPS_WEB_VERSION_ANTERIOR: "0.2.0", SETOPS_ACTUALIZADOR_VERSION: "0.3.0", SETOPS_CLAVE: "secreta" });
    expect(m.estado).toMatchObject({ operacion: "actualizar", estado: "actualizada", version: "0.3.0", desde: "0.2.0", copia: COPIA });
    expect(await a.estado()).toMatchObject({ version: "0.3.0", anterior: "0.2.0", en_curso: false, ultima: { estado: "actualizada" } });
  });

  it("si el pull falla no cambia nada", async () => {
    const { m, deps } = mundo({ falla: (a) => (a[0] === "pull" ? { codigo: 1, salida: "manifest unknown" } : null) });
    const a = crearActualizador(config(), deps);
    await a.actualizar({ version: "0.3.0", copia: COPIA });
    await a.enCurso;
    expect(m.env).toBe(ENV_INICIAL);
    expect(ordenes(m)).toEqual(["pull ghcr.io/devenirmovimiento/setops-web:0.3.0"]);
    expect(m.estado).toMatchObject({ estado: "fallo", registro: "manifest unknown" });
    expect(String(m.estado?.motivo)).toMatch(/no se ha cambiado nada/);
  });

  it("si la versión nueva no sana: vuelve al .env anterior, restaura la copia y arranca la anterior", async () => {
    const { m, deps } = mundo({ arranca: (v) => (v === "0.3.0" ? { ok: false, version: "0.3.0" } : { ok: true, version: v }) });
    const a = crearActualizador(config(), deps);
    await a.actualizar({ version: "0.3.0", copia: COPIA });
    await a.enCurso;
    expect(m.env).toBe(ENV_INICIAL);
    const o = ordenes(m);
    expect(o.slice(0, 3)).toEqual([
      "pull ghcr.io/devenirmovimiento/setops-web:0.3.0",
      "pull ghcr.io/devenirmovimiento/setops-actualizador:0.3.0",
      "compose up -d --no-deps web",
    ]);
    expect(o.slice(3)).toEqual([
      "compose logs --no-color --tail 40 web",
      "compose stop web",
      `compose run --rm --no-deps -T --entrypoint setops-restaurar web ${COPIA}`,
      "compose up -d --no-deps web",
    ]);
    // Sin relevo: el actualizador sigue en su versión.
    expect(o.some((x) => x.includes("relevo"))).toBe(false);
    expect(m.estado).toMatchObject({ estado: "revertida", restaurada: true, version: "0.3.0", desde: "0.2.0" });
    expect(String(m.estado?.motivo)).toMatch(/no está sana/);
    expect(String(m.estado?.registro)).toContain("migración 99 rota");
    // Esperó lo que tenía que esperar, ni más.
    expect(m.reloj).toBeGreaterThanOrEqual(240_000);
  });

  it("rechaza versiones menores, iguales o mal formadas y copias con otro nombre", async () => {
    const { m, deps } = mundo();
    const a = crearActualizador(config(), deps);
    for (const version of ["0.1.9", "0.2.0", "0.3", "0.3.0-rc1", "latest", "0.3.0 --help", 3, null]) {
      expect((await a.actualizar({ version, copia: COPIA })).estado).toBe(400);
    }
    for (const copia of ["../setops.db", "setops-antes-de-0.3.0-20261207-101500.db/../../x", "otra.db", "", undefined]) {
      expect((await a.actualizar({ version: "0.3.0", copia })).estado).toBe(400);
    }
    expect(m.llamadas).toEqual([]);
  });

  it("no acepta dos operaciones a la vez", async () => {
    const { deps } = mundo();
    let soltar: () => void = () => {};
    const parado = new Promise<void>((r) => (soltar = r));
    const docker = deps.docker;
    deps.docker = async (args) => {
      if (args[0] === "pull") await parado;
      return docker(args);
    };
    const a = crearActualizador(config(), deps);
    expect((await a.actualizar({ version: "0.3.0", copia: COPIA })).estado).toBe(202);
    expect((await a.actualizar({ version: "0.4.0", copia: COPIA })).estado).toBe(409);
    expect((await a.volver({ restaurar: false })).estado).toBe(409);
    expect(await a.estado()).toMatchObject({ en_curso: true });
    soltar();
    await a.enCurso;
  });
});

describe("volver", () => {
  it("a la anterior apuntada, restaurando la copia de esa actualización si se pide", async () => {
    const { m, deps } = mundo();
    const a = crearActualizador(config(), deps);
    await a.actualizar({ version: "0.3.0", copia: COPIA });
    await a.enCurso;
    m.llamadas = [];
    expect((await a.volver({ restaurar: true })).estado).toBe(202);
    await a.enCurso;
    expect(ordenes(m)).toEqual([
      "compose stop web",
      `compose run --rm --no-deps -T --entrypoint setops-restaurar web ${COPIA}`,
      "compose up -d --no-deps web",
    ]);
    expect(leerEnv(m.env)).toMatchObject({ SETOPS_WEB_VERSION: "0.2.0", SETOPS_WEB_VERSION_ANTERIOR: "" });
    expect(m.estado).toMatchObject({ operacion: "volver", estado: "vuelta", version: "0.2.0", restaurada: true });
    // Ya no hay anterior: no se puede «volver» otra vez (eso sería subir).
    expect((await a.volver({})).estado).toBe(409);
  });

  it("sin anterior no hace nada; «restaurar» tiene que ser sí o no", async () => {
    const { m, deps } = mundo();
    const a = crearActualizador(config(), deps);
    expect((await a.volver({})).estado).toBe(409);
    expect((await a.volver({ restaurar: "si" })).estado).toBe(400);
    expect(m.llamadas).toEqual([]);
  });
});

describe("las peticiones", () => {
  const peticion = (metodo: string, ruta: string, cuerpo = "", token = TOKEN) => ({ metodo, ruta, autorizacion: `Bearer ${token}`, cuerpo });

  it("solo tres operaciones, con su método y con token", async () => {
    const { m, deps } = mundo();
    const a = crearActualizador(config(), deps);
    const acceso = crearControlAcceso(TOKEN, comparar, () => m.reloj);
    expect((await atender(a, acceso, peticion("GET", "/estado"))).estado).toBe(200);
    expect((await atender(a, acceso, peticion("POST", "/ejecutar", '{"orden":"ls"}'))).estado).toBe(404);
    expect((await atender(a, acceso, peticion("DELETE", "/estado"))).estado).toBe(405);
    expect((await atender(a, acceso, peticion("GET", "/actualizar"))).estado).toBe(405);
    expect((await atender(a, acceso, peticion("POST", "/actualizar", "{roto"))).estado).toBe(400);
    expect((await atender(a, acceso, peticion("POST", "/actualizar", "[1]"))).estado).toBe(400);
    expect((await atender(a, acceso, peticion("POST", "/volver", "x".repeat(5000)))).estado).toBe(413);
    const r = await atender(a, acceso, peticion("POST", "/actualizar", JSON.stringify({ version: "0.3.0", copia: COPIA, imagen: "malvada/imagen" })));
    expect(r.estado).toBe(202);
    await a.enCurso;
    expect(m.llamadas.flat().join(" ")).not.toContain("malvada");
  });

  it("token malo: 401; tras 5 seguidos, un minuto bloqueado incluso con el bueno", async () => {
    const { m, deps } = mundo();
    const a = crearActualizador(config(), deps);
    const acceso = crearControlAcceso(TOKEN, comparar, () => m.reloj);
    expect((await atender(a, acceso, { metodo: "GET", ruta: "/estado", autorizacion: undefined, cuerpo: "" })).estado).toBe(401);
    for (let i = 1; i < FALLOS_ANTES_DE_BLOQUEAR; i += 1) {
      expect((await atender(a, acceso, peticion("GET", "/estado", "", "malo"))).estado).toBe(401);
    }
    expect((await atender(a, acceso, peticion("GET", "/estado"))).estado).toBe(429);
    m.reloj += BLOQUEO_MS + 1;
    expect((await atender(a, acceso, peticion("GET", "/estado"))).estado).toBe(200);
  });
});

describe("relevo", () => {
  it("recrea solo el servicio del actualizador", async () => {
    const { m, deps } = mundo();
    await crearActualizador(config(), deps).relevo();
    expect(ordenes(m)).toEqual(["compose up -d --no-deps actualizador"]);
  });
});
