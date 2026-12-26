// Vista de pared (/pared, src/lib/pared.ts): lo que dice la URL, qué es urgente, la rotación
// entre grupos de cajas y el desplazamiento; el proxy y el layout que la pintan sin barra, y
// la página en estático con alerta, con una caja sin respuesta, sin cultivo y con más cajas
// de las que caben.

import type { DatabaseSync } from "node:sqlite";
import { createElement, type ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Consignas, EstadoEstacion } from "@/lib/api-estacion/tipos";

const compartida = vi.hoisted(() => ({
  db: null as DatabaseSync | null,
  ruta: null as string | null,
  vivos: new Map<number, { estado: EstadoEstacion | null; consignas: Consignas | null; conexion: string; ultima: number | null }>(),
}));
vi.mock("@/lib/db", async (original) => ({
  ...(await original<typeof import("@/lib/db")>()),
  db: () => compartida.db!,
}));
vi.mock("next/headers", () => ({
  cookies: async () => ({ get: () => undefined }),
  headers: async () => new Headers(compartida.ruta ? { "x-setops-ruta": compartida.ruta } : {}),
}));
vi.mock("next/navigation", async (original) => ({
  ...(await original<typeof import("next/navigation")>()),
  usePathname: () => "/pared",
  useRouter: () => ({ refresh: () => {}, push: () => {}, replace: () => {} }),
}));
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));
vi.mock("@/lib/recolector", async (original) => ({
  ...(await original<typeof import("@/lib/recolector")>()),
  recolector: () => ({
    vivo: () => undefined,
    instantanea: async (estacion: { id: number }) => {
      const v = compartida.vivos.get(estacion.id);
      const conexion = v?.conexion ?? "comprobando";
      return {
        vivo: {
          estacionId: estacion.id,
          estado: v?.estado ?? null,
          consignas: v?.consignas ?? null,
          ultimaRespuesta: v?.ultima ?? null,
          consignasLeidas: null,
          ultimoIntento: v ? Date.now() : null,
          error: null,
        },
        conexion,
        avisos: conexion === "desconectada" ? [{ tipo: "desconectada", grave: true, mensaje: "No responde desde hace 3 min" }] : [],
        ahora: Date.now(),
      };
    },
  }),
}));

import Layout from "@/app/layout";
import Pared from "@/app/pared/page";
import { CONSIGNAS_DE_FABRICA } from "@/lib/api-estacion/consignas";
import { abrirBaseDeDatos } from "@/lib/db";
import {
  CABECERA_RUTA,
  cajasPorPagina,
  columnasMosaico,
  desplazamiento,
  elegirCajas,
  enlacePared,
  grupoConFijas,
  grupoDePagina,
  leerParametrosPared,
  numeroPaginas,
  rutaSinBarra,
  siguientePagina,
  urgenciasPared,
  type CajaParaUrgencias,
} from "@/lib/pared";
import { proxy } from "@/proxy";
import { EstacionSimulada } from "../simulador/estacion-simulada";

const ZONA = "Europe/Madrid";
/** 2026-12-06 12:00 en Madrid. */
const AHORA = Date.UTC(2026, 11, 6, 11, 0, 0) / 1000;
const DIA = 86_400;

let db: DatabaseSync;

function estacion(nombre: string): number {
  const n = db.prepare("SELECT COUNT(*) AS n FROM estaciones").get() as { n: number };
  const mac = `aa:aa:aa:aa:aa:${String(n.n + 1).padStart(2, "0")}`;
  return Number(
    db.prepare("INSERT INTO estaciones (mac, nombre, direccion, origen) VALUES (?, ?, ?, 'manual')").run(mac, nombre, `${nombre}.local`).lastInsertRowid,
  );
}

function cultivo(estacionId: number, nombre: string, inicio: number, manda = 1): number {
  const id = Number(
    db
      .prepare("INSERT INTO cultivos (estacion_id, nombre, especie, inicio, manda) VALUES (?, ?, 'Pleurotus ostreatus', ?, ?)")
      .run(estacionId, nombre, inicio, manda).lastInsertRowid,
  );
  db.prepare("INSERT INTO estancias (cultivo_id, estacion_id, desde, hasta) VALUES (?, ?, ?, NULL)").run(id, estacionId, inicio);
  return id;
}

