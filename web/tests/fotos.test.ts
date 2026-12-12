import type { DatabaseSync } from "node:sqlite";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { NextRequest } from "next/server";
import { abrirBaseDeDatos } from "@/lib/db";
import { anotar, crearCultivo, eliminarAnotacion, listarAnotaciones } from "@/lib/cultivos";
import { FotoInvalida, anotarConFotos, eliminarFoto, fotosDeCultivo, guardarFotos, leerFoto, validarFotos } from "@/lib/fotos";
import {
  MAX_BYTES_ENVIO,
  MAX_BYTES_FOTO,
  MAX_FOTOS_POR_ANOTACION,
  medidasMiniatura,
  reconocerImagen,
} from "@/lib/fotos-formato";
import { resumenHistorico } from "@/lib/historico";
import { borrarDelTodo } from "@/lib/papelera";
import { COOKIE_SESION, crearValorSesion, respondeCon401 } from "@/lib/sesion";
import { problemaDeSeleccion } from "@/app/componentes/campo-fotos";
import { proxy } from "@/proxy";

// Las acciones y la ruta usan la base compartida y las cookies de Next: aquí, una base en
// memoria y una cookie de sesión que cada test pone o quita.
const compartida = vi.hoisted(() => ({ db: null as DatabaseSync | null, cookie: undefined as string | undefined }));
vi.mock("@/lib/db", async (original) => ({
  ...(await original<typeof import("@/lib/db")>()),
  db: () => compartida.db!,
}));
vi.mock("next/headers", () => ({
  cookies: async () => ({ get: () => (compartida.cookie ? { value: compartida.cookie } : undefined) }),
}));
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));
// La página de quitar lleva la cabecera de la estación (sus pestañas y las flechas usan el router).
vi.mock("next/navigation", async (original) => ({
  ...(await original<typeof import("next/navigation")>()),
  useRouter: () => ({ refresh: () => {}, push: () => {}, replace: () => {} }),
}));

