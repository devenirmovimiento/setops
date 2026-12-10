// Corrección de calibración del SHT45 (capacidad `correccion_sht45`): la validación copiada
// del firmware, el formulario, el simulador (publica y regula con lo corregido, y da aparte
// lo medido), el cliente y la acción de la ficha de la placa contra el simulador, y lo que
// enseña «Placa y composición» (/estaciones/<id>/composicion) con el firmware nuevo, con uno anterior y con otra caja para comparar.

import type { DatabaseSync } from "node:sqlite";
import { createElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  AJUSTES_DE_FABRICA,
  ajustesDeFabricaComo,
  combinarYValidarAjustes,
  conCorreccionSht45,
  corregirSht45,
  sinCorreccionSht45,
} from "@/lib/api-estacion/ajustes";
import {
  describirCambiosAjustes,
  leerDecimal,
  mensajeDeDetalleAjustes,
  textoConSigno,
  validarFormularioAjustes,
  validarFormularioCorreccion,
  valoresAjustesDesde,
  valoresCorreccionDesde,
} from "@/lib/ajustes-formulario";
import { ClienteEstacion, comprobarAjustes, comprobarEstado } from "@/lib/api-estacion/cliente";
import { CAPACIDADES, type Ajustes } from "@/lib/api-estacion/tipos";
import { datosCorreccion } from "@/lib/correccion-sht45";
import { abrirBaseDeDatos } from "@/lib/db";
import { guardarEstacion, type Estacion } from "@/lib/estaciones";
import { listarEventos } from "@/lib/eventos";
import { Recolector } from "@/lib/recolector";
import type { ComparacionCajas } from "@/lib/salud";
import { EstacionSimulada, arrancarSimulador, type SimuladorEnMarcha } from "../simulador/estacion-simulada";

const compartida = vi.hoisted(() => ({ db: null as DatabaseSync | null }));
vi.mock("@/lib/db", async (original) => ({
  ...(await original<typeof import("@/lib/db")>()),
  db: () => compartida.db!,
}));
vi.mock("next/headers", () => ({ cookies: async () => ({ get: () => undefined }) }));
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));
vi.mock("next/navigation", async (original) => ({
  ...(await original<typeof import("next/navigation")>()),
  usePathname: () => "/placas",
  useRouter: () => ({ refresh: () => {}, push: () => {}, replace: () => {} }),
  notFound: () => {
    throw new Error("NO_ENCONTRADA");
  },
}));

const acciones = () => import("@/app/placas/acciones");

