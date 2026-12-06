// Etiquetas con QR (src/lib/etiquetas.ts y las páginas /cultivos/<id>/etiqueta,
// /cultivos/etiquetas y /estaciones/<id>/etiqueta): formatos, la dirección que lleva el QR
// (la de la petición o la de /sistema), lo que dice cada etiqueta y que el QR pintado es el
// de esa dirección.

import { DatabaseSync } from "node:sqlite";
import type { ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { crearCultivo } from "@/lib/cultivos";
import { abrirBaseDeDatos } from "@/lib/db";
import {
  AJUSTE_DIRECCION_QR,
  DireccionInvalida,
  FORMATOS_ETIQUETA,
  MAXIMO_ETIQUETAS,
  baseQr,
  etiquetaCultivo,
  etiquetaEstacion,
  guardarDireccionQr,
  leerCopias,
  leerDireccionQr,
  leerFormatoEtiqueta,
  leerIdsEtiquetas,
  normalizarDireccionQr,
  origenDeCabeceras,
  porHoja,
} from "@/lib/etiquetas";
import { ascendencia } from "@/lib/genealogia";
import { generarQr, trazadoQr } from "@/lib/qr";

const compartida = vi.hoisted(() => ({ db: null as DatabaseSync | null, cabeceras: new Headers() }));
vi.mock("@/lib/db", async (original) => ({
  ...(await original<typeof import("@/lib/db")>()),
  db: () => compartida.db!,
}));
vi.mock("next/headers", () => ({
  cookies: async () => ({ get: () => undefined }),
  headers: async () => compartida.cabeceras,
}));
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));
vi.mock("@/lib/sesion-servidor", () => ({ exigirSesion: async () => {}, haySesion: async () => true }));
vi.mock("next/navigation", async (original) => ({
  ...(await original<typeof import("next/navigation")>()),
  usePathname: () => "/cultivos",
  useRouter: () => ({ refresh: () => {}, push: () => {}, replace: () => {} }),
}));

const ZONA = "Europe/Madrid";
// 2026-12-01 00:00 en Madrid.
const DIA1 = Date.UTC(2026, 10, 30, 23, 0) / 1000;

let db: DatabaseSync;
let caja: number;

beforeEach(() => {
  db = abrirBaseDeDatos(":memory:");
  compartida.db = db;
  compartida.cabeceras = new Headers({ host: "setops.local:3000" });
  caja = Number(
    db.prepare("INSERT INTO estaciones (mac, nombre, direccion, origen, plazas) VALUES ('AA', 'caja1', 'x', 'manual', 8)").run().lastInsertRowid,
  );
});
afterEach(() => db.close());

describe("formatos y parámetros", () => {
  it("los formatos adhesivos caben en un A4 sin separación; el recortable, con ella", () => {
    for (const f of FORMATOS_ETIQUETA) {
      expect(f.columnas * f.ancho_mm, f.id).toBeLessThanOrEqual(210);
      expect(f.filas * f.alto_mm, f.id).toBeLessThanOrEqual(297);
    }
    expect(porHoja(leerFormatoEtiqueta("adhesiva-70x37"))).toBe(24);
    expect(leerFormatoEtiqueta("lo-que-sea").id).toBe("adhesiva-70x37");
    expect(leerFormatoEtiqueta(undefined).id).toBe("adhesiva-70x37");
    expect(FORMATOS_ETIQUETA.filter((f) => f.recortable).map((f) => f.id)).toEqual(["recortable"]);
  });

  it("copias de 1 a una hoja, e ids sin repetir ni basura", () => {
    const f = leerFormatoEtiqueta("adhesiva-105x57");
    expect([leerCopias(undefined, f), leerCopias("4", f), leerCopias("0", f), leerCopias("99", f), leerCopias("x", f)]).toEqual([1, 4, 1, 10, 1]);
    expect(leerIdsEtiquetas(["3,1", "1", "", "x", "0", " 7 "])).toEqual([3, 1, 7]);
    expect(leerIdsEtiquetas(Array.from({ length: 200 }, (_, i) => String(i + 1)))).toHaveLength(MAXIMO_ETIQUETAS);
  });
});

