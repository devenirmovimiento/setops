// No ventilar por un máximo cuando el aire de fuera no lo bajaría (docs/api.md, capacidad
// `aire_exterior`, firmware 0.49.0): lo que lee el cliente, el simulador (que decide como el
// firmware), lo que se explica con las cifras y lo que se ve en «Ahora».

import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { MedidaClima2 } from "@/app/componentes/tarjeta-estado";
import { comprobarEstado, type ErrorEstacion } from "@/lib/api-estacion/cliente";
import { SECADO_DE_FABRICA } from "@/lib/api-estacion/secado";
import { CAPACIDADES, MOTIVO_EXTERIOR_NO_AYUDA, type EstadoEstacion } from "@/lib/api-estacion/tipos";
import { contextoDe, explicarActuador, motivoBreve } from "@/lib/explicacion";
import { humedadAbsoluta_g_m3 } from "@/lib/psicrometria";
import { AireExterior } from "../simulador/aire-exterior";
import { ESCENARIOS } from "../simulador/escenarios";
import { EstacionSimulada, type OpcionesSimulador } from "../simulador/estacion-simulada";
import { repartirTemperatura } from "../simulador/frio";
import { repartirHumedad } from "../simulador/secado";

const FUERA = { modelo: "bme280", sitio: "exterior" } as const;
const MAXIMA_PCT = 92;
const MAXIMA_C = 26;

/** Una caja con el segundo sensor fuera y los dos máximos; sin renovación, para que solo ventile por ellos. */
function caja(opciones: Partial<OpcionesSimulador> = {}): EstacionSimulada {
  const e = new EstacionSimulada({ nombre: "caja1", aleatorio: () => 0.5, clima2: FUERA, ...opciones });
  e.consignas.humedad.maxima_pct = MAXIMA_PCT;
  e.consignas.temperatura.maxima_c = MAXIMA_C;
  e.consignas.renovacion.regular = false;
  aire(e, 85, 22, 5);
  return e;
}
/** Pasa `segundos` con la caja clavada en ese aire. Devuelve los que ha estado encendido el ventilador. */
function aire(e: EstacionSimulada, humedad: number, temperatura: number, segundos: number, co2 = 500): number {
  let ventilando = 0;
  for (let s = 0; s < segundos; s++) {
    e.humedad_pct = humedad;
    e.temperatura_c = temperatura;
    e.co2_ppm = co2;
    e.paso(1);
    ventilando += e.actuadores.ventilador.encendido ? 1 : 0;
  }
  return ventilando;
}
const estadoDe = (e: EstacionSimulada) => comprobarEstado(structuredClone(e.estado()));
const ventilador = (e: EstacionSimulada) => estadoDe(e).actuadores.ventilador;
const capacidades = (e: EstacionSimulada) => (e.info() as { capacidades: string[] }).capacidades;
const fallos = (e: EstacionSimulada) => estadoDe(e).fallos.map((f) => `${f.sensor}:${f.codigo}`);

// Dentro, 22 °C y 96 %: 18,6 g/m³. Fuera, 30 °C y 65 %: 19,7 g/m³, más agua aunque su humedad
// relativa sea 30 puntos menor.
const MAS_HUMEDO = { temperatura_c: 30, humedad_pct: 65 };
const MAS_SECO = { temperatura_c: 18, humedad_pct: 50 };

