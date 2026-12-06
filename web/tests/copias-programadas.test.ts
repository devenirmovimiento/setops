import { mkdirSync, mkdtempSync, readdirSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { afterEach, describe, expect, it, vi } from "vitest";
import { abrirBaseDeDatos } from "@/lib/db";
import {
  copiasProgramadasActivas,
  estadoCopias,
  hacerCopiaProgramada,
  horaProgramadaAnterior,
  iniciarCopiasProgramadas,
  leerConfigCopias,
  reiniciarCopiasProgramadas,
  tocaCopia,
  vueltaCopias,
  type ConfigCopias,
} from "@/lib/copias-programadas";
import { tomarLiderazgo } from "@/lib/lider";

const ZONA = "Europe/Madrid";
const t = (iso: string) => Date.parse(iso) / 1000;

const carpetas: string[] = [];
function carpetaTemporal(): string {
  const dir = mkdtempSync(path.join(process.env.TMPDIR ?? tmpdir(), "setops-copias-"));
  carpetas.push(dir);
  return dir;
}
afterEach(() => {
  reiniciarCopiasProgramadas();
  vi.restoreAllMocks();
  for (const c of carpetas.splice(0)) rmSync(c, { recursive: true, force: true });
});

function basePrueba(): DatabaseSync {
  const db = abrirBaseDeDatos(":memory:");
  db.prepare("INSERT INTO estaciones (mac, nombre, direccion, origen) VALUES ('AA:BB:CC:DD:EE:01', 'Caja 1', 'x', 'manual')").run();
  return db;
}

const config = (dir: string, guardar = 3): ConfigCopias => ({ dir, hora: 3, minuto: 30, guardar });

describe("configuración de las copias programadas", () => {
  it("sin SETOPS_COPIAS_DIR no hay copias", () => {
    expect(leerConfigCopias({})).toBeNull();
    expect(leerConfigCopias({ SETOPS_COPIAS_DIR: "  " })).toBeNull();
  });

  it("valores por defecto: 03:30 y 14 copias", () => {
    expect(leerConfigCopias({ SETOPS_COPIAS_DIR: "/copias" })).toEqual({ dir: "/copias", hora: 3, minuto: 30, guardar: 14 });
    expect(
      leerConfigCopias({ SETOPS_COPIAS_DIR: "/copias", SETOPS_COPIAS_HORA: "23:05", SETOPS_COPIAS_GUARDAR: "7" }),
    ).toEqual({ dir: "/copias", hora: 23, minuto: 5, guardar: 7 });
  });

  it("rechaza horas y números de copias que no valen", () => {
    expect(() => leerConfigCopias({ SETOPS_COPIAS_DIR: "/c", SETOPS_COPIAS_HORA: "24:00" })).toThrow(/SETOPS_COPIAS_HORA/);
    expect(() => leerConfigCopias({ SETOPS_COPIAS_DIR: "/c", SETOPS_COPIAS_HORA: "3h" })).toThrow(/SETOPS_COPIAS_HORA/);
    expect(() => leerConfigCopias({ SETOPS_COPIAS_DIR: "/c", SETOPS_COPIAS_GUARDAR: "0" })).toThrow(/SETOPS_COPIAS_GUARDAR/);
    expect(() => leerConfigCopias({ SETOPS_COPIAS_DIR: "/c", SETOPS_COPIAS_GUARDAR: "2.5" })).toThrow(/SETOPS_COPIAS_GUARDAR/);
  });
});

describe("cuándo toca copiar", () => {
  it("la hora programada anterior, en la zona de la web", () => {
    // 2026-12-04 10:00 en Madrid (UTC+1): la de hoy a las 03:30, 02:30 UTC.
    expect(horaProgramadaAnterior(t("2026-12-04T09:00:00Z"), 3, 30, ZONA)).toBe(t("2026-12-04T02:30:00Z"));
    // 02:00 en Madrid: aún no ha llegado la de hoy, vale la de ayer.
    expect(horaProgramadaAnterior(t("2026-12-04T01:00:00Z"), 3, 30, ZONA)).toBe(t("2026-12-03T02:30:00Z"));
  });

  it("sin copias, con la última de hace 24 h o al pasar la hora", () => {
    const programada = t("2026-12-04T02:30:00Z");
    expect(tocaCopia(null, programada + 10, programada)).toBe(true);
    // Justo pasada la hora y la última es de ayer a esta hora.
    expect(tocaCopia(programada - 86_400 + 5, programada + 2, programada)).toBe(true);
    // Ya hecha la de hoy.
    expect(tocaCopia(programada + 3, programada + 60, programada)).toBe(false);
    // Web apagada a la hora: al arrancar tres horas después, la última tiene 20 h: no toca.
    expect(tocaCopia(programada - 17 * 3600, programada + 3 * 3600, programada)).toBe(false);
    // …pero con 25 h, sí.
    expect(tocaCopia(programada - 22 * 3600, programada + 3 * 3600, programada)).toBe(true);
  });
});

describe("copias programadas en una carpeta", () => {
  it("crea la copia, pasa la integridad y deja solo las N más recientes (reloj simulado)", () => {
    const db = basePrueba();
    const dir = carpetaTemporal();
    const inicio = t("2026-12-01T02:30:00Z"); // 03:30 en Madrid
    let ahora_ms = inicio * 1000;
    const resultados: string[] = [];
    // Cinco días, una vuelta cada hora: una copia al día, a las 03:30.
    for (let h = 0; h < 5 * 24; h++) {
      const r = vueltaCopias({ config: config(dir, 3), instancia: "a", db, zona: ZONA, ahora: () => ahora_ms });
      if (r === "copiada") {
        resultados.push(r);
        // La hora del archivo es la del reloj simulado, no la real.
        const ultimo = readdirSync(dir).sort().at(-1)!;
        utimesSync(path.join(dir, ultimo), ahora_ms / 1000, ahora_ms / 1000);
      }
      ahora_ms += 3_600_000;
    }
    expect(resultados).toHaveLength(5);
    expect(readdirSync(dir).sort()).toEqual([
      "setops-copia-2026-12-03-0330.db",
      "setops-copia-2026-12-04-0330.db",
      "setops-copia-2026-12-05-0330.db",
    ]);
    // La copia se abre y tiene los datos.
    const copia = new DatabaseSync(path.join(dir, "setops-copia-2026-12-05-0330.db"), { readOnly: true });
    expect((copia.prepare("SELECT nombre FROM estaciones").get() as { nombre: string }).nombre).toBe("Caja 1");
    expect(copia.prepare("PRAGMA integrity_check").get()).toEqual({ integrity_check: "ok" });
    copia.close();
    // Cada copia queda en la actividad (tabla sucesos_web), con la hora del reloj simulado.
    const sucesos = db.prepare("SELECT ts, tipo, mensaje FROM sucesos_web ORDER BY id").all() as { ts: number; tipo: string; mensaje: string }[];
    expect(sucesos.map((x) => x.tipo)).toEqual(["copia", "copia", "copia", "copia", "copia"]);
    expect(sucesos[0].ts).toBe(t("2026-12-01T02:30:00Z"));
    expect(sucesos[4].mensaje).toBe("Copia de seguridad programada hecha: setops-copia-2026-12-05-0330.db (borrada la más antigua)");
    db.close();
  });

  it("no borra archivos ajenos al patrón de nombre", () => {
    const db = basePrueba();
    const dir = carpetaTemporal();
    const ajenos = [
      "notas.txt",
      "setops-copia-2026-12-01-0330.db.bak",
      "setops-copia-2026-12-01.db",
      "otra-copia-2026-01-01-0000.db",
      "setops.db",
    ];
    for (const n of ajenos) writeFileSync(path.join(dir, n), "no tocar");
    mkdirSync(path.join(dir, "setops-copia-2020-01-01-0000.db.d"));
    for (const [i, dia] of ["01", "02", "03"].entries()) {
      hacerCopiaProgramada(config(dir, 1), { db, zona: ZONA, ahora_s: t(`2026-12-${dia}T02:30:00Z`) + i });
    }
    expect(readdirSync(dir).sort()).toEqual(
      [...ajenos, "setops-copia-2020-01-01-0000.db.d", "setops-copia-2026-12-03-0330.db"].sort(),
    );
    db.close();
  });

  it("un fallo queda en el estado, se registra y no deja el temporal", () => {
    const db = basePrueba();
    const dir = carpetaTemporal();
    // Un archivo donde debería ir la carpeta: no se puede crear.
    const destino = path.join(dir, "no-es-carpeta");
    writeFileSync(destino, "x");
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    const r = vueltaCopias({ config: config(destino), instancia: "a", db, zona: ZONA, ahora: () => Date.now() });
    expect(r).toBe("fallo");
    expect(error).toHaveBeenCalled();
    const estado = estadoCopias({ SETOPS_COPIAS_DIR: destino });
    expect(estado).toMatchObject({ configuradas: true, ok: false, ultima: null });
    expect(estado.error).toBeTruthy();
    expect(readdirSync(dir)).toEqual(["no-es-carpeta"]);
    // El fallo queda en la actividad una vez, no una por cada reintento de cada minuto.
    vueltaCopias({ config: config(destino), instancia: "a", db, zona: ZONA, ahora: () => Date.now() + 60_000 });
    expect(db.prepare("SELECT tipo, gravedad FROM sucesos_web").all()).toEqual([{ tipo: "copia_fallida", gravedad: "grave" }]);
    db.close();
  });

  it("solo copia el proceso que tiene el cerrojo", () => {
    const db = basePrueba();
    const dir = carpetaTemporal();
    const ahora = Date.now();
    expect(tomarLiderazgo(db, "copias", "otro", ahora, 600_000)).toBe(true);
    expect(vueltaCopias({ config: config(dir), instancia: "este", db, zona: ZONA, ahora: () => ahora })).toBe("sin-cerrojo");
    expect(readdirSync(dir)).toEqual([]);
    db.close();
  });

  it("el estado dice cuándo fue la última copia", () => {
    const db = basePrueba();
    const dir = carpetaTemporal();
    expect(estadoCopias({ SETOPS_COPIAS_DIR: dir })).toMatchObject({ configuradas: true, ultima: null, ok: null });
    hacerCopiaProgramada(config(dir), { db, zona: ZONA });
    const estado = estadoCopias({ SETOPS_COPIAS_DIR: dir });
    expect(estado.ok).toBe(true);
    expect(Math.abs(estado.ultima! - Date.now() / 1000)).toBeLessThan(60);
    db.close();
  });
});

describe("sin SETOPS_COPIAS_DIR", () => {
  it("no crea ningún archivo ni temporizador", () => {
    const intervalo = vi.spyOn(globalThis, "setInterval");
    const temporizador = vi.spyOn(globalThis, "setTimeout");
    expect(iniciarCopiasProgramadas({})).toBe(false);
    expect(copiasProgramadasActivas()).toBe(false);
    expect(intervalo).not.toHaveBeenCalled();
    expect(temporizador).not.toHaveBeenCalled();
    expect(estadoCopias({})).toEqual({ configuradas: false, dir: null, ultima: null, ok: null, error: null });
  });

  it("con ella arranca el planificador", () => {
    const dir = carpetaTemporal();
    vi.spyOn(console, "log").mockImplementation(() => {});
    const temporizador = vi.spyOn(globalThis, "setTimeout").mockImplementation((() => ({ unref() {} })) as never);
    expect(iniciarCopiasProgramadas({ SETOPS_COPIAS_DIR: dir })).toBe(true);
    expect(copiasProgramadasActivas()).toBe(true);
    expect(temporizador).toHaveBeenCalled();
  });
});
