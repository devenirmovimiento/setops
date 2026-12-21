// «Cambiar la composición» con cada salida plegada en su `<details>` (formulario-composicion.tsx):
// lo que se envía no cambia (los mismos campos, con los mismos `name` y valores, que antes de
// plegarlas), las salidas sin declarar, con un error o que se quitan salen abiertas y las demás
// plegadas con un resumen de lo que tienen, y las notas de cada pieza, tras «Cómo se conecta».
// En un navegador (abiertas o cerradas, con y sin JavaScript): tests/e2e/formularios.e2e.ts.

import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { FormularioComposicion } from "@/app/componentes/formulario-composicion";
import type { ComposicionEstacion } from "@/lib/api-estacion/tipos";
import type { PiezaMontada } from "@/lib/composicion";

vi.mock("next/navigation", async (original) => ({
  ...(await original<typeof import("next/navigation")>()),
  usePathname: () => "/estaciones/1/composicion",
  useRouter: () => ({ refresh: () => {}, push: () => {}, replace: () => {} }),
}));

/** Cuatro de siempre (una sin declarar), una luz con MOSFET y un atomizador añadido sin declarar. */
const COMPOSICION: ComposicionEstacion = {
  salidas: {
    atomizador_a: { conmutador: "sin_declarar", activo_bajo: false, admite_pwm: false, pwm: false, pin: 25, instalada: true, fija: true, funcion: "humedad", pin_pulso: null },
    atomizador_b: { conmutador: "rele", activo_bajo: false, admite_pwm: false, pwm: false, pin: 26, instalada: true, fija: true, funcion: "humedad", pin_pulso: 4 },
    ventilador: { conmutador: "mosfet", activo_bajo: false, admite_pwm: true, pwm: true, pin: 27, instalada: true, fija: true, funcion: "extraccion" },
    calentador: { conmutador: "rele", activo_bajo: true, admite_pwm: false, pwm: false, pin: 33, instalada: true, fija: true, funcion: "calor" },
    luz: { conmutador: "mosfet", activo_bajo: false, admite_pwm: true, pwm: true, pin: 16, instalada: true, fija: false, funcion: "luz" },
    atomizador_c: { conmutador: "sin_declarar", activo_bajo: false, admite_pwm: false, pwm: false, pin: 17, instalada: false, fija: false, funcion: "humedad", pin_pulso: null },
  },
  sensores: { deposito: { pin: 34 }, sustrato: { pin: 32 } },
  i2c: { sda: 21, scl: 22 },
  limites: { salidas: 10, pwm: 4 },
  funciones: ["humedad", "extraccion", "calor", "luz"],
};

const pieza = (elemento: string, rol: PiezaMontada["rol"], id: string | null, modelo: string | null = null): PiezaMontada => ({
  elemento,
  rol,
  pieza: id,
  modelo,
  notas: null,
  actualizada_en: 0,
});

const PIEZAS: PiezaMontada[] = [
  pieza("luz", "carga", "tira-led-5v", "Tira genérica"),
  pieza("luz", "conmutador", "mosfet-modulo"),
  pieza("atomizador_b", "conmutador", "ky-019"),
  pieza("ventilador", "carga", "ventilador-usb"),
];

const html = () =>
  renderToStaticMarkup(
    createElement(FormularioComposicion, {
      estacionId: 1,
      composicion: COMPOSICION,
      piezas: PIEZAS,
      alcance: { pines: true, extras: true, funciones: ["humedad", "extraccion", "calor", "luz"] },
      libres: [4, 13, 14, 16, 17, 18, 19, 23, 25, 26, 27, 32, 33, 34],
    }),
  );

/**
 * Lo que mandaría el formulario sin tocar nada, como `new FormData(form)`: cada `input`
 * (las casillas, solo marcadas) y cada `select` con su opción elegida, en orden; lo
 * desactivado no va.
 */
function enviado(marcado: string): string[] {
  const campos: string[] = [];
  for (const m of marcado.matchAll(/<select\b([^>]*)>([\s\S]*?)<\/select>|<input\b([^>]*)>/g)) {
    const etiqueta = m[1] !== undefined ? "select" : "input";
    const atributos = m[1] ?? m[3];
    const opciones = m[2];
    const attr = (n: string) => new RegExp(`\\s${n}="([^"]*)"`).exec(atributos)?.[1];
    const nombre = attr("name");
    if (!nombre || /\sdisabled=""/.test(atributos)) continue;
    if (etiqueta === "select") {
      const elegida = /<option value="([^"]*)" selected="">/.exec(opciones ?? "") ?? /<option value="([^"]*)"/.exec(opciones ?? "");
      campos.push(`${nombre}=${elegida?.[1] ?? ""}`);
    } else if (attr("type") === "checkbox") {
      if (/\schecked=""/.test(atributos)) campos.push(`${nombre}=on`);
    } else {
      campos.push(`${nombre}=${attr("value") ?? ""}`);
    }
  }
  return campos;
}

