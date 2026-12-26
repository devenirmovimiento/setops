// El filtro común por caja, zona y texto (src/lib/filtro-cajas.ts, `BarraFiltroCajas`) y las
// páginas que lo usan: /cultivos (con su paginación), /flujo (con el tope por columna), /tareas
// (agrupadas por caja y por páginas) y las alertas activas (en grupos por caja); y la zona en los
// filtros de /actividad y /calendario. Sin zonas creadas no sale el campo de zona.

import type { DatabaseSync } from "node:sqlite";
import type { ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { eventosCalendario, leerPeticionCalendario, parametrosCalendario } from "@/lib/calendario";
import { hayFiltro, leerFiltroActividad, listarActividad } from "@/lib/centro-actividad";
import { alertasPorCaja, centroAlertas, marcarVistasDeCaja, textoGrupoAlertas } from "@/lib/centro-alertas";
import { crearCultivo } from "@/lib/cultivos";
import { abrirBaseDeDatos } from "@/lib/db";
import { listarEstaciones } from "@/lib/estaciones";
import { hayFiltroCajas, leerFiltroCajas, parametrosFiltroCajas, pasaFiltroCajas } from "@/lib/filtro-cajas";
import { crearCultivoConReceta } from "@/lib/recetas";
import { TOPE_COLUMNA, leerCompletas } from "@/lib/tablero-fases";
import { LEJANAS_POR_PAGINA, crearTarea, enlaceTarea, repartirPendientes, sumarDias, tareasPendientes } from "@/lib/tareas";
import { zonaHoraria } from "@/lib/zona-horaria";
import { crearZona, listarZonas, ponerZonaDeEstacion } from "@/lib/zonas";

const compartida = vi.hoisted(() => ({ db: null as DatabaseSync | null }));
vi.mock("@/lib/db", async (original) => ({ ...(await original<typeof import("@/lib/db")>()), db: () => compartida.db! }));
vi.mock("next/headers", () => ({
  cookies: async () => ({ get: () => undefined, set: () => {}, delete: () => {} }),
  headers: async () => new Headers(),
}));
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));
vi.mock("next/navigation", async (original) => ({
  ...(await original<typeof import("next/navigation")>()),
  usePathname: () => "/",
  useRouter: () => ({ refresh: () => {}, push: () => {}, replace: () => {}, prefetch: () => {} }),
}));

const ZONA = zonaHoraria();
const DIA = 86_400;
type Parametros = Record<string, string | string[]>;

let db: DatabaseSync;
let ahora: number;
/** caja1 y caja2, en la sala A (id 1); caja3, en la B (id 2); caja4, sin zona. */
beforeEach(() => {
  db = abrirBaseDeDatos(":memory:");
  compartida.db = db;
  ahora = Math.floor(Date.now() / 1000);
  for (let i = 1; i <= 4; i++) {
    db.prepare("INSERT INTO estaciones (mac, nombre, direccion, origen, plazas) VALUES (?, ?, 'x', 'manual', 8)").run(`AA:BB:CC:DD:EE:0${i}`, `caja${i}`);
  }
});
afterEach(() => {
  db.close();
  compartida.db = null;
});

function conZonas() {
  crearZona("Sala A", db);
  crearZona("Sala B", db);
  ponerZonaDeEstacion(1, 1, db);
  ponerZonaDeEstacion(2, 1, db);
  ponerZonaDeEstacion(3, 2, db);
}

let siguienteAlerta = 0;
function alerta(estacion: number, titulo: string, gravedad: "grave" | "aviso"): number {
  const r = db
    .prepare(
      `INSERT INTO alertas (estacion_id, regla, clave, gravedad, titulo, mensaje, estado, desde, activada_en)
       VALUES (?, 'humedad', ?, ?, ?, 'mensaje de prueba', 'activa', ?, ?)`,
    )
    .run(estacion, `c${siguienteAlerta++}`, gravedad, titulo, ahora - 600, ahora - 500);
  return Number(r.lastInsertRowid);
}

