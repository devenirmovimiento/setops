// Regular la humedad por VPD (docs/api.md, «Humedad por VPD», capacidad `humedad_vpd`, firmware
// 0.47.0): la validación, la humedad equivalente y sus recortes, el simulador (que las salvaguardas
// sigan igual), una caja de firmware anterior (sigue por humedad, y la web lo dice), el formulario,
// los perfiles y que el histórico guarde el objetivo con el que la caja regula de verdad.

import type { DatabaseSync } from "node:sqlite";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { Aclimatacion } from "@/app/componentes/aclimatacion";
import { CicloDiaNoche, textoConsignas } from "@/app/componentes/ciclo-dia-noche";
import { FormularioConsignas } from "@/app/componentes/formulario-consignas";
import { FormularioPerfil } from "@/app/perfiles/formulario-perfil";
import { valoresDeFabrica } from "@/app/perfiles/valores";
import { textoValores, type EstadoAclimatacion } from "@/lib/aclimatacion";
import { ClienteEstacion } from "@/lib/api-estacion/cliente";
import {
  CONSIGNAS_DE_FABRICA,
  VPD_POCO_FIABLE_KPA,
  avisoSinVpd,
  cambioParaCaja,
  combinarYValidar,
  consignasEfectivas,
  objetivoPorVpd,
  porVpd,
  sinVpd,
  textoMotivoObjetivo,
  tieneVpd,
} from "@/lib/api-estacion/consignas";
import { CAPACIDADES, type Consignas, type ConsignasParciales } from "@/lib/api-estacion/tipos";
import { RUTA_POR_VPD, RUTA_VPD_OBJETIVO, avisoVpdBajo, leerValores, textoHumedad, validarFormulario, valoresDesde } from "@/lib/consignas-formulario";
import type { EstadoCiclo } from "@/lib/ciclo";
import { abrirBaseDeDatos } from "@/lib/db";
import { guardarEstacion } from "@/lib/estaciones";
import { guardarPerfil, listarPerfiles, validarPerfil } from "@/lib/perfiles";
import { archivoDePerfiles, leerArchivoPerfiles } from "@/lib/perfiles-archivo";
import { humedadParaVpd_pct } from "@/lib/psicrometria";
import { resumenSeccion } from "@/lib/resumen-secciones";
import { Recolector, consignasPuestas } from "@/lib/recolector";
import { EstacionSimulada, VPD_SUAVIZADO_S, arrancarSimulador, type OpcionesSimulador } from "../simulador/estacion-simulada";

const con = (cambio: ConsignasParciales, c: Consignas = CONSIGNAS_DE_FABRICA): Consignas => {
  const r = combinarYValidar(c, cambio);
  if (!r.ok) throw new Error(JSON.stringify(r.detalles));
  return r.consignas;
};
const motivos = (cambio: unknown, c: Consignas = CONSIGNAS_DE_FABRICA) => {
  const r = combinarYValidar(c, cambio);
  return r.ok ? [] : r.detalles.map((d) => `${d.campo}: ${d.motivo}`);
};
const POR_VPD: ConsignasParciales = { humedad: { modo: "vpd", vpd_objetivo_kpa: 0.8 } };
const ANTERIOR = sinVpd(CONSIGNAS_DE_FABRICA);

let db: DatabaseSync;
beforeEach(() => void (db = abrirBaseDeDatos(":memory:")));
afterEach(() => db.close());

