// Cuántas consultas SQL cuesta pintar las páginas que se refrescan solas con muchas cajas
// (docs/interfaz/muchas-cajas.md): no puede depender de cuántas cajas ni cuántos cultivos haya.
// Se pinta el escenario «muchas cajas» entero y con un tercio de sus cajas, y se comparan las
// cuentas. Si esto falla, alguna consulta nueva va dentro de un bucle por caja o por cultivo:
// hay que leerla para todas a la vez (`json_each`), como sus vecinas.

import { DatabaseSync, StatementSync } from "node:sqlite";
import { renderToStaticMarkup } from "react-dom/server";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

const compartida = vi.hoisted(() => ({
  db: null as unknown as DatabaseSync,
  url: "/",
  /** El estado de cada caja, por nombre; las que no están no responden. */
  estados: new Map<string, unknown>(),
  nombres: new Map<number, string>(),
  cacheadas: [] as Map<string, unknown>[],
}));
// `cache()` de React solo guarda en el servidor de Next: aquí, una vez por «petición» (se vacía al pintar).
vi.mock("react", async (original) => ({
  ...(await original<typeof import("react")>()),
  cache: <A extends unknown[], R>(f: (...a: A) => R) => {
    const m = new Map<string, unknown>();
    compartida.cacheadas.push(m);
    return (...a: A): R => {
      const clave = JSON.stringify(a);
      if (!m.has(clave)) m.set(clave, f(...a));
      return m.get(clave) as R;
    };
  },
}));
vi.mock("@/lib/db", async (original) => ({
  ...(await original<typeof import("@/lib/db")>()),
  db: () => compartida.db,
}));
vi.mock("next/headers", () => ({
  cookies: async () => ({ get: () => undefined, has: () => false, getAll: () => [] }),
  headers: async () => new Headers({ "x-setops-url": compartida.url }),
}));
vi.mock("next/navigation", async (original) => ({
  ...(await original<typeof import("next/navigation")>()),
  usePathname: () => "/",
  useSearchParams: () => new URLSearchParams(),
  useRouter: () => ({ refresh: () => {}, push: () => {}, replace: () => {} }),
}));
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));
vi.mock("next/font/local", () => ({ default: () => ({ variable: "" }) }));
// Lo que el recolector tendría en memoria: aquí se cuenta la página, no el sondeo.
vi.mock("@/lib/recolector", async (original) => {
  const real = await original<typeof import("@/lib/recolector")>();
  const vivo = (e: { id: number; nombre: string }) => {
    const estado = (compartida.estados.get(e.nombre) ?? null) as import("@/lib/recolector").EstadoVivo["estado"];
    const ahora = Date.now();
    return {
      estacionId: e.id,
      estado,
      consignas: null,
      ultimaRespuesta: estado ? ahora : null,
      consignasLeidas: null,
      ultimoIntento: ahora,
      error: estado ? null : "sin respuesta",
      avisoGrave: null,
    };
  };
  return {
    ...real,
    recolector: () => ({
      vivo: (id: number) => (compartida.nombres.has(id) ? vivo({ id, nombre: compartida.nombres.get(id)! }) : undefined),
      instantanea: async (e: import("@/lib/estaciones").Estacion) => {
        const v = vivo(e);
        return { vivo: v, conexion: real.conexionDe(v), avisos: real.avisosDe(v, Date.now(), e), ahora: Date.now() };
      },
    }),
  };
});

import { abrirBaseDeDatos } from "@/lib/db";
import { eliminarEstacion, listarEstaciones } from "@/lib/estaciones";
import { sembrarMuchasCajas } from "../scripts/sembrar-muchas-cajas";
import { EstacionSimulada } from "../simulador/estacion-simulada";
import { CAJAS_MUCHAS_CAJAS, opcionesSimuladorMuchasCajas, ponerEnEstado } from "../simulador/muchas-cajas";

let consultas: string[] = [];
const originales = new Map<string, unknown>();
let completa: DatabaseSync;
let reducida: DatabaseSync;

beforeAll(() => {
  for (const metodo of ["get", "all", "run", "iterate"] as const) {
    const original = StatementSync.prototype[metodo] as (...a: unknown[]) => unknown;
    originales.set(metodo, original);
    StatementSync.prototype[metodo] = function (this: StatementSync, ...a: unknown[]) {
      consultas.push(this.sourceSQL.replace(/\s+/g, " ").trim());
      return original.apply(this, a);
    } as never;
  }
  for (const caja of CAJAS_MUCHAS_CAJAS) {
    if (caja.estado === "caida") continue;
    const sim = new EstacionSimulada(opcionesSimuladorMuchasCajas(caja));
    ponerEnEstado(sim, caja);
    compartida.estados.set(caja.nombre, sim.estado());
  }
  completa = abrirBaseDeDatos(":memory:");
  sembrarMuchasCajas(completa, { horas: 2 });
  // Una de cada tres: quedan 10, con de todo (y siguen siendo más de ocho: la misma vista compacta).
  reducida = abrirBaseDeDatos(":memory:");
  sembrarMuchasCajas(reducida, { horas: 2 });
  compartida.nombres = new Map(listarEstaciones(completa).map((e) => [e.id, e.nombre]));
  listarEstaciones(reducida).forEach((e, i) => {
    if (i % 3 !== 0) eliminarEstacion(e.id, reducida);
  });
}, 120_000);
afterAll(() => {
  for (const [metodo, original] of originales) (StatementSync.prototype as unknown as Record<string, unknown>)[metodo] = original;
  completa.close();
  reducida.close();
});
// Cada pasada, con las cachés del proceso vacías: es la más cara.
beforeEach(() => vi.resetModules());