function programar(cultivoId: number, cuando: number, fase: string, dias: number, estado: string) {
  db.prepare(
    `INSERT INTO programaciones (cultivo_id, perfil, perfil_nombre, cuando, estado, creada_en, actualizada_en, fase, fase_dias)
     VALUES (?, 'predefinido:incubacion', ?, ?, ?, ?, ?, ?, ?)`,
  ).run(cultivoId, fase, cuando, estado, AHORA, AHORA, fase, dias);
}

function alerta(estacionId: number, titulo: string, gravedad = "aviso", regla = "humedad") {
  db.prepare(
    `INSERT INTO alertas (estacion_id, regla, clave, estado, gravedad, titulo, mensaje, desde, activada_en)
     VALUES (?, ?, '', 'activa', ?, ?, 'fuera de la banda', ?, ?)`,
  ).run(estacionId, regla, gravedad, titulo, AHORA - 900, AHORA - 600);
}

function tarea(titulo: string, vence: number | null) {
  db.prepare("INSERT INTO tareas (tipo, titulo, creada_en, vence) VALUES ('general', ?, ?, ?)").run(titulo, AHORA - DIA, vence);
}

/** Estado de una caja simulada que lleva un rato en marcha. */
function estadoSimulado(cambios: (e: EstadoEstacion) => void = () => {}): EstadoEstacion {
  const e = new EstacionSimulada({ nombre: "x", aleatorio: () => 0.5 });
  for (let i = 0; i < 60; i++) e.paso(1);
  const estado = e.estado();
  cambios(estado);
  return estado;
}

function conectada(id: number, cambios?: (e: EstadoEstacion) => void) {
  compartida.vivos.set(id, { estado: estadoSimulado(cambios), consignas: CONSIGNAS_DE_FABRICA, conexion: "conectada", ultima: AHORA * 1000 - 4000 });
}

async function pintar(parametros: Record<string, string> = {}): Promise<string> {
  return renderToStaticMarkup(await Pared({ searchParams: Promise.resolve(parametros) }));
}

beforeEach(() => {
  vi.useFakeTimers({ now: AHORA * 1000, toFake: ["Date"] });
  process.env.SETOPS_TZ = ZONA;
  delete process.env.SETOPS_CLAVE;
  db = abrirBaseDeDatos(":memory:");
  compartida.db = db;
  compartida.ruta = null;
  compartida.vivos.clear();
});
afterEach(() => {
  vi.useRealTimers();
  db.close();
  compartida.db = null;
});

describe("parámetros de la URL", () => {
  it("el tema es oscuro por defecto; claro y auto se respetan y lo demás es oscuro", () => {
    expect(leerParametrosPared({}).tema).toBe("oscuro");
    expect(leerParametrosPared({ tema: "claro" }).tema).toBe("claro");
    expect(leerParametrosPared({ tema: "auto" }).tema).toBe("auto");
    expect(leerParametrosPared({ tema: "rosa" }).tema).toBe("oscuro");
    expect(leerParametrosPared({ tema: ["claro", "oscuro"] }).tema).toBe("claro");
  });

  it("las cajas son ids separados por comas, sin repetir y en su orden; sin ninguno válido, todas", () => {
    expect(leerParametrosPared({}).cajas).toBeNull();
    expect(leerParametrosPared({ cajas: "3, 1,3" }).cajas).toEqual([3, 1]);
    expect(leerParametrosPared({ cajas: "uno,0,-2" }).cajas).toBeNull();
    const todas = [{ id: 1 }, { id: 2 }, { id: 3 }];
    expect(elegirCajas(todas, null)).toEqual(todas);
    expect(elegirCajas(todas, [3, 9, 1])).toEqual([{ id: 3 }, { id: 1 }]);
  });
});

