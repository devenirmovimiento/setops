// La caja dibujada (interfaz 3.3): el esquema de una estación sale de su composición (qué
// salidas tiene y de qué función), con cada salida en su estado y su motivo, y todo lo que dice
// el dibujo también en texto. Con composiciones distintas: las 4 de siempre, 8 salidas, sin luz
// y con bomba. Y el dibujo no enciende nada: ni formularios ni botones.

import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { EstadoActuador, EstadoEstacion } from "@/lib/api-estacion/tipos";
import { ALTO_ESQUEMA, ANCHO_ESQUEMA, esquemaDeEstado, esquemaDePlaca } from "@/lib/esquema-caja";
import { contextoDe } from "@/lib/explicacion";
import { EsquemaCaja } from "@/app/componentes/esquema-caja";
import { CONSIGNAS, ESTADO } from "@/app/referencia/componentes/piezas/estado-estacion";

const salida = (encendido: boolean, motivo: string, extra: Partial<EstadoActuador> = {}): EstadoActuador => ({
  instalado: true,
  encendido,
  motivo,
  encendido_s: encendido ? 30 : 0,
  bloqueo_restante_s: 0,
  ...extra,
});

function conActuadores(actuadores: Record<string, EstadoActuador>, extra: Partial<EstadoEstacion> = {}): EstadoEstacion {
  return { ...ESTADO, actuadores: actuadores as EstadoEstacion["actuadores"], ...extra };
}

/** Las cuatro de siempre, todas montadas. */
const CUATRO = conActuadores({
  atomizador_a: salida(true, "bajo_consigna"),
  atomizador_b: salida(false, "reposo"),
  ventilador: salida(true, "renovacion", { potencia_pct: 60 }),
  calentador: salida(false, "en_consigna"),
});

/** Ocho salidas: tres atomizadores, dos de renovación, calentador, luz y ventilador interior. */
const OCHO = conActuadores({
  atomizador_a: salida(true, "bajo_consigna"),
  atomizador_b: salida(false, "reposo"),
  ventilador: salida(true, "co2_alto"),
  calentador: salida(false, "tiempo_maximo", { bloqueo_restante_s: 120 }),
  atomizador_c: salida(true, "bajo_consigna", { funcion: "humedad" }),
  ventilador_2: salida(false, "en_consigna", { funcion: "extraccion" }),
  luz: salida(true, "horario", { funcion: "luz" }),
  ventilador_int: salida(false, "en_consigna", { funcion: "recirculacion" }),
});

/** Con bomba de rellenado y flotador, sin luz, y el depósito vacío. */
const CON_BOMBA = conActuadores(
  {
    atomizador_a: salida(false, "sin_agua"),
    atomizador_b: salida(false, "sin_agua", { instalado: false }),
    ventilador: salida(false, "en_consigna"),
    calentador: salida(false, "en_consigna", { instalado: false }),
    bomba: salida(true, "rellenando", { funcion: "rellenado" }),
  },
  { sensores: { ...ESTADO.sensores, deposito: { instalado: true, ok: false }, sustrato: { ok: true, temperatura_c: 21, edad_s: 3 } } },
);

const esquema = (e: EstadoEstacion) => esquemaDeEstado(e, contextoDe(e, CONSIGNAS));
const html = (e: EstadoEstacion) => renderToStaticMarkup(createElement(EsquemaCaja, { esquema: esquema(e) }));