describe("validación de la corrección (copia de la del firmware)", () => {
  const cambiar = (cambio: unknown, base: Ajustes = AJUSTES_DE_FABRICA) => combinarYValidarAjustes(base, cambio);

  it("de fábrica es 0: se publica lo que mide el sensor", () => {
    expect(AJUSTES_DE_FABRICA.correccion_humedad_pct).toBe(0);
    expect(AJUSTES_DE_FABRICA.correccion_temperatura_c).toBe(0);
  });

  it("vale de −10 a 10 % y de −3 a 3 °C, con un decimal", () => {
    for (const v of [-10, -0.1, 0, 2.5, 10]) {
      const r = cambiar({ correccion_humedad_pct: v });
      expect(r.ok && r.ajustes.correccion_humedad_pct).toBe(v);
    }
    for (const v of [-3, -1.2, 0, 0.3, 3]) {
      const r = cambiar({ correccion_temperatura_c: v });
      expect(r.ok && r.ajustes.correccion_temperatura_c).toBe(v);
    }
    // Cambiar una no toca la otra ni lo demás.
    const r = cambiar({ correccion_humedad_pct: -2.5 }, { ...AJUSTES_DE_FABRICA, correccion_temperatura_c: 0.4, altitud_m: 300 });
    expect(r.ok && r.ajustes).toEqual({ ...AJUSTES_DE_FABRICA, correccion_humedad_pct: -2.5, correccion_temperatura_c: 0.4, altitud_m: 300 });
  });

  it("rechaza lo que pasa del límite, más de un decimal y lo que no es un número", () => {
    const motivo = (cambio: unknown) => {
      const r = cambiar(cambio);
      return r.ok ? null : r.detalles.map((d) => `${d.campo}: ${d.motivo}`).join("; ");
    };
    expect(motivo({ correccion_humedad_pct: 10.1 })).toBe("correccion_humedad_pct: debe estar entre -10 y 10");
    expect(motivo({ correccion_humedad_pct: -50 })).toBe("correccion_humedad_pct: debe estar entre -10 y 10");
    expect(motivo({ correccion_temperatura_c: 3.1 })).toBe("correccion_temperatura_c: debe estar entre -3 y 3");
    expect(motivo({ correccion_temperatura_c: 0.05 })).toBe("correccion_temperatura_c: debe tener un decimal como mucho");
    for (const malo of ["1", true, null, [1], Number.NaN]) {
      expect(motivo({ correccion_humedad_pct: malo })).toBe("correccion_humedad_pct: debe ser un número");
    }
    // Todo o nada: una que vale no entra si la otra no.
    expect(motivo({ correccion_humedad_pct: 1, correccion_temperatura_c: 9 })).toBe(
      "correccion_temperatura_c: debe estar entre -3 y 3",
    );
  });

  it("con un firmware que no la trae es un campo desconocido", () => {
    const anterior = sinCorreccionSht45(AJUSTES_DE_FABRICA);
    expect(conCorreccionSht45(anterior)).toBe(false);
    const r = cambiar({ correccion_humedad_pct: 1 }, anterior);
    expect(r.ok ? null : r.detalles).toEqual([{ campo: "correccion_humedad_pct", motivo: "campo desconocido" }]);
    expect(ajustesDeFabricaComo(anterior)).toEqual(anterior);
    expect(ajustesDeFabricaComo(AJUSTES_DE_FABRICA)).toEqual(AJUSTES_DE_FABRICA);
  });

  it("comprobarAjustes y comprobarEstado aceptan lo nuevo y también su falta", () => {
    const con = { ...AJUSTES_DE_FABRICA, correccion_humedad_pct: -2.5, correccion_temperatura_c: 0.4 };
    expect(comprobarAjustes(con)).toEqual(con);
    expect(comprobarAjustes(sinCorreccionSht45(con))).toEqual(sinCorreccionSht45(con));
    expect(() => comprobarAjustes({ ...con, correccion_humedad_pct: "1" })).toThrow();

    const estado = new EstacionSimulada({ nombre: "x", aleatorio: () => 0.5 }).estado();
    expect(comprobarEstado(estado).sensores.sht45.medido).toEqual(estado.sensores.sht45.medido);
    const viejo = new EstacionSimulada({ nombre: "x", aleatorio: () => 0.5, sinCorreccionSht45: true }).estado();
    expect(comprobarEstado(viejo).sensores.sht45).not.toHaveProperty("medido");
    const roto = structuredClone(estado) as unknown as { sensores: { sht45: { medido: unknown } } };
    roto.sensores.sht45.medido = { temperatura_c: "21" };
    expect(() => comprobarEstado(roto)).toThrow();
  });

  it("corregirSht45 suma, redondea a un decimal y recorta la humedad a 0–100", () => {
    expect(corregirSht45({ humedad_pct: 88.3, temperatura_c: 21.4 }, { humedad_pct: 2.5, temperatura_c: -0.3 })).toEqual({
      humedad_pct: 90.8,
      temperatura_c: 21.1,
    });
    expect(corregirSht45({ humedad_pct: 96, temperatura_c: 20 }, { humedad_pct: 10, temperatura_c: 0 }).humedad_pct).toBe(100);
    expect(corregirSht45({ humedad_pct: 4, temperatura_c: 20 }, { humedad_pct: -10, temperatura_c: 0 }).humedad_pct).toBe(0);
  });
});

