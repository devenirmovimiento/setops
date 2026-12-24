// El esquema de conexión de cada estación (bloque «Esquema de conexión» de «Placa y composición»): el
// generador de src/lib/cableado/ con una configuración cualquiera (la variante es un caso
// particular), el estado en vivo, las discrepancias, el enlace entre dibujo y tabla, y la
// página y el archivo SVG contra el simulador.

import { readFileSync } from "node:fs";
import type { DatabaseSync } from "node:sqlite";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CAPACIDADES, type EstadoEstacion, type FichaPlaca } from "@/lib/api-estacion/tipos";
import {
  VARIANTES,
  buscarBorne,
  configuracionDe,
  esquema,
  esquemaDe,
  montajeDe,
  type ConfiguracionFija as Configuracion,
  type IdSalida,
  type SalidaConfigurada,
} from "@/lib/cableado/datos";
import { mismoSenalado, seResalta, vecino } from "@/lib/cableado/enlace";
import { COLORES_ESTADO, esquemaSvg, esquemaSvgDe, idCable } from "@/lib/cableado/svg";
import { tablaConexiones, tablaDe } from "@/lib/cableado/tabla";
import { abrirBaseDeDatos } from "@/lib/db";
import { guardarEstacion, type Estacion } from "@/lib/estaciones";
import {
  configuracionDePlaca,
  discrepancias,
  esquemaDePlaca,
  estadoDelBus,
  estadosDelEsquema,
  idEsquema,
  svgDePlaca,
} from "@/lib/esquema-placa";
import { componerPlaca, type DatosPlaca } from "@/lib/placas";
import { Recolector, type EstadoVivo } from "@/lib/recolector";
import { EstacionSimulada, arrancarSimulador, type OpcionesSimulador, type SimuladorEnMarcha } from "../simulador/estacion-simulada";
import { leerEstilos } from "./hojas";

const compartida = vi.hoisted(() => ({ db: null as DatabaseSync | null, cookies: new Map<string, string>() }));
vi.mock("@/lib/db", async (original) => ({
  ...(await original<typeof import("@/lib/db")>()),
  db: () => compartida.db!,
}));
vi.mock("next/headers", () => ({
  cookies: async () => ({
    get: (nombre: string) =>
      compartida.cookies.has(nombre) ? { name: nombre, value: compartida.cookies.get(nombre)! } : undefined,
  }),
}));
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));
vi.mock("next/navigation", async (original) => ({
  ...(await original<typeof import("next/navigation")>()),
  usePathname: () => "/placas",
  useRouter: () => ({ refresh: () => {}, push: () => {}, replace: () => {} }),
  notFound: () => {
    throw new Error("NO_ENCONTRADA");
  },
}));

const RAIZ = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");

const MOSFET: SalidaConfigurada = { instalada: true, activoBajo: false, pwm: false };
const RELE: SalidaConfigurada = { instalada: true, activoBajo: true, pwm: false };
const NO: SalidaConfigurada = { instalada: false, activoBajo: false, pwm: false };
/** Un relé activo a nivel alto, como el KY-019: solo se sabe por el conmutador. */
const KY019: SalidaConfigurada = { instalada: true, activoBajo: false, conmutador: "rele", pwm: false };
const SSR: SalidaConfigurada = { instalada: true, activoBajo: false, conmutador: "ssr", pwm: false };

function configuracion(cambios: Partial<Omit<Configuracion, "salidas">> & { salidas?: Partial<Record<IdSalida, SalidaConfigurada>> } = {}): Configuracion {
  return {
    porPulso: false,
    flotador: false,
    sonda: false,
    ...cambios,
    salidas: { atomizador_a: MOSFET, atomizador_b: MOSFET, ventilador: MOSFET, calentador: MOSFET, ...cambios.salidas },
  };
}

/** Las configuraciones que pide la tarea y las combinaciones que más estiran el dibujo. */
const CONFIGURACIONES: Record<string, Configuracion> = {
  "sin calentador": configuracion({ salidas: { calentador: NO } }),
  "relés a nivel bajo": configuracion({ salidas: { ventilador: RELE, calentador: RELE } }),
  "relés KY-019": configuracion({ salidas: { atomizador_a: KY019, atomizador_b: KY019, ventilador: KY019, calentador: KY019 } }),
  "con SSR": configuracion({ salidas: { atomizador_a: SSR, ventilador: SSR, calentador: RELE } }),
  "todo con relés": configuracion({ salidas: { atomizador_a: RELE, atomizador_b: RELE, ventilador: RELE, calentador: RELE } }),
  "con depósito y sustrato": configuracion({ flotador: true, sonda: true }),
  "ventilador por PWM": configuracion({ salidas: { ventilador: { ...MOSFET, pwm: true, canal: 0 } } }),
  "todo a la vez": configuracion({
    porPulso: true,
    flotador: true,
    sonda: true,
    salidas: { atomizador_a: RELE, ventilador: { ...MOSFET, pwm: true, canal: 0 }, calentador: RELE },
  }),
  "solo el ventilador": configuracion({ salidas: { atomizador_a: NO, atomizador_b: NO, calentador: NO } }),
  "sin ninguna salida": configuracion({ salidas: { atomizador_a: NO, atomizador_b: NO, ventilador: NO, calentador: NO } }),
};
const NOMBRES = Object.keys(CONFIGURACIONES);

const OPCIONES = { id: "esq", titulo: "Esquema de prueba", rotulo: "Esquema de prueba", descripcion: "Descripción" };

/** Las cajas del dibujo (`rect[data-pieza="caja"]`), con sus medidas. */
function cajas(svg: string): { x: number; y: number; w: number; h: number }[] {
  return [...svg.matchAll(/<rect [^>]*data-pieza="caja" x="([\d.]+)" y="([\d.]+)" width="([\d.]+)" height="([\d.]+)"/g)].map((m) => ({
    x: Number(m[1]),
    y: Number(m[2]),
    w: Number(m[3]),
    h: Number(m[4]),
  }));
}

