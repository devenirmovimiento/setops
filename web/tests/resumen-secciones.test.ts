// Los resúmenes de los paneles del acordeón de «Configuración» de una estación
// (src/lib/resumen-secciones.ts): el valor actual con lo que ya tiene el contexto y, si no lo
// tiene, lo que hay dentro.

import { describe, expect, it } from "vitest";
import { CAPACIDADES, type Consignas, type EstadoEstacion, type FuncionesEstacion } from "@/lib/api-estacion/tipos";
import { resumenSeccion, type DatosResumen, type DatosResumenPlaca } from "@/lib/resumen-secciones";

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
    const continua = { ...funciones, recirculacion: { ...funciones.recirculacion, continua: true } };
    expect(resumenSeccion("funciones", datos({ funciones: continua }, [CAPACIDADES.recirculacion]))).toBe("aire siempre en marcha");
    expect(resumenSeccion("funciones", datos({}, todas))).toBe("horario de la luz, recirculación y bomba de rellenado");
  });

  it("plazas, alertas calladas, nombre y token", () => {
    expect(resumenSeccion("plazas", datos())).toBe("1 plaza");
    expect(resumenSeccion("plazas", datos({ estacion: { ...datos().estacion, plazas: 3 } }))).toBe("3 plazas");
    expect(resumenSeccion("conectar-camara", datos())).toBe("sin cámara");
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

describe("resúmenes de los paneles de Placa y composición", () => {
  type Salida = DatosResumenPlaca["salidas"][number];
  const salida = (id: string, cambios: Partial<Salida> = {}): Salida => ({ id, funcion: id.startsWith("luz") ? "luz" : null, instalada: true, encendida: false, conmutador: "mosfet", ...cambios });
  const ocho = ["humedad", "calentador", "extraccion", "luz", "extra1", "extra2", "extra3", "extra4"];
  function placa(cambios: Partial<DatosResumenPlaca> = {}): DatosResumenPlaca {
    return {
      salidas: ocho.map((id, i) => salida(id, { encendida: i < 2 })),
      sensores: [
        { nombre: "SHT45", instalado: true, responde: true },
        { nombre: "SCD40", instalado: true, responde: true },
        { nombre: "Nivel del depósito", instalado: true, responde: null },
        { nombre: "Sonda del sustrato", instalado: false, responde: null },
      ],
      enVivo: true,
      cables: 38,
      ultimoCambio_s: Date.UTC(2026, 11, 11, 10, 0, 0) / 1000,
      consumo: {},
      lamparas: [],
      zona: "Europe/Madrid",
      ...cambios,
    };
  }
  const con = (p: Partial<DatosResumenPlaca> = {}, d: Partial<DatosResumen> = {}, capacidades: string[] = []) =>
    datos({ placa: placa(p), ...d }, capacidades);

  it("lámparas: de cuántas luces se ha dicho lo que dan", () => {
    expect(resumenSeccion("lamparas", con({ salidas: [salida("luz"), salida("luz_2"), salida("extra1")], lamparas: ["luz"] }))).toBe("1 de 2 lámparas con dato");
    expect(resumenSeccion("lamparas", con({ salidas: [] }))).toBe("para estimar la luz diaria (DLI)");
  });

  it("salidas: cuántas lleva y cuántas están encendidas; sin estado de ahora, solo cuántas", () => {
    expect(resumenSeccion("salidas", con())).toBe("8 salidas · 2 encendidas");
    expect(resumenSeccion("salidas", con({ salidas: [salida("humedad", { encendida: true })] }))).toBe("1 salida · 1 encendida");
    expect(resumenSeccion("salidas", con({ salidas: ocho.map((id) => salida(id)) }))).toBe("8 salidas · ninguna encendida");
    // Las que no están instaladas no cuentan.
    expect(resumenSeccion("salidas", con({ salidas: [...ocho.map((id) => salida(id)), salida("extra5", { instalada: false })] }))).toBe(
      "8 salidas · ninguna encendida",
    );
    expect(resumenSeccion("salidas", con({ enVivo: false }))).toBe("8 salidas");
    expect(resumenSeccion("salidas", con({ salidas: ocho.map((id) => salida(id, { encendida: null })) }))).toBe("8 salidas");
    expect(resumenSeccion("salidas", datos())).toBe("el pin y el estado de cada salida");
  });

  it("sensores: los que responden y los que no, entre los instalados que dan lecturas", () => {
    expect(resumenSeccion("sensores", con())).toBe("SHT45 y SCD40 responden");
    expect(
      resumenSeccion(
        "sensores",
        con({
          sensores: [
            { nombre: "SHT45", instalado: true, responde: true },
            { nombre: "SCD40", instalado: true, responde: false },
            { nombre: "Sonda del sustrato", instalado: true, responde: true },
          ],
        }),
      ),
    ).toBe("SHT45 y sonda del sustrato responden · SCD40 no responde");
    expect(resumenSeccion("sensores", con({ sensores: [{ nombre: "SHT45", instalado: null, responde: null }] }))).toBe(
      "cada sensor, su conexión y su última lectura",
    );
  });

  it("cambiar la composición: los conmutadores sin declarar, o todo declarado", () => {
    expect(resumenSeccion("piezas", con())).toBe("todo declarado");
    const sinDeclarar = ocho.map((id, i) => salida(id, { conmutador: i < 4 ? "sin_declarar" : "rele" }));
    expect(resumenSeccion("piezas", con({ salidas: sinDeclarar }))).toBe("4 sin declarar");
    // Una salida no instalada no se declara.
    expect(resumenSeccion("piezas", con({ salidas: [salida("humedad"), salida("extra1", { instalada: false, conmutador: "sin_declarar" })] }))).toBe(
      "todo declarado",
    );
    // Un firmware sin la capacidad `composicion` no dice qué conmuta cada salida.
    expect(resumenSeccion("piezas", con({ salidas: ocho.map((id) => salida(id, { conmutador: null })) }))).toBe(
      "qué lleva cada salida, sus pines y sus conmutadores",
    );
  });

  it("esquema y cambios", () => {
    expect(resumenSeccion("esquema", con())).toBe("38 cables");
    expect(resumenSeccion("esquema", con({ cables: null }))).toBe("el cableado de la estación");
    expect(resumenSeccion("cambios", con())).toBe("el último, 11 dic 2026");
    expect(resumenSeccion("cambios", con({ ultimoCambio_s: null }))).toBe("ninguno apuntado");
  });

  it("corrección del SHT45: lo que se suma, del último estado", () => {
    const sht45 = (humedad: number, temperatura: number, medido = { humedad_pct: 80, temperatura_c: 20 }) =>
      ({ sensores: { sht45: { ok: true, humedad_pct: humedad, temperatura_c: temperatura, edad_s: 1, medido } }, actuadores: {} }) as unknown as EstadoEstacion;
    const capacidad = [CAPACIDADES.correccion_sht45];
    expect(resumenSeccion("correccion", con({}, { estado: sht45(81.5, 19.7) }, capacidad))).toBe("+1,5 % · −0,3 °C");
    expect(resumenSeccion("correccion", con({}, { estado: sht45(80, 20) }, capacidad))).toBe("sin corrección");
    expect(resumenSeccion("correccion", con({}, { estado: sht45(80, 21) }, capacidad))).toBe("0 % · +1 °C");
    expect(resumenSeccion("correccion", con({}, {}, capacidad))).toBe("lo que se suma a la humedad y a la temperatura");
    expect(resumenSeccion("correccion", con({}, { estado: sht45(81.5, 19.7) }))).toBe("el firmware no la admite");
  });

  it("consumo: cuántas salidas tienen su potencia apuntada", () => {
    const consumo = Object.fromEntries(ocho.slice(0, 7).map((id) => [id, { potencia_w: 10 }]));
    expect(resumenSeccion("consumo", con({ consumo }))).toBe("7 de 8 salidas con potencia");
    expect(resumenSeccion("consumo", con({ consumo: { humedad: { potencia_w: null } } }))).toBe("0 de 8 salidas con potencia");
    expect(resumenSeccion("consumo", datos())).toBe("lo que gasta cada salida");
  });
});
