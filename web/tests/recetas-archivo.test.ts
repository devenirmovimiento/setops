// Exportar e importar una receta como archivo JSON (src/lib/recetas-archivo.ts).

import type { DatabaseSync } from "node:sqlite";
import { beforeEach, describe, expect, it } from "vitest";
import { abrirBaseDeDatos } from "@/lib/db";
import { consumosDeRecetas, crearInsumo, guardarConsumoDeReceta } from "@/lib/inventario";
import { guardarPerfil } from "@/lib/perfiles";
import { respondeCon401 } from "@/lib/sesion";
import { RecetaInvalida, buscarReceta, guardarReceta, listarRecetasPropias, type DatosReceta } from "@/lib/recetas";
import {
  FORMATO_ARCHIVO_RECETA,
  TAMANO_MAXIMO_ARCHIVO_RECETA,
  VERSION_ARCHIVO_RECETA,
  archivoDeReceta,
  idDeSegmento,
  importarReceta,
  nombreArchivoReceta,
  respuestaArchivoReceta,
  rutaDescargaReceta,
  type ArchivoReceta,
} from "@/lib/recetas-archivo";

const ZONA = "Europe/Madrid";
const CONSIGNAS = {
  humedad: { objetivo_pct: 90, banda_pct: 4 },
  co2: { maximo_ppm: 900 },
  temperatura: { objetivo_c: 20, banda_c: 1.5 },
  renovacion: { periodo_s: 900, duracion_s: 60 },
};

/** Una receta propia con ramas, un bucle, tareas, un perfil propio y consumo de insumos. */
const OLEADAS: DatosReceta = {
  nombre: "Ostra en bloque",
  descripcion: "Tres oleadas y a casa.",
  fases: [
    {
      nombre: "Incubación",
      perfil: "predefinido:incubacion",
      dias: 14,
      tareas: [{ titulo: "Mirar la contaminación", tipo: "cultivo", dia: 3, repetir_dias: 4 }],
    },
    { nombre: "Fructificación", perfil: "PROPIO", dias: null, tareas: [] },
    { nombre: "Reposo", perfil: "predefinido:incubacion", dias: 7, tareas: [] },
    { nombre: "Fin", perfil: "predefinido:incubacion", dias: null, tareas: [] },
  ],
  transiciones: [
    { desde: 0, a: 1, condicion: "dias", hito: null, max_vueltas: null, nombre: "" },
    { desde: 1, a: 2, condicion: "hito", hito: { tipo: "cosecha", marca: null }, max_vueltas: 2, nombre: "Otra oleada" },
    { desde: 1, a: 3, condicion: "hito", hito: { tipo: null, marca: "agotado" }, max_vueltas: null, nombre: "Terminar" },
    { desde: 1, a: 3, condicion: "manual", hito: null, max_vueltas: null, nombre: "" },
    { desde: 2, a: 1, condicion: "dias", hito: null, max_vueltas: null, nombre: "Otra oleada" },
  ],
};

let origen: DatabaseSync;
let destino: DatabaseSync;

function recetaDeOrigen(): ArchivoReceta {
  const perfil = guardarPerfil("Fructi fresca", CONSIGNAS, origen).perfil.id;
  const r = guardarReceta({ ...OLEADAS, fases: OLEADAS.fases.map((f) => (f.perfil === "PROPIO" ? { ...f, perfil } : f)) }, null, origen);
  const paja = crearInsumo({ nombre: "Paja picada", categoria: "sustrato", unidad: "kg" }, { zona: ZONA }, origen);
  const grano = crearInsumo({ nombre: "Grano de mijo", categoria: "grano", unidad: "g" }, { zona: ZONA }, origen);
  guardarConsumoDeReceta(r.id, [{ insumo_id: paja.id, cantidad: 2.5 }, { insumo_id: grano.id, cantidad: 300 }], origen);
  return archivoDeReceta(r, origen);
}

/** Lo que tiene que salir igual, sin los ids de perfil propio (son de cada base). */
function comparable(a: ArchivoReceta) {
  return { ...a, fases: a.fases.map((f) => ({ ...f, perfil: f.perfil.startsWith("propio:") ? "propio" : f.perfil })) };
}

beforeEach(() => {
  origen = abrirBaseDeDatos(":memory:");
  destino = abrirBaseDeDatos(":memory:");
});

