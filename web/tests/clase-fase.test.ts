// La clase de las fases de receta (src/lib/clase-fase.ts): la propuesta por sitio y tipo, la
// migración que rellenó las que ya había, los archivos de antes de que hubiera clases y lo que
// la mira en vez del nombre (el tablero por fase, el inicio y el rendimiento).

import { DatabaseSync } from "node:sqlite";
import { beforeEach, describe, expect, it } from "vitest";
import { CLASES_FASE, deducirClaseAntigua, proponerClase, type ClaseFase } from "@/lib/clase-fase";
import { crearCultivo } from "@/lib/cultivos";
import { abrirBaseDeDatos } from "@/lib/db";
import { MIGRACIONES, aplicarMigraciones } from "@/lib/db/migraciones";
import { flujoDeCultivos } from "@/lib/flujo";
import { listarProgramaciones } from "@/lib/programaciones";
import {
  RECETAS_PREDEFINIDAS,
  buscarReceta,
  clasesPorNombre,
  crearCultivoConReceta,
  duplicarReceta,
  guardarReceta,
  idPropio,
  lineaDeTiempo,
  listarRecetas,
  type DatosReceta,
} from "@/lib/recetas";
import { archivoDeReceta, importarReceta } from "@/lib/recetas-archivo";
import { tableroDeFlujo } from "@/lib/tablero-fases";
import { TIPOS_CULTIVO, VOCABULARIO, vocabularioComun, type TipoCultivo } from "@/lib/tipo-cultivo";

const ZONA = "Europe/Madrid";
const DIA = 86_400;
const AHORA = Math.floor(Date.UTC(2026, 11, 1, 12) / 1000);
const GIRGOLA = "predefinida:girgola";

/** La receta de una planta, con nombres de fase que no dicen nada a quien solo piense en setas. */
const ALBAHACA: DatosReceta = {
  nombre: "Albahaca",
  tipo: "planta",
  fases: [
    { nombre: "Germinación", perfil: "predefinido:girgola", dias: 7 },
    { nombre: "Vegetativo", perfil: "predefinido:girgola", dias: 21 },
    { nombre: "Cosecha", perfil: "predefinido:girgola", dias: null },
  ],
};

let db: DatabaseSync;
let caja: number;

beforeEach(() => {
  db = abrirBaseDeDatos(":memory:");
  caja = Number(
    db.prepare("INSERT INTO estaciones (mac, nombre, direccion, origen, plazas) VALUES ('AA:BB:CC:DD:EE:01', 'caja1', 'x', 'manual', 8)").run()
      .lastInsertRowid,
  );
});

const clases = (r: { fases: { clase: ClaseFase }[] }) => r.fases.map((f) => f.clase);

describe("la clase propuesta", () => {
  it("sale del sitio de la fase y del tipo de cultivo", () => {
    const de = (tipo: TipoCultivo, n: number) => Array.from({ length: n }, (_, i) => proponerClase(tipo, i, n));
    expect(de("seta", 3)).toEqual(["arranque", "produccion", "produccion"]);
    expect(de("planta", 2)).toEqual(["arranque", "produccion"]);
    expect(de("planta", 4)).toEqual(["arranque", "crecimiento", "crecimiento", "produccion"]);
    expect(de("brotes", 3)).toEqual(["arranque", "crecimiento", "produccion"]);
    expect(de("propagacion", 3)).toEqual(["arranque", "crecimiento", "crecimiento"]);
  });

  it("es la que lleva una fase guardada sin clase; la elegida manda y una que no existe se rechaza", () => {
    const receta = guardarReceta(ALBAHACA, null, db);
    expect(clases(receta)).toEqual(["arranque", "crecimiento", "produccion"]);
    const id = idPropio(receta.id);
    // Al editarla sin decir el tipo, la propuesta sigue siendo la del suyo.
    expect(clases(guardarReceta({ ...ALBAHACA, tipo: undefined }, id, db))).toEqual(["arranque", "crecimiento", "produccion"]);
    const cambiada = { ...ALBAHACA, fases: ALBAHACA.fases.map((f, i) => (i === 1 ? { ...f, clase: "reposo" as const } : f)) };
    expect(clases(guardarReceta(cambiada, id, db))).toEqual(["arranque", "reposo", "produccion"]);
    expect(clases(duplicarReceta(receta.id, db))).toEqual(["arranque", "reposo", "produccion"]);
    const mala = { ...ALBAHACA, fases: ALBAHACA.fases.map((f) => ({ ...f, clase: "incubacion" as never })) };
    expect(() => guardarReceta(mala, id, db)).toThrow(/clase de la fase 1/);
  });
});

