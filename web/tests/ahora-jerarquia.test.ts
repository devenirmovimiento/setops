// «Ahora» de una estación dice cada problema una vez y avisa cuando los datos son viejos
// (web/README.md, «Ahora»):
// - con la caja sin responder, la tarjeta lleva un aviso con la hora de sus medidas y las
//   cifras se pintan atenuadas (medidas.css, `.tarjeta-caducada`);
// - «un problema, un sitio con color»: lo que ya sale como aviso o alerta arriba no tiñe
//   además su fila de «Qué hacer con la caja»; lo que solo sale en la fila, sí.

import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { AccionesCaja } from "@/app/estaciones/[id]/secciones/ahora";
import type { ContextoPanel } from "@/app/estaciones/[id]/secciones/contexto";
import { AvisoMedidasViejas, MedidasPrincipales } from "@/app/componentes/tarjeta-estado";
import { Tarjeta } from "@/app/componentes/tarjeta";
import { CAPACIDADES } from "@/lib/api-estacion/tipos";
import type { EsquemaCaja } from "@/lib/esquema-caja";
import { CONSIGNAS, ESTADO } from "@/app/referencia/componentes/piezas/estado-estacion";
import { leerHojas } from "./hojas";

const ZONA = "Europe/Madrid";
/** 11:00 en Madrid del 5 de diciembre de 2026. */
const AHORA = Date.UTC(2026, 11, 5, 10, 0);

describe("AvisoMedidasViejas", () => {
  it("dice de qué hora son las medidas y cuánto hace, con el tono de aviso", () => {
    const html = renderToStaticMarkup(
      createElement(AvisoMedidasViejas, { desde: AHORA - (2 * 3_600 + 48 * 60) * 1000, ahora: AHORA, zona: ZONA }),
    );
    expect(html).toContain('data-tono="aviso"');
    expect(html).toContain("data-medidas-viejas");
    expect(html).toMatch(/Estas medidas son de las <time dateTime="[^"]+">08:12<\/time> \(hace 2 h 48 min\): la caja no responde\./);
  });

  it("de otro día, con la fecha", () => {
    const html = renderToStaticMarkup(createElement(AvisoMedidasViejas, { desde: AHORA - 26 * 3_600 * 1000, ahora: AHORA, zona: ZONA }));
    expect(html).toMatch(/Estas medidas son del 4 dic\.? a las <time[^>]*>09:00<\/time> \(hace 26 h\)/);
  });

  it("sin hora de la última respuesta, sin hora", () => {
    const html = renderToStaticMarkup(createElement(AvisoMedidasViejas, { desde: null, ahora: AHORA, zona: ZONA }));
    expect(html).toContain("Estas medidas son el último estado conocido: la caja no responde.");
  });

  it("la tarjeta caducada lleva el aviso y las medidas, que se atenúan en medidas.css", () => {
    const html = renderToStaticMarkup(
      createElement(
        Tarjeta,
        { variante: "caducada" },
        createElement(AvisoMedidasViejas, { desde: AHORA - 3_600_000, ahora: AHORA, zona: ZONA }),
        createElement(MedidasPrincipales, { estado: ESTADO, consignas: CONSIGNAS }),
      ),
    );
    // El aviso va dentro de la tarjeta, antes de las medidas.
    expect(html).toMatch(/data-medidas-viejas[\s\S]*data-medida="humedad"/);
    const css = leerHojas()
      .filter((h) => h.ruta.endsWith("componentes/medidas.css"))
      .map((h) => h.css)
      .join("\n");
    const regla = (selector: string) => new RegExp(`${selector.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\s*\\{([^}]*)\\}`).exec(css)?.[1] ?? "";
    // Sin el color de su magnitud: la tinta secundaria.
    expect(regla(".tarjeta-caducada .medida[data-medida]")).toContain("--magnitud: var(--texto-secundario)");
    // Sin el anillo de fuera de consigna.
    expect(regla('.tarjeta-caducada .medida[data-frente]:not([data-tamano="enorme"]):not([data-frente="sin datos"])')).toContain("outline: none");
  });
});

/** El contexto mínimo que lee `AccionesCaja`. */
function contexto(over: Partial<ContextoPanel> & { estado?: Partial<typeof ESTADO> } = {}): ContextoPanel {
  const { estado, ...resto } = over;
  return {
    estacion: { id: 1, nombre: "caja1", capacidades: [CAPACIDADES.pausa, CAPACIDADES.manual] },
    vivo: { estado: { ...ESTADO, ...estado }, funciones: null },
    fuera: false,
    cultivo: null,
    cultivos: [],
    mantenimiento: [],
    mantenimientoPospuesto: {},
    hasta_s: AHORA / 1000,
    zona: ZONA,
    avisos: [],
    alertasArriba: [],
    ...resto,
  } as unknown as ContextoPanel;
}

