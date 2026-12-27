// Armado de una caja (src/lib/cableado/): el esquema de una configuración con salidas
// añadidas y cargas de 12 V, la lista de materiales con su presupuesto de corriente, los
// pasos de montaje, el configurador de /referencia/cableado (URL, validación, añadir y quitar) y la
// configuración de una estación sacada de su composición y sus piezas.

import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { ResultadoArmado } from "@/app/referencia/cableado/armado";
import { FormularioConfigurador } from "@/app/referencia/cableado/formulario";
import { MAX_SALIDAS } from "@/lib/api-estacion/composicion";
import {
  VARIANTES,
  buscarBorne,
  configuracionDe,
  esquemaDe,
  type Configuracion,
  type SalidaDeCaja,
} from "@/lib/cableado/datos";
import { presupuestoDe } from "@/lib/cableado/corriente";
import { materialesDe } from "@/lib/cableado/materiales";
import { pasosDe } from "@/lib/cableado/pasos";
import {
  aplicarAccion,
  configuracionDeEstacion,
  leerConfigurador,
  parametrosDe,
  validarConfiguracion,
} from "@/lib/cableado/configurador";
import { esquemaSvgDe } from "@/lib/cableado/svg";
import { tablaDe } from "@/lib/cableado/tabla";
import type { PiezaMontada } from "@/lib/composicion";
import { EstacionSimulada } from "../simulador/estacion-simulada";

const OPCIONES = { id: "esq", titulo: "Prueba", rotulo: "Prueba", descripcion: "Prueba" };

function anadida(cambios: Partial<SalidaDeCaja> & Pick<SalidaDeCaja, "id" | "funcion" | "pin">): SalidaDeCaja {
  return {
    carga: { humedad: "atomizador", extraccion: "ventilador-usb", calor: "almohadilla-calefactora", luz: "tira-led-5v", recirculacion: "ventilador-interior", rellenado: "bomba-5v", riego: "bomba-riego-5v", secado: "enchufe-rele", frio: "enchufe-frio", co2: "electrovalvula-co2-12v" }[cambios.funcion],
    conmutador: "mosfet",
    modulo: "mosfet-modulo",
    activoBajo: false,
    pinPulso: null,
    instalada: true,
    pwm: false,
    ...cambios,
  };
}

/** La caja del usuario (cuatro KY-019) ampliada con todo lo que admite la placa. */
function ampliada(): Configuracion {
  const c = configuracionDe("con-reles-ky019");
  return {
    ...c,
    flotador: true,
    sonda: true,
    salidas: [
      ...c.salidas,
      anadida({ id: "luz", funcion: "luz", pin: 13, carga: "tira-led-12v" }),
      anadida({ id: "recirculacion", funcion: "recirculacion", pin: 14, conmutador: "ssr", modulo: "ssr-continua" }),
      anadida({ id: "bomba", funcion: "rellenado", pin: 16, conmutador: "rele", modulo: "rele-activo-bajo", activoBajo: true }),
      anadida({ id: "atomizador_c", funcion: "humedad", pin: 17, pinPulso: 23, carga: "atomizador-pulso" }),
      anadida({ id: "ventilador_2", funcion: "extraccion", pin: 18, carga: "ventilador-pc-pwm", pwm: true, canal: 1 }),
      anadida({ id: "calentador_2", funcion: "calor", pin: 19 }),
    ],
  };
}