type Pagina = (o: { searchParams: Promise<Record<string, string>> }) => Promise<React.ReactElement>;
const PAGINAS: Record<string, () => Promise<{ default: Pagina }>> = {
  "/": () => import("@/app/page") as never,
  "/estaciones": () => import("@/app/estaciones/page") as never,
  "/pared": () => import("@/app/pared/page") as never,
  "/cultivos": () => import("@/app/cultivos/page") as never,
};

/** Las consultas de pintar una página con esa base: con las cachés como estén. */
async function pintar(db: DatabaseSync, ruta: string, parametros: Record<string, string> = {}): Promise<{ html: string; consultas: string[] }> {
  compartida.db = db;
  compartida.url = `${ruta}?${new URLSearchParams(parametros)}`;
  const { default: P } = await PAGINAS[ruta]();
  for (const m of compartida.cacheadas) m.clear();
  consultas = [];
  const html = renderToStaticMarkup(await P({ searchParams: Promise.resolve(parametros) }));
  return { html, consultas };
}

function contar(sqls: string[]): Map<string, number> {
  const cuenta = new Map<string, number>();
  for (const s of sqls) cuenta.set(s, (cuenta.get(s) ?? 0) + 1);
  return cuenta;
}

/**
 * Las consultas que se hacen más veces con 30 cajas que con 10. Dos veces la misma vale siempre:
 * dos bloques de la página pueden leer lo mismo, y con pocas cajas uno no tener nada que leer.
 */
function crecen(con30: string[], con10: string[]): string[] {
  const antes = contar(con10);
  return [...contar(con30)]
    .filter(([s, n]) => n > Math.max(2, antes.get(s) ?? 0))
    .map(([s, n]) => `${n} con 30 cajas, ${antes.get(s) ?? 0} con 10: ${s.slice(0, 160)}`);
}

describe("las consultas no crecen con las cajas", () => {
  it.each([
    ["/", { densidad: "compacta" }, 45],
    ["/", { densidad: "tarjetas" }, 45],
    ["/estaciones", { forma: "tabla" }, 15],
    ["/estaciones", { forma: "tarjetas" }, 15],
    ["/pared", {}, 15],
    ["/cultivos", {}, 20],
  ] as [string, Record<string, string>, number][])("%s %o", { timeout: 60_000 }, async (ruta, parametros, tope) => {
    const con30 = await pintar(completa, ruta, parametros);
    expect(con30.html).toContain("fruct-b-01");
    const otraVez = await pintar(completa, ruta, parametros);
    vi.resetModules();
    const con10 = await pintar(reducida, ruta, parametros);
    expect(crecen(con30.consultas, con10.consultas)).toEqual([]);
    expect(con30.consultas.length).toBeLessThanOrEqual(tope);
    // Con las cachés calientes, que es como se refresca, no cuesta más.
    expect(otraVez.consultas.length).toBeLessThanOrEqual(con30.consultas.length);
  });

  it("el marco de todas las páginas (la barra y la cabecera)", { timeout: 60_000 }, async () => {
    const marco = async (db: DatabaseSync) => {
      compartida.db = db;
      const { default: Marco } = await import("@/app/layout");
      consultas = [];
      await Marco({ children: null, detalle: null } as never);
      return consultas;
    };
    const con30 = await marco(completa);
    vi.resetModules();
    const con10 = await marco(reducida);
    expect(crecen(con30, con10)).toEqual([]);
  });
});

describe("las consultas del inicio usan los índices", () => {
  /** Las tablas que crecen sin parar: recorrerlas enteras en cada refresco no vale. */
  const GRANDES = ["lecturas", "lecturas_hora", "eventos", "anotaciones", "actividad_salidas", "actividad_salidas_hora"];

  it("ninguna recorre entera una tabla que crece con el tiempo", { timeout: 60_000 }, async () => {
    const { consultas: sqls } = await pintar(completa, "/", { densidad: "tarjetas" });
    const { consultas: compactas } = await pintar(completa, "/", { densidad: "compacta" });
    const recorridos: string[] = [];
    for (const sql of new Set([...sqls, ...compactas])) {
      if (!/^(SELECT|WITH)/i.test(sql)) continue;
      const plan = completa.prepare(`EXPLAIN QUERY PLAN ${sql}`).all() as { detail: string }[];
      for (const { detail } of plan) {
        const tabla = /^SCAN (\w+)(?! USING)/.exec(detail)?.[1];
        const real = tabla && !GRANDES.includes(tabla) ? new RegExp(`\\b(\\w+) (?:AS )?${tabla}\\b`).exec(sql)?.[1] : tabla;
        if (real && GRANDES.includes(real)) recorridos.push(`${detail} ← ${sql.slice(0, 200)}`);
      }
    }
    expect(recorridos).toEqual([]);
  });

  it("la migración 54 trae los que faltaban, y se usan", () => {
    const plan = (sql: string) => (completa.prepare(`EXPLAIN QUERY PLAN ${sql}`).all() as { detail: string }[]).map((p) => p.detail).join("\n");
    expect(plan("SELECT MAX(ts) FROM eventos WHERE estacion_id = 1 AND tipo = 'calibracion_co2'")).toContain("eventos_calibracion");
    expect(plan("SELECT COUNT(*) FROM anotaciones WHERE cultivo_id = 1 AND tipo = 'cosecha' AND borrada_en IS NULL")).toContain("anotaciones_cosecha");
    expect(plan("SELECT * FROM cultivos WHERE estacion_id = 1 AND fin IS NULL")).toContain("cultivos_abiertos");
  });
});