describe("generador con una configuración cualquiera", () => {
  it("la variante es un caso particular: la misma configuración da el mismo esquema y el mismo dibujo", () => {
    for (const v of VARIANTES) {
      const deVariante = esquema(v.id);
      const deConfiguracion = esquemaDe(configuracionDe(v.id));
      expect(deConfiguracion.componentes, v.id).toEqual(deVariante.componentes);
      expect(deConfiguracion.conexiones, v.id).toEqual(deVariante.conexiones);
      expect(tablaDe(deConfiguracion), v.id).toEqual(tablaConexiones(v.id));
      // Con las mismas opciones, el SVG es idéntico al de docs/esquemas/.
      const svg = esquemaSvg(v.id);
      const opciones = {
        id: `esquema-${v.id}`,
        titulo: /<title[^>]*>([^<]*)</.exec(svg)![1].replaceAll("&amp;", "&"),
        rotulo: `Esquema de conexión: ${v.titulo}`,
        descripcion: /<desc[^>]*>([^<]*)</.exec(svg)![1].replaceAll("&amp;", "&").replaceAll("&quot;", '"'),
      };
      expect(esquemaSvgDe(deConfiguracion, opciones), v.id).toBe(svg);
    }
  });

  it.each(NOMBRES)("%s: toda conexión une bornes que existen, todo borne tiene cable y cada cable, un código único", (nombre) => {
    const e = esquemaDe(CONFIGURACIONES[nombre]);
    const usados = new Set<string>();
    for (const c of e.conexiones) {
      for (const extremo of [c.de, c.a]) {
        expect(buscarBorne(e, extremo), `${extremo} (${c.etiqueta})`).not.toBeNull();
        usados.add(extremo);
      }
    }
    const todos = e.componentes.flatMap((c) => c.bornes.map((b) => `${c.id}.${b.id}`));
    expect(new Set(todos).size).toBe(todos.length);
    expect(todos.filter((b) => !usados.has(b))).toEqual([]);
    const etiquetas = e.conexiones.map((c) => c.etiqueta);
    expect(new Set(etiquetas).size).toBe(etiquetas.length);
  });

  it.each(NOMBRES)("%s: se dibuja entero, con los cables en ángulo recto y dentro del dibujo, y sin cajas montadas", (nombre) => {
    const e = esquemaDe(CONFIGURACIONES[nombre]);
    const svg = esquemaSvgDe(e, OPCIONES);
    expect(svg.match(/<path [^>]*data-pieza="cable"/g)).toHaveLength(e.conexiones.length);
    const textos = [...svg.matchAll(/<text[^>]*>([^<]*)<\/text>/g)].map((m) => m[1]);
    for (const c of e.conexiones) expect(textos.filter((t) => t === c.etiqueta), c.etiqueta).toHaveLength(1);
    for (const c of e.componentes) expect(textos, c.nombre).toContain(c.nombre);
    const [, ancho, alto] = svg.match(/viewBox="0 0 (\d+) (\d+)"/)!.map(Number);
    for (const [, d] of svg.matchAll(/<path [^>]*data-pieza="cable"[^>]*d="([^"]+)"/g)) {
      const puntos = d.split(/[ML]/).filter(Boolean).map((p) => p.trim().split(" ").map(Number));
      puntos.forEach(([x, y], i) => {
        expect(x > 0 && x < ancho && y > 0 && y < alto, d).toBe(true);
        if (i > 0) expect(x === puntos[i - 1][0] || y === puntos[i - 1][1], d).toBe(true);
      });
    }
    const todas = cajas(svg);
    expect(todas).toHaveLength(e.componentes.length);
    for (const [i, a] of todas.entries()) {
      expect(a.x >= 0 && a.x + a.w <= ancho && a.y + a.h <= alto).toBe(true);
      for (const b of todas.slice(i + 1)) {
        const separadas = a.x + a.w <= b.x || b.x + b.w <= a.x || a.y + a.h <= b.y || b.y + b.h <= a.y;
        expect(separadas, `${JSON.stringify(a)} con ${JSON.stringify(b)}`).toBe(true);
      }
    }
  });

  it("lo que la caja no tiene no se dibuja", () => {
    const tipos = (c: Configuracion) => esquemaDe(c).componentes.map((k) => k.tipo);
    const ids = (c: Configuracion) => esquemaDe(c).componentes.map((k) => k.id);
    expect(tipos(CONFIGURACIONES["sin calentador"])).not.toContain("calentador");
    expect(ids(CONFIGURACIONES["sin calentador"])).not.toContain("mosfet_c");
    expect(tipos(configuracion())).not.toContain("flotador");
    expect(tipos(configuracion())).not.toContain("sonda");
    expect(tipos(CONFIGURACIONES["con depósito y sustrato"])).toEqual(expect.arrayContaining(["flotador", "sonda", "resistencia"]));
    const solo = ids(CONFIGURACIONES["solo el ventilador"]);
    expect(solo).toEqual(expect.arrayContaining(["ventilador", "mosfet_v", "diodo"]));
    expect(solo.filter((id) => /^(placa|disco|mosfet)_[ab]$/.test(id))).toEqual([]);
    // Sin el ventilador tampoco va su diodo.
    expect(ids(CONFIGURACIONES["sin ninguna salida"]).filter((id) => /mosfet|diodo|ventilador|placa/.test(id))).toEqual([]);
    const pines = esquemaDe(CONFIGURACIONES["sin calentador"]).componentes[0].bornes.flatMap((b) => (b.gpio === undefined ? [] : [b.gpio]));
    expect(pines).not.toContain(33);
  });

  it("una salida activa a nivel bajo va a un módulo de relé, con la carga en NO y su alimentación", () => {
    const e = esquemaDe(CONFIGURACIONES["relés a nivel bajo"]);
    const reles = e.componentes.filter((c) => c.tipo === "rele");
    expect(reles.map((c) => [c.id, c.nombre])).toEqual([
      ["mosfet_v", "Relé ventilador"],
      ["mosfet_c", "Relé calentador"],
    ]);
    expect(reles[0].bornes.map((b) => b.rotulo)).toEqual(["IN", "VCC", "GND", "NO", "COM"]);
    // Los atomizadores siguen con su MOSFET.
    expect(e.componentes.filter((c) => c.tipo === "mosfet").map((c) => c.id)).toEqual(["mosfet_a", "mosfet_b"]);
    const filas = tablaDe(e);
    expect(filas.find((f) => f.etiqueta === "IN-V")).toMatchObject({ de: "ESP32 DevKit · GPIO 27", a: "Relé ventilador · IN" });
    expect(filas.find((f) => f.etiqueta === "IN-V")!.nota).toContain("Nivel bajo = encendido");
    expect(filas.find((f) => f.etiqueta === "NO-C")).toMatchObject({ de: "Relé calentador · NO", a: "Calentador · −" });
    expect(filas.find((f) => f.etiqueta === "NO-C")!.nota).toContain("nunca en NC");
    expect(filas.find((f) => f.etiqueta === "COM-C")).toMatchObject({ a: "Borna GND" });
    expect(filas.find((f) => f.etiqueta === "VCC-C")).toMatchObject({ de: "ESP32 DevKit · 5V", a: "Relé calentador · VCC" });
    expect(filas.find((f) => f.etiqueta === "GND-RC")).toMatchObject({ de: "ESP32 DevKit · GND", a: "Relé calentador · GND" });
    // Ni un cable de MOSFET para esas dos salidas.
    expect(filas.map((f) => f.etiqueta).filter((c) => /^[GDS]-[VC]$/.test(c))).toEqual([]);
  });

  it("lo que se dibuja lo decide el conmutador; sin él o sin declarar, la polaridad", () => {
    expect(montajeDe({ activoBajo: false, conmutador: "rele" })).toBe("rele");
    expect(montajeDe({ activoBajo: true, conmutador: "rele" })).toBe("rele");
    expect(montajeDe({ activoBajo: false, conmutador: "ssr" })).toBe("ssr");
    expect(montajeDe({ activoBajo: false, conmutador: "mosfet" })).toBe("mosfet");
    expect(montajeDe({ activoBajo: false, conmutador: "sin_declarar" })).toBe("mosfet");
    expect(montajeDe({ activoBajo: true, conmutador: "sin_declarar" })).toBe("rele");
    expect(montajeDe({ activoBajo: true })).toBe("rele");
    expect(montajeDe({ activoBajo: false })).toBe("mosfet");
  });

  it("un relé activo a nivel alto (KY-019) es un módulo de relé, con la nota de nivel alto", () => {
    const e = esquemaDe(CONFIGURACIONES["relés KY-019"]);
    const reles = e.componentes.filter((c) => c.tipo === "rele");
    expect(reles).toHaveLength(4);
    expect(reles.every((c) => c.detalle === "módulo activo a nivel alto")).toBe(true);
    expect(e.componentes.filter((c) => c.tipo === "mosfet")).toEqual([]);
    const filas = tablaDe(e);
    const entrada = filas.find((f) => f.etiqueta === "IN-V")!.nota!;
    expect(entrada).toContain("Nivel alto = encendido");
    expect(entrada).toContain("KY-019");
    expect(entrada).not.toContain("Nivel bajo");
    expect(filas.find((f) => f.etiqueta === "NO-V")!.nota).toContain("nunca en NC");
    expect(filas.find((f) => f.etiqueta === "VCC-V")).toMatchObject({ de: "ESP32 DevKit · 5V", a: "Relé ventilador · VCC" });
    expect(filas.find((f) => f.etiqueta === "DI-A")!.nota).toContain("borne NO del relé");
    // El de nivel bajo sigue con la suya.
    const bajo = tablaDe(esquemaDe(CONFIGURACIONES["relés a nivel bajo"])).find((f) => f.etiqueta === "IN-V")!.nota!;
    expect(bajo).toContain("Nivel bajo = encendido");
  });

  it("un SSR ocupa el sitio del MOSFET, con la masa de su entrada y sin alimentación", () => {
    const e = esquemaDe(CONFIGURACIONES["con SSR"]);
    const ssr = e.componentes.find((c) => c.id === "mosfet_v")!;
    expect(ssr).toMatchObject({ tipo: "rele", nombre: "SSR ventilador" });
    expect(ssr.bornes.map((b) => b.rotulo)).toEqual(["IN +", "IN −", "OUT +", "OUT −"]);
    const filas = tablaDe(e);
    expect(filas.find((f) => f.etiqueta === "OUT-V")).toMatchObject({ de: "SSR ventilador · OUT +", a: "Ventilador · −" });
    expect(filas.find((f) => f.etiqueta === "GND-RV")).toMatchObject({ de: "ESP32 DevKit · GND", a: "SSR ventilador · IN −" });
    expect(filas.find((f) => f.etiqueta === "GND-OV")).toMatchObject({ a: "Borna GND" });
    expect(filas.find((f) => f.etiqueta === "VCC-V")).toBeUndefined();
    expect(filas.find((f) => f.etiqueta === "DI-A")!.nota).toContain("salida + del SSR");
    // Y se dibuja: cada cable sale en el SVG con su código.
    const svg = esquemaSvgDe(e, { ...OPCIONES, marcas: true });
    for (const c of ["IN-V", "GND-RV", "OUT-V", "GND-OV", "IN-A", "VCC-C"]) expect(svg).toContain(`data-cable="${c}"`);
  });

  it("el ventilador por PWM lo dice en su pin y en la nota de su puerta", () => {
    const e = esquemaDe(CONFIGURACIONES["ventilador por PWM"]);
    const borne = e.componentes[0].bornes.find((b) => b.id === "ventilador")!;
    expect(borne.rotulo).toBe("GPIO 27 · PWM");
    expect(e.conexiones.find((c) => c.etiqueta === "G-V")!.nota).toContain("PWM de 25 kHz (canal LEDC 0)");
    expect(esquemaDe(configuracion()).componentes[0].bornes.find((b) => b.id === "ventilador")!.rotulo).toBe("GPIO 27");
  });

  it("los pines son los de la configuración cuando no son los de fábrica", () => {
    const e = esquemaDe(configuracion({ flotador: true, pines: { PIN_VENTILADOR: 14, PIN_I2C_SDA: 16, PIN_NIVEL_DEPOSITO: 35 } }));
    const rotulos = e.componentes[0].bornes.map((b) => b.rotulo);
    expect(rotulos).toEqual(expect.arrayContaining(["GPIO 14", "GPIO 16 · SDA", "GPIO 22 · SCL", "GPIO 35", "GPIO 25"]));
    expect(rotulos).not.toContain("GPIO 27");
  });
});