describe("esquema de una configuración con salidas añadidas", () => {
  const c = ampliada();
  const e = esquemaDe(c);

  it("toda conexión une bornes que existen, todo borne tiene cable y cada cable un código único", () => {
    expect(c.salidas).toHaveLength(MAX_SALIDAS);
    const usados = new Set<string>();
    for (const x of e.conexiones) {
      for (const extremo of [x.de, x.a]) {
        expect(buscarBorne(e, extremo), `${extremo} (${x.etiqueta})`).not.toBeNull();
        usados.add(extremo);
      }
    }
    const todos = e.componentes.flatMap((k) => k.bornes.map((b) => `${k.id}.${b.id}`));
    expect(new Set(todos).size).toBe(todos.length);
    expect(todos.filter((b) => !usados.has(b))).toEqual([]);
    const etiquetas = e.conexiones.map((x) => x.etiqueta);
    expect(new Set(etiquetas).size).toBe(etiquetas.length);
    expect(etiquetas).toEqual(expect.arrayContaining(["G-L1", "IN-R1", "IN-BO1", "P-A3", "G-V2", "G-C2", "DIV2-K", "DIBO1-A", "12V-L1", "12V-V2"]));
  });

  it("se dibuja entero, en ángulo recto, dentro del dibujo y sin cajas montadas", () => {
    const svg = esquemaSvgDe(e, OPCIONES);
    expect(svg.match(/<path[^>]*data-pieza="cable"/g)).toHaveLength(e.conexiones.length);
    const [, ancho, alto] = svg.match(/viewBox="0 0 (\d+) (\d+)"/)!.map(Number);
    expect(ancho).toBe(1160);
    for (const [, d] of svg.matchAll(/<path[^>]*data-pieza="cable"[^>]*d="([^"]+)"/g)) {
      const puntos = d.split(/[ML]/).filter(Boolean).map((p) => p.trim().split(" ").map(Number));
      puntos.forEach(([x, y], i) => {
        expect(x > 0 && x < ancho && y > 0 && y < alto, d).toBe(true);
        if (i > 0) expect(x === puntos[i - 1][0] || y === puntos[i - 1][1], d).toBe(true);
      });
    }
    const cajas = [...svg.matchAll(/<rect[^>]*data-pieza="caja" x="([\d.]+)" y="([\d.]+)" width="([\d.]+)" height="([\d.]+)"/g)].map((m) => m.slice(1).map(Number));
    expect(cajas).toHaveLength(e.componentes.length);
    cajas.forEach(([x, y, w, h], i) => {
      for (const [x2, y2, w2, h2] of cajas.slice(i + 1)) expect(x + w <= x2 || x2 + w2 <= x || y + h <= y2 || y2 + h2 <= y).toBe(true);
    });
  });

  it("cada salida con su conmutador: KY-019 con S, + y −; SSR; relé activo a nivel bajo; MOSFET", () => {
    const filas = tablaDe(e);
    const ky = e.componentes.find((k) => k.id === "mosfet_a")!;
    expect(ky).toMatchObject({ tipo: "rele", detalle: "KY-019, activo a nivel alto" });
    expect(ky.bornes.map((b) => b.rotulo)).toEqual(["S", "+", "−", "NO", "COM"]);
    expect(filas.find((f) => f.etiqueta === "IN-A")).toMatchObject({ a: "Relé atomizador A · S" });
    expect(e.componentes.find((k) => k.id === "conmutador_recirculacion")!.nombre).toBe("SSR recirculacion");
    expect(e.componentes.find((k) => k.id === "conmutador_bomba")!.detalle).toBe("módulo activo a nivel bajo");
    expect(filas.find((f) => f.etiqueta === "IN-BO1")!.nota).toContain("Nivel bajo = encendido");
    // La luz y el ventilador de PC, de la borna de +12 V; los demás, de la de +5 V.
    expect(e.conexiones.find((x) => x.etiqueta === "12V-L1")).toMatchObject({ de: "borna_12v.v12", red: "12v" });
    expect(e.conexiones.find((x) => x.etiqueta === "5V-C2")).toMatchObject({ de: "borna_5v.v5" });
    expect(e.componentes.map((k) => k.id)).toEqual(expect.arrayContaining(["fuente_12v", "fusible_12v", "borna_12v"]));
    // El ventilador de PC por PWM lo dice en su pin.
    expect(e.componentes[0].bornes.find((b) => b.id === "salida_ventilador_2")!.rotulo).toBe("GPIO 18 · PWM");
    // Las añadidas no llevan constante de config.h, sí su GPIO.
    expect(e.componentes[0].bornes.find((b) => b.id === "salida_luz")).toMatchObject({ gpio: 13, salida: true });
    expect(e.componentes[0].bornes.find((b) => b.id === "salida_luz")!.pin).toBeUndefined();
  });

  it("sin cargas de 12 V no hay segunda fuente y el dibujo no se ensancha", () => {
    const solo5 = esquemaDe(configuracionDe("con-calentador"));
    expect(solo5.componentes.some((k) => k.id === "fuente_12v")).toBe(false);
    expect(esquemaSvgDe(solo5, OPCIONES)).toContain('viewBox="0 0 1080 ');
  });

  it("una salida sin instalar no se dibuja", () => {
    const sin = { ...c, salidas: c.salidas.map((s) => (s.id === "luz" ? { ...s, instalada: false } : s)) };
    expect(esquemaDe(sin).componentes.some((k) => k.id === "carga_luz")).toBe(false);
  });
});

