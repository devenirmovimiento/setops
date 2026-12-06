// Inventario de insumos (src/lib/inventario.ts): existencias a partir de los movimientos,
// la tarea de compra (una sola mientras siga pendiente), el gasto de un cultivo y que una
// salida no deje las existencias en negativo sin avisar.

import type { DatabaseSync } from "node:sqlite";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { crearCultivo } from "@/lib/cultivos";
import { abrirBaseDeDatos } from "@/lib/db";
import {
  ExistenciasInsuficientes,
  InsumoInvalido,
  INSUMOS_SUGERIDOS,
  buscarInsumo,
  comprobarGastos,
  consumosDeRecetas,
  costeDeCultivo,
  crearInsumo,
  crearVarios,
  editarInsumo,
  existencias,
  gastar,
  guardarConsumoDeReceta,
  leerCantidad,
  listaDeCompra,
  listarInsumos,
  listarMovimientos,
  registrarMovimiento,
  retirarInsumo,
  sugeridosQueFaltan,
  tareaDeCompra,
  textoCantidad,
  textoListaCompra,
} from "@/lib/inventario";
import { completarTarea, eliminarTarea, tareasPendientes } from "@/lib/tareas";
import { eliminarReceta, guardarReceta } from "@/lib/recetas";

const ZONA = "Europe/Madrid";
const AHORA = Date.UTC(2026, 5, 10, 10, 0) / 1000;

let db: DatabaseSync;
beforeEach(() => {
  db = abrirBaseDeDatos(":memory:");
  db.prepare("INSERT INTO estaciones (mac, nombre, direccion, origen) VALUES ('AA:BB:CC:DD:EE:01', 'caja1', 'x', 'manual')").run();
});
afterEach(() => db.close());

const paja = (extra: { minimo?: number; precio?: number | null; iniciales?: number } = {}) =>
  crearInsumo(
    { nombre: "Paja", categoria: "sustrato", unidad: "kg", minimo: extra.minimo ?? 2, precio: extra.precio ?? null },
    { existenciasIniciales: extra.iniciales ?? 10, zona: ZONA, ahora_s: AHORA },
    db,
  );

const mover = (id: number, tipo: "entrada" | "salida" | "ajuste", cantidad: number, extra: { forzar?: boolean; cultivo_id?: number } = {}, t = AHORA) =>
  registrarMovimiento(id, { tipo, cantidad, ...extra }, ZONA, t, db);

const comprasPendientes = () => tareasPendientes({ tipo: "compra" }, db);

describe("existencias", () => {
  it("salen de los movimientos: entradas suman, salidas restan y el ajuste deja lo contado", () => {
    const i = paja({ iniciales: 10 });
    expect(i.existencias).toBe(10);
    mover(i.id, "salida", 2.5, {}, AHORA + 1);
    mover(i.id, "entrada", 5, {}, AHORA + 2);
    expect(existencias(i.id, db)).toBe(12.5);
    const { movimiento } = mover(i.id, "ajuste", 11, {}, AHORA + 3);
    // El ajuste apunta la diferencia, no edita en silencio.
    expect(movimiento.cantidad).toBe(-1.5);
    expect(existencias(i.id, db)).toBe(11);
    const lista = listarMovimientos({ insumoId: i.id }, 50, db);
    expect(lista.map((m) => [m.tipo, m.cantidad, m.existencias_despues])).toEqual([
      ["ajuste", -1.5, 11],
      ["entrada", 5, 12.5],
      ["salida", -2.5, 7.5],
      ["ajuste", 10, 10],
    ]);
    expect(lista.at(-1)!.motivo).toBe("Existencias iniciales");
  });

  it("no suma mal los decimales", () => {
    const i = paja({ iniciales: 0.3, minimo: 0 });
    mover(i.id, "salida", 0.1);
    mover(i.id, "salida", 0.2);
    expect(existencias(i.id, db)).toBe(0);
  });

  it("un ajuste a lo mismo que ya consta no apunta nada", () => {
    const i = paja({ iniciales: 4 });
    expect(() => mover(i.id, "ajuste", 4)).toThrow(InsumoInvalido);
    expect(listarMovimientos({ insumoId: i.id }, 50, db)).toHaveLength(1);
  });

  it("rechaza cantidades que no valen", () => {
    const i = paja();
    expect(() => mover(i.id, "entrada", 0)).toThrow(InsumoInvalido);
    expect(() => mover(i.id, "entrada", -3)).toThrow(InsumoInvalido);
    expect(() => mover(i.id, "salida", Number.NaN)).toThrow(InsumoInvalido);
    expect(leerCantidad("1,5")).toBe(1.5);
    expect(leerCantidad(" ")).toBeNull();
    expect(Number.isNaN(leerCantidad("-2"))).toBe(true);
    expect(Number.isNaN(leerCantidad("dos"))).toBe(true);
  });

  it("no deja dos insumos con el mismo nombre", () => {
    paja();
    expect(() => crearInsumo({ nombre: "paja", categoria: "sustrato", unidad: "kg" }, { zona: ZONA }, db)).toThrow(/Ya hay un insumo/);
  });
});

