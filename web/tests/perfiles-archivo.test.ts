// Exportar e importar un paquete de perfiles de consignas (src/lib/perfiles-archivo.ts).

import type { DatabaseSync } from "node:sqlite";
import { beforeEach, describe, expect, it } from "vitest";
import { abrirBaseDeDatos } from "@/lib/db";
import { PerfilInvalido, crearPerfil, listarPerfilesPropios, type DatosPerfil } from "@/lib/perfiles";
import {
  FORMATO_ARCHIVO_PERFILES,
  MAXIMO_PERFILES_ARCHIVO,
  TAMANO_MAXIMO_ARCHIVO_PERFILES,
  VERSION_ARCHIVO_SIN_TRAMOS,
  archivoDePerfiles,
  importarPerfiles,
  leerArchivoPerfiles,
  planDeImportacion,
  respuestaArchivoPerfiles,
  rutaDescargaPerfiles,
  type ArchivoPerfiles,
} from "@/lib/perfiles-archivo";
import { FaltaPerfilDeReceta, importarReceta } from "@/lib/recetas-archivo";
import { respondeCon401 } from "@/lib/sesion";

const DIA = {
  humedad: { objetivo_pct: 90, banda_pct: 4 },
  co2: { maximo_ppm: 900 },
  temperatura: { objetivo_c: 20, banda_c: 1.5 },
  renovacion: { periodo_s: 900, duracion_s: 60 },
};
const NOCHE = { ...DIA, temperatura: { objetivo_c: 16, banda_c: 1 } };

const FRESCA: DatosPerfil = {
  nombre: "Fructi fresca",
  descripcion: "Para el invierno.",
  consignas: DIA,
  noche: { activa: true, dia_desde: "7:30", noche_desde: "21:00", consignas: NOCHE },
};
const SIN_NOCHE: DatosPerfil = { nombre: "Colonización lenta", descripcion: "", consignas: { ...DIA, co2: { maximo_ppm: 4000 } }, noche: null };

let origen: DatabaseSync;
let destino: DatabaseSync;

/** El paquete de la base de origen, con sus dos perfiles propios. */
function paquete(): ArchivoPerfiles {
  crearPerfil(FRESCA, origen);
  crearPerfil(SIN_NOCHE, origen);
  return archivoDePerfiles(listarPerfilesPropios(origen), new Date("2026-12-22T10:00:00Z"));
}

/** Los propios de una base sin su id, para compararlos con los de otra. */
const sinIds = (db: DatabaseSync) => listarPerfilesPropios(db).map((p) => ({ ...p, id: "" }));

beforeEach(() => {
  origen = abrirBaseDeDatos(":memory:");
  destino = abrirBaseDeDatos(":memory:");
});

