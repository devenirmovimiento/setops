// «Registro › Alertas» de una estación (src/app/estaciones/[id]/secciones/registro.tsx): sin
// alertas resueltas no se queda en un título sin nada debajo, sino en un estado vacío que lo
// dice, enlaza al centro de alertas y, si hay alguna activa, lo cuenta.

import type { DatabaseSync } from "node:sqlite";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Alerta } from "@/lib/alertas";
import { abrirBaseDeDatos } from "@/lib/db";
import { guardarEstacion } from "@/lib/estaciones";
import type { ContextoPanel } from "@/app/estaciones/[id]/secciones/contexto";
import { EstacionSimulada } from "../simulador/estacion-simulada";

const compartida = vi.hoisted(() => ({ db: null as DatabaseSync | null }));
vi.mock("@/lib/db", async (original) => ({
  ...(await original<typeof import("@/lib/db")>()),
  db: () => compartida.db!,
}));

beforeEach(() => {
  compartida.db = abrirBaseDeDatos(":memory:");
});
afterEach(() => {
  compartida.db?.close();
  compartida.db = null;
});

function contexto(alertas: Partial<Alerta>[] = []): ContextoPanel {
  return {
    estacion: { id: 1, nombre: "caja1" },
    alertas,
    ruta: "/estaciones/1/registro",
    parametros: {},
    zona: "Europe/Madrid",
    pagina: "registro",
  } as unknown as ContextoPanel;
}

/** El estado vacío, sin la ayuda de la sección (que también habla de las activas). */
function vacio(html: string): string {
  return html.slice(html.indexOf("data-sin-resueltas"));
}

async function pintar(ctx: ContextoPanel): Promise<string> {
  const { SeccionAlertas } = await import("@/app/estaciones/[id]/secciones/registro");
  return renderToStaticMarkup(createElement(SeccionAlertas, { ctx }));
}

describe("Registro › Alertas sin resueltas", () => {
  it("pinta el estado vacío con el enlace al centro de alertas", async () => {
    const html = await pintar(contexto());
    expect(html).toContain("data-sin-resueltas");
    expect(html).toContain('data-vacio="todavia"');
    expect(html).toContain("Esta caja no tiene alertas resueltas.");
    expect(html).toMatch(/<a [^>]*href="\/actividad\/alertas"[^>]*>Ir al centro de alertas<\/a>/);
    expect(vacio(html)).not.toContain("alerta activa");
    expect(html).not.toContain("<h3>Resueltas</h3>");
  });

  it("si hay activas, lo dice", async () => {
    expect(vacio(await pintar(contexto([{ id: 1 }])))).toContain("Tiene 1 alerta activa: la verás en el centro de alertas.");
    expect(vacio(await pintar(contexto([{ id: 1 }, { id: 2 }])))).toContain("Tiene 2 alertas activas: las verás en el centro de alertas.");
  });

  it("con resueltas, la tabla y no el estado vacío", async () => {
    const db = compartida.db!;
    const { estacion } = guardarEstacion(new EstacionSimulada({ nombre: "caja1", aleatorio: () => 0.5 }).info(), "10.0.0.9", "manual", db);
    db.prepare(
      `INSERT INTO alertas (estacion_id, regla, clave, gravedad, titulo, mensaje, desde, activada_en, estado, resuelta_en)
       VALUES (?, 'humedad', '', 'aviso', 'humedad fuera de consigna', 'Humedad baja', 100, 200, 'resuelta', 200)`,
    ).run(estacion.id);
    const html = await pintar({ ...contexto(), estacion } as ContextoPanel);
    expect(html).not.toContain("data-sin-resueltas");
    expect(html).toContain("<h3>Resueltas</h3>");
    expect(html).toContain("Humedad fuera de consigna");
  });
});
