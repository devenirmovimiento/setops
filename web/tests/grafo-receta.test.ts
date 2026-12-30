// El grafo de una receta sin base de datos (src/lib/grafo-receta.ts): la colocación de sus
// fases por niveles (lineal, con rama, con bucle, con salto), las etiquetas y el trazado de
// las flechas, la validación que enseña el editor y la vista previa del calendario.

import { describe, expect, it } from "vitest";
import {
  aristasDeReceta,
  colocarGrafo,
  lineasArista,
  partirTexto,
  previsualizar,
  problemasReceta,
  transicionesLineales,
  trazarArista,
} from "@/lib/grafo-receta";
import { RECETAS_PREDEFINIDAS, type FaseReceta, type TransicionReceta } from "@/lib/recetas";

const OLEADAS = RECETAS_PREDEFINIDAS.find((r) => r.id === "predefinida:girgola-oleadas")!;
const GIRGOLA = RECETAS_PREDEFINIDAS.find((r) => r.id === "predefinida:girgola")!;

const fase = (nombre: string, dias: number | null): FaseReceta => ({ nombre, clase: "produccion", perfil: "predefinido:incubacion", dias });
const t = (desde: number, a: number, condicion: TransicionReceta["condicion"] = "dias", extra: Partial<TransicionReceta> = {}): TransicionReceta => ({
  desde,
  a,
  condicion,
  hito: condicion === "hito" ? { tipo: "cosecha", marca: null } : null,
  max_vueltas: null,
  nombre: "",
  ...extra,
});
const posiciones = (n: number, ts: Pick<TransicionReceta, "desde" | "a">[]) => colocarGrafo(n, ts).nodos.map((x) => [x.nivel, x.fila]);

describe("colocación de las fases", () => {
  it("lineal: una fila, un nivel por fase, flechas de avance", () => {
    const fases = [fase("A", 14), fase("B", 5), fase("C", null)];
    const c = colocarGrafo(3, transicionesLineales(fases));
    expect(c.nodos.map((x) => [x.nivel, x.fila])).toEqual([
      [0, 0],
      [1, 0],
      [2, 0],
    ]);
    expect(c).toMatchObject({ niveles: 3, filas: 1 });
    expect(c.aristas).toEqual([
      { desde: 0, a: 1, tipo: "avance", tipoVertical: "avance", transiciones: [0] },
      { desde: 1, a: 2, tipo: "avance", tipoVertical: "avance", transiciones: [1] },
    ]);
    expect(c.nodos.map((x) => x.orden)).toEqual([0, 1, 2]);
  });

  it("rama y bucle (gírgola por oleadas): la rama se abre en dos filas y la vuelta del reposo es una vuelta", () => {
    const c = colocarGrafo(OLEADAS.fases.length, OLEADAS.transiciones);
    expect(c.nodos.map((x) => [x.nivel, x.fila])).toEqual([
      [0, 0],
      [1, 0],
      [2, 0],
      [2, 1],
    ]);
    expect(c).toMatchObject({ niveles: 3, filas: 2 });
    // Las dos salidas de Fructificación a Bloque agotado (al cosechar y a mano) van en una flecha.
    expect(c.aristas).toEqual([
      { desde: 0, a: 1, tipo: "avance", tipoVertical: "avance", transiciones: [0] },
      { desde: 1, a: 2, tipo: "avance", tipoVertical: "avance", transiciones: [1] },
      { desde: 1, a: 3, tipo: "avance", tipoVertical: "salto", transiciones: [2, 3] },
      { desde: 2, a: 1, tipo: "vuelta", tipoVertical: "vuelta", transiciones: [4] },
    ]);
    // En vertical, una por fila: la rama a Bloque agotado se salta la fila del reposo.
    expect(c.nodos.map((x) => x.orden)).toEqual([0, 1, 2, 3]);
  });

  it("un bucle de dos fases sin más: la que vuelve a la primera es la vuelta", () => {
    const c = colocarGrafo(2, [t(0, 1), t(1, 0)]);
    expect(c.aristas.map((a) => a.tipo)).toEqual(["avance", "vuelta"]);
    expect(posiciones(2, [t(0, 1), t(1, 0)])).toEqual([
      [0, 0],
      [1, 0],
    ]);
  });

  it("una transición que se salta un nivel es un salto, y el nivel es el del camino más largo", () => {
    const c = colocarGrafo(3, [t(0, 2, "manual"), t(0, 1), t(1, 2)]);
    expect(c.nodos.map((x) => x.nivel)).toEqual([0, 1, 2]);
    expect(c.aristas.find((a) => a.desde === 0 && a.a === 2)?.tipo).toBe("salto");
  });

  it("una fase a la que no se llega se queda en el primer nivel, debajo; y lo que no es de la receta no cuenta", () => {
    expect(posiciones(3, [t(0, 1)])).toEqual([
      [0, 0],
      [1, 0],
      [0, 1],
    ]);
    const c = colocarGrafo(2, [t(0, 1), t(0, 5), t(1, 1)]);
    expect(c.aristas).toEqual([{ desde: 0, a: 1, tipo: "avance", tipoVertical: "avance", transiciones: [0] }]);
    expect(colocarGrafo(0, [])).toEqual({ nodos: [], aristas: [], niveles: 0, filas: 0 });
  });

  it("en un nivel, cada fase va cerca de la fila de las que llegan a ella", () => {
    // 0 → 1 y 0 → 2 (nivel 1, filas 0 y 1); 2 → 3 y 1 → 4: la 4 (de la fila 0) va antes que la 3.
    const c = colocarGrafo(5, [t(0, 1), t(0, 2, "manual"), t(2, 3), t(1, 4)]);
    expect(c.nodos.map((x) => [x.nivel, x.fila])).toEqual([
      [0, 0],
      [1, 0],
      [1, 1],
      [2, 1],
      [2, 0],
    ]);
  });
});