describe("lo urgente", () => {
  const caja = (c: Partial<CajaParaUrgencias>): CajaParaUrgencias => ({
    id: 1,
    nombre: "Caja 1",
    conexion: "conectada",
    alertas: [],
    sinAgua: false,
    fueraDeServicio: false,
    pausa_s: null,
    ...c,
  });

  it("sin nada, nada", () => {
    expect(urgenciasPared([caja({})])).toEqual([]);
  });

  it("lo grave va primero: caja sin respuesta, depósito sin agua y alertas graves", () => {
    const u = urgenciasPared([
      caja({ alertas: [{ id: 7, regla: "humedad", clave: "", titulo: "humedad fuera de consigna", gravedad: "aviso" }], fueraDeServicio: true }),
      caja({ id: 2, nombre: "Caja 2", conexion: "desconectada", desconexion: "No responde desde hace 2 min" }),
      caja({ id: 3, nombre: "Caja 3", sinAgua: true, pausa_s: 600 }),
    ]);
    expect(u.map((x) => [x.caja, x.tipo, x.grave])).toEqual([
      ["Caja 2", "sin_respuesta", true],
      ["Caja 3", "sin_agua", true],
      ["Caja 1", "fuera_de_servicio", false],
      ["Caja 1", "alerta", false],
      ["Caja 3", "pausa", false],
    ]);
    expect(u.find((x) => x.tipo === "pausa")?.texto).toContain("10 min");
    expect(u.find((x) => x.tipo === "alerta")?.texto).toBe("Alerta: Humedad fuera de consigna");
  });

  it("no repite la desconexión ni el depósito vacío que ya dice su alerta", () => {
    const u = urgenciasPared([
      caja({ conexion: "desconectada", alertas: [{ id: 1, regla: "desconectada", clave: "", titulo: "sin conexión", gravedad: "grave" }] }),
      caja({ id: 2, nombre: "Caja 2", sinAgua: true, alertas: [{ id: 2, regla: "fallo_sensor", clave: "deposito", titulo: "depósito sin agua", gravedad: "grave" }] }),
    ]);
    expect(u.map((x) => x.tipo)).toEqual(["sin_respuesta", "sin_agua"]);
  });

  it("con la caja caída no habla de su depósito ni de su pausa: son datos viejos", () => {
    const u = urgenciasPared([caja({ conexion: "desconectada", sinAgua: true, pausa_s: 300, fueraDeServicio: true })]);
    expect(u.map((x) => x.tipo)).toEqual(["sin_respuesta"]);
  });
});

