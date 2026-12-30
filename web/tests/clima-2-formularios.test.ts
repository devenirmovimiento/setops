// El segundo sensor de clima en la interfaz de «Placa y composición»: declararlo en el formulario
// de la composición («Modelo de los sensores») y su corrección de calibración propia. Lo de la
// placa simulada y el cliente está en tests/clima-2.test.ts. Una caja sin la capacidad `clima_2`,
// o que no lleva el segundo sensor, se ve como antes.

import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { DatabaseSync } from "node:sqlite";
import { createElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { FormularioComposicion } from "@/app/componentes/formulario-composicion";
import { FormularioCorreccion2 } from "@/app/placas/correccion";
import { AJUSTES_DE_FABRICA, sinCorreccionClima2 } from "@/lib/api-estacion/ajustes";
import { validarFormularioCorreccion2, valoresCorreccion2Desde } from "@/lib/ajustes-formulario";
import { ClienteEstacion } from "@/lib/api-estacion/cliente";
import { cambioDeModelo, modeloDeEstacion } from "@/lib/api-estacion/composicion";
import { MOTIVO_CLIMA_2_SHT31 } from "@/lib/api-estacion/modelos-sensor";
import { CAPACIDADES, type Ajustes, type ComposicionEstacion, type EstadoEstacion } from "@/lib/api-estacion/tipos";
import { describirDiferencia, diferencias, fotoDe } from "@/lib/composicion";
import { alcanceDe, erroresDeValores, leerFormularioCompleto, modeloDeValores, textoDetalle, valoresCompletosDesde } from "@/lib/composicion-formulario";
import { datosCorreccion } from "@/lib/correccion-sht45";
import { abrirBaseDeDatos } from "@/lib/db";
import { guardarEstacion, type Estacion } from "@/lib/estaciones";
import { listarEventos } from "@/lib/eventos";
import { Recolector } from "@/lib/recolector";
import { EstacionSimulada, arrancarSimulador, type OpcionesSimulador, type SimuladorEnMarcha } from "../simulador/estacion-simulada";

const compartida = vi.hoisted(() => ({ db: null as DatabaseSync | null }));
vi.mock("@/lib/db", async (original) => ({
  ...(await original<typeof import("@/lib/db")>()),
  db: () => compartida.db!,
}));
vi.mock("next/headers", () => ({ cookies: async () => ({ get: () => undefined }) }));
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));
vi.mock("next/navigation", async (original) => ({
  ...(await original<typeof import("next/navigation")>()),
  usePathname: () => "/estaciones/1/composicion",
  useRouter: () => ({ refresh: () => {}, push: () => {}, replace: () => {} }),
  notFound: () => {
    throw new Error("NO_ENCONTRADA");
  },
}));

const CLAVE = "clave-de-pruebas";
const caja = (o: Partial<OpcionesSimulador> = {}) => {
  const e = new EstacionSimulada({ nombre: "caja1", aleatorio: () => 0.5, ...o });
  for (let i = 0; i < 10; i++) e.paso(1);
  return e;
};
const compuesta = (e: EstacionSimulada) => e.composicion() as ComposicionEstacion;