describe("la migración de la clase", () => {
  const ID = MIGRACIONES.find((m) => m.nombre === "clase de las fases de las recetas")!.id;
  const NOMBRES = [
    "Incubación", "INCUBACIÓN y pardeado", "Colonización", "Inoculación", "Inducción", "Fructificación", "Primordios", "Segunda oleada",
    "Cosecha", "Cosecha terminada", "Reposo", "Descanso", "Rehidratación", "Bloque agotado", "Fase final", "Retirada", "Germinación",
    "Enraizado", "Siembra", "Vegetativo", "Crecimiento", "Floración", "Paso A", "Choque",
  ];

  it("rellena las que ya había con la regla de siempre, la misma que al importar un archivo antiguo", () => {
    const vieja = new DatabaseSync(":memory:");
    vieja.exec("PRAGMA foreign_keys = ON;");
    aplicarMigraciones(vieja, MIGRACIONES.filter((m) => m.id < ID));
    const receta = vieja.prepare("INSERT INTO recetas (id, nombre, tipo) VALUES (?, ?, ?)");
    const fase = vieja.prepare("INSERT INTO receta_fases (receta_id, orden, nombre, perfil, dias) VALUES (?, ?, ?, ?, NULL)");
    const casos: { id: number; orden: number; nombre: string; perfil: string; tipo: TipoCultivo }[] = [];
    let id = 0;
    for (const tipo of ["seta", "planta"] as const) {
      for (const perfil of ["predefinido:incubacion", "propio:1"]) {
        id++;
        receta.run(id, `R${id}`, tipo);
        // Cada nombre, en la primera fase y fuera de ella.
        NOMBRES.forEach((nombre, i) => {
          if (i > 0) {
            fase.run(id, i, nombre, perfil);
            casos.push({ id, orden: i, nombre, perfil, tipo });
          }
        });
        fase.run(id, 0, "Paso A", perfil);
        casos.push({ id, orden: 0, nombre: "Paso A", perfil, tipo });
      }
    }
    expect(aplicarMigraciones(vieja)).toContain(ID);
    const leer = vieja.prepare("SELECT clase FROM receta_fases WHERE receta_id = ? AND orden = ?");
    for (const c of casos) {
      expect((leer.get(c.id, c.orden) as { clase: string }).clase, JSON.stringify(c)).toBe(deducirClaseAntigua(c, c.orden, c.tipo));
    }
    vieja.close();
  });

  it("la regla antigua: por el nombre y, si no dice nada, por el perfil y el sitio", () => {
    const de = (nombre: string, indice: number, perfil = "propio:1", tipo: TipoCultivo = "seta") => deducirClaseAntigua({ nombre, perfil }, indice, tipo);
    expect([de("Colonización", 0), de("Inducción", 1), de("Descanso", 2), de("Cosecha terminada", 3)]).toEqual(["arranque", "produccion", "reposo", "final"]);
    expect(de("Paso A", 0, "predefinido:incubacion")).toBe("arranque");
    expect(de("Paso C", 2, "predefinido:incubacion")).toBe("reposo");
    expect(de("Paso B", 1)).toBe("produccion");
    expect(["Germinación", "Vegetativo", "Cosecha"].map((n, i) => de(n, i, "propio:1", "planta"))).toEqual(["arranque", "crecimiento", "produccion"]);
  });

  it("las predefinidas de setas llevan la clase que se les deducía", () => {
    for (const r of RECETAS_PREDEFINIDAS.filter((x) => x.tipo === "seta")) {
      expect(clases(r), r.nombre).toEqual(r.fases.map((f, i) => deducirClaseAntigua(f, i, r.tipo)));
    }
  });
});

