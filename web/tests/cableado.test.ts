// Esquemas de conexión (src/lib/cableado): los datos cuadran con el firmware, el SVG y la
// tabla salen completos de ellos y docs/esquemas/ está al día.

import { existsSync, readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { CARPETA_ESQUEMAS, archivosEsquemas } from "../src/lib/cableado/archivos";
import { GPIO, I2C, VARIANTES, VARIANTES_PLANTAS, buscarBorne, configuracionDe, esVariante, esquema, type Variante } from "../src/lib/cableado/datos";
import { modeloDeFabrica } from "../src/lib/api-estacion/composicion";
import { COLORES, COLORES_CABLE, esquemaSvg } from "../src/lib/cableado/svg";
import { conexionesMarkdown, tablaConexiones } from "../src/lib/cableado/tabla";
import { leerEstilos } from "./hojas";

const RAIZ = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const IDS = VARIANTES.map((v) => v.id);
/** Las de la caja de setas: la base con algo más, siempre con sus dos sensores, sus atomizadores y su ventilador. */
const IDS_BASE = IDS.filter((id) => !(VARIANTES_PLANTAS as readonly Variante[]).includes(id));

/** Constantes `PIN_*` de config.h, leídas del archivo. */
function pinesDelFirmware(fuente = readFileSync(path.join(RAIZ, "firmware/include/config.h"), "utf8")): Map<string, number> {
  const pines = new Map<string, number>();
  for (const m of fuente.matchAll(/constexpr\s+uint8_t\s+(PIN_\w+)\s*=\s*(\d+)\s*;/g)) pines.set(m[1], Number(m[2]));
  return pines;
}

/** Los pines de los datos que no coinciden con los de un config.h. */
function pinesDistintos(firmware: Map<string, number>): string[] {
  return Object.entries(GPIO)
    .filter(([nombre, gpio]) => firmware.get(nombre) !== gpio)
    .map(([nombre]) => nombre);
}

describe("datos del cableado", () => {
  it("los GPIO coinciden con las constantes PIN_* de firmware/include/config.h", () => {
    const firmware = pinesDelFirmware();
    expect(firmware.size).toBeGreaterThanOrEqual(Object.keys(GPIO).length);
    expect(pinesDistintos(firmware)).toEqual([]);
  });

  it("la composición de fábrica (preajustes y la copia de la API) usa los pines de config.h", () => {
    const firmware = pinesDelFirmware();
    const constante = { atomizador_a: "PIN_ATOMIZADOR_A", atomizador_b: "PIN_ATOMIZADOR_B", ventilador: "PIN_VENTILADOR", calentador: "PIN_CALENTADOR" } as const;
    for (const v of IDS) {
      // Las de siempre (la luz de las cajas de plantas es una salida añadida: no tiene pin de fábrica).
      const deSiempre = configuracionDe(v).salidas.filter((s) => s.id in constante);
      expect(deSiempre, v).toHaveLength(4);
      for (const s of deSiempre) expect(s.pin, `${v}: ${s.id}`).toBe(firmware.get(constante[s.id as keyof typeof constante]));
    }
    const pulso = configuracionDe("atomizador-por-pulso").salidas;
    expect(pulso.slice(0, 2).map((s) => s.pinPulso)).toEqual([firmware.get("PIN_BOTON_ATOMIZADOR_A"), firmware.get("PIN_BOTON_ATOMIZADOR_B")]);
    // La composición de fábrica que copian la web y el simulador (api-estacion/composicion.ts).
    const fabrica = modeloDeFabrica();
    for (const s of fabrica.salidas) expect(s.pin, s.id).toBe(firmware.get(constante[s.id as keyof typeof constante]));
    expect([fabrica.sda, fabrica.scl, fabrica.deposito, fabrica.sustrato]).toEqual(
      ["PIN_I2C_SDA", "PIN_I2C_SCL", "PIN_NIVEL_DEPOSITO", "PIN_SONDA_SUSTRATO"].map((n) => firmware.get(n)),
    );
  });

  it("detecta un pin cambiado o quitado en config.h", () => {
    const config = readFileSync(path.join(RAIZ, "firmware/include/config.h"), "utf8");
    const cambiado = config.replace(/PIN_VENTILADOR = \d+/, "PIN_VENTILADOR = 14");
    expect(cambiado).not.toBe(config);
    expect(pinesDistintos(pinesDelFirmware(cambiado))).toEqual(["PIN_VENTILADOR"]);
    expect(pinesDistintos(pinesDelFirmware(config.replace("PIN_I2C_SDA", "PIN_SDA")))).toEqual(["PIN_I2C_SDA"]);
  });

  it("ningún GPIO se usa dos veces", () => {
    const numeros = Object.values(GPIO);
    expect(new Set(numeros).size).toBe(numeros.length);
    for (const id of IDS) {
      const pines = esquema(id).componentes.find((c) => c.id === "esp32")!.bornes.flatMap((b) => (b.pin ? [GPIO[b.pin]] : []));
      expect(new Set(pines).size).toBe(pines.length);
    }
  });

  it("cada borne del ESP32 con pin se rotula con su GPIO", () => {
    for (const id of IDS) {
      for (const b of esquema(id).componentes.find((c) => c.id === "esp32")!.bornes) {
        if (b.pin) expect(b.rotulo).toMatch(new RegExp(`^GPIO ${GPIO[b.pin]}\\b`));
      }
    }
  });

  it("ninguna salida de actuador usa GPIO 6–11, 34–39 ni los de arranque", () => {
    const prohibidos = new Set([6, 7, 8, 9, 10, 11, 34, 35, 36, 37, 38, 39, 0, 2, 5, 12, 15]);
    const salidas = new Set<number>();
    for (const id of IDS) {
      for (const b of esquema(id).componentes.find((c) => c.id === "esp32")!.bornes) {
        if (b.salida && b.pin) salidas.add(GPIO[b.pin]);
      }
    }
    for (const id of VARIANTES_PLANTAS) {
      const luz = configuracionDe(id).salidas.find((s) => s.funcion === "luz")!;
      expect(prohibidos.has(luz.pin), id).toBe(false);
    }
    // Las cuatro puertas y los dos contactos de botón.
    expect([...salidas].sort((a, b) => a - b)).toEqual([18, 19, 25, 26, 27, 33]);
    expect([...salidas].filter((g) => prohibidos.has(g))).toEqual([]);
  });

  it("el flotador del depósito va entre una entrada con resistencia interna a positivo y masa", () => {
    const e = esquema("sensor-deposito");
    const esp = e.componentes.find((c) => c.id === "esp32")!;
    const entrada = esp.bornes.find((b) => b.pin === "PIN_NIVEL_DEPOSITO")!;
    expect(entrada.rotulo).toBe("GPIO 32");
    // Es una entrada, no gobierna nada; y los GPIO 34–39 no tienen resistencia interna.
    expect(entrada.salida).toBeUndefined();
    expect(GPIO.PIN_NIVEL_DEPOSITO).toBeLessThan(34);
    const cables = e.conexiones.filter((c) => c.a.startsWith("flotador."));
    expect(cables.map((c) => [c.de, c.a, c.red])).toEqual([
      ["esp32.deposito", "flotador.c1", "nivel"],
      ["esp32.gnd_deposito", "flotador.c2", "gnd"],
    ]);
    // Nada del flotador toca los 5 V de las cargas.
    expect(e.conexiones.some((c) => c.red === "5v" && (c.de.startsWith("flotador.") || c.a.startsWith("flotador.")))).toBe(false);
  });

  it("la sonda del sustrato va a 3,3 V, con datos en el GPIO 4 y la resistencia entre datos y 3,3 V", () => {
    const e = esquema("sonda-sustrato");
    const esp = e.componentes.find((c) => c.id === "esp32")!;
    const datos = esp.bornes.find((b) => b.pin === "PIN_SONDA_SUSTRATO")!;
    expect(datos.rotulo).toBe("GPIO 4");
    // Solo informa: no gobierna ningún actuador.
    expect(datos.salida).toBeUndefined();
    const cables = e.conexiones.filter((c) => c.a.startsWith("sonda.") || c.a.startsWith("resistencia."));
    expect(cables.map((c) => [c.de, c.a, c.red])).toEqual([
      ["esp32.v3_sustrato", "sonda.vdd", "3v3"],
      ["esp32.sustrato", "sonda.dq", "dato"],
      ["esp32.gnd_sustrato", "sonda.gnd", "gnd"],
      ["esp32.v3_sustrato", "resistencia.r1", "3v3"],
      ["esp32.sustrato", "resistencia.r2", "dato"],
    ]);
    expect(e.componentes.find((c) => c.id === "resistencia")!.detalle).toContain("4,7 kΩ");
    // Nada de la sonda toca los 5 V de las cargas.
    const deLaSonda = (extremo: string) => extremo.startsWith("sonda.") || extremo.startsWith("resistencia.");
    expect(e.conexiones.some((c) => c.red === "5v" && (deLaSonda(c.de) || deLaSonda(c.a)))).toBe(false);
    // En el dibujo, la resistencia se une con un nudo al cable de 3,3 V y otro al de datos:
    // dos nudos más de esos colores que en la caja base (que tiene los del 3V3 y el SCL del bus).
    const nudos = (id: Variante) => esquemaSvg(id).match(/<circle[^>]*data-pieza="nudo" data-color-cable="(?:naranja|amarillo)" [^>]*r="4"\/>/g)!.length;
    expect(nudos("sonda-sustrato")).toBe(nudos("base") + 2);
  });

  it("las direcciones I²C son 0x44 (SHT45) y 0x62 (SCD40)", () => {
    expect(I2C).toEqual({ sht45: 0x44, scd40: 0x62 });
    for (const id of IDS_BASE) {
      const e = esquema(id);
      const sensores = e.componentes.filter((c) => c.tipo === "sensor");
      expect(sensores.map((s) => [s.id, s.i2c, s.detalle])).toEqual([
        ["sht45", 0x44, "I²C 0x44"],
        ["scd40", 0x62, "I²C 0x62"],
      ]);
    }
  });

  it.each(IDS)("%s: toda conexión une bornes que existen y todo borne tiene cable", (id) => {
    const e = esquema(id);
    const usados = new Set<string>();
    for (const c of e.conexiones) {
      for (const extremo of [c.de, c.a]) {
        expect(buscarBorne(e, extremo), `${extremo} (${c.etiqueta})`).not.toBeNull();
        usados.add(extremo);
      }
      expect(c.de).not.toBe(c.a);
    }
    const todos = e.componentes.flatMap((c) => c.bornes.map((b) => `${c.id}.${b.id}`));
    expect(new Set(todos).size).toBe(todos.length);
    expect(todos.filter((b) => !usados.has(b))).toEqual([]);
  });

  it.each(IDS)("%s: cada cable tiene un código único", (id) => {
    const etiquetas = esquema(id).conexiones.map((c) => c.etiqueta);
    expect(new Set(etiquetas).size).toBe(etiquetas.length);
  });

  it("las variantes se distinguen por el calentador y por los contactos de botón", () => {
    const pines = (id: Variante) =>
      esquema(id)
        .componentes.find((c) => c.id === "esp32")!
        .bornes.flatMap((b) => (b.pin ? [GPIO[b.pin]] : []))
        .sort((a, b) => a - b);
    expect(pines("base")).toEqual([21, 22, 25, 26, 27]);
    expect(pines("con-calentador")).toEqual([21, 22, 25, 26, 27, 33]);
    expect(pines("atomizador-por-pulso")).toEqual([18, 19, 21, 22, 25, 26, 27]);
    expect(pines("sensor-deposito")).toEqual([21, 22, 25, 26, 27, 32]);
    expect(pines("sonda-sustrato")).toEqual([4, 21, 22, 25, 26, 27]);
    expect(pines("con-reles-ky019")).toEqual([21, 22, 25, 26, 27, 33]);
    expect(esquema("base").componentes.some((c) => c.tipo === "calentador")).toBe(false);
    expect(esquema("con-calentador").componentes.some((c) => c.tipo === "calentador")).toBe(true);
    expect(esquema("atomizador-por-pulso").componentes.filter((c) => c.tipo === "contacto")).toHaveLength(2);
    // El flotador solo está en su variante: es opcional.
    for (const id of IDS_BASE) {
      expect(esquema(id).componentes.filter((c) => c.tipo === "flotador")).toHaveLength(id === "sensor-deposito" ? 1 : 0);
      expect(esquema(id).componentes.filter((c) => c.tipo === "sonda")).toHaveLength(id === "sonda-sustrato" ? 1 : 0);
    }
    // En todas: un MOSFET por salida, fusible, condensador y el diodo del ventilador.
    for (const id of IDS_BASE) {
      const e = esquema(id);
      const tipos = e.componentes.map((c) => c.tipo);
      expect(tipos.filter((t) => t === "mosfet")).toHaveLength(id === "con-calentador" ? 4 : id === "con-reles-ky019" ? 0 : 3);
      expect(tipos.filter((t) => t === "rele")).toHaveLength(id === "con-reles-ky019" ? 4 : 0);
      for (const t of ["fuente", "fusible", "condensador", "diodo", "ventilador"]) expect(tipos).toContain(t);
      // Los sensores van a 3V3, nunca a la borna de 5 V.
      for (const c of e.conexiones.filter((x) => x.a.endsWith(".vin"))) expect(c.de).toBe("esp32.v3");
      for (const c of e.conexiones.filter((x) => x.a.endsWith(".vdd"))) expect(c.de).toBe("esp32.v3_sustrato");
    }
    expect(esVariante("base")).toBe(true);
    expect(esVariante("propagador")).toBe(true);
    expect(esVariante("otra")).toBe(false);
    expect(esVariante(["base"])).toBe(false);
  });
});

describe("las cajas de plantas", () => {
  it("cada una lleva sus piezas y su luz, y ninguna los atomizadores", () => {
    const instaladas = (id: Variante) => configuracionDe(id).salidas.filter((s) => s.instalada).map((s) => [s.id, s.pin]);
    expect(instaladas("propagador")).toEqual([["calentador", 33], ["luz", 13]]);
    expect(instaladas("microgreens")).toEqual([["ventilador", 27], ["luz", 13]]);
    expect(instaladas("armario-plantas")).toEqual([["ventilador", 27], ["luz", 13]]);
    const sensores = (id: Variante) => esquema(id).componentes.filter((c) => c.tipo === "sensor").map((c) => c.id);
    expect(sensores("propagador")).toEqual(["sht45"]);
    expect(sensores("microgreens")).toEqual(["sht45"]);
    expect(sensores("armario-plantas")).toEqual(expect.arrayContaining(["sht45", "scd40"]));
  });

  it("solo se dibuja lo que llevan: sin placas de atomizador y con el diodo solo si hay motor", () => {
    for (const id of VARIANTES_PLANTAS) {
      const tipos = esquema(id).componentes.map((c) => c.tipo);
      expect(tipos.filter((t) => t === "mosfet"), id).toHaveLength(2);
      expect(tipos.filter((t) => t === "diodo"), id).toHaveLength(id === "propagador" ? 0 : 1);
      expect(tipos.filter((t) => t === "ventilador"), id).toHaveLength(id === "propagador" ? 0 : 1);
      expect(esquemaSvg(id), id).not.toMatch(/atomizador A|scd40: /i);
    }
  });
});

describe("esquema SVG", () => {
  it.each(IDS)("%s: es un SVG autocontenido con título, descripción y la nota de la serigrafía", (id) => {
    const svg = esquemaSvg(id);
    expect(svg.startsWith('<svg xmlns="http://www.w3.org/2000/svg"')).toBe(true);
    expect(svg).toMatch(/<title id="[\w-]+">[^<]+<\/title>/);
    expect(svg).toMatch(/<desc id="[\w-]+">[^<]+<\/desc>/);
    expect(svg).toMatch(/role="img" aria-labelledby="esquema-[\w-]+-titulo esquema-[\w-]+-desc"/);
    expect(svg).toContain("confirma la posición con la serigrafía de tu placa");
    expect(svg).toContain("Propuesta a confirmar");
    expect(svg).not.toMatch(/<script|href=|<image/);
    expect(esquemaSvg(id)).toBe(svg);
  });

  it.each(IDS)("%s: cada cable está dibujado, con su código escrito, y cada componente con sus bornes", (id) => {
    const e = esquema(id);
    const svg = esquemaSvg(id);
    const textos = [...svg.matchAll(/<text[^>]*>([^<]*)<\/text>/g)].map((m) => m[1]);
    for (const c of e.conexiones) expect(textos.filter((t) => t === c.etiqueta), c.etiqueta).toHaveLength(1);
    expect(svg.match(/<path[^>]*data-pieza="cable"/g)).toHaveLength(e.conexiones.length);
    for (const c of e.componentes) {
      expect(textos, c.nombre).toContain(c.nombre);
      for (const b of c.bornes) if (c.tipo !== "borna") expect(textos, `${c.id}.${b.id}`).toContain(b.rotulo);
    }
  });

  it.each(IDS)("%s: los cables van en tramos horizontales y verticales, dentro del dibujo", (id) => {
    const svg = esquemaSvg(id);
    const [, ancho, alto] = svg.match(/viewBox="0 0 (\d+) (\d+)"/)!.map(Number);
    for (const [, d] of svg.matchAll(/<path[^>]*data-pieza="cable"[^>]*d="([^"]+)"/g)) {
      const puntos = d.split(/[ML]/).filter(Boolean).map((p) => p.trim().split(" ").map(Number));
      expect(puntos.length).toBeGreaterThanOrEqual(2);
      puntos.forEach(([x, y], i) => {
        expect(x).toBeGreaterThan(0);
        expect(x).toBeLessThan(ancho);
        expect(y).toBeGreaterThan(0);
        expect(y).toBeLessThan(alto);
        if (i > 0) expect(x === puntos[i - 1][0] || y === puntos[i - 1][1], d).toBe(true);
      });
    }
  });

  it("los colores son variables CSS con el valor claro de los estilos como respaldo", () => {
    const css = leerEstilos();
    const svg = esquemaSvg("atomizador-por-pulso");
    const pares = [...Object.values(COLORES), ...Object.values(COLORES_CABLE)];
    for (const [nombre, respaldo] of pares) {
      // La variable existe en los estilos; que lleve al tono de su respaldo lo dice tests/paleta.test.ts.
      expect(css, nombre).toMatch(new RegExp(`\\n  ${nombre}: `));
      expect(svg).toContain(`var(${nombre}, ${respaldo})`);
    }
    // Fuera de esos respaldos, el SVG no lleva colores escritos a mano.
    const sinRespaldos = svg.replace(/var\(--[\w-]+, #[0-9a-f]{6}\)/g, "");
    expect(sinRespaldos).not.toMatch(/#[0-9a-fA-F]{3,6}\b|rgb\(/);
  });

  it("los cables se distinguen del papel en los dos temas (3:1)", () => {
    const css = leerEstilos();
    const luminancia = (hex: string) => {
      const [r, g, b] = [1, 3, 5].map((i) => {
        const v = parseInt(hex.slice(i, i + 2), 16) / 255;
        return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
      });
      return 0.2126 * r + 0.7152 * g + 0.0722 * b;
    };
    const contraste = (a: string, b: string) => {
      const [x, y] = [luminancia(a), luminancia(b)].sort((m, n) => n - m);
      return (x + 0.05) / (y + 0.05);
    };
    const par = (nombre: string) => css.match(new RegExp(`${nombre}: light-dark\\((#[0-9a-f]{6}), (#[0-9a-f]{6})\\)`))!.slice(1, 3);
    const [papelClaro, papelOscuro] = par("--papel");
    for (const [nombre] of Object.values(COLORES_CABLE)) {
      const [claro, oscuro] = par(nombre);
      expect(contraste(claro, papelClaro), `${nombre} claro`).toBeGreaterThanOrEqual(3);
      expect(contraste(oscuro, papelOscuro), `${nombre} oscuro`).toBeGreaterThanOrEqual(3);
    }
  });
});

describe("tabla de conexiones", () => {
  it.each(IDS)("%s: una fila por cable, con de, a, cable y nota", (id) => {
    const e = esquema(id);
    const filas = tablaConexiones(id);
    expect(filas).toHaveLength(e.conexiones.length);
    for (const f of filas) {
      expect(f.de).not.toBe("");
      expect(f.a).not.toBe("");
      expect(f.cable).toMatch(/^\S+ \([a-zó]+\)$/);
    }
  });

  it("nombra cada extremo por su componente y su borne", () => {
    const filas = tablaConexiones("con-calentador");
    expect(filas.find((f) => f.etiqueta === "G-C")).toMatchObject({
      de: "ESP32 DevKit · GPIO 33",
      a: "MOSFET calentador · G",
      cable: "G-C (verde)",
    });
    expect(filas.find((f) => f.etiqueta === "S-C")).toMatchObject({ de: "MOSFET calentador · S", a: "Borna GND" });
    expect(filas.find((f) => f.etiqueta === "SDA-1")).toMatchObject({ de: "ESP32 DevKit · GPIO 21 · SDA", a: "SHT45 · SDA" });
  });

  it("el markdown trae todas las variantes y avisa de que es generado", () => {
    const md = conexionesMarkdown();
    for (const v of VARIANTES) {
      expect(md).toContain(`## ${v.nombre}`);
      expect(md).toContain(`(${v.id}.svg)`);
    }
    expect(md).toContain("npm run esquemas");
    expect(md).toContain("Propuesta a confirmar");
    expect(md).toContain("| De | A | Cable | Nota |");
  });
});

describe("docs/esquemas/", () => {
  it("lo versionado es idéntico a lo que produce el generador (si falla: npm run esquemas)", () => {
    const carpeta = path.join(RAIZ, CARPETA_ESQUEMAS);
    const archivos = archivosEsquemas();
    expect(archivos.map((a) => a.nombre).sort()).toEqual(
      [
        "armario-plantas.svg",
        "atomizador-por-pulso.svg",
        "base.svg",
        "con-calentador.svg",
        "con-reles-ky019.svg",
        "conexiones.md",
        "microgreens.svg",
        "propagador.svg",
        "sensor-deposito.svg",
        "sonda-sustrato.svg",
      ].sort(),
    );
    for (const { nombre, contenido } of archivos) {
      const ruta = path.join(carpeta, nombre);
      expect(existsSync(ruta), nombre).toBe(true);
      expect(readFileSync(ruta, "utf8") === contenido, `${CARPETA_ESQUEMAS}/${nombre} no está al día`).toBe(true);
    }
    // Nada más en la carpeta: un archivo de una variante retirada no debe quedarse.
    expect(readdirSync(carpeta).sort()).toEqual(archivos.map((a) => a.nombre).sort());
  });

  it("docs/hardware.md incrusta el esquema base, enlaza las variantes y dice cómo regenerarlos", () => {
    const hardware = readFileSync(path.join(RAIZ, "docs/hardware.md"), "utf8");
    expect(hardware).toContain("](esquemas/base.svg)");
    expect(hardware).toContain("(esquemas/con-calentador.svg)");
    expect(hardware).toContain("(esquemas/atomizador-por-pulso.svg)");
    expect(hardware).toContain("(esquemas/sensor-deposito.svg)");
    expect(hardware).toContain("(esquemas/sonda-sustrato.svg)");
    for (const id of VARIANTES_PLANTAS) expect(hardware).toContain(`(esquemas/${id}.svg)`);
    expect(hardware).toContain("(esquemas/conexiones.md)");
    expect(hardware).toContain("npm run esquemas");
  });
});