/** Lo que mandaba el formulario con estas entradas antes de plegar las salidas. */
const ANTES = [
  "estacion_id=1",
  "pieza_atomizador_a=sin_declarar", "conmutador_atomizador_a=sin_declarar", "carga_atomizador_a=", "modelo_atomizador_a=", "pin_atomizador_a=25", "pulso_atomizador_a=",
  "pieza_atomizador_b=ky-019", "conmutador_atomizador_b=rele", "carga_atomizador_b=", "modelo_atomizador_b=", "pin_atomizador_b=26", "pulso_atomizador_b=4",
  "pieza_ventilador=mosfet-modulo", "conmutador_ventilador=mosfet", "carga_ventilador=ventilador-usb", "modelo_ventilador=", "pin_ventilador=27",
  "pieza_calentador=rele-activo-bajo", "conmutador_calentador=rele", "bajo_calentador=on", "carga_calentador=", "modelo_calentador=", "pin_calentador=33",
  "pieza_luz=mosfet-modulo", "conmutador_luz=mosfet", "carga_luz=tira-led-5v", "modelo_luz=Tira genérica", "pin_luz=16", "instalada_luz=on",
  "pieza_atomizador_c=sin_declarar", "conmutador_atomizador_c=sin_declarar", "carga_atomizador_c=", "modelo_atomizador_c=", "pin_atomizador_c=17", "pulso_atomizador_c=",
  "pin_deposito=13", "pin_sustrato=32", "pin_sda=21", "pin_scl=22",
  "nueva_id=", "nueva_funcion=humedad", "nueva_pin=", "nueva_carga=", "nueva_pieza=sin_declarar", "nueva_conmutador=sin_declarar",
];

/** El `<details>` de una salida, con su resumen y lo de dentro. */
const ficha = (marcado: string, id: string) =>
  new RegExp(`<details[^>]*data-salida-composicion="${id}"[^>]*>[\\s\\S]*?</div></details>`).exec(marcado)?.[0] ?? "";
const abierta = (marcado: string, id: string) => /^<details[^>]*\sopen=""/.test(ficha(marcado, id));
const resumen = (marcado: string, id: string) =>
  (/<summary[^>]*>([\s\S]*?)<\/summary>/.exec(ficha(marcado, id))?.[1] ?? "").replace(/<[^>]+>/g, "");

describe("«Cambiar la composición» con las salidas plegadas", () => {
  it("manda los mismos campos que antes de plegarlas, con los mismos id", () => {
    const marcado = html();
    expect(enviado(marcado)).toEqual(ANTES);
    for (const id of ["atomizador_a", "luz", "atomizador_c"]) {
      expect(marcado).toContain(`id="composicion-${id}" name="pieza_${id}"`);
      expect(marcado).toContain(`id="composicion-pin-${id}" name="pin_${id}"`);
    }
  });

  it("cada salida en su <details>: abierta la que está sin declarar, plegadas las declaradas", () => {
    const marcado = html();
    for (const id of Object.keys(COMPOSICION.salidas)) expect(ficha(marcado, id), id).not.toBe("");
    expect(abierta(marcado, "atomizador_a")).toBe(true);
    for (const id of ["atomizador_b", "ventilador", "calentador", "luz"]) expect(abierta(marcado, id), id).toBe(false);
    // La añadida sin instalar no pide declararse: plegada.
    expect(abierta(marcado, "atomizador_c")).toBe(false);
  });

  it("el resumen dice lo que tiene: pin, qué la conmuta, la carga; lo sin declarar, con su chip", () => {
    const marcado = html();
    expect(resumen(marcado, "atomizador_a")).toBe("Atomizador A · GPIO 25 · sin declarar");
    expect(ficha(marcado, "atomizador_a")).toMatch(/<summary[^>]*>[\s\S]*data-tono="aviso"[^>]*data-chip-sin-declarar[\s\S]*<\/summary>/);
    expect(resumen(marcado, "luz")).toBe("Luz · GPIO 16 · MOSFET · tira LED de 5 V");
    expect(resumen(marcado, "ventilador")).toMatch(/^Ventilador · GPIO 27 · MOSFET · ventilador USB de 5 V/);
    expect(resumen(marcado, "calentador")).toBe("Calentador · GPIO 33 · relé");
    expect(resumen(marcado, "atomizador_c")).toBe("Atomizador C · GPIO 17 · humedad (atomizador) · sin declarar · sin instalar");
  });

  it("las notas de la pieza: la primera a la vista, las demás tras «Cómo se conecta», plegado", () => {
    const luz = ficha(html(), "luz");
    expect(luz).toMatch(/<details[^>]*data-como-se-conecta="luz"><summary>Cómo se conecta<\/summary>/);
    expect(luz).not.toMatch(/data-como-se-conecta="luz"[^>]*\sopen=""/);
  });
});
