// El inicio con muchas cajas (src/lib/inicio.ts): el estado del resumen de cada caja, el orden
// por gravedad, los grupos por zona, la densidad recordada y el tope de «Qué toca ahora».

import { describe, expect, it } from "vitest";
import {
  ESTADOS_RESUMEN,
  MAXIMO_QUE_TOCA,
  MAXIMO_TIRA,
  contarEstados,
  enTarjeta,
  estadoResumen,
  gruposInicio,
  hrefInicio,
  leerDensidad,
  leerFiltroEstado,
  ordenarPorGravedad,
  recortarQueToca,
  textoRestoTira,
  tiraCajas,
  textoCuenta,
  textoResto,
  type EstadoResumen,
} from "@/lib/inicio";
import { FORMA_NIVEL } from "@/lib/estado-general";
import { UMBRAL_COMPACTA, UMBRAL_TIRA } from "@/lib/umbrales-cajas";
import type { ElementoQueToca } from "@/lib/que-toca";

const caja = (nombre: string, resumen: EstadoResumen, zona_id: number | null = null) => ({ nombre, resumen, estacion: { zona_id } });

describe("el estado del resumen de una caja", () => {
  it("sale de su estado general y de su conexión, con las formas de siempre", () => {
    expect(estadoResumen({ nivel: "grave" }, "conectada")).toBe("incidencia");
    expect(estadoResumen({ nivel: "aviso" }, "conectada")).toBe("aviso");
    expect(estadoResumen({ nivel: "parada" }, "conectada")).toBe("parada");
    expect(estadoResumen({ nivel: "bien" }, "conectada")).toBe("bien");
    // La que no responde es «grave» en su chip, pero aquí cuenta como sin conexión; igual la que aún no ha dado su estado.
    expect(estadoResumen({ nivel: "grave" }, "desconectada")).toBe("sin-conexion");
    expect(estadoResumen({ nivel: "sin-datos" }, "comprobando")).toBe("sin-conexion");
    expect(ESTADOS_RESUMEN.map((e) => e.forma)).toEqual([FORMA_NIVEL.grave, FORMA_NIVEL.aviso, FORMA_NIVEL["sin-datos"], FORMA_NIVEL.parada, FORMA_NIVEL.bien]);
  });

  it("se cuentan y se dicen enteros", () => {
    const cuenta = contarEstados([caja("a", "bien"), caja("b", "bien"), caja("c", "incidencia")]);
    expect(cuenta).toEqual({ incidencia: 1, aviso: 0, "sin-conexion": 0, parada: 0, bien: 2 });
    expect(textoCuenta("incidencia", 1)).toBe("1 caja con incidencia");
    expect(textoCuenta("bien", 2)).toBe("2 cajas van bien");
  });

  it("el filtro de la dirección solo admite un estado", () => {
    expect(leerFiltroEstado("aviso")).toBe("aviso");
    expect(leerFiltroEstado(["parada", "bien"])).toBe("parada");
    expect(leerFiltroEstado("grave")).toBeNull();
    expect(leerFiltroEstado(undefined)).toBeNull();
  });
});

describe("el orden y los grupos", () => {
  it("por gravedad (incidencia, aviso, sin conexión, pausa, bien) y, dentro, en el orden en que venían", () => {
    const orden = ordenarPorGravedad([caja("a", "bien"), caja("b", "parada"), caja("c", "aviso"), caja("d", "sin-conexion"), caja("e", "incidencia"), caja("f", "aviso"), caja("g", "bien")]);
    expect(orden.map((c) => c.nombre)).toEqual(["e", "c", "f", "d", "b", "a", "g"]);
  });

  it("por zona en su orden, con las sin zona al final y la cuenta de cada grupo", () => {
    const zonas = [
      { id: 2, nombre: "Fructificación", orden: 1 },
      { id: 1, nombre: "Incubación", orden: 2 },
    ];
    const cajas = [caja("i1", "bien", 1), caja("i2", "incidencia", 1), caja("f1", "aviso", 2), caja("suelta", "bien"), caja("f2", "bien", 2)];
    const grupos = gruposInicio(cajas, zonas);
    expect(grupos.map((g) => g.zona?.nombre ?? null)).toEqual(["Fructificación", "Incubación", null]);
    expect(grupos[1].cajas.map((c) => c.nombre)).toEqual(["i2", "i1"]);
    expect(grupos[0].cuenta).toMatchObject({ aviso: 1, bien: 1 });
    expect(grupos[0].total).toBe(2);
  });

  it("con filtro, solo las de ese estado y sin los grupos que se quedan vacíos; la cuenta sigue siendo la del grupo entero", () => {
    const zonas = [
      { id: 1, nombre: "Incubación", orden: 1 },
      { id: 2, nombre: "Fructificación", orden: 2 },
    ];
    const grupos = gruposInicio([caja("i1", "bien", 1), caja("i2", "aviso", 1), caja("f1", "bien", 2)], zonas, "aviso");
    expect(grupos).toHaveLength(1);
    expect(grupos[0].cajas.map((c) => c.nombre)).toEqual(["i2"]);
    expect(grupos[0].total).toBe(2);
  });

  it("sin zonas, un solo grupo con todas", () => {
    const grupos = gruposInicio([caja("a", "bien"), caja("b", "aviso")], []);
    expect(grupos).toHaveLength(1);
    expect(grupos[0].zona).toBeNull();
    expect(grupos[0].cajas.map((c) => c.nombre)).toEqual(["b", "a"]);
  });
});

