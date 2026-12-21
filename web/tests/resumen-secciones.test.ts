// Los resúmenes de los paneles del acordeón de «Configuración» de una estación
// (src/lib/resumen-secciones.ts): el valor actual con lo que ya tiene el contexto y, si no lo
// tiene, lo que hay dentro.

import { describe, expect, it } from "vitest";
import { CAPACIDADES, type Consignas, type EstadoEstacion, type FuncionesEstacion } from "@/lib/api-estacion/tipos";
import { resumenSeccion, type DatosResumen } from "@/lib/resumen-secciones";

const consignas = {
  humedad: { objetivo_pct: 90, banda_pct: 3 },
  co2: { maximo_ppm: 800 },
  temperatura: { objetivo_c: 21.5, banda_c: 1 },
} as Consignas;

const funciones: FuncionesEstacion = {
  luz: { encender_min: 8 * 60, apagar_min: 20 * 60 },
  recirculacion: { periodo_s: 1800, duracion_s: 60, con_niebla: false },
  rellenado: { max_s: 30, pausa_s: 600, rellenados_dia_max: 1 },
};

function estado({ calentador = true, flotador, sonda }: { calentador?: boolean; flotador?: boolean; sonda?: boolean }): EstadoEstacion {
  return {
    actuadores: { calentador: { instalado: calentador } },
    sensores: {
      ...(flotador === undefined ? {} : { deposito: { instalado: flotador, ok: flotador ? true : null } }),
      ...(sonda ? { sustrato: { temperatura_c: 22, ok: true, edad_s: 1 } } : {}),
    },
  } as unknown as EstadoEstacion;
}

function datos(cambios: Partial<DatosResumen> = {}, capacidades: string[] = []): DatosResumen {
  return {
    estacion: { nombre: "caja1", nombre_red: "caja1", capacidades, plazas: 1, tiene_token: false },
    estado: null,
    consignas: null,
    funciones: null,
    calladas: 0,
    loPide: false,
    ...cambios,
  };
}

describe("resúmenes de los paneles de Configuración", () => {
  it("consignas: humedad, CO₂ y temperatura; sin leer, lo que hay dentro", () => {
    expect(resumenSeccion("consignas", datos({ consignas }))).toBe("HR 90 % · CO₂ 800 ppm · 21,5 °C");
    expect(resumenSeccion("consignas", datos())).toBe("humedad, CO₂, temperatura y tiempos máximos");
  });

  it("luz, aire y bomba: solo lo que tiene la caja, con sus valores", () => {
    const todas = [CAPACIDADES.luz, CAPACIDADES.recirculacion, CAPACIDADES.rellenado];
    expect(resumenSeccion("funciones", datos({ funciones }, todas))).toBe("luz de 08:00 a 20:00 · aire 60 s cada 30 min · bomba hasta 1 llenado al día");
    expect(resumenSeccion("funciones", datos({ funciones }, [CAPACIDADES.luz]))).toBe("luz de 08:00 a 20:00");
    expect(resumenSeccion("funciones", datos({}, todas))).toBe("horario de la luz, recirculación y bomba de rellenado");
  });

  it("plazas, alertas calladas, nombre y token", () => {
    expect(resumenSeccion("plazas", datos())).toBe("1 plaza");
    expect(resumenSeccion("plazas", datos({ estacion: { ...datos().estacion, plazas: 3 } }))).toBe("3 plazas");
    expect(resumenSeccion("alertas-caja", datos())).toBe("avisa de todo");
    expect(resumenSeccion("alertas-caja", datos({ calladas: 1 }))).toBe("1 callada");
    expect(resumenSeccion("alertas-caja", datos({ calladas: 2 }))).toBe("2 calladas");
    expect(resumenSeccion("nombre", datos())).toBe("caja1");
    expect(resumenSeccion("nombre", datos({ estacion: { ...datos().estacion, nombre: "Despensa" } }))).toBe("Despensa · en la red, caja1");
    expect(resumenSeccion("token", datos({ loPide: true }))).toBe("lo pide · sin guardar");
    expect(resumenSeccion("token", datos({ estacion: { ...datos().estacion, tiene_token: true } }))).toBe("no lo pide · guardado");
  });

  it("instalación: lo que lleva la caja y lo que no, entre lo que su firmware conoce", () => {
    const opcionales = [CAPACIDADES.deposito, CAPACIDADES.sustrato];
    expect(resumenSeccion("instalacion", datos({ estado: estado({ flotador: true, sonda: true }) }, opcionales))).toBe(
      "con calentador · flotador · sonda del sustrato",
    );
    expect(resumenSeccion("instalacion", datos({ estado: estado({ flotador: false }) }, opcionales))).toBe(
      "con calentador · sin flotador ni sonda del sustrato",
    );
    expect(resumenSeccion("instalacion", datos({ estado: estado({ calentador: false, flotador: true }) }, opcionales))).toBe(
      "con flotador · sin calentador ni sonda del sustrato",
    );
    // Un firmware sin los sensores opcionales no los nombra.
    expect(resumenSeccion("instalacion", datos({ estado: estado({ calentador: false }) }))).toBe("sin calentador");
    // Sin estado: lo que hay dentro, nombrando los sensores opcionales.
    expect(resumenSeccion("instalacion", datos({}, opcionales))).toBe("calentador, altitud, CO₂, flotador del depósito y sonda del sustrato");
  });

  it("la zona de peligro dice qué hace cada una; lo que no va en el acordeón no lleva resumen", () => {
    expect(resumenSeccion("entregar", datos())).toBeTruthy();
    expect(resumenSeccion("quitar", datos())).toBeTruthy();
    expect(resumenSeccion("ahora", datos())).toBeUndefined();
  });
});
