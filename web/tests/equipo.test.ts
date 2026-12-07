// El equipo de las cajas en el inventario (src/lib/equipo.ts, migración 40): las filas que la
// web crea sola con lo que monta cada estación, su «en uso» calculado, que no se duplican ni
// pisan lo apuntado a mano y que no entran en la lista de la compra sin un mínimo.

import type { DatabaseSync } from "node:sqlite";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { EstacionSimulada } from "../simulador/estacion-simulada";
import { guardarFotoVista, guardarPieza } from "@/lib/composicion";
import { abrirBaseDeDatos } from "@/lib/db";
import {
  CLAVE_PLACA,
  claveDePieza,
  montadoEn,
  opcionalesDeEstado,
  recalcularEquipo,
  recalcularTodoElEquipo,
  textoUso,
} from "@/lib/equipo";
import { eliminarEstacion, guardarEstacion, type Estacion } from "@/lib/estaciones";
import {
  InsumoInvalido,
  crearInsumo,
  editarInsumo,
  listaDeCompra,
  listarInsumos,
  registrarMovimiento,
  retirarInsumo,
  type InsumoConExistencias,
} from "@/lib/inventario";

const ZONA = "Europe/Madrid";
const AHORA = 1_765_000_000;

let db: DatabaseSync;
beforeEach(() => {
  db = abrirBaseDeDatos(":memory:");
});
afterEach(() => db.close());

function alta(nombre: string): Estacion {
  return guardarEstacion(new EstacionSimulada({ nombre }).info(), `${nombre}.local`, "manual", db).estacion;
}

function equipo(): Record<string, InsumoConExistencias> {
  return Object.fromEntries(
    listarInsumos({}, db)
      .filter((i) => i.categoria === "equipo")
      .map((i) => [i.equipo!, i]),
  );
}

const filasDeEquipo = () => (db.prepare("SELECT COUNT(*) AS n FROM insumos WHERE categoria = 'equipo'").get() as { n: number }).n;