describe("la humedad equivalente a un VPD", () => {
  it("con el mismo VPD, pide más humedad cuanto más calor hace", () => {
    expect(humedadParaVpd_pct(0.8, 18)).toBeCloseTo(61.2, 1);
    expect(humedadParaVpd_pct(0.8, 22)).toBeCloseTo(69.7, 1);
    expect(humedadParaVpd_pct(0.8, 27)).toBeCloseTo(77.6, 1);
    expect(humedadParaVpd_pct(0.8, null)).toBeNull();
    const c = con(POR_VPD);
    expect(objetivoPorVpd(c, 18)).toEqual({ objetivo_pct: 61.2, motivo: "vpd" });
    expect(objetivoPorVpd(c, 22)).toEqual({ objetivo_pct: 69.7, motivo: "vpd" });
    expect(objetivoPorVpd(c, 27)).toEqual({ objetivo_pct: 77.6, motivo: "vpd" });
  });

  it("se recorta a los rangos de siempre: nunca pasa del 98 %, ni de lo que deja la banda", () => {
    // 0,1 kPa a 27 °C daría un 97,2 %: con la banda de 5, el techo es 99 − 5.
    expect(objetivoPorVpd(con({ humedad: { modo: "vpd", vpd_objetivo_kpa: 0.1 } }), 27)).toEqual({ objetivo_pct: 94, motivo: "limite_maximo" });
    const pocaBanda = con({ humedad: { modo: "vpd", vpd_objetivo_kpa: 0.1, banda_pct: 1 } });
    expect(objetivoPorVpd(pocaBanda, 35)).toEqual({ objetivo_pct: 98, motivo: "limite_maximo" });
    // 3 kPa a 18 °C no se puede: daría una humedad negativa; se queda en el mínimo.
    expect(objetivoPorVpd(con({ humedad: { modo: "vpd", vpd_objetivo_kpa: 3 } }), 18)).toEqual({ objetivo_pct: 30, motivo: "limite_minimo" });
  });

  it("no se pelea con la humedad máxima que ventila", () => {
    const c = con({ humedad: { modo: "vpd", vpd_objetivo_kpa: 0.3, objetivo_pct: 70, maxima_pct: 90 } });
    // 0,3 kPa a 27 °C sería un 91,6 %: se queda en máxima − banda − 2.
    expect(objetivoPorVpd(c, 27)).toEqual({ objetivo_pct: 83, motivo: "humedad_maxima" });
    expect(objetivoPorVpd(c, 12)).toEqual({ objetivo_pct: 78.6, motivo: "vpd" });
  });

  it("sin modo vpd, o sin temperatura, no hay equivalente", () => {
    expect(objetivoPorVpd(CONSIGNAS_DE_FABRICA, 22)).toBeNull();
    expect(objetivoPorVpd(con(POR_VPD), null)).toBeNull();
  });
});

describe("validación", () => {
  it("de fábrica va por humedad relativa; el modo vpd necesita su objetivo", () => {
    expect(porVpd(CONSIGNAS_DE_FABRICA)).toBe(false);
    expect(CONSIGNAS_DE_FABRICA.humedad.vpd_objetivo_kpa).toBeNull();
    expect(motivos({ humedad: { modo: "vpd" } })).toEqual(["humedad.vpd_objetivo_kpa: hace falta con modo vpd"]);
    expect(motivos({ humedad: { modo: "otro" } })).toEqual(['humedad.modo: debe ser "humedad" o "vpd"']);
    const c = con(POR_VPD);
    expect(porVpd(c)).toBe(true);
    // La humedad de siempre se conserva: es la que rige si la caja vuelve a un firmware anterior.
    expect(c.humedad.objetivo_pct).toBe(90);
    // El VPD puede quedarse guardado con el modo en humedad.
    expect(porVpd(con({ humedad: { modo: "humedad" } }, c))).toBe(false);
  });

  it("el VPD objetivo va de 0,1 a 3 kPa", () => {
    expect(motivos({ humedad: { modo: "vpd", vpd_objetivo_kpa: 0.05 } })).toHaveLength(1);
    expect(motivos({ humedad: { modo: "vpd", vpd_objetivo_kpa: 3.5 } })).toHaveLength(1);
    expect(motivos({ humedad: { modo: "vpd", vpd_objetivo_kpa: "0.8" } })).toHaveLength(1);
    expect(motivos({ humedad: { modo: "vpd", vpd_objetivo_kpa: 0.1 } })).toEqual([]);
    expect(motivos({ humedad: { modo: "vpd", vpd_objetivo_kpa: 3 } })).toEqual([]);
  });

  it("un firmware anterior no conoce ni el modo ni el VPD", () => {
    expect(tieneVpd(CONSIGNAS_DE_FABRICA)).toBe(true);
    expect(tieneVpd(ANTERIOR)).toBe(false);
    expect(motivos({ humedad: { modo: "vpd", vpd_objetivo_kpa: 0.8 } }, ANTERIOR).length).toBeGreaterThan(0);
  });
});