describe("la dirección del QR", () => {
  it("se normaliza: esquema, sin barra final, sin consulta ni credenciales", () => {
    expect(normalizarDireccionQr("")).toBeNull();
    expect(normalizarDireccionQr(" 192.168.1.20:3000/ ")).toBe("http://192.168.1.20:3000");
    expect(normalizarDireccionQr("https://setops.tail1234.ts.net/setops/")).toBe("https://setops.tail1234.ts.net/setops");
    for (const mala of ["ftp://x", "http://a b", "http://u:p@x", "http://x/?a=1", "http://x/#a", `http://${"x".repeat(200)}`]) {
      expect(() => normalizarDireccionQr(mala), mala).toThrow(DireccionInvalida);
    }
  });

  it("la de /sistema manda sobre la de la petición, y vacía se quita", () => {
    expect(origenDeCabeceras(new Headers({ host: "localhost:3000" }))).toBe("http://localhost:3000");
    expect(origenDeCabeceras(new Headers({ host: "a", "x-forwarded-host": "setops.ts.net, otro", "x-forwarded-proto": "https" }))).toBe(
      "https://setops.ts.net",
    );
    expect(origenDeCabeceras(new Headers({ host: "mal<host>" }))).toBeNull();
    expect(leerDireccionQr(db)).toBeNull();
    expect(guardarDireccionQr("10.0.0.5:3000", db)).toBe("http://10.0.0.5:3000");
    expect(leerDireccionQr(db)).toBe("http://10.0.0.5:3000");
    expect(baseQr(leerDireccionQr(db), "http://localhost:3000")).toBe("http://10.0.0.5:3000");
    expect(guardarDireccionQr("  ", db)).toBeNull();
    expect(db.prepare("SELECT 1 FROM ajustes_web WHERE clave = ?").get(AJUSTE_DIRECCION_QR)).toBeUndefined();
    expect(baseQr(null, "http://localhost:3000")).toBe("http://localhost:3000");
    expect(baseQr(null, null)).toBe("");
  });

  it("la acción de /sistema la guarda o explica por qué no", async () => {
    const { guardarDireccionEtiquetas } = await import("@/app/acciones-etiquetas");
    const datos = (v: string) => {
      const f = new FormData();
      f.set("direccion", v);
      return f;
    };
    expect(await guardarDireccionEtiquetas(null, datos("ftp://x"))).toMatchObject({ ok: false, mensaje: expect.stringMatching(/http/) });
    expect(await guardarDireccionEtiquetas(null, datos("192.168.1.20:3000"))).toMatchObject({ ok: true, mensaje: expect.stringContaining("http://192.168.1.20:3000") });
    expect(leerDireccionQr(db)).toBe("http://192.168.1.20:3000");
  });
});

describe("lo que dice cada etiqueta", () => {
  it("la de un cultivo: nombre, especie, inicio, origen y su página con ?desde=qr", () => {
    const madre = crearCultivo(caja, { nombre: "Grano madre", inicio: DIA1 - 86_400 * 20 }, db);
    const c = crearCultivo(
      caja,
      { nombre: "Gírgola lote 3", especie: "Pleurotus ostreatus", inicio: DIA1, origen: { tipo: "cultivo", cultivo_id: madre.id, relacion: "division" } },
      db,
    );
    expect(etiquetaCultivo(c, ascendencia(c.id, db), "http://setops.local:3000", ZONA)).toEqual({
      clave: `cultivo-${c.id}`,
      titulo: "Gírgola lote 3",
      lineas: ["Pleurotus ostreatus", "Inicio: 1 dic 2026", "División de «Grano madre»", `Cultivo n.º ${c.id}`],
      url: `http://setops.local:3000/cultivos/${c.id}?desde=qr`,
    });
    const delLote = crearCultivo(caja, { nombre: "L", inicio: DIA1, origen: { tipo: "lote", proveedor: "Setas SL", referencia: "", fecha: null } }, db);
    expect(etiquetaCultivo(delLote, ascendencia(delLote.id, db), "", ZONA).lineas).toEqual(["Inicio: 1 dic 2026", "Lote: Setas SL", `Cultivo n.º ${delLote.id}`]);
    expect(etiquetaCultivo(delLote, ascendencia(delLote.id, db), "", ZONA).url).toBe(`/cultivos/${delLote.id}?desde=qr`);
  });

  it("la de una estación: nombre, plazas y su panel", () => {
    expect(etiquetaEstacion({ id: 4, nombre: "caja4", plazas: 1 }, "http://h")).toEqual({
      clave: "estacion-4",
      titulo: "caja4",
      lineas: ["Estación de cultivo", "1 plaza", "Estación n.º 4"],
      url: "http://h/estaciones/4",
    });
  });
});

// --- Páginas -----------------------------------------------------------------------------

type Busqueda = Record<string, string | string[]>;
const pintar = (nodo: unknown) => renderToStaticMarkup(nodo as ReactNode);

/** Los QR pintados: lo que dicen llevar y su trazado. */
function qrs(html: string): { texto: string; d: string }[] {
  return [...html.matchAll(/<svg class="codigo-qr"[^>]*data-qr="([^"]*)"[^>]*>[\s\S]*?<path class="modulos-qr" d="([^"]*)"/g)].map((m) => ({
    texto: m[1].replaceAll("&amp;", "&"),
    d: m[2],
  }));
}

async function paginaEtiquetaCultivo(id: number, busqueda: Busqueda = {}) {
  const { default: Pagina } = await import("@/app/cultivos/[id]/etiqueta/page");
  return pintar(await Pagina({ params: Promise.resolve({ id: String(id) }), searchParams: Promise.resolve(busqueda) }));
}