describe("salidas sin existencias", () => {
  it("una salida que dejaría el insumo en negativo se rechaza y no apunta nada", () => {
    const i = paja({ iniciales: 1 });
    expect(() => mover(i.id, "salida", 3)).toThrow(ExistenciasInsuficientes);
    expect(existencias(i.id, db)).toBe(1);
  });

  it("con forzar se apunta y queda en negativo (y entra en la lista de la compra)", () => {
    const i = paja({ iniciales: 1, minimo: 0 });
    mover(i.id, "salida", 3, { forzar: true });
    expect(existencias(i.id, db)).toBe(-2);
    expect(buscarInsumo(i.id, db)!.falta).toBe(true);
    expect(listaDeCompra(db).map((l) => l.cantidad)).toEqual([2]);
  });
});

describe("tarea de compra", () => {
  it("al bajar del mínimo se crea una, y solo una mientras siga pendiente", () => {
    const i = paja({ iniciales: 3, minimo: 2 });
    expect(comprasPendientes()).toHaveLength(0);
    const { tarea } = mover(i.id, "salida", 1.5);
    expect(tarea).not.toBeNull();
    expect(tarea!.tipo).toBe("compra");
    expect(tarea!.insumo_id).toBe(i.id);
    expect(tarea!.titulo).toBe("Comprar Paja");
    expect(tarea!.detalle).toContain("Quedan 1,5 kg; el mínimo es 2 kg.");
    expect(mover(i.id, "salida", 0.5).tarea).toBeNull();
    expect(mover(i.id, "salida", 0.5).tarea).toBeNull();
    expect(comprasPendientes()).toHaveLength(1);
    expect(tareaDeCompra(i.id, db)).toBe(tarea!.id);
  });

  it("hecha (o borrada) la tarea, la siguiente bajada crea otra", () => {
    const i = paja({ iniciales: 3, minimo: 2 });
    const primera = mover(i.id, "salida", 2).tarea!;
    completarTarea(primera.id, ZONA, AHORA, db);
    const segunda = mover(i.id, "salida", 0.5).tarea!;
    expect(segunda.id).not.toBe(primera.id);
    eliminarTarea(segunda.id, db);
    expect(mover(i.id, "salida", 0.1).tarea).not.toBeNull();
    expect(comprasPendientes()).toHaveLength(1);
  });

  it("una entrada que lo devuelve a su mínimo da por hecha la tarea pendiente", () => {
    const i = paja({ iniciales: 3, minimo: 2 });
    const tarea = mover(i.id, "salida", 2).tarea!;
    mover(i.id, "entrada", 0.5);
    expect(tareaDeCompra(i.id, db)).toBe(tarea.id);
    mover(i.id, "entrada", 5);
    expect(tareaDeCompra(i.id, db)).toBeNull();
    expect(comprasPendientes()).toHaveLength(0);
  });

  it("al darlo de alta por debajo del mínimo, o al subir el mínimo, también se crea", () => {
    const i = crearInsumo({ nombre: "Grano", categoria: "grano", unidad: "g", minimo: 500 }, { existenciasIniciales: 100, zona: ZONA, ahora_s: AHORA }, db);
    expect(i.tarea_id).not.toBeNull();
    const p = paja({ iniciales: 3, minimo: 1 });
    expect(p.tarea_id).toBeNull();
    expect(editarInsumo(p.id, { nombre: "Paja", categoria: "sustrato", unidad: "kg", minimo: 4 }, ZONA, AHORA, db).tarea_id).not.toBeNull();
  });

  it("retirar el insumo manda su tarea a la papelera y lo saca de la lista", () => {
    const i = paja({ iniciales: 1, minimo: 2 });
    expect(comprasPendientes()).toHaveLength(1);
    expect(retirarInsumo(i.id, true, ZONA, AHORA, db)).toBe(true);
    expect(comprasPendientes()).toHaveLength(0);
    expect(listarInsumos({}, db)).toHaveLength(0);
    expect(listarInsumos({ retirados: true }, db)).toHaveLength(1);
    expect(listaDeCompra(db)).toHaveLength(0);
    // De vuelta en uso, vuelve a faltar.
    expect(retirarInsumo(i.id, false, ZONA, AHORA, db)).toBe(true);
    expect(comprasPendientes()).toHaveLength(1);
  });

  it("la lista de la compra dice cuánto falta y sale como texto", () => {
    crearInsumo({ nombre: "Bolsas", categoria: "envases", unidad: "unidades", minimo: 10, precio: 0.5, notas: "Tienda X" }, { existenciasIniciales: 3, zona: ZONA }, db);
    paja({ iniciales: 5 });
    const lista = listaDeCompra(db);
    expect(lista.map((l) => [l.insumo.nombre, l.cantidad])).toEqual([["Bolsas", 7]]);
    expect(textoListaCompra(lista)).toBe("Lista de la compra\n- Bolsas: 7 unidades (quedan 3 unidades; unos 3,50; Tienda X)");
    expect(textoListaCompra([])).toBe("No falta nada.");
    expect(textoCantidad(1, "unidades")).toBe("1 unidad");
  });
});