describe("exportar", () => {
  it("lleva formato, versión, fecha y, por perfil, nombre, descripción, consignas y noche, sin ids", () => {
    const a = paquete();
    expect(a.formato).toBe(FORMATO_ARCHIVO_PERFILES);
    // Sin tramos de más en ningún perfil, la versión anterior: una web más antigua lo sigue importando.
    expect(a.version).toBe(VERSION_ARCHIVO_SIN_TRAMOS);
    expect(a.exportado_en).toBe("2026-12-22T10:00:00.000Z");
    expect(a.perfiles).toEqual([
      { nombre: "Colonización lenta", descripcion: "", consignas: { ...DIA, co2: { maximo_ppm: 4000 } }, noche: null, luz: null, luz_brillo_pct: null, riego_umbral_pct: null, agua: null, luces: null },
      {
        nombre: "Fructi fresca",
        descripcion: "Para el invierno.",
        consignas: DIA,
        noche: { activa: true, dia_desde_min: 450, noche_desde_min: 1260, consignas: NOCHE },
        luz: null,
        luz_brillo_pct: null,
        riego_umbral_pct: null,
        agua: null,
        luces: null,
      },
    ]);
    expect(JSON.stringify(a)).not.toMatch(/"id"|propio:/);
  });

  it("la descarga es un adjunto perfiles.json con todos los propios o solo los pedidos", async () => {
    paquete();
    const todos = respuestaArchivoPerfiles([], origen);
    expect(todos.status).toBe(200);
    expect(todos.headers.get("content-disposition")).toBe('attachment; filename="perfiles.json"');
    expect(todos.headers.get("content-type")).toBe("application/json; charset=utf-8");
    expect(((await todos.json()) as ArchivoPerfiles).perfiles.map((p) => p.nombre)).toEqual(["Colonización lenta", "Fructi fresca"]);

    const uno = (await respuestaArchivoPerfiles(["1"], origen).json()) as ArchivoPerfiles;
    expect(uno.perfiles.map((p) => p.nombre)).toEqual(["Fructi fresca"]);
    expect(rutaDescargaPerfiles()).toBe("/perfiles/perfiles.json");
    expect(rutaDescargaPerfiles(["propio:1", 2])).toBe("/perfiles/perfiles.json?perfil=1&perfil=2");
  });

  it("un perfil que no existe, un id que no vale o una base sin propios dan 404, no un archivo a medias", () => {
    paquete();
    expect(respuestaArchivoPerfiles(["1", "99"], origen).status).toBe(404);
    expect(respuestaArchivoPerfiles(["predefinido:girgola"], origen).status).toBe(404);
    expect(respuestaArchivoPerfiles([], destino).status).toBe(404);
    // Sin sesión, el proxy responde 401 (como a un CSV), no la redirección a /entrar.
    expect(respondeCon401("/perfiles/perfiles.json", "GET")).toBe(true);
    expect(respondeCon401("/perfiles", "GET")).toBe(false);
  });
});

