// Diario con galería, comparación de fotos y búsqueda (src/lib/diario.ts y
// src/lib/diario-filtro.ts): el filtro de la URL, la búsqueda en el servidor, las etiquetas
// (y que sirvan de hito de una receta), las miniaturas, el orden y las fases de la galería,
// el clima de cada foto y las páginas (pestaña Diario de un cultivo y /cultivos/diario).

import type { DatabaseSync } from "node:sqlite";
import { createElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { abrirBaseDeDatos } from "@/lib/db";
import { anotar, crearCultivo, eliminarAnotacion, moverCultivo, CultivoInvalido } from "@/lib/cultivos";
import {
  FILTRO_VACIO,
  EtiquetaInvalida,
  alternarComparacion,
  describirFiltro,
  hayFiltro,
  leerComparacion,
  leerEtiquetas,
  leerFiltroDiario,
  normalizarEtiqueta,
  parametrosFiltro,
  type FiltroDiario,
} from "@/lib/diario-filtro";
import { buscarAnotaciones, climaEnMomento, etiquetasDe, etiquetasUsadas, galeriaDeCultivo, sinTildes, textoClima } from "@/lib/diario";
import { anotarConFotos, emparejarMiniaturas, fotosDeCultivo, validarFotos } from "@/lib/fotos";
import { LADO_MINIATURA_GALERIA_PX, MAX_BYTES_MINIATURA } from "@/lib/fotos-formato";
import { leerFotoEnTamano } from "@/lib/fotos-tamanos";
import { cumpleHito } from "@/lib/transiciones";
import { TIPOS_ANOTACION } from "@/lib/cultivos";
import { sugerenciasEtiquetas } from "@/app/componentes/campo-etiquetas";
import { altFoto, pasar } from "@/app/componentes/galeria-diario";

const compartida = vi.hoisted(() => ({ db: null as DatabaseSync | null }));
vi.mock("@/lib/db", async (original) => ({
  ...(await original<typeof import("@/lib/db")>()),
  db: () => compartida.db!,
}));
vi.mock("next/headers", () => ({ cookies: async () => ({ get: () => undefined }) }));
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));
vi.mock("next/navigation", async (original) => ({
  ...(await original<typeof import("next/navigation")>()),
  usePathname: () => "/",
  useRouter: () => ({ refresh: () => {}, push: () => {}, replace: () => {} }),
}));

const ZONA = "Europe/Madrid";
const DIA = 86_400;
// 1 de enero de 2026 a las 10:00 en Madrid.
const INICIO = Date.UTC(2026, 0, 1, 9, 0) / 1000;

const b64 = (s: string) => new Uint8Array(Buffer.from(s, "base64"));
// PNG de verdad de 3 × 2 píxeles (como en tests/fotos.test.ts).
const PNG = b64("iVBORw0KGgoAAAANSUhEUgAAAAMAAAACCAIAAAASFvFNAAAAFUlEQVR4nGM8UaHBwMDAwMDAxAADABosAWwXscVVAAAAAElFTkSuQmCC");

/** Un PNG con las medidas que se digan en la cabecera (basta para `reconocerImagen`). */
function pngDe(ancho: number, alto: number): Uint8Array {
  const b = new Uint8Array(PNG);
  new DataView(b.buffer).setUint32(16, ancho);
  new DataView(b.buffer).setUint32(20, alto);
  return b;
}

let db: DatabaseSync;
let caja: number;
let otraCaja: number;
let cultivo: number;

function nuevaCaja(mac: string, nombre: string): number {
  return Number(
    db
      .prepare("INSERT INTO estaciones (mac, nombre, direccion, origen) VALUES (?, ?, 'x', 'manual')")
      .run(mac, nombre).lastInsertRowid,
  );
}

