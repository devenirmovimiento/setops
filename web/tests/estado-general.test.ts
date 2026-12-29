// El estado general de una caja (src/lib/estado-general.ts): sale de la cola de «Qué toca
// ahora», más las salidas paradas por una salvaguarda.
import { describe, expect, it } from "vitest";
import type { EstadoEstacion } from "@/lib/api-estacion/tipos";
import { cajaQueToca, estadoGeneral } from "@/lib/estado-general";
import { pestanasConMarcas, pestanasEstacion, rutaPlaca } from "@/lib/secciones-estacion";
import { ordenarSalidas } from "@/lib/explicacion";
import { colaQueToca, type AlertaQueToca, type AvisoQueToca } from "@/lib/que-toca";
import { estaPospuesta } from "@/lib/alertas";
import { ESTADO } from "@/app/referencia/componentes/piezas/estado-estacion";

const cola = (
  estado: EstadoEstacion | null,
  { conexion = "conectada", alertas = [], avisos = [] }: { conexion?: "conectada" | "desconectada" | "comprobando"; alertas?: AlertaQueToca[]; avisos?: AvisoQueToca[] } = {},
) => {
  const caja = cajaQueToca({ id: 1, nombre: "caja1", conexion, estado, alertas, avisos });
  return { id: 1, conexion, estado, cola: colaQueToca({ cajas: [caja], tareas: [], inicioHoy_s: 0 }) };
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
    expect(g.motivos).toEqual(["Sensor caído", "Humedad fuera de consigna"]);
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

describe("estadoGeneral: detalles (la lista que abre el chip)", () => {
  it("no responde: su frase y «Ver su placa»", () => {
    const g = estadoGeneral(cola(ESTADO, { conexion: "desconectada", avisos: [{ tipo: "desconectada", mensaje: "caja1 no responde desde hace 5 min (ECONNREFUSED)" }] }));
    expect(g.detalles).toEqual([
      { clave: "1:sin_respuesta", gravedad: "grave", titulo: "No responde", detalle: "caja1 no responde desde hace 5 min", ir: { href: rutaPlaca(1), texto: "Ver su placa" } },
    ]);
    expect(g.motivos).toEqual(["No responde"]);
  });

  it("depósito sin agua: su frase e «Ir a la caja»", () => {
    const g = estadoGeneral(cola(con({ sensores: { ...ESTADO.sensores, deposito: { instalado: true, ok: false } } })));
    expect(g.nivel).toBe("grave");
    expect(g.detalles).toEqual([
      { clave: "1:sin_agua", gravedad: "grave", titulo: "Depósito sin agua", detalle: "Los atomizadores no pueden humedecer.", ir: { href: "/estaciones/1", texto: "Ir a la caja" } },
    ]);
  });

  it("una alerta: su mensaje como frase, en el mismo orden que los motivos (lo grave primero)", () => {
    const a = { ...alerta("aviso", "humedad fuera de consigna"), mensaje: "Lleva 20 min por debajo de 87 %." };
    const g = estadoGeneral(cola(ESTADO, { alertas: [a, alerta("grave", "sensor caído", "fallo_sensor")] }));
    expect(g.detalles.map((d) => d.titulo)).toEqual(g.motivos);
    expect(g.detalles[0]).toMatchObject({ gravedad: "grave", titulo: "Sensor caído" });
    expect(g.detalles[1]).toMatchObject({ gravedad: "aviso", detalle: "Lleva 20 min por debajo de 87 %.", ir: { href: "/estaciones/1", texto: "Ir a la caja" } });
  });

  it("una salida parada por salvaguarda: su frase y el enlace a la caja", () => {
    const parado = con({
      actuadores: { ...ESTADO.actuadores, atomizador_a: { ...ESTADO.actuadores.atomizador_a, encendido: false, motivo: "sin_efecto", bloqueo_restante_s: 300 } },
    });
    const g = estadoGeneral({ id: 7, conexion: "conectada", estado: parado, cola: [] });
    expect(g.nivel).toBe("aviso");
    expect(g.detalles).toEqual([
      {
        clave: "salvaguarda:atomizador_a",
        gravedad: "aviso",
        titulo: expect.stringMatching(/parado, sin efecto$/),
        detalle: expect.stringMatching(/sin mover la medida/),
        ir: { href: "/estaciones/7", texto: "Ir a la caja" },
      },
    ]);
  });

  it("en orden y sin datos, sin lista; en pausa, la pausa", () => {
    expect(estadoGeneral(cola(ESTADO)).detalles).toEqual([]);
    expect(estadoGeneral(cola(null, { conexion: "comprobando" })).detalles).toEqual([]);
    expect(estadoGeneral(cola(con({ pausa: { activa: true, restante_s: 600 } }))).detalles).toEqual([
      expect.objectContaining({ gravedad: "info", titulo: "En pausa de mantenimiento", ir: { href: "/estaciones/1", texto: "Ir a la caja" } }),
    ]);
  });
});

describe("estadoGeneral: un mantenimiento que toca", () => {
  const deposito: AlertaQueToca = {
    id: 7,
    regla: "mantenimiento",
    clave: "deposito",
    gravedad: "aviso",
    titulo: "toca rellenar el depósito",
    mensaje: "Hace 9 días que no se apunta.",
    desde: 0,
  };
  const ahora_s = 1_000_000;

  it("solo un mantenimiento vencido: es un aviso, que lo nombra y lo lista con su enlace para apuntarlo", () => {
    const g = estadoGeneral(cola(ESTADO, { alertas: [deposito] }));
    expect(g).toMatchObject({ nivel: "aviso", texto: "1 mantenimiento", mantenimientos: 1, motivos: ["Toca rellenar el depósito"] });
    expect(g.detalles).toEqual([
      {
        clave: "1:alerta:7",
        gravedad: "aviso",
        titulo: "Toca rellenar el depósito",
        detalle: "Hace 9 días que no se apunta.",
        ir: { href: "/estaciones/1/mantenimiento#mantenimiento", texto: "Apuntarlo" },
      },
    ]);
  });

  it("varios: «N mantenimientos»", () => {
    const g = estadoGeneral(cola(ESTADO, { alertas: [deposito, { ...deposito, id: 8, clave: "filtro", titulo: "toca limpiar el filtro" }] }));
    expect(g).toMatchObject({ nivel: "aviso", texto: "2 mantenimientos", mantenimientos: 2 });
    expect(g.detalles).toHaveLength(2);
  });

  it("pospuesto: «En orden» (las páginas no pasan las alertas pospuestas)", () => {
    const pospuesta = { ...deposito, estado: "activa" as const, pospuesta_hasta: ahora_s + 3600 };
    const alertas = [pospuesta].filter((a) => !estaPospuesta(a, ahora_s));
    const g = estadoGeneral(cola(ESTADO, { alertas }));
    expect(g).toMatchObject({ nivel: "bien", texto: "En orden", detalles: [] });
    expect(g.mantenimientos).toBeUndefined();
  });

  it("con un aviso además: cuenta como uno más («2 avisos»)", () => {
    const g = estadoGeneral(cola(ESTADO, { alertas: [deposito, alerta("aviso", "humedad fuera de consigna")] }));
    expect(g).toMatchObject({ nivel: "aviso", texto: "2 avisos" });
    expect([...g.motivos].sort()).toEqual(["Humedad fuera de consigna", "Toca rellenar el depósito"]);
    expect(g.mantenimientos).toBeUndefined();
  });

  it("en pausa: la pausa, como siempre", () => {
    expect(estadoGeneral(cola(con({ pausa: { activa: true, restante_s: 600 } }), { alertas: [deposito] }))).toMatchObject({ nivel: "parada", texto: "En pausa" });
  });
});

describe("marcas de las pestañas de la estación (pestanasConMarcas)", () => {
  const base = pestanasEstacion(1);
  const marca = (p: ReturnType<typeof pestanasConMarcas>, id: string) => p.find((x) => x.id === id)?.marca;
  const bien = { nivel: "bien" as const, texto: "En orden", motivos: [], detalles: [] };

  it("sin nada pendiente, ninguna", () => {
    expect(pestanasConMarcas(base, bien, 0, null).every((p) => !p.marca)).toBe(true);
  });

  it("solo un mantenimiento vencido: la marca va en «Mantenimiento», no también en «Ahora»", () => {
    const p = pestanasConMarcas(base, { nivel: "aviso", texto: "1 mantenimiento", mantenimientos: 1, motivos: [], detalles: [] }, 1, null);
    expect(marca(p, "ahora")).toBeUndefined();
    expect(marca(p, "mantenimiento")).toEqual({ tono: "aviso", etiqueta: "1 mantenimiento vencido" });
  });

  it("«Ahora» con los avisos; «Mantenimiento» con lo vencido o, si no, el firmware nuevo", () => {
    const p = pestanasConMarcas(base, { nivel: "grave", texto: "1 grave", motivos: [], detalles: [] }, 2, "0.23.0");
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
      ventilador_int: a("recirculacion"),
    }).map(([id]) => id);
    expect(orden).toEqual(["atomizador_a", "atomizador_b", "atomizador_c", "ventilador", "ventilador_int", "calentador", "luz"]);
  });
});
