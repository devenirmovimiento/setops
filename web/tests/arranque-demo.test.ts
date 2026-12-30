// Arranque (src/instrumentation.ts) con y sin modo demo: qué se pone en marcha. En demo se
// siembra antes de abrir la base y siguen el recolector, el planificador y el mantenimiento
// del histórico (escriben solo a las estaciones simuladas y mantienen vivos los datos); no
// arrancan las copias, el actualizador de firmware, el informe, el resumen de tareas, la
// comprobación de versiones ni el mDNS. Sin demo arranca todo, como siempre.

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const llamadas = vi.hoisted(() => [] as string[]);

/** Sustituye las funciones `iniciar*` de un módulo por un apunte en `llamadas`. */
function apuntar<T extends Record<string, unknown>>(real: T): T {
  return Object.fromEntries(
    Object.entries(real).map(([k, v]) => [k, k.startsWith("iniciar") && typeof v === "function" ? () => void llamadas.push(k) : v]),
  ) as T;
}

vi.mock("@/lib/demo-arranque", () => ({ prepararDemo: async () => void llamadas.push("prepararDemo") }));
vi.mock("@/lib/db", async (original) => ({
  ...(await original<typeof import("@/lib/db")>()),
  db: () => void llamadas.push("db"),
}));
vi.mock("@/lib/disco", async (o) => apuntar(await o<typeof import("@/lib/disco")>()));
vi.mock("@/lib/recolector", async (o) => apuntar(await o<typeof import("@/lib/recolector")>()));
vi.mock("@/lib/programaciones", async (o) => apuntar(await o<typeof import("@/lib/programaciones")>()));
vi.mock("@/lib/mantenimiento-historico", async (o) => apuntar(await o<typeof import("@/lib/mantenimiento-historico")>()));
vi.mock("@/lib/informes", async (o) => apuntar(await o<typeof import("@/lib/informes")>()));
vi.mock("@/lib/resumen-tareas", async (o) => apuntar(await o<typeof import("@/lib/resumen-tareas")>()));
vi.mock("@/lib/copias-programadas", async (o) => apuntar(await o<typeof import("@/lib/copias-programadas")>()));
vi.mock("@/lib/firmware-disponible", async (o) => apuntar(await o<typeof import("@/lib/firmware-disponible")>()));
vi.mock("@/lib/version-disponible", async (o) => apuntar(await o<typeof import("@/lib/version-disponible")>()));
vi.mock("@/lib/descubrimiento", async (o) => apuntar(await o<typeof import("@/lib/descubrimiento")>()));

const entorno = { ...process.env };

beforeEach(() => {
  llamadas.length = 0;
  process.env.NEXT_RUNTIME = "nodejs";
  delete process.env.NEXT_PHASE;
});

afterEach(() => {
  process.env = { ...entorno };
});

const SIEMPRE = ["iniciarRecolector", "iniciarPlanificador", "iniciarMantenimientoHistorico"];
const FUERA_DE_LA_DEMO = [
  "iniciarDisco",
  "iniciarInformeSemanal",
  "iniciarResumenTareas",
  "iniciarCopiasProgramadas",
  "iniciarActualizador",
  "iniciarBusquedaVersiones",
  "iniciarDescubrimientoContinuo",
];

describe("arranque", () => {
  it("sin demo arranca todo, como siempre, y no siembra nada", async () => {
    delete process.env.SETOPS_DEMO;
    const { register } = await import("@/instrumentation");
    await register();
    expect(llamadas).not.toContain("prepararDemo");
    expect(llamadas[0]).toBe("db");
    for (const f of [...SIEMPRE, ...FUERA_DE_LA_DEMO]) expect(llamadas, f).toContain(f);
  });

  it("en demo siembra antes de abrir la base y solo arranca lo que mantiene vivos los datos", async () => {
    process.env.SETOPS_DEMO = "si";
    const { register } = await import("@/instrumentation");
    await register();
    expect(llamadas.slice(0, 2)).toEqual(["prepararDemo", "db"]);
    for (const f of SIEMPRE) expect(llamadas, f).toContain(f);
    for (const f of FUERA_DE_LA_DEMO) expect(llamadas, f).not.toContain(f);
  });

  it("al compilar no siembra aunque esté puesta la variable", async () => {
    process.env.SETOPS_DEMO = "si";
    process.env.NEXT_PHASE = "phase-production-build";
    const { register } = await import("@/instrumentation");
    await register();
    expect(llamadas[0]).toBe("db");
    expect(llamadas).not.toContain("prepararDemo");
    expect(llamadas).not.toContain("iniciarRecolector");
  });
});