beforeEach(() => {
  db = abrirBaseDeDatos(":memory:");
  compartida.db = db;
  caja = nuevaCaja("AA:BB:CC:DD:EE:01", "caja1");
  otraCaja = nuevaCaja("AA:BB:CC:DD:EE:02", "caja2");
  cultivo = crearCultivo(caja, { nombre: "Gírgola", inicio: INICIO }, db).id;
});
afterEach(() => {
  db.close();
  compartida.db = null;
});

const filtro = (cambios: Partial<FiltroDiario>): FiltroDiario => ({ ...FILTRO_VACIO, ...cambios });

describe("filtro del diario en la URL", () => {
  it("lee tipos, texto, fechas, fotos, etiqueta y cultivo, e ignora lo que no vale", () => {
    expect(
      leerFiltroDiario({
        tipo: ["incidencia", "nota,raro", "incidencia"],
        q: "  moho   verde ",
        desde: "2026-01-01",
        hasta: "2026-02-30",
        fotos: "1",
        etiqueta: " #Primordios ",
        cultivo: "7",
      }),
    ).toEqual({
      tipos: ["nota", "incidencia"],
      texto: "moho verde",
      desde: "2026-01-01",
      hasta: "",
      soloFotos: true,
      etiqueta: "primordios",
      cultivo: 7,
    });
    expect(leerFiltroDiario({})).toEqual(FILTRO_VACIO);
    expect(leerFiltroDiario({ cultivo: "x", fotos: "si", q: "a".repeat(300) })).toMatchObject({
      cultivo: null,
      soloFotos: false,
      texto: "a".repeat(100),
    });
  });

  it("unas fechas al revés se entienden como el mismo intervalo", () => {
    expect(leerFiltroDiario({ desde: "2026-03-01", hasta: "2026-01-01" })).toMatchObject({ desde: "2026-01-01", hasta: "2026-03-01" });
  });

  it("los parámetros salen en un orden fijo y vuelven a leerse igual", () => {
    const f = leerFiltroDiario({ q: "moho", tipo: ["incidencia", "nota"], fotos: "1", desde: "2026-01-01" });
    const p = parametrosFiltro(f);
    expect(p.toString()).toBe("tipo=nota&tipo=incidencia&q=moho&desde=2026-01-01&fotos=1");
    expect(leerFiltroDiario(Object.fromEntries([...new Set(p.keys())].map((k) => [k, p.getAll(k)])))).toEqual(f);
    expect(hayFiltro(f)).toBe(true);
    expect(hayFiltro(filtro({ cultivo: 3 }))).toBe(false);
    expect(describirFiltro(f, TIPOS_ANOTACION)).toBe("nota o incidencia, con «moho», con fotos, desde el 2026-01-01");
  });

  it("la comparación lleva como mucho dos ids distintos y el enlace las alterna", () => {
    expect(leerComparacion("12,40,7")).toEqual([12, 40]);
    expect(leerComparacion("12,12,x,40")).toEqual([12, 40]);
    expect(leerComparacion(undefined)).toEqual([]);
    expect(alternarComparacion([], 5)).toEqual([5]);
    expect(alternarComparacion([5], 9)).toEqual([5, 9]);
    expect(alternarComparacion([5, 9], 9)).toEqual([5]);
    expect(alternarComparacion([5, 9], 11)).toEqual([5, 11]);
  });
});