const pintar = async (modulo: Promise<{ default: unknown }>, parametros: Parametros = {}) => {
  const Pagina = (await modulo).default as (p: { searchParams: Promise<Parametros> }) => Promise<ReactNode>;
  return renderToStaticMarkup(await Pagina({ searchParams: Promise.resolve(parametros) }));
};
const cultivos = (p?: Parametros) => pintar(import("@/app/cultivos/page"), p);
const flujo = (p?: Parametros) => pintar(import("@/app/flujo/page"), p);
const tareas = (p?: Parametros) => pintar(import("@/app/tareas/page"), p);
const alertas = (p?: Parametros) => pintar(import("@/app/actividad/alertas/page"), p);
const todos = (html: string, atributo: string) => [...html.matchAll(new RegExp(` ${atributo}="([^"]*)"`, "g"))].map((m) => m[1]);

describe("leerFiltroCajas y pasaFiltroCajas", () => {
  it("lee caja, zona y texto, y lo que no existe se ignora", () => {
    conZonas();
    const leer = (p: Parametros) => leerFiltroCajas(p, listarEstaciones(db), listarZonas(db));
    expect(hayFiltroCajas(leer({}))).toBe(false);
    expect(hayFiltroCajas(leer({ caja: "99", zona: "99", q: "  " }))).toBe(false);
    expect([...leer({ zona: "1" }).cajas!]).toEqual([1, 2]);
    expect([...leer({ zona: "0" }).cajas!]).toEqual([4]);
    expect([...leer({ zona: "1", caja: "2" }).cajas!]).toEqual([2]);
    // Una caja que no es de esa zona: ninguna.
    expect([...leer({ zona: "1", caja: "3" }).cajas!]).toEqual([]);
    expect(parametrosFiltroCajas(leer({ zona: "0", caja: "4", q: " a  b " }))).toEqual({ caja: "4", zona: "0", q: "a b" });
  });

  it("sin zonas creadas, ?zona= no filtra", () => {
    expect(leerFiltroCajas({ zona: "0" }, listarEstaciones(db), []).cajas).toBeNull();
  });

  it("busca todas las palabras sin tildes; lo que no es de ninguna caja no pasa un filtro por caja", () => {
    const f = (p: Parametros) => leerFiltroCajas(p, listarEstaciones(db), []);
    expect(pasaFiltroCajas(f({ q: "GIRGOLA caja1" }), 1, ["Gírgola", null, "caja1"])).toBe(true);
    expect(pasaFiltroCajas(f({ q: "girgola caja2" }), 1, ["Gírgola", "caja1"])).toBe(false);
    expect(pasaFiltroCajas(f({ caja: "1" }), null, [])).toBe(false);
    expect(pasaFiltroCajas(f({ q: "comprar" }), null, ["Comprar paja"])).toBe(true);
  });
});

