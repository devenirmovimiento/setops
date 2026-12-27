// Piezas que la caja no lleva (docs/api.md, «Piezas que la caja no lleva», capacidad
// `piezas_ausentes`, firmware 0.31.0): `piezasDeLaCaja`, la validación espejo de la del firmware
// (firmware/lib/setops_core/src/composicion.cpp: `fija_ausente`, `usos_pin`, `aparcar_ausentes`),
// el formulario de «Placa y composición», el cliente con los campos nuevos y el simulador
// (estado, composición, ficha, lazo sin SCD40 y sin atomizadores, y los `409 no_instalado`).

import type { DatabaseSync } from "node:sqlite";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ClienteEstacion, ErrorEstacion, comprobarComposicion, comprobarEstado } from "@/lib/api-estacion/cliente";
import {
  ALCANCE_COMPLETO,
  aparcarAusentes,
  cambioDeModelo,
  combinarModelo,
  contarPwm,
  leerModeloGuardado,
  llevaScd40,
  mismoModelo,
  modeloAJson,
  modeloDeEstacion,
  modeloDeFabrica,
  modeloParaGuardar,
  pinesLibres,
  usosPin,
  type AlcanceComposicion,
  type ModeloComposicion,
} from "@/lib/api-estacion/composicion";
import { CAPACIDADES, type EstadoEstacion } from "@/lib/api-estacion/tipos";
import { mensajeErrorCalibracion } from "@/lib/ajustes-formulario";
import { describirDiferencia, diferencias, fotoDe, listarCambios } from "@/lib/composicion";
import {
  alcanceDe,
  erroresDeValores,
  leerFormularioCompleto,
  modeloDeValores,
  pinesElegibles,
  salidaAusente,
  textoDetalle,
  valoresCompletosDesde,
} from "@/lib/composicion-formulario";
import { abrirBaseDeDatos } from "@/lib/db";
import { guardarEstacion, type Estacion } from "@/lib/estaciones";
import { PIEZAS_COMPLETAS, piezasDeLaCaja } from "@/lib/piezas-caja";
import { EstacionSimulada, arrancarSimulador, type OpcionesSimulador, type SimuladorEnMarcha } from "../simulador/estacion-simulada";

const compartida = vi.hoisted(() => ({ db: null as DatabaseSync | null }));
vi.mock("@/lib/db", async (original) => ({
  ...(await original<typeof import("@/lib/db")>()),
  db: () => compartida.db!,
}));
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));
vi.mock("next/navigation", async (original) => ({
  ...(await original<typeof import("next/navigation")>()),
  usePathname: () => "/estaciones/1/composicion",
  useRouter: () => ({ refresh: () => {}, push: () => {}, replace: () => {} }),
}));

const CLAVE = "clave-de-la-caja";
const CON_AUSENTES: AlcanceComposicion = { ...ALCANCE_COMPLETO, ausentes: true };

/** La composición de fábrica de una estación con `piezas_ausentes`. */
const fabrica = (): ModeloComposicion => ({ ...modeloDeFabrica(), piezasAusentes: true, scd40Instalado: true });
const sin = (m: ModeloComposicion, ...ids: string[]): ModeloComposicion => ({
  ...m,
  salidas: m.salidas.map((s) => (ids.includes(s.id) ? { ...s, instalada: false } : s)),
});
const motivos = (actual: ModeloComposicion, cuerpo: unknown, alcance = CON_AUSENTES) => {
  const r = combinarModelo(actual, cuerpo, alcance);
  return r.ok ? [] : r.detalles.map((d) => `${d.campo}: ${d.motivo}`);
};

describe("piezasDeLaCaja: qué lleva una caja según su estado", () => {
  const actuador = (instalado: boolean, funcion?: string) => ({ instalado, ...(funcion ? { funcion } : {}) });

  it("sin estado, todo: es lo que se supone mientras la caja no diga otra cosa", () => {
    expect(piezasDeLaCaja(null)).toEqual({ atomizadores: true, ventilador: true, calentador: true, co2: true, ph: false, ec: false });
    expect(piezasDeLaCaja(undefined)).toEqual(PIEZAS_COMPLETAS);
    // Una copia: quien la reciba puede cambiarla sin tocar la de todos.
    expect(piezasDeLaCaja(null)).not.toBe(PIEZAS_COMPLETAS);
  });

  it("con campos que faltan (un firmware anterior, un estado a medias), también todo", () => {
    expect(piezasDeLaCaja({})).toEqual(PIEZAS_COMPLETAS);
    expect(piezasDeLaCaja({ actuadores: {}, sensores: {} })).toEqual(PIEZAS_COMPLETAS);
    expect(piezasDeLaCaja({ actuadores: null, sensores: { scd40: null } })).toEqual(PIEZAS_COMPLETAS);
    // Un firmware anterior no manda `sensores.scd40.instalado`: lo lleva.
    expect(piezasDeLaCaja({ actuadores: { ventilador: actuador(true) }, sensores: { scd40: {} } })).toEqual(PIEZAS_COMPLETAS);
  });

  it("lo que el estado declara sin instalar, no lo lleva", () => {
    const estado = {
      actuadores: {
        atomizador_a: actuador(false),
        atomizador_b: actuador(false),
        ventilador: actuador(false),
        calentador: actuador(false),
      },
      sensores: { scd40: { instalado: false } },
    };
    expect(piezasDeLaCaja(estado)).toEqual({ atomizadores: false, ventilador: false, calentador: false, co2: false, ph: false, ec: false });
  });

  it("basta un atomizador de los dos, y un SCD40 que falla sigue instalado", () => {
    const estado = {
      actuadores: { atomizador_a: actuador(false), atomizador_b: actuador(true) },
      sensores: { scd40: { instalado: true, ok: false } },
    };
    expect(piezasDeLaCaja(estado)).toMatchObject({ atomizadores: true, co2: true });
  });

  it("cuenta las salidas añadidas de la misma función, si están instaladas", () => {
    const sinFijas = {
      atomizador_a: actuador(false, "humedad"),
      atomizador_b: actuador(false, "humedad"),
      ventilador: actuador(false, "extraccion"),
      calentador: actuador(false, "calor"),
    };
    expect(
      piezasDeLaCaja({
        actuadores: { ...sinFijas, atomizador_c: actuador(true, "humedad"), extractor: actuador(true, "extraccion"), manta: actuador(true, "calor") },
      }),
    ).toEqual({ atomizadores: true, ventilador: true, calentador: true, co2: true, ph: false, ec: false });
    // Una añadida sin instalar, o de otra función, no cuenta.
    expect(
      piezasDeLaCaja({
        actuadores: { ...sinFijas, atomizador_c: actuador(false, "humedad"), aire: actuador(true, "recirculacion"), luz_1: actuador(true, "luz") },
      }),
    ).toMatchObject({ atomizadores: false, ventilador: false, calentador: false });
  });

  it("con el estado de una estación simulada sin niebla ni SCD40", () => {
    const e = new EstacionSimulada({ nombre: "caja1", sinAtomizadores: true, sinScd40: true });
    expect(piezasDeLaCaja(e.estado())).toEqual({ atomizadores: false, ventilador: true, calentador: true, co2: false, ph: false, ec: false });
    const anterior = new EstacionSimulada({ nombre: "caja1", sinPiezasAusentes: true, conCalentador: false });
    expect(piezasDeLaCaja(anterior.estado())).toEqual({ atomizadores: true, ventilador: true, calentador: false, co2: true, ph: false, ec: false });
  });
});