describe("una caja sin la capacidad sigue por humedad, y la web lo dice", () => {
  const perfil: ConsignasParciales = { humedad: { objetivo_pct: 75, banda_pct: 5, modo: "vpd", vpd_objetivo_kpa: 0.8 } };

  it("cambioParaCaja le quita el modo y el VPD, y deja la humedad del perfil", () => {
    const paraAnterior = cambioParaCaja(ANTERIOR, perfil).humedad!;
    expect(paraAnterior).toMatchObject({ objetivo_pct: 75, banda_pct: 5 });
    expect(paraAnterior).not.toHaveProperty("modo");
    expect(paraAnterior).not.toHaveProperty("vpd_objetivo_kpa");
    expect(combinarYValidar(ANTERIOR, cambioParaCaja(ANTERIOR, perfil)).ok).toBe(true);
    expect(cambioParaCaja(CONSIGNAS_DE_FABRICA, perfil).humedad).toMatchObject({ modo: "vpd", vpd_objetivo_kpa: 0.8, objetivo_pct: 75 });
    // Un perfil por humedad devuelve al modo de siempre una caja que iba por VPD.
    expect(cambioParaCaja(con(POR_VPD), { humedad: { objetivo_pct: 85 } }).humedad).toMatchObject({ modo: "humedad" });
  });

  it("el aviso nombra la humedad con la que se queda, y solo sale cuando hace falta", () => {
    const aviso = avisoSinVpd(ANTERIOR, perfil);
    expect(aviso).toContain("no regula por VPD");
    expect(aviso).toContain("75 %");
    expect(avisoSinVpd(CONSIGNAS_DE_FABRICA, perfil)).toBeNull();
    expect(avisoSinVpd(ANTERIOR, { humedad: { objetivo_pct: 75 } })).toBeNull();
  });

  it("el simulador de un firmware anterior no lo anuncia, lo rechaza y no da el objetivo", async () => {
    const sim = await arrancarSimulador({ nombre: "caja1", host: "127.0.0.1", reloj: false, sinHumedadVpd: true });
    try {
      const cliente = new ClienteEstacion(`127.0.0.1:${sim.puerto}`);
      expect((await cliente.info()).capacidades).not.toContain(CAPACIDADES.humedad_vpd);
      const consignas = await cliente.consignas();
      expect(tieneVpd(consignas)).toBe(false);
      expect((await cliente.funciones()).ciclo?.noche.humedad).not.toHaveProperty("modo");
      expect((await cliente.estado()).humedad_objetivo).toBeUndefined();
      await expect(cliente.cambiarConsignas(POR_VPD)).rejects.toThrow();
      // Lo que la web le manda de un perfil por VPD sí lo acepta: su humedad.
      const nuevas = await cliente.cambiarConsignas(cambioParaCaja(consignas, perfil));
      expect(nuevas.humedad.objetivo_pct).toBe(75);
    } finally {
      await sim.parar();
    }
  });
});