describe("rotación entre grupos de cajas", () => {
  it("caben tantas columnas como el ancho dé, y al menos una", () => {
    expect(cajasPorPagina(1920, 416)).toBe(4);
    expect(cajasPorPagina(800, 416)).toBe(1);
    expect(cajasPorPagina(300, 416)).toBe(1);
    expect(cajasPorPagina(0, 416)).toBe(1);
    expect(cajasPorPagina(Number.NaN, 416)).toBe(1);
  });

  it("parte las cajas en páginas llenas menos la última", () => {
    expect(numeroPaginas(5, 2)).toBe(3);
    expect(numeroPaginas(4, 4)).toBe(1);
    expect(numeroPaginas(0, 3)).toBe(1);
    expect(grupoDePagina(5, 2, 0)).toEqual([0, 2]);
    expect(grupoDePagina(5, 2, 1)).toEqual([2, 4]);
    expect(grupoDePagina(5, 2, 2)).toEqual([4, 5]);
    // Si cambia el ancho y la página ya no existe, vuelve a la primera.
    expect(grupoDePagina(5, 5, 2)).toEqual([0, 5]);
  });

  it("pasa a la siguiente y tras la última vuelve a la primera", () => {
    expect(siguientePagina(0, 3)).toBe(1);
    expect(siguientePagina(2, 3)).toBe(0);
    expect(siguientePagina(0, 1)).toBe(0);
    expect(siguientePagina(7, 3)).toBe(0);
    // Una vuelta entera pasa por todas las páginas una vez.
    const vistas: number[] = [];
    let p = 0;
    for (let i = 0; i < 3; i++) {
      vistas.push(p);
      p = siguientePagina(p, 3);
    }
    expect(vistas).toEqual([0, 1, 2]);
    expect(p).toBe(0);
  });

  it("en mosaico no rota si caben; si no, las que piden algo salen en todas las páginas", () => {
    expect(grupoConFijas(40, 5, 40, 0)).toEqual({ indices: Array.from({ length: 40 }, (_, i) => i), paginas: 1, pagina: 0 });
    const paginas = [0, 1, 2].map((p) => grupoConFijas(9, 2, 5, p));
    expect(paginas.map((p) => p.indices)).toEqual([[0, 1, 2, 3, 4], [0, 1, 5, 6, 7], [0, 1, 8]]);
    expect(paginas.map((p) => [p.pagina, p.paginas])).toEqual([[0, 3], [1, 3], [2, 3]]);
    // Más con incidencia que sitio: entre todas las páginas salen todas.
    const vistas = new Set(Array.from({ length: grupoConFijas(12, 10, 4, 0).paginas }, (_, p) => grupoConFijas(12, 10, 4, p).indices).flat());
    expect(vistas.size).toBe(12);
    // Una página que ya no existe es la primera.
    expect(grupoConFijas(9, 2, 5, 7).pagina).toBe(0);
  });

  it("el mosaico reparte las teselas en columnas con las que caben todas", () => {
    for (const n of [1, 3, 8, 17, 30, 40]) {
      const c = columnasMosaico(n, 8, 5);
      expect(c).toBeLessThanOrEqual(8);
      expect(Math.ceil(n / c), `${n} cajas`).toBeLessThanOrEqual(5);
    }
    expect(columnasMosaico(1, 8, 5)).toBeLessThan(4);
  });

  it("el desplazamiento contra las marcas es pequeño y recorre posiciones distintas", () => {
    const pasos = Array.from({ length: 16 }, (_, i) => desplazamiento(i));
    for (const d of pasos) {
      expect(Math.abs(d.x)).toBeLessThanOrEqual(3);
      expect(Math.abs(d.y)).toBeLessThanOrEqual(3);
    }
    expect(new Set(pasos.map((d) => `${d.x},${d.y}`)).size).toBe(8);
    expect(desplazamiento(-1)).toEqual(desplazamiento(7));
  });
});

describe("sin barra lateral", () => {
  it("solo /pared (y lo que cuelgue de ella) va sin barra", () => {
    expect(rutaSinBarra("/pared")).toBe(true);
    expect(rutaSinBarra("/pared/algo")).toBe(true);
    expect(rutaSinBarra("/paredes")).toBe(false);
    expect(rutaSinBarra("/")).toBe(false);
    expect(rutaSinBarra(null)).toBe(false);
  });

  it("el proxy pasa la ruta al layout en una cabecera, y pisa la que traiga el navegador", () => {
    const r = proxy(new NextRequest("http://setops.local/pared?tema=claro", { headers: { [CABECERA_RUTA]: "/" } }));
    expect(r.headers.get("x-middleware-next")).toBe("1");
    expect(r.headers.get(`x-middleware-request-${CABECERA_RUTA}`)).toBe("/pared");
  });

  it("el layout pinta /pared sin cabecera ni navegación, y lo demás con ellas", async () => {
    estacion("Caja 1");
    compartida.ruta = "/pared";
    const sin = renderToStaticMarkup(await Layout({ children: createElement("p", null, "contenido") }));
    expect(sin).toContain("contenido");
    expect(sin).not.toContain("data-barra-lateral");
    expect(sin).not.toContain("<nav");
    // El de siempre lleva componentes que esperan datos: se mira el árbol, sin pintarlo.
    compartida.ruta = "/";
    const con = (await Layout({ children: createElement("p", null, "contenido") })) as ReactElement<{ children: ReactElement<{ children: ReactElement[] }> }>;
    const cuerpo = con.props.children;
    expect(cuerpo.props.children.some((h) => (h?.props as Record<string, unknown> | undefined)?.["data-barra-lateral"] === true)).toBe(true);
  });
});

