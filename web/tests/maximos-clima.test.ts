// Máximos de humedad y de temperatura que ventilan (docs/api.md, «Máximos que ventilan»,
// capacidad `maximos_clima`, firmware 0.33.0): la validación, el simulador (que los lazos no se
// peleen y que se deje de insistir cuando ventilar no baja la medida), el formulario, los
// perfiles, una caja de firmware anterior, y cómo lo enseña la web.

import type { DatabaseSync } from "node:sqlite";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { FormularioConsignas } from "@/app/componentes/formulario-consignas";
import { MotorAlertas, alertasActivas } from "@/lib/alertas";
import { ClienteEstacion, comprobarConsignas } from "@/lib/api-estacion/cliente";
import { CONSIGNAS_DE_FABRICA, cambioParaCaja, combinarYValidar, maximoDe, sinMaximos, tieneMaximos } from "@/lib/api-estacion/consignas";
import { CAPACIDADES, type Consignas, type ConsignasParciales, type EstadoActuador } from "@/lib/api-estacion/tipos";
import { validarFormulario, valoresDesde } from "@/lib/consignas-formulario";
import { abrirBaseDeDatos } from "@/lib/db";
import { guardarEstacion } from "@/lib/estaciones";
import { explicarActuador } from "@/lib/explicacion";
import { guardarLectura } from "@/lib/historico";
import { indicadorFranja } from "@/lib/medida";
import { guardarPerfil, listarPerfiles, validarPerfil } from "@/lib/perfiles";
import { archivoDePerfiles, leerArchivoPerfiles } from "@/lib/perfiles-archivo";
import { objetivoMedida } from "@/lib/portada";
import { conexionDe, type EstadoVivo } from "@/lib/recolector";
import { EstacionSimulada, arrancarSimulador, type OpcionesSimulador } from "../simulador/estacion-simulada";

const con = (cambio: ConsignasParciales, c: Consignas = CONSIGNAS_DE_FABRICA): Consignas => {
  const r = combinarYValidar(c, cambio);
  if (!r.ok) throw new Error(JSON.stringify(r.detalles));
  return r.consignas;
};
const motivos = (cambio: unknown, c: Consignas = CONSIGNAS_DE_FABRICA) => {
  const r = combinarYValidar(c, cambio);
  return r.ok ? [] : r.detalles.map((d) => `${d.campo}: ${d.motivo}`);
};
/** Sin CO₂ ni renovación: lo que ventile, es por un máximo. */
const SOLO_MAXIMOS: ConsignasParciales = { co2: { regular: false }, renovacion: { regular: false } };

let db: DatabaseSync;
beforeEach(() => void (db = abrirBaseDeDatos(":memory:")));
afterEach(() => db.close());

describe("validación", () => {
  it("de fábrica no hay; se ponen con un número y se quitan con null", () => {
    expect(maximoDe(CONSIGNAS_DE_FABRICA, "humedad")).toBeNull();
    const c = con({ humedad: { maxima_pct: 97 }, temperatura: { maxima_c: 26 } });
    expect([maximoDe(c, "humedad"), maximoDe(c, "temperatura")]).toEqual([97, 26]);
    expect(con({ humedad: { maxima_pct: null } }, c).humedad.maxima_pct).toBeNull();
    expect(motivos({ humedad: { maxima_pct: "97" } })).toEqual(["humedad.maxima_pct: debe ser un número o null"]);
  });

  it("exige la banda muerta sobre objetivo + banda, salvo con el lazo apagado", () => {
    expect(motivos({ humedad: { maxima_pct: 96.5 } })).toEqual(["humedad.maxima_pct: debe ser como mínimo objetivo_pct + banda_pct + 2 (97)"]);
    expect(motivos({ temperatura: { maxima_c: 23 } })).toEqual(["temperatura.maxima_c: debe ser como mínimo objetivo_c + banda_c + 1 (23.5)"]);
    expect(motivos({ humedad: { maxima_pct: 60, regular: false } })).toEqual([]);
  });

  it("para un firmware anterior son campos desconocidos, y el cliente no los inventa", () => {
    const vieja = sinMaximos(CONSIGNAS_DE_FABRICA);
    expect(tieneMaximos(vieja)).toBe(false);
    expect(motivos({ humedad: { maxima_pct: 97 } }, vieja)).toHaveLength(1);
    expect(tieneMaximos(comprobarConsignas(vieja))).toBe(false);
    expect(tieneMaximos(comprobarConsignas(CONSIGNAS_DE_FABRICA))).toBe(true);
    // Un perfil sin máximo lo quita donde se puede, y donde no, no manda nada.
    expect(cambioParaCaja(CONSIGNAS_DE_FABRICA, { humedad: { objetivo_pct: 80 } }).humedad).toHaveProperty("maxima_pct", null);
    expect(cambioParaCaja(vieja, { humedad: { objetivo_pct: 80 } }).humedad).not.toHaveProperty("maxima_pct");
    expect(cambioParaCaja(vieja, { humedad: { objetivo_pct: 80, maxima_pct: 97 } }).humedad).toHaveProperty("maxima_pct", 97);
  });
});