describe("el simulador", () => {
  const caja = (cambio: ConsignasParciales, opciones: Partial<OpcionesSimulador> = {}) => {
    const e = new EstacionSimulada({ nombre: "caja1", aleatorio: () => 0.5, ...opciones });
    e.aplicarConsignas(con(cambio, e.consignas));
    return e;
  };
  const pasar = (e: EstacionSimulada, segundos: number, clima: object | null, mira: (s: ReturnType<EstacionSimulada["estado"]>) => void = () => {}) => {
    for (let i = 0; i < segundos; i++) {
      if (clima) Object.assign(e, clima);
      e.paso(1);
      mira(e.estado());
    }
    return e.estado();
  };

  it("anuncia la capacidad y, por humedad, el objetivo es la consigna", () => {
    const e = new EstacionSimulada({ nombre: "caja1" });
    expect(e.info().capacidades).toContain(CAPACIDADES.humedad_vpd);
    e.paso(1);
    expect(e.estado().humedad_objetivo).toEqual({ modo: "humedad", objetivo_pct: 90, motivo: "consigna", vpd_objetivo_kpa: null, temperatura_c: null });
  });

  it("con el mismo VPD regula con una humedad distinta a 18, 22 y 27 °C", () => {
    for (const [t, hr] of [
      [18, 61.2],
      [22, 69.7],
      [27, 77.6],
    ]) {
      const e = caja(POR_VPD);
      const s = pasar(e, 5, { temperatura_c: t, humedad_pct: hr - 10 });
      expect(s.humedad_objetivo).toMatchObject({ modo: "vpd", motivo: "vpd", vpd_objetivo_kpa: 0.8 });
      expect(s.humedad_objetivo!.objetivo_pct!).toBeCloseTo(hr, 0);
      expect(s.actuadores.atomizador_a.encendido).toBe(true);
      // Dentro de la banda de siempre, alrededor de la equivalente, no hace falta niebla.
      const f = caja(POR_VPD);
      expect(pasar(f, 5, { temperatura_c: t, humedad_pct: hr + 1 }).actuadores.atomizador_a.encendido).toBe(false);
    }
  });

  it("un salto de temperatura no mueve el objetivo de golpe", () => {
    const e = caja(POR_VPD);
    pasar(e, 5, { temperatura_c: 18, humedad_pct: 61 });
    const alSaltar = pasar(e, 1, { temperatura_c: 27, humedad_pct: 61 }).humedad_objetivo!.objetivo_pct!;
    expect(alSaltar).toBeLessThan(63);
    const alCabo = pasar(e, VPD_SUAVIZADO_S * 6, { temperatura_c: 27, humedad_pct: 61 }).humedad_objetivo!.objetivo_pct!;
    expect(alCabo).toBeGreaterThan(77);
  });

  it("sin SHT45 no hay objetivo y la niebla se apaga", () => {
    const e = caja(POR_VPD);
    expect(pasar(e, 5, { temperatura_c: 22, humedad_pct: 50 }).actuadores.atomizador_a.encendido).toBe(true);
    e.fallar("sht45", true);
    const s = pasar(e, 30, null);
    expect(s.humedad_objetivo).toMatchObject({ modo: "vpd", objetivo_pct: null, motivo: "fallo_sensor" });
    expect(s.actuadores.atomizador_a).toMatchObject({ encendido: false, motivo: "fallo_sensor" });
    expect(s.actuadores.atomizador_b.encendido).toBe(false);
  });

  it("respeta el tiempo máximo y la pausa de la niebla", () => {
    const e = caja({ ...POR_VPD, tiempos_maximos: { atomizadores_s: 60, pausa_s: 60 } });
    // Niebla seguida, sin ráfagas ni autoajuste: lo que corta es el tiempo máximo.
    e.aplicarAjustes({ ...e.ajustes, atomizadores_autoajuste: false }, { atomizadores_rafaga_s: 60, atomizadores_reposo_s: 0 });
    let seguido = 0;
    let mayor = 0;
    let bloqueado = 0;
    pasar(e, 300, { temperatura_c: 22, humedad_pct: 40 }, (s) => {
      seguido = s.actuadores.atomizador_a.encendido ? seguido + 1 : 0;
      mayor = Math.max(mayor, seguido);
      if (s.actuadores.atomizador_a.motivo === "tiempo_maximo") bloqueado++;
    });
    expect(mayor).toBeGreaterThan(50);
    expect(mayor).toBeLessThanOrEqual(61);
    expect(bloqueado).toBeGreaterThanOrEqual(58);
  });

  it("con el lazo apagado no hay objetivo", () => {
    const e = caja({ humedad: { modo: "vpd", vpd_objetivo_kpa: 0.8, regular: false } });
    expect(pasar(e, 3, { temperatura_c: 22, humedad_pct: 40 }).humedad_objetivo).toMatchObject({ objetivo_pct: null, motivo: "sin_regular" });
  });

  it("volver al firmware anterior deja la humedad de siempre, y al nuevo vuelve el VPD", () => {
    const carpeta = mkdtempSync(join(tmpdir(), "setops-vpd-"));
    try {
      const archivoConsignas = join(carpeta, "consignas.json");
      const nueva = new EstacionSimulada({ nombre: "caja1", archivoConsignas });
      nueva.aplicarConsignas(con({ humedad: { objetivo_pct: 85, modo: "vpd", vpd_objetivo_kpa: 0.8 } }, nueva.consignas));
      const vieja = new EstacionSimulada({ nombre: "caja1", archivoConsignas, sinHumedadVpd: true });
      expect(vieja.consignas.humedad).toMatchObject({ objetivo_pct: 85 });
      expect(tieneVpd(vieja.consignas)).toBe(false);
      expect(new EstacionSimulada({ nombre: "caja1", archivoConsignas }).consignas.humedad).toMatchObject({ modo: "vpd", vpd_objetivo_kpa: 0.8 });
    } finally {
      rmSync(carpeta, { recursive: true });
    }
  });
});