describe("equipo de las cajas", () => {
  it("al dar de alta una estación aparecen su placa y sus dos sensores, en uso en esa caja", () => {
    const caja = alta("caja1");
    const e = equipo();
    expect(Object.keys(e).sort()).toEqual([CLAVE_PLACA, claveDePieza("scd40"), claveDePieza("sht45")].sort());
    expect(e[CLAVE_PLACA]).toMatchObject({
      nombre: "Placa ESP32 DevKit de 38 pines",
      categoria: "equipo",
      unidad: "unidades",
      minimo: 0,
      precio: null,
      existencias: 0,
      falta: false,
      en_uso: { total: 1, cajas: [{ id: caja.id, nombre: "caja1", cantidad: 1 }] },
    });
    expect(e[claveDePieza("sht45")].nombre).toBe("SHT45");
    // Los insumos de siempre no llevan «en uso».
    const paja = crearInsumo({ nombre: "Paja", categoria: "sustrato", unidad: "kg" }, { zona: ZONA }, db);
    expect(paja.en_uso).toBeNull();
    expect(paja.equipo).toBeNull();
  });

  it("cuenta las piezas declaradas en la composición, sin duplicar filas y sin escribir si nada cambia", () => {
    const caja = alta("caja1");
    guardarPieza(caja.id, { elemento: "atomizador_a", rol: "conmutador", pieza: "ky-019" }, AHORA, db);
    guardarPieza(caja.id, { elemento: "atomizador_b", rol: "conmutador", pieza: "ky-019" }, AHORA, db);
    guardarPieza(caja.id, { elemento: "ventilador", rol: "carga", pieza: "ventilador-usb", modelo: "Sunon" }, AHORA, db);
    // Solo un modelo, sin pieza del catálogo: no es nada que contar.
    guardarPieza(caja.id, { elemento: "calentador", rol: "carga", modelo: "Almohadilla rara" }, AHORA, db);
    expect(recalcularEquipo(caja.id, {}, AHORA, db)).toBe(true);
    expect(recalcularEquipo(caja.id, {}, AHORA, db)).toBe(false);
    recalcularTodoElEquipo(AHORA, db);
    const e = equipo();
    expect(e[claveDePieza("ky-019")].en_uso).toEqual({ total: 2, cajas: [{ id: caja.id, nombre: "caja1", cantidad: 2 }] });
    expect(textoUso(e[claveDePieza("ky-019")].en_uso)).toBe("2 en uso: caja1 (×2)");
    expect(e[claveDePieza("ventilador-usb")].en_uso?.total).toBe(1);
    expect(filasDeEquipo()).toBe(5);
    expect(montadoEn(caja.id, db).get(claveDePieza("ky-019"))).toBe(2);
  });

  it("la pieza de una salida que la placa da por no instalada no cuenta", () => {
    const caja = alta("caja1");
    guardarPieza(caja.id, { elemento: "calentador", rol: "carga", pieza: "almohadilla-calefactora" }, AHORA, db);
    guardarFotoVista(caja.id, { calentador: { funcion: "calor", instalada: false } }, AHORA, db);
    recalcularEquipo(caja.id, {}, AHORA, db);
    expect(montadoEn(caja.id, db).has(claveDePieza("almohadilla-calefactora"))).toBe(false);
    guardarFotoVista(caja.id, { calentador: { funcion: "calor", instalada: true } }, AHORA, db);
    recalcularEquipo(caja.id, {}, AHORA, db);
    expect(montadoEn(caja.id, db).get(claveDePieza("almohadilla-calefactora"))).toBe(1);
  });

  it("el flotador y la sonda, según el estado; sin saberlo, se conserva lo apuntado", () => {
    const caja = alta("caja1");
    expect(opcionalesDeEstado({ sensores: { deposito: { instalado: true, ok: true } } } as never)).toEqual({ deposito: true, sustrato: false });
    expect(opcionalesDeEstado(null)).toEqual({});
    recalcularEquipo(caja.id, { deposito: true, sustrato: true }, AHORA, db);
    expect([...montadoEn(caja.id, db).keys()]).toEqual(expect.arrayContaining([claveDePieza("flotador"), claveDePieza("ds18b20")]));
    // Sin saber (la estación no responde, el inventario): sigue lo de antes.
    recalcularEquipo(caja.id, {}, AHORA, db);
    expect(montadoEn(caja.id, db).has(claveDePieza("flotador"))).toBe(true);
    // Lo quitan: su fila se queda, con 0 en uso.
    recalcularEquipo(caja.id, { deposito: false, sustrato: true }, AHORA, db);
    expect(montadoEn(caja.id, db).has(claveDePieza("flotador"))).toBe(false);
    expect(equipo()[claveDePieza("flotador")].en_uso).toEqual({ total: 0, cajas: [] });
    expect(textoUso(equipo()[claveDePieza("flotador")].en_uso)).toBe("sin usar");
    // Una pieza de sensor declarada cuenta aunque no se sepa el estado.
    guardarPieza(caja.id, { elemento: "deposito", rol: "sensor", pieza: "flotador" }, AHORA, db);
    recalcularEquipo(caja.id, {}, AHORA, db);
    expect(montadoEn(caja.id, db).get(claveDePieza("flotador"))).toBe(1);
  });

  it("varias cajas suman; al quitar una estación su parte se va sola", () => {
    const a = alta("caja1");
    const b = alta("caja2");
    expect(equipo()[CLAVE_PLACA].en_uso).toEqual({
      total: 2,
      cajas: [
        { id: a.id, nombre: "caja1", cantidad: 1 },
        { id: b.id, nombre: "caja2", cantidad: 1 },
      ],
    });
    expect(filasDeEquipo()).toBe(3);
    eliminarEstacion(a.id, db);
    expect(equipo()[CLAVE_PLACA].en_uso).toEqual({ total: 1, cajas: [{ id: b.id, nombre: "caja2", cantidad: 1 }] });
  });

  it("los repuestos, el precio y las notas apuntados a mano no se pierden al recalcular", () => {
    const caja = alta("caja1");
    const placa = equipo()[CLAVE_PLACA];
    registrarMovimiento(placa.id, { tipo: "entrada", cantidad: 2, motivo: "repuestos" }, ZONA, AHORA, db);
    // Aunque se intente cambiar su categoría o su unidad, sigue siendo equipo en unidades.
    editarInsumo(
      placa.id,
      { nombre: "ESP32 DevKit (AliExpress)", categoria: "sustrato", unidad: "kg", precio: 7.5, notas: "Con pines soldados" },
      ZONA,
      AHORA,
      db,
    );
    guardarPieza(caja.id, { elemento: "ventilador", rol: "carga", pieza: "ventilador-usb" }, AHORA, db);
    recalcularEquipo(caja.id, { deposito: true }, AHORA, db);
    recalcularTodoElEquipo(AHORA, db);
    expect(equipo()[CLAVE_PLACA]).toMatchObject({
      id: placa.id,
      nombre: "ESP32 DevKit (AliExpress)",
      categoria: "equipo",
      unidad: "unidades",
      precio: 7.5,
      notas: "Con pines soldados",
      existencias: 2,
      en_uso: { total: 1 },
    });
    // Renombrada, no se vuelve a crear otra con el nombre de fábrica.
    expect(listarInsumos({}, db).filter((i) => i.equipo === CLAVE_PLACA)).toHaveLength(1);
  });

  it("sin mínimo no entra en la lista de la compra; con un mínimo de repuestos, sí", () => {
    alta("caja1");
    const placa = equipo()[CLAVE_PLACA];
    expect(listaDeCompra(db)).toEqual([]);
    editarInsumo(placa.id, { nombre: placa.nombre, categoria: "equipo", unidad: "unidades", minimo: 1 }, ZONA, AHORA, db);
    expect(listaDeCompra(db).map((l) => [l.insumo.id, l.cantidad])).toEqual([[placa.id, 1]]);
    expect(equipo()[CLAVE_PLACA].tarea_id).not.toBeNull();
  });

  it("adopta un insumo apuntado a mano con el mismo nombre en vez de duplicarlo", () => {
    const suelto = crearInsumo({ nombre: "SHT45", categoria: "otros", unidad: "unidades", precio: 12 }, { existenciasIniciales: 1, zona: ZONA }, db);
    const otro = crearInsumo({ nombre: "SCD40", categoria: "otros", unidad: "g" }, { zona: ZONA }, db);
    alta("caja1");
    const e = equipo();
    expect(e[claveDePieza("sht45")]).toMatchObject({ id: suelto.id, categoria: "equipo", precio: 12, existencias: 1 });
    // En otra unidad no se puede adoptar: va aparte.
    expect(e[claveDePieza("scd40")].id).not.toBe(otro.id);
    expect(e[claveDePieza("scd40")].nombre).toBe("SCD40 (equipo)");
  });

  it("no se retira mientras alguna caja lo lleve", () => {
    const caja = alta("caja1");
    const placa = equipo()[CLAVE_PLACA];
    expect(() => retirarInsumo(placa.id, true, ZONA, AHORA, db)).toThrow(InsumoInvalido);
    expect(() => retirarInsumo(placa.id, true, ZONA, AHORA, db)).toThrow(/1 en uso: caja1/);
    // Una pieza sin usar sí; y si vuelve a montarse, vuelve a estar en uso.
    recalcularEquipo(caja.id, { deposito: true }, AHORA, db);
    recalcularEquipo(caja.id, { deposito: false }, AHORA, db);
    const flotador = equipo()[claveDePieza("flotador")];
    expect(retirarInsumo(flotador.id, true, ZONA, AHORA, db)).toBe(true);
    expect(equipo()[claveDePieza("flotador")]).toBeUndefined();
    recalcularEquipo(caja.id, { deposito: true }, AHORA, db);
    expect(equipo()[claveDePieza("flotador")]).toMatchObject({ id: flotador.id, retirado_en: null });
  });

  it("una estación que ya no existe no deja nada", () => {
    expect(recalcularEquipo(99, { deposito: true }, AHORA, db)).toBe(false);
    expect(filasDeEquipo()).toBe(0);
  });
});