describe("etiquetas", () => {
  it("se normalizan, no se repiten y tienen límites", () => {
    expect(normalizarEtiqueta("  #Primordios   Grandes ")).toBe("primordios grandes");
    expect(leerEtiquetas("Riego, primordios,riego ,, #Contaminación")).toEqual(["riego", "primordios", "contaminación"]);
    expect(leerEtiquetas(undefined)).toEqual([]);
    expect(() => leerEtiquetas("a".repeat(31))).toThrow(EtiquetaInvalida);
    expect(() => leerEtiquetas(Array.from({ length: 9 }, (_, i) => `e${i}`).join(","))).toThrow(/como mucho 8/);
  });

  it("se guardan con la anotación, salen por orden y las de la papelera no cuentan como usadas", () => {
    const a = anotar(cultivo, { tipo: "nota", texto: "Salen", etiquetas: ["Primordios", "riego"] }, db);
    const b = anotar(cultivo, { tipo: "incidencia", texto: "Mancha", etiquetas: ["contaminación", "primordios"] }, db);
    expect(etiquetasDe([a.id, b.id], db)).toEqual(
      new Map([
        [a.id, ["primordios", "riego"]],
        [b.id, ["contaminación", "primordios"]],
      ]),
    );
    expect(etiquetasUsadas(db)).toEqual([
      { etiqueta: "primordios", veces: 2 },
      { etiqueta: "contaminación", veces: 1 },
      { etiqueta: "riego", veces: 1 },
    ]);
    eliminarAnotacion(b.id, db);
    expect(etiquetasUsadas(db).map((e) => e.etiqueta)).toEqual(["primordios", "riego"]);
    expect(() => anotar(cultivo, { tipo: "nota", texto: "x", etiquetas: ["b".repeat(40)] }, db)).toThrow(CultivoInvalido);
  });

  it("el autocompletado completa la última que se escribe con las que faltan", () => {
    const usadas = ["primordios", "riego", "contaminación"];
    expect(sugerenciasEtiquetas("", usadas)).toEqual(usadas);
    expect(sugerenciasEtiquetas("pri", usadas)).toEqual(["primordios"]);
    expect(sugerenciasEtiquetas("primordios, ", usadas)).toEqual(["primordios, riego", "primordios, contaminación"]);
    expect(sugerenciasEtiquetas("primordios,co", usadas)).toEqual(["primordios, contaminación"]);
  });

  it("una etiqueta cumple la marca del hito de una receta aunque el texto no la diga", () => {
    const hito = { tipo: null, marca: "Primordios" };
    expect(cumpleHito(hito, { tipo: "nota", texto: "Han salido", etiquetas: ["primordios"] })).toBe(true);
    expect(cumpleHito(hito, { tipo: "nota", texto: "Han salido", etiquetas: ["riego"] })).toBe(false);
    expect(cumpleHito(hito, { tipo: "nota", texto: "Primordios por fin" })).toBe(true);
    expect(cumpleHito({ tipo: "cosecha", marca: "primordios" }, { tipo: "nota", texto: "", etiquetas: ["primordios"] })).toBe(false);
  });
});

