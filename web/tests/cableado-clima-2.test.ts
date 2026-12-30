// El segundo sensor de temperatura y humedad en el cableado (src/lib/cableado): el esquema, la
// lista de materiales, los pasos, el configurador y el esquema de una estación que lo declara.
// Una caja sin él no cambia en nada.

import { describe, expect, it } from "vitest";
import { CAPACIDADES, type FichaPlaca } from "@/lib/api-estacion/tipos";
import { CAMPO_CLIMA_2, CAMPO_SITIO_CLIMA_2, avisosDe, configuracionDeEstacion, leerConfigurador, parametrosDe } from "@/lib/cableado/configurador";
import { ID_CLIMA_2, VARIANTES, configuracionDe, esquemaDe, type Configuracion } from "@/lib/cableado/datos";
import { materialesDe } from "@/lib/cableado/materiales";
import { pasosDe } from "@/lib/cableado/pasos";
import { esquemaSvg, esquemaSvgDe } from "@/lib/cableado/svg";
import { tablaDe } from "@/lib/cableado/tabla";
import type { Estacion } from "@/lib/estaciones";
import { configuracionDePlaca, discrepancias, esquemaDePlaca, estadosDelEsquema, svgDePlaca } from "@/lib/esquema-placa";
import { componerPlaca, type DatosPlaca } from "@/lib/placas";
import type { EstadoVivo } from "@/lib/recolector";
import { EstacionSimulada, type OpcionesSimulador } from "../simulador/estacion-simulada";

const base = (): Configuracion => configuracionDe("base");
const con = (clima2: NonNullable<Configuracion["clima2"]>, mas: Partial<Configuracion> = {}): Configuracion => ({ ...base(), ...mas, clima2 });