// Imágenes de verdad de 3 × 2 píxeles (hechas con Pillow), una por formato.
const b64 = (s: string) => new Uint8Array(Buffer.from(s, "base64"));
const JPEG = b64(
  "/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAgGBgcGBQgHBwcJCQgKDBQNDAsLDBkSEw8UHRofHh0aHBwgJC4nICIsIxwcKDcpLDAxNDQ0Hyc5PTgyPC4zNDL/2wBDAQkJCQwLDBgNDRgyIRwhMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjL/wAARCAACAAMDASIAAhEBAxEB/8QAHwAAAQUBAQEBAQEAAAAAAAAAAAECAwQFBgcICQoL/8QAtRAAAgEDAwIEAwUFBAQAAAF9AQIDAAQRBRIhMUEGE1FhByJxFDKBkaEII0KxwRVS0fAkM2JyggkKFhcYGRolJicoKSo0NTY3ODk6Q0RFRkdISUpTVFVWV1hZWmNkZWZnaGlqc3R1dnd4eXqDhIWGh4iJipKTlJWWl5iZmqKjpKWmp6ipqrKztLW2t7i5usLDxMXGx8jJytLT1NXW19jZ2uHi4+Tl5ufo6erx8vP09fb3+Pn6/8QAHwEAAwEBAQEBAQEBAQAAAAAAAAECAwQFBgcICQoL/8QAtREAAgECBAQDBAcFBAQAAQJ3AAECAxEEBSExBhJBUQdhcRMiMoEIFEKRobHBCSMzUvAVYnLRChYkNOEl8RcYGRomJygpKjU2Nzg5OkNERUZHSElKU1RVVldYWVpjZGVmZ2hpanN0dXZ3eHl6goOEhYaHiImKkpOUlZaXmJmaoqOkpaanqKmqsrO0tba3uLm6wsPExcbHyMnK0tPU1dbX2Nna4uPk5ebn6Onq8vP09fb3+Pn6/9oADAMBAAIRAxEAPwCeiiivkD6o/9k=",
);
// El mismo, con Exif y orientación 6 (tumbada): se ve de 2 × 3.
const JPEG_GIRADO = b64(
  "/9j/4AAQSkZJRgABAQAAAQABAAD/4QAiRXhpZgAATU0AKgAAAAgAAQESAAMAAAABAAYAAAAAAAD/2wBDAAgGBgcGBQgHBwcJCQgKDBQNDAsLDBkSEw8UHRofHh0aHBwgJC4nICIsIxwcKDcpLDAxNDQ0Hyc5PTgyPC4zNDL/2wBDAQkJCQwLDBgNDRgyIRwhMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjL/wAARCAACAAMDASIAAhEBAxEB/8QAHwAAAQUBAQEBAQEAAAAAAAAAAAECAwQFBgcICQoL/8QAtRAAAgEDAwIEAwUFBAQAAAF9AQIDAAQRBRIhMUEGE1FhByJxFDKBkaEII0KxwRVS0fAkM2JyggkKFhcYGRolJicoKSo0NTY3ODk6Q0RFRkdISUpTVFVWV1hZWmNkZWZnaGlqc3R1dnd4eXqDhIWGh4iJipKTlJWWl5iZmqKjpKWmp6ipqrKztLW2t7i5usLDxMXGx8jJytLT1NXW19jZ2uHi4+Tl5ufo6erx8vP09fb3+Pn6/8QAHwEAAwEBAQEBAQEBAQAAAAAAAAECAwQFBgcICQoL/8QAtREAAgECBAQDBAcFBAQAAQJ3AAECAxEEBSExBhJBUQdhcRMiMoEIFEKRobHBCSMzUvAVYnLRChYkNOEl8RcYGRomJygpKjU2Nzg5OkNERUZHSElKU1RVVldYWVpjZGVmZ2hpanN0dXZ3eHl6goOEhYaHiImKkpOUlZaXmJmaoqOkpaanqKmqsrO0tba3uLm6wsPExcbHyMnK0tPU1dbX2Nna4uPk5ebn6Onq8vP09fb3+Pn6/9oADAMBAAIRAxEAPwCeiiivkD6o/9k=",
);
const PNG = b64("iVBORw0KGgoAAAANSUhEUgAAAAMAAAACCAIAAAASFvFNAAAAFUlEQVR4nGM8UaHBwMDAwMDAxAADABosAWwXscVVAAAAAElFTkSuQmCC");
const WEBP = b64("UklGRjoAAABXRUJQVlA4IC4AAADQAQCdASoDAAIAAUAmJaACdLoB+AADsAD+pNf/TSPGkeNI+Yt/84ljqd3aAAAA");
const WEBP_SIN_PERDIDA = b64("UklGRh4AAABXRUJQVlA4TBEAAAAvAkAAAAdQvCIXpf+BiOh/AAA=");
const TEXTO = new TextEncoder().encode("Esto no es una foto, aunque se llame foto.jpg\n");
const SVG = new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>');
const HTML = new TextEncoder().encode("<!doctype html><html><body><script>alert(1)</script></body></html>");

/** Un JPEG válido engordado con ceros tras el final de la imagen hasta `bytes`. */
function jpegDe(bytes: number): Uint8Array {
  const grande = new Uint8Array(bytes);
  grande.set(JPEG);
  return grande;
}

const archivo = (bytes: Uint8Array, nombre: string, tipo = "image/jpeg") =>
  new File([bytes as Uint8Array<ArrayBuffer>], nombre, { type: tipo });

let db: DatabaseSync;
let caja: number;
let cultivo: number;
beforeEach(() => {
  delete process.env.SETOPS_CLAVE;
  compartida.cookie = undefined;
  db = abrirBaseDeDatos(":memory:");
  compartida.db = db;
  caja = Number(
    db
      .prepare("INSERT INTO estaciones (mac, nombre, direccion, origen) VALUES ('AA:BB:CC:DD:EE:01', 'caja1', 'x', 'manual')")
      .run().lastInsertRowid,
  );
  cultivo = crearCultivo(caja, { nombre: "Gírgola", inicio: 1_700_000_000 }, db).id;
});
afterEach(() => {
  delete process.env.SETOPS_CLAVE;
  db.close();
});

const cuantasFotos = () => Number((db.prepare("SELECT COUNT(*) AS n FROM fotos").get() as { n: number }).n);

