// Foto de portada de un cultivo (src/lib/fotos.ts: `portadaDeCultivo`, `elegirPortada`, la
// acción `ponerPortada`), los tamaños de cada foto que genera el servidor
// (src/lib/fotos-tamanos.ts, `?tam=` en /cultivos/fotos/<id>) y la portada en la tarjeta del
// panel de inicio y en el informe.

import type { DatabaseSync } from "node:sqlite";
import { createElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import sharp from "sharp";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { abrirBaseDeDatos } from "@/lib/db";
import { anotar, crearCultivo, eliminarAnotacion } from "@/lib/cultivos";
import { FotoInvalida, anotarConFotos, eliminarFoto, elegirPortada, fotosDeCultivo, portadaDeCultivo } from "@/lib/fotos";
import { TAMANOS_FOTO, reconocerImagen, srcsetFoto, urlFoto } from "@/lib/fotos-formato";
import { leerFotoEnTamano, type Reductor } from "@/lib/fotos-tamanos";
import { informeCultivo } from "@/lib/informe-cultivo";

const compartida = vi.hoisted(() => ({ db: null as DatabaseSync | null, avisos: [] as { texto: string; error?: boolean }[] }));
vi.mock("@/lib/db", async (original) => ({
  ...(await original<typeof import("@/lib/db")>()),
  db: () => compartida.db!,
}));
vi.mock("next/headers", () => ({ cookies: async () => ({ get: () => undefined, set: () => {}, delete: () => {} }) }));
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));
vi.mock("@/lib/sesion-servidor", () => ({
  exigirSesion: async () => {},
  haySesion: async () => true,
  respuestaSinSesion: () => new Response(null, { status: 401 }),
}));
vi.mock("@/lib/aviso-servidor", () => ({
  ponerAviso: async (a: { texto: string; error?: boolean }) => void compartida.avisos.push(a),
  quitarAviso: async () => {},
}));

const ZONA = "Europe/Madrid";
const DIA = 86_400;
const AHORA = Math.floor(Date.now() / 1000);

const b64 = (s: string) => new Uint8Array(Buffer.from(s, "base64"));
// PNG de verdad de 3 × 2 píxeles.
const PNG = b64("iVBORw0KGgoAAAANSUhEUgAAAAMAAAACCAIAAAASFvFNAAAAFUlEQVR4nGM8UaHBwMDAwMDAxAADABosAWwXscVVAAAAAElFTkSuQmCC");

/** Un JPEG de verdad de ese tamaño, con algo de detalle para que no comprima a nada. */
async function jpeg(ancho: number, alto: number): Promise<Uint8Array> {
  const ruido = Buffer.alloc(ancho * alto * 3);
  for (let i = 0; i < ruido.length; i++) ruido[i] = (i * 2654435761) >>> 24;
  const b = await sharp(ruido, { raw: { width: ancho, height: alto, channels: 3 } }).jpeg({ quality: 90 }).toBuffer();
  return new Uint8Array(b);
}

let db: DatabaseSync;
let caja: number;
let cultivo: number;

beforeEach(() => {
  db = abrirBaseDeDatos(":memory:");
  compartida.db = db;
  compartida.avisos = [];
  caja = Number(
    db.prepare("INSERT INTO estaciones (mac, nombre, direccion, origen) VALUES ('AA:BB:CC:DD:EE:01', 'caja1', 'x', 'manual')").run()
      .lastInsertRowid,
  );
  cultivo = crearCultivo(caja, { nombre: "Gírgola", inicio: AHORA - 20 * DIA }, db).id;
});
afterEach(() => {
  db.close();
  compartida.db = null;
});

/** Una anotación con una foto, y el id de la foto. */
function conFoto(ts: number, texto = "foto", bytes: Uint8Array = PNG, enCultivo = cultivo): { anotacion: number; foto: number } {
  const a = anotarConFotos(enCultivo, { tipo: "nota", texto, ts }, [{ nombre: "a", bytes }], db);
  return { anotacion: a.id, foto: fotosDeCultivo(enCultivo, db).get(a.id)![0].id };
}

