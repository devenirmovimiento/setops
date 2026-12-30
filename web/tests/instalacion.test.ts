// La instalación de referencia (instalacion/), instalar.sh y scripts/actualizar.sh: las
// variables del Compose y las del ejemplo coinciden, el actualizador no publica puertos y
// va en una red interna, el ejemplo no trae secretos, y los dos scripts en seco.

import { execFileSync, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";

const RAIZ = new URL("../../", import.meta.url).pathname;
const leer = (r: string) => readFileSync(path.join(RAIZ, r), "utf8");
const COMPOSE = leer("instalacion/docker-compose.yml");
const EJEMPLO = leer("instalacion/.env.ejemplo");

const carpetas: string[] = [];
function carpeta(): string {
  const d = mkdtempSync(path.join(tmpdir(), "setops-inst-"));
  carpetas.push(d);
  return d;
}
afterEach(() => {
  for (const c of carpetas.splice(0)) rmSync(c, { recursive: true, force: true });
});

/** El bloque de un servicio del Compose (hasta el siguiente servicio o sección). */
function servicio(nombre: string): string {
  const m = new RegExp(`^  ${nombre}:\\n([\\s\\S]*?)(?=^  [a-z]|^[a-z])`, "m").exec(COMPOSE);
  return m?.[1] ?? "";
}

describe("instalacion/", () => {
  const variablesCompose = new Set([...COMPOSE.matchAll(/\$\{([A-Z_][A-Z0-9_]*)/g)].map((m) => m[1]));
  const variablesEjemplo = new Set([...EJEMPLO.matchAll(/^#? ?([A-Z_][A-Z0-9_]*)=/gm)].map((m) => m[1]));

  it("cada variable que lee el Compose está explicada en el ejemplo, y al revés", () => {
    expect([...variablesCompose].filter((v) => !variablesEjemplo.has(v))).toEqual([]);
    // Las del ejemplo que no lee el Compose las usa Compose mismo o el actualizador.
    expect([...variablesEjemplo].filter((v) => !variablesCompose.has(v)).sort()).toEqual(["COMPOSE_PROFILES", "SETOPS_WEB_VERSION_ANTERIOR"]);
  });

  it("el ejemplo no trae secretos", () => {
    for (const v of ["SETOPS_CLAVE", "SETOPS_API_TOKEN", "SETOPS_ACTUALIZADOR_TOKEN", "SETOPS_LATIDO_URL", "SETOPS_MQTT_URL", "SETOPS_MQTT_CLAVE"]) {
      expect(EJEMPLO).toMatch(new RegExp(`^${v}=$`, "m"));
    }
  });

  it("el actualizador: perfil propio, sin puertos, red interna, solo lectura y sin capacidades", () => {
    const act = servicio("actualizador");
    expect(act).toContain('profiles: ["actualizador"]');
    expect(act).not.toMatch(/^\s+ports:/m);
    expect(act).toMatch(/networks:\n\s+- interna\n/);
    expect(act).not.toMatch(/- default/);
    expect(act).toContain("read_only: true");
    expect(act).toMatch(/cap_drop:\n\s+- ALL/);
    expect(act).toContain("no-new-privileges:true");
    expect(act).toContain("/var/run/docker.sock:/var/run/docker.sock");
    expect(COMPOSE).toMatch(/interna:\n\s+internal: true/);
    // La web: en las dos redes, con el puerto en la IP que se elija y su volumen.
    const web = servicio("web");
    expect(web).toContain('"${SETOPS_ESCUCHA:-127.0.0.1}:${SETOPS_PUERTO:-3000}:3000"');
    expect(web).toContain("setops-datos:/data");
    expect(web).toMatch(/networks:\n\s+- default\n\s+- interna/);
  });
});

/** Una «release» en una carpeta: los dos archivos con la versión puesta y sus sumas. */
function release(version = "0.2.0"): string {
  const dir = carpeta();
  cpSync(path.join(RAIZ, "instalacion/docker-compose.yml"), path.join(dir, "docker-compose.yml"));
  writeFileSync(path.join(dir, ".env.ejemplo"), EJEMPLO.replace(/^SETOPS_WEB_VERSION=$/m, `SETOPS_WEB_VERSION=${version}`));
  const suma = (f: string) => createHash("sha256").update(readFileSync(path.join(dir, f))).digest("hex");
  writeFileSync(path.join(dir, "SHA256SUMS"), ["docker-compose.yml", ".env.ejemplo"].map((f) => `${suma(f)}  ${f}`).join("\n") + "\n");
  return dir;
}

function instalar(args: string[], env: Record<string, string> = {}) {
  // Sin docker en el PATH a propósito: en seco se avisa y sigue. TMPDIR pasa tal cual
  // para que su carpeta temporal no dependa de que /tmp se pueda escribir.
  return spawnSync("sh", [path.join(RAIZ, "instalar.sh"), ...args], {
    encoding: "utf8",
    env: { PATH: "/usr/bin:/bin", HOME: carpeta(), TMPDIR: tmpdir(), ...env } as unknown as NodeJS.ProcessEnv,
    stdio: ["ignore", "pipe", "pipe"],
  });
}

describe("instalar.sh", () => {
  it("en seco con los archivos de una release: dice el .env que escribiría y no escribe nada", () => {
    const desde = release();
    const destino = path.join(carpeta(), "setops");
    const r = instalar(["--en-seco", "--si", "--desde", desde, "--dir", destino], {
      SETOPS_ESCUCHA: "192.168.1.20",
      SETOPS_TZ: "Europe/Madrid",
      SETOPS_CLAVE: "mi clave $ # rara",
      SETOPS_CON_ACTUALIZADOR: "si",
    });
    expect(r.status, r.stderr).toBe(0);
    expect(r.stdout).toContain("Sumas SHA-256 comprobadas.");
    expect(r.stdout).toContain("Versión: 0.2.0");
    expect(r.stdout).toMatch(/^SETOPS_WEB_VERSION=0\.2\.0$/m);
    expect(r.stdout).toMatch(/^SETOPS_ESCUCHA=192\.168\.1\.20$/m);
    expect(r.stdout).toMatch(/^COMPOSE_PROFILES=actualizador$/m);
    expect(r.stdout).toMatch(/^SETOPS_ACTUALIZADOR_URL=http:\/\/actualizador:8080$/m);
    expect(r.stdout).toMatch(new RegExp(`^SETOPS_PROYECTO_DIR=${destino}$`, "m"));
    // Los secretos, tapados: ni la contraseña ni el token salen.
    expect(r.stdout).toMatch(/^SETOPS_CLAVE=\*{8}$/m);
    expect(r.stdout).toMatch(/^SETOPS_ACTUALIZADOR_TOKEN=\*{8}$/m);
    expect(r.stdout).not.toContain("mi clave");
    expect(r.stdout).not.toMatch(/[0-9a-f]{64}/);
    expect(existsSync(destino)).toBe(false);
  });

  it("sin actualizador, sin token ni perfil", () => {
    const r = instalar(["--en-seco", "--si", "--desde", release(), "--dir", path.join(carpeta(), "s")]);
    expect(r.status, r.stderr).toBe(0);
    expect(r.stdout).toMatch(/^COMPOSE_PROFILES=$/m);
    expect(r.stdout).toMatch(/^SETOPS_ACTUALIZADOR_TOKEN=$/m);
    expect(r.stdout).toMatch(/^SETOPS_ESCUCHA=127\.0\.0\.1$/m);
  });

  it("sin broker, sin MQTT: las variables de MQTT quedan vacías", () => {
    const r = instalar(["--en-seco", "--si", "--desde", release(), "--dir", path.join(carpeta(), "s")]);
    expect(r.status, r.stderr).toBe(0);
    for (const v of ["SETOPS_MQTT_URL", "SETOPS_MQTT_USUARIO", "SETOPS_MQTT_CLAVE"]) expect(r.stdout).toMatch(new RegExp(`^${v}=$`, "m"));
  });

  it("con un broker, las cajas en Home Assistant por MQTT: la dirección, el usuario y la contraseña tapada", () => {
    const r = instalar(["--en-seco", "--si", "--desde", release(), "--dir", path.join(carpeta(), "s")], {
      SETOPS_MQTT_URL: "mqtt://192.168.1.10:1883",
      SETOPS_MQTT_USUARIO: "setops",
      SETOPS_MQTT_CLAVE: "otra $ # rara",
    });
    expect(r.status, r.stderr).toBe(0);
    expect(r.stdout).toMatch(/^SETOPS_MQTT_URL=mqtt:\/\/192\.168\.1\.10:1883$/m);
    // Entre comillas simples, como la contraseña de la web: Compose no interpreta nada dentro.
    expect(r.stdout).toMatch(/^SETOPS_MQTT_USUARIO='setops'$/m);
    expect(r.stdout).toMatch(/^SETOPS_MQTT_CLAVE=\*{8}$/m);
    expect(r.stdout).not.toContain("otra $");
    // El prefijo, el de siempre (vacío: homeassistant).
    expect(r.stdout).toMatch(/^SETOPS_MQTT_PREFIJO=$/m);
  });

  it("una dirección de broker que no es mqtt:// para la instalación", () => {
    const r = instalar(["--en-seco", "--si", "--desde", release(), "--dir", path.join(carpeta(), "s")], {
      SETOPS_MQTT_URL: "192.168.1.10:1883",
    });
    expect(r.status).not.toBe(0);
    expect(r.stderr).toMatch(/no es la dirección de un broker MQTT/);
  });

  it("el Compose pasa a la web las variables de MQTT", () => {
    const web = servicio("web");
    for (const v of ["SETOPS_MQTT_URL", "SETOPS_MQTT_USUARIO", "SETOPS_MQTT_CLAVE", "SETOPS_MQTT_PREFIJO"]) {
      expect(web).toContain(`${v}: \${${v}:-}`);
    }
  });

  it("no pisa un .env que ya existe", () => {
    const destino = carpeta();
    writeFileSync(path.join(destino, ".env"), "SETOPS_WEB_VERSION=0.1.0\n");
    const r = instalar(["--en-seco", "--si", "--desde", release(), "--dir", destino]);
    expect(r.status, r.stderr).toBe(0);
    expect(r.stdout).toContain(".env: no se tocaría");
  });

  it("una suma que no coincide para la instalación", () => {
    const desde = release();
    writeFileSync(path.join(desde, "docker-compose.yml"), "services: {}\n");
    const r = instalar(["--en-seco", "--si", "--desde", desde, "--dir", path.join(carpeta(), "s")]);
    expect(r.status).not.toBe(0);
    expect(r.stderr).toMatch(/no coincide/);
  });
});

describe("scripts/actualizar.sh", () => {
  it("en seco, en un clon con etiquetas: elige la mayor web-vX.Y.Z y dice qué haría", () => {
    const repo = carpeta();
    const git = (...a: string[]) => execFileSync("git", a, { cwd: repo, encoding: "utf8", env: { ...process.env, GIT_AUTHOR_NAME: "t", GIT_AUTHOR_EMAIL: "t@t", GIT_COMMITTER_NAME: "t", GIT_COMMITTER_EMAIL: "t@t" } });
    mkdirSync(path.join(repo, "web"));
    mkdirSync(path.join(repo, "scripts"));
    cpSync(path.join(RAIZ, "scripts/actualizar.sh"), path.join(repo, "scripts/actualizar.sh"));
    writeFileSync(path.join(repo, "web/package.json"), JSON.stringify({ version: "0.2.0" }));
    git("init", "-q", "-b", "main");
    git("add", ".");
    git("commit", "-q", "-m", "inicial");
    for (const t of ["web-v0.2.0", "web-v0.3.0", "web-v0.10.0", "web-v0.11.0-rc1", "firmware-v9.0.0"]) git("tag", t);
    const r = spawnSync("sh", ["scripts/actualizar.sh", "--en-seco", "--url", "http://127.0.0.1:9"], { cwd: repo, encoding: "utf8" });
    expect(r.status, r.stderr).toBe(0);
    expect(r.stdout).toContain("Instalada: 0.2.0. Última publicada: 0.10.0.");
    expect(r.stdout).toContain("git checkout web-v0.10.0");
    expect(r.stdout).toMatch(/setops-antes-de-0\.10\.0-\d{8}-\d{6}\.db/);
    // Al día: no hace nada.
    const alDia = spawnSync("sh", ["scripts/actualizar.sh", "--en-seco", "--version", "0.2.0"], { cwd: repo, encoding: "utf8" });
    expect(alDia.stdout).toContain("Ya está al día");
  });
});