describe("gasto al cultivar", () => {
  it("descuenta todo lo que gasta un cultivo y suma su coste", () => {
    const p = paja({ iniciales: 10, precio: 0.8 });
    const b = crearInsumo({ nombre: "Bolsas", categoria: "envases", unidad: "unidades", minimo: 0 }, { existenciasIniciales: 5, zona: ZONA }, db);
    const cultivo = crearCultivo(1, { nombre: "Bloque A", inicio: AHORA }, db).id;
    gastar(
      [
        { insumo_id: p.id, cantidad: 2.5 },
        { insumo_id: b.id, cantidad: 1 },
      ],
      { motivo: "Cultivo «Bloque A»", cultivo_id: cultivo, estacion_id: 1, zona: ZONA, ahora_s: AHORA },
      db,
    );
    expect(existencias(p.id, db)).toBe(7.5);
    expect(existencias(b.id, db)).toBe(4);
    const coste = costeDeCultivo(cultivo, db);
    expect(coste.lineas.map((l) => [l.nombre, l.cantidad, l.coste])).toEqual([
      ["Bolsas", 1, null],
      ["Paja", 2.5, 2],
    ]);
    expect(coste.coste).toBe(2);
    expect(coste.incompleto).toBe(true);
    expect(listarMovimientos({ cultivoId: cultivo }, 50, db)).toHaveLength(2);
  });

  it("si a alguno no le alcanza, no descuenta ninguno y dice cuáles faltan", () => {
    const p = paja({ iniciales: 10 });
    const b = crearInsumo({ nombre: "Bolsas", categoria: "envases", unidad: "unidades" }, { existenciasIniciales: 0, zona: ZONA }, db);
    const gastos = [
      { insumo_id: p.id, cantidad: 2 },
      { insumo_id: b.id, cantidad: 1 },
    ];
    expect(comprobarGastos(gastos, db).map((f) => f.nombre)).toEqual(["Bolsas"]);
    expect(() => gastar(gastos, { motivo: "x", zona: ZONA }, db)).toThrow(/de Bolsas quedan 0 unidades y se gastarían 1 unidad/);
    expect(existencias(p.id, db)).toBe(10);
    gastar(gastos, { motivo: "x", zona: ZONA, forzar: true }, db);
    expect(existencias(b.id, db)).toBe(-1);
  });

  it("los gastos de 0 se saltan", () => {
    const p = paja({ iniciales: 1 });
    gastar([{ insumo_id: p.id, cantidad: 0 }], { motivo: "x", zona: ZONA }, db);
    expect(listarMovimientos({ insumoId: p.id }, 50, db)).toHaveLength(1);
  });

  it("una receta guarda su consumo habitual y lo olvida al borrarla", () => {
    const p = paja();
    const receta = guardarReceta(
      { nombre: "Mía", descripcion: "", fases: [{ nombre: "Incubación", perfil: "predefinido:incubacion", dias: null }] },
      null,
      db,
    );
    guardarConsumoDeReceta(receta.id, [{ insumo_id: p.id, cantidad: 3 }], db);
    guardarConsumoDeReceta("predefinida:girgola", [{ insumo_id: p.id, cantidad: 2 }], db);
    expect(consumosDeRecetas(db)).toEqual({
      [receta.id]: [{ insumo_id: p.id, cantidad: 3 }],
      "predefinida:girgola": [{ insumo_id: p.id, cantidad: 2 }],
    });
    eliminarReceta(Number(receta.id.split(":")[1]), db);
    expect(Object.keys(consumosDeRecetas(db))).toEqual(["predefinida:girgola"]);
  });
});

