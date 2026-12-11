import { afterEach, describe, expect, it, vi } from "vitest";
import { etiquetaX, marcasX } from "@/lib/grafica";
import { instanteLocal, partesLocales, resolverZona, zonaDelProceso, zonaHoraria } from "@/lib/zona-horaria";

const MADRID = "Europe/Madrid";
const BAIRES = "America/Argentina/Buenos_Aires";
const s = (iso: string) => Date.parse(iso) / 1000;

function compruebaMarcas24h(fin: number, zona: string) {
  const marcas = marcasX(fin - 86_400, fin, zona);
  expect(marcas.length).toBeGreaterThanOrEqual(5);
  for (const t of marcas) {
    const p = partesLocales(t, zona);
    expect([p.hora % 4, p.minuto, p.segundo]).toEqual([0, 0, 0]);
    expect(t).toBeGreaterThanOrEqual(fin - 86_400);
    expect(t).toBeLessThanOrEqual(fin);
  }
  return marcas;
}

function compruebaMarcas7d(fin: number, zona: string) {
  const marcas = marcasX(fin - 7 * 86_400, fin, zona);
  expect(marcas).toHaveLength(7);
  for (const t of marcas) {
    const p = partesLocales(t, zona);
    expect([p.hora, p.minuto, p.segundo]).toEqual([0, 0, 0]);
  }
  // Días consecutivos, sin repetir ni saltarse ninguno.
  const dias = marcas.map((t) => partesLocales(t, zona).dia);
  expect(new Set(dias).size).toBe(7);
  return marcas;
}

describe("marcas del eje X en una zona explícita", () => {
  it("Madrid, día normal: cada 4 h locales y medianoche local", () => {
    const fin = s("2026-12-03T10:17:00Z"); // 11:17 en Madrid
    const marcas = compruebaMarcas24h(fin, MADRID);
    expect(marcas).toHaveLength(6);
    expect(marcas[0]).toBe(s("2026-12-02T11:00:00Z")); // 12:00 locales
    const dias = compruebaMarcas7d(fin, MADRID);
    expect(dias[0]).toBe(s("2026-11-26T23:00:00Z")); // 27 nov 00:00 en Madrid
  });

  it("Buenos Aires: las marcas no son las de UTC ni las de Madrid", () => {
    const fin = s("2026-12-03T10:17:00Z"); // 07:17 en Buenos Aires
    const marcas = compruebaMarcas24h(fin, BAIRES);
    expect(marcas[0]).toBe(s("2026-12-02T11:00:00Z")); // 08:00 locales
    const dias = compruebaMarcas7d(fin, BAIRES);
    expect(dias[0]).toBe(s("2026-11-27T03:00:00Z"));
  });

  it("Madrid, cambio de hora de otoño (25 oct 2026, el día dura 25 h)", () => {
    const fin = s("2026-10-25T22:30:00Z"); // 23:30 del 25 en Madrid (CET)
    const marcas = compruebaMarcas24h(fin, MADRID);
    // Ventana de 00:30 CEST a 23:30 CET: 04, 08, 12, 16 y 20 h, aunque el día dure 25 h.
    expect(marcas.map((t) => partesLocales(t, MADRID).hora)).toEqual([4, 8, 12, 16, 20]);
    expect(marcas[0]).toBe(s("2026-10-25T03:00:00Z")); // 04:00 CET, tras el retraso
    // 7 días que cruzan el cambio: las medianoches antes llevan +2 h y después +1 h.
    const dias = compruebaMarcas7d(s("2026-10-28T12:00:00Z"), MADRID);
    expect(dias).toContain(s("2026-10-24T22:00:00Z")); // 25 oct, CEST
    expect(dias).toContain(s("2026-10-25T23:00:00Z")); // 26 oct, CET
  });

  it("Madrid, cambio de hora de primavera (28 mar 2027, el día dura 23 h)", () => {
    const fin = s("2027-03-28T21:00:00Z"); // 23:00 del 28 en Madrid (CEST)
    const marcas = compruebaMarcas24h(fin, MADRID);
    expect(marcas).toContain(s("2027-03-28T02:00:00Z")); // 04:00 CEST: justo tras el salto
    expect(marcas).toContain(s("2027-03-27T23:00:00Z")); // 00:00 CET
    const dias = compruebaMarcas7d(s("2027-03-31T12:00:00Z"), MADRID);
    expect(dias).toContain(s("2027-03-27T23:00:00Z")); // 28 mar, CET
    expect(dias).toContain(s("2027-03-28T22:00:00Z")); // 29 mar, CEST
  });

  it("30 días: cada 5 medianoches locales", () => {
    const marcas = marcasX(s("2026-11-03T10:00:00Z"), s("2026-12-03T10:00:00Z"), BAIRES);
    expect(marcas).toHaveLength(6);
    for (const t of marcas) expect(partesLocales(t, BAIRES).hora).toBe(0);
  });

  it("instanteLocal: hora inexistente cae justo después del salto", () => {
    expect(instanteLocal(2027, 3, 28, 2, MADRID)).toBe(s("2027-03-28T01:00:00Z")); // 03:00 CEST
    expect(instanteLocal(2026, 12, 32, 0, MADRID)).toBe(s("2026-12-31T23:00:00Z")); // 1 ene
  });

  it("etiquetas en la zona pedida", () => {
    const t = s("2026-12-02T23:30:00Z");
    expect(etiquetaX(t, true, MADRID)).toBe("00:30");
    expect(etiquetaX(t, true, BAIRES)).toBe("20:30");
    expect(etiquetaX(t, false, MADRID)).toMatch(/^3 dic/);
    expect(etiquetaX(t, false, BAIRES)).toMatch(/^2 dic/);
  });
});