describe("validación espejo con piezas ausentes (copia de composicion.cpp)", () => {
  it("con la capacidad, `instalada` vale para las cuatro de siempre y `sensores.scd40.instalado` para el SCD40", () => {
    const r = combinarModelo(
      fabrica(),
      { salidas: { atomizador_a: { instalada: false }, ventilador: { instalada: false } }, sensores: { scd40: { instalado: false } } },
      CON_AUSENTES,
    );
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.modelo.salidas.map((s) => s.instalada)).toEqual([false, true, false, true]);
    expect(llevaScd40(r.modelo)).toBe(false);
  });

  it("sin la capacidad sigue respondiendo 422 a esos campos, con los motivos de antes", () => {
    const sinAusentes = modeloDeFabrica();
    expect(motivos(sinAusentes, { salidas: { ventilador: { instalada: false } } }, ALCANCE_COMPLETO)).toEqual([
      "salidas.ventilador.instalada: las cuatro salidas de siempre están siempre instaladas",
    ]);
    expect(motivos(sinAusentes, { salidas: { calentador: { instalada: false } } }, ALCANCE_COMPLETO)).toEqual([
      "salidas.calentador.instalada: se cambia con calentador_instalado en /api/ajustes",
    ]);
    expect(motivos(sinAusentes, { sensores: { scd40: { instalado: false } } }, ALCANCE_COMPLETO)).toEqual([
      "sensores.scd40: sensor desconocido: deposito o sustrato",
    ]);
  });

  it("rechaza lo que no es un booleano, un campo desconocido del SCD40 y el SHT45, que es obligatorio", () => {
    expect(motivos(fabrica(), { salidas: { ventilador: { instalada: "no" } } })).toEqual(["salidas.ventilador.instalada: debe ser true o false"]);
    expect(motivos(fabrica(), { sensores: { scd40: { instalado: 0 } } })).toEqual(["sensores.scd40.instalado: debe ser true o false"]);
    expect(motivos(fabrica(), { sensores: { scd40: { pin: 13 } } })).toEqual(["sensores.scd40.pin: campo desconocido"]);
    expect(motivos(fabrica(), { sensores: { scd40: false } })).toEqual(["sensores.scd40: debe ser un objeto"]);
    expect(motivos(fabrica(), { sensores: { sht45: { instalado: false } } })).toEqual([
      "sensores.sht45: sensor desconocido: deposito, sustrato o scd40",
    ]);
  });

  it("una de siempre sin instalar no cuenta su pin: queda libre y otra salida puede tomarlo", () => {
    const m = sin(fabrica(), "atomizador_a", "ventilador");
    expect(usosPin(m).map((u) => u.campo)).not.toContain("salidas.atomizador_a.pin");
    expect(pinesLibres(m)).toEqual([13, 14, 16, 17, 18, 19, 23, 25, 27]);
    // Sin la capacidad (un calentador quitado en los ajustes de un firmware anterior) sigue reservado.
    expect(pinesLibres(sin(modeloDeFabrica(), "calentador"))).toEqual([13, 14, 16, 17, 18, 19, 23]);
  });

  it("si otra salida toma el pin de una que no está, el guardado se aparta al primer GPIO libre", () => {
    const r = combinarModelo(sin(fabrica(), "ventilador"), { salidas: { extractor: { funcion: "extraccion", pin: 27 } } }, CON_AUSENTES);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.modelo.salidas.find((s) => s.id === "extractor")?.pin).toBe(27);
    expect(r.modelo.salidas.find((s) => s.id === "ventilador")).toMatchObject({ instalada: false, pin: 13 });
  });

  it("dos ausentes no comparten el guardado, y sin ninguno libre se queda como está", () => {
    const m = sin(fabrica(), "atomizador_a", "atomizador_b");
    m.salidas[0].pin = 13;
    m.salidas[1].pin = 13;
    aparcarAusentes(m);
    expect(m.salidas.slice(0, 2).map((s) => s.pin)).toEqual([13, 14]);

    const lleno = sin(fabrica(), "atomizador_a");
    const ocupados = [25, 13, 14, 16, 17, 18, 19, 23];
    ocupados.forEach((pin, i) =>
      lleno.salidas.push({ id: `luz_${i}`, funcion: "luz", conmutador: "rele", activoBajo: false, pin, pinPulso: null, instalada: true }),
    );
    expect(pinesLibres(lleno)).toEqual([]);
    aparcarAusentes(lleno);
    expect(lleno.salidas[0].pin).toBe(25);
  });

  it("una de siempre sin instalar pierde su pulso y no gasta canal de PWM", () => {
    const conPulso = fabrica();
    conPulso.salidas[0].pinPulso = 13;
    const r = combinarModelo(conPulso, { salidas: { atomizador_a: { instalada: false } } }, CON_AUSENTES);
    expect(r.ok && r.modelo.salidas[0].pinPulso).toBeNull();
    expect(r.ok && pinesLibres(r.modelo)).toContain(13);

    const conPwm = fabrica();
    conPwm.salidas[2].conmutador = "mosfet";
    expect(contarPwm(conPwm)).toBe(1);
    expect(contarPwm(sin(conPwm, "ventilador"))).toBe(0);
  });

  it("volver a instalarla basta con `instalada: true`; si su pin está ocupado, 422 en el que repite", () => {
    const ocupado = sin(fabrica(), "ventilador");
    ocupado.salidas[2].pin = 13;
    ocupado.salidas.push({ id: "extractor", funcion: "extraccion", conmutador: "rele", activoBajo: false, pin: 27, pinPulso: null, instalada: true });
    expect(motivos(ocupado, { salidas: { ventilador: { instalada: true } } })).toEqual([]);
    expect(motivos(ocupado, { salidas: { ventilador: { instalada: true, pin: 27 } } })).toEqual([
      "salidas.extractor.pin: el GPIO 27 ya lo usa salidas.ventilador.pin",
    ]);
  });

  it("el cuerpo mínimo lleva `instalada` de las de siempre y el SCD40 solo si la estación los admite", () => {
    const deseado = { ...sin(fabrica(), "atomizador_a", "atomizador_b"), scd40Instalado: false };
    expect(cambioDeModelo(fabrica(), deseado)).toEqual({
      salidas: { atomizador_a: { instalada: false }, atomizador_b: { instalada: false } },
      sensores: { scd40: { instalado: false } },
    });
    expect(cambioDeModelo(deseado, fabrica())).toEqual({
      salidas: { atomizador_a: { instalada: true }, atomizador_b: { instalada: true } },
      sensores: { scd40: { instalado: true } },
    });
    expect(mismoModelo(fabrica(), { ...fabrica(), scd40Instalado: false })).toBe(false);
    // Sin la capacidad, el calentador de los ajustes no se manda a /api/composicion.
    expect(cambioDeModelo(modeloDeFabrica(), sin(modeloDeFabrica(), "calentador"))).toBeNull();
  });

  it("lo que se guarda: `ausentes` solo si falta algo, sin el calentador, y se lee con el ajuste", () => {
    expect(modeloParaGuardar(fabrica())).not.toHaveProperty("ausentes");
    const m = { ...sin(fabrica(), "atomizador_a", "calentador"), scd40Instalado: false };
    const guardado = modeloParaGuardar(m);
    expect(guardado.ausentes).toEqual(["atomizador_a", "scd40"]);

    const leido = leerModeloGuardado(guardado, [], undefined, { calentadorInstalado: false })!;
    expect(leido.salidas.map((s) => s.instalada)).toEqual([false, true, true, false]);
    expect(leido).toMatchObject({ piezasAusentes: true, scd40Instalado: false });
    // Un firmware anterior no lee `ausentes`: lo da todo por instalado.
    const anterior = leerModeloGuardado(guardado)!;
    expect(anterior.salidas.every((s) => s.instalada)).toBe(true);
    expect(anterior.piezasAusentes).toBeUndefined();
    // Algo que no es una lista de textos no vale; un id de un firmware posterior se ignora.
    expect(leerModeloGuardado({ ...guardado, ausentes: "scd40" }, [], undefined, { calentadorInstalado: true })).toBeNull();
    expect(leerModeloGuardado({ ...guardado, ausentes: ["bomba"] }, [], undefined, { calentadorInstalado: true })?.scd40Instalado).toBe(true);
  });

  it("al arrancar, un calentador activado en los ajustes con su pin dado a otra salida no vale", () => {
    const m = sin(fabrica(), "calentador");
    m.salidas.push({ id: "luz_1", funcion: "luz", conmutador: "rele", activoBajo: false, pin: 33, pinPulso: null, instalada: true });
    const funciones = ["humedad", "extraccion", "calor", "luz"];
    expect(leerModeloGuardado(modeloParaGuardar(m), [], funciones, { calentadorInstalado: false })).not.toBeNull();
    expect(leerModeloGuardado(modeloParaGuardar(m), [], funciones, { calentadorInstalado: true })).toBeNull();
  });

  it("`GET /api/composicion`: `instalada` de las cuatro y `sensores.scd40` solo con la capacidad", () => {
    const json = modeloAJson({ ...sin(fabrica(), "ventilador"), scd40Instalado: false }, () => false, true);
    expect(json.salidas.ventilador.instalada).toBe(false);
    expect(json.sensores?.scd40).toEqual({ instalado: false });
    // El modelo que se lee de vuelta sabe que la estación tiene la capacidad.
    const leido = modeloDeEstacion(comprobarComposicion(json));
    expect(leido).toMatchObject({ piezasAusentes: true, scd40Instalado: false });
    expect(pinesLibres(leido)).toContain(27);

    const anterior = modeloAJson(sin(modeloDeFabrica(), "ventilador"), () => false, true);
    expect(anterior.salidas.ventilador.instalada).toBe(true);
    expect(anterior.sensores).not.toHaveProperty("scd40");
    expect(modeloDeEstacion(comprobarComposicion(anterior)).piezasAusentes).toBeUndefined();
  });
});