describe("la página", () => {
  it("cada caja con sus medidas grandes, su estado en palabra, lo encendido y el cultivo que manda con su fase", async () => {
    const caja = estacion("Caja 1");
    const lote = cultivo(caja, "Ostra gris", AHORA - 10 * DIA);
    cultivo(caja, "Ostra rosa", AHORA - 3 * DIA, 0);
    programar(lote, AHORA - 4 * DIA, "Incubación", 14, "aplicada");
    programar(lote, AHORA + 10 * DIA, "Fructificación", 10, "pendiente");
    conectada(caja, (e) => {
      e.control.humedad_pct = 70;
      e.control.co2_ppm = 600;
      e.control.temperatura_c = CONSIGNAS_DE_FABRICA.temperatura.objetivo_c;
    });
    const html = await pintar();
    expect(html).toContain('data-tema-pared="oscuro"');
    expect(html).toContain('data-caja="Caja 1"');
    expect(html).toMatch(/data-medida="humedad" data-frente="por debajo"/);
    expect(html).toContain("▼</span> por debajo");
    expect(html).toMatch(/data-medida="temperatura" data-frente="en consigna"/);
    expect(html).toContain("●</span> en consigna");
    expect(html).toMatch(/data-medida="humedad"[^>]*><dt>[^<]*<\/dt><dd[^>]*>70/);
    // Cada salida en su punto (`EstadoActuador`): icono, forma del estado y nombre.
    expect(html).toMatch(/<span[^>]*data-punto-salida[^>]*data-salida="atomizador_a"[^>]*data-estado-salida="(encendido|apagado)"/);
    expect(html).toMatch(/data-salida="ventilador"[^>]*><svg[^>]*data-icono-salida="ventilador"/);
    // La franja de cada medida, con su texto: «Humedad: 70 %, por debajo (franja de …)».
    expect(html).toMatch(/role="img" aria-label="Humedad: 70 %, por debajo \(franja de \d+ a \d+ %, objetivo \d+ %\)"/);
    expect(html).toContain('data-tamano="enorme"');
    expect(html).toContain('data-cultivo="Ostra gris"');
    expect(html).toContain('data-fase="Incubación"');
    expect(html).toContain("día 5 de 14");
    expect(html).toContain("Avance de la fase");
    expect(html).toContain("También:</span> Ostra rosa");
    // Sin nada urgente, la franja de «todo en orden» con la hora del último dato.
    expect(html).toContain("data-en-orden");
    expect(html).toContain("Todo en orden · último dato a las 11:59");
    // Pie: el próximo cambio de fase.
    expect(html).toContain("<strong>Ostra gris</strong> pasa a <strong>Fructificación</strong> en Caja 1");
    expect(html).toContain("Nada pendiente para hoy.");
    // La barra de arriba: pantalla completa y la hora de los datos, sin botón de pausa.
    expect(html).toContain("data-pantalla-completa");
    expect(html).toContain("data-refresco=");
    expect(html).not.toContain("Pausar la actualización");
  });

  it("con alerta: arriba y grande, con su palabra además del color", async () => {
    const caja = estacion("Caja 1");
    conectada(caja);
    alerta(caja, "humedad fuera de consigna");
    alerta(caja, "fallo del sensor SHT45", "grave", "fallo_sensor");
    const html = await pintar();
    expect(html).not.toContain("data-en-orden");
    expect(html).toContain('data-urgencias="2"');
    const grave = html.indexOf("Fallo del sensor SHT45");
    const aviso = html.indexOf("Humedad fuera de consigna");
    expect(grave).toBeGreaterThan(-1);
    expect(grave).toBeLessThan(aviso);
    expect(html).toMatch(/<li [^>]*data-tono="peligro"[^>]*data-urgencia="alerta" data-gravedad="grave"><svg.*?<\/svg><div[^>]*><strong>Caja 1<\/strong>: Alerta: Fallo del sensor SHT45/);
    // Lo urgente va antes que las cajas.
    expect(html.indexOf("data-urgencias")).toBeLessThan(html.indexOf('data-caja="Caja 1"'));
  });

  it("caja sin respuesta: lo dice arriba y en su columna, sin cifras viejas", async () => {
    const caja = estacion("Caja 1");
    cultivo(caja, "Shiitake", AHORA - 2 * DIA);
    compartida.vivos.set(caja, { estado: estadoSimulado(), consignas: CONSIGNAS_DE_FABRICA, conexion: "desconectada", ultima: AHORA * 1000 - 180_000 });
    const html = await pintar();
    expect(html).toContain('data-urgencia="sin_respuesta"');
    expect(html).toContain("No responde desde hace 3 min");
    expect(html).toContain('data-conexion="desconectada"');
    expect(html).toContain("La estación no responde: no hay datos de ahora.");
    expect(html).not.toContain("pared-cifra");
    expect(html).toContain('data-cultivo="Shiitake"');
  });

  it("caja sin cultivo, fuera de servicio y en pausa, con depósito sin agua", async () => {
    const a = estacion("Caja 1");
    const b = estacion("Caja 2");
    conectada(a, (e) => {
      e.fuera_de_servicio = true;
    });
    conectada(b, (e) => {
      e.pausa = { activa: true, restante_s: 900 };
      e.sensores.deposito = { instalado: true, ok: false };
    });
    const html = await pintar();
    expect(html.match(/data-sin-cultivo/g)).toHaveLength(2);
    expect(html).toContain("Sin cultivo");
    expect(html).toContain('data-urgencia="fuera_de_servicio"');
    expect(html).toContain('data-urgencia="pausa"');
    expect(html).toContain('data-urgencia="sin_agua"');
    // Fuera de servicio no se compara con consignas que nadie persigue.
    expect(html).toContain("sin consigna: fuera de servicio");
  });

  it("más cajas de las que caben: van todas en la página y la rotación las reparte", async () => {
    const ids = Array.from({ length: 7 }, (_, i) => estacion(`Caja ${i + 1}`));
    for (const id of ids) conectada(id);
    const html = await pintar();
    // En el servidor (y sin JavaScript) van todas; el cliente mide y enseña un grupo cada vez.
    expect(html.match(/<section [^>]*data-caja="/g)).toHaveLength(7);
    expect(html).toContain('data-grupo-cajas="true"');
    const porPagina = cajasPorPagina(1280, 26 * 16);
    expect(porPagina).toBe(3);
    expect(numeroPaginas(7, porPagina)).toBe(3);
    expect([0, 1, 2].map((p) => grupoDePagina(7, porPagina, p))).toEqual([
      [0, 3],
      [3, 6],
      [6, 7],
    ]);
  });

  it("?tema= y ?cajas= eligen el tema y qué cajas salen, en su orden", async () => {
    const a = estacion("Caja 1");
    const b = estacion("Caja 2");
    const c = estacion("Caja 3");
    for (const id of [a, b, c]) conectada(id);
    const html = await pintar({ tema: "claro", cajas: `${c},${a}` });
    expect(html).toContain('data-tema-pared="claro"');
    expect(html).not.toContain('data-caja="Caja 2"');
    expect(html.indexOf('data-caja="Caja 3"')).toBeLessThan(html.indexOf('data-caja="Caja 1"'));
    const ninguna = await pintar({ cajas: "99" });
    expect(ninguna).toContain("Ninguna de las cajas de la dirección existe.");
  });

  it("?zona= deja las cajas de esa zona y lo dice; una zona que ya no existe son todas", async () => {
    const zona = Number(db.prepare("INSERT INTO zonas (nombre, orden) VALUES ('Sala A', 1)").run().lastInsertRowid);
    const vacia = Number(db.prepare("INSERT INTO zonas (nombre, orden) VALUES ('Sala B', 2)").run().lastInsertRowid);
    for (const n of [1, 2, 3]) conectada(estacion(`Caja ${n}`));
    db.prepare("UPDATE estaciones SET zona_id = ? WHERE nombre <> 'Caja 3'").run(zona);
    const cajas = (html: string) => [...html.matchAll(/<section [^>]*data-caja="([^"]+)"/g)].map((m) => m[1]);
    const suya = await pintar({ zona: String(zona) });
    expect(cajas(suya)).toEqual(["Caja 1", "Caja 2"]);
    expect(suya).toMatch(/data-zona-pared[^>]*>Sala A</);
    expect(cajas(await pintar({ zona: "0" }))).toEqual(["Caja 3"]);
    expect(cajas(await pintar({ zona: "99" }))).toHaveLength(3);
    expect(await pintar({ zona: String(vacia) })).toContain("No hay ninguna caja en esa zona.");
  });

  it("?densidad=mosaico: una tesela por caja con su estado y sus tres medidas, y las que piden algo, primero y destacadas", async () => {
    const [bien, aviso, grave] = [1, 2, 3].map((n) => estacion(`Caja ${n}`));
    conectada(bien);
    conectada(aviso, (e) => {
      e.control.humedad_pct = 70;
    });
    alerta(aviso, "humedad fuera de consigna");
    compartida.vivos.set(grave, { estado: estadoSimulado(), consignas: CONSIGNAS_DE_FABRICA, conexion: "desconectada", ultima: AHORA * 1000 - 180_000 });
    const html = await pintar({ densidad: "mosaico" });
    expect(html).toContain('data-vista-pared="mosaico"');
    const teselas = html.split("<section ").filter((t) => t.includes("data-nivel="));
    expect(teselas.map((t) => [/data-caja="([^"]+)"/.exec(t)![1], /data-nivel="([^"]+)"/.exec(t)![1]])).toEqual([
      ["Caja 3", "grave"],
      ["Caja 2", "aviso"],
      ["Caja 1", "bien"],
    ]);
    for (const t of teselas) expect(t.match(/data-medida-tesela=/g)).toHaveLength(3);
    // La que no responde, con rayas y no con cifras viejas.
    expect(teselas[0].match(/—/g)).toHaveLength(3);
    expect(teselas[0]).toContain("No responde desde hace 3 min");
    expect(teselas[1]).toContain("Humedad fuera de consigna");
    expect(teselas[1]).toMatch(/data-medida-tesela="humedad" data-frente="por debajo"/);
    expect(teselas[2]).toContain("En orden");
    // Lo urgente no se repite arriba: solo cuántas cajas.
    expect(html).not.toContain("data-urgencias");
    expect(html).toMatch(/data-graves="1" data-avisos="1"/);
    // Sin el parámetro, las columnas de siempre.
    expect(await pintar()).not.toContain("data-medida-tesela");
  });

  it("el generador de enlaces escribe solo lo que no es de partida", () => {
    expect(enlacePared({})).toBe("/pared");
    expect(enlacePared({ zona: "3", densidad: "mosaico", tema: "claro" })).toBe("/pared?zona=3&densidad=mosaico&tema=claro");
    expect(leerParametrosPared({ densidad: "mosaico" }).densidad).toBe("mosaico");
    expect(leerParametrosPared({ densidad: "enana" }).densidad).toBe("columnas");
  });

  it("el pie lleva las tareas vencidas y las de hoy, no las de otros días", async () => {
    estacion("Caja 1");
    const hoy = Date.UTC(2026, 11, 5, 23, 0, 0) / 1000; // medianoche del 6 en Madrid
    tarea("Regar el pasillo", hoy);
    tarea("Pedir sustrato", hoy - 2 * DIA);
    tarea("Limpiar el filtro", hoy + DIA);
    tarea("Sin fecha", null);
    const html = await pintar();
    expect(html).toContain('data-tareas="2"');
    expect(html).toContain("Regar el pasillo");
    expect(html).toMatch(/data-tarea="vencida">.*Vencida: <\/strong>Pedir sustrato/);
    expect(html).not.toContain("Limpiar el filtro");
    expect(html).not.toContain("Sin fecha");
  });

  it("sin cajas lo dice", async () => {
    expect(await pintar()).toContain("Todavía no hay ninguna caja dada de alta.");
  });
});