describe("reconocerImagen", () => {
  it("reconoce JPEG, PNG y WebP por su contenido y da sus medidas", () => {
    expect(reconocerImagen(JPEG)).toEqual({ mime: "image/jpeg", ancho: 3, alto: 2 });
    expect(reconocerImagen(PNG)).toEqual({ mime: "image/png", ancho: 3, alto: 2 });
    expect(reconocerImagen(WEBP)).toEqual({ mime: "image/webp", ancho: 3, alto: 2 });
    expect(reconocerImagen(WEBP_SIN_PERDIDA)).toEqual({ mime: "image/webp", ancho: 3, alto: 2 });
  });

  it("un JPEG tumbado según su EXIF da las medidas con que se ve", () => {
    expect(reconocerImagen(JPEG_GIRADO)).toEqual({ mime: "image/jpeg", ancho: 2, alto: 3 });
  });

  it("no reconoce texto, SVG, HTML, un GIF ni una cabecera cortada", () => {
    for (const bytes of [TEXTO, SVG, HTML, new Uint8Array(0), new TextEncoder().encode("GIF89a\x01\x00\x01\x00")]) {
      expect(reconocerImagen(bytes)).toBeNull();
    }
    expect(reconocerImagen(JPEG.subarray(0, 3))).toBeNull();
    expect(reconocerImagen(JPEG.subarray(0, 30))).toBeNull();
    expect(reconocerImagen(PNG.subarray(0, 12))).toBeNull();
    expect(reconocerImagen(WEBP.subarray(0, 16))).toBeNull();
  });
});

describe("medidasMiniatura", () => {
  it("conserva la proporción con el lado mayor a 120", () => {
    expect(medidasMiniatura(1600, 1200)).toEqual({ ancho: 120, alto: 90 });
    expect(medidasMiniatura(1200, 1600)).toEqual({ ancho: 90, alto: 120 });
    expect(medidasMiniatura(3, 2)).toEqual({ ancho: 120, alto: 80 });
    expect(medidasMiniatura(4000, 1)).toEqual({ ancho: 120, alto: 1 });
  });
});

describe("validarFotos", () => {
  it("acepta hasta cuatro y rechaza la quinta", () => {
    const cuatro = Array.from({ length: 4 }, (_, i) => ({ nombre: `f${i}.jpg`, bytes: JPEG }));
    expect(validarFotos(cuatro)).toHaveLength(4);
    expect(() => validarFotos([...cuatro, { nombre: "f4.jpg", bytes: JPEG }])).toThrow(/como mucho 4 fotos: has elegido 5/);
    expect(() => validarFotos([{ nombre: "otra.jpg", bytes: JPEG }], 4)).toThrow(/ya tiene 4: borra alguna antes de añadir otra/);
  });

  it("al añadir a una anotación con tres, entra una y no dos; un tipo que no es foto no entra", () => {
    expect(validarFotos([{ nombre: "cuarta.png", bytes: PNG }], 3)).toHaveLength(1);
    expect(() =>
      validarFotos(
        [
          { nombre: "cuarta.png", bytes: PNG },
          { nombre: "quinta.png", bytes: PNG },
        ],
        3,
      ),
    ).toThrow("Una anotación lleva como mucho 4 fotos y esta ya tiene 3: cabe 1 más.");
    expect(() => validarFotos([{ nombre: "notas.pdf", bytes: new TextEncoder().encode("%PDF-1.7") }], 3)).toThrow(
      /«notas\.pdf» no es una imagen JPEG, PNG o WebP válida/,
    );
    expect(() => validarFotos([{ nombre: "a.jpg", bytes: JPEG }, { nombre: "b.jpg", bytes: JPEG }], 1)).not.toThrow();
  });

  it("acepta justo 1,5 MB y rechaza un byte más, diciendo cuál y cuánto pesa", () => {
    expect(validarFotos([{ nombre: "justa.jpg", bytes: jpegDe(MAX_BYTES_FOTO) }])).toHaveLength(1);
    expect(() => validarFotos([{ nombre: "grande.jpg", bytes: jpegDe(MAX_BYTES_FOTO + 1) }])).toThrow(FotoInvalida);
    expect(() => validarFotos([{ nombre: "grande.jpg", bytes: jpegDe(2 * 1024 * 1024) }])).toThrow(
      /«grande\.jpg» pesa 2 MB y el máximo por foto es 1,5 MB/,
    );
  });

  it("rechaza lo que no es imagen aunque se llame .jpg", () => {
    expect(() => validarFotos([{ nombre: "foto.jpg", bytes: TEXTO }])).toThrow(/«foto\.jpg» no es una imagen JPEG, PNG o WebP/);
    expect(() => validarFotos([{ nombre: "dibujo.png", bytes: SVG }])).toThrow(FotoInvalida);
  });
});

