// Lo que la web enseña y reclama de una caja que declara no llevar algo (firmware 0.31.0,
// src/lib/piezas-caja.ts): las vistas, las alertas, el mantenimiento, las entidades de Home
// Assistant y el configurador de cableado. La declaración en sí, en piezas-ausentes.test.ts.

import type { DatabaseSync } from "node:sqlite";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { EstadoEstacion } from "@/lib/api-estacion/tipos";

const compartida = vi.hoisted(() => ({ db: null as DatabaseSync | null, estados: new Map<number, EstadoEstacion>() }));
vi.mock("@/lib/db", async (original) => ({
  ...(await original<typeof import("@/lib/db")>()),
  db: () => compartida.db!,
}));
vi.mock("next/headers", () => ({ cookies: async () => ({ get: () => undefined }), headers: async () => new Headers() }));
vi.mock("next/navigation", async (original) => ({
  ...(await original<typeof import("next/navigation")>()),
  usePathname: () => "/",
  useSearchParams: () => new URLSearchParams(),
  useRouter: () => ({ refresh: () => {}, push: () => {}, replace: () => {} }),
}));
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));
vi.mock("@/lib/recolector", async (original) => {
  const { CONSIGNAS_DE_FABRICA } = await import("@/lib/api-estacion/consignas");
  const vivo = (id: number) => ({
    estacionId: id,
    estado: compartida.estados.get(id) ?? null,
    consignas: structuredClone(CONSIGNAS_DE_FABRICA),
    ultimaRespuesta: Date.now(),
    consignasLeidas: Date.now(),
    ultimoIntento: Date.now(),
    error: null,
  });
  return {
    ...(await original<typeof import("@/lib/recolector")>()),
    recolector: () => ({
      vivo,
      instantanea: async (e: { id: number }) => ({ vivo: vivo(e.id), conexion: "conectada", avisos: [], ahora: Date.now() }),
    }),
  };
});

import { PanelEstacion } from "@/app/estaciones/[id]/panel";
import Graficas from "@/app/graficas/page";
import Pared from "@/app/pared/page";
import { MotorAlertas, alertasActivas } from "@/lib/alertas";
import { CONSIGNAS_DE_FABRICA } from "@/lib/api-estacion/consignas";
import { configuracionDeEstacion, leerConfigurador, parametrosDe } from "@/lib/cableado/configurador";
import { esquemaDe } from "@/lib/cableado/datos";
import { materialesDe } from "@/lib/cableado/materiales";
import { pasosDe } from "@/lib/cableado/pasos";
import { esquemaSvgDe } from "@/lib/cableado/svg";
import { conCo2, estacionConCo2 } from "@/lib/co2-historico";
import { abrirBaseDeDatos } from "@/lib/db";
import { guardarEstacion } from "@/lib/estaciones";
import { entidadesDeEstacion } from "@/lib/home-assistant";
import { configuracionDePlaca } from "@/lib/esquema-placa";
import { equiposDeEstaciones } from "@/lib/integraciones";
import { estadoMantenimiento } from "@/lib/mantenimiento";
import { filasSensores } from "@/lib/placas";
import { avisosDe } from "@/lib/recolector";
import { EstacionSimulada, type OpcionesSimulador } from "../simulador/estacion-simulada";

let db: DatabaseSync;
beforeEach(() => {
  db = abrirBaseDeDatos(":memory:");
  compartida.db = db;
  compartida.estados.clear();
});
afterEach(() => {
  db.close();
  compartida.db = null;
});

const PROPAGADOR = { sinAtomizadores: true, sinVentilador: true, sinScd40: true } as const;

function caja(opciones: Partial<OpcionesSimulador> = {}) {
  const sim = new EstacionSimulada({ nombre: "caja1", aleatorio: () => 0.5, ...opciones });
  sim.paso(10);
  const { estacion } = guardarEstacion(sim.info(), "10.0.0.9", "manual", db);
  const estado = structuredClone(sim.estado()) as EstadoEstacion;
  compartida.estados.set(estacion.id, estado);
  return { sim, estacion, estado };
}

const panel = async (id: number, pagina: "ahora" | "configuracion" = "ahora") =>
  renderToStaticMarkup(
    await PanelEstacion({ params: Promise.resolve({ id: String(id) }), searchParams: Promise.resolve({}), pagina }),
  );
const pared = async () => renderToStaticMarkup(await Pared({ searchParams: Promise.resolve({}) }));