describe("importar", () => {
  it("ida y vuelta: en una base vacía crea los perfiles con sus valores, su descripción y su noche", () => {
    const texto = JSON.stringify(paquete());
    expect(planDeImportacion(leerArchivoPerfiles(texto), destino).map((p) => p.situacion)).toEqual(["nuevo", "nuevo"]);
    const hechos = importarPerfiles(texto, {}, destino);
    expect(hechos.map((h) => h.hecho)).toEqual(["creado", "creado"]);
    expect(sinIds(destino)).toEqual(sinIds(origen));
    // Y lo que exporta el destino es lo mismo que salió del origen, salvo la fecha.
    const vuelta = archivoDePerfiles(listarPerfilesPropios(destino), new Date(0));
    expect(vuelta.perfiles).toEqual(paquete2(texto).perfiles);
  });

  it("repetido: importar dos veces el mismo archivo omite los que ya están iguales", () => {
    const texto = JSON.stringify(paquete());
    importarPerfiles(texto, {}, destino);
    expect(planDeImportacion(leerArchivoPerfiles(texto), destino).map((p) => p.situacion)).toEqual(["igual", "igual"]);
    expect(importarPerfiles(texto, {}, destino).map((h) => h.hecho)).toEqual(["omitido", "omitido"]);
    expect(listarPerfilesPropios(destino)).toHaveLength(2);
  });

  it("mismo nombre con otros valores: por defecto entra como «… (copia)» y el de aquí no cambia", () => {
    const texto = JSON.stringify(paquete());
    const mio = crearPerfil({ ...FRESCA, nombre: "fructi FRESCA", consignas: { ...DIA, co2: { maximo_ppm: 1200 } } }, destino);
    const plan = planDeImportacion(leerArchivoPerfiles(texto), destino);
    expect(plan[1]).toMatchObject({ situacion: "choque", existente: { id: mio.id, nombre: "fructi FRESCA" }, nombreCopia: "Fructi fresca (copia)" });

    const hechos = importarPerfiles(texto, {}, destino);
    expect(hechos[1]).toMatchObject({ hecho: "copiado", perfil: { nombre: "Fructi fresca (copia)" } });
    const nombres = listarPerfilesPropios(destino).map((p) => [p.nombre, p.consignas.co2.maximo_ppm]);
    expect(nombres).toEqual([
      ["Colonización lenta", 4000],
      ["fructi FRESCA", 1200],
      ["Fructi fresca (copia)", 900],
    ]);
    // Otra vez: la copia ya está con esos valores, así que se omite en vez de «(copia 2)».
    expect(importarPerfiles(texto, {}, destino).map((h) => h.hecho)).toEqual(["omitido", "omitido"]);
    expect(listarPerfilesPropios(destino)).toHaveLength(3);
  });

  it("mismo nombre con otros valores y «sustituir»: el de aquí conserva su id y toma los valores del archivo", () => {
    const texto = JSON.stringify(paquete());
    const mio = crearPerfil({ ...FRESCA, descripcion: "La mía", consignas: { ...DIA, co2: { maximo_ppm: 1200 } }, noche: null }, destino);
    const hechos = importarPerfiles(texto, { "FRUCTI fresca": "sustituir" }, destino);
    expect(hechos[1]).toEqual({ nombre: "Fructi fresca", hecho: "sustituido", perfil: { id: mio.id, nombre: "Fructi fresca" } });
    expect(sinIds(destino)).toEqual(sinIds(origen));
  });

  it("con el nombre de un predefinido entra como copia, sin tocar el predefinido", () => {
    const archivo = { ...paquete(), perfiles: [{ ...paquete2().perfiles[0], nombre: "Incubación (colonización)" }] };
    const plan = planDeImportacion(leerArchivoPerfiles(JSON.stringify(archivo)), destino);
    expect(plan[0]).toMatchObject({ situacion: "predefinido", nombreCopia: "Incubación (colonización) (copia)" });
    // Aunque se pida sustituir: un predefinido no se cambia.
    const hechos = importarPerfiles(JSON.stringify(archivo), { "Incubación (colonización)": "sustituir" }, destino);
    expect(hechos[0]).toMatchObject({ hecho: "copiado", perfil: { nombre: "Incubación (colonización) (copia)" } });
    expect(importarPerfiles(JSON.stringify(archivo), {}, destino)[0].hecho).toBe("omitido");
  });

  it("las copias de un mismo paquete no se pisan entre sí ni con los nuevos", () => {
    crearPerfil({ ...SIN_NOCHE, nombre: "A" }, destino);
    const base = paquete2().perfiles[1];
    const archivo = { formato: FORMATO_ARCHIVO_PERFILES, version: 1, perfiles: [{ ...base, nombre: "A" }, { ...base, nombre: "A (copia)" }] };
    const hechos = importarPerfiles(JSON.stringify(archivo), {}, destino);
    expect(hechos.map((h) => [h.hecho, h.perfil.nombre])).toEqual([
      ["copiado", "A (copia 2)"],
      ["creado", "A (copia)"],
    ]);
  });

  it("solo lee los campos conocidos: ids, la ráfaga de la caja y lo demás se ignoran", () => {
    const archivo = {
      formato: FORMATO_ARCHIVO_PERFILES,
      version: 1,
      otra_cosa: true,
      perfiles: [{ id: "propio:7", propio: false, nombre: "  Con   extras ", consignas: { ...DIA, humedad: { ...DIA.humedad, rafaga_s: 30, reposo_s: 90 } } }],
    };
    importarPerfiles(JSON.stringify(archivo), {}, destino);
    expect(listarPerfilesPropios(destino)).toEqual([
      { id: "propio:1", nombre: "Con extras", descripcion: "", propio: true, consignas: DIA, noche: null, luz: null, luz_brillo_pct: null, riego_umbral_pct: null, agua: null, luces: null },
    ]);
  });

  /** Un paquete de dos perfiles buenos en el que se estropea algo del segundo. */
  const conSegundo = (cambio: (p: Record<string, unknown>) => Record<string, unknown>) => () => {
    const a = paquete2();
    return JSON.stringify({ ...a, perfiles: [a.perfiles[0], cambio(structuredClone(a.perfiles[1]) as unknown as Record<string, unknown>)] });
  };
  const malos: [string, () => string, RegExp][] = [
    ["que no es JSON", () => '{"formato": "setops-perfiles", ', /no es un JSON válido/],
    ["de otro formato", () => JSON.stringify({ formato: "otra-cosa", version: 1, perfiles: [] }), /no es un paquete de perfiles de SetOps/],
    ["que es una receta", () => JSON.stringify({ formato: "setops-receta", version: 1, fases: [] }), /es una receta, no un paquete de perfiles/],
    ["que es una lista", () => "[1, 2]", /no es un paquete de perfiles/],
    ["de otra versión", () => JSON.stringify({ ...paquete2(), version: 8 }), /otra versión del formato \(8\).*solo lee hasta la 7/],
    ["sin versión", () => JSON.stringify({ formato: FORMATO_ARCHIVO_PERFILES, perfiles: [] }), /sin versión/],
    ["sin lista de perfiles", () => JSON.stringify({ formato: FORMATO_ARCHIVO_PERFILES, version: 1, perfiles: {} }), /«perfiles» tiene que ser una lista/],
    ["sin ningún perfil", () => JSON.stringify({ formato: FORMATO_ARCHIVO_PERFILES, version: 1, perfiles: [] }), /no trae ningún perfil/],
    [
      "con demasiados perfiles",
      () => JSON.stringify({ formato: FORMATO_ARCHIVO_PERFILES, version: 1, perfiles: Array.from({ length: MAXIMO_PERFILES_ARCHIVO + 1 }, () => 1) }),
      /demasiados perfiles/,
    ],
    ["demasiado grande", () => `{"formato":"setops-perfiles","relleno":"${"x".repeat(TAMANO_MAXIMO_ARCHIVO_PERFILES)}"}`, /demasiado grande/],
    ["con un perfil que no es un objeto", conSegundo(() => "hola" as unknown as Record<string, unknown>), /el perfil 2 no vale/],
    ["con un perfil sin nombre", conSegundo((p) => ({ ...p, nombre: "   " })), /el perfil 2 no tiene nombre/],
    ["con un nombre demasiado largo", conSegundo((p) => ({ ...p, nombre: "x".repeat(61) })), /el nombre de el perfil 2 .* pasa de 60 caracteres/],
    ["con una descripción demasiado larga", conSegundo((p) => ({ ...p, descripcion: "x".repeat(301) })), /descripción de el perfil 2 \(«Fructi fresca»\) pasa de 300/],
    ["con una descripción que no es texto", conSegundo((p) => ({ ...p, descripcion: 3 })), /descripción .* tiene que ser un texto/],
    ["sin consignas", conSegundo((p) => ({ ...p, consignas: undefined })), /a el perfil 2 \(«Fructi fresca»\) le faltan las consignas/],
    ["sin un grupo", conSegundo((p) => ({ ...p, consignas: { ...DIA, co2: undefined } })), /le falta el grupo «co2»/],
    [
      "con un valor que no es un número",
      conSegundo((p) => ({ ...p, consignas: { ...DIA, co2: { maximo_ppm: "900" } } })),
      /«co2.maximo_ppm» de el perfil 2 \(«Fructi fresca»\) tiene que ser un número/,
    ],
    [
      "con un valor fuera de rango",
      conSegundo((p) => ({ ...p, consignas: { ...DIA, humedad: { objetivo_pct: 150, banda_pct: 4 } } })),
      /el perfil 2 \(«Fructi fresca»\) tiene valores que no valen: HR objetivo: debe estar entre/,
    ],
    [
      "con un grupo que un perfil no guarda",
      conSegundo((p) => ({ ...p, consignas: { ...DIA, tiempos_maximos: { calentador_s: 99999 } } })),
      /un perfil no guarda este grupo/,
    ],
    [
      "con la noche fuera de rango, aunque esté desactivada",
      conSegundo((p) => ({ ...p, noche: { activa: false, dia_desde_min: 480, noche_desde_min: 1200, consignas: { ...DIA, co2: { maximo_ppm: 1 } } } })),
      /el perfil 2 \(«Fructi fresca»\) tiene valores que no valen: De noche, CO₂ máximo/,
    ],
    [
      "con el día y la noche a la misma hora",
      conSegundo((p) => ({ ...p, noche: { activa: true, dia_desde_min: 480, noche_desde_min: 480, consignas: DIA } })),
      /no pueden empezar a la misma hora/,
    ],
    [
      "con una hora de la noche que no es un número",
      conSegundo((p) => ({ ...p, noche: { activa: true, dia_desde_min: "8:00", noche_desde_min: 1200, consignas: DIA } })),
      /«noche.dia_desde_min» .* número de minutos/,
    ],
    [
      "con una hora de la noche imposible",
      conSegundo((p) => ({ ...p, noche: { activa: true, dia_desde_min: 480, noche_desde_min: 1440, consignas: DIA } })),
      /Empieza la noche: no es una hora válida/,
    ],
    ["con dos perfiles que se llaman igual", conSegundo((p) => ({ ...p, nombre: "colonización LENTA" })), /los perfiles 1 y 2 se llaman igual/],
  ];

  it.each(malos)("un archivo %s no guarda ninguno y dice por qué", (_caso, archivo, mensaje) => {
    crearPerfil({ ...SIN_NOCHE, nombre: "Ya estaba" }, destino);
    const antes = listarPerfilesPropios(destino);
    let error: unknown;
    try {
      importarPerfiles(archivo(), {}, destino);
    } catch (e) {
      error = e;
    }
    expect(error).toBeInstanceOf(PerfilInvalido);
    expect((error as Error).message).toMatch(mensaje);
    // Todo o nada: tampoco el primero, que sí valía.
    expect(listarPerfilesPropios(destino)).toEqual(antes);
  });

  it("todo o nada también si falla al guardar: lo ya escrito se deshace", () => {
    const texto = JSON.stringify(paquete());
    // Un disparador que hace fallar la segunda escritura, con la primera ya hecha.
    destino.exec("CREATE TRIGGER falla BEFORE INSERT ON perfiles WHEN NEW.nombre = 'Fructi fresca' BEGIN SELECT RAISE(ABORT, 'no'); END");
    expect(() => importarPerfiles(texto, {}, destino)).toThrow();
    expect(listarPerfilesPropios(destino)).toEqual([]);
    expect(destino.isTransaction).toBe(false);
  });
});