describe("problemaDeSeleccion (lo que avisa el navegador antes de enviar)", () => {
  it("avisa de más de cuatro, de una demasiado grande y de un envío que no cabe", () => {
    expect(problemaDeSeleccion([100, 200])).toBeNull();
    expect(problemaDeSeleccion([1, 1, 1, 1, 1])).toMatch(/como mucho 4 fotos/);
    expect(problemaDeSeleccion([MAX_BYTES_FOTO + 1])).toMatch(/más de 1,5 MB/);
    expect(problemaDeSeleccion([1_000_000, 1_000_000, 1_000_000])).toMatch(/suman 2,9 MB/);
    // Al editar, cuentan las que ya tiene la anotación.
    expect(problemaDeSeleccion([100], 3)).toBeNull();
    expect(problemaDeSeleccion([100, 100], 3)).toBe("Una anotación lleva como mucho 4 fotos y esta ya tiene 3: cabe 1 más y has elegido 2.");
    expect(problemaDeSeleccion([100, 100, 100], 2)).toMatch(/caben 2 más y has elegido 3/);
    // El envío entero tiene que caber en los 3 MB del cuerpo de una acción de servidor.
    expect(MAX_BYTES_ENVIO).toBeLessThan(3 * 1024 * 1024);
  });
});

describe("acción anotarEnDiario con fotos", () => {
  function formulario(fotos: File[], campos: Record<string, string> = {}) {
    const datos = new FormData();
    datos.set("cultivo", String(cultivo));
    datos.set("tipo", "nota");
    datos.set("texto", "Primordios en la cara norte");
    for (const [k, v] of Object.entries(campos)) datos.set(k, v);
    for (const f of fotos) datos.append("fotos", f);
    return datos;
  }
  const anotarEnDiario = async (datos: FormData) => (await import("@/app/cultivos/acciones")).anotarEnDiario(null, datos);

  it("guarda un JPEG, un PNG y un WebP válidos con su tipo y sus medidas", async () => {
    // El tipo que dice el navegador no cuenta: el WebP llega declarado como JPEG.
    const r = await anotarEnDiario(
      formulario([archivo(JPEG_GIRADO, "a.jpg"), archivo(PNG, "b.png", "image/png"), archivo(WEBP, "c.jpg")]),
    );
    expect(r).toMatchObject({ ok: true, mensaje: "Anotado en el diario con 3 fotos." });
    const [anotacion] = listarAnotaciones(cultivo, db);
    const fotos = fotosDeCultivo(cultivo, db).get(anotacion.id)!;
    expect(fotos.map((f) => [f.mime, f.ancho, f.alto, f.tamano])).toEqual([
      ["image/jpeg", 2, 3, JPEG_GIRADO.length],
      ["image/png", 3, 2, PNG.length],
      ["image/webp", 3, 2, WEBP.length],
    ]);
    expect(Buffer.from(leerFoto(fotos[1].id, db)!.datos).equals(Buffer.from(PNG))).toBe(true);
  });

  it("guarda las etiquetas y las miniaturas que manda el navegador, emparejadas por orden", async () => {
    const datos = formulario([archivo(JPEG, "a.jpg"), archivo(PNG, "b.png", "image/png")], { etiquetas: "Primordios, riego" });
    datos.append("miniaturas", archivo(PNG, "miniatura.jpg", "image/jpeg"));
    datos.append("miniaturas", archivo(WEBP, "miniatura.jpg", "image/jpeg"));
    expect(await anotarEnDiario(datos)).toMatchObject({ ok: true });
    const [anotacion] = listarAnotaciones(cultivo, db);
    const fotos = fotosDeCultivo(cultivo, db).get(anotacion.id)!;
    expect(fotos.map((f) => f.con_miniatura)).toEqual([1, 1]);
    expect(
      db.prepare("SELECT etiqueta FROM anotacion_etiquetas WHERE anotacion_id = ? ORDER BY etiqueta").all(anotacion.id),
    ).toEqual([{ etiqueta: "primordios" }, { etiqueta: "riego" }]);
  });

  it("una etiqueta demasiado larga vuelve al formulario sin anotar nada", async () => {
    const r = await anotarEnDiario(formulario([], { etiquetas: "x".repeat(31) }));
    expect(r).toMatchObject({ ok: false });
    expect(r.mensaje).toMatch(/pasa de 30 caracteres/);
    expect(listarAnotaciones(cultivo, db)).toHaveLength(0);
  });

  it("sin fotos (el campo vacío manda un archivo sin nombre y de cero bytes) anota como siempre", async () => {
    const r = await anotarEnDiario(formulario([new File([], "", { type: "application/octet-stream" })]));
    expect(r).toMatchObject({ ok: true, mensaje: "Anotado en el diario." });
    expect(cuantasFotos()).toBe(0);
  });

  it("rechaza un .jpg que no es imagen y no deja la anotación a medias", async () => {
    const r = await anotarEnDiario(formulario([archivo(JPEG, "buena.jpg"), archivo(TEXTO, "falsa.jpg")]));
    expect(r).toMatchObject({ ok: false, mensaje: "«falsa.jpg» no es una imagen JPEG, PNG o WebP válida." });
    expect(listarAnotaciones(cultivo, db)).toHaveLength(0);
    expect(cuantasFotos()).toBe(0);
  });

  it("rechaza un SVG y un HTML aunque digan ser imágenes", async () => {
    for (const f of [archivo(SVG, "dibujo.svg", "image/svg+xml"), archivo(HTML, "pagina.png", "image/png")]) {
      expect((await anotarEnDiario(formulario([f]))).ok).toBe(false);
    }
    expect(cuantasFotos()).toBe(0);
  });

  it("rechaza una foto de más de 1,5 MB", async () => {
    const r = await anotarEnDiario(formulario([archivo(jpegDe(MAX_BYTES_FOTO + 1), "enorme.jpg")]));
    expect(r.ok).toBe(false);
    expect(r.mensaje).toMatch(/«enorme\.jpg» pesa 1,5 MB y el máximo por foto es 1,5 MB/);
    expect(listarAnotaciones(cultivo, db)).toHaveLength(0);
  });

  it("rechaza la quinta foto", async () => {
    const cinco = Array.from({ length: MAX_FOTOS_POR_ANOTACION + 1 }, (_, i) => archivo(JPEG, `f${i}.jpg`));
    const r = await anotarEnDiario(formulario(cinco));
    expect(r).toMatchObject({ ok: false, mensaje: "Una anotación lleva como mucho 4 fotos: has elegido 5." });
    expect(listarAnotaciones(cultivo, db)).toHaveLength(0);
    expect((await anotarEnDiario(formulario(cinco.slice(0, 4)))).ok).toBe(true);
    expect(cuantasFotos()).toBe(4);
  });

  it("si la anotación no vale, tampoco se guardan sus fotos", async () => {
    const r = await anotarEnDiario(formulario([archivo(JPEG, "a.jpg")], { texto: "" }));
    expect(r.ok).toBe(false);
    expect(cuantasFotos()).toBe(0);
  });

  it("la quinta tampoco entra por guardarFotos en una anotación que ya tiene cuatro", () => {
    const a = anotarConFotos(
      cultivo,
      { tipo: "nota", texto: "x" },
      Array.from({ length: 4 }, () => ({ nombre: "f.jpg", bytes: JPEG })),
      db,
    );
    expect(() => guardarFotos(a.id, validarFotos([{ nombre: "f.jpg", bytes: JPEG }]), db)).toThrow(/ya tiene 4/);
    expect(cuantasFotos()).toBe(4);
  });

  it("borrarFoto quita solo esa foto", async () => {
    const a = anotarConFotos(
      cultivo,
      { tipo: "nota", texto: "x" },
      [
        { nombre: "a.jpg", bytes: JPEG },
        { nombre: "b.png", bytes: PNG },
      ],
      db,
    );
    const [primera, segunda] = fotosDeCultivo(cultivo, db).get(a.id)!;
    const { borrarFoto } = await import("@/app/cultivos/acciones");
    const datos = new FormData();
    datos.set("id", String(primera.id));
    await borrarFoto(datos);
    expect(fotosDeCultivo(cultivo, db).get(a.id)!.map((f) => f.id)).toEqual([segunda.id]);
    expect(listarAnotaciones(cultivo, db)).toHaveLength(1);
    expect(eliminarFoto(primera.id, db)).toBeNull();
  });

  it("con SETOPS_CLAVE y sin sesión, ni anota ni borra", async () => {
    process.env.SETOPS_CLAVE = "secreta";
    await expect(anotarEnDiario(formulario([archivo(JPEG, "a.jpg")]))).rejects.toThrow(/iniciar sesión/);
    const { borrarFoto } = await import("@/app/cultivos/acciones");
    await expect(borrarFoto(new FormData())).rejects.toThrow(/iniciar sesión/);
    expect(cuantasFotos()).toBe(0);
  });
});

