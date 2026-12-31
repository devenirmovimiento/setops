// Una especie completa en un solo archivo (src/lib/especie-completa.ts): exportarla, importarla, la
// vista previa, lo que se rechaza, la página, y todo lo que haya en `especies/`, en la raíz.

import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import type { DatabaseSync } from "node:sqlite";
import Ajv from "ajv";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const compartida = vi.hoisted(() => ({ db: null as DatabaseSync | null, avisos: [] as { texto: string }[] }));
vi.mock("@/lib/db", async (original) => ({ ...(await original<typeof import("@/lib/db")>()), db: () => compartida.db! }));
vi.mock("@/lib/aviso-servidor", () => ({ ponerAviso: async (a: { texto: string }) => void compartida.avisos.push(a) }));
vi.mock("next/headers", () => ({ cookies: async () => ({ get: () => undefined }), headers: async () => new Headers() }));
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));
vi.mock("next/navigation", async (original) => ({
  ...(await original<typeof import("next/navigation")>()),
  usePathname: () => "/recetas",
  useRouter: () => ({ refresh: () => {}, push: () => {}, replace: () => {} }),
  redirect: (ruta: string) => {
    throw new Error(`REDIRECT ${ruta}`);
  },
}));

const { abrirBaseDeDatos } = await import("@/lib/db");
const { PaqueteInvalido, importarEspecieCompleta, paqueteDeEspecie, respuestaEspecieCompleta, revisarEspecieCompleta, textoDePaquete } = await import(
  "@/lib/especie-completa"
);
const { guardarEspecie, listarEspeciesPropias } = await import("@/lib/especies-propias");
const { crearPerfil, listarPerfilesPropios } = await import("@/lib/perfiles");
const { guardarReceta, listarRecetasPropias } = await import("@/lib/recetas");
const { crearInsumo, guardarConsumoDeReceta } = await import("@/lib/inventario");
const { leerArchivoPerfiles } = await import("@/lib/perfiles-archivo");
const { leerArchivoReceta } = await import("@/lib/recetas-archivo");
const { respondeCon401 } = await import("@/lib/sesion");
const acciones = await import("@/app/especies/acciones");
const { default: Recetas } = await import("@/app/recetas/page");

type Paquete = NonNullable<ReturnType<typeof paqueteDeEspecie>>;

const consignas = (objetivo_c: number) => ({
  humedad: { objetivo_pct: 70, banda_pct: 4, maxima_pct: 85 },
  co2: { maximo_ppm: 1000 },
  temperatura: { objetivo_c, banda_c: 1.5, maxima_c: objetivo_c + 5 },
  renovacion: { periodo_s: 900, duracion_s: 60 },
});