describe("antes de una receta", () => {
  it("una receta con un perfil propio que falta remite al paquete de perfiles, y con él importado entra", () => {
    const perfiles = JSON.stringify(paquete());
    const receta = JSON.stringify({
      formato: "setops-receta",
      version: 1,
      nombre: "Con el mío",
      fases: [{ nombre: "Fructificación", perfil: "propio:1", perfil_nombre: "Fructi fresca", dias: null }],
    });
    let error: unknown;
    try {
      importarReceta(receta, destino);
    } catch (e) {
      error = e;
    }
    expect(error).toBeInstanceOf(FaltaPerfilDeReceta);
    expect((error as Error).message).toMatch(/importa antes en Perfiles el paquete de perfiles/);

    importarPerfiles(perfiles, {}, destino);
    const { receta: importada } = importarReceta(receta, destino);
    expect(importada.fases[0].perfil).toBe(listarPerfilesPropios(destino).find((p) => p.nombre === "Fructi fresca")!.id);
  });
});

/** El paquete de `paquete()` sin volver a crear los perfiles: el de un texto, o uno de otra base igual. */
function paquete2(texto?: string): ArchivoPerfiles {
  if (texto) return JSON.parse(texto) as ArchivoPerfiles;
  const db = abrirBaseDeDatos(":memory:");
  crearPerfil(FRESCA, db);
  crearPerfil(SIN_NOCHE, db);
  return archivoDePerfiles(listarPerfilesPropios(db), new Date("2026-12-22T10:00:00Z"));
}