describe("/cultivos", () => {
  it("filtra por caja, zona y texto, y sin zonas no enseña su campo", async () => {
    for (let i = 1; i <= 4; i++) crearCultivo(i, { nombre: `Lote ${i}`, especie: i === 3 ? "Gírgola" : "Shiitake", inicio: ahora - DIA }, db);
    const sinZonas = await cultivos({ zona: "1" });
    expect(sinZonas).toContain('name="caja"');
    expect(sinZonas).not.toContain('name="zona"');
    expect(todos(sinZonas, "data-cultivo")).toHaveLength(4);
    conZonas();
    expect(todos(await cultivos({ zona: "1" }), "data-cultivo").sort()).toEqual(["Lote 1", "Lote 2"]);
    expect(todos(await cultivos({ zona: "0" }), "data-cultivo")).toEqual(["Lote 4"]);
    expect(todos(await cultivos({ caja: "2" }), "data-cultivo")).toEqual(["Lote 2"]);
    expect(todos(await cultivos({ q: "girgola" }), "data-cultivo")).toEqual(["Lote 3"]);
    const nada = await cultivos({ q: "girgola", caja: "1", "curso-orden": "nombre" });
    expect(nada).toContain("Ningún cultivo en curso pasa el filtro.");
    expect(nada).toContain('href="/cultivos?curso-orden=nombre"');
  });

  it("va de 25 en 25; filtrar vuelve a la primera página y las páginas conservan el filtro", async () => {
    for (let i = 1; i <= 30; i++) crearCultivo((i % 4) + 1, { nombre: `Lote ${i}`, inicio: ahora - DIA }, db);
    const primera = await cultivos({ q: "lote" });
    expect(todos(primera, "data-cultivo")).toHaveLength(25);
    expect(primera).toContain('href="/cultivos?q=lote&amp;curso-pagina=2"');
    const segunda = await cultivos({ q: "lote", "curso-pagina": "2" });
    expect(todos(segunda, "data-cultivo")).toHaveLength(5);
    expect(segunda).not.toContain('type="hidden" name="curso-pagina"');
  });
});

describe("/flujo", () => {
  it("recorta cada columna, con la cuenta de todas, y ?completa= la despliega", async () => {
    conZonas();
    const n = TOPE_COLUMNA + 3;
    for (let i = 0; i < n; i++) crearCultivoConReceta((i % 2) + 1, { nombre: `G${i}`, inicio: ahora - DIA }, "predefinida:girgola", ZONA, ahora, db);
    crearCultivo(3, { nombre: "Suelto", inicio: ahora - DIA }, db);
    const html = await flujo({ zona: "1" });
    expect(todos(html, "data-cultivo")).toHaveLength(TOPE_COLUMNA);
    expect(html).toContain(`aria-label="${n} cultivos"`);
    expect(html).toContain("Ver 3 más");
    expect(html).toContain('href="/flujo?zona=1&amp;completa=incubacion"');
    // El cambio de vista conserva el filtro.
    expect(html).toContain('href="/flujo?zona=1&amp;vista=receta"');
    const entera = await flujo({ zona: "1", completa: "incubacion" });
    expect(todos(entera, "data-cultivo")).toHaveLength(n);
    expect(entera).toContain("Ver menos");
    expect(todos(await flujo({ caja: "3" }), "data-cultivo")).toEqual(["Suelto"]);
    expect(await flujo({ caja: "4" })).toContain("Ningún cultivo en marcha pasa el filtro.");
    const receta = await flujo({ vista: "receta", caja: "3" });
    expect(receta).toContain("Suelto");
    expect(receta).not.toContain(">G1<");
  });

  it("leerCompletas ignora lo que no es una columna", () => {
    expect([...leerCompletas(["reposo", "nada", "sin-fase"])]).toEqual(["reposo", "sin-fase"]);
    expect(leerCompletas(undefined).size).toBe(0);
  });
});