describe("esquema de la caja según su composición (src/lib/esquema-caja.ts)", () => {
  it("las 4 de siempre: cada una en su sitio y en su estado, con su motivo", () => {
    const e = esquema(CUATRO);
    expect(e.enVivo).toBe(true);
    expect(e.piezas.map((p) => [p.id, p.clase, p.estado])).toEqual([
      ["atomizador_a", "atomizador", "encendido"],
      ["atomizador_b", "atomizador", "apagado"],
      ["ventilador", "ventilador", "encendido"],
      ["calentador", "calentador", "apagado"],
    ]);
    const a = e.piezas[0];
    expect(a.texto).toBe("Atomizador A: encendido (humedad baja)");
    expect(e.piezas[2].texto).toBe("Ventilador: encendido al 60 % (renovación del aire)");
    // Dos atomizadores: se distinguen por su letra, sobre el depósito.
    expect(e.piezas.slice(0, 2).map((p) => p.rotulo)).toEqual(["A", "B"]);
    expect(e.piezas[0].y).toBe(e.piezas[1].y);
    expect(e.piezas[0].x).toBeLessThan(e.piezas[1].x);
    expect(e.resumen).toBe("Caja con 2 atomizadores, un ventilador de renovación y un calentador");
    expect(e.deposito?.conFlotador).toBe(false);
    expect(e.textoSensores).toBe(
      "SHT45 (temperatura y humedad): responde, SCD40 (CO₂): responde y depósito sin sensor de nivel.",
    );
  });

  it("una salida no montada no se dibuja", () => {
    const e = esquema(ESTADO);
    expect(e.piezas.map((p) => p.id)).toEqual(["atomizador_a", "ventilador", "calentador"]);
    expect(e.piezas[0].rotulo).toBe("Atomizador A");
  });

  it("8 salidas: todas dentro del lienzo, sin dos en el mismo sitio, cada clase en su zona", () => {
    const e = esquema(OCHO);
    expect(e.piezas).toHaveLength(8);
    expect(new Set(e.piezas.map((p) => `${p.x},${p.y}`)).size).toBe(8);
    for (const p of e.piezas) {
      expect(p.x).toBeGreaterThan(0);
      expect(p.x).toBeLessThan(ANCHO_ESQUEMA);
      expect(p.y).toBeGreaterThan(0);
      expect(p.y).toBeLessThan(ALTO_ESQUEMA);
    }
    // Las de una misma clase, a más de un círculo de distancia.
    const atomizadores = e.piezas.filter((p) => p.clase === "atomizador");
    expect(atomizadores.map((p) => p.rotulo)).toEqual(["A", "B", "C"]);
    for (let i = 1; i < atomizadores.length; i++) expect(atomizadores[i].x - atomizadores[i - 1].x).toBeGreaterThanOrEqual(30);
    const extraccion = e.piezas.filter((p) => p.clase === "ventilador");
    expect(extraccion.map((p) => p.x)).toEqual([extraccion[0].x, extraccion[0].x]);
    expect(e.piezas.find((p) => p.id === "luz")).toMatchObject({ clase: "luz", estado: "encendido" });
    expect(e.piezas.find((p) => p.id === "calentador")).toMatchObject({ tono: "alerta", motivo: "tiempo máximo" });
    expect(e.resumen).toBe(
      "Caja con 3 atomizadores, 2 ventiladores de renovación, un calentador, una luz y un ventilador interior",
    );
  });

  it("cuatro luces de colores: cada una con su tipo y su rótulo sobre la tapa, y el ventilador interior no las pisa", () => {
    const luz = (encendido: boolean) => salida(encendido, encendido ? "horario" : "fuera_de_horario", { funcion: "luz" });
    const sinLuz = Object.fromEntries(Object.entries(OCHO.actuadores as Record<string, EstadoActuador>).filter(([id]) => id !== "luz"));
    const caja = conActuadores({ ...sinLuz, luz_azul: luz(true), luz_roja: luz(false), luz_calida: luz(true), luz_fria: luz(true) });
    const e = esquemaDeEstado(caja, contextoDe(caja, CONSIGNAS));
    const luces = e.piezas.filter((p) => p.clase === "luz");
    expect(luces.map((p) => [p.tipoLuz, p.rotulo, p.rotuloArriba])).toEqual([
      ["azul", "Azul", true],
      ["roja", "Roja", true],
      ["calida", "Cálida", true],
      ["fria", "Fría", true],
    ]);
    const otras = e.piezas.filter((p) => p.clase !== "luz");
    expect(otras.every((p) => !p.rotuloArriba && p.tipoLuz === null)).toBe(true);
    for (const l of luces) {
      expect(l.x).toBeGreaterThan(0);
      expect(l.x).toBeLessThan(ANCHO_ESQUEMA);
      for (const o of [...otras, ...luces.filter((x) => x !== l)]) expect(Math.hypot(o.x - l.x, o.y - l.y), `${l.id}/${o.id}`).toBeGreaterThanOrEqual(30);
    }
    expect(e.resumen).toContain("4 luces (azul, roja, cálida y fría)");
  });

  it("sin luz: ni pieza de luz ni haz", () => {
    const e = esquema(CUATRO);
    expect(e.piezas.some((p) => p.clase === "luz")).toBe(false);
    expect(html(CUATRO)).not.toContain("data-haz");
    expect(html(OCHO)).toContain("data-haz");
  });

  it("con bomba: fuera de la caja con su tubo al depósito; el flotador dice que no hay agua", () => {
    const e = esquema(CON_BOMBA);
    const bomba = e.piezas.find((p) => p.clase === "bomba")!;
    expect(bomba).toMatchObject({ id: "bomba", estado: "encendido", motivo: "llenando el depósito" });
    expect(bomba.x).toBeLessThan(64);
    expect(e.piezas.find((p) => p.id === "atomizador_a")).toMatchObject({ estado: "apagado", tono: "alerta", motivo: "sin agua" });
    expect(e.deposito).toMatchObject({ conFlotador: true, agua: false, texto: "depósito sin agua" });
    expect(e.sensores.map((s) => s.id)).toEqual(["sht45", "scd40", "sustrato"]);
    const marcado = html(CON_BOMBA);
    expect(marcado).toContain("data-tubo");
    expect(marcado).toContain('data-deposito="sin-agua"');
    expect(marcado).toContain("Depósito · sin agua");
  });

  it("un sensor que no responde se marca con una cruz, no solo con color", () => {
    const caido = conActuadores(CUATRO.actuadores, { sensores: { ...ESTADO.sensores, scd40: { ...ESTADO.sensores.scd40, ok: false } } });
    expect(esquema(caido).textoSensores).toContain("SCD40 (CO₂): no responde");
    expect(html(caido)).toMatch(/data-sensor="scd40" data-responde="false"[\s\S]*?SCD40 ✕/);
  });

  it("en pausa y en prueba, su estado en forma: ‖ y ◆", () => {
    const pausa = conActuadores(
      Object.fromEntries(Object.entries(CUATRO.actuadores).map(([id, a]) => [id, { ...a, encendido: false, motivo: "pausa" }])),
      { pausa: { activa: true, restante_s: 300 } },
    );
    expect(esquema(pausa).piezas.every((p) => p.estado === "pausado")).toBe(true);
    expect(html(pausa)).toContain("‖");
    const prueba = conActuadores({ ...CUATRO.actuadores, ventilador: salida(true, "prueba") }, { prueba: { activa: true, actuador: "ventilador", restante_s: 4 } });
    expect(esquema(prueba).piezas.find((p) => p.id === "ventilador")?.estado).toBe("en prueba");
    expect(html(prueba)).toContain("◆");
  });
});