describe("lista sugerida", () => {
  it("se da de alta con lo contado y crea las compras de lo que ya falta", () => {
    expect(sugeridosQueFaltan(db)).toHaveLength(INSUMOS_SUGERIDOS.length);
    const [a, b] = INSUMOS_SUGERIDOS;
    crearVarios(
      [
        { datos: a, existencias: (a.minimo ?? 0) + 1 },
        { datos: b, existencias: 0 },
      ],
      ZONA,
      AHORA,
      db,
    );
    expect(listarInsumos({}, db)).toHaveLength(2);
    expect(comprasPendientes().map((t) => t.titulo)).toEqual([`Comprar ${b.nombre}`]);
    expect(sugeridosQueFaltan(db)).toHaveLength(INSUMOS_SUGERIDOS.length - 2);
  });
});

describe("exportación", () => {
  it("insumos.csv y movimientos.csv, del más antiguo al más reciente", async () => {
    const { csvInsumos, csvMovimientos, CABECERA_INSUMOS_CSV, CABECERA_MOVIMIENTOS_CSV } = await import("@/lib/exportar-inventario");
    const i = paja({ iniciales: 3, precio: 1 });
    mover(i.id, "salida", 1, {}, AHORA + 60);
    expect(csvInsumos(db).split("\n")).toEqual([CABECERA_INSUMOS_CSV, `${i.id},Paja,sustrato,kg,2,2,1,,0`, ""]);
    const lineas = csvMovimientos(ZONA, db).split("\n");
    expect(lineas[0]).toBe(CABECERA_MOVIMIENTOS_CSV);
    expect(lineas[1]).toBe(`1,2026-06-10T12:00:00+02:00,${i.id},Paja,kg,ajuste,3,3,Existencias iniciales,,,,`);
    expect(lineas[2]).toBe(`2,2026-06-10T12:01:00+02:00,${i.id},Paja,kg,salida,-1,2,,,,,1`);
  });
});