describe("declararlo en el formulario de la composición", () => {
  const pintar = (e: EstacionSimulada) => {
    const c = compuesta(e);
    return renderToStaticMarkup(
      createElement(FormularioComposicion, { estacionId: 1, composicion: c, piezas: [], alcance: alcanceDe(e.info().capacidades, c), libres: [4, 13, 14] }),
    );
  };
  const elegido = (html: string, nombre: string) =>
    new RegExp(`<select[^>]*name="${nombre}"[^>]*>.*?<option value="([^"]*)" selected="">`).exec(html)?.[1] ?? null;

  it("se ofrece en «Modelo de los sensores», de fábrica en «No lleva», con su ayuda", () => {
    const html = pintar(caja());
    expect(html).toContain("<legend>Modelo de los sensores</legend>");
    expect(html).toContain("Segundo sensor de temperatura y humedad");
    expect(html).toMatch(/<option value="" selected="">No lleva<\/option><option value="sht31">SHT31 \(0x45, ADDR a 3V3\)<\/option><option value="bme280">BME280 \(0x76 o 0x77\)<\/option>/);
    // Sin él no se pregunta dónde está.
    expect(html).not.toContain('name="clima_2_sitio"');
    expect(html).toMatch(/data-ayuda-clima-2[^>]*>Opcional, y solo informa: la caja regula siempre con el sensor principal/);
    expect(html).toContain("la web avisa si los dos dejan de coincidir de forma sostenida");
    expect(html).toContain("Fuera de la caja mide el aire de la habitación");
    expect(html).toContain("ADDR unido a 3V3");
  });

  it("con él declarado enseña su modelo y «Dónde está»", () => {
    const html = pintar(caja({ clima2: { modelo: "bme280", sitio: "exterior" } }));
    expect(elegido(html, "clima_2_modelo")).toBe("bme280");
    expect(html).toContain("Dónde está");
    expect(elegido(html, "clima_2_sitio")).toBe("exterior");
    expect(html).toContain('<option value="caja">En la caja</option>');
    expect(html).toContain("Fuera de la caja</option>");
  });

  it("un firmware sin la capacidad se ve como antes: ni campo ni ayuda", () => {
    const e = caja({ sinClima2: true });
    expect(e.info().capacidades).not.toContain(CAPACIDADES.clima_2);
    const c = compuesta(e);
    expect(alcanceDe(e.info().capacidades, c).clima2).toBeUndefined();
    expect(valoresCompletosDesde(c)).not.toHaveProperty("clima2");
    const html = pintar(e);
    expect(html).toContain("<legend>Modelo de los sensores</legend>");
    expect(html).not.toContain("Segundo sensor");
    expect(html).not.toContain("clima_2");
    expect(html).not.toContain("data-ayuda-clima-2");
    // Y lo que mande un formulario con esos campos no llega a la placa.
    const actual = modeloDeEstacion(c);
    const datos = new FormData();
    datos.set("clima_2_modelo", "sht31");
    expect(cambioDeModelo(actual, leerFormularioCompleto(datos, actual)!.modelo)).toBeNull();
  });

  it("el formulario lo lee: manda solo lo que cambia y «No lleva» lo quita", () => {
    const c = compuesta(caja());
    const actual = modeloDeEstacion(c);
    const datos = new FormData();
    expect(cambioDeModelo(actual, leerFormularioCompleto(datos, actual)!.modelo)).toBeNull();
    datos.set("clima_2_modelo", "");
    expect(cambioDeModelo(actual, leerFormularioCompleto(datos, actual)!.modelo)).toBeNull();
    datos.set("clima_2_modelo", "sht31");
    datos.set("clima_2_sitio", "caja");
    expect(cambioDeModelo(actual, leerFormularioCompleto(datos, actual)!.modelo)).toEqual({ sensores: { clima_2: { instalado: true } } });
    datos.set("clima_2_modelo", "bme280");
    datos.set("clima_2_sitio", "exterior");
    expect(cambioDeModelo(actual, leerFormularioCompleto(datos, actual)!.modelo)).toEqual({
      sensores: { clima_2: { instalado: true, modelo: "bme280", sitio: "exterior" } },
    });
    // Lo que no es de los conocidos no se manda.
    datos.set("clima_2_modelo", "sht45");
    expect(leerFormularioCompleto(datos, actual)).toBeNull();
    datos.set("clima_2_modelo", "sht31");
    datos.set("clima_2_sitio", "tejado");
    expect(leerFormularioCompleto(datos, actual)).toBeNull();

    // Quitarlo de una caja que lo lleva.
    const con = modeloDeEstacion(compuesta(caja({ clima2: { modelo: "bme280", sitio: "exterior" } })));
    const quitar = new FormData();
    quitar.set("clima_2_modelo", "");
    expect(cambioDeModelo(con, leerFormularioCompleto(quitar, con)!.modelo)).toEqual({ sensores: { clima_2: { instalado: false } } });
  });

  it("dos sensores en la misma dirección: el formulario da el error del firmware antes de enviar", () => {
    const e = caja({ sensorClima: "sht31" });
    const c = compuesta(e);
    const actual = modeloDeEstacion(c);
    const alcance = alcanceDe(e.info().capacidades, c);
    const valores = { ...valoresCompletosDesde(c), clima2: { instalado: true, modelo: "sht31" as const, sitio: "caja" as const } };
    expect(modeloDeValores(valores).clima2).toEqual({ instalado: true, modelo: "sht31", sitio: "caja" });
    const errores = erroresDeValores(actual, valores, alcance);
    expect(errores).toEqual([{ campo: "sensores.clima_2.modelo", motivo: MOTIVO_CLIMA_2_SHT31 }]);
    expect(textoDetalle(errores[0])).toBe(`Segundo sensor de temperatura y humedad: ${MOTIVO_CLIMA_2_SHT31}`);
    // Con un BME280 de segundo conviven.
    expect(erroresDeValores(actual, { ...valores, clima2: { ...valores.clima2, modelo: "bme280" } }, alcance)).toEqual([]);
  });

  it("el cambio queda descrito en el historial de la composición", () => {
    const sin = modeloDeEstacion(compuesta(caja()));
    const con = modeloDeEstacion(compuesta(caja({ clima2: { modelo: "sht31", sitio: "caja" } })));
    const fuera = modeloDeEstacion(compuesta(caja({ clima2: { modelo: "bme280", sitio: "exterior" } })));
    // Estrenar el firmware, sin segundo sensor, no apunta nada.
    expect(fotoDe(sin)).not.toHaveProperty("clima_2");
    expect(diferencias(fotoDe(sin), fotoDe(con)).map(describirDiferencia)).toEqual(["Segundo sensor de temperatura y humedad: añadido (SHT31, en la caja)"]);
    expect(diferencias(fotoDe(con), fotoDe(fuera)).map(describirDiferencia)).toEqual([
      "Segundo sensor de temperatura y humedad: SHT31, en la caja → BME280, fuera de la caja",
    ]);
    expect(diferencias(fotoDe(con), fotoDe(sin)).map(describirDiferencia)).toEqual(["Segundo sensor de temperatura y humedad: la caja ya no lo lleva"]);
  });
});

