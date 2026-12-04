// Grupo `diagnostico` de /api/estado: opcional (firmwares anteriores no lo mandan),
// validado si viene y mostrado en la tarjeta de estado cuando el reinicio no es normal.

import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { PieDiagnostico, TarjetaEstado, textoReinicio } from "@/app/componentes/tarjeta-estado";
import { ClienteEstacion, ErrorEstacion, comprobarEstado } from "@/lib/api-estacion/cliente";
import { EstacionSimulada } from "../simulador/estacion-simulada";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Crudo = Record<string, any>;

function crudo(): Crudo {
  const sim = new EstacionSimulada({ nombre: "caja1", aleatorio: () => 0.5 });
  sim.paso(10);
  return structuredClone(sim.estado()) as unknown as Crudo;
}

function html(estado: ReturnType<typeof comprobarEstado>): string {
  return renderToStaticMarkup(createElement(TarjetaEstado, { estado }));
}

describe("diagnostico en /api/estado", () => {
  it("acepta un estado sin diagnostico (firmware antiguo) y no muestra nada", () => {
    const e = crudo();
    delete e.diagnostico;
    const estado = comprobarEstado(e);
    expect(estado).not.toHaveProperty("diagnostico");
    expect(textoReinicio(estado.diagnostico)).toBeNull();
    expect(html(estado)).not.toContain("reinicio");
  });

  it("lee el grupo del simulador, que anuncia la capacidad", () => {
    const sim = new EstacionSimulada({ nombre: "caja1" });
    expect(sim.info().capacidades).toContain("diagnostico");
    const estado = comprobarEstado(crudo());
    expect(estado.diagnostico).toMatchObject({ motivo_reinicio: "encendido", memoria_minima_bytes: 151208 });
    expect(estado.diagnostico?.ciclo_maximo_ms).toBeGreaterThanOrEqual(250);
  });

  it("acepta ciclo_maximo_ms null e ignora campos desconocidos del grupo", () => {
    const e = crudo();
    e.diagnostico = { motivo_reinicio: "panico", memoria_libre_bytes: 1, memoria_minima_bytes: 1, ciclo_maximo_ms: null, futuro: 3 };
    const estado = comprobarEstado(e);
    expect(estado.diagnostico).toEqual({ motivo_reinicio: "panico", memoria_libre_bytes: 1, memoria_minima_bytes: 1, ciclo_maximo_ms: null });
  });

  it.each([
    ["no es un objeto", (e: Crudo) => (e.diagnostico = "encendido")],
    ["sin motivo_reinicio", (e: Crudo) => delete e.diagnostico.motivo_reinicio],
    ["memoria como texto", (e: Crudo) => (e.diagnostico.memoria_libre_bytes = "mucha")],
    ["sin ciclo_maximo_ms", (e: Crudo) => delete e.diagnostico.ciclo_maximo_ms],
  ])("si viene roto (%s): respuesta_invalida", (_nombre, romper) => {
    const e = crudo();
    romper(e);
    let error: unknown;
    try {
      comprobarEstado(e);
    } catch (x) {
      error = x;
    }
    expect(error).toBeInstanceOf(ErrorEstacion);
    expect((error as ErrorEstacion).codigo).toBe("respuesta_invalida");
    expect((error as ErrorEstacion).message).toMatch(/diagnostico/);
  });

  it("la tarjeta no dice nada si la placa arrancó al darle corriente", () => {
    expect(html(comprobarEstado(crudo()))).not.toContain("Último reinicio");
  });

  it.each([
    ["perro_guardian", "perro guardián"],
    ["caida_tension", "caída de tensión"],
    ["reinicio_pedido", "pedido"],
    ["panico", "pánico"],
    ["otro", "otro motivo"],
    ["algo_nuevo", "algo_nuevo"],
  ])("la tarjeta muestra el motivo %s", (motivo, texto) => {
    const e = crudo();
    e.diagnostico.motivo_reinicio = motivo;
    const salida = html(comprobarEstado(e));
    expect(salida).toContain("Último reinicio:");
    expect(salida).toContain(texto);
    // El pie de diagnóstico, suelto, dice lo mismo.
    const pie = renderToStaticMarkup(createElement(PieDiagnostico, { estado: comprobarEstado(e) }));
    expect(pie).toContain(`<p class="meta reinicio">Último reinicio: `);
    expect(pie).toContain(texto);
    expect(pie).not.toContain("<dl");
  });

  it("el cliente lo lee del simulador por HTTP", async () => {
    const sim = new EstacionSimulada({ nombre: "caja1" });
    sim.motivoReinicio = "perro_guardian";
    const f = (async () => new Response(JSON.stringify(sim.estado()), { status: 200 })) as typeof fetch;
    const estado = await new ClienteEstacion("10.0.0.9", { fetch: f }).estado();
    expect(estado.diagnostico?.motivo_reinicio).toBe("perro_guardian");
  });
});
