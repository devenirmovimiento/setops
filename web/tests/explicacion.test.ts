// Qué hace cada actuador y por qué (src/lib/explicacion.ts): una frase por cada motivo del
// contrato, con consignas (cita umbrales) y sin ellas (no los cita), y una neutra para un
// motivo que la web no conoce. También la duración compartida que usan esas frases.

import { describe, expect, it } from "vitest";
import type { Consignas, EstadoActuador, MotivoActuador } from "@/lib/api-estacion/tipos";
import { duracion } from "@/lib/duracion";
import { explicarActuador, motivoBreve, ventiladorCitaRenovacion, type ContextoExplicacion } from "@/lib/explicacion";
import { objetivoMedida } from "@/lib/portada";

const CONSIGNAS: Consignas = {
  humedad: { objetivo_pct: 90, banda_pct: 5 },
  co2: { maximo_ppm: 1000 },
  temperatura: { objetivo_c: 22, banda_c: 2 },
  renovacion: { periodo_s: 900, duracion_s: 60 },
  tiempos_maximos: { atomizadores_s: 600, ventilador_s: 900, calentador_s: 1200, pausa_s: 300 },
};

const RAFAGAS: Consignas = { ...CONSIGNAS, humedad: { ...CONSIGNAS.humedad, rafaga_s: 30, reposo_s: 45 } };

function act(motivo: MotivoActuador, p: Partial<EstadoActuador> = {}): EstadoActuador {
  return { instalado: true, encendido: false, motivo, encendido_s: 0, bloqueo_restante_s: 0, ...p };
}

function ctx(p: Partial<ContextoExplicacion> = {}): ContextoExplicacion {
  return { control: { humedad_pct: 82, temperatura_c: 18, co2_ppm: 1200 }, consignas: CONSIGNAS, ...p };
}

const sin = (p: Partial<ContextoExplicacion> = {}) => ctx({ consignas: null, ...p });

/** Ningún número de las consignas de prueba (85, 95, 20, 24, 1000, 900, 15 min…) en la frase. */
function sinUmbrales(frase: string) {
  expect(frase).not.toMatch(/\b(85|95|90|20|24|22|1000|900|600|1200)\b|15 min|60 s|45 s|30 s/);
}

describe("duracion", () => {
  it("dos unidades como mucho, sin la segunda si es cero", () => {
    expect(duracion(0)).toBe("0 s");
    expect(duracion(40)).toBe("40 s");
    expect(duracion(60)).toBe("1 min");
    expect(duracion(725)).toBe("12 min 5 s");
    expect(duracion(29 * 60)).toBe("29 min");
    expect(duracion(3600)).toBe("1 h");
    expect(duracion(3 * 3600 + 20 * 60 + 59)).toBe("3 h 20 min");
    expect(duracion(48 * 3600)).toBe("2 d");
    expect(duracion(52 * 3600)).toBe("2 d 4 h");
  });

  it("redondea y no da negativos", () => {
    expect(duracion(59.6)).toBe("1 min");
    expect(duracion(-5)).toBe("0 s");
  });
});

