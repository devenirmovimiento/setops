import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { ClienteEstacion } from "@/lib/api-estacion/cliente";
import { CONSIGNAS_DE_FABRICA, sinRafagas, combinarYValidar } from "@/lib/api-estacion/consignas";
import {
  diferencias,
  leerValores,
  mensajeDeDetalle,
  validarFormulario,
  valoresDesde,
} from "@/lib/consignas-formulario";
import { abrirBaseDeDatos } from "@/lib/db";
import {
  PERFILES_DELICADAS,
  PERFILES_PREDEFINIDOS,
  PERFILES_VEGETALES,
  PerfilInvalido,
  eliminarPerfil,
  guardarPerfil,
  listarPerfiles,
  listarPerfilesPropios,
  validarPerfil,
} from "@/lib/perfiles";
import { arrancarSimulador } from "../simulador/estacion-simulada";

const carpetas: string[] = [];
function carpetaTemporal(): string {
  const dir = mkdtempSync(path.join(process.env.TMPDIR ?? tmpdir(), "setops-"));
  carpetas.push(dir);
  return dir;
}
afterEach(() => {
  for (const c of carpetas.splice(0)) rmSync(c, { recursive: true, force: true });
});

describe("formulario de consignas", () => {
  it("rellena el formulario con coma decimal y lo lee igual", () => {
    const valores = valoresDesde(CONSIGNAS_DE_FABRICA);
    expect(valores["temperatura.banda_c"]).toBe("1,5");
    const r = validarFormulario(CONSIGNAS_DE_FABRICA, valores);
    expect(r).toEqual({ ok: true, cambio: {}, consignas: CONSIGNAS_DE_FABRICA });
  });

  it("manda solo lo que cambia, ya redondeado al paso", () => {
    const valores = { ...valoresDesde(CONSIGNAS_DE_FABRICA), "humedad.objetivo_pct": "92.2", "co2.maximo_ppm": "900" };
    const r = validarFormulario(CONSIGNAS_DE_FABRICA, valores);
    expect(r.ok && r.cambio).toEqual({ humedad: { objetivo_pct: 92 }, co2: { maximo_ppm: 900 } });
  });

  it("rechaza lo que no es un número o está vacío sin mandar nada", () => {
    const valores = { ...valoresDesde(CONSIGNAS_DE_FABRICA), "humedad.objetivo_pct": "noventa", "co2.maximo_ppm": "" };
    const r = validarFormulario(CONSIGNAS_DE_FABRICA, valores);
    expect(r.ok).toBe(false);
    if (r.ok) return;
    expect(r.detalles).toContainEqual({ campo: "humedad.objetivo_pct", motivo: "no es un número" });
    expect(r.detalles).toContainEqual({ campo: "co2.maximo_ppm", motivo: "falta el valor" });
  });

  it("da mensajes claros para los rechazos por rango y entre campos", () => {
    const valores = {
      ...valoresDesde(CONSIGNAS_DE_FABRICA),
      "humedad.objetivo_pct": "97",
      "humedad.banda_pct": "4",
      "tiempos_maximos.calentador_s": "3600",
      "temperatura.banda_c": "0,2",
      "renovacion.duracion_s": "950",
    };
    const r = validarFormulario(CONSIGNAS_DE_FABRICA, valores);
    expect(r.ok).toBe(false);
    if (r.ok) return;
    const mensajes = r.detalles.map(mensajeDeDetalle);
    expect(mensajes).toContain("Máximo del calentador: debe estar entre 60 y 1800 s");
    expect(mensajes).toContain("Banda de temperatura: debe estar entre 0,5 y 5 °C");
    expect(mensajes).toContain("Humedad relativa: la HR objetivo + la banda debe ser como mucho 99 (es 101)");
    expect(mensajes).toContain("Duración de la renovación: debe estar entre 10 y 600 s");
  });

  it("traduce los detalles que devuelve la estación", () => {
    expect(mensajeDeDetalle({ campo: "renovacion", motivo: "duracion_s debe ser menor que periodo_s" })).toBe(
      "Renovación de aire: la duración debe ser menor que el periodo",
    );
    expect(
      mensajeDeDetalle({ campo: "renovacion.duracion_s", motivo: "no puede superar tiempos_maximos.ventilador_s" }),
    ).toBe("Duración de la renovación: no puede superar el máximo del ventilador");
    expect(mensajeDeDetalle({ campo: "humedad.objetivo", motivo: "campo desconocido" })).toBe(
      "humedad.objetivo: campo desconocido",
    );
  });

  it("diferencias ignora lo que no cambia", () => {
    expect(diferencias(CONSIGNAS_DE_FABRICA, { humedad: { objetivo_pct: 90, banda_pct: 4 } })).toEqual({
      humedad: { banda_pct: 4 },
    });
  });
});