describe("la corrección propia del segundo sensor", () => {
  const base: Ajustes = AJUSTES_DE_FABRICA;

  it("se valida como la del principal: ±10 % y ±3 °C, y solo manda lo que cambia", () => {
    expect(valoresCorreccion2Desde(base)).toEqual({ correccion_humedad_2_pct: "0", correccion_temperatura_2_c: "0" });
    const r = validarFormularioCorreccion2(base, { correccion_humedad_2_pct: "−2,8", correccion_temperatura_2_c: "0" });
    expect(r).toMatchObject({ ok: true, cambio: { correccion_humedad_2_pct: -2.8 } });
    expect(validarFormularioCorreccion2(base, valoresCorreccion2Desde(base))).toMatchObject({ ok: true, cambio: {} });
    const mal = validarFormularioCorreccion2(base, { correccion_humedad_2_pct: "11", correccion_temperatura_2_c: "-3,5" });
    expect(mal.ok).toBe(false);
    if (!mal.ok) expect(mal.detalles.map((d) => d.campo)).toEqual(["correccion_humedad_2_pct", "correccion_temperatura_2_c"]);
    const vacio = validarFormularioCorreccion2(base, { correccion_humedad_2_pct: "", correccion_temperatura_2_c: "x" });
    expect(vacio).toMatchObject({ ok: false, detalles: [{ campo: "correccion_humedad_2_pct" }, { campo: "correccion_temperatura_2_c", motivo: "no es un número" }] });
    // Un firmware sin la capacidad no trae los campos: no hay nada que validar.
    expect(validarFormularioCorreccion2(sinCorreccionClima2(base), { correccion_humedad_2_pct: "1", correccion_temperatura_2_c: "0" }).ok).toBe(false);
  });

  it("datosCorreccion la da solo si la caja lo lleva y el firmware la trae", () => {
    const capacidades = [CAPACIDADES.ajustes, CAPACIDADES.correccion_sht45, CAPACIDADES.clima_2];
    const estacion = { capacidades, version_api: 1 };
    const e = caja({ clima2: { modelo: "sht31", sitio: "caja" } });
    e.desviarClima2({ humedad_pct: 4 });
    e.aplicarAjustes({ ...e.ajustes, correccion_humedad_2_pct: -2.5 });
    const estado = e.estado() as EstadoEstacion;
    const d = datosCorreccion(estacion, estado, { ajustes: e.ajustes, error: null }, []);
    expect(d.disponible && d.segundo).toEqual({
      modelo: "sht31",
      sitio: "caja",
      medido: estado.sensores.clima_2!.medido,
      corregido: { humedad_pct: estado.sensores.clima_2!.humedad_pct, temperatura_c: estado.sensores.clima_2!.temperatura_c },
    });
    expect(estado.sensores.clima_2!.humedad_pct).toBeCloseTo(estado.sensores.clima_2!.medido.humedad_pct! - 2.5, 5);
    // La caja no lo lleva, no da datos ahora, o el firmware no lo conoce: sin esa parte.
    const sin = caja();
    for (const otro of [
      datosCorreccion(estacion, sin.estado() as EstadoEstacion, { ajustes: sin.ajustes, error: null }, []),
      datosCorreccion(estacion, null, { ajustes: e.ajustes, error: null }, []),
      datosCorreccion({ ...estacion, capacidades: capacidades.slice(0, 2) }, estado, { ajustes: e.ajustes, error: null }, []),
      datosCorreccion(estacion, estado, { ajustes: { ...sinCorreccionClima2(e.ajustes) }, error: null }, []),
    ]) {
      expect(otro.disponible).toBe(true);
      expect(otro).not.toHaveProperty("segundo");
    }
  });

  it("el formulario enseña lo medido, la corrección en uso y lo corregido, y nombra la prueba de la sal", () => {
    const html = renderToStaticMarkup(
      createElement(FormularioCorreccion2, {
        estacionId: 1,
        nombre: "caja1",
        ajustes: { ...base, correccion_humedad_2_pct: -2.5, correccion_temperatura_2_c: 0.4 },
        segundo: { modelo: "sht31", sitio: "caja", medido: { humedad_pct: 93.1, temperatura_c: 21 }, corregido: { humedad_pct: 90.6, temperatura_c: 21.4 } },
        principal: "SHT45",
      }),
    ).replace(/<!-- -->/g, "");
    expect(html).toContain('data-correccion-2="true"');
    expect(html).toContain("<legend>Corrección del segundo sensor</legend>");
    expect(html).toContain("(SHT31, en la caja)");
    expect(html).toContain("aparte de la del SHT45");
    expect(html).toContain("Este sensor solo informa: la caja no regula con él");
    expect(html).toContain("Sí cambia lo que la web compara con el principal");
    const celda = (variable: string, dato: string) => new RegExp(`<tr data-variable="${variable}">.*?<td data-${dato}="true">(.*?)</td>`).exec(html)?.[1] ?? null;
    expect(celda("humedad_pct", "medido")).toBe("93,1 %");
    expect(celda("humedad_pct", "en-uso")).toBe("−2,5 %");
    expect(celda("humedad_pct", "corregido")).toBe("90,6 %");
    expect(celda("temperatura_c", "en-uso")).toBe("+0,4 °C");
    expect(html).toMatch(/name="correccion_humedad_2_pct"[^>]*value="-2,5"/);
    expect(html).toMatch(/name="correccion_temperatura_2_c"[^>]*value="0,4"/);
    expect(html).toContain("De −10 a 10 %, con un decimal");
    expect(html).toContain("De −3 a 3 °C, con un decimal");
    expect(html).toMatch(/data-ayuda-correccion-2[^>]*>Para elegirla, la prueba de la sal/);
    expect(html).toContain("«Contrastar el sensor de humedad»");
    // Fuera de la caja no se compara con el principal.
    const fuera = renderToStaticMarkup(
      createElement(FormularioCorreccion2, {
        estacionId: 1,
        nombre: "caja1",
        ajustes: base,
        segundo: { modelo: "bme280", sitio: "exterior", medido: { humedad_pct: null, temperatura_c: null }, corregido: { humedad_pct: null, temperatura_c: null } },
      }),
    ).replace(/<!-- -->/g, "");
    expect(fuera).toContain("(BME280, fuera de la caja)");
    expect(fuera).not.toContain("compara con el principal");
    expect(fuera).toMatch(/<td data-medido="true">—<\/td>/);
  });
});