describe("exportar", () => {
  it("lleva formato, versión, especie, fases con el nombre del perfil, transiciones e insumos por nombre", () => {
    const a = recetaDeOrigen();
    expect(a.formato).toBe(FORMATO_ARCHIVO_RECETA);
    expect(a.version).toBe(VERSION_ARCHIVO_RECETA);
    expect(a.nombre).toBe("Ostra en bloque");
    expect(a.especie).toBeNull();
    expect(a.fases[1]).toMatchObject({ nombre: "Fructificación", perfil_nombre: "Fructi fresca", dias: null });
    expect(a.fases[0].tareas).toEqual([{ titulo: "Mirar la contaminación", tipo: "cultivo", dia: 3, repetir_dias: 4 }]);
    expect(a.transiciones).toHaveLength(5);
    expect(a.insumos).toEqual([
      { nombre: "Grano de mijo", unidad: "g", cantidad: 300 },
      { nombre: "Paja picada", unidad: "kg", cantidad: 2.5 },
    ]);
    expect(archivoDeReceta(buscarReceta("predefinida:girgola", origen)!, origen).especie).toBe("Gírgola");
  });

  it("la ruta de descarga ida y vuelta, el nombre del archivo y la respuesta", async () => {
    expect(rutaDescargaReceta("predefinida:girgola-verano")).toBe("/recetas/predefinida-girgola-verano/receta.json");
    expect(idDeSegmento("predefinida-girgola-verano")).toBe("predefinida:girgola-verano");
    expect(idDeSegmento("propia-12")).toBe("propia:12");
    expect(idDeSegmento("..")).toBeNull();
    expect(nombreArchivoReceta("Gírgola por oleadas")).toBe("setops-receta-girgola-por-oleadas.json");

    const r = respuestaArchivoReceta("predefinida-girgola", origen);
    expect(r.status).toBe(200);
    expect(r.headers.get("content-type")).toBe("application/json; charset=utf-8");
    expect(r.headers.get("content-disposition")).toBe('attachment; filename="setops-receta-girgola.json"');
    expect((await r.json()).nombre).toBe("Gírgola");
    expect(respuestaArchivoReceta("propia-99", origen).status).toBe(404);
    expect(respuestaArchivoReceta("otra-cosa", origen).status).toBe(404);
    // Sin sesión, el proxy responde 401 (como a un CSV), no la redirección a /entrar.
    expect(respondeCon401("/recetas/propia-3/receta.json", "GET")).toBe(true);
    expect(respondeCon401("/recetas", "GET")).toBe(false);
  });
});

describe("importar", () => {
  it("ida y vuelta: exportar e importar en una base vacía da una receta igual", () => {
    const exportada = recetaDeOrigen();
    // Otro perfil antes, para que el propio tenga otro id en el destino.
    guardarPerfil("Otro", CONSIGNAS, destino);
    guardarPerfil("fructi fresca", CONSIGNAS, destino);
    crearInsumo({ nombre: "paja picada", categoria: "sustrato", unidad: "kg" }, { zona: ZONA }, destino);

    const { receta, renombradaDe, sinEnlazar } = importarReceta(JSON.stringify(exportada), destino);
    expect(renombradaDe).toBeNull();
    expect(receta.propia).toBe(true);
    expect(receta.fases[1].perfil).toBe("propio:2");
    // Igual salvo el insumo que no está en el inventario de destino.
    const vuelta = archivoDeReceta(receta, destino);
    expect(comparable(vuelta)).toEqual(
      comparable({
        ...exportada,
        fases: exportada.fases.map((f) => (f.perfil_nombre === "Fructi fresca" ? { ...f, perfil_nombre: "fructi fresca" } : f)),
        insumos: [{ nombre: "paja picada", unidad: "kg", cantidad: 2.5 }],
      }),
    );
    expect(sinEnlazar).toEqual(["Grano de mijo (g)"]);
    expect(consumosDeRecetas(destino)[receta.id]).toEqual([{ insumo_id: 1, cantidad: 2.5 }]);
  });

  it("una predefinida exportada se importa en una base vacía como copia propia, con todo lo demás igual", () => {
    const exportada = archivoDeReceta(buscarReceta("predefinida:girgola-oleadas", origen)!, origen);
    const { receta, renombradaDe, sinEnlazar } = importarReceta(JSON.stringify(exportada), destino);
    expect(renombradaDe).toBe("Gírgola por oleadas");
    expect(receta.nombre).toBe("Gírgola por oleadas (copia)");
    expect(sinEnlazar).toEqual([]);
    expect({ ...archivoDeReceta(receta, destino), nombre: exportada.nombre }).toEqual(exportada);
    // Otra vez: «(copia 2)».
    expect(importarReceta(JSON.stringify(exportada), destino).receta.nombre).toBe("Gírgola por oleadas (copia 2)");
  });

  it("con el nombre de una propia que ya existe, se guarda como copia", () => {
    const exportada = recetaDeOrigen();
    guardarPerfil("Fructi fresca", CONSIGNAS, destino);
    importarReceta(JSON.stringify(exportada), destino);
    const otra = importarReceta(JSON.stringify(exportada), destino);
    expect(otra.receta.nombre).toBe("Ostra en bloque (copia)");
    expect(otra.renombradaDe).toBe("Ostra en bloque");
  });

  it("una receta lineal sin transiciones en el archivo sigue siendo lineal", () => {
    const archivo = {
      formato: FORMATO_ARCHIVO_RECETA,
      version: VERSION_ARCHIVO_RECETA,
      nombre: "Rápida",
      fases: [
        { nombre: "A", perfil: "predefinido:incubacion", dias: 10 },
        { nombre: "B", perfil: "predefinido:girgola", dias: null },
      ],
    };
    const { receta } = importarReceta(JSON.stringify(archivo), destino);
    expect(receta.transiciones).toEqual([{ desde: 0, a: 1, condicion: "dias", hito: null, max_vueltas: null, nombre: "" }]);
  });

  it("solo lee los campos conocidos: lo demás se ignora", () => {
    const archivo = {
      formato: FORMATO_ARCHIVO_RECETA,
      version: VERSION_ARCHIVO_RECETA,
      id: "propia:77",
      propia: false,
      nombre: "Con extras",
      especie: "Shiitake",
      fases: [{ nombre: "A", perfil: "predefinido:incubacion", dias: null, orden: 9, raro: { x: 1 } }],
      __proto__: { nombre: "colado" },
      ejecutar: "rm -rf /",
    };
    const { receta } = importarReceta(JSON.stringify(archivo), destino);
    expect(receta).toMatchObject({ id: "propia:1", nombre: "Con extras", propia: true });
    expect(receta.fases).toEqual([{ nombre: "A", perfil: "predefinido:incubacion", dias: null, tareas: [] }]);
  });
});