describe("la clase en el archivo de receta", () => {
  it("va y vuelve con la receta, aunque no sea la que se propondría", () => {
    const rara = guardarReceta({ ...ALBAHACA, fases: ALBAHACA.fases.map((f, i) => ({ ...f, clase: CLASES_FASE[4 - i] })) }, null, db);
    const archivo = archivoDeReceta(rara, db);
    expect(archivo).toMatchObject({ version: 4, fases: [{ clase: "final" }, { clase: "reposo" }, { clase: "produccion" }] });
    const destino = abrirBaseDeDatos(":memory:");
    expect(clases(importarReceta(JSON.stringify(archivo), destino).receta)).toEqual(["final", "reposo", "produccion"]);
  });

  it("en un archivo de antes se deduce por el nombre, y lo que traiga en ese campo no se lee", () => {
    const archivo = archivoDeReceta(buscarReceta("predefinida:girgola-oleadas", db)!, db);
    const fases = archivo.fases.map((f) => ({ ...f, clase: "crecimiento" }));
    for (const version of [1, 2]) {
      const { receta } = importarReceta(JSON.stringify({ ...archivo, nombre: `De la ${version}`, version, fases }), db);
      expect(clases(receta)).toEqual(["arranque", "produccion", "reposo", "final"]);
    }
    const planta = archivoDeReceta(guardarReceta(ALBAHACA, null, db), db);
    const sinClase = planta.fases.map((f) => ({ ...f, clase: undefined }));
    expect(clases(importarReceta(JSON.stringify({ ...planta, version: 2, fases: sinClase }), db).receta)).toEqual(["arranque", "crecimiento", "produccion"]);
  });

  it("una clase que no existe: error claro y nada guardado", () => {
    const archivo = archivoDeReceta(buscarReceta(GIRGOLA, db)!, db);
    const fases = archivo.fases.map((f) => ({ ...f, clase: "incubacion" }));
    expect(() => importarReceta(JSON.stringify({ ...archivo, fases }), db)).toThrow(/«clase» de la fase 1 tiene que ser una de: arranque/);
    expect(db.prepare("SELECT COUNT(*) AS n FROM recetas").get()).toEqual({ n: 0 });
  });
});

