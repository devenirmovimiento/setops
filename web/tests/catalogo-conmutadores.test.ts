// Catálogo de piezas que conmutan una salida (src/lib/componentes/catalogo.ts): lo que dice de
// cada una cuadra con la regla del firmware (solo un MOSFET activo a nivel alto admite PWM) y
// con lo que se monta de verdad (el KY-019 de las cajas del proyecto).

import { describe, expect, it } from "vitest";
import { admitePwm } from "@/lib/api-estacion/composicion";
import { CONMUTADORES } from "@/lib/api-estacion/tipos";
import { PIEZAS_CONMUTADOR, catalogoCoherente, piezaConmutador, piezaDe } from "@/lib/componentes/catalogo";

describe("catálogo de conmutadores", () => {
  it("lo que dice cada pieza del PWM es la regla del firmware", () => {
    expect(catalogoCoherente()).toBe(true);
    for (const p of PIEZAS_CONMUTADOR) expect(p.admitePwm, p.id).toBe(admitePwm(p.conmutador, p.activoBajo));
    // Y la comprobación se daría cuenta de una pieza que mintiera.
    const mentira = { ...PIEZAS_CONMUTADOR[1], admitePwm: true };
    expect(mentira.admitePwm === admitePwm(mentira.conmutador, mentira.activoBajo)).toBe(false);
  });

  it("tiene las cuatro piezas mínimas, con ids únicos y conmutadores de la API", () => {
    expect(PIEZAS_CONMUTADOR.map((p) => p.id)).toEqual(["mosfet-modulo", "ky-019", "rele-activo-bajo", "ssr-continua"]);
    expect(new Set(PIEZAS_CONMUTADOR.map((p) => p.id)).size).toBe(PIEZAS_CONMUTADOR.length);
    for (const p of PIEZAS_CONMUTADOR) {
      expect(CONMUTADORES).toContain(p.conmutador);
      expect(p.conmutador).not.toBe("sin_declarar");
      expect(p.nombre && p.resumen && p.bornes && p.alimentacion).toBeTruthy();
      expect(p.notas.length).toBeGreaterThan(0);
    }
    // Dos piezas no pueden decir lo mismo: si no, no se sabría cuál enseñar de lo guardado.
    const claves = PIEZAS_CONMUTADOR.map((p) => `${p.conmutador}/${p.activoBajo}`);
    expect(new Set(claves).size).toBe(claves.length);
  });

  it("el KY-019 es un relé activo a nivel alto, con bornes S, + y − y bobina a 5 V, que vale con 3,3 V en la entrada", () => {
    const ky = piezaConmutador("ky-019")!;
    expect(ky).toMatchObject({ conmutador: "rele", activoBajo: false, admitePwm: false });
    expect(ky.bornes).toMatch(/^S \(señal\), \+ y −/);
    expect(ky.alimentacion).toMatch(/5V/);
    expect(ky.notas.join(" ")).toMatch(/3,3 V del ESP32/);
    expect(ky.notas.join(" ")).toMatch(/nunca en NC/);
    expect(piezaDe("rele", false)).toBe(ky);
  });

  it("solo el módulo MOSFET admite PWM; los relés llevan la carga en NO", () => {
    expect(PIEZAS_CONMUTADOR.filter((p) => p.admitePwm).map((p) => p.id)).toEqual(["mosfet-modulo"]);
    for (const p of PIEZAS_CONMUTADOR.filter((x) => x.conmutador === "rele")) expect(p.bornes).toMatch(/COM y NO/);
    expect(piezaDe("rele", true)?.id).toBe("rele-activo-bajo");
    expect(piezaDe("mosfet", true)).toBeUndefined();
    expect(piezaConmutador("nada")).toBeUndefined();
  });
});
