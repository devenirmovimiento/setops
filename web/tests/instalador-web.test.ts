// Instalador del firmware desde el navegador (docs/instalar/): el manifiesto cumple el formato
// de ESP Web Tools, la página carga ESP Web Tools fijado y con integridad, y
// scripts/instalador-web.mjs (lo llama scripts/publicar.sh) lo pone al día sin bajar de versión.

import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

const RAIZ = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const CARPETA = path.join(RAIZ, "docs/instalar");
const SCRIPT = path.join(RAIZ, "scripts/instalador-web.mjs");

// Build y Manifest de esp-web-tools (dist/const.d.ts, 10.5.2).
const FAMILIAS = ["ESP32", "ESP32-C2", "ESP32-C3", "ESP32-C5", "ESP32-C6", "ESP32-C61", "ESP32-H2", "ESP32-P4", "ESP32-S2", "ESP32-S3", "ESP8266"];
const CLAVES = ["name", "version", "home_assistant_domain", "funding_url", "new_install_skip_erase", "new_install_prompt_erase", "new_install_improv_wait_time", "builds"];

function erroresDelManifiesto(m: Record<string, unknown>): string[] {
  const errores: string[] = [];
  for (const clave of Object.keys(m)) if (!CLAVES.includes(clave)) errores.push(`clave desconocida ${clave}`);
  if (typeof m.name !== "string" || m.name === "") errores.push("name");
  if (typeof m.version !== "string" || m.version === "") errores.push("version");
  if (m.new_install_improv_wait_time !== undefined && typeof m.new_install_improv_wait_time !== "number") errores.push("new_install_improv_wait_time");
  if (!Array.isArray(m.builds) || m.builds.length === 0) return [...errores, "builds"];
  for (const b of m.builds as Record<string, unknown>[]) {
    if (!FAMILIAS.includes(b.chipFamily as string)) errores.push(`chipFamily ${String(b.chipFamily)}`);
    if (!Array.isArray(b.parts) || b.parts.length === 0) {
      errores.push("parts");
      continue;
    }
    for (const p of b.parts as Record<string, unknown>[]) {
      if (typeof p.path !== "string" || p.path === "") errores.push("path");
      if (!Number.isInteger(p.offset) || (p.offset as number) < 0) errores.push(`offset ${String(p.offset)}`);
    }
  }
  return errores;
}