describe("contra el simulador", () => {
  let sim: SimuladorEnMarcha | undefined;
  let db: DatabaseSync;
  let estacion: Estacion;
  let dir: string;

  const limpiarGlobales = () => {
    delete (globalThis as { __setopsRecolector?: unknown }).__setopsRecolector;
    delete (globalThis as { __setopsCacheAjustes?: unknown }).__setopsCacheAjustes;
    delete (globalThis as { __setopsCachePlaca?: unknown }).__setopsCachePlaca;
  };

  async function arrancar(opciones: Partial<OpcionesSimulador> = {}): Promise<SimuladorEnMarcha> {
    sim = await arrancarSimulador({ nombre: "caja1", host: "127.0.0.1", reloj: false, aleatorio: () => 0.5, claveOta: CLAVE, ...opciones });
    sim.estacion.conHistorial = false;
    estacion = guardarEstacion(sim.estacion.info(), `127.0.0.1:${sim.puerto}`, "manual", db).estacion;
    return sim;
  }

  beforeEach(() => {
    db = abrirBaseDeDatos(":memory:");
    compartida.db = db;
    dir = mkdtempSync(join(tmpdir(), "setops-clima2-"));
    limpiarGlobales();
    (globalThis as { __setopsRecolector?: Recolector }).__setopsRecolector = new Recolector({ db });
  });
  afterEach(async () => {
    await sim?.parar().catch(() => {});
    sim = undefined;
    db.close();
    compartida.db = null;
    rmSync(dir, { recursive: true, force: true });
    limpiarGlobales();
  });

  async function ficha(): Promise<string> {
    const { PanelEstacion } = await import("@/app/estaciones/[id]/panel");
    const nodo = (await PanelEstacion({ params: Promise.resolve({ id: String(estacion.id) }), searchParams: Promise.resolve({}), pagina: "composicion" })) as ReactNode;
    return renderToStaticMarkup(createElement("div", null, nodo)).replace(/<!-- -->/g, "");
  }

  /** Lo que manda el formulario de la composición sin tocar las salidas, más los campos que se digan. */
  function formularioComposicion(campos: Record<string, string>): FormData {
    const datos = new FormData();
    datos.set("estacion_id", String(estacion.id));
    for (const [k, v] of Object.entries(campos)) datos.set(k, v);
    return datos;
  }

  it("del formulario de la composición al PUT: lo declara con la contraseña y rechaza dos en la misma dirección", async () => {
    const archivoComposicion = join(dir, "composicion.json");
    const s = await arrancar({ archivoComposicion });
    const { cambiarComposicion } = await import("@/app/estaciones/[id]/acciones");
    const cliente = new ClienteEstacion(`127.0.0.1:${s.puerto}`);
    expect((await cliente.composicion()).sensores?.clima_2).toEqual({ instalado: false, modelo: "sht31", sitio: "caja" });

    // Sin contraseña (o sin confirmar) no se manda nada.
    const sinClave = await cambiarComposicion(null, formularioComposicion({ clima_2_modelo: "sht31", clima_2_sitio: "caja", confirmar: "on" }));
    expect(sinClave.ok).toBe(false);
    expect((await cliente.composicion()).sensores?.clima_2?.instalado).toBe(false);

    const r = await cambiarComposicion(null, formularioComposicion({ clima_2_modelo: "sht31", clima_2_sitio: "caja", confirmar: "on", clave: CLAVE }));
    expect(r.ok, r.mensaje).toBe(true);
    expect((await cliente.composicion()).sensores?.clima_2).toEqual({ instalado: true, modelo: "sht31", sitio: "caja" });
    expect(listarEventos(estacion.id, { porPagina: 100 }, db).eventos.map((e) => e.mensaje).join("\n")).toContain(
      "Segundo sensor de temperatura y humedad: añadido (SHT31, en la caja)",
    );

    // Un SHT31 de principal con un SHT31 de segundo: no llega a la placa, y dice por qué.
    const choca = await cambiarComposicion(null, formularioComposicion({ modelo_clima: "sht31", clima_2_modelo: "sht31", clima_2_sitio: "caja", confirmar: "on", clave: CLAVE }));
    expect(choca.ok).toBe(false);
    expect(choca.mensaje).toContain(`Segundo sensor de temperatura y humedad: ${MOTIVO_CLIMA_2_SHT31}`);
    expect((await cliente.composicion()).sensores?.sht45).toEqual({ modelo: "sht45" });
    // Y la placa, por su cuenta, lo rechaza igual.
    await expect(cliente.cambiarComposicion({ sensores: { sht45: { modelo: "sht31" } } }, CLAVE)).rejects.toMatchObject({ estadoHttp: 422 });

    // «No lleva» lo quita.
    const quitado = await cambiarComposicion(null, formularioComposicion({ clima_2_modelo: "", confirmar: "on", clave: CLAVE }));
    expect(quitado.ok, quitado.mensaje).toBe(true);
    expect((await cliente.composicion()).sensores?.clima_2?.instalado).toBe(false);
  });

  it("la acción de la corrección la cambia en la placa y lo anota; la ficha la enseña bajo la del principal", async () => {
    const s = await arrancar({ clima2: { modelo: "sht31", sitio: "caja" } });
    const { cambiarCorreccionClima2 } = await import("@/app/placas/acciones");
    const datos = new FormData();
    datos.set("estacion_id", String(estacion.id));
    datos.set("original", JSON.stringify(s.estacion.ajustes));
    datos.set("correccion_humedad_2_pct", "-2,8");
    datos.set("correccion_temperatura_2_c", "0");
    const r = await cambiarCorreccionClima2(null, datos);
    expect(r.ok, r.mensaje).toBe(true);
    expect(s.estacion.ajustes).toMatchObject({ correccion_humedad_2_pct: -2.8, correccion_temperatura_2_c: 0, correccion_humedad_pct: 0 });
    expect(r.mensaje).toContain("Corrección de la humedad del segundo sensor 0 → −2,8 %");
    expect(r.mensaje).toContain("la caja sigue regulando con el principal");
    expect(listarEventos(estacion.id, { porPagina: 100 }, db).eventos.filter((e) => e.tipo === "ajustes")).toHaveLength(1);

    // Fuera de rango no toca la estación.
    datos.set("original", JSON.stringify(s.estacion.ajustes));
    datos.set("correccion_humedad_2_pct", "12");
    const mal = await cambiarCorreccionClima2(null, datos);
    expect(mal.ok).toBe(false);
    expect(mal.errores).toEqual([{ campo: "correccion_humedad_2_pct", mensaje: "Corrección de la humedad del segundo sensor: debe estar entre −10 y 10 %" }]);
    expect(s.estacion.ajustes.correccion_humedad_2_pct).toBe(-2.8);

    const html = await ficha();
    expect(html).toContain('data-correccion="true"');
    expect(html).toContain('data-correccion-2="true"');
    expect(html.indexOf('data-correccion-2="true"')).toBeGreaterThan(html.indexOf('data-correccion="true"'));
    expect(html).toMatch(/name="correccion_humedad_2_pct"[^>]*value="-2,8"/);
  });

  it("una caja sin segundo sensor, o con un firmware anterior, no enseña su corrección ni deja cambiarla", async () => {
    await arrancar();
    const html = await ficha();
    expect(html).toContain('data-correccion="true"');
    expect(html).not.toContain("data-correccion-2");
    expect(html).not.toContain('name="correccion_humedad_2_pct"');
    await sim!.parar();

    const viejo = await arrancar({ nombre: "caja2", sinClima2: true });
    const otra = await ficha();
    expect(otra).toContain('data-correccion="true"');
    expect(otra).not.toContain("data-correccion-2");
    expect(otra).not.toContain("Segundo sensor");
    const { cambiarCorreccionClima2 } = await import("@/app/placas/acciones");
    const datos = new FormData();
    datos.set("estacion_id", String(estacion.id));
    datos.set("original", JSON.stringify(AJUSTES_DE_FABRICA));
    datos.set("correccion_humedad_2_pct", "1");
    datos.set("correccion_temperatura_2_c", "0");
    const r = await cambiarCorreccionClima2(null, datos);
    expect(r.ok).toBe(false);
    expect(r.mensaje).toMatch(/no conoce el segundo sensor de temperatura y humedad/);
    expect(viejo.estacion.ajustes).not.toHaveProperty("correccion_humedad_2_pct");
  });
});