describe("explicarActuador", () => {
  describe("bajo_consigna", () => {
    it("atomizador por debajo de la franja: valor, umbral y hasta dónde sube", () => {
      const e = explicarActuador("atomizador_a", act("bajo_consigna", { encendido: true, encendido_s: 40 }), ctx());
      expect(e).toEqual({
        frase: "Nebulizando desde hace 40 s: la humedad (82 %) está por debajo de 85 %; para al llegar a 95 %",
        tono: "activo",
      });
    });

    it("con la histéresis, ya por encima del umbral de abajo, no dice «por debajo»", () => {
      const e = explicarActuador(
        "atomizador_b",
        act("bajo_consigna", { encendido: true, encendido_s: 90 }),
        ctx({ control: { humedad_pct: 88, temperatura_c: 22, co2_ppm: 800 } }),
      );
      expect(e.frase).toBe("Nebulizando desde hace 1 min 30 s hasta que la humedad (88 %) llegue a 95 %");
    });

    it("con ráfagas dice cuánto dura la ráfaga y lo que lleva", () => {
      const e = explicarActuador("atomizador_a", act("bajo_consigna", { encendido: true, encendido_s: 12 }), ctx({ consignas: RAFAGAS }));
      expect(e.frase).toBe("Nebulizando una ráfaga de 30 s (lleva 12 s): la humedad (82 %) está por debajo de 85 %; para al llegar a 95 %");
    });

    it("calentador", () => {
      const e = explicarActuador("calentador", act("bajo_consigna", { encendido: true, encendido_s: 300 }), ctx());
      expect(e.frase).toBe("Calentando desde hace 5 min: la temperatura (18 °C) está por debajo de 20 °C; para al llegar a 24 °C");
    });

    it("sin consignas no cita umbrales", () => {
      const e = explicarActuador("atomizador_a", act("bajo_consigna", { encendido: true, encendido_s: 40 }), sin());
      expect(e.frase).toBe("Nebulizando desde hace 40 s: la humedad (82 %) está por debajo de su consigna");
      sinUmbrales(e.frase);
    });

    it("sin lectura no inventa el valor", () => {
      const e = explicarActuador(
        "calentador",
        act("bajo_consigna", { encendido: true }),
        sin({ control: { humedad_pct: null, temperatura_c: null, co2_ppm: null } }),
      );
      expect(e.frase).toBe("Calentando: la temperatura está por debajo de su consigna");
    });
  });

  describe("en_consigna", () => {
    it("atomizador y calentador en su franja", () => {
      const hr = ctx({ control: { humedad_pct: 90, temperatura_c: 22, co2_ppm: 800 } });
      expect(explicarActuador("atomizador_a", act("en_consigna"), hr)).toEqual({
        frase: "Parado: la humedad está en su franja (85–95 %)",
        tono: "normal",
      });
      expect(explicarActuador("calentador", act("en_consigna"), hr).frase).toBe(
        "Parado: la temperatura está en su franja (20–24 °C)",
      );
    });

    it("por encima de la franja lo dice con el valor", () => {
      const e = explicarActuador("atomizador_a", act("en_consigna"), ctx({ control: { humedad_pct: 97, temperatura_c: 22, co2_ppm: 800 } }));
      expect(e.frase).toBe("Parado: la humedad (97 %) está por encima de su franja (85–95 %)");
    });

    it("ventilador: CO₂ por debajo del máximo y cada cuánto renueva", () => {
      expect(explicarActuador("ventilador", act("en_consigna"), ctx()).frase).toBe(
        "Parado: el CO₂ está por debajo de su máximo (1000 ppm); renueva el aire 1 min cada 15 min",
      );
    });

    it("sin consignas", () => {
      for (const id of ["atomizador_a", "calentador", "ventilador"]) {
        const e = explicarActuador(id, act("en_consigna"), sin());
        expect(e.frase).toMatch(/^Parado: .* en consigna$/);
        sinUmbrales(e.frase);
      }
    });
  });

  describe("reposo (ráfagas)", () => {
    it("con consignas dice cuánto espera", () => {
      expect(explicarActuador("atomizador_a", act("reposo"), ctx({ consignas: RAFAGAS }))).toEqual({
        frase: "En reposo entre ráfagas: espera 45 s a que la niebla se reparta antes de volver a medir la humedad",
        tono: "normal",
      });
    });

    it("sin consignas", () => {
      const e = explicarActuador("atomizador_a", act("reposo"), sin());
      expect(e.frase).toBe("En reposo entre ráfagas: espera a que la niebla se reparta antes de volver a medir la humedad");
      sinUmbrales(e.frase);
    });
  });

  describe("renovacion", () => {
    it("con consignas, cuánto dura y cada cuánto", () => {
      expect(explicarActuador("ventilador", act("renovacion", { encendido: true }), ctx())).toEqual({
        frase: "Renovando el aire 1 min; lo hace cada 15 min",
        tono: "activo",
      });
      expect(explicarActuador("ventilador", act("renovacion", { encendido: true, encendido_s: 20 }), ctx()).frase).toBe(
        "Renovando el aire 1 min (lleva 20 s); lo hace cada 15 min",
      );
    });

    it("sin consignas", () => {
      const e = explicarActuador("ventilador", act("renovacion", { encendido: true, encendido_s: 20 }), sin());
      expect(e.frase).toBe("Renovando el aire desde hace 20 s: es la renovación periódica");
    });
  });

  describe("co2_alto", () => {
    it("por encima del máximo: valor, máximo y dónde para", () => {
      expect(explicarActuador("ventilador", act("co2_alto", { encendido: true, encendido_s: 120 }), ctx())).toEqual({
        frase: "Ventilando desde hace 2 min: el CO₂ (1200 ppm) pasa del máximo de 1000 ppm; para por debajo de 900 ppm",
        tono: "activo",
      });
    });

    it("con la histéresis, ya por debajo del máximo", () => {
      const e = explicarActuador(
        "ventilador",
        act("co2_alto", { encendido: true, encendido_s: 120 }),
        ctx({ control: { humedad_pct: 90, temperatura_c: 22, co2_ppm: 950 } }),
      );
      expect(e.frase).toBe("Ventilando desde hace 2 min hasta que el CO₂ (950 ppm) baje de 900 ppm");
    });

    it("sin consignas", () => {
      const e = explicarActuador("ventilador", act("co2_alto", { encendido: true, encendido_s: 120 }), sin());
      expect(e.frase).toBe("Ventilando desde hace 2 min: el CO₂ (1200 ppm) está por encima de su máximo");
    });
  });

  describe("tiempo_maximo", () => {
    it("bloqueado, con lo que queda y el máximo de su consigna", () => {
      expect(explicarActuador("calentador", act("tiempo_maximo", { bloqueo_restante_s: 200 }), ctx())).toEqual({
        frase: "Bloqueado 3 min 20 s: llegó a su tiempo máximo encendido (20 min) y descansa por seguridad",
        tono: "alerta",
      });
    });

    it("sin consignas ni bloqueo", () => {
      const e = explicarActuador("atomizador_a", act("tiempo_maximo"), sin());
      expect(e.frase).toBe("Parado: llegó a su tiempo máximo encendido");
      expect(e.tono).toBe("alerta");
    });
  });

  describe("sin_efecto", () => {
    it("atomizador: la pista del depósito", () => {
      expect(explicarActuador("atomizador_a", act("sin_efecto", { bloqueo_restante_s: 29 * 60 }), ctx())).toEqual({
        frase: "Bloqueado 29 min: llegó a su tiempo máximo sin subir la humedad (¿depósito vacío?)",
        tono: "alerta",
      });
    });

    it("calentador, y sin consignas sale igual (no cita umbrales)", () => {
      const e = explicarActuador("calentador", act("sin_efecto", { bloqueo_restante_s: 600 }), sin());
      expect(e.frase).toBe("Bloqueado 10 min: llegó a su tiempo máximo sin subir la temperatura (¿calentador sin corriente o caja abierta?)");
    });
  });

  describe("sin_agua", () => {
    it("dice qué falta y que vuelve solo, con consignas o sin ellas", () => {
      for (const c of [ctx(), sin()]) {
        const e = explicarActuador("atomizador_a", act("sin_agua"), c);
        expect(e).toEqual({
          frase: "Apagado: el flotador no detecta agua en el depósito; al rellenarlo vuelve solo en medio minuto",
          tono: "alerta",
        });
        sinUmbrales(e.frase);
      }
    });

    it("si tapa una pausa de seguridad, lo dice", () => {
      expect(explicarActuador("atomizador_b", act("sin_agua", { bloqueo_restante_s: 180 }), ctx()).frase).toBe(
        "Apagado: el flotador no detecta agua en el depósito; al rellenarlo vuelve solo en medio minuto; después sigue bloqueado 3 min por seguridad",
      );
    });
  });

  describe("sobretemperatura", () => {
    it("a mano: dice el techo y que vuelve solo al bajar", () => {
      for (const c of [ctx(), sin()]) {
        expect(explicarActuador("calentador", act("sobretemperatura"), c)).toEqual({
          frase: "Apagado aunque está encendido a mano: la temperatura pasa de 35 °C; vuelve a encender solo al bajar de 34 °C",
          tono: "alerta",
        });
      }
      expect(motivoBreve("calentador", { motivo: "sobretemperatura", instalado: true })).toBe("más de 35 °C");
    });

    it("en una prueba de esa salida, lo dice", () => {
      const prueba = { activa: true, actuador: "calentador", restante_s: 3 };
      expect(explicarActuador("calentador", act("sobretemperatura"), ctx({ prueba })).frase).toBe(
        "Apagado: la temperatura pasa de 35 °C y la prueba no lo enciende por seguridad; podrá encender por debajo de 34 °C",
      );
    });
  });

  describe("pausa", () => {
    it("con lo que queda de pausa y un bloqueo tapado", () => {
      const pausa = { activa: true, restante_s: 600 };
      expect(explicarActuador("atomizador_a", act("pausa"), ctx({ pausa }))).toEqual({
        frase: "Parado por la pausa de mantenimiento; vuelve en unos 10 min",
        tono: "detenido",
      });
      expect(explicarActuador("atomizador_a", act("pausa", { bloqueo_restante_s: 120 }), sin({ pausa })).frase).toBe(
        "Parado por la pausa de mantenimiento; vuelve en unos 10 min; después sigue bloqueado 2 min por seguridad",
      );
    });

    it("sin el grupo pausa", () => {
      expect(explicarActuador("ventilador", act("pausa"), sin()).frase).toBe("Parado por la pausa de mantenimiento");
    });
  });

  it("fuera_de_servicio, con y sin consignas", () => {
    for (const c of [ctx(), sin()]) {
      expect(explicarActuador("calentador", act("fuera_de_servicio"), c)).toEqual({
        frase: "Fuera de servicio: la caja no regula nada",
        tono: "detenido",
      });
    }
  });

  describe("prueba", () => {
    const prueba = { activa: true, actuador: "ventilador", restante_s: 4 };
    it("encendido, con lo que queda", () => {
      expect(explicarActuador("ventilador", act("prueba", { encendido: true }), ctx({ prueba }))).toEqual({
        frase: "Encendido por la prueba de salida (quedan 4 s)",
        tono: "activo",
      });
    });

    it("apagado entre repeticiones, y sin grupo prueba no dice lo que queda", () => {
      expect(explicarActuador("ventilador", act("prueba"), sin({ prueba })).frase).toBe(
        "Apagado entre repeticiones de la prueba de salida (quedan 4 s)",
      );
      expect(explicarActuador("ventilador", act("prueba"), sin()).frase).toBe("Apagado entre repeticiones de la prueba de salida");
    });
  });

  describe("fallo_sensor", () => {
    it("atomizador y calentador: apagados por seguridad, con el sensor", () => {
      expect(explicarActuador("atomizador_a", act("fallo_sensor"), ctx())).toEqual({
        frase: "Apagado por seguridad: falla el SHT45, que mide la humedad",
        tono: "alerta",
      });
      expect(explicarActuador("calentador", act("fallo_sensor"), sin()).frase).toBe(
        "Apagado por seguridad: falla el SHT45, que mide la temperatura",
      );
    });

    it("ventilador: sigue con la renovación", () => {
      expect(explicarActuador("ventilador", act("fallo_sensor"), ctx()).frase).toBe(
        "Parado entre renovaciones porque no hay lectura de CO₂ del SCD40: solo renueva el aire 1 min cada 15 min",
      );
      const e = explicarActuador("ventilador", act("fallo_sensor"), sin());
      expect(e.frase).toBe("Parado entre renovaciones porque no hay lectura de CO₂ del SCD40: solo hace la renovación periódica");
      sinUmbrales(e.frase);
    });

    it("con el diagnóstico del bus I²C, la causa es el cableado", () => {
      const fallos = [
        { sensor: "bus", codigo: "bus_scl_sin_subida", mensaje: "El SCL (GPIO22) no tiene nada conectado", desde_s: 20 },
        { sensor: "sht45", codigo: "sin_respuesta", mensaje: "", desde_s: 5 },
      ];
      expect(explicarActuador("atomizador_a", act("fallo_sensor"), ctx({ fallos })).frase).toBe(
        "Apagado por seguridad: no contesta ningún sensor y falla el bus I²C (mira su aviso)",
      );
      expect(explicarActuador("ventilador", act("fallo_sensor"), sin({ fallos })).frase).toMatch(/falla el bus I²C/);
    });
  });

  it("no_instalado y sin_control", () => {
    expect(explicarActuador("calentador", act("no_instalado", { instalado: false }), ctx())).toEqual({
      frase: "No está instalado en esta caja",
      tono: "detenido",
    });
    expect(explicarActuador("atomizador_a", act("sin_control"), sin())).toEqual({
      frase: "Apagado: este firmware no tiene lazo de control",
      tono: "detenido",
    });
  });

  it("un motivo desconocido da una frase neutra con el motivo tal cual", () => {
    expect(explicarActuador("ventilador", act("motivo_del_futuro"), ctx())).toEqual({
      frase: "Apagado (motivo «motivo_del_futuro»)",
      tono: "normal",
    });
    expect(explicarActuador("atomizador_a", act("otro_nuevo", { encendido: true, encendido_s: 5 }), sin()).frase).toBe(
      "Encendido desde hace 5 s (motivo «otro_nuevo»)",
    );
    // Un actuador que la web no conoce, con un motivo conocido, tampoco rompe.
    expect(explicarActuador("ventilador_interior", act("en_consigna"), ctx()).frase).toMatch(/^Parado/);
    expect(explicarActuador("bomba", act("en_consigna"), ctx()).frase).toBe("Parado: no hace falta");
  });

  it("todos los motivos del contrato tienen frase propia, no la neutra", () => {
    const motivos: MotivoActuador[] = [
      "en_consigna",
      "bajo_consigna",
      "reposo",
      "renovacion",
      "co2_alto",
      "tiempo_maximo",
      "sin_efecto",
      "sin_agua",
      "sobretemperatura",
      "pausa",
      "prueba",
      "fuera_de_servicio",
      "fallo_sensor",
      "no_instalado",
      "sin_control",
    ];
    for (const motivo of motivos) {
      const id = motivo === "renovacion" || motivo === "co2_alto" ? "ventilador" : "atomizador_a";
      const encendido = ["bajo_consigna", "renovacion", "co2_alto", "prueba"].includes(motivo);
      for (const c of [ctx(), sin()]) {
        expect(explicarActuador(id, act(motivo, { encendido }), c).frase).not.toContain("motivo «");
      }
    }
  });
});