describe("el simulador", () => {
  const caja = (cambio: ConsignasParciales, opciones: Partial<OpcionesSimulador> = {}) => {
    const e = new EstacionSimulada({ nombre: "caja1", aleatorio: () => 0.5, ...opciones });
    e.aplicarConsignas(con(cambio, con(SOLO_MAXIMOS)));
    return e;
  };
  /** `segundos` pasos con el clima fijado (o con la física, sin él), mirando el estado en cada uno. */
  const pasar = (e: EstacionSimulada, segundos: number, clima: object | null, mira: (s: ReturnType<EstacionSimulada["estado"]>, i: number) => void = () => {}) => {
    for (let i = 0; i < segundos; i++) {
      if (clima) Object.assign(e, clima);
      e.paso(1);
      mira(e.estado(), i);
    }
    return e.estado();
  };

  it("pasa del máximo, ventila hasta bajar una banda y para", () => {
    const e = caja({ humedad: { maxima_pct: 97 } });
    let s = pasar(e, 60, { humedad_pct: 98, temperatura_c: 21 });
    expect(s.actuadores.ventilador).toMatchObject({ encendido: true, motivo: "humedad_alta" });
    s = pasar(e, 5, { humedad_pct: 94 });
    expect(s.actuadores.ventilador.encendido).toBe(true);
    s = pasar(e, 5, { humedad_pct: 91.5 });
    expect(s.actuadores.ventilador).toMatchObject({ encendido: false, motivo: "en_consigna" });
  });

  it("respeta el tiempo máximo y la pausa del ventilador", () => {
    const e = caja({ humedad: { maxima_pct: 97 }, tiempos_maximos: { ventilador_s: 120, pausa_s: 60 } });
    let seguido = 0;
    let mayor = 0;
    let bloqueado = 0;
    pasar(e, 400, { humedad_pct: 99 }, (s) => {
      seguido = s.actuadores.ventilador.encendido ? seguido + 1 : 0;
      mayor = Math.max(mayor, seguido);
      if (s.actuadores.ventilador.motivo === "tiempo_maximo") bloqueado++;
    });
    expect(mayor).toBeGreaterThan(100);
    expect(mayor).toBeLessThanOrEqual(121);
    expect(bloqueado).toBeGreaterThanOrEqual(58);
  });

  it("nunca nebuliza y ventila por humedad, ni calienta y ventila por calor, a la vez", () => {
    const e = caja({ humedad: { maxima_pct: 97 }, temperatura: { maxima_c: 24 }, tiempos_maximos: { pausa_s: 30 } });
    const vistos = new Set<string>();
    for (let i = 0; i < 4000; i++) {
      // Barridos de lado a lado, con períodos distintos y saltos bruscos cada poco.
      e.humedad_pct = i % 700 < 20 ? 60 : 90 + 10 * Math.sin(i / 90);
      e.temperatura_c = i % 900 < 20 ? 12 : 21 + 6 * Math.sin(i / 140);
      e.paso(1);
      const a = e.estado().actuadores;
      const m = a.ventilador.encendido ? a.ventilador.motivo : "";
      if (m) vistos.add(m);
      if (a.atomizador_a.encendido || a.atomizador_b.encendido) {
        vistos.add("niebla");
        expect(m).not.toBe("humedad_alta");
      }
      if (a.calentador.encendido) {
        vistos.add("calor");
        expect(m).not.toBe("temperatura_alta");
      }
    }
    expect([...vistos].sort()).toEqual(["calor", "humedad_alta", "niebla", "temperatura_alta"]);
  });

  it("con el aire de fuera igual de húmedo deja de insistir, lo dice y lo vuelve a intentar", () => {
    const e = caja({ humedad: { maxima_pct: 97 }, tiempos_maximos: { ventilador_s: 60, pausa_s: 30 } }, { exterior: { humedad_pct: 99 } });
    e.humedad_pct = 99;
    let s = pasar(e, 300, null);
    expect(s.actuadores.ventilador).toMatchObject({ encendido: false, motivo: "sin_efecto" });
    expect(s.actuadores.ventilador.bloqueo_restante_s).toBeGreaterThan(1500);
    expect(s.fallos).toEqual([expect.objectContaining({ sensor: "humedad_maxima", codigo: "sin_efecto" })]);
    let encendido = 0;
    s = pasar(e, 3600, null, (x) => void (encendido += Number(x.actuadores.ventilador.encendido)));
    // Un ciclo de prueba por cada media hora, no más.
    expect(encendido).toBeGreaterThan(50);
    expect(encendido).toBeLessThan(140);
    // Con el aire de fuera seco, el siguiente intento la baja y el aviso se va.
    e.exterior = { humedad_pct: 50 };
    s = pasar(e, 2000, null);
    expect(s.fallos).toEqual([]);
    expect(s.actuadores.ventilador.motivo).toBe("en_consigna");
  });

  it("con el SHT45 caído no ventila por un máximo", () => {
    const e = caja({ temperatura: { maxima_c: 26 } });
    expect(pasar(e, 30, { temperatura_c: 30 }).actuadores.ventilador).toMatchObject({ encendido: true, motivo: "temperatura_alta" });
    e.fallar("sht45", true);
    expect(pasar(e, 30, null).actuadores.ventilador).toMatchObject({ encendido: false, motivo: "fallo_sensor" });
  });

  it("anuncia la capacidad; un firmware anterior no los lee y al volver al nuevo siguen", async () => {
    const carpeta = mkdtempSync(join(tmpdir(), "setops-maximos-"));
    const sim = await arrancarSimulador({ nombre: "caja1", host: "127.0.0.1", reloj: false, sinMaximosClima: true });
    try {
      const cliente = new ClienteEstacion(`127.0.0.1:${sim.puerto}`);
      expect((await cliente.info()).capacidades).not.toContain(CAPACIDADES.maximos_clima);
      expect(tieneMaximos(await cliente.consignas())).toBe(false);
      expect((await cliente.funciones()).ciclo?.noche.humedad).not.toHaveProperty("maxima_pct");
      await expect(cliente.cambiarConsignas({ humedad: { maxima_pct: 97 } })).rejects.toThrow();

      const archivoConsignas = join(carpeta, "consignas.json");
      const nueva = new EstacionSimulada({ nombre: "caja1", archivoConsignas });
      expect(nueva.info().capacidades).toContain(CAPACIDADES.maximos_clima);
      nueva.aplicarConsignas(con({ humedad: { objetivo_pct: 85, maxima_pct: 97 } }, nueva.consignas));
      const vieja = new EstacionSimulada({ nombre: "caja1", archivoConsignas, sinMaximosClima: true });
      expect(vieja.consignas.humedad).toMatchObject({ objetivo_pct: 85 });
      expect(tieneMaximos(vieja.consignas)).toBe(false);
      expect(new EstacionSimulada({ nombre: "caja1", archivoConsignas }).consignas.humedad.maxima_pct).toBe(97);
    } finally {
      await sim.parar();
      rmSync(carpeta, { recursive: true });
    }
  });
});

