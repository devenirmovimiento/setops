// «Qué toca ahora» y «Lo próximo» del panel de inicio (src/lib/que-toca.ts): una sola cola con
// las tareas que tocan y lo que pasa en las cajas, priorizada y sin repetir nada.

import { describe, expect, it } from "vitest";
import { COPIA_ATRASADA_S, colaQueToca, elementosCopias, finDeFase, gruposQueToca, loProximo, sinAlertasActivas, type AlertaQueToca, type CajaQueToca } from "@/lib/que-toca";
import type { TareaConNombres } from "@/lib/tareas";

const HOY = 1_780_000_000;

function caja(id: number, extra: Partial<CajaQueToca> = {}): CajaQueToca {
  return {
    id,
    nombre: `caja${id}`,
    conexion: "conectada",
    alertas: [],
    avisos: [],
    sinAgua: false,
    fueraDeServicio: false,
    pausa_s: null,
    rutas: { caja: `/estaciones/${id}`, placa: `/estaciones/${id}/composicion`, mantenimiento: `/estaciones/${id}/mantenimiento#mantenimiento` },
    ...extra,
  };
}

let idAlerta = 0;
function alerta(regla: string, gravedad: "aviso" | "grave" = "aviso", extra: Partial<AlertaQueToca> = {}): AlertaQueToca {
  idAlerta += 1;
  return { id: idAlerta, regla, clave: "", gravedad, titulo: `Alerta ${regla}`, mensaje: "", desde: HOY - 3600, ...extra };
}

function tarea(id: number, vence: number | null, extra: Partial<TareaConNombres> = {}): TareaConNombres {
  return {
    id,
    tipo: "cultivo",
    titulo: `Tarea ${id}`,
    detalle: "",
    cultivo_id: null,
    estacion_id: null,
    vence,
    repetir_dias: null,
    hecha_en: null,
    creada_en: HOY - 86_400,
    borrada_en: null,
    fase: null,
    programacion_id: null,
    mantenimiento: null,
    insumo_id: null,
    cultivo_nombre: null,
    estacion_nombre: null,
    ...extra,
  };
}

describe("las copias de seguridad en la cola", () => {
  const copias = (extra: Partial<Parameters<typeof elementosCopias>[0]> = {}) => ({
    configuradas: true,
    ultima: HOY - 3600,
    ok: true as boolean | null,
    error: null as string | null,
    fallandoDesde: null as number | null,
    ...extra,
  });

  it("grave si el último intento falló, sin caja y con el motivo", () => {
    const [e, ...resto] = elementosCopias(copias({ ok: false, error: "EACCES", fallandoDesde: HOY - 600 }), HOY);
    expect(resto).toEqual([]);
    expect(e).toMatchObject({ tipo: "copia", gravedad: "grave", caja: null, desde: HOY - 600, ir: { href: "/sistema#copia" } });
    expect(e.detalle).toContain("EACCES");
  });

  it("aviso si la última copia tiene más de dos días, y nada si es reciente o no hay copias configuradas", () => {
    expect(elementosCopias(copias({ ultima: HOY - COPIA_ATRASADA_S - 60 }), HOY)).toEqual([
      expect.objectContaining({ tipo: "copia", gravedad: "aviso", caja: null, desde: HOY - COPIA_ATRASADA_S - 60 }),
    ]);
    expect(elementosCopias(copias({ ultima: HOY - COPIA_ATRASADA_S + 60 }), HOY)).toEqual([]);
    expect(elementosCopias(copias({ ultima: null, ok: null }), HOY)).toEqual([]);
    expect(elementosCopias({ configuradas: false, ultima: null, ok: null, error: null, fallandoDesde: null }, HOY)).toEqual([]);
  });

  it("se ordenan con lo demás y no cuentan en ninguna caja", () => {
    const sistema = elementosCopias(copias({ ok: false, error: "x", fallandoDesde: HOY - 60 }), HOY);
    const cola = colaQueToca({
      cajas: [caja(1, { alertas: [alerta("temperatura", "aviso")] })],
      tareas: [tarea(1, HOY - 86_400 * 2)],
      inicioHoy_s: HOY - 3600,
      sistema,
    });
    expect(cola.map((e) => e.tipo)).toEqual(["copia", "tarea", "alerta"]);
    expect(cola.filter((e) => e.caja?.id === 1).map((e) => e.tipo)).toEqual(["alerta"]);
  });
});