describe("etiquetas de las flechas", () => {
  it("dicen la condición en corto, con la rama y el límite de vueltas", () => {
    expect(lineasArista([OLEADAS.transiciones[0]], OLEADAS.fases)).toEqual(["14 días"]);
    expect(lineasArista([OLEADAS.transiciones[1]], OLEADAS.fases)).toEqual(["Otra oleada: al cosechar (máx. 2)"]);
    expect(lineasArista([OLEADAS.transiciones[2], OLEADAS.transiciones[3]], OLEADAS.fases)).toEqual([
      "Terminar: al cosechar",
      "Terminar ya: a mano",
    ]);
    expect(lineasArista([t(0, 1, "hito", { hito: { tipo: null, marca: "primordios" } })], [fase("A", 3)])).toEqual([
      "al anotar «primordios»",
    ]);
    expect(lineasArista([t(0, 1)], [fase("A", 1)])).toEqual(["1 día"]);
  });

  it("se parten por palabras para caber en el hueco entre fases", () => {
    expect(partirTexto("Otra oleada: al cosechar (máx. 2)")).toEqual(["Otra oleada: al", "cosechar (máx. 2)"]);
    // En el dibujo, la rama va en su línea.
    expect(aristasDeReceta(OLEADAS.fases, OLEADAS.transiciones).map((a) => a.lineas)).toEqual([
      ["14 días"],
      ["Otra oleada:", "al cosechar (máx. 2)"],
      ["Terminar:", "al cosechar", "Terminar ya:", "a mano"],
      ["Otra oleada:", "7 días"],
    ]);
    expect(partirTexto("a mano")).toEqual(["a mano"]);
    expect(partirTexto("supercalifragilisticoespialidoso corto", 10)).toEqual(["supercalifragilisticoespialidoso", "corto"]);
    expect(aristasDeReceta(GIRGOLA.fases, GIRGOLA.transiciones)).toEqual([
      { desde: 0, a: 1, tipo: "avance", tipoVertical: "avance", lineas: ["14 días"] },
    ]);
  });
});