describe("borrado en cascada (claves foráneas)", () => {
  function conFotos(cultivoId: number, n: number) {
    return anotarConFotos(
      cultivoId,
      { tipo: "nota", texto: "x" },
      Array.from({ length: n }, () => ({ nombre: "f.jpg", bytes: JPEG })),
      db,
    );
  }

  it("borrar la anotación la manda a la papelera con sus fotos, que dejan de verse; al borrarla del todo se van, y no las de otra", () => {
    const a = conFotos(cultivo, 2);
    const b = conFotos(cultivo, 1);
    const suyas = fotosDeCultivo(cultivo, db).get(a.id)!;
    expect(eliminarAnotacion(a.id, db)).toBe(cultivo);
    // Siguen en la base (se pueden recuperar), pero ni se listan ni se sirven.
    expect(cuantasFotos()).toBe(3);
    expect(fotosDeCultivo(cultivo, db).has(a.id)).toBe(false);
    expect(leerFoto(suyas[0].id, db)).toBeNull();
    expect(eliminarFoto(suyas[0].id, db)).toBeNull();
    expect(borrarDelTodo("anotacion", a.id, db)).toBe(true);
    expect(cuantasFotos()).toBe(1);
    expect(fotosDeCultivo(cultivo, db).get(b.id)).toHaveLength(1);
  });

  it("quitar la estación borra las fotos de sus cultivos y deja las de las demás", async () => {
    const otra = Number(
      db
        .prepare("INSERT INTO estaciones (mac, nombre, direccion, origen) VALUES ('AA:BB:CC:DD:EE:02', 'caja2', 'x', 'manual')")
        .run().lastInsertRowid,
    );
    const ajeno = crearCultivo(otra, { nombre: "Shiitake", inicio: 1_700_000_000 }, db).id;
    conFotos(cultivo, 3);
    conFotos(ajeno, 1);
    anotar(cultivo, { tipo: "nota", texto: "sin fotos" }, db);
    expect(resumenHistorico(caja, db).fotos).toBe(3);
    expect(resumenHistorico(otra, db).fotos).toBe(1);

    const { eliminar } = await import("@/app/acciones");
    const { CONFIRMACION_QUITAR } = await import("@/lib/estaciones");
    const datos = new FormData();
    datos.set("id", String(caja));
    datos.set("confirmar", CONFIRMACION_QUITAR);
    await eliminar(datos).catch(() => {}); // termina en un redirect a la portada
    expect(db.prepare("SELECT 1 FROM estaciones WHERE id = ?").get(caja)).toBeUndefined();
    expect(cuantasFotos()).toBe(1);
    expect(resumenHistorico(otra, db).fotos).toBe(1);
  });

  it("la página de quitar la estación dice cuántas fotos se borran", async () => {
    const pagina = async () => {
      const { default: QuitarEstacion } = await import("@/app/estaciones/[id]/quitar/page");
      const html = renderToStaticMarkup(await QuitarEstacion({ params: Promise.resolve({ id: String(caja) }) }));
      return { html, texto: html.replace(/<[^>]+>/g, "").replace(/\s+/g, " ") };
    };
    expect((await pagina()).texto).toContain("y su cultivo con su diario. No se puede deshacer");
    conFotos(cultivo, 1);
    expect((await pagina()).texto).toContain("y su cultivo con su diario y su foto. No se puede deshacer");
    conFotos(cultivo, 2);
    const { html, texto } = await pagina();
    expect(texto).toContain("y su cultivo con su diario y sus 3 fotos. No se puede deshacer");
    expect(texto).toContain("copia de la base de datos (las fotos solo van en la copia).");
    expect(html).toContain('data-fotos-borradas="3"');
  });
});