describe("la comparación, como en el firmware", () => {
  it("compara gramos de agua por metro cúbico, con margen e histéresis", () => {
    expect(humedadAbsoluta_g_m3(30, 65)!).toBeGreaterThan(humedadAbsoluta_g_m3(22, 96)!);
    const a = new AireExterior();
    expect(a.json()).toEqual({ ok: false, humedad_absoluta_g_m3: null, interior_humedad_absoluta_g_m3: null, ventilar_seca: null, ventilar_enfria: null });
    a.comparar({ temperatura_c: 22, humedad_pct: 96 }, MAS_HUMEDO);
    expect(a.json()).toEqual({ ok: true, humedad_absoluta_g_m3: 19.7, interior_humedad_absoluta_g_m3: 18.6, ventilar_seca: false, ventilar_enfria: false });
    // 22 °C y 80 % son 15,5 g/m³: con 78 % fuera (15,1) no llega al margen de 0,5.
    const b = new AireExterior();
    const dentro = { temperatura_c: 22, humedad_pct: 80 };
    b.comparar(dentro, { temperatura_c: 22, humedad_pct: 77 });
    expect(b.noSeca).toBe(false);
    b.comparar(dentro, { temperatura_c: 22, humedad_pct: 78 });
    expect(b.noSeca).toBe(true);
    // Para volver hace falta un gramo menos.
    b.comparar(dentro, { temperatura_c: 22, humedad_pct: 76 });
    expect(b.noSeca).toBe(true);
    b.comparar(dentro, { temperatura_c: 22, humedad_pct: 74 });
    expect(b.noSeca).toBe(false);
    // La temperatura, igual: medio grado de margen y medio de histéresis.
    b.comparar({ temperatura_c: 28, humedad_pct: 50 }, { temperatura_c: 27.6, humedad_pct: 50 });
    expect(b.noEnfria).toBe(true);
    b.comparar({ temperatura_c: 28, humedad_pct: 50 }, { temperatura_c: 27.4, humedad_pct: 50 });
    expect(b.noEnfria).toBe(true);
    b.comparar({ temperatura_c: 28, humedad_pct: 50 }, { temperatura_c: 27, humedad_pct: 50 });
    expect(b.noEnfria).toBe(false);
    // Sin lectura de un lado se olvida todo: como si no hubiera sensor.
    b.comparar(dentro, MAS_HUMEDO);
    b.comparar(null, MAS_HUMEDO);
    expect([b.noSeca, b.noEnfria, b.json().ok]).toEqual([false, false, false]);
  });

  it("con ventilar primero, si fuera no ayuda se seca o se enfría directamente", () => {
    const base = { alta: true, hayExtraccion: true, noBasta: false, puede: true };
    expect(repartirHumedad({ ...base, orden: "ventilar_primero" })).toEqual({ ventila: true, seca: false });
    expect(repartirHumedad({ ...base, orden: "ventilar_primero", fueraNoAyuda: true })).toEqual({ ventila: false, seca: true });
    expect(repartirHumedad({ ...base, orden: "ventilar_primero", fueraNoAyuda: true, alta: false })).toEqual({ ventila: true, seca: false });
    expect(repartirHumedad({ ...base, orden: "a_la_vez", fueraNoAyuda: true })).toEqual({ ventila: true, seca: true });
    expect(repartirTemperatura({ ...base, orden: "ventilar_primero", fueraNoAyuda: true })).toEqual({ ventila: false, enfria: true });
  });
});