describe("trazado de las flechas", () => {
  const limites = { arriba: 0, abajo: 140, izquierda: 0, derecha: 100 };

  it("en horizontal, el avance va del borde derecho al izquierdo, con la etiqueta encima", () => {
    expect(trazarArista({ x: 0, y: 0, ancho: 100, alto: 40 }, { x: 200, y: 0, ancho: 100, alto: 40 }, "avance", "horizontal", limites)).toEqual({
      d: "M100 20 C150 20 150 20 200 20",
      etiqueta: { x: 150, y: 14, ancla: "middle", sentido: -1 },
    });
  });

  it("la vuelta rodea el dibujo por arriba y el salto por abajo, y cada arco de un lado va más lejos", () => {
    const o = { x: 200, y: 50, ancho: 100, alto: 40 };
    const d = { x: 0, y: 50, ancho: 100, alto: 40 };
    const arriba = { arriba: 50, abajo: 90, izquierda: 0, derecha: 300 };
    expect(trazarArista(o, d, "vuelta", "horizontal", arriba)).toEqual({
      d: "M250 50 C250 20.7 50 20.7 50 50",
      etiqueta: { x: 150, y: 22, ancla: "middle", sentido: -1 },
    });
    expect(trazarArista(o, d, "vuelta", "horizontal", arriba, 1).etiqueta.y).toBe(6);
    expect(trazarArista(d, o, "salto", "horizontal", arriba)).toEqual({
      d: "M50 90 C50 119.3 250 119.3 250 90",
      etiqueta: { x: 150, y: 126, ancla: "middle", sentido: 1 },
    });
  });

  it("en vertical, el avance baja y la vuelta y el salto rodean por la derecha, con la etiqueta a su lado", () => {
    expect(trazarArista({ x: 0, y: 0, ancho: 100, alto: 40 }, { x: 0, y: 100, ancho: 100, alto: 40 }, "avance", "vertical", limites)).toEqual({
      d: "M50 40 C50 70 50 70 50 100",
      etiqueta: { x: 58, y: 74, ancla: "start", sentido: 1 },
    });
    expect(trazarArista({ x: 0, y: 100, ancho: 100, alto: 40 }, { x: 0, y: 0, ancho: 100, alto: 40 }, "vuelta", "vertical", limites, 1)).toEqual({
      d: "M100 120 C150.7 120 150.7 20 100 20",
      etiqueta: { x: 144, y: 70, ancla: "start", sentido: 1 },
    });
    // Con tres arcos en ese lado, la etiqueta del primero va por fuera del tercero.
    expect(trazarArista({ x: 0, y: 100, ancho: 100, alto: 40 }, { x: 0, y: 0, ancho: 100, alto: 40 }, "vuelta", "vertical", limites, 0, 3).etiqueta.x).toBe(160);
    expect(trazarArista({ x: 0, y: 0, ancho: 100, alto: 40 }, { x: 0, y: 200, ancho: 100, alto: 40 }, "salto", "vertical", limites).etiqueta).toEqual({
      x: 128,
      y: 120,
      ancla: "start",
      sentido: 1,
    });
  });
});

describe("validación del editor", () => {
  const tipos = (fases: FaseReceta[], ts: TransicionReceta[]) => problemasReceta(fases, ts).map((p) => [p.tipo, p.grave, p.fases]);

  it("las predefinidas no tienen nada que corregir", () => {
    for (const r of RECETAS_PREDEFINIDAS) expect(problemasReceta(r.fases, r.transiciones), r.nombre).toEqual([]);
  });

  it("una fase a la que no se llega es un error; una con duración y sin salida, un aviso", () => {
    expect(tipos([fase("Incubación", 14), fase("Fructificación", null)], [])).toEqual([
      ["inalcanzable", true, [1]],
      ["sin-salida", false, [0]],
    ]);
    const [inalcanzable, sinSalida] = problemasReceta([fase("Incubación", 14), fase("Fructificación", null)], []);
    expect(inalcanzable.texto).toBe("No se llega a «Fructificación» desde la primera fase: únela con una transición que llegue a ella, o quítala.");
    expect(sinSalida.texto).toMatch(/^«Incubación» dura 14 días pero no tiene salida/);
    // La última de una lista con duración: se puede guardar, pero se avisa.
    expect(tipos([fase("A", 14), fase("B", 7)], transicionesLineales([fase("A", 14), fase("B", 7)]))).toEqual([["sin-salida", false, [1]]]);
  });

  it("un bucle sin forma de salir es un aviso; con una salida fuera, no", () => {
    const fases = [fase("Fructificación", 7), fase("Reposo", 7)];
    expect(tipos(fases, [t(0, 1), t(1, 0)])).toEqual([["bucle-cerrado", false, [0, 1]]]);
    expect(problemasReceta(fases, [t(0, 1), t(1, 0)])[0].texto).toMatch(/^«Fructificación» y «Reposo» forman un bucle sin salida/);
    const conFin = [...fases, fase("Fin", null)];
    expect(tipos(conFin, [t(0, 1), t(1, 0), t(0, 2, "manual")])).toEqual([]);
  });

  it("lo que el servidor rechazaría, como error", () => {
    expect(tipos([fase("A", null), fase("B", null)], [t(0, 1)])).toEqual([["dias-sin-duracion", true, [0]]]);
    expect(tipos([fase("A", null), fase("B", null)], [t(0, 1, "hito", { hito: { tipo: null, marca: " " } })])).toEqual([
      ["hito-vacio", true, [0]],
    ]);
    expect(tipos([fase("A", null), fase("B", null)], [t(0, 1, "manual"), t(0, 0, "manual")])).toEqual([["misma-fase", true, [0]]]);
    expect(tipos([fase("A", null), fase("B", null)], [t(0, 1, "manual"), t(0, 1, "manual")])).toEqual([["repetida", true, [0]]]);
    const muchas = [fase("A", null), ...[1, 2, 3, 4, 5].map((i) => fase(`F${i}`, null))];
    expect(tipos(muchas, [1, 2, 3, 4, 5].map((i) => t(0, i, "manual")))).toEqual([["demasiadas-salidas", true, [0]]]);
  });
});