describe("el objetivo efectivo en la web", () => {
  it("consignasEfectivas cambia la humedad objetivo por la del estado, solo en modo vpd", () => {
    const c = con(POR_VPD);
    const estado = { humedad_objetivo: { modo: "vpd" as const, objetivo_pct: 69.7, motivo: "vpd", vpd_objetivo_kpa: 0.8, temperatura_c: 22 } };
    expect(consignasEfectivas(c, estado).humedad.objetivo_pct).toBe(69.7);
    expect(c.humedad.objetivo_pct).toBe(90);
    expect(consignasEfectivas(c, { humedad_objetivo: { ...estado.humedad_objetivo, objetivo_pct: null, motivo: "fallo_sensor" } })).toBe(c);
    expect(consignasEfectivas(c, {})).toBe(c);
    expect(consignasEfectivas(null, estado)).toBeNull();
  });

  it("dice a cuánto equivale y por qué se ha recortado", () => {
    const base = { modo: "vpd" as const, vpd_objetivo_kpa: 0.8, temperatura_c: 22 };
    expect(textoMotivoObjetivo({ ...base, objetivo_pct: 69.7, motivo: "vpd" })).toBe("Regula por VPD de 0,8 kPa: a 22 °C equivale a un 69,7 % de humedad");
    expect(textoMotivoObjetivo({ ...base, objetivo_pct: 94, motivo: "limite_maximo" })).toContain("lo más que se puede pedir");
    expect(textoMotivoObjetivo({ ...base, objetivo_pct: 83, motivo: "humedad_maxima" })).toContain("HR máxima");
    expect(textoMotivoObjetivo({ ...base, objetivo_pct: null, temperatura_c: null, motivo: "fallo_sensor" })).toContain("la niebla está apagada");
    expect(textoMotivoObjetivo({ modo: "humedad", objetivo_pct: 90, motivo: "consigna", vpd_objetivo_kpa: null, temperatura_c: null })).toBeNull();
    expect(textoMotivoObjetivo(undefined)).toBeNull();
  });

  it("el histórico guarda la humedad con la que la caja regula, y el formulario sigue con la guardada", async () => {
    const sim = await arrancarSimulador({ nombre: "caja1", host: "127.0.0.1", reloj: false });
    try {
      sim.estacion.conHistorial = false;
      sim.estacion.aplicarConsignas(con(POR_VPD, sim.estacion.consignas));
      const { estacion } = guardarEstacion(sim.estacion.info(), `127.0.0.1:${sim.puerto}`, "manual", db);
      let reloj = Date.UTC(2026, 11, 1, 10);
      const recolector = new Recolector({ db, ahora: () => reloj });
      for (let i = 0; i < 8; i++) {
        Object.assign(sim.estacion, { temperatura_c: 22 });
        sim.estacion.paso(10);
        await recolector.vuelta();
        reloj += 10_000;
      }
      const vivo = recolector.vivo(estacion.id)!;
      const efectivo = vivo.estado!.humedad_objetivo!.objetivo_pct!;
      expect(efectivo).toBeGreaterThan(60);
      expect(efectivo).toBeLessThan(80);
      expect(vivo.consignas!.humedad.objetivo_pct).toBe(efectivo);
      expect(consignasPuestas(vivo)!.humedad).toMatchObject({ objetivo_pct: 90, modo: "vpd", vpd_objetivo_kpa: 0.8 });
      const filas = db.prepare("SELECT hr_objetivo_pct FROM lecturas ORDER BY ts").all() as { hr_objetivo_pct: number }[];
      expect(filas.length).toBeGreaterThan(0);
      expect(filas.at(-1)!.hr_objetivo_pct).toBeLessThan(80);
      expect(filas.at(-1)!.hr_objetivo_pct).toBeGreaterThan(60);
    } finally {
      await sim.parar();
    }
  });
});

