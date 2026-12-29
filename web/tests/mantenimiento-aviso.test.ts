// Un mantenimiento vencido cuenta como aviso en las tres pantallas que cuentan cajas: el inicio
// (src/app/panel-inicio.tsx), «Estaciones» en tabla (src/app/estaciones/page.tsx) y la pared en
// mosaico (src/app/pared/page.tsx). Las tres leen el mismo estado (`estadoDeCaja`).

import type { DatabaseSync } from "node:sqlite";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const compartida = vi.hoisted(() => ({
  db: null as DatabaseSync | null,
  estado: null as unknown,
  consignas: null as unknown,
  sinDatos: new Set<number>(),
  avisos: new Map<number, { tipo: string; mensaje: string }[]>(),
}));
vi.mock("@/lib/db", async (original) => ({
  ...(await original<typeof import("@/lib/db")>()),
  db: () => compartida.db!,
}));
vi.mock("next/headers", () => ({
  cookies: async () => ({ get: () => undefined }),
  headers: async () => new Headers({ "x-setops-url": "/" }),
}));
vi.mock("next/navigation", async (original) => ({
  ...(await original<typeof import("next/navigation")>()),
  usePathname: () => "/",
  useRouter: () => ({ refresh: () => {}, push: () => {}, replace: () => {} }),
}));
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));
vi.mock("@/lib/recolector", () => {
  const vivo = (id: number) => ({
    estacionId: id,
    estado: compartida.sinDatos.has(id) ? null : compartida.estado,
    consignas: compartida.consignas,
    ultimaRespuesta: compartida.sinDatos.has(id) ? null : Date.now(),
    consignasLeidas: null,
    ultimoIntento: null,
    error: null,
  });
  return {
    recolector: () => ({
      vivo,
      instantanea: async ({ id }: { id: number }) => ({
        vivo: vivo(id),
        conexion: compartida.sinDatos.has(id) ? "comprobando" : "conectada",
        avisos: compartida.avisos.get(id) ?? [],
        ahora: Date.now(),
      }),
    }),
  };
});

import { abrirBaseDeDatos } from "@/lib/db";
import { CONSIGNAS, ESTADO } from "@/app/referencia/componentes/piezas/estado-estacion";

let db: DatabaseSync;
const ahora = () => Math.floor(Date.now() / 1000);

function estacion(nombre: string): number {
  const n = Number((db.prepare("SELECT COUNT(*) AS n FROM estaciones").get() as { n: number }).n) + 1;
  return Number(
    db.prepare("INSERT INTO estaciones (mac, nombre, direccion, origen) VALUES (?, ?, ?, 'manual')").run(`aa:aa:aa:aa:aa:0${n}`, nombre, `${nombre}.local`).lastInsertRowid,
  );
}

function depositoVencido(id: number): void {
  db.prepare(
    `INSERT INTO alertas (estacion_id, regla, clave, estado, gravedad, titulo, mensaje, desde, activada_en, resuelta_en)
     VALUES (?, 'mantenimiento', 'deposito', 'activa', 'aviso', 'toca rellenar el depósito', 'Hace 9 días.', ?, ?, NULL)`,
  ).run(id, ahora() - 600, ahora() - 600);
}

async function pintar(ruta: "inicio" | "estaciones" | "pared"): Promise<string> {
  const parametros = { inicio: { densidad: "compacta" }, estaciones: { ver: "tabla" }, pared: { densidad: "mosaico" } }[ruta];
  const { default: Pagina } =
    ruta === "inicio" ? await import("@/app/page") : ruta === "estaciones" ? await import("@/app/estaciones/page") : await import("@/app/pared/page");
  return renderToStaticMarkup(await Pagina({ searchParams: Promise.resolve(parametros) }));
}

/** El estado de cada caja, tal como lo marca la fila o la tesela que la pinta. */
async function estados(ruta: "inicio" | "estaciones" | "pared"): Promise<Record<string, string>> {
  const html = await pintar(ruta);
  const etiquetas = [...html.matchAll(/<(?:tr|section)\b[^>]*\bdata-nivel="[^"]*"[^>]*>/g)].map((m) => m[0]);
  return Object.fromEntries(etiquetas.map((t) => [/data-caja="([^"]+)"/.exec(t)![1], /data-nivel="([^"]+)"/.exec(t)![1]]));
}

beforeEach(() => {
  db = abrirBaseDeDatos(":memory:");
  Object.assign(compartida, { db, estado: ESTADO, consignas: CONSIGNAS });
  compartida.sinDatos.clear();
  compartida.avisos.clear();
});

describe("un mantenimiento vencido, en inicio, estaciones y pared", () => {
  it("es un aviso en las tres, y las tres dan las mismas cajas sin nada pendiente", async () => {
    // Cinco cajas: con más de cuatro el inicio lleva la franja de estados y la vista compacta.
    for (const n of ["bien-1", "bien-2", "bien-3"]) estacion(n);
    const toca = estacion("toca");
    depositoVencido(toca);
    // Con su tarea entre las que tocan, el inicio enseña la tarea en la cola: la caja sigue en aviso.
    const conTarea = estacion("con-tarea");
    depositoVencido(conTarea);
    db.prepare("INSERT INTO tareas (tipo, titulo, estacion_id, vence, creada_en, mantenimiento) VALUES ('mantenimiento', 'Rellenar', ?, ?, ?, 'deposito')").run(
      conTarea,
      ahora() - 3 * 86_400,
      ahora() - 5 * 86_400,
    );
    const esperado = { "bien-1": "bien", "bien-2": "bien", "bien-3": "bien", toca: "aviso", "con-tarea": "aviso" };
    expect(await estados("inicio")).toEqual(esperado);
    expect(await estados("estaciones")).toEqual(esperado);
    expect(await estados("pared")).toEqual(esperado);
    const pared = await pintar("pared");
    expect(pared).toContain('data-graves="0" data-avisos="2"');
    expect(pared).toContain('data-sin-pendiente="3"');
    expect(pared).toContain("Toca rellenar el depósito");
  });

  it("la pared cuenta también los avisos del recolector, y una caja sin datos no va entre las que no tienen nada pendiente", async () => {
    for (const n of ["bien-1", "bien-2", "bien-3"]) estacion(n);
    compartida.avisos.set(estacion("con-aviso"), [{ tipo: "reloj", mensaje: "El reloj de la caja va atrasado" }]);
    compartida.sinDatos.add(estacion("nueva"));
    const esperado = { "bien-1": "bien", "bien-2": "bien", "bien-3": "bien", "con-aviso": "aviso", nueva: "sin-datos" };
    expect(await estados("inicio")).toEqual(esperado);
    expect(await estados("estaciones")).toEqual(esperado);
    expect(await estados("pared")).toEqual(esperado);
    const pared = await pintar("pared");
    expect(pared).toContain("El reloj de la caja va atrasado");
    expect(pared).toMatch(/1 caja<!-- --> sin datos|1 caja sin datos/);
    expect(pared).toContain('data-sin-pendiente="3"');
  });
});