describe("vista previa del calendario", () => {
  const ZONA = "UTC";
  const inicio = Date.UTC(2026, 11, 7, 12) / 1000;
  const a9 = (dia: number) => Date.UTC(2026, 11, dia, 9) / 1000;

  it("una lineal: cada fase a las 09:00 de su día, y la última hasta el cierre", () => {
    expect(previsualizar(GIRGOLA, inicio, ZONA)).toEqual({
      pasos: [
        { nodo: 0, fase: "Incubación", vuelta: 1, empieza: inicio, estimada: false, dias: 14, espera: null, fuera: false },
        { nodo: 1, fase: "Fructificación", vuelta: 1, empieza: a9(21), estimada: false, dias: null, espera: { tipo: "cierre", texto: "hasta el cierre" }, fuera: false },
      ],
      cortada: false,
    });
  });

  it("marca dónde espera a un hito o a una decisión, y ahí se para si la fase no tiene duración", () => {
    const { pasos } = previsualizar(OLEADAS, inicio, ZONA);
    expect(pasos.map((p) => [p.fase, p.empieza])).toEqual([
      ["Incubación", inicio],
      ["Fructificación", a9(21)],
    ]);
    expect(pasos[1].espera).toEqual({ tipo: "hito-o-decision", texto: "hasta la cosecha o hasta pasarla a mano" });
  });

  it("con duración orientativa sigue por la primera salida, con fechas estimadas", () => {
    const fases = [fase("Incubación", 10), fase("Primordios", 5), fase("Fructificación", null)];
    const { pasos } = previsualizar({ fases, transiciones: [t(0, 1), t(1, 2, "hito", { hito: { tipo: null, marca: "primordios" } })] }, inicio, ZONA);
    expect(pasos.map((p) => [p.fase, p.empieza, p.estimada, p.espera?.tipo ?? null])).toEqual([
      ["Incubación", inicio, false, null],
      ["Primordios", a9(17), false, "hito"],
      ["Fructificación", a9(22), true, "cierre"],
    ]);
    expect(pasos[1].espera?.texto).toBe("hasta anotar «primordios»");
  });

  it("respeta los límites de vueltas y corta un bucle sin límite", () => {
    const fases = [fase("Fructificación", 3), fase("Reposo", 4), fase("Fin", null)];
    const conLimite = previsualizar({ fases, transiciones: [t(0, 1, "dias", { max_vueltas: 2 }), t(0, 2, "dias"), t(1, 0)] }, inicio, ZONA);
    expect(conLimite.pasos.map((p) => `${p.fase} ${p.vuelta}`)).toEqual(["Fructificación 1", "Reposo 1", "Fructificación 2", "Reposo 2", "Fructificación 3", "Fin 1"]);
    expect(conLimite.cortada).toBe(false);
    const sinLimite = previsualizar({ fases, transiciones: [t(0, 1), t(1, 0)] }, inicio, ZONA);
    expect(sinLimite.pasos).toHaveLength(12);
    expect(sinLimite.cortada).toBe(true);
    expect(previsualizar({ fases: [], transiciones: [] }, inicio, ZONA)).toEqual({ pasos: [], cortada: false });
  });
});
