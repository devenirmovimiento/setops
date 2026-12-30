// Cultivos de colección (src/lib/tipo-cultivo.ts, tipo `coleccion`): plantas que se mantienen
// años, sin cosecha ni final. Lo que no les aplica no existe (ni cosechas, ni rendimiento, ni
// próxima cosecha), sus hechos (floración, trasplante, poda, división) son notas con etiqueta,
// dividir una planta crea otra enlazada en la genealogía, y dos años de vida caben en la línea
// de vida, el calendario y el informe.

import { DatabaseSync } from "node:sqlite";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("next/headers", () => ({ cookies: async () => ({ get: () => undefined }), headers: async () => new Headers() }));
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));

const { abrirBaseDeDatos } = await import("@/lib/db");
const { anotar, cerrarCultivo, crearCultivo, cultivoConTotales, dividirCultivo, listarAnotaciones, rendimiento } = await import("@/lib/cultivos");
const { TIPOS_CULTIVO, VOCABULARIO, aplicaModulo, seCosecha, vocabulario, vocabularioComun } = await import("@/lib/tipo-cultivo");
const { HECHOS_ANOTABLES, HECHOS_PLANTA, hechoDeEtiquetas, notaDeHecho, tieneHechos } = await import("@/lib/hechos-planta");
const { motivoCorto, motivoPorDefecto, motivosOfrecidos } = await import("@/lib/cierre-cultivo");
const { opcionesClase, proponerClase, OPCIONES_CLASE, CLASES_FASE } = await import("@/lib/clase-fase");
const { tareasSugeridas } = await import("@/lib/tareas-sugeridas");
const { pestanasCultivo, tituloPaginaCultivo } = await import("@/lib/secciones-cultivo");
const { ascendencia, descendencia } = await import("@/lib/genealogia");
const { fichasRendimiento } = await import("@/lib/tablero-rendimiento");
const { lineaDeVida } = await import("@/lib/linea-de-vida");
const { eventosCalendario } = await import("@/lib/calendario");
const { informeCultivo } = await import("@/lib/informe-cultivo");
const { csvCultivos } = await import("@/lib/exportar-cultivos");
const { guardarReceta, crearCultivoConReceta } = await import("@/lib/recetas");

const DIA = 86_400;
const ZONA = "Europe/Madrid";
/** 2026-12-30 12:00 UTC. */
const AHORA = Math.floor(Date.UTC(2026, 11, 30, 12) / 1000);

function conCaja(db: DatabaseSync, nombre = "caja1", mac = "AA:BB:CC:DD:EE:01", plazas = 8): number {
  return Number(
    db.prepare("INSERT INTO estaciones (mac, nombre, direccion, origen, plazas) VALUES (?, ?, 'x', 'manual', ?)").run(mac, nombre, plazas).lastInsertRowid,
  );
}