describe("GET /cultivos/fotos/<id>", () => {
  async function pedir(id: string) {
    const { GET } = await import("@/app/cultivos/fotos/[id]/route");
    return GET(new Request(`http://setops.local/cultivos/fotos/${id}`), { params: Promise.resolve({ id }) });
  }
  function subir(bytes: Uint8Array) {
    const a = anotarConFotos(cultivo, { tipo: "nota", texto: "x" }, [{ nombre: "f", bytes }], db);
    return fotosDeCultivo(cultivo, db).get(a.id)![0].id;
  }

  it("sirve la foto con su tipo, nosniff y caché privada larga", async () => {
    for (const [bytes, tipo] of [
      [JPEG, "image/jpeg"],
      [PNG, "image/png"],
      [WEBP, "image/webp"],
    ] as const) {
      const r = await pedir(String(subir(bytes)));
      expect(r.status).toBe(200);
      expect(r.headers.get("Content-Type")).toBe(tipo);
      expect(r.headers.get("X-Content-Type-Options")).toBe("nosniff");
      expect(r.headers.get("Cache-Control")).toBe("private, max-age=31536000, immutable");
      expect(r.headers.get("Content-Length")).toBe(String(bytes.length));
      expect(Buffer.from(await r.arrayBuffer()).equals(Buffer.from(bytes))).toBe(true);
    }
  });

  it("404 si no existe o el id no es un número", async () => {
    for (const id of ["999", "abc", "1.5", "-1"]) expect((await pedir(id)).status, id).toBe(404);
  });

  it("no sirve un tipo que no sea de los tres, aunque estuviera en la base", async () => {
    const id = subir(PNG);
    // La tabla lo impide con un CHECK; se salta para comprobar que la ruta tampoco se fía.
    db.exec("PRAGMA ignore_check_constraints = ON");
    db.prepare("UPDATE fotos SET mime = 'image/svg+xml', datos = ? WHERE id = ?").run(SVG, id);
    db.exec("PRAGMA ignore_check_constraints = OFF");
    expect((await pedir(String(id))).status).toBe(404);
  });

  it("la tabla no admite otro tipo", () => {
    const a = anotar(cultivo, { tipo: "nota", texto: "x" }, db);
    expect(() =>
      db
        .prepare("INSERT INTO fotos (anotacion_id, mime, datos, ancho, alto, creada_en) VALUES (?, 'image/svg+xml', ?, 1, 1, 0)")
        .run(a.id, SVG),
    ).toThrow(/CHECK/);
  });

  it("con SETOPS_CLAVE responde 401 sin sesión y 200 con ella", async () => {
    const id = String(subir(JPEG));
    process.env.SETOPS_CLAVE = "secreta";
    const sin = await pedir(id);
    expect(sin.status).toBe(401);
    expect(sin.headers.get("Cache-Control")).toBe("no-store");
    expect(await sin.json()).toMatchObject({ error: "no_autorizado" });
    compartida.cookie = "1.no-vale";
    expect((await pedir(id)).status).toBe(401);
    compartida.cookie = crearValorSesion("secreta");
    expect((await pedir(id)).status).toBe(200);
  });

  it("el proxy también responde 401 (y no la redirección a /entrar) sin sesión", () => {
    expect(respondeCon401("/cultivos/fotos/3", "GET")).toBe(true);
    expect(respondeCon401("/cultivos/3", "GET")).toBe(false);
    process.env.SETOPS_CLAVE = "secreta";
    const url = "http://setops.local/cultivos/fotos/3";
    expect(proxy(new NextRequest(url)).status).toBe(401);
    const conSesion = new NextRequest(url, { headers: { cookie: `${COOKIE_SESION}=${crearValorSesion("secreta")}` } });
    expect(proxy(conSesion).headers.get("x-middleware-next")).toBe("1");
  });
});