describe("búsqueda en el diario", () => {
  function sembrar() {
    const c2 = crearCultivo(otraCaja, { nombre: "Shiitake", inicio: INICIO }, db).id;
    const n1 = anotar(cultivo, { tipo: "nota", texto: "Todo bien", ts: INICIO + DIA }, db);
    const i1 = anotar(cultivo, { tipo: "incidencia", texto: "Contaminación verde en la esquina", ts: INICIO + 3 * DIA }, db);
    const i2 = anotar(c2, { tipo: "incidencia", texto: "Mosquitas", ts: INICIO + 40 * DIA, etiquetas: ["plaga"] }, db);
    const f1 = anotarConFotos(cultivo, { tipo: "nota", texto: "Foto del bloque", ts: INICIO + 5 * DIA, etiquetas: ["primordios"] }, [{ nombre: "a.png", bytes: PNG }], db);
    const borrada = anotar(cultivo, { tipo: "incidencia", texto: "Contaminación borrada", ts: INICIO + 6 * DIA }, db);
    eliminarAnotacion(borrada.id, db);
    return { c2, n1, i1, i2, f1 };
  }
  const ids = (f: FiltroDiario) => buscarAnotaciones(f, ZONA, {}, db).anotaciones.map((a) => a.id);

  it("por tipo, de la más reciente a la más antigua, sin las de la papelera", () => {
    const s = sembrar();
    expect(ids(filtro({ tipos: ["incidencia"] }))).toEqual([s.i2.id, s.i1.id]);
    expect(ids(filtro({ tipos: ["incidencia"], cultivo }))).toEqual([s.i1.id]);
    expect(ids(FILTRO_VACIO)).toEqual([s.i2.id, s.f1.id, s.i1.id, s.n1.id]);
  });

  it("por texto sin mayúsculas ni tildes, también en las etiquetas", () => {
    const s = sembrar();
    expect(sinTildes("Contaminación")).toBe("contaminacion");
    expect(ids(filtro({ texto: "CONTAMINACION" }))).toEqual([s.i1.id]);
    expect(ids(filtro({ texto: "primord" }))).toEqual([s.f1.id]);
    expect(ids(filtro({ texto: "nada de esto" }))).toEqual([]);
    // Los comodines de LIKE no lo son aquí.
    expect(ids(filtro({ texto: "%" }))).toEqual([]);
  });

  it("por fechas de calendario de la zona, con los dos extremos incluidos", () => {
    const s = sembrar();
    expect(ids(filtro({ desde: "2026-01-04", hasta: "2026-01-06" }))).toEqual([s.f1.id, s.i1.id]);
    expect(ids(filtro({ hasta: "2026-01-02" }))).toEqual([s.n1.id]);
    expect(ids(filtro({ desde: "2026-02-01" }))).toEqual([s.i2.id]);
  });

  it("solo con fotos, por etiqueta, y con el total aunque se corte", () => {
    const s = sembrar();
    const conFotos = buscarAnotaciones(filtro({ soloFotos: true }), ZONA, {}, db).anotaciones;
    expect(conFotos.map((a) => a.id)).toEqual([s.f1.id]);
    expect(conFotos[0].fotos).toHaveLength(1);
    expect(conFotos[0].etiquetas).toEqual(["primordios"]);
    expect(conFotos[0].cultivo_nombre).toBe("Gírgola");
    expect(ids(filtro({ etiqueta: "plaga" }))).toEqual([s.i2.id]);
    const corta = buscarAnotaciones(FILTRO_VACIO, ZONA, { limite: 2 }, db);
    expect(corta.total).toBe(4);
    expect(corta.anotaciones).toHaveLength(2);
  });
});