describe("SVG con estado y marcas", () => {
  const e = esquemaDe(CONFIGURACIONES["con depósito y sustrato"]);

  it("escapa todo texto que llega de fuera", () => {
    const malo = `caja <script>alert("x")</script> & "comillas"`;
    const svg = esquemaSvgDe(e, {
      id: "esq",
      titulo: malo,
      rotulo: malo,
      descripcion: malo,
      notas: [malo],
      marcas: true,
      estados: { sht45: { texto: malo, tono: "exito", explicacion: malo } },
      bus: { lineas: [malo, malo], tono: "aviso" },
    });
    expect(svg).not.toMatch(/<script|<\/script/);
    expect(svg).not.toContain('"comillas"');
    expect(svg).toContain("caja &lt;script&gt;alert(&quot;x&quot;)&lt;/script&gt; &amp; &quot;comillas&quot;");
    // Sigue siendo un SVG bien formado: tantas etiquetas abiertas como cerradas.
    for (const etiqueta of ["g", "text", "title", "desc"]) {
      expect(svg.match(new RegExp(`<${etiqueta}[ >]`, "g"))!.length, etiqueta).toBe(svg.match(new RegExp(`</${etiqueta}>`, "g"))!.length);
    }
  });

  it("es una imagen con título y descripción, y sin nada enfocable ni enlaces dentro", () => {
    const svg = esquemaSvgDe(e, { ...OPCIONES, marcas: true });
    expect(svg).toMatch(/role="img" aria-labelledby="esq-titulo esq-desc"/);
    expect(svg).toContain('<title id="esq-titulo">Esquema de prueba</title>');
    expect(svg).not.toMatch(/tabindex|<a |href=|<script/);
  });

  it("con marcas, cada cable lleva su id, su código y lo que une, y cada componente, el suyo", () => {
    const svg = esquemaSvgDe(e, { ...OPCIONES, marcas: true });
    e.conexiones.forEach((c, i) => {
      const [de, a] = [c.de.split(".")[0], c.a.split(".")[0]];
      expect(svg, c.etiqueta).toContain(`id="${idCable("esq", i)}" data-cable="${c.etiqueta}" data-de="${de}" data-a="${a}" data-texto="Cable ${c.etiqueta}: de `);
      // Trazado y rótulo: dos elementos con el mismo código.
      expect(svg.split(`data-cable="${c.etiqueta}" `).length - 1, c.etiqueta).toBe(2);
    });
    for (const c of e.componentes) expect(svg, c.id).toContain(`<g data-componente="${c.id}" data-tipo="${c.tipo}" data-texto="${c.nombre}`);
    // Sin marcas (docs/esquemas/ y /referencia/cableado), nada de eso.
    expect(esquemaSvgDe(e, OPCIONES)).not.toMatch(/data-(?:cable|de|a|texto|componente|tipo|resaltado)=|:target| id="esq-c/);
  });

  it("el estado va con texto y símbolo en el sitio del detalle, y el bus, en su recuadro", () => {
    const svg = esquemaSvgDe(e, {
      ...OPCIONES,
      marcas: true,
      estados: {
        sht45: { texto: "0x44 ✓ responde", tono: "exito" },
        scd40: { texto: "0x62 ✕ no responde", tono: "peligro" },
        ventilador: { texto: "● encendido al 60 %", tono: "exito", explicacion: "Renueva el aire." },
      },
      bus: { lineas: ["! responden 0x3C, 0x44", "SDA en el GPIO 21"], tono: "aviso" },
    });
    expect(svg).toMatch(/<rect [^>]*data-tono="exito"/);
    expect(svg).toContain(">0x62 ✕ no responde</text>");
    expect(svg).toContain(">● encendido al 60 %</text>");
    expect(svg).toContain("<title>Ventilador: ● encendido al 60 %. Renueva el aire.</title>");
    // El detalle fijo del sensor deja su sitio al estado; el de quien no tiene estado sigue.
    expect(svg).not.toContain(">I²C 0x44</text>");
    expect(svg).toContain(">Fuente de 5 V</text>");
    expect(svg).toContain(">Bus I²C</text>");
    expect(svg).toContain(">! responden 0x3C, 0x44</text>");
    expect(svg).toMatch(/<rect [^>]*data-tono="aviso"/);
    expect(svg).toMatch(/<rect [^>]*data-tono="peligro"/);
  });

  it("los tonos del estado son variables de los estilos, con su valor claro de respaldo", () => {
    const css = leerEstilos();
    const svg = esquemaSvgDe(e, { ...OPCIONES, estados: { sht45: { texto: "✓", tono: "exito" } } });
    for (const [nombre, respaldo] of Object.values(COLORES_ESTADO)) {
      // La variable existe en los estilos; que lleve al tono de su respaldo lo dice tests/paleta.test.ts.
      expect(css, nombre).toMatch(new RegExp(`\\n  ${nombre}: `));
      expect(svg).toContain(`var(${nombre}, ${respaldo})`);
    }
    expect(svg.replace(/var\(--[\w-]+, #[0-9a-f]{6}\)/g, "")).not.toMatch(/#[0-9a-fA-F]{3,6}\b|rgb\(/);
  });
});

describe("enlace entre el dibujo y la tabla", () => {
  const cable = { cable: "G-V", de: "esp32", a: "mosfet_v" };

  it("un cable señalado resalta todo lo que lleva su código y los dos componentes que une", () => {
    const senalado = { cable: "G-V" };
    const extremos = { de: "esp32", a: "mosfet_v" };
    expect(seResalta(senalado, cable, extremos)).toBe(true);
    expect(seResalta(senalado, { cable: "D-V", de: "mosfet_v", a: "ventilador" }, extremos)).toBe(false);
    expect(seResalta(senalado, { componente: "mosfet_v" }, extremos)).toBe(true);
    expect(seResalta(senalado, { componente: "esp32" }, extremos)).toBe(true);
    expect(seResalta(senalado, { componente: "ventilador" }, extremos)).toBe(false);
    // Sin saber qué une (no está en el dibujo), solo el cable.
    expect(seResalta(senalado, { componente: "esp32" })).toBe(false);
  });

  it("un componente señalado se resalta con todos los cables que salen de él o llegan a él", () => {
    const senalado = { componente: "mosfet_v" };
    expect(seResalta(senalado, { componente: "mosfet_v" })).toBe(true);
    expect(seResalta(senalado, { componente: "esp32" })).toBe(false);
    expect(seResalta(senalado, cable)).toBe(true);
    expect(seResalta(senalado, { cable: "D-V", de: "mosfet_v", a: "ventilador" })).toBe(true);
    expect(seResalta(senalado, { cable: "5V-V", de: "borna_5v", a: "ventilador" })).toBe(false);
    expect(seResalta(null, cable)).toBe(false);
  });

  it("con las flechas se da la vuelta a la lista", () => {
    const orden = ["a", "b", "c"];
    expect(vecino(orden, -1, 1)).toBe(0);
    expect(vecino(orden, -1, -1)).toBe(2);
    expect(vecino(orden, 2, 1)).toBe(0);
    expect(vecino(orden, 0, -1)).toBe(2);
    expect(vecino(orden, 1, 1)).toBe(2);
    expect(vecino([], -1, 1)).toBe(-1);
    expect(mismoSenalado({ cable: "x" }, { cable: "x" })).toBe(true);
    expect(mismoSenalado({ cable: "x" }, { componente: "x" })).toBe(false);
    expect(mismoSenalado(null, null)).toBe(true);
    expect(mismoSenalado(null, { cable: "x" })).toBe(false);
  });
});

function vivoDe(estado: EstadoEstacion | null, ultimaRespuesta: number | null = 1_000_000): EstadoVivo {
  return {
    estacionId: 1,
    estado,
    consignas: null,
    ultimaRespuesta: estado ? ultimaRespuesta : null,
    consignasLeidas: null,
    ultimoIntento: ultimaRespuesta,
    error: null,
  };
}

const ESTACION: Estacion = {
  id: 1,
  mac: "24:6F:28:A1:B2:C3",
  nombre: "caja1",
  nombre_red: "caja1",
  nombre_propio: false,
  direccion: "192.168.1.50",
  origen: "manual",
  version_firmware: "0.19.0",
  version_api: 1,
  hardware: "esp32-devkit-38",
  capacidades: [CAPACIDADES.placa],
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

function simulada(opciones: Partial<OpcionesSimulador> = {}): EstacionSimulada {
  return new EstacionSimulada({ nombre: "caja1", aleatorio: () => 0.5, ...opciones });
}

function avanzar(estacion: EstacionSimulada, segundos: number): void {
  for (let i = 0; i < segundos; i += 1) estacion.paso(1);
}

/** Los datos de «Placas» de una estación simulada, con su ficha retocada si hace falta. */
function datosDe(
  sim: EstacionSimulada,
  opciones: { ficha?: (f: FichaPlaca) => void; sinFicha?: boolean; conexion?: "conectada" | "desconectada"; sinEstado?: boolean } = {},
): DatosPlaca {
  const ficha = opciones.sinFicha ? null : sim.placa();
  if (ficha) opciones.ficha?.(ficha);
  const conexion = opciones.conexion ?? "conectada";
  return componerPlaca(
    ESTACION,
    { vivo: vivoDe(opciones.sinEstado ? null : sim.estado()), conexion, ahora: 1_000_000 },
    { ficha, leida: ficha ? 1_000_000 : null, motivo: opciones.sinFicha ? "sin_capacidad" : conexion === "desconectada" ? "desconectada" : null, error: null },
    null,
  );
}

describe("configuración de una estación", () => {
  it("sale de su ficha: salidas instaladas, polaridad, PWM, opcionales y pines", () => {
    const sim = simulada({
      conCalentador: false,
      sensorDeposito: true,
      sondaSustrato: true,
      salidasActivasBajo: ["atomizador_b"],
      conmutadores: { atomizador_a: "mosfet", atomizador_b: "rele", ventilador: "mosfet" },
    });
    const conf = configuracionDePlaca(datosDe(sim))!;
    expect(conf.supuestos).toEqual([]);
    expect(conf.configuracion.salidas).toMatchObject({
      atomizador_a: { instalada: true, activoBajo: false, pwm: false },
      atomizador_b: { instalada: true, activoBajo: true },
      ventilador: { instalada: true, activoBajo: false, pwm: true, canal: 0 },
      calentador: { instalada: false },
    });
    expect(conf.configuracion).toMatchObject({ flotador: true, sonda: true, porPulso: false });
    expect(conf.configuracion.pines).toMatchObject({ PIN_I2C_SDA: 21, PIN_I2C_SCL: 22, PIN_VENTILADOR: 27, PIN_NIVEL_DEPOSITO: 32, PIN_SONDA_SUSTRATO: 4 });
    const dibujo = esquemaDePlaca(datosDe(sim))!;
    const ids = dibujo.esquema.componentes.map((c) => c.id);
    expect(ids).toEqual(expect.arrayContaining(["flotador", "sonda", "ventilador", "placa_a"]));
    expect(ids).not.toContain("calentador");
    expect(dibujo.esquema.componentes.find((c) => c.id === "mosfet_b")!.tipo).toBe("rele");
    expect(dibujo.pinesPropios).toEqual([]);
    expect(dibujo.filas).toHaveLength(dibujo.esquema.conexiones.length);
  });

  it("los contactos de botón (atomizador por pulso) y los pines que no son de fábrica salen de la ficha", () => {
    const datos = datosDe(simulada({ conmutadores: { ventilador: "mosfet" } }), {
      ficha: (f) => {
        f.salidas.ventilador.pin = 14;
        f.pines_reservados.push({ pin: 18, uso: "boton_atomizador_a" }, { pin: 23, uso: "boton_atomizador_b" });
      },
    });
    const dibujo = esquemaDePlaca(datos)!;
    expect(dibujo.esquema.configuracion.salidas.some((s) => s.pinPulso !== null)).toBe(true);
    expect(dibujo.esquema.componentes.filter((c) => c.tipo === "contacto")).toHaveLength(2);
    expect(dibujo.pinesPropios).toEqual(["GPIO 23 (de fábrica, el 19)", "GPIO 14 · PWM (de fábrica, el 27)"]);
  });

  it("un KY-019 declarado se dibuja como relé aunque sea activo a nivel alto", () => {
    const sim = simulada({ conmutadores: { atomizador_a: "rele", atomizador_b: "rele", ventilador: "rele", calentador: "rele" } });
    const conf = configuracionDePlaca(datosDe(sim))!;
    expect(conf.supuestos).toEqual([]);
    expect(conf.configuracion.salidas.ventilador).toMatchObject({ activoBajo: false, conmutador: "rele", pwm: false });
    const dibujo = esquemaDePlaca(datosDe(sim))!;
    expect(dibujo.esquema.componentes.filter((c) => c.tipo === "rele").map((c) => c.detalle)).toEqual(
      Array(4).fill("módulo activo a nivel alto"),
    );
    expect(dibujo.filas.find((f) => f.etiqueta === "IN-V")!.nota).toContain("Nivel alto = encendido");
  });

  it("las salidas sin declarar se dibujan como antes y lo dicen en un supuesto", () => {
    // De fábrica, sin nada a nivel bajo ni potencia por debajo del 100 %: todo sin declarar.
    const sim = simulada({ conCalentador: false });
    const conf = configuracionDePlaca(datosDe(sim))!;
    expect(conf.supuestos).toHaveLength(1);
    // El calentador no está instalado: no cuenta.
    expect(conf.supuestos[0]).toMatch(/^«Atomizador A», «Atomizador B» y «Ventilador» no tienen declarado qué las conmuta: se dibujan con un MOSFET/);
    expect(conf.supuestos[0]).toContain("«Cambiar la composición»");
    expect(esquemaDePlaca(datosDe(sim))!.esquema.componentes.filter((c) => c.tipo === "rele")).toEqual([]);
    // Una sola, en singular.
    const una = configuracionDePlaca(datosDe(simulada({ conmutadores: { atomizador_a: "mosfet", atomizador_b: "mosfet", ventilador: "rele", calentador: "sin_declarar" } })))!;
    expect(una.supuestos).toEqual([expect.stringMatching(/^«Calentador» no tiene declarado qué la conmuta: se dibuja con un MOSFET, o con un relé si es activa/)]);
  });

  it("un firmware sin la capacidad composicion: la regla de antes, con su supuesto", () => {
    const sim = simulada({ sinComposicion: true, salidasActivasBajo: ["calentador"] });
    const conf = configuracionDePlaca(datosDe(sim))!;
    expect(conf.supuestos).toEqual([expect.stringContaining("las activas a nivel bajo se dibujan con un relé y las demás con un MOSFET")]);
    expect(conf.configuracion.salidas.calentador.conmutador).toBeUndefined();
    const tipos = Object.fromEntries(esquemaDePlaca(datosDe(sim))!.esquema.componentes.map((c) => [c.id, c.tipo]));
    expect(tipos).toMatchObject({ mosfet_c: "rele", mosfet_v: "mosfet", mosfet_a: "mosfet" });
  });

  it("sin la ficha se dibuja con lo que da el estado, y dice lo que supone", () => {
    const sim = simulada({ conCalentador: false });
    const conf = configuracionDePlaca(datosDe(sim, { sinFicha: true }))!;
    expect(conf.configuracion.salidas.calentador.instalada).toBe(false);
    expect(conf.configuracion.salidas.ventilador).toMatchObject({ instalada: true, pwm: false });
    expect(conf.supuestos.join(" ")).toContain("PWM");
    // Sin ficha ni estado no se inventa nada.
    expect(configuracionDePlaca(datosDe(sim, { sinFicha: true, sinEstado: true }))).toBeNull();
    expect(esquemaDePlaca(datosDe(sim, { sinFicha: true, sinEstado: true }))).toBeNull();
  });
});

describe("estado en vivo sobre el esquema", () => {
  it("cada sensor dice si responde y cada salida si está encendida, con símbolo además del tono", () => {
    const sim = simulada({ sondaSustrato: true });
    sim.fallar("scd40", true);
    avanzar(sim, 120);
    const datos = datosDe(sim);
    const dibujo = esquemaDePlaca(datos)!;
    const estados = estadosDelEsquema(datos, dibujo.esquema);
    expect(estados.sht45).toMatchObject({ texto: "0x44 ✓ responde", tono: "exito" });
    expect(estados.scd40).toMatchObject({ texto: "0x62 ✕ no responde", tono: "peligro" });
    expect(estados.sonda).toMatchObject({ texto: "✓ responde", tono: "exito" });
    // El flotador no está instalado: ni se dibuja ni tiene estado.
    expect(estados.flotador).toBeUndefined();
    for (const [id, componente] of [
      ["atomizador_a", "placa_a"],
      ["atomizador_b", "placa_b"],
      ["ventilador", "ventilador"],
      ["calentador", "calentador"],
    ]) {
      const fila = datos.salidas.find((s) => s.id === id)!;
      expect(estados[componente].texto, id).toMatch(fila.encendida ? /^● encendido/ : /^○ apagado/);
      expect(estados[componente].explicacion, id).toBe(fila.frase);
    }
    const svg = svgDePlaca(datos, dibujo.esquema, { enVivo: true, hora: "12:00:00" });
    expect(svg).toContain(">0x62 ✕ no responde</text>");
    expect(svg).toContain("Estado de las 12:00:00");
    expect(svg).toContain(">✓ responden 0x44</text>");
    // El que se descarga lleva el cableado, sin estado ni marcas.
    const archivo = svgDePlaca(datos, dibujo.esquema, { enVivo: false });
    expect(archivo).not.toMatch(/esq-estado|data-cable|no responde/);
    expect(archivo).toContain(">I²C 0x62</text>");
    expect(archivo).toContain("Esquema de conexión de caja1");
  });

  it("el ventilador encendido dice su potencia", () => {
    const sim = simulada();
    const datos = datosDe(sim);
    const ventilador = datos.salidas.find((s) => s.id === "ventilador")!;
    Object.assign(ventilador, { encendida: true, potencia_pct: 60, tono: "activo" });
    expect(estadosDelEsquema(datos, esquemaDePlaca(datos)!.esquema).ventilador).toMatchObject({ texto: "● encendido al 60 %", tono: "exito" });
    Object.assign(ventilador, { encendida: false, potencia_pct: null, tono: "alerta" });
    expect(estadosDelEsquema(datos, esquemaDePlaca(datos)!.esquema).ventilador).toMatchObject({ texto: "○ apagado · !", tono: "peligro" });
  });

  it("el bus dice qué direcciones responden, cuál no es de nadie y si está averiado", () => {
    const sim = simulada();
    expect(estadoDelBus(datosDe(sim))).toEqual({ tono: "exito", lineas: ["✓ responden 0x44, 0x62", "SDA en el GPIO 21 · SCL en el GPIO 22 · 100 kHz"] });
    const conIntruso = estadoDelBus(datosDe(sim, { ficha: (f) => f.i2c.escaneo.direcciones.unshift("0x3C") }))!;
    expect(conIntruso.tono).toBe("aviso");
    expect(conIntruso.lineas[0]).toBe("! responden 0x3C, 0x44, 0x62");
    expect(conIntruso.lineas).toContain("No es de ningún sensor de la estación: 0x3C");
    const averiado = simulada();
    averiado.fallarBus("bus_sda_bajo");
    avanzar(averiado, 60);
    expect(estadoDelBus(datosDe(averiado))).toMatchObject({ tono: "peligro", lineas: expect.arrayContaining(["✕ averiado"]) });
    // Con la estación caída no se da nada por actual; sin ficha, no hay recuadro.
    expect(estadoDelBus(datosDe(sim, { conexion: "desconectada" }))!.lineas[0]).toBe("? sin datos de ahora");
    expect(estadoDelBus(datosDe(sim, { sinFicha: true }))).toBeUndefined();
    const caida = datosDe(sim, { conexion: "desconectada" });
    expect(estadosDelEsquema(caida, esquemaDePlaca(caida)!.esquema)).toMatchObject({
      sht45: { texto: "0x44 ? sin datos", tono: "neutro" },
      ventilador: { texto: "? sin datos", tono: "neutro" },
    });
  });
});

describe("discrepancias entre lo configurado y lo detectado", () => {
  it("todo en orden: ninguna", () => {
    expect(discrepancias(datosDe(simulada({ sensorDeposito: true, sondaSustrato: true })))).toEqual([]);
  });

  it("un sensor configurado que no responde, con dónde mirar", () => {
    const sim = simulada();
    sim.fallar("scd40", true);
    avanzar(sim, 120);
    const lista = discrepancias(datosDe(sim));
    expect(lista.map((d) => d.clave)).toEqual(["sensor:scd40"]);
    expect(lista[0]).toMatchObject({ componente: "scd40" });
    expect(lista[0].mensaje).toBe("SCD40 está configurado (I²C 0x62) pero no responde: revisa sus cables en el esquema.");
    expect(lista[0].mirar.map((m) => m.href)).toEqual([
      "https://github.com/devenirmovimiento/setops/blob/main/docs/problemas.md#un-sensor-sale-en-fallo",
      "https://github.com/devenirmovimiento/setops/blob/main/docs/hardware.md#los-sensores-no-aparecen",
    ]);
  });

  it("una dirección I²C desconocida y el bus averiado", () => {
    const lista = discrepancias(datosDe(simulada(), { ficha: (f) => f.i2c.escaneo.direcciones.push("0x76") }));
    expect(lista.map((d) => d.clave)).toEqual(["i2c:0x76"]);
    expect(lista[0].mensaje).toContain("0x76");
    const averiado = simulada();
    averiado.fallarBus("bus_sda_bajo");
    avanzar(averiado, 60);
    expect(discrepancias(datosDe(averiado)).map((d) => d.clave)).toEqual(["bus:bus_sda_bajo", "sensor:sht45", "sensor:scd40"]);
  });

  it("una salida instalada cuyo pin coincide con otro, o que no puede ser una salida", () => {
    const repetido = discrepancias(datosDe(simulada(), { ficha: (f) => (f.salidas.calentador.pin = 27) }));
    expect(repetido.map((d) => d.clave)).toEqual(["pin:ventilador", "pin:calentador"]);
    expect(repetido[0]).toMatchObject({ componente: "ventilador" });
    expect(repetido[0].mensaje).toBe("La salida «Ventilador» está en el GPIO 27, el mismo que la salida «Calentador»: las dos cosas no pueden compartir pin.");
    expect(repetido[0].mirar[0]).toEqual({ texto: "Probar las salidas (toca cada una en «Salidas»)", href: "/estaciones/1/composicion#salidas" });
    // Con el bus, con un sensor instalado y con un pin reservado.
    const conBus = discrepancias(datosDe(simulada(), { ficha: (f) => (f.salidas.atomizador_a.pin = 21) }));
    expect(conBus[0].mensaje).toContain("el mismo que el bus I²C (SDA)");
    const conFlotador = discrepancias(datosDe(simulada({ sensorDeposito: true }), { ficha: (f) => (f.salidas.atomizador_a.pin = 32) }));
    expect(conFlotador[0].mensaje).toContain("el sensor «Nivel del depósito»");
    // El pin de un sensor que la caja no lleva está libre: no choca.
    expect(discrepancias(datosDe(simulada(), { ficha: (f) => (f.salidas.atomizador_a.pin = 32) }))).toEqual([]);
    // Una salida sin instalar tampoco.
    expect(discrepancias(datosDe(simulada({ conCalentador: false }), { ficha: (f) => (f.salidas.calentador.pin = 27) }))).toEqual([]);
    const entrada = discrepancias(datosDe(simulada(), { ficha: (f) => (f.salidas.ventilador.pin = 34) }));
    expect(entrada.map((d) => d.clave)).toEqual(["entrada:ventilador"]);
    expect(entrada[0].mensaje).toContain("solo es de entrada");
  });

  it("con la estación desconectada no hay ninguna: serían de datos viejos", () => {
    const sim = simulada();
    sim.fallar("scd40", true);
    avanzar(sim, 120);
    expect(discrepancias(datosDe(sim, { conexion: "desconectada", ficha: (f) => (f.salidas.calentador.pin = 27) }))).toEqual([]);
  });

  it("los apartados de la documentación a los que enlaza existen", () => {
    const ancla = (titulo: string) =>
      titulo
        .toLowerCase()
        .replace(/[^\p{L}\p{N} -]/gu, "")
        .replaceAll(" ", "-");
    const anclas = (archivo: string) =>
      new Set([...readFileSync(path.join(RAIZ, "docs", archivo), "utf8").matchAll(/^#{2,4} (.+)$/gm)].map((m) => ancla(m[1])));
    const sim = simulada({ sondaSustrato: true });
    sim.fallar("sht45", true);
    sim.fallarSustrato(true);
    avanzar(sim, 120);
    const datos = datosDe(sim, {
      ficha: (f) => {
        f.salidas.calentador.pin = 34;
        f.salidas.atomizador_a.pin = 26;
        f.i2c.escaneo.direcciones.push("0x76");
      },
    });
    const enlaces = discrepancias(datos).flatMap((d) => d.mirar.map((m) => m.href)).filter((h) => h.startsWith("https://"));
    expect(discrepancias(datos).map((d) => d.clave)).toEqual(
      expect.arrayContaining(["sensor:sht45", "sensor:sustrato", "i2c:0x76", "pin:atomizador_a", "entrada:calentador"]),
    );
    expect(enlaces.length).toBeGreaterThan(6);
    for (const href of enlaces) {
      const [, archivo, destino] = /\/docs\/([\w.]+)#(.+)$/.exec(href)!;
      expect(anclas(archivo), href).toContain(destino);
    }
  });
});

describe("la ficha y el archivo SVG contra el simulador", () => {
  let sim: SimuladorEnMarcha;
  let db: DatabaseSync;
  let estacion: Estacion;
  let reloj: number;

  const limpiarGlobales = () => {
    delete (globalThis as { __setopsRecolector?: unknown }).__setopsRecolector;
    delete (globalThis as { __setopsCacheAjustes?: unknown }).__setopsCacheAjustes;
    delete (globalThis as { __setopsCachePlaca?: unknown }).__setopsCachePlaca;
  };

  async function arrancar(opciones: Partial<OpcionesSimulador> = {}): Promise<void> {
    sim = await arrancarSimulador({ nombre: "caja1", host: "127.0.0.1", reloj: false, aleatorio: () => 0.5, ...opciones });
    sim.estacion.conHistorial = false;
    estacion = guardarEstacion(sim.estacion.info(), `127.0.0.1:${sim.puerto}`, "manual", db).estacion;
  }

  beforeEach(() => {
    db = abrirBaseDeDatos(":memory:");
    compartida.db = db;
    compartida.cookies.clear();
    limpiarGlobales();
    reloj = Date.now();
    (globalThis as { __setopsRecolector?: Recolector }).__setopsRecolector = new Recolector({ db, ahora: () => reloj });
  });
  afterEach(async () => {
    await sim?.parar().catch(() => {});
    db.close();
    compartida.db = null;
    limpiarGlobales();
  });

  async function ficha(parametros: Record<string, string> = {}): Promise<string> {
    // La ficha de la placa es ahora la subsección «Placa y composición» de su estación.
    const { PanelEstacion } = await import("@/app/estaciones/[id]/panel");
    const nodo = (await PanelEstacion({ params: Promise.resolve({ id: String(estacion.id) }), searchParams: Promise.resolve(parametros), pagina: "composicion" })) as ReactNode;
    return renderToStaticMarkup(createElement("div", null, nodo));
  }

  async function archivo(consulta = "", id = String(estacion.id)): Promise<Response> {
    const { GET } = await import("@/app/placas/[id]/esquema.svg/route");
    return GET(new Request(`http://web.test/placas/${id}/esquema.svg${consulta}`), { params: Promise.resolve({ id }) });
  }

  const bloque = (html: string) => /<section id="esquema"[^>]*>(.*?)<\/section>/s.exec(html)?.[1] ?? "";
  const svgDe = (html: string) => /<svg .*?<\/svg>/s.exec(bloque(html))?.[0] ?? "";
  const componentes = (svg: string) => [...svg.matchAll(/<g data-componente="([^"]+)"/g)].map((m) => m[1]);

  it("dibuja solo lo que la estación tiene, con su polaridad, y la tabla enlazada con el dibujo", async () => {
    await arrancar({
      conCalentador: false,
      sensorDeposito: true,
      salidasActivasBajo: ["ventilador"],
      conmutadores: { atomizador_a: "mosfet", atomizador_b: "mosfet", ventilador: "rele" },
    });
    const html = await ficha();
    const svg = svgDe(html);
    const idSvg = idEsquema(estacion.id);
    expect(svg).toContain(`role="img" aria-labelledby="${idSvg}-titulo ${idSvg}-desc"`);
    expect(svg).toContain(`<title id="${idSvg}-titulo">Esquema de conexión de caja1, tal como está montada</title>`);
    expect(svg).toMatch(/<desc [^>]*>[^<]*tabla «Conexiones» que sigue al esquema/);
    const ids = componentes(svg);
    expect(ids).toEqual(expect.arrayContaining(["esp32", "sht45", "scd40", "placa_a", "placa_b", "ventilador", "flotador"]));
    expect(ids.filter((id) => ["calentador", "mosfet_c", "sonda", "resistencia"].includes(id))).toEqual([]);
    expect(svg).toContain(">Relé ventilador</text>");
    expect(svg).toContain(">MOSFET atomizador A</text>");
    // Estado en vivo: sensores, salidas y bus, con texto.
    expect(svg).toContain(">0x44 ✓ responde</text>");
    expect(svg).toMatch(/>(● encendido|○ apagado)[^<]*<\/text>/);
    expect(svg).toContain(">✓ responden 0x44, 0x62</text>");
    // El marco del dibujo se enfoca y dice cómo recorrerlo; la tabla es su alternativa.
    expect(bloque(html)).toMatch(/<figure [^>]*tabindex="0" role="group" aria-label="Esquema de conexión de caja1\. Con las flechas[^"]*" data-esquema-teclado/);
    expect(bloque(html)).toContain('role="status"');
    const filas = [...bloque(html).matchAll(/<tr data-cable="([^"]+)" data-de="([^"]+)" data-a="([^"]+)">.*?<a href="#([^"]+)"/g)];
    expect(filas.length).toBeGreaterThan(20);
    for (const [, cable, de, a, destino] of filas) {
      expect(svg, cable).toContain(`id="${destino}" data-cable="${cable}" data-de="${de}" data-a="${a}"`);
    }
    expect(filas.map((f) => f[1])).toEqual(expect.arrayContaining(["IN-V", "NO-V", "COM-V", "VCC-V", "NIV", "G-A"]));
    expect(filas.map((f) => f[1]).filter((c) => /-C$/.test(c))).toEqual([]);
    // Sin discrepancias ni supuestos; con los enlaces al archivo y a /referencia/cableado.
    expect(html).not.toContain("data-discrepancias");
    expect(html).not.toContain("data-supuestos");
    expect(bloque(html)).toContain(`href="/placas/${estacion.id}/esquema.svg?descargar=1" download=""`);
    expect(bloque(html)).toContain(`href="/placas/${estacion.id}/esquema.svg"`);
    expect(bloque(html)).toContain('href="/referencia/cableado"');
    expect([...html.matchAll(/<section id="([^"]+)"/g)].map((m) => m[1])).toContain("esquema");
  });

  it("un sensor que no responde y una dirección desconocida salen como discrepancias, encima del dibujo", async () => {
    await arrancar();
    sim.estacion.fallar("scd40", true);
    avanzar(sim.estacion, 120);
    const original = sim.estacion.placa.bind(sim.estacion);
    sim.estacion.placa = () => {
      const f = original();
      f.i2c.escaneo.direcciones = ["0x3C", ...f.i2c.escaneo.direcciones];
      return f;
    };
    const html = bloque(await ficha());
    expect([...html.matchAll(/data-discrepancia="([^"]+)"/g)].map((m) => m[1])).toEqual(["sensor:scd40", "i2c:0x3C"]);
    expect(html).toMatch(/data-discrepancia="sensor:scd40" data-componente="scd40"[^>]*>(?:<svg.*?<\/svg>)?<(?:div|span)[^>]*>SCD40 está configurado \(I²C 0x62\) pero no responde/);
    expect(html).toContain('href="https://github.com/devenirmovimiento/setops/blob/main/docs/problemas.md#un-sensor-sale-en-fallo"');
    expect(html.indexOf("data-discrepancias")).toBeLessThan(html.indexOf("<figure"));
    expect(html).toContain(">0x62 ✕ no responde</text>");
    expect(html).toContain(">! responden 0x3C, 0x44</text>");
  });

  it("firmware sin la ficha: se dibuja con su estado y dice lo que supone", async () => {
    await arrancar({ sinPlaca: true, conCalentador: false });
    const html = bloque(await ficha());
    expect(html).toMatch(/data-supuestos[^>]*>Sin la ficha de la placa, el esquema sale de su último estado/);
    const svg = svgDe(`<section id="esquema">${html}</section>`);
    expect(componentes(svg)).not.toContain("calentador");
    expect(svg).toContain(">✓ responde</text>");
    expect(svg).not.toContain(">Bus I²C</text>");
  });

  it("desconectada: el cableado sigue, el estado no se da por actual y no hay discrepancias", async () => {
    await arrancar();
    sim.estacion.fallar("scd40", true);
    avanzar(sim.estacion, 120);
    await ficha();
    await sim.parar();
    reloj += 60_000;
    const html = bloque(await ficha());
    expect(html).not.toContain("data-discrepancias");
    expect(html).toContain(">0x62 ? sin datos</text>");
    expect(html).toContain(">? sin datos de ahora</text>");
    expect(html).toContain("La estación no está dando datos ahora");
    expect(html).toContain('data-cable="G-A"');
  });

  it("GET /placas/<id>/esquema.svg: el archivo, para abrir o descargar, sin estado", async () => {
    await arrancar({ conCalentador: false });
    const abierto = await archivo();
    expect(abierto.status).toBe(200);
    expect(abierto.headers.get("Content-Type")).toBe("image/svg+xml; charset=utf-8");
    expect(abierto.headers.get("Content-Disposition")).toBe('inline; filename="esquema-caja1.svg"');
    expect(abierto.headers.get("Content-Security-Policy")).toContain("default-src 'none'");
    const svg = await abierto.text();
    expect(svg.startsWith('<svg xmlns="http://www.w3.org/2000/svg"')).toBe(true);
    expect(svg).toContain("Esquema de conexión de caja1");
    expect(svg).not.toMatch(/esq-estado|data-cable|Calentador/);
    const descargado = await archivo("?descargar=1");
    expect(descargado.headers.get("Content-Disposition")).toBe('attachment; filename="esquema-caja1.svg"');
    expect((await archivo("", "999")).status).toBe(404);
    expect((await archivo("", "abc")).status).toBe(404);
  });

  it("/referencia/cableado sigue siendo la referencia genérica y enlaza a las fichas", async () => {
    await arrancar();
    const { default: Cableado } = await import("@/app/referencia/cableado/page");
    const html = renderToStaticMarkup(createElement("div", null, (await Cableado({ searchParams: Promise.resolve({}) })) as ReactNode));
    expect(html).toMatch(new RegExp(`data-esquemas-de-estaciones[^>]*>.*?<a href="/estaciones/${estacion.id}/composicion#esquema">caja1</a>`));
    expect(html).toContain('aria-labelledby="esquema-base-titulo esquema-base-desc"');
    db.exec("DELETE FROM estaciones");
    const sinEstaciones = renderToStaticMarkup(createElement("div", null, (await Cableado({ searchParams: Promise.resolve({}) })) as ReactNode));
    expect(sinEstaciones).not.toContain("data-esquemas-de-estaciones");
  });
});