describe("EsquemaCaja: lo que dice el dibujo, en texto y sin JavaScript", () => {
  it("cada pieza lleva su estado y su motivo como nombre accesible, y el motivo en la franja", () => {
    const marcado = html(OCHO);
    const e = esquema(OCHO);
    for (const p of e.piezas) {
      expect(marcado).toContain(`aria-label="${p.texto}"`);
      expect(marcado).toContain(`<title>${p.texto}</title>`);
    }
    expect(marcado.match(/data-motivo-pieza/g)).toHaveLength(8);
    // Se puede llegar a cada pieza con el teclado para leer su motivo.
    expect(marcado.match(/tabindex="0"/g)).toHaveLength(8);
    expect(marcado).toContain('role="group"');
  });

  it("el pie dice qué salidas tiene, sus sensores y el depósito", () => {
    const marcado = html(CON_BOMBA);
    const pie = /<figcaption[^>]*>([\s\S]*?)<\/figcaption>/.exec(marcado)![1];
    expect(pie).toContain("Caja con un atomizador, un ventilador de renovación y una bomba de rellenado.");
    expect(pie).toContain("Sonda del sustrato (temperatura del sustrato): responde");
    expect(pie).toContain("depósito sin agua");
  });

  it("no lleva ninguna forma de encender una salida: ni formularios, ni botones, ni enlaces", () => {
    for (const e of [CUATRO, OCHO, CON_BOMBA]) {
      expect(html(e)).not.toMatch(/<(form|button|input|a)\b/);
    }
  });
});