describe("miniaturas", () => {
  it("se emparejan por orden solo si vienen tantas como fotos y son imágenes pequeñas de verdad", () => {
    const fotos = validarFotos([
      { nombre: "a", bytes: PNG },
      { nombre: "b", bytes: PNG },
    ]);
    const buena = { nombre: "m", bytes: pngDe(LADO_MINIATURA_GALERIA_PX, 270) };
    expect(emparejarMiniaturas(fotos, [buena]).every((f) => !f.miniatura)).toBe(true);
    const pares = emparejarMiniaturas(fotos, [buena, { nombre: "texto", bytes: new TextEncoder().encode("hola") }]);
    expect(pares[0].miniatura?.ancho).toBe(LADO_MINIATURA_GALERIA_PX);
    expect(pares[1].miniatura).toBeUndefined();
    const grande = emparejarMiniaturas([fotos[0]], [{ nombre: "g", bytes: pngDe(1600, 1200) }]);
    expect(grande[0].miniatura).toBeUndefined();
    const pesada = new Uint8Array(MAX_BYTES_MINIATURA + 1);
    pesada.set(pngDe(100, 100));
    expect(emparejarMiniaturas([fotos[0]], [{ nombre: "p", bytes: pesada }])[0].miniatura).toBeUndefined();
  });

  it("se guardan con la foto y se sirven en su lugar; sin ella, la original", async () => {
    const mini = pngDe(300, 200);
    const con = anotarConFotos(cultivo, { tipo: "nota", texto: "con" }, [{ nombre: "a", bytes: PNG }], db, [{ nombre: "m", bytes: mini }]);
    const sin = anotarConFotos(cultivo, { tipo: "nota", texto: "sin" }, [{ nombre: "b", bytes: PNG }], db);
    const fotoCon = fotosDeCultivo(cultivo, db).get(con.id)![0];
    const fotoSin = fotosDeCultivo(cultivo, db).get(sin.id)![0];
    expect(fotoCon.con_miniatura).toBe(1);
    expect(fotoSin.con_miniatura).toBe(0);
    const miniatura = (id: number) => leerFotoEnTamano(id, "miniatura", db, async () => null);
    expect(Buffer.from((await miniatura(fotoCon.id))!.datos).equals(Buffer.from(mini))).toBe(true);
    expect(Buffer.from((await miniatura(fotoSin.id))!.datos).equals(Buffer.from(PNG))).toBe(true);
    eliminarAnotacion(con.id, db);
    expect(await miniatura(fotoCon.id)).toBeNull();
  });

  it("la ruta la sirve con ?miniatura=1", async () => {
    const mini = pngDe(300, 200);
    const a = anotarConFotos(cultivo, { tipo: "nota", texto: "con" }, [{ nombre: "a", bytes: PNG }], db, [{ nombre: "m", bytes: mini }]);
    const id = String(fotosDeCultivo(cultivo, db).get(a.id)![0].id);
    const { GET } = await import("@/app/cultivos/fotos/[id]/route");
    const r = await GET(new Request(`http://setops.local/cultivos/fotos/${id}?miniatura=1`), { params: Promise.resolve({ id }) });
    expect(r.status).toBe(200);
    expect(r.headers.get("Content-Type")).toBe("image/png");
    expect(r.headers.get("Content-Disposition")).toContain("-miniatura.png");
    expect(Buffer.from(await r.arrayBuffer()).equals(Buffer.from(mini))).toBe(true);
    const original = await GET(new Request(`http://setops.local/cultivos/fotos/${id}`), { params: Promise.resolve({ id }) });
    expect(Buffer.from(await original.arrayBuffer()).equals(Buffer.from(PNG))).toBe(true);
  });
});

describe("galería de un cultivo", () => {
  function foto(ts: number, texto: string, tipo: "nota" | "fase" | "cosecha" | "incidencia" = "nota", n = 1) {
    return anotarConFotos(
      cultivo,
      { tipo, texto, ts },
      Array.from({ length: n }, (_, i) => ({ nombre: `${i}.png`, bytes: PNG })),
      db,
    );
  }

  it("ordena por el momento de la anotación (y dentro, por subida), con su día y su fase", () => {
    const tarde = foto(INICIO + 12 * DIA, "Primordios", "nota", 2);
    const pronto = foto(INICIO + 5 * DIA, "Micelio a medias");
    anotar(cultivo, { tipo: "fase", texto: "Fructificación", ts: INICIO + 10 * DIA }, db);
    const borrada = foto(INICIO + 11 * DIA, "Borrada");
    eliminarAnotacion(borrada.id, db);
    const g = galeriaDeCultivo({ id: cultivo, estacion_id: caja, inicio: INICIO, fin: null }, ZONA, INICIO + 20 * DIA, db);
    expect(g.fotos.map((f) => [f.anotacion_id, f.dia, f.fase])).toEqual([
      [pronto.id, 5, "Inicio"],
      [tarde.id, 12, "Fructificación"],
      [tarde.id, 12, "Fructificación"],
    ]);
    expect(g.fotos[1].id).toBeLessThan(g.fotos[2].id);
    expect(g.grupos.map((x) => [x.fase, x.fotos.length])).toEqual([
      ["Inicio", 1],
      ["Fructificación", 2],
    ]);
    expect(g.fotos[1].texto).toBe("Primordios");
  });

  it("una foto de después del cierre va en la última fase y una de antes del inicio, en la primera", () => {
    foto(INICIO - DIA, "Antes");
    foto(INICIO + 30 * DIA, "Después");
    anotar(cultivo, { tipo: "fase", texto: "Fructificación", ts: INICIO + 10 * DIA }, db);
    const g = galeriaDeCultivo({ id: cultivo, estacion_id: caja, inicio: INICIO, fin: INICIO + 20 * DIA }, ZONA, INICIO + 40 * DIA, db);
    expect(g.fotos.map((f) => f.fase)).toEqual(["Inicio", "Fructificación"]);
  });

  it("sin fotos, vacía", () => {
    anotar(cultivo, { tipo: "nota", texto: "sin foto" }, db);
    expect(galeriaDeCultivo({ id: cultivo, estacion_id: caja, inicio: INICIO, fin: null }, ZONA, INICIO + DIA, db)).toEqual({ fotos: [], grupos: [] });
  });

  it("textos del visor: alternativo y paso sin salirse", () => {
    expect(altFoto({ dia: 5, fase: "Incubación", tipo: "Nota", texto: "Medio bloque" })).toBe("Día 5, Incubación: nota, «Medio bloque»");
    expect(pasar(0, 3, -1)).toBe(0);
    expect(pasar(2, 3, 1)).toBe(2);
    expect(pasar(1, 3, 1)).toBe(2);
  });
});