describe("el cliente lee los campos nuevos y tolera que falten", () => {
  it("`sensores.scd40.instalado` del estado: lo que diga, o nada en un firmware anterior", () => {
    const nuevo = new EstacionSimulada({ nombre: "caja1", sinScd40: true }).estado();
    expect(comprobarEstado(JSON.parse(JSON.stringify(nuevo))).sensores.scd40).toMatchObject({ instalado: false, ok: false, co2_ppm: null });
    const anterior = new EstacionSimulada({ nombre: "caja1", sinPiezasAusentes: true }).estado();
    expect(comprobarEstado(JSON.parse(JSON.stringify(anterior))).sensores.scd40).not.toHaveProperty("instalado");
  });

  it("un actuador de siempre sin instalar llega sin el grupo `salida`", () => {
    const estado = comprobarEstado(JSON.parse(JSON.stringify(new EstacionSimulada({ nombre: "caja1", sinVentilador: true }).estado())));
    expect(estado.actuadores.ventilador).toMatchObject({ instalado: false, encendido: false, motivo: "no_instalado" });
    expect(estado.actuadores.ventilador.salida).toBeUndefined();
    expect(estado.actuadores.atomizador_a.salida).toMatchObject({ pin: 25 });
  });

  it("un `sensores.scd40` de la composición que no dice si está instalado no vale", () => {
    const json = modeloAJson(fabrica(), () => false, true) as unknown as { sensores: Record<string, unknown> };
    json.sensores.scd40 = {};
    expect(() => comprobarComposicion(json)).toThrow(ErrorEstacion);
  });

  it("el 409 no_instalado de la calibración se explica a la persona", () => {
    expect(mensajeErrorCalibracion("no_instalado", "Esta caja no lleva SCD40")).toMatch(/declarada sin sensor de CO₂/);
  });
});