describe("lista de materiales y presupuesto", () => {
  it("la caja con calentador: cuatro MOSFET con sus resistencias, un diodo, fuente de 4 A", () => {
    const m = materialesDe(configuracionDe("con-calentador"));
    const de = (clave: string) => m.lineas.find((l) => l.clave === clave);
    expect(de("conmutador-mosfet-modulo")?.cantidad).toBe(4);
    expect(de("resistencia-puerta")?.cantidad).toBe(4);
    expect(de("resistencia-10k")?.cantidad).toBe(4);
    expect(de("diodo")?.cantidad).toBe(1);
    expect(de("atomizador")?.cantidad).toBe(2);
    expect(de("almohadilla-calefactora")?.cantidad).toBe(2);
    expect(de("usb-a")?.cantidad).toBe(4);
    expect(de("fuente-5v")?.nombre).toContain("≥ 3 A, mejor 4 A");
    expect(de("fusible-5v")?.nombre).toContain("4 A");
    expect(de("flotador")).toBeUndefined();
    expect(de("fuente-12v")).toBeUndefined();
    expect(de("cables")?.cantidad).toBe(esquemaDe(configuracionDe("con-calentador")).conexiones.length);
  });

  it("con relés KY-019: cuatro KY-019, sin resistencias de puerta, y las bobinas del 5V de la placa", () => {
    const m = materialesDe(configuracionDe("con-reles-ky019"));
    expect(m.lineas.find((l) => l.clave === "conmutador-ky-019")).toMatchObject({ cantidad: 4, pieza: "ky-019" });
    expect(m.lineas.some((l) => l.clave === "resistencia-puerta")).toBe(false);
    expect(m.presupuesto.lineas.filter((l) => l.clave.startsWith("rele_"))).toHaveLength(4);
    expect(m.presupuesto.esp32).toEqual([100 + 4 * 60, 500 + 4 * 80]);
  });

  it("una caja ampliada suma sus cargas y pide más fuente, y la de 12 V aparte", () => {
    const p = presupuestoDe(ampliada());
    // 2 atomizadores + uno por pulso (3 × 500), ventilador USB 200, 2 calentadores (2 × 2000),
    // ventilador interior 150, bomba 300.
    expect(p.total5[1]).toBe(1500 + 200 + 4000 + 150 + 300);
    expect(p.fuente5.recomendada_a).toBe(8);
    expect(p.total12[1]).toBe(1000 + 300);
    expect(p.fuente12).toEqual({ minimo_a: 1, recomendada_a: 2 });
    const m = materialesDe(ampliada());
    expect(m.lineas.find((l) => l.clave === "contacto-pulso")?.cantidad).toBe(1);
    expect(m.lineas.find((l) => l.clave === "segundo-flotador")).toBeDefined();
    expect(m.lineas.find((l) => l.clave === "resistencia-4k7")).toBeDefined();
    expect(m.lineas.find((l) => l.clave === "diodo")?.cantidad).toBe(4);
  });
});

describe("pasos de montaje", () => {
  it("van en orden: preparar, alimentación, sensores, cada salida, protecciones, placa, prueba y cierre", () => {
    const pasos = pasosDe(ampliada());
    const grupos = [...new Set(pasos.map((p) => p.grupo))];
    expect(grupos).toEqual(["preparar", "alimentacion", "sensores", "salidas", "protecciones", "placa", "prueba", "cierre"]);
    expect(pasos.filter((p) => p.grupo === "salidas")).toHaveLength(MAX_SALIDAS);
  });

  it("cada salida según su conmutador", () => {
    const pasos = pasosDe(ampliada());
    const texto = (id: string) => pasos.find((p) => p.id === `salida-${id}`)!.texto.join(" ");
    expect(texto("atomizador_a")).toMatch(/KY-019.*S al GPIO 25.*\+ al 5V.*− a un GND/);
    expect(texto("atomizador_a")).toContain("entre COM y NO");
    expect(texto("luz")).toContain("lado de masa");
    expect(texto("recirculacion")).toContain("estado sólido");
    expect(texto("bomba")).toContain("Nivel bajo = encendido");
    expect(texto("atomizador_c")).toContain("GPIO 23");
    // Los cables de cada salida son los suyos, del esquema.
    expect(pasos.find((p) => p.id === "salida-luz")!.cables).toEqual(expect.arrayContaining(["G-L1", "D-L1", "S-L1", "12V-L1"]));
  });

  it("lo que calienta o moja se conecta al final y se prueba primero en vacío", () => {
    const pasos = pasosDe(configuracionDe("con-calentador"));
    expect(pasos.find((p) => p.id === "salida-calentador")!.aviso).toContain("sin conectar");
    expect(pasos.find((p) => p.id === "salida-ventilador")!.aviso).toBeUndefined();
    const prueba = pasos.find((p) => p.id === "prueba")!.texto.join(" ");
    expect(prueba).toMatch(/«calentador»: primero con el «−» de la carga sin conectar/);
    expect(prueba).toMatch(/«atomizador A»: primero .* con agua en el depósito/);
    expect(prueba).toContain("como mucho 5 s");
    expect(pasos.find((p) => p.id === "alimentacion")!.cables).toEqual(["5V-F", "5V-E", "C+", "C−", "GND-F", "GND-E"]);
  });

  it("dice qué declarar en la placa", () => {
    const placa = pasosDe(configuracionDe("con-reles-ky019")).find((p) => p.id === "placa")!.texto.join(" ");
    expect(placa).toContain("«ventilador»: renovación de aire (ventilador), GPIO 27, Relé KY-019");
    expect(placa).not.toContain("0.21.0");
    expect(pasosDe(ampliada()).find((p) => p.id === "placa")!.texto.join(" ")).toContain("0.21.0");
  });
});