describe("formulario y perfiles", () => {
  /** Solo el formulario que se aplica: el de guardar como perfil siempre los ofrece, porque un perfil vale para cualquier caja. */
  const html = (c: Consignas) =>
    renderToStaticMarkup(createElement(FormularioConsignas, { estacionId: 1, consignas: c, perfiles: [] })).split("</form>")[0];

  it("ofrece los máximos solo si la caja los conoce", () => {
    expect(html(CONSIGNAS_DE_FABRICA)).toContain('name="humedad.maxima_pct"');
    expect(html(CONSIGNAS_DE_FABRICA)).toContain('name="temperatura.maxima_c"');
    expect(html(sinMaximos(CONSIGNAS_DE_FABRICA))).not.toContain("maxima_");
  });

  it("vacío es sin máximo, y demasiado bajo dice cuánto falta", () => {
    const valores = valoresDesde(CONSIGNAS_DE_FABRICA);
    expect(valores["humedad.maxima_pct"]).toBe("");
    expect(validarFormulario(CONSIGNAS_DE_FABRICA, valores).ok).toBe(true);
    const r = validarFormulario(CONSIGNAS_DE_FABRICA, { ...valores, "humedad.maxima_pct": "95" });
    expect(r.ok).toBe(false);
    expect(JSON.stringify(r)).toContain("humedad.maxima_pct");
    expect(JSON.stringify(r)).toContain("97");
  });

  it("un perfil lo guarda de día y de noche y viaja en su archivo", () => {
    const { tiempos_maximos: _, ...dia } = con({ humedad: { maxima_pct: 97 }, temperatura: { maxima_c: 26 } });
    void _;
    const v = validarPerfil(dia);
    expect(v.ok).toBe(true);
    const { perfil } = guardarPerfil("Ventilado", dia, db);
    const leido = listarPerfiles(db).find((p) => p.id === perfil.id)!;
    expect(leido.consignas.humedad.maxima_pct).toBe(97);
    expect(leido.consignas.temperatura.maxima_c).toBe(26);
    expect(JSON.stringify(leerArchivoPerfiles(JSON.stringify(archivoDePerfiles([leido]))))).toContain('"maxima_pct":97');
  });
});