describe("la caja simulada", () => {
  it("con fuera más húmedo en términos absolutos no ventila por la humedad, aunque su humedad relativa sea menor", () => {
    const e = caja({ exterior: MAS_HUMEDO });
    expect(capacidades(e)).toContain(CAPACIDADES.aire_exterior);
    expect(aire(e, 96, 22, 3 * 3600)).toBe(0);
    expect(ventilador(e).motivo).toBe(MOTIVO_EXTERIOR_NO_AYUDA);
    expect(estadoDe(e).aire_exterior).toMatchObject({ ok: true, humedad_absoluta_g_m3: 19.7, ventilar_seca: false, ventilar_enfria: false });
    expect(estadoDe(e).aire_exterior?.interior_humedad_absoluta_g_m3).toBeCloseTo(18.65, 1);
    // Ni lo cuenta como ciclos sin efecto.
    expect(fallos(e)).toEqual([]);
    // Con el aire de fuera más seco, ventila como siempre.
    e.exterior = MAS_SECO;
    expect(aire(e, 95, 22, 60)).toBeGreaterThan(50);
    expect(ventilador(e).motivo).toBe("humedad_alta");
    expect(estadoDe(e).aire_exterior?.ventilar_seca).toBe(true);
  });

  it("con fuera más caliente no ventila por la temperatura", () => {
    const e = caja({ exterior: { temperatura_c: 31, humedad_pct: 30 } });
    expect(aire(e, 85, 28, 3600)).toBe(0);
    expect(ventilador(e).motivo).toBe(MOTIVO_EXTERIOR_NO_AYUDA);
    expect(estadoDe(e).aire_exterior).toMatchObject({ ventilar_seca: true, ventilar_enfria: false });
    e.exterior = { temperatura_c: 20, humedad_pct: 30 };
    aire(e, 85, 28, 5);
    expect(ventilador(e)).toMatchObject({ encendido: true, motivo: "temperatura_alta" });
  });

  it("el CO₂ alto y la renovación ventilan igual", () => {
    const e = caja({ exterior: { temperatura_c: 33, humedad_pct: 80 } });
    aire(e, 95, 28, 30);
    expect(ventilador(e).motivo).toBe(MOTIVO_EXTERIOR_NO_AYUDA);
    aire(e, 95, 28, 5, e.consignas.co2.maximo_ppm + 200);
    expect(ventilador(e)).toMatchObject({ encendido: true, motivo: "co2_alto" });
    aire(e, 95, 28, 5);
    expect(ventilador(e).motivo).toBe(MOTIVO_EXTERIOR_NO_AYUDA);
    // La renovación periódica: los mismos segundos que una caja igual sin sensor exterior y sin máximos.
    const con = caja({ exterior: { temperatura_c: 33, humedad_pct: 80 } });
    const sin = new EstacionSimulada({ nombre: "caja2", aleatorio: () => 0.5 });
    for (const x of [con, sin]) x.consignas.renovacion = { ...x.consignas.renovacion, regular: true };
    aire(sin, 85, 22, 5);
    const periodo = con.consignas.renovacion.periodo_s;
    expect(aire(con, 95, 28, 3 * periodo)).toBe(aire(sin, 95, 28, 3 * periodo));
    expect(aire(con, 95, 28, periodo)).toBeGreaterThan(0);
    expect(fallos(con)).toEqual([]);
  });

  it("con el sensor exterior caído, o dentro de la caja, ventila a ciegas como antes", () => {
    const e = caja({ exterior: MAS_HUMEDO });
    aire(e, 95, 22, 30);
    expect(ventilador(e).motivo).toBe(MOTIVO_EXTERIOR_NO_AYUDA);
    e.soltarClima2(true);
    aire(e, 95, 22, 5);
    expect(ventilador(e)).toMatchObject({ encendido: true, motivo: "humedad_alta" });
    expect(estadoDe(e).aire_exterior).toEqual({ ok: false, humedad_absoluta_g_m3: null, interior_humedad_absoluta_g_m3: null, ventilar_seca: null, ventilar_enfria: null });
    // Y, como siempre, a los tres ciclos sin que baje deja de insistir y lo dice.
    aire(e, 95, 22, 2 * 3600);
    expect(fallos(e)).toContain("humedad_maxima:sin_efecto");

    // Segundo a segundo, lo mismo que una caja sin segundo sensor.
    const caida = caja({ exterior: MAS_HUMEDO });
    caida.soltarClima2(true);
    const sin = caja({ exterior: MAS_HUMEDO, clima2: undefined });
    const dentro = caja({ exterior: MAS_HUMEDO, clima2: { modelo: "bme280", sitio: "caja" } });
    expect(estadoDe(dentro).aire_exterior).toBeUndefined();
    for (let s = 0; s < 2 * 3600; s++) {
      const humedad = s < 4000 ? 95 : 85;
      const temperatura = s > 5000 ? 28 : 22;
      const [a, b, c] = [caida, sin, dentro].map((x) => {
        aire(x, humedad, temperatura, 1);
        const v = x.actuadores.ventilador;
        return `${v.encendido}:${v.motivo}`;
      });
      expect([a, c], `segundo ${s}`).toEqual([b, b]);
    }
  });

  it("un firmware anterior no lo tiene: ventila a ciegas y no trae el grupo", () => {
    for (const opciones of [{ sinAireExterior: true }, { sinClima2: true }]) {
      const e = caja({ exterior: MAS_HUMEDO, ...opciones });
      expect(capacidades(e)).not.toContain(CAPACIDADES.aire_exterior);
      aire(e, 95, 22, 5);
      expect(ventilador(e)).toMatchObject({ encendido: true, motivo: "humedad_alta" });
      expect(estadoDe(e).aire_exterior).toBeUndefined();
    }
  });

  it("con deshumidificador y «ventilar primero» pasa directamente a secar, con el reposo de su compresor", () => {
    const ID = "deshumidificador";
    const e = caja({ exterior: MAS_HUMEDO, salidasExtra: [{ id: ID, funcion: "secado", pin: 16 }] });
    e.funciones.secado = { ...SECADO_DE_FABRICA };
    expect(e.funciones.secado.orden).toBe("ventilar_primero");
    let secando = 0;
    let ventilando = 0;
    let primero = -1;
    for (let s = 0; s < 600; s++) {
      ventilando += aire(e, 95, 22, 1);
      const seca = estadoDe(e).actuadores[ID].encendido;
      if (seca && primero < 0) primero = s;
      secando += seca ? 1 : 0;
    }
    expect(ventilando).toBe(0);
    expect(secando).toBeGreaterThan(300);
    // Los 3 min parado desde el arranque, también entrando sin ventilar antes.
    expect(primero).toBeGreaterThanOrEqual(170);
    expect(estadoDe(e).actuadores[ID].motivo).toBe("humedad_alta");
  });

  it("el escenario del aire de fuera que cambia enseña las dos caras", () => {
    expect(Object.keys(ESCENARIOS)).toContain("exterior-variable");
    const e = new EstacionSimulada({ nombre: "caja1", aleatorio: () => 0.5, escenario: "exterior-variable" });
    expect(estadoDe(e).sensores.clima_2).toMatchObject({ sitio: "exterior" });
    expect(e.consignas.temperatura.maxima_c).toBe(26);
    const motivos = new Set<string>();
    const fuera = new Set<number>();
    for (let s = 0; s < 3 * 2400; s++) {
      e.paso(1);
      motivos.add(e.actuadores.ventilador.motivo);
      fuera.add(e.ambienteAhora().temperatura_c);
    }
    expect([...fuera].sort()).toEqual([18, 31]);
    expect(motivos).toContain(MOTIVO_EXTERIOR_NO_AYUDA);
    expect([...motivos].some((m) => m === "temperatura_alta" || m === "humedad_alta")).toBe(true);
    // Con un principal BME280, el de fuera es un SHT31: no pueden compartir dirección.
    const otra = new EstacionSimulada({ nombre: "caja2", aleatorio: () => 0.5, escenario: "exterior-variable", sensorClima: "bme280" });
    expect(estadoDe(otra).sensores.clima_2).toMatchObject({ modelo: "sht31", sitio: "exterior" });
  });
});