describe("formulario y perfiles", () => {
  const html = (c: Consignas) =>
    renderToStaticMarkup(createElement(FormularioConsignas, { estacionId: 1, consignas: c, perfiles: [] })).split("</form>")[0];

  it("la casilla solo sale si la caja regula por VPD, y el campo solo con ella marcada", () => {
    expect(html(CONSIGNAS_DE_FABRICA)).toContain(`name="${RUTA_POR_VPD}"`);
    expect(html(CONSIGNAS_DE_FABRICA)).not.toContain(`name="${RUTA_VPD_OBJETIVO}"`);
    expect(html(con(POR_VPD))).toContain(`name="${RUTA_VPD_OBJETIVO}"`);
    expect(html(ANTERIOR)).not.toContain("por_vpd");
    expect(html(ANTERIOR)).not.toContain("vpd_objetivo_kpa");
  });

  it("avisa junto al campo de que por debajo de 0,3 kPa no es fiable, y dice que es el VPD del aire", () => {
    expect(VPD_POCO_FIABLE_KPA).toBe(0.3);
    expect(avisoVpdBajo("0,2")).toContain("0,3 kPa");
    expect(avisoVpdBajo("0,3")).toBeNull();
    expect(avisoVpdBajo("")).toBeNull();
    const bajo = html(con({ humedad: { modo: "vpd", vpd_objetivo_kpa: 0.2 } }));
    expect(bajo).toContain("data-vpd-bajo");
    expect(bajo).toContain("data-vpd-equivale");
    expect(bajo).toContain("Es el VPD del aire");
    expect(html(con(POR_VPD))).not.toContain("data-vpd-bajo");
    expect(html(con(POR_VPD))).toMatch(/61 % a 18 °C, 70 % a 22 °C, 78 % a 27 °C/);
  });

  it("marcar la casilla sin el VPD objetivo da el error en su campo; con él, manda el modo", () => {
    const valores = { ...valoresDesde(CONSIGNAS_DE_FABRICA), [RUTA_POR_VPD]: "si" };
    const sin = validarFormulario(CONSIGNAS_DE_FABRICA, valores);
    expect(sin.ok).toBe(false);
    expect(JSON.stringify(sin)).toContain("vpd_objetivo_kpa");
    const leido = leerValores({ ...valores, [RUTA_VPD_OBJETIVO]: "0,8" });
    expect(leido.cambio.humedad).toMatchObject({ modo: "vpd", vpd_objetivo_kpa: 0.8 });
    expect(validarFormulario(CONSIGNAS_DE_FABRICA, { ...valores, [RUTA_VPD_OBJETIVO]: "0,8" }).ok).toBe(true);
  });

  it("un perfil lo guarda de día y de noche, viaja en su archivo y uno por humedad no lleva modo", () => {
    const { tiempos_maximos: _, ...dia } = con({ humedad: { objetivo_pct: 75, modo: "vpd", vpd_objetivo_kpa: 0.8 } });
    void _;
    expect(validarPerfil(dia).ok).toBe(true);
    const { perfil } = guardarPerfil("Tropical", dia, db);
    const leido = listarPerfiles(db).find((p) => p.id === perfil.id)!;
    expect(leido.consignas.humedad).toMatchObject({ objetivo_pct: 75, modo: "vpd", vpd_objetivo_kpa: 0.8 });
    const archivo = JSON.stringify(leerArchivoPerfiles(JSON.stringify(archivoDePerfiles([leido]))));
    expect(archivo).toContain('"modo":"vpd"');
    expect(archivo).toContain('"vpd_objetivo_kpa":0.8');

    const { tiempos_maximos: __, ...porHumedad } = CONSIGNAS_DE_FABRICA;
    void __;
    const otro = guardarPerfil("De siempre", porHumedad, db).perfil;
    expect(listarPerfiles(db).find((p) => p.id === otro.id)!.consignas.humedad).not.toHaveProperty("modo");
    // Sin su VPD objetivo, un perfil por VPD no vale.
    expect(validarPerfil({ ...dia, humedad: { ...dia.humedad, vpd_objetivo_kpa: null } }).ok).toBe(false);
  });

  it("el formulario de perfil ofrece la casilla de día y de noche, y avisa de las cajas que no lo hacen", () => {
    const texto = renderToStaticMarkup(createElement(FormularioPerfil, { inicial: valoresDeFabrica() }));
    expect(texto).toContain(`name="${RUTA_POR_VPD}"`);
    expect(texto).toContain(`name="noche.${RUTA_POR_VPD}"`);
    expect(texto).toContain(`name="${RUTA_VPD_OBJETIVO}"`);
    expect(texto).toContain("el perfil pone su HR objetivo");
  });
});