describe("clima en el momento de una foto", () => {
  const lectura = (estacion: number, ts: number, hr: number, t: number, co2: number) =>
    db
      .prepare("INSERT INTO lecturas (estacion_id, ts, humedad_pct, temperatura_c, co2_ppm) VALUES (?, ?, ?, ?, ?)")
      .run(estacion, ts, hr, t, co2);

  it("toma la lectura más cercana de la caja en la que estaba, a menos de 15 minutos", () => {
    const t = INICIO + 2 * DIA;
    lectura(caja, t - 600, 80, 20, 500);
    lectura(caja, t + 120, 88, 21.5, 720);
    lectura(otraCaja, t, 50, 30, 400);
    expect(climaEnMomento({ id: cultivo, estacion_id: caja }, t, db)).toEqual({
      humedad: 88,
      temperatura: 21.5,
      co2: 720,
      ts: t + 120,
      media_hora: false,
    });
    expect(textoClima(climaEnMomento({ id: cultivo, estacion_id: caja }, t, db))).toBe("88 % de humedad · 21,5 °C · 720 ppm de CO₂");
    expect(climaEnMomento({ id: cultivo, estacion_id: caja }, t + 3 * 3600, db)).toBeNull();
  });

  it("tras un traslado, la de la caja nueva; sin lecturas por minuto, la media de la hora", () => {
    const traslado = INICIO + 5 * DIA;
    moverCultivo(cultivo, otraCaja, traslado, db, traslado);
    const t = traslado + DIA;
    lectura(caja, t, 50, 30, 400);
    lectura(otraCaja, t + 60, 90, 19, 800);
    expect(climaEnMomento({ id: cultivo, estacion_id: otraCaja }, t, db)?.humedad).toBe(90);
    expect(climaEnMomento({ id: cultivo, estacion_id: otraCaja }, traslado - DIA, db)).toBeNull();
    const hora = Math.floor((t + 10 * DIA) / 3600) * 3600;
    // Los contadores de las demás columnas, a 0: solo importan las tres medias.
    const columnas = (db.prepare("PRAGMA table_info(lecturas_hora)").all() as { name: string; notnull: number }[])
      .filter((c) => c.notnull === 1 && c.name.endsWith("_n"))
      .map((c) => c.name);
    const valores: Record<string, number> = Object.fromEntries(columnas.map((c) => [c, 0]));
    Object.assign(valores, { estacion_id: otraCaja, hora, minutos: 60, temperatura_c_media: 20, humedad_pct_media: 85, co2_ppm_media: 650 });
    const nombres = Object.keys(valores);
    db.prepare(`INSERT INTO lecturas_hora (${nombres.join(", ")}) VALUES (${nombres.map(() => "?").join(", ")})`).run(
      ...nombres.map((n) => valores[n]),
    );
    expect(climaEnMomento({ id: cultivo, estacion_id: otraCaja }, hora + 1800, db)).toEqual({
      humedad: 85,
      temperatura: 20,
      co2: 650,
      ts: hora,
      media_hora: true,
    });
  });
});