const ESQUEMA = { piezas: [], deposito: { conFlotador: true, agua: true, texto: "depósito con agua" } } as unknown as EsquemaCaja;

function fila(html: string, clave: string): string {
  return new RegExp(`<li[^>]*data-accion-caja="${clave}"[^>]*>[\\s\\S]*?</li>`).exec(html)?.[0] ?? "";
}

describe("AccionesCaja: un problema, un sitio con color", () => {
  it("el depósito vencido (aviso arriba) conserva icono, texto y enlace, sin el fondo de su tono", () => {
    const ctx = contexto({ mantenimiento: [{ tipo: "deposito", vencido: true }] as unknown as ContextoPanel["mantenimiento"] });
    const deposito = fila(renderToStaticMarkup(createElement(AccionesCaja, { ctx, esquema: ESQUEMA })), "deposito");
    expect(deposito).not.toContain("data-tono=");
    expect(deposito).toContain('data-arriba="aviso"');
    expect(deposito).toMatch(/<svg[^>]*aria-hidden="true"/);
    expect(deposito).toContain("Toca rellenarlo.");
    expect(deposito).toContain("Apuntar que lo has rellenado</a>");
  });

  it("el depósito vencido con su alerta pospuesta: sin icono ni tono, y hasta cuándo", () => {
    const ctx = contexto({
      mantenimiento: [{ tipo: "deposito", vencido: true }] as unknown as ContextoPanel["mantenimiento"],
      // Martes 8 de diciembre de 2026, 08:00 en Madrid.
      mantenimientoPospuesto: { deposito: Date.UTC(2026, 11, 8, 7, 0) / 1000 },
    });
    const deposito = fila(renderToStaticMarkup(createElement(AccionesCaja, { ctx, esquema: ESQUEMA })), "deposito");
    expect(deposito).not.toContain("data-tono=");
    expect(deposito).not.toContain("data-arriba=");
    expect(deposito).not.toContain("<svg");
    expect(deposito).toMatch(/Pospuesto hasta el mar, 8 dic\.?, 08:00\./);
    expect(deposito).toContain("Apuntar que lo has rellenado</a>");
  });

  it("sin agua: tintada si no hay aviso de su sensor arriba (la caja no responde), sin tinte si lo hay", () => {
    const esquema = { ...ESQUEMA, deposito: { ...ESQUEMA.deposito!, agua: false } } as EsquemaCaja;
    const sola = fila(renderToStaticMarkup(createElement(AccionesCaja, { ctx: contexto(), esquema })), "deposito");
    expect(sola).toContain('data-tono="peligro"');
    const conAviso = contexto({ avisos: [{ tipo: "fallo_sensor", clave: "fallo_sensor:deposito:sin_agua", mensaje: "Depósito: sin agua" }] });
    const repetida = fila(renderToStaticMarkup(createElement(AccionesCaja, { ctx: conAviso, esquema })), "deposito");
    expect(repetida).not.toContain("data-tono=");
    expect(repetida).toContain('data-arriba="peligro"');
    expect(repetida).toContain("Sin agua");
  });

  it("la pausa y lo que está a mano, que solo salen en la fila, conservan su tono", () => {
    const ctx = contexto({
      estado: { pausa: { activa: true, restante_s: 600 }, manual: { calentador: "encendido" } } as Partial<typeof ESTADO>,
      mantenimiento: [{ tipo: "deposito", vencido: true }] as unknown as ContextoPanel["mantenimiento"],
    });
    const html = renderToStaticMarkup(createElement(AccionesCaja, { ctx, esquema: ESQUEMA }));
    expect(fila(html, "pausa")).toContain('data-tono="aviso"');
    expect(fila(html, "manual")).toContain('data-tono="aviso"');
  });

  it("la fila tintada lleva fondo en actuadores.css; la que ya sale arriba, no", () => {
    const css = leerHojas()
      .filter((h) => h.ruta.endsWith("componentes/actuadores.css"))
      .map((h) => h.css)
      .join("\n");
    expect(css).toMatch(/\.acciones-caja > li\[data-tono="aviso"\]\s*\{[^}]*background: var\(--aviso-fondo\)/);
    expect(css).not.toMatch(/data-arriba[^{]*\{[^}]*background/);
  });
});