describe("/tareas", () => {
  const apuntar = (titulo: string, dias: number | null, estacion_id: number | null = null, cultivo_id: number | null = null) =>
    crearTarea({ tipo: "general", titulo, vence: dias === null ? null : sumarDias(ahora, dias, ZONA), estacion_id, cultivo_id }, ZONA, ahora, db);

  it("filtra por caja, zona y texto; la de un cultivo trasladado es de la caja en la que está", async () => {
    conZonas();
    const c = crearCultivo(1, { nombre: "Viajero", inicio: ahora - DIA }, db);
    apuntar("Limpiar", 0, 1);
    apuntar("Regar", 1, null, c.id);
    apuntar("Comprar paja", null);
    db.prepare("UPDATE cultivos SET estacion_id = 3 WHERE id = ?").run(c.id);
    const titulos = async (p: Parametros) => [...(await tareas(p)).matchAll(/data-tarea-titulo="?[^>]*>([^<]*)</g)].map((m) => m[1]);
    expect(await titulos({})).toEqual(["Limpiar", "Regar", "Comprar paja"]);
    expect(await titulos({ zona: "1" })).toEqual(["Limpiar"]);
    expect(await titulos({ caja: "3" })).toEqual(["Regar"]);
    expect(await titulos({ q: "PAJA" })).toEqual(["Comprar paja"]);
    // El tipo y el filtro se conservan entre sí.
    expect(await tareas({ zona: "1" })).toContain('href="/tareas?zona=1&amp;tipo=general"');
    expect(await tareas({ zona: "1", tipo: "general" })).toContain('<input type="hidden" name="tipo" value="general"/>');
    expect(await tareas({ caja: "2" })).toContain("Ninguna tarea pendiente pasa el filtro.");
  });

  it("agrupa por caja: primero la que tiene lo más urgente y al final lo que no es de ninguna", async () => {
    apuntar("Suelta", -3);
    apuntar("Mañana", 1, 1);
    apuntar("Vencida", -1, 2);
    const html = await tareas({ agrupar: "caja" });
    expect(todos(html, "data-tareas-de-caja")).toEqual(["2", "1", "sin"]);
    expect(html).not.toContain("data-grupo-tareas");
    expect(todos(await tareas(), "data-grupo-tareas")).toEqual(["vencida", "proxima"]);
  });

  it("pagina las lejanas, con las de hoy y las vencidas siempre, y ?tarea= abre su página", async () => {
    apuntar("Vencida", -1);
    apuntar("De hoy", 0);
    for (let i = 1; i <= LEJANAS_POR_PAGINA + 5; i++) apuntar(`Lejana ${i}`, i);
    const ultima = apuntar("Sin fecha", null);
    const r = repartirPendientes(tareasPendientes({}, db), ahora, ZONA, { tarea: ultima.id });
    expect(r).toMatchObject({ pagina: 2, paginas: 2, desde: 20, total: 26 });
    expect(r.tocan.map((t) => t.titulo)).toEqual(["Vencida", "De hoy"]);
    const primera = await tareas();
    expect(todos(primera, "data-tarea")).toHaveLength(2 + LEJANAS_POR_PAGINA);
    expect(primera).toContain(`Próximas (${LEJANAS_POR_PAGINA + 5})`);
    expect(primera).toContain('href="/tareas?pagina=2"');
    expect(primera).not.toContain(`id="tarea-${ultima.id}"`);
    const suya = await tareas({ tarea: String(ultima.id) });
    expect(suya).toContain(`id="tarea-${ultima.id}"`);
    expect(suya).toContain(">Vencida<");
    expect(suya).toContain('href="/tareas?pagina=1"');
    expect(enlaceTarea(7)).toBe("/tareas?tarea=7#tarea-7");
    // Una página que ya no existe se ajusta a la última.
    expect(repartirPendientes(tareasPendientes({}, db), ahora, ZONA, { pagina: 99 }).pagina).toBe(2);
  });
});

describe("alertas activas", () => {
  it("van en un grupo por caja, lo grave primero, y se filtran", async () => {
    conZonas();
    alerta(1, "Humedad baja", "aviso");
    alerta(3, "Sin respuesta", "grave");
    alerta(1, "CO2 alto", "aviso");
    const grupos = alertasPorCaja(centroAlertas(ahora, db).pendientes);
    expect(grupos.map((g) => [g.estacion_nombre, textoGrupoAlertas(g)])).toEqual([
      ["caja3", "1 grave, 1 sin ver"],
      ["caja1", "2 avisos, 2 sin ver"],
    ]);
    const html = await alertas();
    expect(todos(html, "data-grupo-alertas")).toEqual(["3", "1"]);
    expect(html).toContain("Sala B · 1 grave, 1 sin ver");
    expect(html).toContain("data-marcar-vistas=");
    // Con una sola sin ver basta el «Marcar vista» de su tarjeta.
    expect(todos(html, "data-marcar-vistas-caja")).toEqual(["1"]);
    const filtradas = await alertas({ zona: "1" });
    expect(todos(filtradas, "data-grupo-alertas")).toEqual(["1"]);
    expect(filtradas).toContain("Activas (2 de 3)");
    // «Marcar todas vistas» alcanzaría a las que el filtro oculta.
    expect(filtradas).not.toContain("data-marcar-vistas=");
    expect(await alertas({ caja: "2" })).toContain("Ninguna alerta activa pasa el filtro.");
  });

  it("con más de tres cajas, solo salen abiertas las que tienen algo grave", async () => {
    for (const i of [1, 2, 3]) alerta(i, "Humedad baja", "aviso");
    const abiertos = (html: string) => [...html.matchAll(/<details[^>]*>/g)].filter((m) => m[0].includes("grupo-alertas") && / open=/.test(m[0])).length;
    expect(abiertos(await alertas())).toBe(3);
    alerta(4, "Sin respuesta", "grave");
    expect(abiertos(await alertas())).toBe(1);
  });

  it("«Marcar vistas las de esta caja» marca solo las suyas que se veían", async () => {
    const [a, b, otra] = [alerta(1, "Humedad baja", "aviso"), alerta(1, "CO2 alto", "aviso"), alerta(2, "Humedad baja", "aviso")];
    expect(marcarVistasDeCaja(1, [a, otra, NaN], ahora, db)).toBe(1);
    const sinVer = () => centroAlertas(ahora, db).pendientes.filter((x) => x.vista_en === null).map((x) => x.id);
    expect(sinVer()).toEqual([b, otra]);
    const { marcarVistasCaja } = await import("@/app/actividad/alertas/acciones");
    const datos = new FormData();
    datos.set("estacion_id", "2");
    datos.append("ids", String(otra));
    await marcarVistasCaja(datos);
    expect(sinVer()).toEqual([b]);
  });
});

describe("la zona en /actividad y /calendario", () => {
  it("/actividad deja solo lo de las cajas de la zona", async () => {
    conZonas();
    for (let i = 1; i <= 4; i++) crearCultivo(i, { nombre: `Lote ${i}`, inicio: ahora - DIA }, db);
    const cajas = (zona: string) => {
      const filtro = leerFiltroActividad({ zona }, ZONA, listarZonas(db));
      return [...new Set(listarActividad(filtro, {}, db).entradas.map((x) => x.estacion?.id))].sort();
    };
    expect(cajas("1")).toEqual([1, 2]);
    expect(cajas("0")).toEqual([4]);
    expect(hayFiltro(leerFiltroActividad({ zona: "9" }, ZONA, listarZonas(db)))).toBe(false);
    expect(await pintar(import("@/app/actividad/page"), { zona: "2" })).toMatch(/<select id="actividad-zona" name="zona">.*?<option value="2" selected="">/);
  });

  it("/calendario también, y la conserva en sus enlaces", async () => {
    const conCampo = 'id="cal-zona"';
    expect(await pintar(import("@/app/calendario/page"))).not.toContain(conCampo);
    conZonas();
    for (let i = 1; i <= 4; i++) crearCultivo(i, { nombre: `Lote ${i}`, inicio: ahora - DIA }, db);
    const p = leerPeticionCalendario({ zona: "1" }, ZONA, ahora, listarZonas(db));
    expect(parametrosCalendario(p, ZONA).zona).toBe("1");
    const de = (zonaId: number) =>
      eventosCalendario(ahora - 5 * DIA, ahora + DIA, { zona: ZONA, ahora_s: ahora, db, filtro: { tipos: ["cultivo"], zonaId } }).map((x) => x.estacion_id);
    expect(de(p.filtro.zonaId!)).toEqual([1, 2]);
    expect(de(0)).toEqual([4]);
    const html = await pintar(import("@/app/calendario/page"), { zona: "1" });
    expect(html).toContain(conCampo);
    expect(html).toContain("zona=1&amp;");
  });
});