describe("el segundo sensor en el esquema", () => {
  it("un SHT31: en paralelo con el bus, en la 0x45 y con ADDR a 3V3", () => {
    const e = esquemaDe(con({ modelo: "sht31" }));
    const sensor = e.componentes.find((c) => c.id === ID_CLIMA_2)!;
    expect(sensor).toMatchObject({ tipo: "sensor", nombre: "SHT31 (segundo)", detalle: "I²C 0x45 · junto al principal", i2c: 0x45 });
    expect(sensor.bornes.map((b) => b.id)).toEqual(["vin", "gnd", "sda", "scl", "addr"]);
    const suyas = e.conexiones.filter((c) => c.a.startsWith(`${ID_CLIMA_2}.`));
    expect(suyas.map((c) => [c.de, c.a, c.red, c.etiqueta])).toEqual([
      ["esp32.v3_clima_2", "clima_2.vin", "3v3", "3V3-C2"],
      ["esp32.gnd_clima_2", "clima_2.gnd", "gnd", "GND-C2"],
      ["esp32.sda_clima_2", "clima_2.sda", "sda", "SDA-C2"],
      ["esp32.scl_clima_2", "clima_2.scl", "scl", "SCL-C2"],
      ["esp32.v3_clima_2", "clima_2.addr", "3v3", "ADDR"],
    ]);
    expect(suyas.at(-1)!.nota).toMatch(/ADDR del SHT31, unido a 3V3: así contesta en la 0x45/);
    // Va a los mismos pines del bus que los otros: no gasta ninguno.
    const esp = e.componentes.find((c) => c.id === "esp32")!;
    const gpioDe = (id: string) => esp.bornes.find((b) => b.id === id)!.gpio;
    expect([gpioDe("sda_clima_2"), gpioDe("scl_clima_2")]).toEqual([gpioDe("sda"), gpioDe("scl")]);
    expect([gpioDe("sda_clima_2"), gpioDe("scl_clima_2")]).toEqual([21, 22]);
    // Las etiquetas de los cables siguen siendo únicas.
    expect(new Set(e.conexiones.map((c) => c.etiqueta)).size).toBe(e.conexiones.length);
  });

  it("un BME280 no lleva puente; fuera de la caja lo dice, y sigue los pines del bus si se mueven", () => {
    const e = esquemaDe(con({ modelo: "bme280", sitio: "exterior" }, { pines: { PIN_I2C_SDA: 16, PIN_I2C_SCL: 17 } }));
    const sensor = e.componentes.find((c) => c.id === ID_CLIMA_2)!;
    expect(sensor).toMatchObject({ nombre: "BME280 (segundo)", detalle: "I²C 0x76 · fuera de la caja", i2c: 0x76 });
    expect(sensor.bornes.map((b) => b.id)).toEqual(["vin", "gnd", "sda", "scl"]);
    expect(e.conexiones.some((c) => c.etiqueta === "ADDR")).toBe(false);
    expect(e.conexiones.find((c) => c.etiqueta === "SDA-C2")!.nota).toMatch(/Fuera de la caja lo alarga/);
    const esp = e.componentes.find((c) => c.id === "esp32")!;
    expect(esp.bornes.find((b) => b.id === "sda_clima_2")).toMatchObject({ rotulo: "GPIO 16 · SDA", gpio: 16 });
    expect(esp.bornes.find((b) => b.id === "scl_clima_2")).toMatchObject({ rotulo: "GPIO 17 · SCL", gpio: 17 });
    // Con la dirección que diga la placa.
    expect(esquemaDe(con({ modelo: "bme280", direccion: 0x77 })).componentes.find((c) => c.id === ID_CLIMA_2)!.detalle).toBe("I²C 0x77 · junto al principal");
  });

  it("se dibuja entero, con cualquier preajuste y con las demás piezas opcionales", () => {
    for (const { id } of VARIANTES) {
      for (const modelo of ["sht31", "bme280"] as const) {
        const e = esquemaDe({ ...configuracionDe(id), clima2: { modelo } });
        const svg = esquemaSvgDe(e, { id: `prueba-${id}`, titulo: "prueba", rotulo: "prueba", descripcion: "prueba" });
        expect(svg, `${id} ${modelo}`).toContain(`${modelo.toUpperCase()} (segundo)`);
        expect(svg, `${id} ${modelo}`).toContain(">SDA-C2<");
        expect(svg.includes(">ADDR<"), `${id} ${modelo}`).toBe(modelo === "sht31");
      }
    }
    const todo = esquemaDe({ ...base(), flotador: true, sonda: true, suelo: { suelo_1: 34, suelo_2: 35 }, bandeja: 13, clima2: { modelo: "sht31" } });
    expect(() => esquemaSvgDe(todo, { id: "todo", titulo: "todo", rotulo: "todo", descripcion: "todo" })).not.toThrow();
    expect(tablaDe(todo).filter((f) => f.etiqueta.endsWith("-C2") || f.etiqueta === "ADDR")).toHaveLength(5);
  });

  it("una caja sin él no cambia: ni componente, ni cables, ni bornes, ni el dibujo de los preajustes", () => {
    for (const { id } of VARIANTES) {
      const e = esquemaDe(configuracionDe(id));
      expect(e.componentes.some((c) => c.id === ID_CLIMA_2), id).toBe(false);
      expect(JSON.stringify(e), id).not.toMatch(/clima_2|C2"|ADDR/);
      expect(esquemaSvg(id), id).not.toMatch(/segundo|ADDR/);
      expect(parametrosDe(configuracionDe(id)).has(CAMPO_CLIMA_2), id).toBe(false);
    }
  });
});

describe("materiales y pasos", () => {
  it("una línea más en los sensores y un paso de montaje, y nada sin él", () => {
    const c = con({ modelo: "sht31" });
    const linea = materialesDe(c).lineas.find((l) => l.clave === "clima-2")!;
    expect(linea).toMatchObject({ grupo: "sensores", cantidad: 1, pieza: "sht31", nombre: "SHT31 (I²C 0x45), segundo sensor de temperatura y humedad" });
    expect(linea.uso).toMatch(/solo informa/);
    expect(linea.nota).toMatch(/ADDR unido a 3V3/);
    // El principal sigue en su línea, con su cantidad.
    expect(materialesDe(c).lineas.find((l) => l.clave === "sht45")).toMatchObject({ cantidad: 1 });

    const pasos = pasosDe(c);
    const paso = pasos.find((p) => p.id === "clima-2")!;
    expect(paso).toMatchObject({ grupo: "sensores", titulo: "Segundo sensor de temperatura y humedad (SHT31)" });
    expect(paso.cables).toEqual(["3V3-C2", "GND-C2", "SDA-C2", "SCL-C2", "ADDR"]);
    expect(paso.texto.join(" ")).toMatch(/SDA al GPIO 21 y SCL al GPIO 22.*ADDR a 3V3.*junto al principal.*Solo informa/s);
    expect(pasos.find((p) => p.id === "placa")!.texto.join(" ")).toMatch(/«Segundo sensor de temperatura y humedad» en SHT31 y «Dónde está» en la caja \(firmware 0\.48\.0/);
    // El paso de los dos sensores de siempre no se lleva sus cables.
    expect(pasos.find((p) => p.id === "sensores")!.cables).toEqual(pasosDe(base()).find((p) => p.id === "sensores")!.cables);

    const fuera = con({ modelo: "bme280", sitio: "exterior" });
    expect(materialesDe(fuera).lineas.find((l) => l.clave === "clima-2")).toMatchObject({ pieza: "bme280", nombre: "BME280 (I²C 0x76 o 0x77), segundo sensor de temperatura y humedad" });
    const pasoFuera = pasosDe(fuera).find((p) => p.id === "clima-2")!;
    expect(pasoFuera.cables).toEqual(["3V3-C2", "GND-C2", "SDA-C2", "SCL-C2"]);
    expect(pasoFuera.texto.join(" ")).toMatch(/0x76 o en la 0x77.*Fuera de la caja, a la sombra/s);
    expect(pasosDe(fuera).find((p) => p.id === "placa")!.texto.join(" ")).toMatch(/«Dónde está» en fuera de la caja/);

    expect(materialesDe(base()).lineas.some((l) => l.clave === "clima-2")).toBe(false);
    expect(pasosDe(base()).some((p) => p.id === "clima-2")).toBe(false);
    expect(JSON.stringify(pasosDe(base()))).not.toMatch(/[Ss]egundo sensor/);
  });

  it("los cables de más se cuentan por color", () => {
    const cuenta = (c: Configuracion) => Object.fromEntries(materialesDe(c).cables.map((k) => [k.color, k.cantidad]));
    const antes = cuenta(base());
    const despues = cuenta(con({ modelo: "sht31" }));
    expect(despues.naranja - antes.naranja).toBe(2);
    for (const color of ["negro", "azul", "amarillo"]) expect(despues[color] - antes[color], color).toBe(1);
  });
});

describe("el configurador", () => {
  const formulario = (c: Configuracion, mas: Record<string, string> = {}) => ({ ...Object.fromEntries(parametrosDe(c)), e: "2", co: "1", x0: "1", x1: "1", x2: "1", ...mas });

  it("va y vuelve por la URL, con su modelo y su sitio", () => {
    for (const clima2 of [{ modelo: "sht31" }, { modelo: "bme280", sitio: "exterior" }] as const) {
      const c = con(clima2);
      const q = parametrosDe(c);
      expect(q.get(CAMPO_CLIMA_2)).toBe(clima2.modelo);
      expect(q.get(CAMPO_SITIO_CLIMA_2)).toBe("sitio" in clima2 ? "exterior" : null);
      const leido = leerConfigurador(formulario(c));
      expect(leido.errores).toEqual([]);
      expect(leido.configuracion.clima2).toEqual(clima2);
      expect(leido.preajuste).toBeNull();
    }
    // «No lo lleva» (vacío) o un modelo que no vale de segundo: sin él. El sitio solo, tampoco.
    for (const valor of ["", "sht45", "otro"]) {
      const leido = leerConfigurador(formulario(base(), { [CAMPO_CLIMA_2]: valor, [CAMPO_SITIO_CLIMA_2]: "exterior" }));
      expect(leido.configuracion.clima2, valor).toBeUndefined();
      expect(leido.preajuste, valor).toBe("base");
    }
  });

  it("rechaza dos sensores que compartirían dirección, como la placa", () => {
    const dos = (principal: string, segundo: string) => leerConfigurador(formulario(base(), { mc: principal, [CAMPO_CLIMA_2]: segundo })).errores;
    expect(dos("sht31", "sht31")).toMatchObject([{ campo: CAMPO_CLIMA_2, mensaje: expect.stringMatching(/Dos SHT31 compartirían dirección.*BME280/) }]);
    expect(dos("bme280", "bme280")).toMatchObject([{ campo: CAMPO_CLIMA_2, mensaje: expect.stringMatching(/Dos BME280 compartirían dirección.*SHT31 con ADDR a 3V3/) }]);
    for (const [p, s] of [["sht45", "sht31"], ["sht45", "bme280"], ["sht31", "bme280"], ["bme280", "sht31"]]) expect(dos(p, s), `${p}+${s}`).toEqual([]);
  });

  it("avisa del firmware que pide y de lo que vale un BME280 de segundo", () => {
    expect(avisosDe(base()).join(" ")).not.toMatch(/segundo sensor/i);
    expect(avisosDe(con({ modelo: "sht31" })).join(" ")).toMatch(/firmware 0\.48\.0 o posterior \(capacidad «clima_2»\).*Solo informa/);
    expect(avisosDe(con({ modelo: "sht31" })).join(" ")).not.toMatch(/BME280 de segundo/);
    expect(avisosDe(con({ modelo: "bme280" })).join(" ")).toMatch(/BME280 de segundo sensor da ±3 %/);
  });
});

describe("el esquema de una estación que lo declara", () => {
  const ESTACION: Estacion = {
    id: 7,
    mac: "24:6F:28:A1:B2:C3",
    nombre: "caja1",
    nombre_red: "caja1",
    nombre_propio: false,
    direccion: "10.0.0.9",
    origen: "manual",
    version_firmware: "0.48.0",
    version_api: 1,
    hardware: "esp32-devkit-38",
    capacidades: [CAPACIDADES.placa, CAPACIDADES.clima_2],
    auth: "ninguna",
    tiene_token: false,
    tiene_clave_ota: false,
    ota_auto: false,
    plazas: 1,
    zona_id: null,
    creada_en: "2026-12-01 10:00:00",
    actualizada_en: "2026-12-01 10:00:00",
    vista_en: null,
  };
  const simulada = (opciones: Partial<OpcionesSimulador> = {}) => new EstacionSimulada({ nombre: "caja1", aleatorio: () => 0.5, ...opciones });
  const vivoDe = (estado: EstadoVivo["estado"]): EstadoVivo => ({
    estacionId: ESTACION.id,
    estado,
    consignas: null,
    ultimaRespuesta: 1_000_000,
    consignasLeidas: null,
    ultimoIntento: 1_000_000,
    error: null,
    avisoGrave: null,
  });
  function datosDe(sim: EstacionSimulada, opciones: { sinFicha?: boolean; ficha?: (f: FichaPlaca) => void } = {}): DatosPlaca {
    const ficha = opciones.sinFicha ? null : sim.placa();
    if (ficha) opciones.ficha?.(ficha);
    return componerPlaca(
      ESTACION,
      { vivo: vivoDe(sim.estado()), conexion: "conectada", ahora: 1_000_000 },
      { ficha, leida: ficha ? 1_000_000 : null, motivo: opciones.sinFicha ? "sin_capacidad" : null, error: null },
      null,
    );
  }

  it("lo dibuja con su modelo, su sitio y su dirección, y dice si responde", () => {
    const sim = simulada({ clima2: { modelo: "sht31" } });
    for (let i = 0; i < 30; i += 1) sim.paso(1);
    const datos = datosDe(sim);
    expect(configuracionDePlaca(datos)!.configuracion.clima2).toEqual({ modelo: "sht31", direccion: 0x45 });
    const dibujo = esquemaDePlaca(datos)!;
    expect(dibujo.esquema.componentes.find((c) => c.id === ID_CLIMA_2)).toMatchObject({ nombre: "SHT31 (segundo)", i2c: 0x45 });
    expect(estadosDelEsquema(datos, dibujo.esquema)[ID_CLIMA_2]).toMatchObject({ tono: "exito", texto: expect.stringMatching(/✓ responde$/) });
    expect(svgDePlaca(datos, dibujo.esquema, { enVivo: true, hora: "12:00:00" })).toContain("SHT31 (segundo)");

    // Suelto: sale en el dibujo y en lo que no cuadra, con su apartado de docs/hardware.md.
    sim.soltarClima2(true);
    for (let i = 0; i < 120; i += 1) sim.paso(1);
    const caido = datosDe(sim);
    const otro = esquemaDePlaca(caido)!;
    expect(estadosDelEsquema(caido, otro.esquema)[ID_CLIMA_2]).toMatchObject({ tono: "peligro", texto: expect.stringMatching(/✕ no responde$/) });
    const falla = discrepancias(caido).find((d) => d.clave === "sensor:clima_2")!;
    expect(falla.componente).toBe(ID_CLIMA_2);
    expect(falla.mirar.map((m) => m.href).join(" ")).toContain("hardware.md#segundo-sensor-de-temperatura-y-humedad-opcional");
    // Lo demás del esquema sigue igual: los otros sensores responden.
    expect(estadosDelEsquema(caido, otro.esquema).sht45).toMatchObject({ tono: "exito" });
  });

  it("fuera de la caja y de otro modelo; sin ficha, sale del estado", () => {
    const sim = simulada({ clima2: { modelo: "bme280", sitio: "exterior" } });
    for (let i = 0; i < 30; i += 1) sim.paso(1);
    expect(configuracionDePlaca(datosDe(sim))!.configuracion.clima2).toMatchObject({ modelo: "bme280", sitio: "exterior" });
    expect(esquemaDePlaca(datosDe(sim))!.esquema.componentes.find((c) => c.id === ID_CLIMA_2)!.detalle).toMatch(/^I²C 0x7[67] · fuera de la caja$/);
  });

  it("una estación sin él se dibuja como antes, y «Partir de mi estación» lo trae si está en la composición", () => {
    const sin = simulada();
    const datos = datosDe(sin);
    expect(configuracionDePlaca(datos)!.configuracion).not.toHaveProperty("clima2");
    expect(esquemaDePlaca(datos)!.esquema.componentes.some((c) => c.id === ID_CLIMA_2)).toBe(false);
    expect(configuracionDeEstacion({ ajustes: null, composicion: sin.composicion() })!.configuracion).not.toHaveProperty("clima2");

    const conEl = simulada({ clima2: { modelo: "bme280", sitio: "exterior" } });
    expect(configuracionDeEstacion({ ajustes: null, composicion: conEl.composicion() })!.configuracion.clima2).toEqual({ modelo: "bme280", sitio: "exterior" });
    expect(configuracionDeEstacion({ ajustes: null, composicion: simulada({ clima2: { modelo: "sht31" } }).composicion() })!.configuracion.clima2).toEqual({ modelo: "sht31" });
  });
});
