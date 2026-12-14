// scripts/comprobar-version.mjs: pasa con el repositorio tal cual y falla en cuanto una
// versión se desalinea. Se ejecuta como lo haría el CI, sobre una copia de los archivos.

import { execFileSync } from "node:child_process";
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { versionFirmwareSimulada } from "../simulador/estacion-simulada";

const RAIZ = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const SCRIPT = path.join(RAIZ, "scripts/comprobar-version.mjs");
const ARCHIVOS = [
  "firmware/include/config.h",
  "firmware/lib/setops_core/library.json",
  "web/package.json",
  "web/package-lock.json",
  "home-assistant/setops/config.yaml",
];

function ejecutar(...args: string[]): { codigo: number; salida: string } {
  try {
    const salida = execFileSync(process.execPath, [SCRIPT, ...args], { encoding: "utf8", stdio: "pipe" });
    return { codigo: 0, salida };
  } catch (e) {
    const error = e as { status: number; stdout: string; stderr: string };
    return { codigo: error.status, salida: `${error.stdout}${error.stderr}` };
  }
}

function versionDelFirmware(): string {
  const config = readFileSync(path.join(RAIZ, "firmware/include/config.h"), "utf8");
  return config.match(/#define\s+SETOPS_VERSION\s+"([^"]+)"/)![1];
}

let copia: string;

beforeEach(() => {
  copia = mkdtempSync(path.join(process.env.TMPDIR ?? tmpdir(), "setops-version-"));
  for (const archivo of ARCHIVOS) {
    mkdirSync(path.dirname(path.join(copia, archivo)), { recursive: true });
    cpSync(path.join(RAIZ, archivo), path.join(copia, archivo));
  }
});

afterEach(() => rmSync(copia, { recursive: true, force: true }));

function cambiar(archivo: string, de: string | RegExp, a: string) {
  const ruta = path.join(copia, archivo);
  const antes = readFileSync(ruta, "utf8");
  const despues = antes.replace(de, a);
  expect(despues).not.toBe(antes);
  writeFileSync(ruta, despues);
}

describe("comprobar-version", () => {
  it("pasa con el repositorio tal cual", () => {
    const r = ejecutar("--raiz", copia);
    expect(r.salida).toContain("Versiones alineadas.");
    expect(r.codigo).toBe(0);
  });

  it("falla si config.h y library.json no coinciden", () => {
    cambiar("firmware/include/config.h", /SETOPS_VERSION "[^"]+"/, 'SETOPS_VERSION "9.9.9"');
    const r = ejecutar("--raiz", copia);
    expect(r.codigo).toBe(1);
    expect(r.salida).toContain("firmware: las versiones no coinciden");
    expect(r.salida).toContain("9.9.9");
  });

  it("falla si package.json y package-lock.json no coinciden", () => {
    cambiar("web/package.json", /"version": "[^"]+"/, '"version": "9.9.9"');
    const r = ejecutar("--raiz", copia);
    expect(r.codigo).toBe(1);
    expect(r.salida).toContain("web: las versiones no coinciden");
  });

  it("falla si la app de Home Assistant no dice la versión de la web", () => {
    cambiar("home-assistant/setops/config.yaml", /^version: .*$/m, 'version: "9.9.9"');
    const r = ejecutar("--raiz", copia);
    expect(r.codigo).toBe(1);
    expect(r.salida).toContain("web: las versiones no coinciden");
    expect(r.salida).toContain("home-assistant/setops/config.yaml");
  });

  it("falla con una versión que no es X.Y.Z", () => {
    cambiar("firmware/include/config.h", /SETOPS_VERSION "[^"]+"/, 'SETOPS_VERSION "0.3"');
    cambiar("firmware/lib/setops_core/library.json", /"version": "[^"]+"/, '"version": "0.3"');
    const r = ejecutar("--raiz", copia);
    expect(r.codigo).toBe(1);
    expect(r.salida).toContain("no es una versión X.Y.Z");
  });

  it("compara la etiqueta con la pieza que nombra", () => {
    const v = versionDelFirmware();
    expect(ejecutar("--raiz", copia, "--etiqueta", `firmware-v${v}`).codigo).toBe(0);
    const mala = ejecutar("--raiz", copia, "--etiqueta", "firmware-v9.9.9");
    expect(mala.codigo).toBe(1);
    expect(mala.salida).toContain(`el firmware está en ${v}, no en 9.9.9`);
    expect(ejecutar("--raiz", copia, "--etiqueta", "v1.0.0").codigo).toBe(1);
  });
});

describe("comprobar-version --base", () => {
  const git = (...args: string[]) =>
    execFileSync("git", ["-C", copia, "-c", "user.name=t", "-c", "user.email=t@t", "-c", "commit.gpgsign=false", ...args], {
      stdio: "pipe",
    });
  const guardar = () => {
    git("add", "-A");
    git("commit", "-q", "-m", "cambio");
  };
  const ponerVersion = (v: string) => {
    cambiar("firmware/include/config.h", /SETOPS_VERSION "[^"]+"/, `SETOPS_VERSION "${v}"`);
    cambiar("firmware/lib/setops_core/library.json", /"version": "[^"]+"/, `"version": "${v}"`);
  };
  const tocar = (archivo: string) => {
    mkdirSync(path.dirname(path.join(copia, archivo)), { recursive: true });
    writeFileSync(path.join(copia, archivo), "// cambio\n", { flag: "a" });
  };

  beforeEach(() => {
    ponerVersion("1.2.3");
    git("init", "-q");
    guardar();
    git("branch", "base");
  });

  it.each(["firmware/src/main.cpp", "firmware/lib/setops_core/src/control.cpp", "firmware/include/config.h"])(
    "falla si cambia %s sin subir la versión",
    (archivo) => {
      tocar(archivo);
      guardar();
      const r = ejecutar("--raiz", copia, "--base", "base");
      expect(r.codigo).toBe(1);
      expect(r.salida).toContain("la versión 1.2.3 no es mayor");
      expect(r.salida).toContain(archivo);
    },
  );

  it("pasa si el cambio sube la versión y falla si la baja", () => {
    tocar("firmware/src/main.cpp");
    ponerVersion("1.2.10");
    guardar();
    expect(ejecutar("--raiz", copia, "--base", "base").codigo).toBe(0);
    ponerVersion("1.2.2");
    guardar();
    expect(ejecutar("--raiz", copia, "--base", "base").codigo).toBe(1);
  });

  it("no pide subirla si el firmware no cambia", () => {
    tocar("firmware/README.md");
    guardar();
    const r = ejecutar("--raiz", copia, "--base", "base");
    expect(r.salida).toContain("firmware sin cambios desde base");
    expect(r.codigo).toBe(0);
  });

  it("falla si la base ya ha subido a esa misma versión", () => {
    git("checkout", "-q", "-b", "rama");
    tocar("firmware/src/a.cpp");
    ponerVersion("1.2.4");
    guardar();
    git("checkout", "-q", "base");
    tocar("firmware/src/b.cpp");
    ponerVersion("1.2.4");
    guardar();
    git("checkout", "-q", "rama");
    expect(ejecutar("--raiz", copia, "--base", "base").codigo).toBe(1);
  });

  it("falla con una referencia que no existe", () => {
    const r = ejecutar("--raiz", copia, "--base", "no-existe");
    expect(r.codigo).toBe(1);
    expect(r.salida).toContain("no se puede comparar");
  });
});

describe("versión del simulador", () => {
  it("sale de firmware/include/config.h", () => {
    expect(versionFirmwareSimulada()).toBe(`${versionDelFirmware()}-sim`);
  });

  it("no se inventa una versión si no encuentra el firmware", () => {
    expect(versionFirmwareSimulada(path.join(copia, "no-existe.h"))).toBe("desconocida-sim");
  });
});