describe("perfiles de cultivo", () => {
  it("los predefinidos son válidos y valen con los tiempos máximos de fábrica", () => {
    expect(PERFILES_PREDEFINIDOS.map((p) => p.nombre)).toEqual([
      "Incubación (colonización)",
      "Fructificación de gírgola (Pleurotus)",
      "Fructificación de shiitake (Lentinula)",
      "Fructificación de melena de león (Hericium)",
      "Fructificación de gírgola de verano (P. pulmonarius)",
      "Fructificación de seta de cardo (P. eryngii)",
      "Fructificación de gírgola rosa (P. djamor)",
      "Fructificación de gírgola amarilla (P. citrinopileatus)",
      "Fructificación de reishi (Ganoderma)",
      "Fructificación de seta de chopo (Cyclocybe aegerita)",
      ...PERFILES_VEGETALES.map((p) => p.nombre),
      ...PERFILES_DELICADAS.map((p) => p.nombre),
    ]);
    expect(new Set(PERFILES_PREDEFINIDOS.map((p) => p.id)).size).toBe(PERFILES_PREDEFINIDOS.length);
    expect(new Set(PERFILES_PREDEFINIDOS.map((p) => p.nombre)).size).toBe(PERFILES_PREDEFINIDOS.length);
    for (const p of PERFILES_PREDEFINIDOS) {
      expect(validarPerfil(p.consignas)).toEqual({ ok: true, consignas: p.consignas });
      expect(combinarYValidar(CONSIGNAS_DE_FABRICA, p.consignas).ok).toBe(true);
    }
  });

  it("guarda, sustituye por nombre y borra perfiles propios", () => {
    const db = abrirBaseDeDatos(":memory:");
    const { cambio } = leerValores(
      { ...valoresDesde(CONSIGNAS_DE_FABRICA), "humedad.objetivo_pct": "88,5" },
      ["humedad", "co2", "temperatura", "renovacion"],
    );
    const primero = guardarPerfil("  Gírgola   rosa ", cambio, db);
    expect(primero.nuevo).toBe(true);
    expect(primero.perfil).toMatchObject({ nombre: "Gírgola rosa", propio: true });
    expect(primero.perfil.consignas.humedad.objetivo_pct).toBe(88.5);

    const segundo = guardarPerfil("gírgola ROSA", { ...cambio, co2: { maximo_ppm: 950 } }, db);
    expect(segundo.nuevo).toBe(false);
    expect(listarPerfilesPropios(db)).toHaveLength(1);
    expect(listarPerfilesPropios(db)[0].consignas.co2.maximo_ppm).toBe(950);
    expect(listarPerfiles(db)).toHaveLength(PERFILES_PREDEFINIDOS.length + 1);

    expect(eliminarPerfil(Number(segundo.perfil.id.replace("propio:", "")), db)).toBe(true);
    expect(listarPerfilesPropios(db)).toEqual([]);
    db.close();
  });

  it("rechaza nombres vacíos o de un predefinido, valores fuera de rango y tiempos máximos", () => {
    const db = abrirBaseDeDatos(":memory:");
    const valido = PERFILES_PREDEFINIDOS[1].consignas;
    expect(() => guardarPerfil("  ", valido, db)).toThrow(PerfilInvalido);
    expect(() => guardarPerfil("incubación (colonización)", valido, db)).toThrow(/predefinido/);
    const fuera = (() => {
      try {
        guardarPerfil("malo", { ...valido, humedad: { objetivo_pct: 99, banda_pct: 5 } }, db);
      } catch (e) {
        return e as PerfilInvalido;
      }
    })();
    expect(fuera?.detalles.map(mensajeDeDetalle)).toContain("HR objetivo: debe estar entre 30 y 98 %");
    expect(() => guardarPerfil("con tiempos", { ...valido, tiempos_maximos: { pausa_s: 60 } }, db)).toThrow(
      PerfilInvalido,
    );
    expect(listarPerfilesPropios(db)).toEqual([]);
    db.close();
  });
});

describe("simulador: las consignas persisten como en la NVS", () => {
  it("un cambio sobrevive a reiniciar el simulador", async () => {
    const archivo = path.join(carpetaTemporal(), "nvs", "caja1.json");
    const sim = await arrancarSimulador({ nombre: "caja1", host: "127.0.0.1", reloj: false, archivoConsignas: archivo });
    const cliente = new ClienteEstacion(`127.0.0.1:${sim.puerto}`);
    expect((await cliente.consignas()).humedad.objetivo_pct).toBe(90);
    await cliente.cambiarConsignas({ humedad: { objetivo_pct: 93.5 }, co2: { maximo_ppm: 1000 } });
    // Un rechazo no toca lo guardado.
    await cliente.cambiarConsignas({ co2: { maximo_ppm: 9000 } }).catch(() => null);
    await sim.parar();
    expect(JSON.parse(readFileSync(archivo, "utf8")).co2.maximo_ppm).toBe(1000);

    const otra = await arrancarSimulador({ nombre: "caja1", host: "127.0.0.1", reloj: false, archivoConsignas: archivo });
    const leidas = await new ClienteEstacion(`127.0.0.1:${otra.puerto}`).consignas();
    expect(leidas.humedad.objetivo_pct).toBe(93.5);
    expect(leidas.co2.maximo_ppm).toBe(1000);
    expect(leidas.temperatura).toEqual(CONSIGNAS_DE_FABRICA.temperatura);
    await otra.parar();
  });

  it("con un archivo roto arranca con las de fábrica", async () => {
    const archivo = path.join(carpetaTemporal(), "caja2.json");
    writeFileSync(archivo, "{ no es json");
    const sim = await arrancarSimulador({ nombre: "caja2", host: "127.0.0.1", reloj: false, archivoConsignas: archivo });
    expect(sim.estacion.consignas).toEqual(sinRafagas(CONSIGNAS_DE_FABRICA));
    await sim.parar();
  });
});