describe("el tipo «colección»", () => {
  it("es el único que no se cosecha, y no tiene micelio ni eficiencia biológica", () => {
    expect(TIPOS_CULTIVO).toContain("coleccion");
    expect(TIPOS_CULTIVO.filter((t) => !seCosecha(t))).toEqual(["coleccion"]);
    expect(aplicaModulo("coleccion", "cosecha")).toBe(false);
    expect(aplicaModulo("coleccion", "micelio")).toBe(false);
    expect(aplicaModulo("coleccion", "eficiencia")).toBe(false);
    for (const tipo of ["seta", "planta", "brotes", "propagacion"] as const) expect(aplicaModulo(tipo, "cosecha")).toBe(true);
  });

  it("habla de adaptación, crecimiento, floración y reposo, y viene de una división, un esqueje, una semilla o una compra", () => {
    const v = vocabulario("coleccion");
    expect([v.fases.arranque, v.fases.crecimiento, v.fases.produccion, v.fases.reposo].map((f) => f.titulo)).toEqual(["Adaptación", "Crecimiento", "Floración", "Reposo"]);
    expect(v.relacionesOfrecidas).toEqual(["division", "esqueje", "semilla", "trasplante"]);
    expect(v.origen.titulo).toMatch(/división, esqueje, semilla o compra/);
  });

  it("no cambia la tanda con la que hablan las pantallas que mezclan tipos", () => {
    expect(vocabularioComun(["seta", "coleccion"]).tanda).toEqual(VOCABULARIO.seta.tanda);
    expect(vocabularioComun(["planta", "coleccion"]).tanda).toEqual(VOCABULARIO.planta.tanda);
  });

  it("llama a las clases de fase con sus palabras y las propone en su orden", () => {
    expect(opcionesClase("seta")).toBe(OPCIONES_CLASE);
    expect(opcionesClase("coleccion").produccion).toBe("Floración");
    for (const clase of CLASES_FASE) expect(opcionesClase("coleccion")[clase]).not.toMatch(/cosech/i);
    expect([0, 1, 2, 3].map((i) => proponerClase("coleccion", i))).toEqual(["arranque", "crecimiento", "produccion", "reposo"]);
  });

  it("sugiere tareas por clase de fase, y ninguna habla de cosechar", () => {
    for (const clase of CLASES_FASE) {
      const tareas = tareasSugeridas("coleccion", clase);
      expect(tareas.length).toBeGreaterThan(0);
      for (const t of tareas) expect(t.titulo).not.toMatch(/cosech|oleada/i);
    }
  });

  it("se cierra con sus propios motivos: sale de la caja, se regala o muere", () => {
    expect(motivoPorDefecto("coleccion")).toBe("trasplantado");
    expect(motivoPorDefecto("seta")).toBe("terminado");
    const ofrecidos = motivosOfrecidos("coleccion");
    expect(ofrecidos[0]).toEqual({ motivo: "trasplantado", texto: "Sale de la caja: sigue en otro sitio" });
    for (const o of ofrecidos) expect(o.texto).not.toMatch(/cosech|oleada|dio lo que/i);
    expect(motivoCorto("agotado", "coleccion")).toBe("muerta");
    expect(motivoCorto("agotado", "seta")).toBe("agotado");
  });

  it("su pestaña de clima se llama «Evolución y clima», y la de los demás, como siempre", () => {
    expect(tituloPaginaCultivo("rendimiento", "coleccion")).toBe("Evolución y clima");
    expect(tituloPaginaCultivo("rendimiento", "seta")).toBe("Rendimiento y clima");
    expect(tituloPaginaCultivo("rendimiento")).toBe("Rendimiento y clima");
    expect(pestanasCultivo(1, {}, "coleccion").map((p) => p.titulo)).toContain("Evolución y clima");
    expect(pestanasCultivo(1, {}, "planta").map((p) => p.titulo)).toContain("Rendimiento y clima");
  });
});

describe("los hechos de una planta", () => {
  it("solo se ofrecen en los tipos que no se cosechan, y la división no se anota a mano", () => {
    expect(TIPOS_CULTIVO.filter(tieneHechos)).toEqual(["coleccion"]);
    expect(HECHOS_ANOTABLES).toEqual(["floracion", "trasplante", "poda"]);
  });

  it("se guardan como una nota con su etiqueta, sin repetirla", () => {
    expect(notaDeHecho("floracion", "  ", [])).toEqual({ tipo: "nota", texto: "Floración", etiquetas: ["floración"] });
    expect(notaDeHecho("poda", "Vara seca", ["poda", "otoño"])).toEqual({ tipo: "nota", texto: "Vara seca", etiquetas: ["poda", "otoño"] });
    expect(hechoDeEtiquetas(["riego", HECHOS_PLANTA.trasplante.etiqueta])).toBe("trasplante");
    expect(hechoDeEtiquetas(["riego"])).toBeNull();
  });
});