describe("configurador", () => {
  it("sin parámetros es la base; con un preajuste, ese; la forma canónica lo reconoce", () => {
    expect(leerConfigurador({})).toMatchObject({ preajuste: "base", errores: [] });
    for (const v of VARIANTES) {
      expect(leerConfigurador({ preajuste: v.id }).configuracion).toEqual(configuracionDe(v.id));
      expect(leerConfigurador({ variante: v.id }).preajuste).toBe(v.id);
      const ida = Object.fromEntries(parametrosDe(configuracionDe(v.id)));
      const vuelta = leerConfigurador({ ...ida, e: "1" });
      expect(vuelta.preajuste, v.id).toBe(v.id);
      expect(vuelta.errores).toEqual([]);
    }
  });

  it("la URL lleva toda la configuración: ida y vuelta", () => {
    const c = ampliada();
    const vuelta = leerConfigurador({ ...Object.fromEntries(parametrosDe(c)), e: "1" });
    expect(vuelta.errores).toEqual([]);
    expect(vuelta.configuracion.salidas.map((s) => [s.id, s.carga, s.modulo, s.pin, s.pinPulso])).toEqual(
      c.salidas.map((s) => [s.id, s.carga, s.modulo, s.pin, s.pinPulso]),
    );
    expect(vuelta.configuracion).toMatchObject({ flotador: true, sonda: true });
  });

  it("valida los pines con la tabla de la composición", () => {
    const base = Object.fromEntries(parametrosDe(configuracionDe("base")));
    const repetido = leerConfigurador({ ...base, e: "1", p2: "25" });
    expect(repetido.errores).toEqual([
      { campo: "p2", mensaje: expect.stringContaining("el GPIO 25 ya lo usa «Atomizador A»") },
      { campo: "p0", mensaje: expect.stringContaining("también lo usa «Ventilador»") },
    ]);
    expect(leerConfigurador({ ...base, e: "1", p1: "12" }).errores[0]).toMatchObject({ campo: "p1", mensaje: expect.stringContaining("reservado") });
    expect(leerConfigurador({ ...base, e: "1", sda: "34" }).errores[0]).toMatchObject({ campo: "sda" });
    // El flotador ocupa su pin aunque la caja no lo lleve, como en la placa.
    expect(leerConfigurador({ ...base, e: "1", p0: "32" }).errores.map((e) => e.campo)).toEqual(["pd", "p0"]);
    // Un atomizador por pulso sin el pin del pulso.
    expect(leerConfigurador({ ...base, e: "1", c0: "atomizador-pulso" }).errores).toEqual([{ campo: "u0", mensaje: expect.stringContaining("pulso") }]);
  });

  it("la bomba exige el flotador", () => {
    const c = { ...configuracionDe("base"), salidas: [...configuracionDe("base").salidas, anadida({ id: "bomba", funcion: "rellenado", pin: 13 })] };
    expect(validarConfiguracion(c)).toEqual([{ campo: "fl", mensaje: expect.stringContaining("flotador") }]);
    expect(validarConfiguracion({ ...c, flotador: true })).toEqual([]);
  });

  it("añade salidas en el primer GPIO libre hasta el límite, y quita solo las añadidas", () => {
    let c = configuracionDe("base");
    for (const f of ["luz", "recirculacion", "rellenado", "humedad", "extraccion", "calor"]) {
      c = aplicarAccion(c, { accion: "anadir", nueva: f })!;
    }
    expect(c.salidas.map((s) => s.id).slice(4)).toEqual(["luz", "recirculacion", "bomba", "atomizador_c", "ventilador_2", "calentador_2"]);
    expect(c.salidas.slice(4).map((s) => s.pin)).toEqual([13, 14, 16, 17, 18, 19]);
    expect(aplicarAccion(c, { accion: "anadir", nueva: "luz" })).toBeNull();
    expect(aplicarAccion(c, { accion: "quitar-2" })).toBeNull();
    const sin = aplicarAccion(c, { accion: "quitar-4" })!;
    expect(sin.salidas.map((s) => s.id)).not.toContain("luz");
    expect(aplicarAccion(c, {})).toBeNull();
  });

  it("un formulario enviado sin la casilla del calentador lo quita", () => {
    const base = Object.fromEntries(parametrosDe(configuracionDe("con-calentador")));
    delete base.x3;
    expect(leerConfigurador({ ...base, e: "1" }).configuracion.salidas[3].instalada).toBe(false);
  });

  it("el formulario y el resultado se pintan, con los errores en su campo", () => {
    const estado = leerConfigurador({ ...Object.fromEntries(parametrosDe(configuracionDe("base"))), e: "1", p2: "25" });
    const form = renderToStaticMarkup(createElement(FormularioConfigurador, { configuracion: estado.configuracion, errores: estado.errores }));
    expect(form).toMatch(/<form [^>]*action="\/referencia\/cableado" method="get"/);
    expect(form).toMatch(/id="cfg-p2"[^>]*aria-invalid="true"/);
    const html = renderToStaticMarkup(createElement(ResultadoArmado, { configuracion: configuracionDe("con-reles-ky019"), id: "x", titulo: "Caja <1>", descripcion: "d" }));
    for (const marca of ["data-materiales", "data-presupuesto", "data-conexiones", "data-pasos"]) expect(html).toContain(marca);
    expect(html).toContain("Caja &lt;1&gt;");
    expect(html).not.toContain("Caja <1>");
  });
});