describe("foto de portada", () => {
  it("sin fotos no hay; sin elegir, es la más reciente; elegida, esa hasta que se quita", () => {
    expect(portadaDeCultivo(cultivo, db)).toBeNull();
    const vieja = conFoto(AHORA - 10 * DIA, "primordios");
    const nueva = conFoto(AHORA - 2 * DIA, "cosecha");
    anotar(cultivo, { tipo: "nota", texto: "sin foto", ts: AHORA - DIA }, db);
    expect(portadaDeCultivo(cultivo, db)).toMatchObject({ id: nueva.foto, elegida: false, texto: "cosecha" });
    elegirPortada(cultivo, vieja.foto, db);
    expect(portadaDeCultivo(cultivo, db)).toMatchObject({ id: vieja.foto, elegida: true, ts: AHORA - 10 * DIA });
    // Una foto más nueva no la cambia.
    conFoto(AHORA - 3600);
    expect(portadaDeCultivo(cultivo, db)?.id).toBe(vieja.foto);
    elegirPortada(cultivo, null, db);
    expect(portadaDeCultivo(cultivo, db)).toMatchObject({ elegida: false });
    expect(portadaDeCultivo(cultivo, db)?.id).not.toBe(vieja.foto);
  });

  it("no vale una foto de otro cultivo ni una de la papelera; si su anotación va a la papelera o se borra, vuelve la más reciente", () => {
    const otro = crearCultivo(caja, { nombre: "Otro", inicio: AHORA - DIA }, db).id;
    const ajena = conFoto(AHORA - DIA, "ajena", PNG, otro);
    expect(() => elegirPortada(cultivo, ajena.foto, db)).toThrow(FotoInvalida);
    expect(() => elegirPortada(cultivo, Number.NaN, db)).toThrow(FotoInvalida);
    expect(() => elegirPortada(9999, null, db)).toThrow(FotoInvalida);

    const vieja = conFoto(AHORA - 10 * DIA);
    const nueva = conFoto(AHORA - 2 * DIA);
    elegirPortada(cultivo, vieja.foto, db);
    eliminarAnotacion(vieja.anotacion, db);
    expect(portadaDeCultivo(cultivo, db)).toMatchObject({ id: nueva.foto, elegida: false });
    expect(() => elegirPortada(cultivo, vieja.foto, db)).toThrow(FotoInvalida);

    elegirPortada(cultivo, nueva.foto, db);
    eliminarFoto(nueva.foto, db);
    // La clave foránea la deja en NULL.
    expect((db.prepare("SELECT foto_portada FROM cultivos WHERE id = ?").get(cultivo) as { foto_portada: number | null }).foto_portada).toBeNull();
    expect(portadaDeCultivo(cultivo, db)).toBeNull();
  });

  it("la acción la elige y la quita, con su aviso; una que no vale solo avisa del error", async () => {
    const { ponerPortada } = await import("@/app/cultivos/acciones");
    const vieja = conFoto(AHORA - 10 * DIA);
    conFoto(AHORA - DIA);
    const datos = (foto: string) => {
      const d = new FormData();
      d.set("cultivo", String(cultivo));
      d.set("foto", foto);
      return d;
    };
    await ponerPortada(datos(String(vieja.foto)));
    expect(portadaDeCultivo(cultivo, db)).toMatchObject({ id: vieja.foto, elegida: true });
    expect(compartida.avisos.at(-1)).toEqual({ texto: "Foto de portada elegida." });
    await ponerPortada(datos("123456"));
    expect(compartida.avisos.at(-1)).toEqual({ texto: "Esa foto no es de este cultivo.", error: true });
    expect(portadaDeCultivo(cultivo, db)?.id).toBe(vieja.foto);
    await ponerPortada(datos(""));
    expect(portadaDeCultivo(cultivo, db)?.elegida).toBe(false);
  });

  it("sale en el informe del cultivo, en tamaño medio", async () => {
    const vieja = conFoto(AHORA - 10 * DIA, "primordios");
    conFoto(AHORA - DIA);
    elegirPortada(cultivo, vieja.foto, db);
    expect(informeCultivo(cultivo, AHORA, ZONA, db)?.portada).toMatchObject({ id: vieja.foto, elegida: true });
    const { default: Informe } = await import("@/app/cultivos/[id]/informe/page");
    const html = renderToStaticMarkup(
      createElement("div", null, (await Informe({ params: Promise.resolve({ id: String(cultivo) }) } as never)) as ReactNode),
    );
    expect(html).toMatch(new RegExp(`data-informe-portada="elegida"[^>]*><img src="/cultivos/fotos/${vieja.foto}\\?tam=media"`));
  });
});