describe("formulario de la corrección", () => {
  it("lee números como los escribe una persona", () => {
    expect(leerDecimal("1,5")).toBe(1.5);
    expect(leerDecimal(" -0.3 ")).toBe(-0.3);
    expect(leerDecimal("−2")).toBe(-2);
    expect(leerDecimal("+0,4")).toBe(0.4);
    expect(Object.is(leerDecimal("-0"), 0)).toBe(true);
    expect(leerDecimal("")).toBe("vacio");
    for (const malo of ["uno", "1,2,3", "1e3", "--1", ","]) expect(leerDecimal(malo)).toBe("no_numero");
  });

  it("manda solo lo que cambia y lo describe con su signo y su unidad", () => {
    const base = { ...AJUSTES_DE_FABRICA, correccion_temperatura_c: 0.4 };
    expect(valoresCorreccionDesde(base)).toEqual({ correccion_humedad_pct: "0", correccion_temperatura_c: "0,4" });
    const r = validarFormularioCorreccion(base, { correccion_humedad_pct: "-2,5", correccion_temperatura_c: "0,4" });
    expect(r.ok && r.cambio).toEqual({ correccion_humedad_pct: -2.5 });
    expect(r.ok && describirCambiosAjustes(base, r.ajustes)).toEqual(["Corrección de la humedad del SHT45 0 → −2,5 %"]);
    const dos = validarFormularioCorreccion(base, { correccion_humedad_pct: "1", correccion_temperatura_c: "0" });
    expect(dos.ok && describirCambiosAjustes(base, dos.ajustes)).toEqual([
      "Corrección de la humedad del SHT45 0 → +1 %",
      "Corrección de la temperatura del SHT45 +0,4 → 0 °C",
    ]);
    // Sin tocar nada no hay cambio.
    const nada = validarFormularioCorreccion(base, valoresCorreccionDesde(base));
    expect(nada.ok && nada.cambio).toEqual({});
    expect(textoConSigno(0.04)).toBe("0");
    expect(textoConSigno(-1.26)).toBe("−1,3");
  });

  it("avisa antes de enviar de lo que no vale", () => {
    const errores = (h: string, t: string) => {
      const r = validarFormularioCorreccion(AJUSTES_DE_FABRICA, { correccion_humedad_pct: h, correccion_temperatura_c: t });
      return r.ok ? [] : r.detalles.map(mensajeDeDetalleAjustes);
    };
    expect(errores("12", "0")).toEqual(["Corrección de la humedad del SHT45: debe estar entre −10 y 10 %"]);
    expect(errores("0", "-4")).toEqual(["Corrección de la temperatura del SHT45: debe estar entre −3 y 3 °C"]);
    expect(errores("1,25", "0")).toEqual(["Corrección de la humedad del SHT45: debe tener un decimal como mucho"]);
    expect(errores("", "x")).toEqual([
      "Corrección de la humedad del SHT45: falta el valor (0 es sin corrección)",
      "Corrección de la temperatura del SHT45: no es un número",
    ]);
    // Con un firmware anterior no hay nada que enviar.
    expect(validarFormularioCorreccion(sinCorreccionSht45(AJUSTES_DE_FABRICA), { correccion_humedad_pct: "1", correccion_temperatura_c: "0" }).ok).toBe(false);
  });

  it("el formulario general de ajustes ni la pierde ni la envía", () => {
    const base = { ...AJUSTES_DE_FABRICA, correccion_humedad_pct: -2.5 };
    const r = validarFormularioAjustes(base, { ...valoresAjustesDesde(base), altitud_m: "300" });
    expect(r.ok && r.cambio).toEqual({ altitud_m: 300 });
    expect(r.ok && r.ajustes.correccion_humedad_pct).toBe(-2.5);
  });
});