describe("un cultivo de colección en la base", () => {
  let db: DatabaseSync;
  let caja: number;

  beforeEach(() => {
    db = abrirBaseDeDatos(":memory:");
    caja = conCaja(db);
  });

  it("no admite cosechas, y las que hubiera de antes no cuentan", () => {
    const c = crearCultivo(caja, { nombre: "Phalaenopsis", tipo: "coleccion", inicio: AHORA - 30 * DIA }, db);
    expect(() => anotar(c.id, { tipo: "cosecha", peso_g: 100, ts: AHORA }, db)).toThrow(/no se apuntan cosechas/);
    // Un cultivo que se cosechó como planta y luego se corrige a colección: sus cosechas no cuentan.
    const p = crearCultivo(caja, { nombre: "Era planta", tipo: "planta", sustrato_g: 1000, inicio: AHORA - 30 * DIA }, db);
    anotar(p.id, { tipo: "cosecha", peso_g: 100, ts: AHORA - DIA }, db);
    db.prepare("UPDATE cultivos SET tipo = 'coleccion' WHERE id = ?").run(p.id);
    const totales = cultivoConTotales(p.id, db)!;
    expect(totales.cosechado_g).toBe(0);
    expect(totales.cosechas).toBe(0);
    expect(rendimiento(p.id, ZONA, db)?.oleadas ?? []).toEqual([]);
    expect(fichasRendimiento(ZONA, AHORA, db).map((f) => f.cultivo.id)).toEqual([]);
  });

  it("sus hechos se anotan como notas con etiqueta", () => {
    const c = crearCultivo(caja, { nombre: "Phalaenopsis", tipo: "coleccion", inicio: AHORA - 30 * DIA }, db);
    anotar(c.id, { ...notaDeHecho("floracion", "Primera flor"), ts: AHORA - DIA }, db);
    const [a] = listarAnotaciones(c.id, db);
    expect(a.tipo).toBe("nota");
    expect(a.texto).toBe("Primera flor");
  });

  it("dividir la planta crea un cultivo hijo, enlazado en la genealogía, y lo apunta en el diario de la madre", () => {
    const otra = conCaja(db, "caja2", "AA:BB:CC:DD:EE:02");
    const madre = crearCultivo(caja, { nombre: "Phalaenopsis madre", tipo: "coleccion", especie: "Phalaenopsis", sustrato: "Corteza", inicio: AHORA - 400 * DIA }, db);
    const { hija, anotacion } = dividirCultivo(madre.id, { nombre: "Keiki 1", estacionId: otra, cuando: AHORA - DIA, notas: "Tres raíces" }, db);

    expect(hija).toMatchObject({ tipo: "coleccion", especie: "Phalaenopsis", sustrato: "Corteza", estacion_id: otra, inicio: AHORA - DIA });
    expect(hija).toMatchObject({ origen_cultivo_id: madre.id, origen_relacion: "division" });
    expect(anotacion).toMatchObject({ cultivo_id: madre.id, tipo: "nota", ts: AHORA - DIA });
    expect(anotacion.texto).toContain("Keiki 1");

    expect(ascendencia(hija.id, db)?.antepasados.map((n) => n.id)).toEqual([madre.id]);
    expect(descendencia(madre.id, db).map((n) => n.id)).toEqual([hija.id]);
    // La división sale en la línea de vida de la madre, en el carril de sus hechos.
    const linea = lineaDeVida({ ...cultivoConTotales(madre.id, db)! }, AHORA, ZONA, db);
    expect(linea.hitos.filter((h) => h.tipo === "hecho")).toHaveLength(1);
  });

  it("una división que no puede ser no deja nada a medias", () => {
    const llena = conCaja(db, "llena", "AA:BB:CC:DD:EE:03", 1);
    crearCultivo(llena, { nombre: "Ocupa la plaza", inicio: AHORA - DIA }, db);
    const madre = crearCultivo(caja, { nombre: "Madre", tipo: "coleccion", inicio: AHORA - 10 * DIA }, db);
    const cuantos = () => (db.prepare("SELECT COUNT(*) AS n FROM cultivos").get() as { n: number }).n;
    const antes = cuantos();
    expect(() => dividirCultivo(madre.id, { nombre: "Hija", estacionId: llena, cuando: AHORA }, db)).toThrow();
    expect(() => dividirCultivo(madre.id, { nombre: "", estacionId: caja, cuando: AHORA }, db)).toThrow();
    expect(() => dividirCultivo(madre.id, { nombre: "Hija", estacionId: caja, cuando: AHORA - 20 * DIA }, db)).toThrow(/anterior al inicio/);
    expect(cuantos()).toBe(antes);
    expect(listarAnotaciones(madre.id, db)).toEqual([]);
    cerrarCultivo(madre.id, AHORA, db);
    expect(() => dividirCultivo(madre.id, { nombre: "Hija", estacionId: caja, cuando: AHORA }, db)).toThrow(/cerrado/);
  });

  it("empieza con una receta sin fecha de fin: la última fase no tiene días", () => {
    const receta = guardarReceta(
      {
        nombre: "Orquídea de casa",
        tipo: "coleccion",
        fases: [
          { nombre: "Adaptación", perfil: "predefinido:incubacion", dias: 14 },
          { nombre: "Crecimiento", perfil: "predefinido:girgola", dias: null },
        ],
      },
      null,
      db,
    );
    expect(receta.fases.map((f) => f.clase)).toEqual(["arranque", "crecimiento"]);
    const { cultivo, programaciones } = crearCultivoConReceta(caja, { nombre: "Phalaenopsis", tipo: "coleccion", inicio: AHORA }, receta.id, ZONA, AHORA, db);
    expect(cultivo.tipo).toBe("coleccion");
    expect(cultivo.fin).toBeNull();
    expect(programaciones.length).toBeGreaterThan(0);
  });
});