describe("las vistas de una caja sin SCD40, atomizadores ni ventilador", () => {
  it("la pared y «Ahora» no enseñan CO₂ ni esas salidas; con todo, sí", async () => {
    const { estacion } = caja(PROPAGADOR);
    for (const html of [await pared(), await panel(estacion.id)]) {
      expect(html).toContain('data-medida="humedad"');
      expect(html).not.toContain('data-medida="co2"');
      expect(html).not.toMatch(/Atomizador [AB]/);
      expect(html).not.toContain("Renovación del aire");
    }
  });

  it("el contraste: una caja completa enseña las tres medidas y sus salidas", async () => {
    const { estacion } = caja();
    for (const html of [await pared(), await panel(estacion.id)]) {
      expect(html).toContain('data-medida="co2"');
      expect(html).toMatch(/Atomizador A/);
    }
  });

  it("las consignas dicen cuáles no actúan en esa caja, y en una completa no dicen nada", async () => {
    const { estacion } = caja(PROPAGADOR);
    const html = await panel(estacion.id, "configuracion");
    expect(html).toContain("data-consignas-sin-efecto");
    expect(html).toContain("la de CO₂ (no lleva su sensor)");
    compartida.estados.set(estacion.id, structuredClone(new EstacionSimulada({ nombre: "caja1" }).estado()) as EstadoEstacion);
    expect(await panel(estacion.id, "configuracion")).not.toContain("la de CO₂ (no lleva su sensor)");
  });

  it("el histórico calla el CO₂ solo si no hay datos de cuando lo llevaba", () => {
    const { estacion } = caja(PROPAGADOR);
    expect(estacionConCo2(estacion.id, false)).toBe(false);
    expect(estacionConCo2(estacion.id, true)).toBe(true);
    expect(conCo2({ estacion_id: estacion.id, co2: { minutos: 0 } })).toBe(false);
    expect(conCo2({ estacion_id: estacion.id, co2: { minutos: 5 } })).toBe(true);
    expect(conCo2()).toBe(true);
  });
});

describe("en «Gráficas», una caja sin el sensor de una magnitud no sale en la suya", () => {
  const graficas = async (m: string) => renderToStaticMarkup(await Graficas({ searchParams: Promise.resolve({ m, modo: "separadas" }) }));

  it("el sustrato: solo la caja con sonda; sin ninguna, lo dice en vez de una gráfica vacía", async () => {
    const con = caja({ sondaSustrato: true }).estacion;
    const sim = new EstacionSimulada({ nombre: "caja2" });
    const sin = guardarEstacion(sim.info(), "10.0.0.10", "manual", db).estacion;
    compartida.estados.set(sin.id, structuredClone(sim.estado()) as EstadoEstacion);
    expect(sin.id).not.toBe(con.id);
    const html = await graficas("sustrato");
    expect(html).toContain(`id="resumen-sustrato-${con.id}"`);
    expect(html).not.toContain(`id="resumen-sustrato-${sin.id}"`);
    expect(html).not.toContain("data-sin-sensor");
    compartida.estados.set(con.id, structuredClone(sim.estado()) as EstadoEstacion);
    const vacia = await graficas("sustrato");
    expect(vacia).toContain("no lleva sonda del sustrato");
    expect(vacia).not.toContain("resumen-sustrato");
  });
});

describe("no reclama lo que la caja no lleva", () => {
  const MIN = 60_000;
  /** El motor con la caja conectada durante una hora, con el mismo estado. */
  function unaHora(motor: MotorAlertas, estacion: { id: number; nombre: string }, estado: EstadoEstacion, desde: number) {
    for (let t = desde; t <= desde + 60 * MIN; t += MIN) {
      motor.evaluar(
        [
          {
            estacion,
            vivo: { estacionId: estacion.id, estado, consignas: structuredClone(CONSIGNAS_DE_FABRICA), ultimaRespuesta: t, consignasLeidas: t, ultimoIntento: t, error: null },
            conexion: "conectada",
          },
        ],
        t,
      );
    }
  }
  const reglas = (id: number) => alertasActivas(id, db).map((a) => a.regla);

  it("sin SCD40 no hay aviso de sensor ni alerta de CO₂, y la que hubiera se resuelve", () => {
    const { estacion, estado } = caja();
    const ahora = Date.UTC(2026, 11, 7, 12);
    const motor = new MotorAlertas({ db, ahora: () => ahora, env: {} });
    const alto: EstadoEstacion = { ...estado, uptime_s: 86_400, control: { ...estado.control, co2_ppm: 5000 } };
    unaHora(motor, estacion, alto, ahora);
    expect(reglas(estacion.id)).toContain("co2");

    const sin = structuredClone(new EstacionSimulada({ nombre: "caja1", sinScd40: true }).estado()) as EstadoEstacion;
    unaHora(motor, estacion, { ...sin, uptime_s: 90_000 }, ahora + 61 * MIN);
    expect(reglas(estacion.id).filter((r) => r.startsWith("co2") || r === "fallo_sensor")).toEqual([]);
  });

  it("los avisos del recolector no dan por perdida la lectura de un SCD40 que no está", () => {
    const { estado } = caja({ sinScd40: true });
    expect(estado.sensores.scd40).toMatchObject({ instalado: false, ok: false });
    expect(estado.fallos.filter((f) => f.sensor === "scd40")).toEqual([]);
    const vivo = { estacionId: 1, estado, consignas: null, ultimaRespuesta: Date.now(), consignasLeidas: null, ultimoIntento: Date.now(), error: null };
    expect(JSON.stringify(avisosDe(vivo))).not.toContain("SCD40");
  });

  it("el mantenimiento solo pide lo de las piezas que hay", () => {
    const { estacion } = caja(PROPAGADOR);
    expect(estadoMantenimiento(estacion.id, { db }).map((e) => e.tipo)).toEqual(["contraste_humedad", "limpieza"]);
  });

  it("Home Assistant no recibe la entidad del CO₂ ni las de esas salidas", () => {
    const { estacion, estado } = caja(PROPAGADOR);
    const vivo = { estacionId: estacion.id, estado, consignas: null, ultimaRespuesta: 1, consignasLeidas: null, ultimoIntento: 1, error: null };
    const [equipo] = equiposDeEstaciones({ vivo: () => vivo }, db);
    expect(equipo).toMatchObject({ co2: false, actuadores: ["calentador"] });
    const ids = entidadesDeEstacion(equipo).map((e) => e.unique_id).join(" ");
    expect(ids).toContain("humedad");
    expect(ids).not.toMatch(/co2|atomizador|ventilador/);
  });
});