describe("docs/instalar", () => {
  it("el manifiesto cumple el formato de ESP Web Tools: ESP32, una imagen completa en 0x0", () => {
    const m = JSON.parse(readFileSync(path.join(CARPETA, "manifest.json"), "utf8"));
    expect(erroresDelManifiesto(m)).toEqual([]);
    expect(m.builds).toHaveLength(1);
    expect(m.builds[0].chipFamily).toBe("ESP32");
    expect(m.builds[0].parts).toEqual([{ path: `firmware/setops-firmware-${m.version}-completo.bin`, offset: 0 }]);
    // Relativa: la imagen va junto a la página (las descargas de las releases no tienen CORS).
    expect(m.builds[0].parts[0].path).not.toMatch(/^[a-z]+:|^\//);
  });

  it("la página carga ESP Web Tools fijado a una versión y con integridad en todos sus módulos", () => {
    const html = readFileSync(path.join(CARPETA, "index.html"), "utf8");
    const entrada = html.match(/<script\s+type="module"\s+src="([^"]+)"\s+integrity="([^"]+)"\s+crossorigin="anonymous"/);
    expect(entrada).not.toBeNull();
    const [, src, integridad] = entrada!;
    expect(src).toMatch(/^https:\/\/cdn\.jsdelivr\.net\/npm\/esp-web-tools@\d+\.\d+\.\d+\/dist\/web\/install-button\.js$/);
    const mapa = JSON.parse(html.match(/<script type="importmap">([\s\S]*?)<\/script>/)![1]) as { integrity: Record<string, string> };
    expect(mapa.integrity[src]).toBe(integridad);
    const base = src.slice(0, src.lastIndexOf("/") + 1);
    const urls = Object.keys(mapa.integrity);
    // install-button.js, el diálogo y los cargadores de cada chip y de cada puente USB.
    expect(urls.length).toBeGreaterThanOrEqual(20);
    for (const url of urls) {
      expect(url.startsWith(base), url).toBe(true);
      expect(mapa.integrity[url], url).toMatch(/^sha384-[A-Za-z0-9+/]{64}$/);
    }
    for (const trozo of ["install-dialog-", "esp32-", "cp210x-", "index-", "styles-"]) {
      expect(urls.some((u) => u.slice(base.length).startsWith(trozo)), trozo).toBe(true);
    }
    // La versión que dice el pie es la que se carga.
    const version = src.match(/esp-web-tools@([\d.]+)\//)![1];
    expect(html).toContain(`ESP Web Tools</a> ${version}`);
  });

  it("explica en español los requisitos, qué hacer si no conecta y el portal de después", () => {
    const html = readFileSync(path.join(CARPETA, "index.html"), "utf8");
    expect(html).toContain('<html lang="es">');
    for (const texto of ["cable USB de datos", "CP2102", "Chrome o Edge", "BOOT", "setops-&lt;nombre&gt;", "192.168.4.1"]) {
      expect(html, texto).toContain(texto);
    }
  });

  it("GitHub Pages sirve docs/ tal cual y no hay workflows", () => {
    expect(existsSync(path.join(RAIZ, "docs/.nojekyll"))).toBe(true);
    const workflows = path.join(RAIZ, ".github/workflows");
    expect(existsSync(workflows) ? readdirSync(workflows) : []).toEqual([]);
  });

  it("el README del firmware y la guía de construcción enlazan el instalador", () => {
    const url = "https://devenirmovimiento.github.io/setops/instalar/";
    expect(readFileSync(path.join(RAIZ, "firmware/README.md"), "utf8")).toContain(url);
    expect(readFileSync(path.join(RAIZ, "web/src/app/referencia/construir/guia.mdx"), "utf8")).toContain(url);
  });

  it("scripts/publicar.sh pone el firmware publicado en el instalador", () => {
    const publicar = readFileSync(path.join(RAIZ, "scripts/publicar.sh"), "utf8");
    expect(publicar).toContain('node scripts/instalador-web.mjs "$version" "$dist/$completa"');
    expect(publicar).toContain('node scripts/instalador-web.mjs --en-seco "$version" "$dist/$completa"');
  });
});

describe("scripts/instalador-web.mjs", () => {
  let copia: string;
  let imagenes: string;

  beforeEach(() => {
    copia = mkdtempSync(path.join(process.env.TMPDIR ?? tmpdir(), "setops-instalador-"));
    mkdirSync(path.join(copia, "docs/instalar"), { recursive: true });
    // El manifiesto de verdad, pero en 0.0.0: el publicado sube con cada firmware y los casos
    // de abajo no pueden depender de qué versión hay publicada.
    const manifiesto = JSON.parse(readFileSync(path.join(CARPETA, "manifest.json"), "utf8"));
    writeFileSync(path.join(copia, "docs/instalar/manifest.json"), `${JSON.stringify({ ...manifiesto, version: "0.0.0" }, null, 2)}\n`);
    imagenes = path.join(copia, "dist");
    mkdirSync(imagenes);
  });

  afterEach(() => rmSync(copia, { recursive: true, force: true }));

  function imagen(nombre: string, bytes = 0x20000): string {
    const ruta = path.join(imagenes, nombre);
    writeFileSync(ruta, Buffer.alloc(bytes, 0xff));
    return ruta;
  }

  function ejecutar(...args: string[]): { codigo: number; salida: string } {
    try {
      const salida = execFileSync(process.execPath, [SCRIPT, "--raiz", copia, ...args], { encoding: "utf8", stdio: "pipe" });
      return { codigo: 0, salida };
    } catch (e) {
      const error = e as { status: number; stdout: string; stderr: string };
      return { codigo: error.status, salida: `${error.stdout}${error.stderr}` };
    }
  }

  const leerManifiesto = () => JSON.parse(readFileSync(path.join(copia, "docs/instalar/manifest.json"), "utf8"));
  const enFirmware = () => readdirSync(path.join(copia, "docs/instalar/firmware")).sort();

  it("copia la imagen, reescribe el manifiesto y quita la versión anterior", () => {
    expect(ejecutar("0.22.0", imagen("a.bin")).codigo).toBe(0);
    let m = leerManifiesto();
    expect(m.version).toBe("0.22.0");
    expect(erroresDelManifiesto(m)).toEqual([]);
    expect(m.new_install_improv_wait_time).toBe(0);
    expect(enFirmware()).toEqual(["setops-firmware-0.22.0-completo.bin"]);

    const r = ejecutar("0.23.1", imagen("b.bin"));
    expect(r.codigo).toBe(0);
    m = leerManifiesto();
    expect(m.version).toBe("0.23.1");
    expect(m.builds[0].parts[0].path).toBe("firmware/setops-firmware-0.23.1-completo.bin");
    expect(enFirmware()).toEqual(["setops-firmware-0.23.1-completo.bin"]);
  });

  it("no baja de versión salvo con --forzar (0.10.0 es más nueva que 0.9.0)", () => {
    ejecutar("0.10.0", imagen("a.bin"));
    const r = ejecutar("0.9.0", imagen("b.bin"));
    expect(r.codigo).toBe(0);
    expect(r.salida).toContain("no se cambia");
    expect(leerManifiesto().version).toBe("0.10.0");
    expect(ejecutar("--forzar", "0.9.0", imagen("b.bin")).codigo).toBe(0);
    expect(leerManifiesto().version).toBe("0.9.0");
  });

  it("en seco no escribe nada", () => {
    const antes = readFileSync(path.join(copia, "docs/instalar/manifest.json"), "utf8");
    const r = ejecutar("--en-seco", "0.22.0", imagen("a.bin"));
    expect(r.codigo).toBe(0);
    expect(r.salida).toContain("En seco");
    expect(readFileSync(path.join(copia, "docs/instalar/manifest.json"), "utf8")).toBe(antes);
    expect(existsSync(path.join(copia, "docs/instalar/firmware"))).toBe(false);
  });

  it("rechaza una versión mal escrita, una imagen que no existe y la aplicación sola", () => {
    expect(ejecutar("v0.22.0", imagen("a.bin")).codigo).toBe(1);
    expect(ejecutar("0.22.0", path.join(imagenes, "no-existe.bin")).codigo).toBe(1);
    const r = ejecutar("0.22.0", imagen("app.bin", 0x8000));
    expect(r.codigo).toBe(1);
    expect(r.salida).toContain("imagen completa");
    expect(ejecutar("0.22.0").codigo).toBe(2);
  });
});