describe("un cultivo de colección de dos años", () => {
  let db: DatabaseSync;
  let id: number;
  const inicio = AHORA - 730 * DIA;

  beforeEach(() => {
    db = abrirBaseDeDatos(":memory:");
    const caja = conCaja(db);
    id = crearCultivo(caja, { nombre: "Phalaenopsis vieja", tipo: "coleccion", especie: "Phalaenopsis", inicio }, db).id;
    anotar(id, { ...notaDeHecho("trasplante", "A corteza nueva"), ts: inicio + 30 * DIA }, db);
    anotar(id, { ...notaDeHecho("floracion", ""), ts: inicio + 200 * DIA }, db);
    anotar(id, { ...notaDeHecho("poda", "Vara seca"), ts: inicio + 320 * DIA }, db);
    anotar(id, { ...notaDeHecho("floracion", "Segunda floración"), ts: inicio + 560 * DIA }, db);
    anotar(id, { tipo: "nota", texto: "Hoja nueva", ts: inicio + 600 * DIA }, db);
    anotar(id, { tipo: "medida", medida: "hojas", valor: 6, ts: inicio + 610 * DIA } as never, db);
  });

  it("cabe entero en la línea de vida, con sus hechos y sin carril de cosechas", () => {
    const linea = lineaDeVida({ ...cultivoConTotales(id, db)! }, AHORA, ZONA, db);
    expect(linea.sinCosecha).toBe(true);
    expect(linea.enCurso).toBe(true);
    expect(linea.dias.length).toBeGreaterThanOrEqual(731);
    expect(linea.dias.filter((d) => !d.futuro).length).toBe(731);
    expect(linea.hitos.filter((h) => h.tipo === "hecho")).toHaveLength(4);
    expect(linea.hitos.filter((h) => h.tipo === "cosecha")).toEqual([]);
    expect(linea.hitos_fuera).toBe(0);
  });

  it("no pone cosechas ni próximas oleadas en el calendario", () => {
    const eventos = eventosCalendario(inicio - DIA, AHORA + 60 * DIA, { zona: ZONA, ahora_s: AHORA, db });
    expect(eventos.filter((e) => e.tipo === "cosecha")).toEqual([]);
    expect(eventos.some((e) => e.cultivo_id === id || e.titulo.includes("Phalaenopsis vieja"))).toBe(true);
  });

  it("su informe cuenta sus hechos y ninguna cosecha", () => {
    const informe = informeCultivo(id, AHORA, ZONA, db)!;
    expect(informe.cerrado).toBe(false);
    expect(informe.duracion_dias).toBeGreaterThanOrEqual(730);
    expect(informe.cronologia.filter((e) => e.tipo === "hecho").map((e) => e.hecho)).toEqual(["Trasplante", "Floración", "Poda", "Floración"]);
    expect(informe.cronologia.filter((e) => e.tipo === "cosecha")).toEqual([]);
    expect(informe.rendimiento.oleadas).toEqual([]);
  });

  it("sale en el CSV de cultivos con las columnas de cosecha vacías", () => {
    const [cabecera, fila] = csvCultivos(ZONA, undefined, db, AHORA).trim().split(/\r?\n/);
    const columnas = cabecera.split(";").length > 1 ? cabecera.split(";") : cabecera.split(",");
    const sep = cabecera.includes(";") ? ";" : ",";
    const celdas = fila.split(sep);
    expect(fila).toContain("coleccion");
    const i = columnas.findIndex((c) => /cosechado_g/.test(c));
    expect(i).toBeGreaterThanOrEqual(0);
    expect(celdas[i]).toBe("");
  });
});