describe("simulador: corrección del SHT45", () => {
  const nueva = (opciones: Partial<ConstructorParameters<typeof EstacionSimulada>[0]> = {}) =>
    new EstacionSimulada({ nombre: "x", aleatorio: () => 0.5, ...opciones });
  const corregir = (e: EstacionSimulada, cambio: Partial<Ajustes>) => e.aplicarAjustes({ ...e.ajustes, ...cambio });

  it("anuncia la capacidad y, sin corrección, medido y publicado coinciden", () => {
    const e = nueva();
    expect(e.info().capacidades).toContain(CAPACIDADES.correccion_sht45);
    expect(e.ajustes).toMatchObject({ correccion_humedad_pct: 0, correccion_temperatura_c: 0 });
    const s = e.estado().sensores.sht45;
    expect(s.medido).toEqual({ temperatura_c: s.temperatura_c, humedad_pct: s.humedad_pct });
  });

  it("publica lo corregido, también en `control`, y aparte lo medido", () => {
    const e = nueva();
    const antes = e.estado().sensores.sht45;
    corregir(e, { correccion_humedad_pct: -2.5, correccion_temperatura_c: 0.4 });
    const estado = e.estado();
    const s = estado.sensores.sht45;
    expect(s.medido).toEqual({ temperatura_c: antes.temperatura_c, humedad_pct: antes.humedad_pct });
    expect(s.humedad_pct).toBeCloseTo(antes.humedad_pct! - 2.5, 5);
    expect(s.temperatura_c).toBeCloseTo(antes.temperatura_c! + 0.4, 5);
    expect(estado.control.humedad_pct).toBe(s.humedad_pct);
    expect(estado.control.temperatura_c).toBe(s.temperatura_c);
    // El SCD40 no se corrige.
    expect(estado.sensores.scd40.humedad_pct).toBe(nueva().estado().sensores.scd40.humedad_pct);
  });

  it("regula con lo corregido: la misma caja nebuliza o no según la corrección", () => {
    const atomiza = (e: EstacionSimulada) => {
      e.humedad_pct = 86; // en consigna (90 ± 5) si se mide bien
      e.paso(1);
      return e.estado().actuadores.atomizador_a;
    };
    expect(atomiza(nueva())).toMatchObject({ encendido: false, motivo: "en_consigna" });
    const baja = nueva();
    corregir(baja, { correccion_humedad_pct: -2 });
    expect(atomiza(baja)).toMatchObject({ encendido: true, motivo: "bajo_consigna" });
    // Un sensor que mide 2 % de menos nebuliza de más; con +2 % de corrección, ya no.
    const sesgado = nueva({ sesgoSht45: { humedad_pct: -2 } });
    expect(atomiza(sesgado)).toMatchObject({ encendido: true });
    const compensado = nueva({ sesgoSht45: { humedad_pct: -2 } });
    corregir(compensado, { correccion_humedad_pct: 2 });
    expect(atomiza(compensado)).toMatchObject({ encendido: false, motivo: "en_consigna" });
    expect(compensado.estado().sensores.sht45.medido!.humedad_pct).toBeCloseTo(84, 0);
    expect(compensado.estado().sensores.sht45.humedad_pct).toBeCloseTo(86, 0);
  });

  it("y la temperatura igual: el calentador enciende según lo corregido", () => {
    const calienta = (e: EstacionSimulada) => {
      e.temperatura_c = 20; // en consigna (21 ± 1,5)
      e.paso(1);
      return e.estado().actuadores.calentador.encendido;
    };
    expect(calienta(nueva())).toBe(false);
    const fria = nueva();
    corregir(fria, { correccion_temperatura_c: -1 });
    expect(calienta(fria)).toBe(true);
  });

  it("una corrección no da valores con el sensor caído, ni enciende nada", () => {
    const e = nueva();
    corregir(e, { correccion_humedad_pct: -10, correccion_temperatura_c: -3 });
    e.fallar("sht45", true);
    for (let i = 0; i < 40; i += 1) e.paso(1);
    const estado = e.estado();
    expect(estado.sensores.sht45).toMatchObject({ ok: false, humedad_pct: null, temperatura_c: null });
    expect(estado.sensores.sht45.medido).toEqual({ temperatura_c: null, humedad_pct: null });
    expect(estado.control).toMatchObject({ humedad_pct: null, temperatura_c: null });
    expect(estado.actuadores.atomizador_a).toMatchObject({ encendido: false, motivo: "fallo_sensor" });
    expect(estado.actuadores.calentador).toMatchObject({ encendido: false, motivo: "fallo_sensor" });
  });

  it("el historial de la placa guarda lo corregido", () => {
    // Sin calentador, para que la corrección no cambie lo que pasa en la caja: solo lo que se apunta.
    const e = nueva({ conCalentador: false });
    e.conHistorial = true;
    corregir(e, { correccion_temperatura_c: 2 });
    const sin = nueva({ conCalentador: false });
    sin.conHistorial = true;
    for (let i = 0; i < 130; i += 1) {
      e.paso(1);
      sin.paso(1);
    }
    const [a] = e.historial().muestras;
    const [b] = sin.historial().muestras;
    expect(a.temperatura_c! - b.temperatura_c!).toBeCloseTo(2, 1);
  });

  it("sinCorreccionSht45 imita un firmware anterior: ni capacidad, ni ajuste, ni `medido`", () => {
    const e = nueva({ sinCorreccionSht45: true });
    expect(e.info().capacidades).not.toContain(CAPACIDADES.correccion_sht45);
    expect(e.ajustes).not.toHaveProperty("correccion_humedad_pct");
    expect(e.ajustes).not.toHaveProperty("correccion_temperatura_c");
    expect(e.estado().sensores.sht45).not.toHaveProperty("medido");
  });
});