describe("el esquema estático de «Placa y composición»", () => {
  const fila = (id: string, funcion: string | null, instalada: boolean | null) => ({ id, funcion, instalada });
  const sensores = [
    { id: "sht45", instalado: true, responde: true },
    { id: "scd40", instalado: true, responde: true },
    { id: "deposito", instalado: true, responde: null },
    { id: "sustrato", instalado: false, responde: null },
  ];

  it("dibuja lo montado, sin estados ni nada que enfocar", () => {
    const e = esquemaDePlaca({
      salidas: [fila("atomizador_a", "humedad", true), fila("atomizador_b", "humedad", false), fila("ventilador", "extraccion", true), fila("calentador", null, null), fila("luz", "luz", true)],
      sensores,
    });
    expect(e.enVivo).toBe(false);
    // El calentador sin saber si está: de fábrica no se lleva.
    expect(e.piezas.map((p) => p.id)).toEqual(["atomizador_a", "ventilador", "luz"]);
    expect(e.piezas.every((p) => p.estado === null && p.motivo === null)).toBe(true);
    expect(e.sensores.map((s) => s.id)).toEqual(["sht45", "scd40"]);
    expect(e.deposito).toMatchObject({ conFlotador: true, texto: "depósito con sensor de nivel" });
    const marcado = renderToStaticMarkup(createElement(EsquemaCaja, { esquema: e }));
    expect(marcado).toContain('data-esquema-caja="estatico"');
    expect(marcado).toContain('role="img"');
    expect(marcado).not.toContain("tabindex");
    expect(marcado).not.toContain("data-motivo-pieza");
    expect(marcado).not.toContain("data-estado-salida");
  });
});

describe("EsquemaCaja con menús: cada pieza despliega su modo manual y sus pruebas", () => {
  const opciones = (id: string) => ({
    id,
    manual: { disponible: true as const, modo: "auto" as const, instalada: true },
    prueba: { disponible: true as const, pega: null, enCurso: false, segundos: 5 },
  });
  const conMenus = (menus: Parameters<typeof EsquemaCaja>[0]["menus"]) =>
    renderToStaticMarkup(createElement(EsquemaCaja, { esquema: esquema(CUATRO), menus }));

  it("la pieza con menú lleva su botón dentro, y el foco y el nombre pasan al botón", () => {
    const marcado = conMenus((id) => (id === "calentador" ? null : { estacionId: 1, tieneClave: true, opciones: opciones(id) }));
    for (const id of ["atomizador_a", "atomizador_b", "ventilador"]) {
      expect(marcado).toContain(`data-abrir-menu-pieza="${id}"`);
      expect(marcado).toContain(`data-panel-salida="${id}"`);
    }
    // El calentador, sin menú: como antes, la pieza entera se enfoca y se lee.
    expect(marcado).not.toContain('data-abrir-menu-pieza="calentador"');
    expect(marcado).toMatch(/data-pieza="calentador"[^>]*role="img"[^>]*tabindex="0"/);
    expect(marcado).not.toMatch(/data-pieza="ventilador"[^>]*tabindex/);
    // Sin ancla: `#salida-<id>` lo lleva la lista de salidas, no el dibujo.
    expect(marcado).not.toContain('id="salida-ventilador"');
    expect(marcado).toContain("Toca una pieza para encenderla, apagarla o probarla");
  });

  it("en estático no hay menús aunque se pasen", () => {
    const e = esquemaDePlaca({
      salidas: [{ id: "ventilador", funcion: "extraccion", instalada: true }],
      sensores: [],
    });
    const marcado = renderToStaticMarkup(
      createElement(EsquemaCaja, { esquema: e, menus: (id: string) => ({ estacionId: 1, tieneClave: true, opciones: opciones(id) }) }),
    );
    expect(marcado).not.toContain("data-abrir-menu-pieza");
  });
});