describe("tamaños de las fotos", () => {
  it("srcset: la miniatura, la media y la original, solo los que son más pequeños que la foto", () => {
    expect(srcsetFoto(7, 1600, 1200)).toBe("/cultivos/fotos/7?tam=miniatura 360w, /cultivos/fotos/7?tam=media 960w, /cultivos/fotos/7 1600w");
    expect(srcsetFoto(7, 600, 800)).toBe("/cultivos/fotos/7?tam=miniatura 270w, /cultivos/fotos/7?tam=media 600w");
    expect(srcsetFoto(7, 300, 200)).toBe("/cultivos/fotos/7?tam=miniatura 300w");
    expect(urlFoto(7)).toBe("/cultivos/fotos/7");
    expect(urlFoto(7, "media")).toBe("/cultivos/fotos/7?tam=media");
  });

  it("una foto grande se reduce con sharp la primera vez, se guarda y no se vuelve a calcular", async () => {
    const original = await jpeg(1600, 1200);
    const { foto } = conFoto(AHORA - DIA, "grande", original);
    for (const tam of ["media", "miniatura"] as const) {
      const r = await leerFotoEnTamano(foto, tam, db);
      expect(r?.origen).toBe("servidor");
      expect(r?.mime).toBe("image/jpeg");
      const medidas = reconocerImagen(r!.datos)!;
      expect(Math.max(medidas.ancho, medidas.alto)).toBe(TAMANOS_FOTO[tam]);
      expect(r!.datos.length).toBeLessThan(original.length);
    }
    expect((db.prepare("SELECT COUNT(*) AS n FROM fotos_tamanos WHERE foto_id = ?").get(foto) as { n: number }).n).toBe(2);
    // La segunda vez sale de la tabla, sin reducir.
    const reductor = vi.fn<Reductor>();
    expect((await leerFotoEnTamano(foto, "media", db, async () => reductor))?.origen).toBe("servidor");
    expect(reductor).not.toHaveBeenCalled();
    // Se borran con la foto.
    eliminarFoto(foto, db);
    expect((db.prepare("SELECT COUNT(*) AS n FROM fotos_tamanos").get() as { n: number }).n).toBe(0);
    expect(await leerFotoEnTamano(foto, "media", db)).toBeNull();
  });

  it("una foto pequeña, sin sharp o si falla, sale la original; la miniatura del navegador, tal cual", async () => {
    const pequena = conFoto(AHORA - DIA);
    expect((await leerFotoEnTamano(pequena.foto, "media", db))?.origen).toBe("original");
    const grande = conFoto(AHORA - DIA, "grande", await jpeg(1200, 900));
    expect((await leerFotoEnTamano(grande.foto, "media", db, async () => null))?.origen).toBe("original");
    const falla: Reductor = async () => {
      throw new Error("roto");
    };
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    expect((await leerFotoEnTamano(grande.foto, "media", db, async () => falla))?.origen).toBe("original");
    error.mockRestore();
    // Lo que devuelve el reductor tiene que ser una imagen: si no, la original.
    expect((await leerFotoEnTamano(grande.foto, "media", db, async () => async () => new Uint8Array([1, 2, 3])))?.origen).toBe("original");
    expect((db.prepare("SELECT COUNT(*) AS n FROM fotos_tamanos").get() as { n: number }).n).toBe(0);

    const mini = await jpeg(360, 270);
    const a = anotarConFotos(cultivo, { tipo: "nota", texto: "con mini" }, [{ nombre: "a", bytes: await jpeg(1200, 900) }], db, [
      { nombre: "m", bytes: mini },
    ]);
    const conMini = fotosDeCultivo(cultivo, db).get(a.id)![0].id;
    const r = await leerFotoEnTamano(conMini, "miniatura", db);
    expect(r?.origen).toBe("navegador");
    expect(Buffer.from(r!.datos).equals(Buffer.from(mini))).toBe(true);
  });

  it("la ruta sirve cada tamaño con ?tam= y su nombre; un tamaño desconocido, la original", async () => {
    const original = await jpeg(1600, 1200);
    const { foto } = conFoto(AHORA - DIA, "grande", original);
    const id = String(foto);
    const { GET } = await import("@/app/cultivos/fotos/[id]/route");
    const pedir = (q: string) => GET(new Request(`http://setops.local/cultivos/fotos/${id}${q}`), { params: Promise.resolve({ id }) });
    const media = await pedir("?tam=media");
    expect(media.status).toBe(200);
    expect(media.headers.get("Content-Type")).toBe("image/jpeg");
    expect(media.headers.get("Content-Disposition")).toContain(`setops-foto-${id}-media.jpg`);
    expect(reconocerImagen(new Uint8Array(await media.arrayBuffer()))?.ancho).toBe(960);
    const raro = await pedir("?tam=enorme");
    expect(Buffer.from(await raro.arrayBuffer()).equals(Buffer.from(original))).toBe(true);
  });
});