describe("formulario de «Placa y composición» con piezas ausentes", () => {
  const composicion = (m: ModeloComposicion = fabrica()) => modeloAJson(m, () => false, m.salidas[3].instalada);

  it("solo ofrece las casillas si la estación deja declarar piezas ausentes", () => {
    expect(valoresCompletosDesde(composicion())).toMatchObject({ ausentes: true, scd40: true });
    const anterior = valoresCompletosDesde(composicion(modeloDeFabrica()));
    expect(anterior).toMatchObject({ ausentes: false, scd40: true });
    expect(salidaAusente(anterior, { fija: true, instalada: false })).toBe(false);
    expect(salidaAusente({ ausentes: true }, { fija: true, instalada: false })).toBe(true);
    // Una añadida sin montar sigue enseñando sus campos y reservando su pin.
    expect(salidaAusente({ ausentes: true }, { fija: false, instalada: false })).toBe(false);
    expect(modeloDeValores(anterior)).not.toHaveProperty("piezasAusentes");
  });

  it("el alcance lo da la capacidad, o la propia composición si las capacidades guardadas son de antes", () => {
    expect(alcanceDe([CAPACIDADES.composicion_pines, CAPACIDADES.salidas_extra, CAPACIDADES.piezas_ausentes]).ausentes).toBe(true);
    expect(alcanceDe([CAPACIDADES.composicion_pines, CAPACIDADES.salidas_extra]).ausentes).toBeUndefined();
    expect(alcanceDe([CAPACIDADES.composicion_pines, CAPACIDADES.salidas_extra], composicion()).ausentes).toBe(true);
    expect(alcanceDe([CAPACIDADES.composicion_pines, CAPACIDADES.salidas_extra], composicion(modeloDeFabrica())).ausentes).toBeUndefined();
  });

  it("una de siempre sin instalar no ocupa su GPIO en los desplegables de las demás", () => {
    const c = composicion();
    const actual = modeloDeEstacion(c);
    const v = valoresCompletosDesde(c);
    expect(pinesElegibles(null, actual, v)).not.toContain(27);
    v.salidas[2].instalada = false;
    expect(pinesElegibles(null, actual, v)).toContain(27);
    expect(erroresDeValores(actual, v, CON_AUSENTES)).toEqual([]);
    // Y otra salida puede tomarlo sin que la validación de la web lo dé por repetido.
    v.nueva = { ...v.nueva, id: "extractor", funcion: "extraccion", pin: 27 };
    expect(erroresDeValores(actual, v, CON_AUSENTES)).toEqual([]);
    // Con las dos instaladas, sí.
    v.salidas[2].instalada = true;
    expect(erroresDeValores(actual, v, CON_AUSENTES).map(textoDetalle)).toEqual(["Extractor, GPIO: el GPIO 27 ya lo usa salidas.ventilador.pin"]);
  });

  it("lee las casillas de las de siempre y del SCD40 solo con su marca: sin marcar no llega nada", () => {
    const actual = modeloDeEstacion(composicion());
    const datos = new FormData();
    // La casilla del ventilador, sin marcar; la del atomizador A, marcada; el SCD40, sin marcar.
    datos.set("hay_instalada_ventilador", "1");
    datos.set("hay_instalada_atomizador_a", "1");
    datos.set("instalada_atomizador_a", "on");
    datos.set("hay_scd40", "1");
    const leido = leerFormularioCompleto(datos, actual)!;
    expect(leido.modelo.salidas.map((s) => s.instalada)).toEqual([true, true, false, true]);
    expect(leido.modelo).toMatchObject({ piezasAusentes: true, scd40Instalado: false });
    expect(cambioDeModelo(actual, leido.modelo)).toEqual({
      salidas: { ventilador: { instalada: false } },
      sensores: { scd40: { instalado: false } },
    });
    // Un formulario que no trae las marcas (otro que solo cambia las piezas) no toca nada.
    expect(cambioDeModelo(actual, leerFormularioCompleto(new FormData(), actual)!.modelo)).toBeNull();
  });

  it("una estación sin la capacidad ignora esas casillas aunque lleguen", () => {
    const actual = modeloDeEstacion(composicion(modeloDeFabrica()));
    const datos = new FormData();
    datos.set("hay_instalada_ventilador", "1");
    datos.set("hay_scd40", "1");
    const leido = leerFormularioCompleto(datos, actual)!;
    expect(leido.modelo.salidas.every((s) => s.instalada)).toBe(true);
    expect(leido.modelo).not.toHaveProperty("piezasAusentes");
    expect(cambioDeModelo(actual, leido.modelo)).toBeNull();
  });

  it("volver a instalar una cuyo GPIO tomó otra: la validación lo dice antes de enviar", () => {
    const m = sin(fabrica(), "ventilador");
    m.salidas[2].pin = 13;
    m.salidas.push({ id: "extractor", funcion: "extraccion", conmutador: "rele", activoBajo: false, pin: 27, pinPulso: null, instalada: true });
    const c = composicion(m);
    const actual = modeloDeEstacion(c);
    const v = valoresCompletosDesde(c);
    v.salidas[2].instalada = true;
    expect(erroresDeValores(actual, v, CON_AUSENTES)).toEqual([]);
    v.salidas[2].pin = 27;
    expect(erroresDeValores(actual, v, CON_AUSENTES)).toEqual([
      { campo: "salidas.extractor.pin", motivo: "el GPIO 27 ya lo usa salidas.ventilador.pin" },
    ]);
  });

  it("el historial: una de siempre que deja de estar y el SCD40, que solo sale en la foto cuando falta", () => {
    const antes = fotoDe(fabrica());
    expect(antes).not.toHaveProperty("scd40");
    const despues = fotoDe({ ...sin(fabrica(), "ventilador"), scd40Instalado: false });
    expect(diferencias(antes, despues).map(describirDiferencia)).toEqual([
      "Ventilador: instalada sí → no",
      "SCD40: la caja ya no lo lleva",
    ]);
    expect(diferencias(despues, antes).map(describirDiferencia)).toEqual([
      "Ventilador: instalada no → sí",
      "SCD40: la caja vuelve a llevarlo",
    ]);
    // Una estación que estrena el firmware con todo instalado no apunta ningún cambio.
    expect(diferencias(fotoDe(modeloDeFabrica()), fotoDe(fabrica()))).toEqual([]);
  });
});