/** Una especie con todo: límites, dos recetas (una con ramas, fechas y una fase fuera), perfiles con noche, luz, riego y agua. */
function sembrar(db: DatabaseSync): string {
  const dia = crearPerfil(
    {
      nombre: "Menta de día",
      descripcion: "Con < 5 klx no tira",
      consignas: consignas(22),
      noche: { activa: true, dia_desde: 480, noche_desde: 1200, consignas: consignas(17) },
      luz: { encender_min: 360, apagar_min: 1320 },
      luz_brillo_pct: 70,
      riego_umbral_pct: 35,
      agua: { ph: { minimo: 5.5, maximo: 6.5 }, ec: { minimo: 1200, maximo: 1800 } },
      luces: { azul: 60, roja: 80, calida: 0, fria: 50, tramo: null },
    },
    db,
  );
  const reposo = crearPerfil({ nombre: "Menta en reposo", descripcion: "", consignas: consignas(12), noche: null, luz: "apagada" }, db);
  crearPerfil({ nombre: "Otro que no usa", descripcion: "", consignas: consignas(20), noche: null }, db);
  const e = guardarEspecie(
    {
      nombre: "Hierbabuena",
      cientifico: "Mentha spicata",
      tipo: "planta",
      notas: { dificultad: "fácil", luz: "14-16 h al día.", otras: "Se come el tiesto." },
      fases: [
        { nombre: "Germinación", dias: { min: 5, max: 10 }, temperatura: { min: 20.5, max: 25 }, humedad: { min: 70, max: 80 }, perfil: "predefinido:germinacion-calida" },
        {
          nombre: "Crecimiento",
          dias: null,
          temperatura: { min: 18, max: 24 },
          humedad: null,
          perfil: dia.id,
          temperatura_noche: { min: 12, max: 18 },
          vpd: { min: 0.6, max: 1.2 },
          dli: { min: 12, max: 18 },
          horas_luz: { min: 14, max: 16 },
          criticos: { temperatura: { min: 2, max: 35, aguante_min: 60 } },
          fuente: "Mi terraza, 2026",
        },
      ],
    },
    null,
    db,
  );
  const larga = guardarReceta(
    {
      nombre: "Menta todo el año",
      descripcion: "Con reposo.",
      especie: e.clave,
      fases: [
        { nombre: "Germinación", perfil: "predefinido:germinacion-calida", dias: 8, tareas: [{ titulo: "Quitar la cúpula", tipo: "cultivo", dia: 6, repetir_dias: null }] },
        { nombre: "Cortes", perfil: dia.id, dias: null, aclimatar_dias: 4, aclimatar_cada_h: 12, tareas: [{ titulo: "Abonar", tipo: "mantenimiento", dia: 7, repetir_dias: 14 }] },
        { nombre: "Reposo", perfil: reposo.id, dias: 60, fuera: true, tareas: [] },
      ],
      transiciones: [
        { desde: 0, a: 1, condicion: "dias", hito: null, max_vueltas: null, nombre: "" },
        { desde: 1, a: 2, condicion: "fecha", hito: null, max_vueltas: null, nombre: "", fecha: { dia: 1, mes: 12 } },
        { desde: 1, a: 2, condicion: "hito", hito: { tipo: "cosecha", marca: "último" }, max_vueltas: 3, nombre: "Agotada" },
        { desde: 2, a: 1, condicion: "dias", hito: null, max_vueltas: null, nombre: "Otro año" },
      ],
    },
    null,
    db,
  );
  guardarReceta({ nombre: "Menta corta", especie: e.clave, fases: [{ nombre: "Todo", perfil: dia.id, dias: null }] }, null, db);
  guardarReceta({ nombre: "De otra cosa", fases: [{ nombre: "Todo", perfil: reposo.id, dias: null }] }, null, db);
  const abono = crearInsumo({ nombre: "Abono secreto", categoria: "sustrato", unidad: "g" }, { zona: "Europe/Madrid" }, db);
  guardarConsumoDeReceta(larga.id, [{ insumo_id: abono.id, cantidad: 5 }], db);
  return e.clave;
}

const TABLAS = ["especies", "especie_fases", "perfiles", "recetas", "receta_fases", "receta_tareas", "receta_transiciones"];
const cuentas = (db: DatabaseSync) => TABLAS.map((t) => Number((db.prepare(`SELECT COUNT(*) AS n FROM ${t}`).get() as { n: number }).n));

let origen: DatabaseSync;
let destino: DatabaseSync;
let clave: string;
let paquete: Paquete;
let texto: string;

beforeEach(() => {
  delete process.env.SETOPS_CLAVE;
  origen = abrirBaseDeDatos(":memory:");
  destino = abrirBaseDeDatos(":memory:");
  compartida.db = destino;
  compartida.avisos = [];
  clave = sembrar(origen);
  paquete = paqueteDeEspecie(clave, "  Un libro.\r\nY mi terraza. ", origen)!;
  texto = textoDePaquete(paquete);
});
afterEach(() => {
  origen.close();
  destino.close();
});

/** El archivo con un cambio. */
function con(cambio: (p: Paquete) => void): string {
  const copia = structuredClone(paquete);
  cambio(copia);
  return JSON.stringify(copia);
}

const ESQUEMA = JSON.parse(readFileSync(path.resolve(__dirname, "../../especies/esquema.json"), "utf8"));
const cumpleEsquema = new Ajv({ allErrors: true }).compile(ESQUEMA);
function erroresDeEsquema(v: unknown): string[] {
  return cumpleEsquema(v) ? [] : (cumpleEsquema.errors ?? []).map((e) => `${e.dataPath} ${e.message}`);
}