describe("cliente, acción y ficha contra el simulador", () => {
  let sim: SimuladorEnMarcha;
  let db: DatabaseSync;
  let estacion: Estacion;

  const limpiarGlobales = () => {
    delete (globalThis as { __setopsRecolector?: unknown }).__setopsRecolector;
    delete (globalThis as { __setopsCacheAjustes?: unknown }).__setopsCacheAjustes;
    delete (globalThis as { __setopsCachePlaca?: unknown }).__setopsCachePlaca;
  };

  async function arrancar(opciones: { sinCorreccionSht45?: boolean } = {}): Promise<void> {
    sim = await arrancarSimulador({ nombre: "caja1", host: "127.0.0.1", reloj: false, aleatorio: () => 0.5, ...opciones });
    sim.estacion.conHistorial = false;
    estacion = guardarEstacion(sim.estacion.info(), `127.0.0.1:${sim.puerto}`, "manual", db).estacion;
  }

  beforeEach(() => {
    db = abrirBaseDeDatos(":memory:");
    compartida.db = db;
    limpiarGlobales();
    (globalThis as { __setopsRecolector?: Recolector }).__setopsRecolector = new Recolector({ db });
  });
  afterEach(async () => {
    await sim?.parar().catch(() => {});
    db.close();
    compartida.db = null;
    limpiarGlobales();
  });

  function formulario(humedad: string, temperatura: string, original: Ajustes = sim.estacion.ajustes): FormData {
    const datos = new FormData();
    datos.set("estacion_id", String(estacion.id));
    datos.set("original", JSON.stringify(original));
    datos.set("correccion_humedad_pct", humedad);
    datos.set("correccion_temperatura_c", temperatura);
    return datos;
  }

  async function ficha(): Promise<string> {
    // La ficha de la placa es ahora la subsección «Placa y composición» de su estación.
    const { PanelEstacion } = await import("@/app/estaciones/[id]/panel");
    const nodo = (await PanelEstacion({ params: Promise.resolve({ id: String(estacion.id) }), searchParams: Promise.resolve({}), pagina: "composicion" })) as ReactNode;
    return renderToStaticMarkup(createElement("div", null, nodo));
  }
  const celda = (html: string, variable: string, dato: string) =>
    new RegExp(`<tr data-variable="${variable}">.*?<td data-${dato}="true">(.*?)</td>`).exec(html)?.[1].replace(/<!-- -->/g, "") ?? null;

  it("PUT /api/ajustes la cambia, el estado la aplica y fuera de rango responde 422", async () => {
    await arrancar();
    const cliente = new ClienteEstacion(`127.0.0.1:${sim.puerto}`);
    const antes = (await cliente.estado()).sensores.sht45;
    const nuevos = await cliente.cambiarAjustes({ correccion_humedad_pct: -2.5, correccion_temperatura_c: 0.4 });
    expect(nuevos).toEqual({ ...AJUSTES_DE_FABRICA, correccion_humedad_pct: -2.5, correccion_temperatura_c: 0.4 });
    const despues = (await cliente.estado()).sensores.sht45;
    expect(despues.medido).toEqual({ temperatura_c: antes.temperatura_c, humedad_pct: antes.humedad_pct });
    expect(despues.humedad_pct).toBeCloseTo(antes.humedad_pct! - 2.5, 5);

    for (const malo of [{ correccion_humedad_pct: 11 }, { correccion_temperatura_c: -3.5 }, { correccion_humedad_pct: "1" }]) {
      const r = await fetch(`http://127.0.0.1:${sim.puerto}/api/ajustes`, {
        method: "PUT",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(malo),
      });
      expect(r.status).toBe(422);
    }
    expect(sim.estacion.ajustes.correccion_humedad_pct).toBe(-2.5);
  });

  it("la acción de la ficha la cambia y lo anota en los eventos de la estación", async () => {
    await arrancar();
    const { cambiarCorreccionSht45 } = await acciones();
    const r = await cambiarCorreccionSht45(null, formulario("-2,5", "0,4"));
    expect(r.ok).toBe(true);
    expect(r.ajustes).toMatchObject({ correccion_humedad_pct: -2.5, correccion_temperatura_c: 0.4 });
    expect(sim.estacion.ajustes).toMatchObject({ correccion_humedad_pct: -2.5, correccion_temperatura_c: 0.4 });
    expect(r.mensaje).toContain("Corrección de la humedad del SHT45 0 → −2,5 %");
    expect(r.mensaje).toContain("Corrección de la temperatura del SHT45 0 → +0,4 °C");
    const [e] = listarEventos(estacion.id, { porPagina: 1000 }, db).eventos.filter((x) => x.tipo === "ajustes");
    expect(e.mensaje).toContain("Corrección de la humedad del SHT45 0 → −2,5 %");
    expect(e).toMatchObject({
      datos: {
        anterior: { correccion_humedad_pct: 0, correccion_temperatura_c: 0 },
        nuevo: { correccion_humedad_pct: -2.5, correccion_temperatura_c: 0.4 },
      },
    });

    // Sin tocar nada no llama a la estación ni anota otro evento.
    const igual = await cambiarCorreccionSht45(null, formulario("-2,5", "0,4"));
    expect(igual).toMatchObject({ ok: true, mensaje: "No has cambiado la corrección." });
    expect(listarEventos(estacion.id, { porPagina: 1000 }, db).eventos.filter((x) => x.tipo === "ajustes")).toHaveLength(1);
  });

  it("la acción rechaza lo que no vale sin tocar la estación", async () => {
    await arrancar();
    const { cambiarCorreccionSht45 } = await acciones();
    const r = await cambiarCorreccionSht45(null, formulario("12", "0"));
    expect(r.ok).toBe(false);
    expect(r.errores).toEqual([
      { campo: "correccion_humedad_pct", mensaje: "Corrección de la humedad del SHT45: debe estar entre −10 y 10 %" },
    ]);
    expect(sim.estacion.ajustes.correccion_humedad_pct).toBe(0);
    expect((await cambiarCorreccionSht45(null, new FormData())).ok).toBe(false);
    expect(listarEventos(estacion.id, { porPagina: 1000 }, db).eventos.filter((x) => x.tipo === "ajustes")).toHaveLength(0);
  });

  it("con un firmware anterior la acción no envía nada y la ficha dice por qué no hay formulario", async () => {
    await arrancar({ sinCorreccionSht45: true });
    const { cambiarCorreccionSht45 } = await acciones();
    const r = await cambiarCorreccionSht45(null, formulario("1", "0", AJUSTES_DE_FABRICA));
    expect(r.ok).toBe(false);
    expect(r.mensaje).toMatch(/no admite corregir la calibración del SHT45/);
    const html = await ficha();
    expect(html).toContain('<section id="correccion">');
    expect(html).toMatch(/data-sin-correccion="sin_capacidad"[^>]*>El firmware de esta estación no admite corregir/);
    expect(html).not.toContain("data-correccion=");
  });

  it("la ficha enseña el formulario con lo medido, la corrección en uso y lo corregido", async () => {
    await arrancar();
    sim.estacion.aplicarAjustes({ ...sim.estacion.ajustes, correccion_humedad_pct: -2.5, correccion_temperatura_c: 0.4 });
    const estado = sim.estacion.estado().sensores.sht45;
    const html = await ficha();
    // El índice lateral de la página lleva a la corrección.
    expect(html).toContain('<a href="#correccion" data-indice="correccion">');
    expect(html).toContain('data-correccion="true"');
    const n = (v: number) => v.toLocaleString("es-ES", { minimumFractionDigits: 1, maximumFractionDigits: 1 });
    expect(celda(html, "humedad_pct", "medido")).toBe(`${n(estado.medido!.humedad_pct!)} %`);
    expect(celda(html, "humedad_pct", "en-uso")).toBe("−2,5 %");
    expect(celda(html, "humedad_pct", "corregido")).toBe(`${n(estado.humedad_pct!)} %`);
    expect(celda(html, "temperatura_c", "medido")).toBe(`${n(estado.medido!.temperatura_c!)} °C`);
    expect(celda(html, "temperatura_c", "en-uso")).toBe("+0,4 °C");
    expect(celda(html, "temperatura_c", "corregido")).toBe(`${n(estado.temperatura_c!)} °C`);
    expect(html).toMatch(/name="correccion_humedad_pct"[^>]*value="-2,5"/);
    expect(html).toMatch(/name="correccion_temperatura_c"[^>]*value="0,4"/);
    // Con una sola caja no hay con quién comparar.
    expect(html).toContain('data-ayuda-correccion="sin-datos"');
    // La fila del sensor en la tabla sigue dando lo publicado (lo corregido).
    expect(html).toContain(`${n(estado.temperatura_c!)} °C · ${n(estado.humedad_pct!)} %`);
  });
});