describe("lo que enseña la web", () => {
  const consignas = con({ humedad: { maxima_pct: 97 } });
  const ventilador = (p: Partial<EstadoActuador>): EstadoActuador => ({
    instalado: true,
    encendido: false,
    motivo: "en_consigna",
    encendido_s: 0,
    bloqueo_restante_s: 0,
    ...p,
  });
  const ctx = { control: { humedad_pct: 98, temperatura_c: 21, co2_ppm: 600 }, consignas };

  it("«Ahora» dice por qué ventila y por qué ha dejado de hacerlo", () => {
    expect(explicarActuador("ventilador", ventilador({ encendido: true, motivo: "humedad_alta" }), ctx).frase).toContain("la humedad (98 %) pasa del máximo de 97 %");
    const fallos = [{ sensor: "humedad_maxima", codigo: "sin_efecto", mensaje: "x", desde_s: 1 }];
    const e = explicarActuador("ventilador", ventilador({ motivo: "sin_efecto", bloqueo_restante_s: 1200 }), { ...ctx, fallos });
    expect(e.tono).toBe("alerta");
    expect(e.frase).toContain("ventilar no baja la humedad");
  });

  it("la franja lleva el máximo por encima de la banda, y el objetivo lo nombra", () => {
    const f = indicadorFranja("humedad", "Humedad", 98, "%", 0, consignas)!;
    expect(f.maximo).toBeGreaterThan(0);
    expect(f.maximo).toBeLessThanOrEqual(100);
    expect(indicadorFranja("humedad", "Humedad", 98, "%", 0, CONSIGNAS_DE_FABRICA)!.maximo).toBeNull();
    expect(objetivoMedida("humedad", consignas)).toContain("máx. 97 %");
  });

  it("alerta de que ventilar no la baja, como aviso y no como avería, y se resuelve", () => {
    const sim = new EstacionSimulada({ nombre: "caja1", aleatorio: () => 0.5 });
    const { estacion } = guardarEstacion(sim.info(), "10.0.0.9", "manual", db);
    const estado = sim.estado();
    const fallo = { sensor: "humedad_maxima", codigo: "sin_efecto", mensaje: "Ventilar no baja la humedad del máximo", desde_s: 1 };
    Object.assign(estado, { uptime_s: 86_400, fallos: [fallo], control: { humedad_pct: 94, temperatura_c: 21, co2_ppm: 600 } });
    let reloj = Date.UTC(2026, 11, 1, 10);
    const vivo: EstadoVivo = {
      estacionId: estacion.id,
      estado,
      consignas,
      ultimaRespuesta: reloj,
      consignasLeidas: null,
      ultimoIntento: reloj,
      error: null,
      avisoGrave: null,
    };
    const motor = new MotorAlertas({ db, ahora: () => reloj, env: {} });
    const media = () => {
      for (let i = 0; i < 60; i++) {
        reloj += 30_000;
        vivo.ultimaRespuesta = vivo.ultimoIntento = reloj;
        motor.evaluar([{ estacion, vivo, conexion: conexionDe(vivo, reloj) }], reloj);
      }
      return alertasActivas(estacion.id, db);
    };
    const activas = media();
    expect(activas).toHaveLength(1);
    expect(activas[0]).toMatchObject({ gravedad: "aviso" });
    expect(activas[0].titulo).toContain("ventilar no baja la humedad");
    estado.fallos = [];
    expect(media()).toEqual([]);
  });

  it("el histórico guarda el máximo de cada minuto", () => {
    const sim = new EstacionSimulada({ nombre: "caja1" });
    const { estacion } = guardarEstacion(sim.info(), "10.0.0.9", "manual", db);
    guardarLectura(estacion.id, sim.estado(), consignas, 1_800_000_000, null, db);
    expect(db.prepare("SELECT hr_maxima_pct, t_maxima_c FROM lecturas").get()).toMatchObject({ hr_maxima_pct: 97, t_maxima_c: null });
  });
});