describe("colaQueToca", () => {
  it("prioriza: lo grave, las tareas vencidas, los avisos, las tareas de hoy y lo que solo informa", () => {
    const cola = colaQueToca({
      cajas: [
        caja(1, { alertas: [alerta("humedad")], fueraDeServicio: true }),
        caja(2, { alertas: [alerta("fallo_sensor", "grave")], pausa_s: 600 }),
      ],
      tareas: [tarea(10, HOY + 3600), tarea(11, HOY - 2 * 86_400)],
      inicioHoy_s: HOY,
    });
    expect(cola.map((e) => [e.tipo, e.gravedad])).toEqual([
      ["alerta", "grave"],
      ["tarea", "aviso"],
      ["alerta", "aviso"],
      ["tarea", "info"],
      ["fuera_de_servicio", "info"],
      ["pausa", "info"],
    ]);
    expect(cola[1].tarea?.id).toBe(11);
    expect(cola[1].vencida).toBe(true);
    expect(cola[3].vencida).toBe(false);
    // Las claves no se repiten.
    expect(new Set(cola.map((e) => e.clave)).size).toBe(cola.length);
  });

  it("la caja que no responde sale una vez, sin su alerta ni su aviso de desconexión, y lleva a su placa", () => {
    const cola = colaQueToca({
      cajas: [
        caja(1, {
          conexion: "desconectada",
          alertas: [alerta("desconectada", "grave", { desde: HOY - 600 })],
          avisos: [{ tipo: "desconectada", mensaje: "No responde desde hace 10 min (ECONNREFUSED)" }],
          // Con la caja caída, su depósito, su pausa y su servicio son datos viejos.
          sinAgua: true,
          pausa_s: 60,
          fueraDeServicio: true,
        }),
      ],
      tareas: [],
      inicioHoy_s: HOY,
    });
    expect(cola).toHaveLength(1);
    expect(cola[0]).toMatchObject({ tipo: "sin_respuesta", gravedad: "grave", detalle: "No responde desde hace 10 min", desde: HOY - 600 });
    expect(cola[0].ir).toEqual({ href: "/estaciones/1/composicion", texto: "Ver su placa" });
  });

  it("con el depósito sin agua no sale también el fallo de su sensor, ni los avisos de sensores si ya está su alerta", () => {
    const cola = colaQueToca({
      cajas: [
        caja(1, {
          sinAgua: true,
          alertas: [alerta("fallo_sensor", "grave", { clave: "deposito" })],
          avisos: [
            { tipo: "fallo_sensor", mensaje: "SHT45: no responde" },
            { tipo: "condensacion", mensaje: "Riesgo de condensación" },
          ],
        }),
      ],
      tareas: [],
      inicioHoy_s: HOY,
    });
    expect(cola.map((e) => e.tipo)).toEqual(["sin_agua", "aviso"]);
    expect(cola[1].titulo).toBe("Riesgo de condensación");
  });

  it("un mantenimiento vencido se apunta; si ya tiene su tarea en la cola, sale como la tarea", () => {
    const mantenimiento = alerta("mantenimiento", "aviso", { clave: "filtro", titulo: "toca cambiar el filtro" });
    let cola = colaQueToca({ cajas: [caja(1, { alertas: [mantenimiento] })], tareas: [], inicioHoy_s: HOY });
    expect(cola).toHaveLength(1);
    expect(cola[0]).toMatchObject({ tipo: "mantenimiento", titulo: "Toca cambiar el filtro", ir: null });
    expect(cola[0].apuntar).toEqual({ href: "/estaciones/1/mantenimiento#mantenimiento", texto: "Apuntarlo" });

    cola = colaQueToca({
      cajas: [caja(1, { alertas: [mantenimiento] })],
      tareas: [tarea(5, HOY, { tipo: "mantenimiento", estacion_id: 1, estacion_nombre: "caja1", mantenimiento: "filtro" })],
      inicioHoy_s: HOY,
    });
    expect(cola.map((e) => e.tipo)).toEqual(["tarea"]);
    expect(cola[0].caja).toEqual({ id: 1, nombre: "caja1" });
    // La de otra caja no la tapa.
    cola = colaQueToca({
      cajas: [caja(1, { alertas: [mantenimiento] })],
      tareas: [tarea(5, HOY, { tipo: "mantenimiento", estacion_id: 2, mantenimiento: "filtro" })],
      inicioHoy_s: HOY,
    });
    expect(cola.map((e) => e.tipo).sort()).toEqual(["mantenimiento", "tarea"]);
  });

  it("cada alerta activa sale una vez", () => {
    const alertas = [alerta("humedad"), alerta("co2"), alerta("tiempo_maximo", "grave")];
    const cola = colaQueToca({ cajas: [caja(1, { alertas })], tareas: [], inicioHoy_s: HOY });
    for (const a of alertas) expect(cola.filter((e) => e.clave === `1:alerta:${a.id}`)).toHaveLength(1);
  });

  it("las tareas llevan a su cultivo o a su insumo, y las que no tienen fecha no tocan", () => {
    const cola = colaQueToca({
      cajas: [],
      tareas: [tarea(1, HOY, { cultivo_id: 7, cultivo_nombre: "Gírgola" }), tarea(2, HOY, { insumo_id: 3 }), tarea(3, null)],
      inicioHoy_s: HOY,
    });
    expect(cola.map((e) => e.ir)).toEqual([
      { href: "/cultivos/7", texto: "Ir a Gírgola" },
      { href: "/inventario/3", texto: "Ir al inventario" },
    ]);
  });
});