describe("configurador de cableado con piezas ausentes", () => {
  // Como lo manda el formulario (e=2) sin marcar atomizador B, calentador ni SCD40.
  const enviado = leerConfigurador({ e: "2", n: "4", x0: "1", x2: "1" });

  it("una casilla sin marcar es una pieza que no está; un enlace antiguo (e=1) las da por montadas", () => {
    const c = enviado.configuracion;
    expect(c.salidas.map((s) => [s.id, s.instalada])).toEqual([
      ["atomizador_a", true],
      ["atomizador_b", false],
      ["ventilador", true],
      ["calentador", false],
    ]);
    expect(c.scd40).toBe(false);
    expect(enviado.avisos.join(" ")).toContain("firmware 0.31.0");
    expect(enviado.avisos.join(" ")).toContain("sin atomizador B");

    const antiguo = leerConfigurador({ e: "1", n: "4" }).configuracion;
    expect(antiguo.salidas.filter((s) => !s.instalada).map((s) => s.id)).toEqual(["calentador"]);
    expect(antiguo.scd40).toBeUndefined();
  });

  it("el enlace para compartir conserva lo que falta", () => {
    const q = Object.fromEntries(parametrosDe(enviado.configuracion));
    expect(leerConfigurador(q).configuracion).toEqual(enviado.configuracion);
  });

  it("el esquema, los materiales y los pasos salen sin esas piezas", () => {
    const c = enviado.configuracion;
    const ids = esquemaDe(c).componentes.map((k) => k.id);
    expect(ids).toContain("sht45");
    expect(ids).not.toContain("scd40");
    expect(ids.join(" ")).not.toContain("atomizador_b");
    expect(esquemaSvgDe(esquemaDe(c), { id: "prueba", titulo: "", rotulo: "", descripcion: "" })).not.toContain("SCD40");
    expect(JSON.stringify(materialesDe(c))).not.toContain("SCD40");
    const pasos = pasosDe(c);
    expect(pasos.find((p) => p.id === "sensores")!.titulo).toBe("Sensor SHT45 (bus I²C)");
    expect(JSON.stringify(pasos)).toContain("La caja lleva sensor de CO₂ (SCD40)");
  });

  it("el pin de la que no está sirve para otra salida", () => {
    const con = (x1: Record<string, string>) =>
      leerConfigurador({ e: "2", n: "5", x0: "1", x2: "1", x3: "1", co: "1", f4: "luz", p4: "26", ...x1 }).errores;
    expect(con({})).toEqual([]);
    expect(con({ x1: "1" }).length).toBeGreaterThan(0);
  });

  it("el esquema de la estación no dibuja el SCD40 que declara no llevar", () => {
    const { estado } = caja(PROPAGADOR);
    const datos = (e: EstadoEstacion) =>
      ({ placa: { ficha: null }, vivo: { estado: e }, sensores: filasSensores(null, { estado: e, ultimaRespuesta: 1 }, true), salidas: [] }) as unknown as Parameters<typeof configuracionDePlaca>[0];
    const ids = (e: EstadoEstacion) => esquemaDe(configuracionDePlaca(datos(e))!.configuracion).componentes.map((k) => k.id);
    expect(ids(estado)).not.toContain("scd40");
    expect(ids(new EstacionSimulada({ nombre: "caja2" }).estado() as EstadoEstacion)).toContain("scd40");
  });

  it("el armado de una estación sigue a su composición", () => {
    const sim = new EstacionSimulada({ nombre: "caja1", ...PROPAGADOR });
    const r = configuracionDeEstacion({ composicion: sim.composicion() } as unknown as Parameters<typeof configuracionDeEstacion>[0]);
    const c = r?.configuracion;
    expect(c?.scd40).toBe(false);
    expect(c?.salidas.filter((s) => s.instalada).map((s) => s.id)).toEqual(["calentador"]);
  });
});