describe("zona de los tests", () => {
  it("es Europe/Madrid sea cual sea la de la máquina (vitest.config.ts y aislar-base.ts)", () => {
    expect(zonaDelProceso()).toBe(MADRID);
    expect(process.env.SETOPS_TZ).toBe(MADRID);
    // Medianoche UTC del 1 de enero es la una en Madrid (invierno, UTC+1).
    expect(new Date(Date.UTC(2026, 0, 1)).getHours()).toBe(1);
  });
});

describe("SETOPS_TZ", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  it("acepta un nombre IANA", () => {
    expect(resolverZona("Europe/Madrid")).toBe(MADRID);
    expect(resolverZona(" America/Argentina/Buenos_Aires ")).toBe(BAIRES);
  });

  it("vacía o ausente: la zona del proceso, sin aviso", () => {
    const avisar = vi.fn();
    expect(resolverZona(undefined, avisar)).toBe(zonaDelProceso());
    expect(resolverZona("", avisar)).toBe(zonaDelProceso());
    expect(avisar).not.toHaveBeenCalled();
  });

  it("inválida: no lanza, avisa y usa la zona del proceso", () => {
    const avisar = vi.fn();
    expect(() => resolverZona("Marte/Olympus", avisar)).not.toThrow();
    expect(resolverZona("Marte/Olympus", avisar)).toBe(zonaDelProceso());
    expect(avisar).toHaveBeenCalledWith(expect.stringContaining("Marte/Olympus"));
  });

  it("zonaHoraria() lee la variable, avisa una sola vez y las gráficas funcionan con el resultado", () => {
    const aviso = vi.spyOn(console, "warn").mockImplementation(() => {});
    vi.stubEnv("SETOPS_TZ", "no/es/una/zona");
    let zona = "";
    expect(() => {
      zona = zonaHoraria();
      zonaHoraria();
    }).not.toThrow();
    expect(zona).toBe(zonaDelProceso());
    expect(aviso).toHaveBeenCalledTimes(1);
    const fin = s("2026-12-03T10:00:00Z");
    expect(() => marcasX(fin - 86_400, fin, zona).map((t) => etiquetaX(t, true, zona))).not.toThrow();
    vi.stubEnv("SETOPS_TZ", BAIRES);
    expect(zonaHoraria()).toBe(BAIRES);
  });
});