describe("el cliente de la estación", () => {
  const base = () => structuredClone(caja({ exterior: MAS_HUMEDO }).estado()) as unknown as Record<string, unknown>;

  it("lee el grupo, admite que falte y rechaza el que no es lo que dice el contrato", () => {
    const con = base();
    expect(comprobarEstado(con).aire_exterior?.ok).toBe(true);
    const sin = base();
    delete sin.aire_exterior;
    expect(comprobarEstado(sin).aire_exterior).toBeUndefined();
    const nulos = base();
    nulos.aire_exterior = { ok: false, humedad_absoluta_g_m3: null, interior_humedad_absoluta_g_m3: null, ventilar_seca: null, ventilar_enfria: null };
    expect(comprobarEstado(nulos).aire_exterior).toEqual(nulos.aire_exterior);
    for (const mal of [{ ok: "si" }, { ok: true, humedad_absoluta_g_m3: "14", interior_humedad_absoluta_g_m3: 12, ventilar_seca: false, ventilar_enfria: true }, { ok: true, humedad_absoluta_g_m3: 14, interior_humedad_absoluta_g_m3: 12, ventilar_seca: "no", ventilar_enfria: true }]) {
      const roto = base();
      roto.aire_exterior = mal;
      let error: ErrorEstacion | null = null;
      try {
        comprobarEstado(roto);
      } catch (e) {
        error = e as ErrorEstacion;
      }
      expect(error?.message, JSON.stringify(mal)).toContain("aire_exterior");
    }
  });
});