describe("datos del formulario (datosCorreccion)", () => {
  const estacion = { capacidades: [CAPACIDADES.ajustes, CAPACIDADES.correccion_sht45], version_api: 1 };
  const ajustes = { ...AJUSTES_DE_FABRICA, correccion_humedad_pct: 1.5 };
  const variable = (v: "humedad" | "temperatura" | "co2", media: number | null, horas: number) => ({
    variable: v,
    horas,
    media,
    mismo_signo: media === null ? null : 1,
    deriva: false,
  });
  const comparaciones: ComparacionCajas[] = [
    { otra: { id: 2, nombre: "caja2" }, variables: [variable("humedad", -1.84, 120), variable("temperatura", null, 0), variable("co2", 40, 90)] },
    { otra: { id: 3, nombre: "caja3" }, variables: [variable("humedad", null, 0), variable("temperatura", null, 0), variable("co2", null, 0)] },
  ];

  it("con todo: los ajustes, lo medido, lo corregido y la diferencia con cada otra caja", () => {
    const estado = new EstacionSimulada({ nombre: "x", aleatorio: () => 0.5 }).estado();
    const d = datosCorreccion(estacion, estado, { ajustes, error: null }, comparaciones);
    expect(d.disponible).toBe(true);
    if (!d.disponible) return;
    expect(d.ajustes.correccion_humedad_pct).toBe(1.5);
    expect(d.medido).toEqual(estado.sensores.sht45.medido);
    expect(d.corregido).toEqual({ humedad_pct: estado.sensores.sht45.humedad_pct, temperatura_c: estado.sensores.sht45.temperatura_c });
    // El CO₂ no entra: no se corrige aquí.
    expect(d.ayudas).toEqual([
      { otra: { id: 2, nombre: "caja2" }, humedad: { media: -1.84, horas: 120 }, temperatura: null },
      { otra: { id: 3, nombre: "caja3" }, humedad: null, temperatura: null },
    ]);
  });

  it("sin datos en vivo no inventa lo medido", () => {
    const d = datosCorreccion(estacion, null, { ajustes, error: null }, []);
    expect(d).toMatchObject({ disponible: true, medido: null, corregido: null, ayudas: [] });
  });

  it("dice por qué no se puede: firmware anterior, ajustes sin leer o API incompatible", () => {
    const sinCapacidad = datosCorreccion({ ...estacion, capacidades: [CAPACIDADES.ajustes] }, null, { ajustes, error: null }, []);
    expect(sinCapacidad).toMatchObject({ disponible: false, motivo: "sin_capacidad" });
    const sinAjustes = datosCorreccion(estacion, null, { ajustes: null, error: "no responde" }, []);
    expect(sinAjustes).toMatchObject({ disponible: false, motivo: "sin_ajustes" });
    expect(!sinAjustes.disponible && sinAjustes.texto).toContain("(no responde)");
    const incompatible = datosCorreccion({ ...estacion, version_api: 99 }, null, { ajustes, error: null }, []);
    expect(incompatible).toMatchObject({ disponible: false, motivo: "incompatible" });
  });
});