describe("la densidad", () => {
  it("manda la de la dirección, luego la recordada y, si nadie ha elegido, el número de cajas", () => {
    expect(leerDensidad("tarjetas", "compacta", 30)).toEqual({ densidad: "tarjetas", elegida: true });
    expect(leerDensidad(undefined, "tarjetas", 30)).toEqual({ densidad: "tarjetas", elegida: false });
    expect(leerDensidad(undefined, undefined, UMBRAL_COMPACTA + 1)).toEqual({ densidad: "compacta", elegida: false });
    expect(leerDensidad(undefined, undefined, UMBRAL_COMPACTA)).toEqual({ densidad: "tarjetas", elegida: false });
    // Un valor que no es una densidad no cuenta.
    expect(leerDensidad("enorme", "otra", 2).densidad).toBe("tarjetas");
  });

  it("en «tarjetas» con muchas cajas, las que van bien pasan a fila, salvo que se filtre por ellas", () => {
    expect(enTarjeta("compacta", "incidencia", 30, null)).toBe(false);
    expect(enTarjeta("tarjetas", "bien", UMBRAL_COMPACTA, null)).toBe(true);
    expect(enTarjeta("tarjetas", "bien", 30, null)).toBe(false);
    expect(enTarjeta("tarjetas", "aviso", 30, null)).toBe(true);
    expect(enTarjeta("tarjetas", "bien", 30, "bien")).toBe(true);
  });
});

describe("«Qué toca ahora» con tope", () => {
  const elemento = (clave: string, tipo: ElementoQueToca["tipo"]) => ({ clave, tipo }) as ElementoQueToca;

  it("enseña los primeros y cuenta lo que queda, tareas y lo demás por separado", () => {
    const cola = [...Array.from({ length: 5 }, (_, i) => elemento(`a${i}`, "alerta")), ...Array.from({ length: 4 }, (_, i) => elemento(`t${i}`, "tarea"))];
    const r = recortarQueToca(cola);
    expect(r.visibles).toHaveLength(MAXIMO_QUE_TOCA);
    expect(r.visibles.map((e) => e.clave)).toEqual(["a0", "a1", "a2", "a3", "a4", "t0"]);
    expect(r.resto).toEqual({ tareas: 3, alertas: 0 });
    expect(textoResto(r.resto)).toBe("Y 3 más: 3 tareas.");
    expect(textoResto({ tareas: 1, alertas: 2 })).toBe("Y 3 más: 1 tarea y 2 de las cajas.");
  });

  it("si cabe todo, no hay resto", () => {
    const r = recortarQueToca([elemento("a", "alerta")]);
    expect(r.visibles).toHaveLength(1);
    expect(textoResto(r.resto)).toBeNull();
  });
});

describe("los enlaces del inicio", () => {
  it("cambian un parámetro, conservan los demás y cierran el panel derecho", () => {
    expect(hrefInicio("/", { densidad: "compacta", panel: "consignas-3" }, { estado: "aviso" }, "cajas")).toBe("/?densidad=compacta&estado=aviso#cajas");
    expect(hrefInicio("/inicio", { estado: "aviso" }, { estado: null })).toBe("/inicio");
  });
});

describe("la tira de cajas del móvil", () => {
  const una = (id: string, resumen: EstadoResumen = "bien", fuera = false) => ({ id, resumen, fuera });
  const bien = (n: number) => Array.from({ length: n }, (_, i) => una(`bien-${i}`));

  it("con pocas cajas salen todas por gravedad, y estar fuera de consigna no las cambia de sitio", () => {
    const t = tiraCajas([una("a"), una("b", "bien", true), una("c", "sin-conexion"), una("d", "incidencia")]);
    expect(t.visibles.map((c) => c.id)).toEqual(["d", "c", "a", "b"]);
    expect(textoRestoTira(t)).toBeNull();
    expect(tiraCajas(bien(UMBRAL_TIRA)).visibles).toHaveLength(UMBRAL_TIRA);
  });

  it("con más, solo las que piden atención, con tope, y las demás contadas", () => {
    const pocas = tiraCajas([...bien(6), una("x", "bien", true), una("y", "aviso")]);
    expect(pocas.visibles.map((c) => c.id)).toEqual(["y", "x"]);
    expect(textoRestoTira(pocas)).toBe("y 6 en orden");

    const muchas = tiraCajas([...bien(18), una("x", "bien", true), una("y", "bien", true), ...Array.from({ length: 9 }, (_, i) => una(`g-${i}`, "incidencia"))]);
    expect(muchas.visibles.map((c) => c.id)).toEqual(["g-0", "g-1", "g-2"]);
    expect(muchas.visibles).toHaveLength(MAXIMO_TIRA);
    // «En orden», como en la franja de estados; las que tienen una medida fuera de consigna se dicen.
    expect(muchas.resto).toEqual({ atencion: 6, enOrden: 20, fuera: 2 });
    expect(textoRestoTira(muchas)).toBe("y 6 por mirar · 20 en orden (2 fuera de consigna)");

    expect(textoRestoTira(tiraCajas(bien(8)))).toBe("Las 8 cajas, en orden");
  });
});