describe("el tablero por clase de fase", () => {
  const tablero = () => tableroDeFlujo(flujoDeCultivos(AHORA, ZONA, db));
  const donde = () => Object.fromEntries(tablero().columnas.map((c) => [c.titulo, c.tarjetas.map((t) => t.cultivo.nombre)]));
  const planta = (nombre: string, dias: number) =>
    crearCultivoConReceta(caja, { nombre, tipo: "planta", inicio: AHORA - dias * DIA }, "propia:1", ZONA, AHORA, db).cultivo;

  it("«Germinación → Vegetativo → Cosecha» cae en sus columnas, con los nombres de las plantas", () => {
    guardarReceta(ALBAHACA, null, db);
    planta("Recién sembrada", 1);
    planta("Creciendo", 10);
    planta("De corte", 40);
    expect(donde()).toEqual({ Germinación: ["Recién sembrada"], Vegetativo: ["Creciendo"], Producción: ["De corte"], Terminado: [] });
    expect(tablero().columnas.map((c) => c.id)).toEqual(["arranque", "crecimiento", "produccion", "final"]);
  });

  it("solo con setas, las cuatro columnas de siempre", () => {
    crearCultivoConReceta(caja, { nombre: "Gírgola", inicio: AHORA - DIA }, GIRGOLA, ZONA, AHORA, db);
    expect(donde()).toEqual({ Incubación: ["Gírgola"], Fructificación: [], Reposo: [], Cosechado: [] });
  });

  it("con tipos mezclados, un solo juego de columnas con nombres genéricos, también en «Pasar a…»", () => {
    guardarReceta(ALBAHACA, null, db);
    planta("Albahaca", 10);
    crearCultivoConReceta(caja, { nombre: "Gírgola", inicio: AHORA - DIA }, GIRGOLA, ZONA, AHORA, db);
    expect(donde()).toEqual({ Arranque: ["Gírgola"], Crecimiento: ["Albahaca"], Producción: [], Reposo: [], Final: [] });
    const girgola = tablero().columnas[0].tarjetas[0];
    expect(girgola.opciones.map((o) => [o.fase, o.titulo])).toEqual([["Fructificación", "Producción"]]);
  });

  it("una columna que no es habitual del tipo sale si la receta de algún cultivo la usa", () => {
    guardarReceta(
      { nombre: "Seta rara", fases: [{ nombre: "A", perfil: "predefinido:girgola", dias: 5 }, { nombre: "B", clase: "crecimiento", perfil: "predefinido:girgola", dias: null }] },
      null,
      db,
    );
    crearCultivoConReceta(caja, { nombre: "Rara", inicio: AHORA - DIA }, "propia:1", ZONA, AHORA, db);
    expect(tablero().columnas.map((c) => c.id)).toEqual([...CLASES_FASE]);
  });

  it("los nombres comunes a los tipos que hay se conservan, y todos los tipos nombran todas las clases", () => {
    for (const t of TIPOS_CULTIVO) expect(Object.keys(VOCABULARIO[t].fases)).toEqual([...CLASES_FASE]);
    const comun = vocabularioComun(["planta", "brotes"]).fases;
    expect([comun.arranque.titulo, comun.crecimiento.titulo, comun.final.titulo]).toEqual(["Germinación", "Crecimiento", "Terminado"]);
    expect(vocabularioComun(["seta", "brotes"]).fases.arranque.titulo).toBe("Arranque");
  });
});

describe("la clase de la fase en la que está un cultivo", () => {
  it("la da su línea de tiempo, para la cuenta de la próxima cosecha", () => {
    const receta = guardarReceta(ALBAHACA, null, db);
    const { cultivo } = crearCultivoConReceta(caja, { nombre: "Albahaca", tipo: "planta", inicio: AHORA }, receta.id, ZONA, AHORA, db);
    const en = (dias: number) => lineaDeTiempo(listarProgramaciones(cultivo.id, db), AHORA + dias * DIA, ZONA, receta)?.actual?.clase;
    expect([en(1), en(10), en(40)]).toEqual(["arranque", "crecimiento", "produccion"]);
    expect(lineaDeTiempo(listarProgramaciones(cultivo.id, db), AHORA + DIA, ZONA)?.actual?.clase).toBeNull();
  });

  it("para lo anotado en el diario, la de la fase de receta de ese nombre; sin receta, ninguna", () => {
    const receta = guardarReceta(ALBAHACA, null, db);
    const { cultivo } = crearCultivoConReceta(caja, { nombre: "Albahaca", tipo: "planta", inicio: AHORA }, receta.id, ZONA, AHORA, db);
    const claseDe = clasesPorNombre(cultivo, listarProgramaciones(cultivo.id, db), listarRecetas(db));
    expect([claseDe("germinacion"), claseDe("Cosecha"), claseDe("Otra cosa")]).toEqual(["arranque", "produccion", null]);
    const suelto = crearCultivo(caja, { nombre: "Suelto", inicio: AHORA }, db);
    expect(clasesPorNombre(suelto, [], listarRecetas(db))("Fructificación")).toBeNull();
  });
});