describe("configuración de una estación", () => {
  it("sale de su composición, con las cargas y los módulos apuntados si casan", () => {
    const sim = new EstacionSimulada({
      nombre: "caja1",
      aleatorio: () => 0.5,
      conmutadores: { atomizador_a: "rele", atomizador_b: "rele", ventilador: "rele", calentador: "rele" },
      salidasExtra: [{ id: "luz", funcion: "luz", pin: 13 }],
    });
    const piezas: PiezaMontada[] = [
      { elemento: "ventilador", rol: "conmutador", pieza: "ky-019", modelo: null, notas: null, actualizada_en: 0 },
      { elemento: "atomizador_a", rol: "conmutador", pieza: "rele-activo-bajo", modelo: null, notas: null, actualizada_en: 0 },
      { elemento: "luz", rol: "carga", pieza: "tira-led-12v", modelo: null, notas: null, actualizada_en: 0 },
    ];
    const r = configuracionDeEstacion({
      ajustes: { calentador_instalado: true, deposito_sensor: true, sonda_sustrato: false },
      composicion: sim.composicion(),
      piezas,
    })!;
    // La luz añadida no tiene declarado su conmutador: se dice.
    expect(r.supuestos).toEqual([expect.stringContaining("«Luz» no tiene declarado qué la conmuta")]);
    const s = (id: string) => r.configuracion.salidas.find((x) => x.id === id)!;
    expect(s("ventilador")).toMatchObject({ conmutador: "rele", modulo: "ky-019" });
    // Apuntado como activo a nivel bajo, pero la placa dice nivel alto: no se usa.
    expect(s("atomizador_a").modulo).toBeUndefined();
    expect(s("luz")).toMatchObject({ funcion: "luz", carga: "tira-led-12v", pin: 13 });
    expect(r.configuracion.flotador).toBe(true);
    expect(esquemaDe(r.configuracion).componentes.find((k) => k.id === "mosfet_v")!.bornes[0].rotulo).toBe("S");
  });

  it("sin composición, la de fábrica con su polaridad, y lo dice; sin nada, null", () => {
    const r = configuracionDeEstacion({ ajustes: { calentador_instalado: false, salidas_activas_bajo: ["ventilador"] } })!;
    expect(r.supuestos[0]).toContain("anterior al 0.21.0");
    expect(r.configuracion.salidas.find((x) => x.id === "ventilador")).toMatchObject({ conmutador: "sin_declarar", activoBajo: true });
    expect(r.configuracion.salidas.find((x) => x.id === "calentador")!.instalada).toBe(false);
    expect(esquemaDe(r.configuracion).componentes.find((k) => k.id === "mosfet_v")!.tipo).toBe("rele");
    expect(configuracionDeEstacion({ ajustes: null })).toBeNull();
  });
});