describe("gruposQueToca", () => {
  it("parte la cola en urgente, las cajas, tareas vencidas y para hoy, sin los grupos vacíos", () => {
    const cola = colaQueToca({
      cajas: [
        caja(1, { alertas: [alerta("humedad")], fueraDeServicio: true }),
        caja(2, { alertas: [alerta("fallo_sensor", "grave")], pausa_s: 600 }),
      ],
      tareas: [tarea(10, HOY + 3600), tarea(11, HOY - 2 * 86_400)],
      inicioHoy_s: HOY,
      sistema: elementosCopias({ configuradas: true, ultima: HOY - 3 * 86_400, ok: true, error: null, fallandoDesde: null }, HOY),
    });
    const grupos = gruposQueToca(cola);
    expect(grupos.map((g) => [g.grupo, g.rotulo])).toEqual([
      ["urgente", "Urgente"],
      ["cajas", "Las cajas"],
      ["vencidas", "Tareas vencidas"],
      ["hoy", "Para hoy"],
    ]);
    expect(grupos.map((g) => g.elementos.map((e) => e.tipo))).toEqual([
      ["alerta"],
      // Dentro del grupo, el orden de la cola: los avisos antes de lo que solo informa.
      ["copia", "alerta", "fuera_de_servicio", "pausa"],
      ["tarea"],
      ["tarea"],
    ]);
    // No se pierde ni se repite nada.
    expect(grupos.flatMap((g) => g.elementos).length).toBe(cola.length);
    expect(gruposQueToca(colaQueToca({ cajas: [], tareas: [tarea(10, HOY + 3600)], inicioHoy_s: HOY })).map((g) => g.grupo)).toEqual(["hoy"]);
    expect(gruposQueToca([])).toEqual([]);
  });
});

describe("«Lo último» sin las alertas activas", () => {
  it("quita las entradas de las alertas que siguen activas y deja las demás", () => {
    const entradas = [
      { clave: "aa000000000004", tipo: "alerta" },
      { clave: "aa000000000005", tipo: "alerta" },
      { clave: "ev000000000004", tipo: "incidencia" },
    ];
    expect(sinAlertasActivas(entradas, [4]).map((e) => e.clave)).toEqual(["aa000000000005", "ev000000000004"]);
  });
});

describe("«Lo próximo»", () => {
  it("el fin de la fase: lo que le queda en días; sin duración, no se sabe", () => {
    expect(finDeFase(HOY, { dia: 3, de: 7 })).toBe(HOY + 4 * 86_400);
    expect(finDeFase(HOY, { dia: 9, de: 7 })).toBe(HOY);
    expect(finDeFase(HOY, { dia: 3, de: null })).toBeNull();
  });

  it("por fecha, lo que no tiene fecha al final y como mucho el límite", () => {
    const cultivo = { id: 1, nombre: "Gírgola" };
    const lista = loProximo(
      {
        fases: [{ tipo: "fase", clave: "fase:1", cuando: HOY + 5 * 86_400, cultivo, caja: "caja1", fase: "Reposo", aplica: true }],
        cosechas: [
          { tipo: "cosecha", clave: "cosecha:1", cuando: null, cultivo, fase: "Fructificación" },
          { tipo: "cosecha", clave: "cosecha:2", cuando: HOY + 86_400, cultivo: { id: 2, nombre: "Shiitake" }, fase: "Fructificación" },
        ],
        tareas: [tarea(9, HOY + 2 * 86_400), tarea(10, null)],
      },
      8,
    );
    expect(lista.map((e) => e.clave)).toEqual(["cosecha:2", "tarea:9", "fase:1", "cosecha:1"]);
    expect(loProximo({ fases: [], cosechas: [], tareas: [tarea(1, HOY), tarea(2, HOY + 1)] }, 1).map((e) => e.clave)).toEqual(["tarea:1"]);
  });
});