describe("el simulador con piezas ausentes", () => {
  let sim: SimuladorEnMarcha | null = null;
  afterEach(async () => {
    await sim?.parar();
    sim = null;
  });
  const arrancar = async (opciones: Partial<OpcionesSimulador> = {}) => {
    sim = await arrancarSimulador({ nombre: "caja1", host: "127.0.0.1", reloj: false, aleatorio: () => 0.5, claveOta: CLAVE, ...opciones });
    return new ClienteEstacion(`127.0.0.1:${sim.puerto}`);
  };
  const rechazo = async (promesa: Promise<unknown>) => {
    const e = await promesa.catch((error: unknown) => error);
    expect(e).toBeInstanceOf(ErrorEstacion);
    return e as ErrorEstacion;
  };

  it("anuncia la capacidad y, de fábrica, lo lleva todo", async () => {
    const cliente = await arrancar();
    expect((await cliente.info()).capacidades).toContain(CAPACIDADES.piezas_ausentes);
    const c = await cliente.composicion();
    expect(Object.values(c.salidas).map((s) => s.instalada)).toEqual([true, true, true, true]);
    expect(c.sensores?.scd40).toEqual({ instalado: true });
    const estado = await cliente.estado();
    expect(estado.sensores.scd40.instalado).toBe(true);
    expect(piezasDeLaCaja(estado)).toEqual(PIEZAS_COMPLETAS);
  });

  it("sinPiezasAusentes imita un firmware anterior: sin la capacidad, sin los campos y con 422", async () => {
    const cliente = await arrancar({ sinPiezasAusentes: true, sinAtomizadores: true, sinVentilador: true, sinScd40: true });
    expect((await cliente.info()).capacidades).not.toContain(CAPACIDADES.piezas_ausentes);
    expect((await cliente.info()).capacidades).toContain(CAPACIDADES.cambiar_clave);
    const c = await cliente.composicion();
    expect(c.sensores).not.toHaveProperty("scd40");
    // Las opciones de arranque sin niebla, sin ventilador y sin SCD40 no valen en ese firmware.
    expect(Object.values(c.salidas).every((s) => s.instalada)).toBe(true);
    const estado = await cliente.estado();
    expect(estado.sensores.scd40).not.toHaveProperty("instalado");
    expect(estado.sensores.scd40.ok).toBe(true);
    expect(estado.actuadores.ventilador.instalado).toBe(true);

    const e1 = await rechazo(cliente.cambiarComposicion({ salidas: { ventilador: { instalada: false } } }, CLAVE));
    expect(e1).toMatchObject({ codigo: "composicion_invalida", estadoHttp: 422 });
    expect(e1.detalles).toEqual([{ campo: "salidas.ventilador.instalada", motivo: "las cuatro salidas de siempre están siempre instaladas" }]);
    const e2 = await rechazo(cliente.cambiarComposicion({ sensores: { scd40: { instalado: false } } }, CLAVE));
    expect(e2.detalles[0].campo).toBe("sensores.scd40");
  });

  it("declarar piezas ausentes pide la contraseña, reinicia y se ve en el estado, la composición y la ficha", async () => {
    const cliente = await arrancar();
    const cambio = { salidas: { atomizador_a: { instalada: false }, ventilador: { instalada: false } }, sensores: { scd40: { instalado: false } } };
    expect(await rechazo(cliente.cambiarComposicion(cambio, "otra-clave"))).toMatchObject({ codigo: "no_autorizado" });
    sim!.estacion.paso(30);
    const nueva = await cliente.cambiarComposicion(cambio, CLAVE);
    expect(nueva.reinicio).toBe(true);
    expect(sim!.estacion.uptime_s).toBe(0);
    expect(Object.values(nueva.salidas).map((s) => s.instalada)).toEqual([false, true, false, true]);
    expect(nueva.sensores?.scd40).toEqual({ instalado: false });
    // El pin guardado sigue siendo el suyo: nadie lo ha tomado.
    expect(nueva.salidas.ventilador.pin).toBe(27);

    sim!.estacion.paso(10);
    const estado = await cliente.estado();
    expect(estado.actuadores.atomizador_a).toMatchObject({ instalado: false, encendido: false, motivo: "no_instalado" });
    expect(estado.actuadores.atomizador_a.salida).toBeUndefined();
    expect(estado.actuadores.ventilador).toMatchObject({ instalado: false, encendido: false, motivo: "no_instalado", potencia_pct: 0 });
    expect(estado.actuadores.atomizador_b.instalado).toBe(true);
    expect(estado.sensores.scd40).toEqual({ instalado: false, ok: false, co2_ppm: null, temperatura_c: null, humedad_pct: null, edad_s: null, configurado: false });
    expect(estado.control.co2_ppm).toBeNull();
    expect(estado.fallos).toEqual([]);

    const ficha = await cliente.placa();
    expect(ficha.salidas.atomizador_a.instalado).toBe(false);
    expect(ficha.salidas.ventilador.instalado).toBe(false);
    expect(ficha.sensores.scd40).toMatchObject({ instalado: false, detectado: false, serie: null, fallos: 0 });
    expect(ficha.sensores.sht45).toMatchObject({ instalado: true, detectado: true });
    expect(ficha.i2c.escaneo.direcciones).toEqual(["0x44"]);
    expect(ficha.pines?.libres_salida).toEqual([13, 14, 16, 17, 18, 19, 23, 25, 27]);

    // Repetir lo que ya hay no pide la contraseña ni reinicia.
    sim!.estacion.paso(5);
    const igual = await cliente.cambiarComposicion(cambio, "da-igual");
    expect(igual.reinicio).toBeUndefined();
    expect(sim!.estacion.uptime_s).toBeGreaterThan(0);
  });

  it("otra salida toma el pin de una que no está: el guardado se aparta y, al volver, toma el nuevo", async () => {
    const cliente = await arrancar({ sinVentilador: true });
    const nueva = await cliente.cambiarComposicion({ salidas: { extractor: { funcion: "extraccion", pin: 27 } } }, CLAVE);
    expect(nueva.salidas.extractor.pin).toBe(27);
    expect(nueva.salidas.ventilador).toMatchObject({ instalada: false, pin: 13 });
    expect((await cliente.placa()).pines?.libres_salida).toEqual([13, 14, 16, 17, 18, 19, 23]);
    expect((await cliente.estado()).actuadores.extractor).toMatchObject({ instalado: true, salida: { pin: 27 } });

    const vuelta = await cliente.cambiarComposicion({ salidas: { ventilador: { instalada: true } } }, CLAVE);
    expect(vuelta.salidas.ventilador).toMatchObject({ instalada: true, pin: 13 });
    expect((await cliente.estado()).actuadores.ventilador).toMatchObject({ instalado: true, salida: { pin: 13 } });
    // Con el suyo ocupado, 422 en el campo que repite.
    const e = await rechazo(cliente.cambiarComposicion({ salidas: { ventilador: { pin: 27 } } }, CLAVE));
    expect(e).toMatchObject({ codigo: "composicion_invalida", estadoHttp: 422 });
    expect(e.detalles[0].motivo).toMatch(/el GPIO 27 ya lo usa/);
  });

  it("una de siempre sin instalar pierde su pulso, y no sale en los pines reservados", async () => {
    const cliente = await arrancar();
    await cliente.cambiarComposicion({ salidas: { atomizador_a: { pin_pulso: 13 } } }, CLAVE);
    expect((await cliente.placa()).pines_reservados).toContainEqual({ pin: 13, uso: "boton_atomizador_a" });
    const nueva = await cliente.cambiarComposicion({ salidas: { atomizador_a: { instalada: false } } }, CLAVE);
    expect(nueva.salidas.atomizador_a.pin_pulso).toBeNull();
    const ficha = await cliente.placa();
    expect(ficha.pines_reservados.map((p) => p.pin)).not.toContain(13);
    expect(ficha.pines?.libres_salida).toEqual(expect.arrayContaining([13, 25]));
  });

  it("lo no instalado no se enciende: ni prueba ni modo manual (409 no_instalado), y el lazo no lo toca", async () => {
    const cliente = await arrancar({ sinAtomizadores: true, sinVentilador: true });
    for (const actuador of ["atomizador_a", "atomizador_b", "ventilador"]) {
      const e = await rechazo(cliente.probarSalida({ actuador, duracion_s: 2 }, CLAVE));
      expect(e, actuador).toMatchObject({ codigo: "no_instalado", estadoHttp: 409 });
    }
    for (const id of ["atomizador_a", "atomizador_b", "ventilador"] as const) {
      const e = await rechazo(cliente.cambiarManual({ [id]: "encendido" }, CLAVE));
      expect(e, id).toMatchObject({ codigo: "no_instalado", estadoHttp: 409 });
    }
    // No ha cambiado nada, y apagar o dejar en automático lo que no está sí se admite.
    expect(await cliente.manual()).toEqual({ atomizador_a: "auto", atomizador_b: "auto", ventilador: "auto", calentador: "auto" });
    await cliente.cambiarManual({ ventilador: "apagado" }, CLAVE);
    // El calentador, que sí está, se sigue pudiendo probar.
    expect(await cliente.probarSalida({ actuador: "calentador", duracion_s: 2 }, CLAVE)).toMatchObject({ activa: true });

    const e = sim!.estacion;
    e.humedad_pct = 40;
    e.co2_ppm = 3000;
    for (let i = 0; i < 400; i++) {
      e.paso(1);
      const a = e.estado().actuadores;
      for (const id of ["atomizador_a", "atomizador_b", "ventilador"] as const) {
        expect(a[id], `${id} en el segundo ${i}`).toMatchObject({ encendido: false, motivo: "no_instalado" });
      }
    }
    expect(e.estado().fallos).toEqual([]);
  });

  it("sin ningún atomizador instalado no hay ráfagas ni autoajuste, y con uno añadido vuelven", async () => {
    await arrancar({ sinAtomizadores: true });
    const e = sim!.estacion;
    expect(e.ajustes.atomizadores_autoajuste).toBe(true);
    e.humedad_pct = 40;
    for (let i = 0; i < 300; i++) {
      e.humedad_pct = 40;
      e.paso(1);
    }
    const estado = e.estado();
    expect(estado.actuadores.atomizador_a.motivo).toBe("no_instalado");
    expect(estado.actuadores.atomizador_b.motivo).toBe("no_instalado");
    expect(estado.autoajuste).toMatchObject({ aprendida: false, ciclos: 0, rafaga_s: 0 });
    // Nada lleva `sin_efecto`: lo que no está no cuenta como fallo.
    expect(estado.fallos).toEqual([]);

    await sim!.parar();
    await arrancar({ sinAtomizadores: true, salidasExtra: [{ id: "atomizador_c", funcion: "humedad", pin: 13 }] });
    const conUno = sim!.estacion;
    let nebulizo = false;
    for (let i = 0; i < 120 && !nebulizo; i++) {
      conUno.humedad_pct = 40;
      conUno.paso(1);
      nebulizo = conUno.estado().actuadores.atomizador_c.encendido;
    }
    expect(nebulizo).toBe(true);
    expect(conUno.estado().actuadores.atomizador_a).toMatchObject({ encendido: false, motivo: "no_instalado" });
    expect(conUno.estado().autoajuste?.rafaga_s).toBeGreaterThan(0);
  });

  it("sin SCD40 no hay fallo ni lazo de CO₂, y la renovación periódica sigue", async () => {
    await arrancar({ sinScd40: true });
    const e = sim!.estacion;
    const { periodo_s, duracion_s } = e.consignas.renovacion;
    e.co2_ppm = 5000;
    const motivosEncendido = new Set<string>();
    const motivosApagado = new Set<string>();
    let renovaciones = 0;
    let antes = false;
    for (let i = 0; i < periodo_s * 2 + duracion_s; i++) {
      e.co2_ppm = 5000;
      e.paso(1);
      const v = e.estado().actuadores.ventilador;
      (v.encendido ? motivosEncendido : motivosApagado).add(v.motivo);
      if (v.encendido && !antes) renovaciones++;
      antes = v.encendido;
    }
    // Con 5000 ppm un SCD40 instalado tendría el ventilador en `co2_alto` todo el rato.
    expect([...motivosEncendido]).toEqual(["renovacion"]);
    // En reposo, `en_consigna`: no falla ningún sensor.
    expect([...motivosApagado]).toEqual(["en_consigna"]);
    expect(renovaciones).toBeGreaterThanOrEqual(2);
    const estado = e.estado();
    expect(estado.fallos).toEqual([]);
    expect(estado.sensores.scd40).toMatchObject({ instalado: false, ok: false, co2_ppm: null });
    expect(estado.control.co2_ppm).toBeNull();
    // El SHT45 sigue regulando la humedad y la temperatura.
    expect(estado.control.humedad_pct).toBeTypeOf("number");
  });

  it("con SCD40 el mismo CO₂ sí enciende el ventilador por `co2_alto` (el contraste)", async () => {
    await arrancar();
    const e = sim!.estacion;
    const { duracion_s } = e.consignas.renovacion;
    for (let i = 0; i < duracion_s + 30; i++) {
      e.co2_ppm = 5000;
      e.paso(1);
    }
    expect(e.estado().actuadores.ventilador).toMatchObject({ encendido: true, motivo: "co2_alto" });
  });

  it("sin SCD40 ni el fallo del arranque ni el del bus llevan su entrada, y calibrar responde 409 no_instalado", async () => {
    const cliente = await arrancar({ sinScd40: true, fallos: ["scd40"] });
    sim!.estacion.paso(400);
    expect((await cliente.estado()).fallos).toEqual([]);
    expect(await rechazo(cliente.calibrarCo2(420))).toMatchObject({ codigo: "no_instalado", estadoHttp: 409 });
    // La referencia se valida antes, como en el firmware.
    expect(await rechazo(cliente.calibrarCo2(50))).toMatchObject({ codigo: "calibracion_invalida", estadoHttp: 422 });

    sim!.estacion.fallarBus("bus_sda_bajo");
    const fallos = (await cliente.estado()).fallos.map((f) => f.sensor);
    expect(fallos).toContain("sht45");
    expect(fallos).not.toContain("scd40");
  });

  it("el calentador es el mismo dato en la composición y en los ajustes", async () => {
    const cliente = await arrancar();
    // Quitarlo en la composición lo quita de los ajustes.
    const sinEl = await cliente.cambiarComposicion({ salidas: { calentador: { instalada: false } } }, CLAVE);
    expect(sinEl.salidas.calentador.instalada).toBe(false);
    expect((await cliente.ajustes()).calentador_instalado).toBe(false);
    expect((await cliente.estado()).actuadores.calentador).toMatchObject({ instalado: false, motivo: "no_instalado" });
    expect((await cliente.placa()).pines?.libres_salida).toContain(33);
    expect(await rechazo(cliente.cambiarManual({ calentador: "encendido" }, CLAVE))).toMatchObject({ codigo: "no_instalado" });

    // Ponerlo en los ajustes cuando no estaba al arrancar reinicia la placa y lo pone en la composición.
    sim!.estacion.paso(20);
    expect((await cliente.cambiarAjustes({ calentador_instalado: true })).calentador_instalado).toBe(true);
    expect(sim!.estacion.uptime_s).toBe(0);
    expect((await cliente.composicion()).salidas.calentador.instalada).toBe(true);
    expect((await cliente.estado()).actuadores.calentador).toMatchObject({ instalado: true, salida: { pin: 33 } });

    // Quitarlo en los ajustes se aplica sin reiniciar y también se ve en la composición; y
    // volver a ponerlo, con el pin configurado desde el arranque, tampoco reinicia.
    sim!.estacion.paso(20);
    await cliente.cambiarAjustes({ calentador_instalado: false });
    expect(sim!.estacion.uptime_s).toBe(20);
    expect((await cliente.composicion()).salidas.calentador.instalada).toBe(false);
    expect((await cliente.estado()).actuadores.calentador.instalado).toBe(false);
    await cliente.cambiarAjustes({ calentador_instalado: true });
    expect(sim!.estacion.uptime_s).toBe(20);
    expect((await cliente.estado()).actuadores.calentador.instalado).toBe(true);
  });

  it("reinstalar el calentador en los ajustes con su pin ocupado: 422 en calentador_instalado", async () => {
    const cliente = await arrancar({ conCalentador: false });
    expect((await cliente.composicion()).salidas.calentador).toMatchObject({ instalada: false, pin: 33 });
    const nueva = await cliente.cambiarComposicion({ salidas: { manta: { funcion: "calor", pin: 33 } } }, CLAVE);
    // El guardado del calentador se aparta: un firmware anterior no vería dos salidas en el 33.
    expect(nueva.salidas.calentador).toMatchObject({ instalada: false, pin: 13 });
    expect(piezasDeLaCaja(await cliente.estado()).calentador).toBe(true);

    // Sigue pudiéndose poner: su pin guardado ya es otro.
    await cliente.cambiarAjustes({ calentador_instalado: true });
    expect((await cliente.estado()).actuadores.calentador).toMatchObject({ instalado: true, salida: { pin: 13 } });

    // Solo choca si no quedó ningún GPIO libre donde apartarlo (o lo dejó así otro firmware):
    // el guardado del calentador coincide con el de una salida en uso.
    await cliente.cambiarAjustes({ calentador_instalado: false });
    sim!.estacion.modelo.salidas[3].pin = 33;
    expect((await cliente.composicion()).salidas.calentador).toMatchObject({ instalada: false, pin: 33 });
    sim!.estacion.paso(20);
    const e = await rechazo(cliente.cambiarAjustes({ calentador_instalado: true, altitud_m: 900 }));
    expect(e).toMatchObject({ codigo: "ajuste_invalido", estadoHttp: 422 });
    expect(e.detalles).toEqual([
      {
        campo: "calentador_instalado",
        motivo: "el GPIO 33 del calentador ya lo usa otra cosa: instálalo con otro pin en /api/composicion (salidas.calentador)",
      },
    ]);
    // Todo o nada, y sin reiniciar.
    expect(await cliente.ajustes()).toMatchObject({ calentador_instalado: false, altitud_m: 0 });
    expect(sim!.estacion.uptime_s).toBe(20);
    // Se instala entonces con otro pin en la composición.
    const conOtro = await cliente.cambiarComposicion({ salidas: { calentador: { instalada: true, pin: 14 } } }, CLAVE);
    expect(conOtro.salidas.calentador).toMatchObject({ instalada: true, pin: 14 });
    expect((await cliente.ajustes()).calentador_instalado).toBe(true);
  });

  it("guarda `ausentes` en su archivo y lo recupera al reiniciar; un firmware anterior lo ignora", () => {
    const dir = mkdtempSync(join(tmpdir(), "setops-ausentes-"));
    try {
      const archivoComposicion = join(dir, "c.json");
      const archivoAjustes = join(dir, "a.json");
      const e = new EstacionSimulada({ nombre: "caja1", archivoComposicion, archivoAjustes, sinAtomizadores: true, sinScd40: true });
      expect(JSON.parse(readFileSync(archivoComposicion, "utf8")).ausentes).toEqual(["atomizador_a", "atomizador_b", "scd40"]);
      expect(piezasDeLaCaja(e.estado())).toMatchObject({ atomizadores: false, co2: false });

      // Al volver a arrancar manda lo guardado, no las opciones.
      const otra = new EstacionSimulada({ nombre: "caja1", archivoComposicion, archivoAjustes });
      expect(piezasDeLaCaja(otra.estado())).toEqual({ atomizadores: false, ventilador: true, calentador: true, co2: false, ph: false, ec: false });

      // Un firmware anterior da los atomizadores y el SCD40 por instalados.
      const anterior = new EstacionSimulada({ nombre: "caja1", archivoComposicion, archivoAjustes, sinPiezasAusentes: true });
      expect(piezasDeLaCaja(anterior.estado())).toEqual(PIEZAS_COMPLETAS);
      expect(anterior.estado().fallos).toEqual([]);

      // Un calentador activado en los ajustes con su pin dado a otra salida: composición inválida.
      const guardada = JSON.parse(readFileSync(archivoComposicion, "utf8"));
      guardada.extras = [{ id: "manta", funcion: "calor", conmutador: "rele", activo_bajo: false, pin: 33, pulso: -1, instalada: true }];
      writeFileSync(archivoComposicion, JSON.stringify(guardada));
      writeFileSync(archivoAjustes, JSON.stringify({ ...e.ajustesJson(), calentador_instalado: false }));
      expect(new EstacionSimulada({ nombre: "caja1", archivoComposicion, archivoAjustes }).estado().fallos).toEqual([]);
      writeFileSync(archivoAjustes, JSON.stringify({ ...e.ajustesJson(), calentador_instalado: true }));
      expect(new EstacionSimulada({ nombre: "caja1", archivoComposicion, archivoAjustes }).estado().fallos).toContainEqual(
        expect.objectContaining({ sensor: "composicion", codigo: "invalida" }),
      );
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe("la web contra el simulador: subsección «Placa y composición» y «Ajustes de la instalación»", () => {
  let sim: SimuladorEnMarcha;
  let db: DatabaseSync;
  let estacion: Estacion;
  const arrancar = async (opciones: Partial<OpcionesSimulador> = {}) => {
    sim = await arrancarSimulador({ nombre: "caja1", host: "127.0.0.1", reloj: false, aleatorio: () => 0.5, claveOta: CLAVE, ...opciones });
    estacion = guardarEstacion(sim.estacion.info(), `127.0.0.1:${sim.puerto}`, "manual", db).estacion;
  };
  beforeEach(async () => {
    db = abrirBaseDeDatos(":memory:");
    compartida.db = db;
    await arrancar();
  });
  afterEach(async () => {
    await sim.parar();
    db.close();
    compartida.db = null;
  });

  const accion = async (campos: Record<string, string>) => {
    const datos = new FormData();
    datos.set("estacion_id", String(estacion.id));
    for (const [k, v] of Object.entries(campos)) datos.set(k, v);
    return (await import("@/app/estaciones/[id]/acciones")).cambiarComposicion(null, datos);
  };
  const pagina = async (nombre: "composicion" | "configuracion") => {
    const { PanelEstacion } = await import("@/app/estaciones/[id]/panel");
    return renderToStaticMarkup(
      await PanelEstacion({ params: Promise.resolve({ id: String(estacion.id) }), searchParams: Promise.resolve({}), pagina: nombre }),
    );
  };

  it("desmarcar el ventilador y el SCD40 pide confirmar y la contraseña, reinicia y queda en el historial", async () => {
    const campos = {
      hay_instalada_atomizador_a: "1",
      instalada_atomizador_a: "on",
      hay_instalada_atomizador_b: "1",
      instalada_atomizador_b: "on",
      hay_instalada_ventilador: "1",
      hay_instalada_calentador: "1",
      instalada_calentador: "on",
      hay_scd40: "1",
    };
    const sinConfirmar = await accion(campos);
    expect(sinConfirmar.ok).toBe(false);
    expect(sinConfirmar.mensaje).toMatch(/marca la casilla/);
    const sinClave = await accion({ ...campos, confirmar: "on" });
    expect(sinClave.ok).toBe(false);
    expect(sinClave.mensaje).toMatch(/contraseña de actualización/);
    expect(sim.estacion.estado().actuadores.ventilador.instalado).toBe(true);

    const r = await accion({ ...campos, confirmar: "on", clave: CLAVE });
    expect(r).toMatchObject({ ok: true, reinicio: true });
    expect(r.mensaje).toContain("Ventilador: instalada sí → no");
    expect(r.mensaje).toContain("SCD40: la caja ya no lo lleva");
    expect(r.mensaje).toMatch(/se reinicia/);
    // Lo que la caja ya no lleva no se ofrece para probar.
    expect(r.cambiadas).toEqual([]);
    expect(piezasDeLaCaja(sim.estacion.estado())).toEqual({ atomizadores: true, ventilador: false, calentador: true, co2: false, ph: false, ec: false });
    expect(listarCambios(estacion.id, 50, db).map((c) => c.elemento).sort()).toEqual(["scd40", "ventilador"]);

    // Y otra salida puede tomar el GPIO 27, que ha quedado libre.
    const extractor = await accion({ nueva_id: "extractor", nueva_funcion: "extraccion", nueva_pin: "27", confirmar: "on", clave: CLAVE });
    expect(extractor).toMatchObject({ ok: true });
    expect(extractor.cambiadas).toEqual(["extractor"]);
    expect(sim.estacion.estado().actuadores.extractor.salida?.pin).toBe(27);
  });

  it("el calentador se quita en «Placa y composición» y los ajustes lo reflejan", async () => {
    const r = await accion({ hay_instalada_calentador: "1", confirmar: "on", clave: CLAVE });
    expect(r).toMatchObject({ ok: true, reinicio: true });
    expect(r.mensaje).toContain("Calentador: instalada sí → no");
    expect(sim.estacion.ajustes.calentador_instalado).toBe(false);
    expect(piezasDeLaCaja(sim.estacion.estado()).calentador).toBe(false);
  });

  it("la subsección enseña una casilla por salida de siempre y la del SCD40; lo que no está, sin sus campos", async () => {
    await sim.parar();
    await arrancar({ sinVentilador: true });
    const html = await pagina("composicion");
    for (const id of ["atomizador_a", "atomizador_b", "ventilador", "calentador"]) {
      expect(html, id).toContain(`name="hay_instalada_${id}"`);
      expect(html, id).toContain(`id="composicion-instalada-${id}"`);
    }
    expect(html).toMatch(/<input[^>]*id="composicion-instalada-atomizador_a"[^>]*checked=""/);
    expect(html).not.toMatch(/<input[^>]*id="composicion-instalada-ventilador"[^>]*checked=""/);
    expect(html).toContain('data-salida-ausente="ventilador"');
    expect(html).toContain("La caja no lleva ventilador");
    // Sus campos no se enseñan ni se envían: lo guardado se queda como está.
    expect(html).not.toContain('name="pin_ventilador"');
    expect(html).not.toContain('name="conmutador_ventilador"');
    expect(html).toContain('name="pin_atomizador_a"');
    // Su GPIO se ofrece a las demás.
    expect(html).toMatch(/<select[^>]*name="pin_atomizador_a"[^>]*>(?:(?!<\/select>)[\s\S])*<option value="27"/);
    expect(html).toContain("La caja lleva sensor de CO₂ (SCD40)");
    expect(html).toMatch(/<input[^>]*id="composicion-scd40"[^>]*checked=""/);
    expect(html).toContain('name="hay_scd40"');
  });

  it("los ajustes conservan la casilla del calentador y enlazan a la composición", async () => {
    const html = await pagina("configuracion");
    expect(html).toContain('id="ajuste-calentador"');
    expect(html).toContain("data-calentador-en-composicion");
    expect(html).toContain(`href="/estaciones/${estacion.id}/composicion"`);
  });

  it("con un firmware sin la capacidad, la interfaz es la de antes", async () => {
    await sim.parar();
    await arrancar({ sinPiezasAusentes: true, conCalentador: false });
    const composicion = await pagina("composicion");
    expect(composicion).toContain("data-composicion");
    expect(composicion).not.toContain("hay_instalada_");
    expect(composicion).not.toContain("composicion-scd40");
    expect(composicion).not.toContain("data-salida-ausente");
    // El calentador sin instalar sigue con sus campos y reservando su GPIO.
    expect(composicion).toContain('name="pin_calentador"');
    expect(composicion).not.toMatch(/<select[^>]*name="pin_atomizador_a"[^>]*>(?:(?!<\/select>)[\s\S])*<option value="33"/);
    expect(composicion).toMatch(/<select[^>]*name="pin_atomizador_a"[^>]*>(?:(?!<\/select>)[\s\S])*<option value="13"/);
    const ajustes = await pagina("configuracion");
    expect(ajustes).toContain('id="ajuste-calentador"');
    expect(ajustes).not.toContain("data-calentador-en-composicion");

    // Y la acción no manda lo que ese firmware rechazaría, aunque lleguen las marcas.
    const r = await accion({ hay_instalada_ventilador: "1", hay_scd40: "1" });
    expect(r).toMatchObject({ ok: true });
    expect(r.reinicio).toBeUndefined();
    expect(sim.estacion.estado().actuadores.ventilador.instalado).toBe(true);
  });
});

// Para el tipo: el estado completo de una estación vale como argumento de `piezasDeLaCaja`.
const _tipos = (estado: EstadoEstacion) => piezasDeLaCaja(estado);
void _tipos;