describe("exportar", () => {
  it("lleva la especie, sus recetas con sus tareas y solo los perfiles propios que usan", () => {
    expect(paquete).toMatchObject({ formato: "setops-especie", version: 1, fuentes: "Un libro.\nY mi terraza.", especie: { nombre: "Hierbabuena" } });
    expect(paquete.perfiles.map((p) => p.nombre)).toEqual(["Menta de día", "Menta en reposo"]);
    expect(paquete.perfiles[0]).toMatchObject({ luz_brillo_pct: 70, riego_umbral_pct: 35, luz: { encender_min: 360 }, agua: { ph: { minimo: 5.5 } }, noche: { activa: true }, luces: { roja: 80 } });
    expect(paquete.recetas.map((r) => r.nombre)).toEqual(["Menta corta", "Menta todo el año"]);
    expect(paquete.recetas[1].fases.map((f) => [f.perfil, f.perfil_nombre])).toEqual([
      ["predefinido:germinacion-calida", "Germinación cálida (albahaca, guindilla)"],
      [null, "Menta de día"],
      [null, "Menta en reposo"],
    ]);
    expect(erroresDeEsquema(paquete)).toEqual([]);
  });

  it("no lleva ningún dato de la instalación", () => {
    const marcas = {
      nombre: "CajaDelSotano",
      mac: "AA:BB:CC:DD:EE:42",
      direccion: "setops-sotano.local",
      cultivo: "CultivoPrivado",
      nota: "NotaPrivadaDelDiario",
    };
    const caja = Number(
      origen.prepare("INSERT INTO estaciones (mac, nombre, direccion, origen) VALUES (?, ?, ?, 'manual')").run(marcas.mac, marcas.nombre, marcas.direccion).lastInsertRowid,
    );
    const cultivo = Number(
      origen
        .prepare("INSERT INTO cultivos (nombre, especie, receta, estacion_id, inicio) VALUES (?, 'Hierbabuena', 'Menta todo el año', ?, 1760000000)")
        .run(marcas.cultivo, caja).lastInsertRowid,
    );
    origen.prepare("INSERT INTO anotaciones (cultivo_id, tipo, texto, ts) VALUES (?, 'nota', ?, 1760000100)").run(cultivo, marcas.nota);
    const salida = textoDePaquete(paqueteDeEspecie(clave, "", origen)!);
    for (const marca of [...Object.values(marcas), "Abono secreto", "De otra cosa", "Otro que no usa"]) expect(salida).not.toContain(marca);
    // Ni ids, ni fechas de guardado, ni nada con pinta de dirección.
    expect(salida).not.toMatch(/propi[ao][:-]\d|"id"|_en"|https?:|\.local|\d{1,3}(\.\d{1,3}){3}|([0-9a-f]{2}:){5}/i);
    // Y ninguna clave que no esté en el esquema, que no admite otras.
    expect(erroresDeEsquema(JSON.parse(salida))).toEqual([]);
    expect(Object.keys(JSON.parse(salida))).toEqual(["formato", "version", "fuentes", "especie", "perfiles", "recetas"]);
  });

  it("la descarga: adjunto con el nombre de la especie, 404 si no es propia y 422 si nadie podría importarla", async () => {
    const r = respuestaEspecieCompleta("1", "Mías", origen);
    expect(r.status).toBe(200);
    expect(r.headers.get("content-disposition")).toBe('attachment; filename="setops-especie-hierbabuena.json"');
    expect(JSON.parse(await r.text()).fuentes).toBe("Mías");
    expect(respuestaEspecieCompleta("99", "", origen).status).toBe(404);
    expect(respuestaEspecieCompleta(null, "", origen).status).toBe(404);
    const mala = respuestaEspecieCompleta("1", "<script>alert(1)</script>", origen);
    expect(mala.status).toBe(422);
    expect((await mala.json()).mensaje).toContain("Hay HTML en las fuentes");
    expect(respondeCon401("/especies/especie.json", "GET")).toBe(true);
  });
});

describe("importar", () => {
  it("en una base vacía reproduce la especie, sus recetas, sus perfiles y sus tareas", () => {
    const r = importarEspecieCompleta(texto, {}, destino);
    expect([r.especie, ...r.perfiles, ...r.recetas].map((p) => [p.situacion, p.creada])).toEqual(Array(5).fill(["nuevo", true]));
    // Lo mismo, volviendo a exportar…
    expect(paqueteDeEspecie(r.especie.final.id, paquete.fuentes, destino)).toEqual(paquete);
    // …y mirando lo guardado, con los ids de cada base puestos por su nombre.
    const visto = (db: DatabaseSync) => {
      const nombres = new Map(listarPerfilesPropios(db).map((p) => [p.id, p.nombre]));
      const fases = <F extends { perfil: string | null }>(l: F[]) => l.map((f) => ({ ...f, perfil: nombres.get(f.perfil ?? "") ?? f.perfil }));
      const [e] = listarEspeciesPropias(db);
      return {
        especie: { ...e, clave: "", fases: fases(e.fases) },
        recetas: listarRecetasPropias(db)
          .filter((x) => x.especie === e.clave)
          .map((x) => ({ ...x, id: "", especie: "", fases: fases(x.fases) })),
        perfiles: listarPerfilesPropios(db)
          .filter((p) => p.nombre.startsWith("Menta"))
          .map((p) => ({ ...p, id: "" })),
      };
    };
    expect(visto(destino)).toEqual(visto(origen));
    expect(visto(destino).recetas[1].fases[1].tareas).toEqual([{ titulo: "Abonar", tipo: "mantenimiento", dia: 7, repetir_dias: 14 }]);
  });

  it("dos veces no duplica nada, tampoco si la primera entró como copia", () => {
    importarEspecieCompleta(texto, {}, destino);
    const antes = cuentas(destino);
    const r = importarEspecieCompleta(texto, {}, destino);
    expect([r.especie, ...r.perfiles, ...r.recetas].every((p) => p.situacion === "igual" && !p.creada)).toBe(true);
    expect(cuentas(destino)).toEqual(antes);

    // Otra versión de lo mismo: todo choca y entra como copia; repetida, ya está.
    const otra = con((p) => {
      p.especie.cientifico = "Mentha × piperita";
      p.perfiles[0].consignas.temperatura.objetivo_c = 21;
      p.recetas[0].descripcion = "Otra";
    });
    const copia = importarEspecieCompleta(otra, {}, destino);
    expect(copia.especie).toMatchObject({ situacion: "choque", final: { nombre: "Hierbabuena (copia)" } });
    expect(copia.perfiles.map((p) => p.final.nombre)).toEqual(["Menta de día (copia)", "Menta en reposo"]);
    // Las dos recetas son de la especie nueva y con el perfil nuevo.
    expect(copia.recetas.map((p) => p.final.nombre)).toEqual(["Menta corta (copia)", "Menta todo el año (copia)"]);
    const nueva = listarRecetasPropias(destino).find((x) => x.nombre === "Menta corta (copia)")!;
    expect(nueva).toMatchObject({ especie: copia.especie.final.id, fases: [{ perfil: copia.perfiles[0].final.id }] });
    const despues = cuentas(destino);
    expect(importarEspecieCompleta(otra, {}, destino).especie).toMatchObject({ situacion: "igual", final: { nombre: "Hierbabuena (copia)" } });
    expect(cuentas(destino)).toEqual(despues);
  });

  it("omitir lo que choca se queda con lo de aquí, y lo demás lo usa", () => {
    const mio = crearPerfil({ nombre: "menta de DÍA", descripcion: "El mío", consignas: consignas(20), noche: null }, destino);
    const mia = guardarEspecie({ nombre: "Hierbabuena", tipo: "planta" }, null, destino);
    const r = importarEspecieCompleta(texto, { especie: "omitir", perfiles: ["omitir"] }, destino);
    expect(r.especie).toMatchObject({ situacion: "choque", creada: false, final: { id: mia.clave } });
    expect(r.perfiles[0]).toMatchObject({ situacion: "choque", creada: false, final: { id: mio.id } });
    expect(listarEspeciesPropias(destino)).toEqual([mia]);
    expect(listarPerfilesPropios(destino).map((p) => p.nombre).sort()).toEqual(["Menta en reposo", "menta de DÍA"]);
    expect(listarRecetasPropias(destino).map((x) => [x.especie, x.fases.at(0)!.perfil])).toEqual([
      [mia.clave, mio.id],
      [mia.clave, "predefinido:germinacion-calida"],
    ]);
    // Y una receta omitida no se guarda.
    guardarReceta({ ...listarRecetasPropias(destino)[0], descripcion: "Cambiada" }, 1, destino);
    const antes = cuentas(destino);
    importarEspecieCompleta(texto, { especie: "omitir", perfiles: ["omitir"], recetas: ["omitir", "omitir"] }, destino);
    expect(cuentas(destino)).toEqual(antes);
  });

  it("lo que se llama como algo de serie entra como copia o se queda con lo de serie; con otro tipo, solo como copia", () => {
    const deSerie = con((p) => {
      p.especie.nombre = "Albahaca";
      p.perfiles[0].nombre = "Lechuga";
      p.especie.fases[1].perfil_nombre = "Lechuga";
      p.recetas[0].fases[0].perfil_nombre = "Lechuga";
      p.recetas[1].fases[1].perfil_nombre = "Lechuga";
    });
    const r = revisarEspecieCompleta(deSerie, destino);
    expect([r.especie.final.nombre, r.perfiles[0].final.nombre]).toEqual(["Albahaca (copia)", "Lechuga (copia)"]);
    const o = importarEspecieCompleta(deSerie, { especie: "omitir", perfiles: ["omitir"] }, destino);
    expect([o.especie.final.id, o.perfiles[0].final.id]).toEqual(["albahaca", "predefinido:lechuga"]);
    expect(listarEspeciesPropias(destino)).toEqual([]);

    const otroTipo = con((p) => void (p.especie.nombre = "Gírgola"));
    expect(revisarEspecieCompleta(otroTipo, destino).especie).toMatchObject({ situacion: "choque", omitible: false });
    expect(() => importarEspecieCompleta(otroTipo, { especie: "omitir" }, destino)).toThrow(/otro tipo de cultivo/);
  });

  it("la vista previa dice lo que pasará y no guarda nada", () => {
    guardarEspecie({ nombre: "Hierbabuena", tipo: "planta" }, null, destino);
    const antes = cuentas(destino);
    const r = revisarEspecieCompleta(texto, destino);
    expect(r.especie).toMatchObject({ situacion: "choque", existente: { nombre: "Hierbabuena" }, final: { nombre: "Hierbabuena (copia)" }, omitible: true });
    expect(r.recetas.map((p) => p.situacion)).toEqual(["nuevo", "nuevo"]);
    expect(cuentas(destino)).toEqual(antes);
    expect(destino.isTransaction).toBe(false);
  });

  it("una consigna fuera de rango rechaza el archivo entero y dice cuál", () => {
    const antes = cuentas(destino);
    const malo = con((p) => void (p.perfiles[1].consignas.temperatura.objetivo_c = 45));
    expect(() => importarEspecieCompleta(malo, {}, destino)).toThrow(PaqueteInvalido);
    expect(() => importarEspecieCompleta(malo, {}, destino)).toThrow(/«Menta en reposo».*[Tt]emperatura.*30/);
    const noche = con((p) => void (p.perfiles[0].noche!.consignas.humedad.objetivo_pct = 120));
    expect(() => importarEspecieCompleta(noche, {}, destino)).toThrow(/«Menta de día».*De noche, HR objetivo/);
    // El fallo está al final, en una receta: lo de antes tampoco queda.
    const alFinal = con((p) => void (p.recetas[1].fases[0].dias = 999));
    expect(() => importarEspecieCompleta(alFinal, {}, destino)).toThrow(/«Menta todo el año».*de 1 a 120 días/);
    expect(cuentas(destino)).toEqual(antes);
    expect(destino.isTransaction).toBe(false);
  });

  it.each<[string, string | ((p: Paquete) => void), RegExp]>([
    ["un JSON roto", "{", /JSON válido/],
    ["otro formato", '{"formato":"setops-receta"}', /no es una especie completa/],
    ["otra versión", (p) => void ((p as { version: number }).version = 2), /otra versión/],
    ["demasiado grande", "x".repeat(513 * 1024), /demasiado grande/],
    ["un JSON con miles de niveles", `{"formato":"setops-especie","version":1,"especie":${"[".repeat(200_000)}${"]".repeat(200_000)}}`, /JSON válido|ninguna especie/],
    ["sin especie", (p) => void delete (p as Partial<Paquete>).especie, /ninguna especie/],
    ["fuentes largas", (p) => void (p.fuentes = "a".repeat(1001)), /no pueden pasar de 1000/],
    ["un nombre largo", (p) => void (p.especie.nombre = "a".repeat(81)), /como mucho 80/],
    ["demasiadas recetas", (p) => void (p.recetas = Array(51).fill(p.recetas[0])), /demasiados elementos en «recetas»/],
    ["dos recetas iguales de nombre", (p) => void p.recetas.push(p.recetas[0]), /dos recetas que se llaman/],
    ["HTML en una nota", (p) => void (p.especie.notas.otras = "Hola <img src=x onerror=alert(1)>"), /HTML en la especie «Hierbabuena»/],
    ["HTML en una tarea", (p) => void (p.recetas[1].fases[0].tareas[0].titulo = "<b>Quitar</b>"), /HTML en la receta «Menta todo el año»/],
    ["HTML en un perfil", (p) => void (p.perfiles[0].descripcion = "<!-- x -->"), /HTML en el perfil «Menta de día»/],
    ["caracteres de control", (p) => void (p.especie.cientifico = "Mentha\u202Espicata"), /no se ven/],
    ["una receta con un perfil que no viene", (p) => void p.perfiles.pop(), /«Menta en reposo», que no viene en el archivo/],
    ["la especie con un perfil que no viene", (p) => void (p.especie.fases[0] = { ...p.especie.fases[0], perfil: null, perfil_nombre: "Otro" }), /«Otro», que no viene en el archivo/],
    ["un perfil de serie que no existe", (p) => void (p.recetas[0].fases[0].perfil = "predefinido:marte"), /esta web no tiene/],
    ["una fase de receta sin perfil", (p) => void (p.recetas[0].fases[0].perfil_nombre = ""), /le falta su perfil/],
  ])("rechaza %s", (_que, cambio, mensaje) => {
    const antes = cuentas(destino);
    const archivo = typeof cambio === "string" ? cambio : con(cambio);
    expect(() => importarEspecieCompleta(archivo, {}, destino)).toThrow(mensaje);
    expect(() => importarEspecieCompleta(archivo, {}, destino)).toThrow(PaqueteInvalido);
    expect(cuentas(destino)).toEqual(antes);
  });

  it("un perfil de aquí con ese nombre no vale si no viene en el archivo", () => {
    crearPerfil({ nombre: "Menta en reposo", descripcion: "", consignas: consignas(12), noche: null }, destino);
    expect(() => importarEspecieCompleta(con((p) => void p.perfiles.pop()), {}, destino)).toThrow(/no viene en el archivo/);
  });

  it("subido donde los archivos sueltos, dice dónde va", () => {
    expect(() => leerArchivoPerfiles(texto)).toThrow(/Importar especies/);
    expect(() => leerArchivoReceta(texto, destino)).toThrow(/Importar especies/);
  });
});

describe("acciones y página", () => {
  const pintar = async (parametros: Record<string, string>) => renderToStaticMarkup(await Recetas({ searchParams: Promise.resolve(parametros) }));
  const formulario = (campos: Record<string, string | File>) => {
    const d = new FormData();
    for (const [k, v] of Object.entries(campos)) d.set(k, v);
    return d;
  };
  const subir = (contenido: string) => acciones.importar(null, formulario({ archivo: new File([contenido], "x.json") }));

  it("«Compartir» enseña todo lo que va dentro y descarga por GET", async () => {
    compartida.db = origen;
    const lista = await pintar({});
    expect(lista).toContain('href="/recetas?especie=propia-1&amp;panel=compartir-especie"');
    const html = await pintar({ panel: "compartir-especie", especie: clave });
    expect(html).toMatch(/<form(?=[^>]*method="get")(?=[^>]*action="\/especies\/especie\.json")/);
    const panel = html.slice(html.indexOf('data-panel="compartir-especie"'));
    for (const dicho of ["Hierbabuena", "Mi terraza, 2026", "Menta todo el año", "Quitar la cúpula", "Abonar", "Menta en reposo", "De noche", "No van tus cajas"]) {
      expect(panel).toContain(dicho);
    }
    expect(panel).not.toContain("Otro que no usa");
    expect(await pintar({ panel: "compartir-especie", especie: "girgola" })).toContain("no existe o no es tuya");
  });

  it("si algo suyo no se podría importar, lo dice en vez de dejar descargarlo", async () => {
    guardarEspecie({ nombre: "Rara", tipo: "planta", notas: { otras: "<b>negrita</b>" } }, null, destino);
    const html = await pintar({ panel: "compartir-especie", especie: "propia-1" });
    expect(html).toContain("data-no-se-comparte");
    expect(html).not.toContain("data-compartir-especie=");
  });

  it("importar: primero enseña y después guarda, con lo que se elija", async () => {
    guardarEspecie({ nombre: "Hierbabuena", tipo: "planta" }, null, destino);
    const antes = cuentas(destino);
    const r = await subir(`\uFEFF${texto}`);
    expect(r).toMatchObject({ ok: true, revision: { resumen: { fuentes: "Un libro.\nY mi terraza.", especie: { situacion: "choque", final: "Hierbabuena (copia)" } } } });
    expect(cuentas(destino)).toEqual(antes);
    const confirmar = formulario({ paso: "importar", contenido: r.revision!.contenido, especie: "omitir", receta_0: "renombrar" });
    await expect(acciones.importar(null, confirmar)).rejects.toThrow("REDIRECT /recetas#propia-1");
    expect(compartida.avisos[0].texto).toBe("«Hierbabuena»: guardado 2 recetas, 2 perfiles.");
    expect(listarRecetasPropias(destino).map((x) => x.especie)).toEqual(["propia-1", "propia-1"]);
  });

  it("lo que no vale lo dice en los dos pasos, y el archivo suelto de siempre se sigue importando", async () => {
    const malo = con((p) => void (p.perfiles[0].consignas.co2.maximo_ppm = 9));
    expect(await subir(malo)).toMatchObject({ ok: false, mensaje: expect.stringMatching(/^No se ha importado nada\. .*CO₂/) });
    expect(await acciones.importar(null, formulario({ paso: "importar", contenido: malo }))).toMatchObject({ ok: false, mensaje: expect.stringContaining("CO₂") });
    const suelto = JSON.stringify({ formato: "setops-especies", version: 1, especies: [{ nombre: "Menta", tipo: "planta" }] });
    expect(await subir(suelto)).toMatchObject({ ok: true, mensaje: "Especie importada: «Menta»." });
  });
});

describe("la carpeta especies/", () => {
  const carpeta = path.resolve(__dirname, "../../especies");
  const archivos = readdirSync(carpeta).filter((f) => f.endsWith(".json") && f !== "esquema.json");

  it("tiene al menos un ejemplo", () => expect(archivos.length).toBeGreaterThan(0));

  it.each(archivos)("%s cumple el esquema, dice sus fuentes y se importa", (archivo) => {
    expect(archivo).toMatch(/^[a-z0-9-]+\.json$/);
    const contenido = readFileSync(path.join(carpeta, archivo), "utf8");
    expect(erroresDeEsquema(JSON.parse(contenido))).toEqual([]);
    const r = importarEspecieCompleta(contenido, {}, destino);
    expect(r.fuentes, "di en «fuentes» de dónde salen los valores").not.toBe("");
    expect(importarEspecieCompleta(contenido, {}, destino).especie.situacion).toBe("igual");
  });

  it("el esquema rechaza lo que rechaza la web: una consigna fuera de rango, HTML y campos que no son del formato", () => {
    for (const malo of [
      con((p) => void (p.perfiles[0].consignas.temperatura.objetivo_c = 45)),
      con((p) => void (p.especie.notas.otras = "<b>x</b>")),
      con((p) => void Object.assign(p.recetas[0], { insumos: [] })),
    ]) {
      expect(erroresDeEsquema(JSON.parse(malo))).not.toEqual([]);
    }
  });
});