describe("lo que se explica y se ve", () => {
  const frase = (e: EstacionSimulada) => {
    const estado = estadoDe(e);
    return explicarActuador("ventilador", estado.actuadores.ventilador, contextoDe(estado, e.consignas, e.funciones as never));
  };

  it("el motivo, con las cifras que comparó la caja", () => {
    const e = caja({ exterior: MAS_HUMEDO });
    aire(e, 96, 22, 30);
    const humedad = frase(e);
    // La lectura del principal lleva algo de ruido: 18,6 o 18,7.
    expect(humedad.frase).toMatch(/fuera hay 19,7 g\/m³ de agua en el aire y dentro 18,[67]\./);
    expect(humedad.frase).toContain(`máximo de ${MAXIMA_PCT} %`);
    expect(humedad.frase).not.toContain("°C y dentro");
    // Nada la baja: es para mirarlo.
    expect(humedad.tono).toBe("alerta");
    expect(motivoBreve("ventilador", estadoDe(e).actuadores.ventilador)).toBe("el aire de fuera no ayuda");

    const calor = caja({ exterior: { temperatura_c: 31, humedad_pct: 30 } });
    aire(calor, 85, 28, 30);
    expect(frase(calor).frase).toContain("fuera hay 31 °C y dentro 28");
    expect(frase(calor).frase).not.toContain("g/m³");

    // Los dos a la vez.
    const dos = caja({ exterior: { temperatura_c: 33, humedad_pct: 80 } });
    aire(dos, 95, 28, 30);
    expect(frase(dos).frase).toMatch(/g\/m³.*; ni por la temperatura.*fuera hay 33 °C y dentro 28/);

    // Fuera algo más seco, pero no lo bastante: se dice.
    const casi = caja({ exterior: { temperatura_c: 22, humedad_pct: 94 } });
    aire(casi, 95, 22, 30);
    expect(frase(casi).frase).toContain("no lo bastante menos para secarla");
  });

  it("con un deshumidificador que la baja, no es una alerta", () => {
    const e = caja({ exterior: MAS_HUMEDO, salidasExtra: [{ id: "deshumidificador", funcion: "secado", pin: 16 }] });
    e.funciones.secado = { ...SECADO_DE_FABRICA, orden: "a_la_vez" };
    aire(e, 95, 22, 400);
    expect(estadoDe(e).actuadores.deshumidificador.encendido).toBe(true);
    expect(ventilador(e).motivo).toBe(MOTIVO_EXTERIOR_NO_AYUDA);
    expect(frase(e)).toMatchObject({ tono: "normal" });
    expect(frase(e).frase).toContain("se encarga el deshumidificador");
  });

  it("sin el grupo (o sin cifras) la frase no inventa nada", () => {
    const e = caja({ exterior: MAS_HUMEDO });
    aire(e, 95, 22, 30);
    const estado = estadoDe(e) as EstadoEstacion;
    delete estado.aire_exterior;
    const sinGrupo = explicarActuador("ventilador", estado.actuadores.ventilador, contextoDe(estado, e.consignas));
    expect(sinGrupo.frase).toBe("Sin ventilar por el máximo: el aire de fuera no lo bajaría");
  });

  it("«Ahora» enseña el agua que lleva el aire de fuera y si ventilar serviría", () => {
    const e = caja({ exterior: MAS_HUMEDO });
    aire(e, 96, 22, 30);
    const html = renderToStaticMarkup(createElement(MedidaClima2, { estado: estadoDe(e) }));
    expect(html).toContain("Humedad fuera de la caja");
    expect(html).toMatch(/19,7 g\/m³ de agua; dentro, 18,[67]: ventilar no secaría/);
    expect(html).toContain("ventilar no enfriaría la caja");
    e.exterior = MAS_SECO;
    aire(e, 96, 22, 5);
    const seco = renderToStaticMarkup(createElement(MedidaClima2, { estado: estadoDe(e) }));
    expect(seco).toMatch(/7,7 g\/m³ de agua; dentro, 18,[67]</);
    expect(seco).not.toContain("ventilar no");
    // Dentro de la caja sigue comparándose con el principal.
    const dentro = caja({ clima2: { modelo: "bme280", sitio: "caja" } });
    expect(renderToStaticMarkup(createElement(MedidaClima2, { estado: estadoDe(dentro) }))).toContain("que el principal");
  });
});