describe("páginas", () => {
  type Busqueda = Record<string, string | string[] | undefined>;

  async function pestanaDiario(busqueda: Busqueda = {}, pagina: "diario" | "fotos" = "diario"): Promise<string> {
    const { DetalleCultivo } = await import("@/app/cultivos/[id]/cultivo");
    const nodo = (await DetalleCultivo({
      params: Promise.resolve({ id: String(cultivo) }),
      searchParams: Promise.resolve(busqueda),
      pagina,
    })) as ReactNode;
    return renderToStaticMarkup(createElement("div", null, nodo));
  }

  async function diarioDeTodos(busqueda: Busqueda = {}): Promise<string> {
    const { default: Pagina } = await import("@/app/cultivos/diario/page");
    return renderToStaticMarkup((await Pagina({ searchParams: Promise.resolve(busqueda) })) as ReactNode as never);
  }

  const pestanaFotos = (busqueda: Busqueda = {}) => pestanaDiario(busqueda, "fotos");

  it("la pestaña Fotos tiene la galería por fases, a buen tamaño y con enlaces a la original; Diario, las anotaciones", async () => {
    const ahora = Math.floor(Date.now() / 1000);
    db.prepare("UPDATE cultivos SET inicio = ? WHERE id = ?").run(ahora - 20 * DIA, cultivo);
    anotarConFotos(cultivo, { tipo: "nota", texto: "Micelio", ts: ahora - 15 * DIA }, [{ nombre: "a", bytes: PNG }], db);
    anotar(cultivo, { tipo: "fase", texto: "Fructificación", ts: ahora - 10 * DIA }, db);
    anotarConFotos(cultivo, { tipo: "nota", texto: "Primordios", ts: ahora - 8 * DIA, etiquetas: ["primordios"] }, [{ nombre: "b", bytes: PNG }], db);
    const fotos = await pestanaFotos();
    expect(fotos).toContain('id="galeria"');
    expect(fotos).toContain('data-galeria="2"');
    expect([...fotos.matchAll(/data-fase="([^"]+)"/g)].map((m) => m[1])).toEqual(["Inicio", "Fructificación"]);
    expect([...fotos.matchAll(/data-dia="(\d+)"/g)].map((m) => Number(m[1]))).toEqual([5, 12]);
    // Cada foto con sus tamaños en srcset, para que el navegador cargue el que le basta.
    expect(fotos).toMatch(/src="\/cultivos\/fotos\/\d+\?tam=miniatura" srcSet="\/cultivos\/fotos\/\d+\?tam=miniatura \d+w" sizes="[^"]+"[^>]*loading="lazy"/);
    expect(fotos).toMatch(/<a[^>]*href="\/cultivos\/fotos\/\d+"/);
    // «Hacer una foto» en un toque, con la cámara trasera del móvil.
    expect(fotos).toMatch(/<form[^>]*data-foto-rapida="sin-js"[\s\S]*?capture="environment"/);
    // La portada: sin elegir, la más reciente; cada foto ofrece «Portada».
    expect(fotos).toContain('data-portada="reciente"');
    expect(fotos.match(/data-elegir-portada=/g)).toHaveLength(2);
    expect(fotos).not.toContain('id="anotacion-');
    const html = await pestanaDiario();
    expect(html).not.toContain('id="galeria"');
    expect(html).toMatch(/src="\/cultivos\/fotos\/\d+\?miniatura=1"[^>]*loading="lazy"/);
    // Las etiquetas de la anotación, como enlaces que filtran el diario.
    expect(html).toContain('data-etiquetas="primordios"');
    expect(html).toContain(`href="/cultivos/${cultivo}/diario?etiqueta=primordios#diario"`);
    // Y el formulario de búsqueda, con la etiqueta en el selector.
    expect(html).toContain("data-filtro-diario");
    expect(html).toContain('<option value="primordios">primordios</option>');
  });

  it("con ?comparar= de dos fotos del cultivo, las pone frente a frente; con una, pide la otra", async () => {
    const ahora = Math.floor(Date.now() / 1000);
    db.prepare("UPDATE cultivos SET inicio = ? WHERE id = ?").run(ahora - 20 * DIA, cultivo);
    const a = anotarConFotos(cultivo, { tipo: "nota", texto: "Día 5", ts: ahora - 15 * DIA }, [{ nombre: "a", bytes: PNG }], db);
    const b = anotarConFotos(cultivo, { tipo: "nota", texto: "Día 12", ts: ahora - 8 * DIA }, [{ nombre: "b", bytes: PNG }], db);
    const fa = fotosDeCultivo(cultivo, db).get(a.id)![0].id;
    const fb = fotosDeCultivo(cultivo, db).get(b.id)![0].id;
    const dos = await pestanaFotos({ comparar: `${fb},${fa}` });
    expect(dos).toContain(`data-comparar-fotos="${fa},${fb}"`);
    expect(dos).toContain("Día 5 frente a día 12");
    expect(dos).toContain("7 días después");
    const una = await pestanaFotos({ comparar: String(fa) });
    expect(una).toContain("data-comparar-falta");
    expect(una).toContain(`href="/cultivos/${cultivo}/fotos?comparar=${fa},${fb}#galeria"`);
    // Una foto de otro cultivo no se compara.
    const otro = crearCultivo(otraCaja, { nombre: "Otro", inicio: ahora - DIA }, db).id;
    const ajena = anotarConFotos(otro, { tipo: "nota", texto: "ajena" }, [{ nombre: "c", bytes: PNG }], db);
    const fc = fotosDeCultivo(otro, db).get(ajena.id)![0].id;
    expect(await pestanaFotos({ comparar: `${fa},${fc}` })).not.toContain("data-comparar-fotos");
  });

  it("el diario se filtra por tipo y por texto, y lo dice", async () => {
    anotar(cultivo, { tipo: "nota", texto: "Riego normal" }, db);
    const i = anotar(cultivo, { tipo: "incidencia", texto: "Moho verde" }, db);
    const html = await pestanaDiario({ tipo: "incidencia", q: "moho" });
    expect(html).toContain('data-resultado-busqueda="1"');
    expect(html).toContain(`id="anotacion-${i.id}"`);
    expect(html).not.toContain("Riego normal");
    expect(html).toContain('checked="" value="incidencia"');
    expect(html).toContain("1 anotación (incidencia, con «moho»).");
    expect(html).toContain("data-quitar-filtro");
  });

  it("/cultivos/diario busca en todos los cultivos, con el cultivo como filtro", async () => {
    const otro = crearCultivo(otraCaja, { nombre: "Shiitake", inicio: INICIO }, db).id;
    anotar(cultivo, { tipo: "incidencia", texto: "Moho en Gírgola", ts: INICIO + DIA }, db);
    anotar(otro, { tipo: "incidencia", texto: "Moho en Shiitake", ts: INICIO + 2 * DIA }, db);
    anotar(otro, { tipo: "nota", texto: "Bien", ts: INICIO + 3 * DIA }, db);
    const todas = await diarioDeTodos({ tipo: "incidencia" });
    expect(todas).toContain('data-resultado-busqueda="2"');
    expect(todas).toContain("Moho en Gírgola");
    expect(todas).toContain("Moho en Shiitake");
    expect(todas).not.toContain(">Bien<");
    const uno = await diarioDeTodos({ tipo: "incidencia", cultivo: String(otro) });
    expect(uno).toContain('data-resultado-busqueda="1"');
    expect(uno).toContain("1 anotación (incidencia, de «Shiitake»).");
    expect(await diarioDeTodos()).toContain('data-resultado-busqueda="3"');
  });
});