describe("importar un archivo que no vale: error claro y nada guardado", () => {
  const valido = () => archivoDeReceta(buscarReceta("predefinida:girgola", origen)!, origen);
  const casos: [string, () => string, RegExp][] = [
    ["roto", () => '{"formato": "setops-receta", "version": 1, "nombre": ', /no es un JSON válido/],
    ["vacío", () => "", /no es un JSON válido/],
    ["otro JSON", () => JSON.stringify({ hola: 1 }), /no es una receta de SetOps/],
    ["una lista", () => "[]", /no es una receta de SetOps/],
    ["de otra versión", () => JSON.stringify({ ...valido(), version: 2 }), /otra versión del formato \(2\).*solo lee la 1/],
    ["sin versión", () => JSON.stringify({ ...valido(), version: undefined }), /otra versión del formato \(sin versión\)/],
    ["demasiado grande", () => JSON.stringify({ ...valido(), relleno: "x".repeat(TAMANO_MAXIMO_ARCHIVO_RECETA) }), /demasiado grande/],
    ["con un tipo cambiado", () => JSON.stringify({ ...valido(), nombre: 7 }), /«nombre» de la receta tiene que ser un texto/],
    ["con días fuera de rango", () => JSON.stringify({ ...valido(), fases: [{ ...valido().fases[0], dias: 999 }, valido().fases[1]] }), /número entero de 1 a 120/],
    ["con una transición rota", () => JSON.stringify({ ...valido(), transiciones: [{ desde: 0, a: 5, condicion: "dias" }] }), /une fases que no son de la receta/],
    [
      "con un perfil propio que aquí no existe",
      () => JSON.stringify({ ...valido(), fases: [{ ...valido().fases[0], perfil: "propio:3", perfil_nombre: "Mío" }] }),
      /perfil «Mío», que aquí no existe/,
    ],
    ["con demasiadas fases", () => JSON.stringify({ ...valido(), fases: Array(7).fill(valido().fases[0]) }), /demasiados elementos en «fases»/],
    [
      "con un insumo sin cantidad",
      () => JSON.stringify({ ...valido(), insumos: [{ nombre: "Paja", unidad: "kg", cantidad: -1 }] }),
      /cantidad de «Paja» tiene que ser un número mayor que 0/,
    ],
  ];
  it.each(casos)("%s", (_nombre, texto, mensaje) => {
    let error: unknown;
    try {
      importarReceta(texto(), destino);
    } catch (e) {
      error = e;
    }
    expect(error).toBeInstanceOf(RecetaInvalida);
    expect((error as Error).message).toMatch(mensaje);
    expect(listarRecetasPropias(destino)).toEqual([]);
    expect(destino.prepare("SELECT COUNT(*) AS n FROM receta_insumos").get()).toEqual({ n: 0 });
  });
});