describe("páginas de etiquetas", () => {
  it("la de un cultivo pinta el QR de su página con la dirección de la petición", async () => {
    const c = crearCultivo(caja, { nombre: "Bloque 1", especie: "Hericium", inicio: DIA1 }, db);
    const html = await paginaEtiquetaCultivo(c.id);
    const url = `http://setops.local:3000/cultivos/${c.id}?desde=qr`;
    expect(qrs(html)).toEqual([{ texto: url, d: trazadoQr(generarQr(url)) }]);
    expect(html).toContain('data-formato="adhesiva-70x37"');
    expect(html).toMatch(/<strong class="etiqueta-titulo">Bloque 1<\/strong><span class="etiqueta-linea">Hericium<\/span>/);
    expect(html).toContain('role="img" aria-label="Código QR que abre «Bloque 1»"');
    // Las medidas van en línea solo como números; las unidades, en la hoja de estilos.
    expect(html).toMatch(/style="--ancho:70;--alto:37;--columnas:3;--filas:8"/);
    expect(html).toContain('href="/sistema#etiquetas"');
  });

  it("con copias y otro formato; con la dirección de /sistema, el QR la lleva", async () => {
    const c = crearCultivo(caja, { nombre: "Bloque 1", inicio: DIA1 }, db);
    guardarDireccionQr("https://setops.ts.net", db);
    const html = await paginaEtiquetaCultivo(c.id, { formato: "recortable", copias: "3" });
    expect(qrs(html).map((q) => q.texto)).toEqual(Array(3).fill(`https://setops.ts.net/cultivos/${c.id}?desde=qr`));
    expect(html).toContain('class="hoja-etiquetas recortable"');
    expect(html).toMatch(/<option value="recortable" selected="">/);
    expect(html).toMatch(/max="8"[^>]*name="copias" value="3"/);
  });

  it("la de una estación lleva su panel", async () => {
    const { default: Pagina } = await import("@/app/estaciones/[id]/etiqueta/page");
    const html = pintar(await Pagina({ params: Promise.resolve({ id: String(caja) }), searchParams: Promise.resolve({}) }));
    expect(qrs(html).map((q) => q.texto)).toEqual([`http://setops.local:3000/estaciones/${caja}`]);
    expect(html).toContain("<h1>Etiqueta de «caja1»</h1>");
  });

  it("la hoja de varias: sin elegir, los cultivos en curso; con ids, esos y las estaciones pedidas; en varias hojas", async () => {
    const { default: Hoja } = await import("@/app/cultivos/etiquetas/page");
    const enCurso = crearCultivo(caja, { nombre: "En curso", inicio: DIA1 }, db);
    const cerrado = crearCultivo(caja, { nombre: "Cerrado", inicio: DIA1 }, db);
    db.prepare("UPDATE cultivos SET fin = ? WHERE id = ?").run(DIA1 + 86_400, cerrado.id);
    const hoja = async (b: Busqueda) => pintar(await Hoja({ searchParams: Promise.resolve(b) }));

    let html = await hoja({});
    expect(qrs(html).map((q) => q.texto)).toEqual([`http://setops.local:3000/cultivos/${enCurso.id}?desde=qr`]);
    expect(html).toContain(`name="ids" checked="" value="${enCurso.id}"`);
    expect(html).toContain(`name="ids" value="${cerrado.id}"`);
    expect(html).not.toContain(`name="ids" checked="" value="${cerrado.id}"`);

    html = await hoja({ ids: ["", String(cerrado.id)], estaciones: String(caja) });
    expect(qrs(html).map((q) => q.texto)).toEqual([
      `http://setops.local:3000/cultivos/${cerrado.id}?desde=qr`,
      `http://setops.local:3000/estaciones/${caja}`,
    ]);

    // Nada marcado: no vuelve a proponer los en curso.
    html = await hoja({ ids: "" });
    expect(qrs(html)).toEqual([]);
    expect(html).toContain("Marca algún cultivo o alguna estación.");

    // 25 en curso, repartidos en cajas de 8 plazas.
    for (let i = 0; i < 24; i++) {
      if (i % 8 === 0) {
        caja = Number(
          db.prepare("INSERT INTO estaciones (mac, nombre, direccion, origen, plazas) VALUES (?, ?, 'x', 'manual', 8)").run(`BB${i}`, `caja-${i}`).lastInsertRowid,
        );
      }
      crearCultivo(caja, { nombre: `Bloque ${i}`, inicio: DIA1 }, db);
    }
    html = await hoja({});
    expect(qrs(html)).toHaveLength(25);
    expect(html).toContain('data-hojas="2"');
    expect(html).toContain("25 etiquetas en 2 hojas de 24.");
  });

  it("enlazadas desde la lista de cultivos, la página de un cultivo, el panel de la caja y /sistema", async () => {
    const { readFileSync } = await import("node:fs");
    const fuente = (ruta: string) => readFileSync(new URL(`../src/app/${ruta}`, import.meta.url), "utf8");
    expect(fuente("cultivos/page.tsx")).toContain('href="/cultivos/etiquetas"');
    expect(fuente("cultivos/[id]/cultivo.tsx")).toContain("href={`/cultivos/${cultivo.id}/etiqueta`}");
    expect(fuente("estaciones/[id]/panel.tsx")).toContain("href={`/estaciones/${estacion.id}/etiqueta`}");
    expect(fuente("sistema/page.tsx")).toContain('<section id="etiquetas" data-seccion-sistema="etiquetas">');
  });
});
