// Descarga del firmware de una release (src/lib/firmware-release.ts) con una release falsa:
// camino feliz, suma mala, tamaño excesivo, imagen que no es del ESP32, nombre raro y
// carpeta sin permisos. Nunca deja un archivo a medias.

import { createHash } from "node:crypto";
import { chmodSync, mkdtempSync, readFileSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { TAMANO_MAXIMO_FIRMWARE, descargarFirmware, sumaDe } from "@/lib/firmware-release";

const carpetas: string[] = [];
function carpeta(): string {
  const d = mkdtempSync(path.join(tmpdir(), "setops-fw-"));
  carpetas.push(d);
  return d;
}
afterEach(() => {
  for (const c of carpetas.splice(0)) {
    chmodSync(c, 0o755);
    rmSync(c, { recursive: true, force: true });
  }
});

const imagen = (n = 4096) => {
  const b = new Uint8Array(n);
  b[0] = 0xe9;
  for (let i = 1; i < n; i += 1) b[i] = i % 251;
  return b;
};
const sha = (b: Uint8Array) => createHash("sha256").update(b).digest("hex");

/** Una release falsa: responde con `archivos` por nombre y apunta las URL pedidas. */
function release(archivos: Record<string, Uint8Array | string>) {
  const pedidas: string[] = [];
  const pedir = vi.fn(async (url: string | URL | Request) => {
    const u = String(url);
    pedidas.push(u);
    const nombre = u.split("/").pop()!;
    const cuerpo = archivos[nombre];
    if (cuerpo === undefined) return new Response("no", { status: 404 });
    return new Response(cuerpo as BodyInit, { status: 200 });
  });
  return { pedir: pedir as unknown as typeof fetch, pedidas };
}

describe("descargarFirmware", () => {
  it("camino feliz: baja, comprueba y deja el binario en la carpeta, sin temporales", async () => {
    const dir = carpeta();
    const bin = imagen();
    const { pedir, pedidas } = release({
      SHA256SUMS: `${sha(bin)}  setops-firmware-0.21.0.bin\n${"0".repeat(64)}  LICENSE\n`,
      "setops-firmware-0.21.0.bin": bin,
    });
    const r = await descargarFirmware("0.21.0", { env: { SETOPS_FIRMWARE_DIR: dir }, fetch: pedir });
    expect(r.ok).toBe(true);
    expect(pedidas).toEqual([
      "https://github.com/devenirmovimiento/setops/releases/download/firmware-v0.21.0/SHA256SUMS",
      "https://github.com/devenirmovimiento/setops/releases/download/firmware-v0.21.0/setops-firmware-0.21.0.bin",
    ]);
    expect(readdirSync(dir)).toEqual(["setops-firmware-0.21.0.bin"]);
    expect(new Uint8Array(readFileSync(path.join(dir, "setops-firmware-0.21.0.bin")))).toEqual(bin);
  });

  it("sin carpeta, nombre raro o versión que no lo es: no pide nada", async () => {
    const { pedir, pedidas } = release({});
    expect((await descargarFirmware("0.21.0", { env: {}, fetch: pedir })).mensaje).toMatch(/SETOPS_FIRMWARE_DIR/);
    expect((await descargarFirmware("../../x", { env: { SETOPS_FIRMWARE_DIR: carpeta() }, fetch: pedir })).ok).toBe(false);
    expect((await descargarFirmware("0.21.0/../1", { env: { SETOPS_FIRMWARE_DIR: carpeta() }, fetch: pedir })).ok).toBe(false);
    expect(pedidas).toEqual([]);
  });

  it("suma mala, sin suma, tamaño excesivo o imagen que no es del ESP32: no guarda nada", async () => {
    const dir = carpeta();
    const env = { SETOPS_FIRMWARE_DIR: dir };
    const bin = imagen();
    const mala = release({ SHA256SUMS: `${"a".repeat(64)}  setops-firmware-0.21.0.bin\n`, "setops-firmware-0.21.0.bin": bin });
    expect((await descargarFirmware("0.21.0", { env, fetch: mala.pedir })).mensaje).toMatch(/no coincide/);
    const sinSuma = release({ SHA256SUMS: `${sha(bin)}  otro.bin\n`, "setops-firmware-0.21.0.bin": bin });
    expect((await descargarFirmware("0.21.0", { env, fetch: sinSuma.pedir })).mensaje).toMatch(/no trae la suma/);
    const grande = imagen(TAMANO_MAXIMO_FIRMWARE + 1);
    const enorme = release({ SHA256SUMS: `${sha(grande)}  setops-firmware-0.21.0.bin\n`, "setops-firmware-0.21.0.bin": grande });
    expect((await descargarFirmware("0.21.0", { env, fetch: enorme.pedir })).mensaje).toMatch(/demasiado grande/);
    const otra = imagen();
    otra[0] = 0x7f;
    const noEsp = release({ SHA256SUMS: `${sha(otra)}  setops-firmware-0.21.0.bin\n`, "setops-firmware-0.21.0.bin": otra });
    expect((await descargarFirmware("0.21.0", { env, fetch: noEsp.pedir })).mensaje).toMatch(/no es una imagen del ESP32/);
    const noExiste = release({});
    expect((await descargarFirmware("0.21.0", { env, fetch: noExiste.pedir })).mensaje).toMatch(/404/);
    expect(readdirSync(dir)).toEqual([]);
  });

  it.skipIf(process.getuid?.() === 0)("carpeta sin permisos: lo dice y no deja temporales", async () => {
    const dir = carpeta();
    chmodSync(dir, 0o555);
    const bin = imagen();
    const { pedir } = release({ SHA256SUMS: `${sha(bin)} *setops-firmware-0.21.0.bin\n`, "setops-firmware-0.21.0.bin": bin });
    const r = await descargarFirmware("0.21.0", { env: { SETOPS_FIRMWARE_DIR: dir }, fetch: pedir });
    expect(r.ok).toBe(false);
    expect(r.mensaje).toMatch(/No se ha podido guardar/);
    expect(readdirSync(dir)).toEqual([]);
  });

  it("lee SHA256SUMS en los dos formatos", () => {
    const h = "A".repeat(64);
    expect(sumaDe(`${h}  a.bin\n${"b".repeat(64)} *b.bin`, "b.bin")).toBe("b".repeat(64));
    expect(sumaDe(`${h}  a.bin`, "a.bin")).toBe("a".repeat(64));
    expect(sumaDe("basura", "a.bin")).toBeNull();
  });
});
