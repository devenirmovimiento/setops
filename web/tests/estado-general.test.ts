// El estado general de una caja (src/lib/estado-general.ts): sale de la cola de «Qué toca
// ahora», más las salidas paradas por una salvaguarda.
import { describe, expect, it } from "vitest";
import type { EstadoEstacion } from "@/lib/api-estacion/tipos";
import { cajaQueToca, estadoGeneral } from "@/lib/estado-general";
import { pestanasConMarcas, pestanasEstacion } from "@/lib/secciones-estacion";
import { ordenarSalidas } from "@/lib/explicacion";
import { colaQueToca, type AlertaQueToca, type AvisoQueToca } from "@/lib/que-toca";
import { ESTADO } from "@/app/referencia/componentes/piezas/estado-estacion";

const cola = (
  estado: EstadoEstacion | null,
  { conexion = "conectada", alertas = [], avisos = [] }: { conexion?: "conectada" | "desconectada" | "comprobando"; alertas?: AlertaQueToca[]; avisos?: AvisoQueToca[] } = {},
) => {
  const caja = cajaQueToca({ id: 1, nombre: "caja1", conexion, estado, alertas, avisos });
  return { conexion, estado, cola: colaQueToca({ cajas: [caja], tareas: [], inicioHoy_s: 0 }) };
};
const alerta = (gravedad: "aviso" | "grave", titulo: string, regla = "humedad"): AlertaQueToca => ({
  id: Math.random(),
  regla,
  clave: "",
  gravedad,
  titulo,
  mensaje: "",
  desde: 0,
});
const con = (cambios: Partial<EstadoEstacion>): EstadoEstacion => ({ ...ESTADO, ...cambios });

describe("estadoGeneral", () => {
  it("sin nada pendiente: «En orden»", () => {
    expect(estadoGeneral(cola(ESTADO))).toMatchObject({ nivel: "bien", texto: "En orden" });
  });

  it("cuenta avisos y graves", () => {
    expect(estadoGeneral(cola(ESTADO, { alertas: [alerta("aviso", "humedad fuera de consigna"), alerta("aviso", "CO₂ alto", "co2")] }))).toMatchObject({
      nivel: "aviso",
      texto: "2 avisos",
    });
    const g = estadoGeneral(cola(ESTADO, { alertas: [alerta("grave", "sensor caído", "fallo_sensor"), alerta("aviso", "humedad fuera de consigna")] }));
    expect(g).toMatchObject({ nivel: "grave", texto: "1 grave · 1 aviso" });
    expect(g.motivos).toEqual(["sensor caído", "humedad fuera de consigna"]);
  });

  it("desconectada: «No responde»; sin primer estado: «Sin datos»", () => {
    expect(estadoGeneral(cola(ESTADO, { conexion: "desconectada" }))).toMatchObject({ nivel: "grave", texto: "No responde" });
    expect(estadoGeneral(cola(null, { conexion: "comprobando" }))).toMatchObject({ nivel: "sin-datos", texto: "Sin datos" });
  });

  it("pausa y fuera de servicio: «parada», salvo que haya algo peor", () => {
    expect(estadoGeneral(cola(con({ pausa: { activa: true, restante_s: 600 } })))).toMatchObject({ nivel: "parada", texto: "En pausa" });
    expect(estadoGeneral(cola(con({ fuera_de_servicio: true })))).toMatchObject({ nivel: "parada", texto: "Fuera de servicio" });
    expect(estadoGeneral(cola(con({ fuera_de_servicio: true }), { alertas: [alerta("aviso", "algo")] }))).toMatchObject({ nivel: "aviso" });
  });

  it("una salida parada por su tiempo máximo es un aviso, sin contarla dos veces si ya hay alerta", () => {
    const parado = con({
      actuadores: { ...ESTADO.actuadores, calentador: { ...ESTADO.actuadores.calentador, encendido: false, motivo: "tiempo_maximo", bloqueo_restante_s: 300 } },
    });
    const solo = estadoGeneral(cola(parado));
    expect(solo).toMatchObject({ nivel: "aviso", texto: "1 aviso" });
    expect(solo.motivos[0]).toMatch(/Calentador/);
    expect(estadoGeneral(cola(parado, { alertas: [alerta("aviso", "calentador en su tiempo máximo", "tiempo_maximo")] }))).toMatchObject({ texto: "1 aviso" });
  });

  it("una medida fuera de banda sin alerta no cambia el estado (la niebla a ráfagas parpadea)", () => {
    expect(estadoGeneral(cola(con({ control: { ...ESTADO.control, humedad_pct: 60 } })))).toMatchObject({ nivel: "bien" });
  });
});

describe("marcas de las pestañas de la estación (pestanasConMarcas)", () => {
  const base = pestanasEstacion(1);
  const marca = (p: ReturnType<typeof pestanasConMarcas>, id: string) => p.find((x) => x.id === id)?.marca;
  const bien = { nivel: "bien" as const, texto: "En orden", motivos: [] };

  it("sin nada pendiente, ninguna", () => {
    expect(pestanasConMarcas(base, bien, 0, null).every((p) => !p.marca)).toBe(true);
  });

  it("«Ahora» con los avisos; «Mantenimiento» con lo vencido o, si no, el firmware nuevo", () => {
    const p = pestanasConMarcas(base, { nivel: "grave", texto: "1 grave", motivos: [] }, 2, "0.23.0");
    expect(marca(p, "ahora")).toEqual({ tono: "peligro", etiqueta: "1 grave" });
    expect(marca(p, "mantenimiento")).toEqual({ tono: "aviso", etiqueta: "2 mantenimientos vencidos" });
    expect(marca(pestanasConMarcas(base, bien, 0, "0.23.0"), "mantenimiento")).toEqual({ tono: "info", etiqueta: "firmware 0.23.0 disponible" });
    expect(marca(p, "historico")).toBeUndefined();
  });
});

describe("ordenarSalidas", () => {
  it("por función y, dentro, en el orden en que llegan: el atomizador C va con A y B", () => {
    const a = (funcion?: string) => ({ funcion });
    const orden = ordenarSalidas({
      atomizador_a: a(),
      atomizador_b: a(),
      ventilador: a(),
      calentador: a(),
      luz: a("luz"),
      atomizador_c: a("humedad"),
      ventilador_interior: a("recirculacion"),
    }).map(([id]) => id);
    expect(orden).toEqual(["atomizador_a", "atomizador_b", "atomizador_c", "ventilador", "ventilador_interior", "calentador", "luz"]);
  });
});