describe("los resúmenes de una línea dicen el VPD y no solo la humedad de reserva", () => {
  const VPD = "VPD 0,8 kPa (HR 75 % de reserva)";
  const { tiempos_maximos: _tiempos, ...dia } = con({ humedad: { objetivo_pct: 75, banda_pct: 5, modo: "vpd", vpd_objetivo_kpa: 0.8 } });
  void _tiempos;
  const noche = { activa: true, dia_desde_min: 480, noche_desde_min: 1200, consignas: sinVpd(dia) };
  const perfil = { id: "propio:1", nombre: "Tropical", descripcion: "", propio: true, consignas: dia, noche, luz: null };

  it("textoHumedad: por VPD, por humedad y sin regular", () => {
    expect(textoHumedad(dia)).toBe(VPD);
    expect(textoHumedad(dia, false)).toBe(VPD);
    expect(textoHumedad(sinVpd(dia))).toBe("HR 75 ± 5 %");
    expect(textoHumedad(sinVpd(dia), false)).toBe("HR 75 %");
    // Con el modo por humedad, un VPD guardado no cuenta.
    expect(textoHumedad({ humedad: { ...dia.humedad, modo: "humedad" } })).toBe("HR 75 ± 5 %");
    expect(textoHumedad({ humedad: { ...dia.humedad, regular: false } })).toBe("HR sin regular");
  });

  it("perfiles y recetas, aclimatación, panel de consignas y el selector de perfil", () => {
    expect(textoConsignas(dia)).toMatch(/^VPD 0,8 kPa \(HR 75 % de reserva\) · CO₂ máx\. /);
    expect(textoValores(dia)).toContain(`${VPD}, `);
    const datos = { estacion: { nombre: "caja1", nombre_red: "caja1", capacidades: [], plazas: 1, tiene_token: false }, estado: null, funciones: null, calladas: 0, loPide: false };
    expect(resumenSeccion("consignas", { ...datos, consignas: con({ humedad: { objetivo_pct: 75, modo: "vpd", vpd_objetivo_kpa: 0.8 } }) })).toContain(`${VPD} · `);
    const formulario = renderToStaticMarkup(createElement(FormularioConsignas, { estacionId: 1, consignas: CONSIGNAS_DE_FABRICA, perfiles: [perfil] }));
    expect(formulario).toContain(`Tropical: ${VPD}`);
  });

  it("el ciclo y la aclimatación, en una caja que no regula por VPD, dicen la humedad que se le pone", () => {
    const tramo = { tramo: "dia" as const, inicio: 0, fin: 3600 };
    const comun = { estacion_id: 1, cultivo_id: 1, cultivo_nombre: "Orquídeas", perfil, aplicado: true, manual: false, fallo: null };
    const ciclo = { ...comun, tramo } as unknown as EstadoCiclo;
    const aclimatacion = { ...comun, id: 1, origen_nombre: "", plan: { dias: 6, cada_h: 24 }, inicio: 0, paso: 1, dia: 1, pasos: 6, hoy: perfil, tramo: null, siguiente_s: 86_400, final_s: 432_000, saltando: false, en_placa: false } as unknown as EstadoAclimatacion;
    const html = (conVpd: boolean) => [
      renderToStaticMarkup(createElement(CicloDiaNoche, { ciclo, zona: "UTC", conVpd })),
      renderToStaticMarkup(createElement(Aclimatacion, { aclimatacion, zona: "UTC", ahora_s: 0, conVpd })),
    ];
    for (const h of html(true)) expect(h).toContain(VPD);
    for (const h of html(false)) {
      expect(h).toContain("HR 75 ± 5 %");
      expect(h).not.toContain("kPa");
    }
  });
});