describe("ventiladorCitaRenovacion", () => {
  it("solo cuando la frase del ventilador ya dice cada cuánto renueva", () => {
    expect(ventiladorCitaRenovacion(act("en_consigna"), CONSIGNAS)).toBe(true);
    expect(ventiladorCitaRenovacion(act("renovacion", { encendido: true }), CONSIGNAS)).toBe(true);
    expect(ventiladorCitaRenovacion(act("co2_alto", { encendido: true }), CONSIGNAS)).toBe(false);
    expect(ventiladorCitaRenovacion(act("pausa"), CONSIGNAS)).toBe(false);
    expect(ventiladorCitaRenovacion(act("en_consigna"), null)).toBe(false);
    expect(ventiladorCitaRenovacion(undefined, CONSIGNAS)).toBe(false);
  });
});

describe("objetivoMedida", () => {
  it("objetivo ± banda, o el máximo del CO₂; nada sin consignas", () => {
    expect(objetivoMedida("humedad", CONSIGNAS)).toBe("objetivo 90 ± 5 %");
    expect(objetivoMedida("co2", CONSIGNAS)).toBe("máx. 1000 ppm");
    expect(objetivoMedida("temperatura", { ...CONSIGNAS, temperatura: { objetivo_c: 21.5, banda_c: 1.5 } })).toBe(
      "objetivo 21,5 ± 1,5 °C",
    );
    expect(objetivoMedida("humedad", null)).toBeNull();
  });
});
