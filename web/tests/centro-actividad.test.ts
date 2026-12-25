// Centro de actividad (src/lib/centro-actividad.ts): la mezcla de fuentes en orden, la
// paginación por cursor sin saltos ni repeticiones con sucesos a la misma hora, los filtros
// y la marca de novedades.

import type { DatabaseSync } from "node:sqlite";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// Las páginas usan la conexión compartida: en los tests, la base de cada test.
const compartida = vi.hoisted(() => ({ db: null as DatabaseSync | null, cookie: undefined as string | undefined }));
vi.mock("@/lib/db", async (original) => ({
  ...(await original<typeof import("@/lib/db")>()),
  db: () => compartida.db!,
}));
vi.mock("next/headers", () => ({
  cookies: async () => ({ get: (k: string) => (k === "setops_actividad" && compartida.cookie ? { value: compartida.cookie } : undefined) }),
  headers: async () => new Headers(),
}));
vi.mock("next/navigation", async (original) => ({
  ...(await original<typeof import("next/navigation")>()),
  usePathname: () => "/actividad",
  useRouter: () => ({ refresh: () => {}, push: () => {}, replace: () => {} }),
}));
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));
// El panel no sondea nada en los tests.
vi.mock("@/lib/recolector", () => ({
  recolector: () => ({
    vivo: () => undefined,
    instantanea: async (estacion: { id: number }) => ({
      vivo: { estacionId: estacion.id, estado: null, consignas: null, ultimaRespuesta: null, consignasLeidas: null, ultimoIntento: null, error: null },
      conexion: "comprobando",
      avisos: [],
      ahora: Date.now(),
    }),
  }),
}));
import {
  agruparPorDia,
  corteDeLaVisita,
  leerMarcaActividad,
  textoMarcaActividad,
  contarActividad,
  corteNovedades,
  leerCursor,
  leerFiltroActividad,
  leerVisto,
  listarActividad,
  novedadesActividad,
  resumenActividad,
  separarNovedades,
  textoCursor,
  textoResumenActividad,
  tituloDia,
  type EntradaActividad,
} from "@/lib/centro-actividad";
import { abrirBaseDeDatos } from "@/lib/db";
import { AJUSTE_LO_ULTIMO_VISTO, MAX_VISTAS, leerVistoLoUltimo, loUltimo, marcarTodoVisto, marcarVista } from "@/lib/lo-ultimo-visto";
import { anotarEvento } from "@/lib/eventos";
import { anotarSucesoWeb } from "@/lib/sucesos-web";

const ZONA = "Europe/Madrid";
/** 2026-12-06 12:00 en Madrid. */
const AHORA = Date.UTC(2026, 11, 6, 11, 0, 0) / 1000;
const H = 3600;

let db: DatabaseSync;
let caja1: number;
let caja2: number;
let lote: number;

function estacion(nombre: string, mac: string): number {
  const r = db.prepare("INSERT INTO estaciones (mac, nombre, direccion, origen) VALUES (?, ?, ?, 'manual')").run(mac, nombre, `${nombre}.local`);
  return Number(r.lastInsertRowid);
}

function cultivo(estacionId: number, nombre: string, inicio: number, fin: number | null = null, extra: Record<string, unknown> = {}): number {
  const r = db
    .prepare("INSERT INTO cultivos (estacion_id, nombre, especie, inicio, fin, receta, cierre_motivo) VALUES (?, ?, ?, ?, ?, ?, ?)")
    .run(estacionId, nombre, (extra.especie as string) ?? "", inicio, fin, (extra.receta as string) ?? null, (extra.motivo as string) ?? null);
  const id = Number(r.lastInsertRowid);
  db.prepare("INSERT INTO estancias (cultivo_id, estacion_id, desde, hasta) VALUES (?, ?, ?, ?)").run(id, estacionId, inicio, fin);
  return id;
}

function anotacion(cultivoId: number, ts: number, tipo: string, texto: string, peso: number | null = null, borrada: number | null = null): number {
  const r = db
    .prepare("INSERT INTO anotaciones (cultivo_id, ts, tipo, texto, peso_g, borrada_en) VALUES (?, ?, ?, ?, ?, ?)")
    .run(cultivoId, ts, tipo, texto, peso, borrada);
  return Number(r.lastInsertRowid);
}

function alerta(estacionId: number, activada: number, resuelta: number | null, titulo = "Humedad baja") {
  db.prepare(
    `INSERT INTO alertas (estacion_id, regla, clave, estado, gravedad, titulo, mensaje, desde, activada_en, resuelta_en)
     VALUES (?, 'humedad', ?, ?, 'aviso', ?, 'por debajo de la banda', ?, ?, ?)`,
  ).run(estacionId, String(activada), resuelta === null ? "activa" : "resuelta", titulo, activada - 600, activada, resuelta);
}

function tarea(titulo: string, creada: number, hecha: number | null, cultivoId: number | null = null, borrada: number | null = null) {
  db.prepare("INSERT INTO tareas (tipo, titulo, cultivo_id, creada_en, hecha_en, borrada_en) VALUES ('cultivo', ?, ?, ?, ?, ?)").run(
    titulo,
    cultivoId,
    creada,
    hecha,
    borrada,
  );
}

function evento(estacionId: number, ts: number, tipo: string, mensaje: string, datos: Record<string, unknown> | null = null, gravedad: "info" | "aviso" | "grave" = "info") {
  anotarEvento(estacionId, { tipo, gravedad, mensaje, datos }, ts, db);
}

const todas = (filtro = {}) => listarActividad(filtro, { limite: 1000 }, db).entradas;
const claves = (es: EntradaActividad[]) => es.map((e) => `${e.tipo}:${e.texto}`);

beforeEach(() => {
  db = abrirBaseDeDatos(":memory:");
  compartida.db = db;
  compartida.cookie = undefined;
  caja1 = estacion("Caja 1", "aa:aa:aa:aa:aa:01");
  caja2 = estacion("Caja 2", "aa:aa:aa:aa:aa:02");
  lote = cultivo(caja1, "Ostra gris", AHORA - 10 * 24 * H, null, { especie: "Pleurotus ostreatus", receta: "Ostra" });
  cultivo(caja2, "Shiitake", AHORA - 30 * 24 * H, AHORA - 2 * H, { motivo: "terminado" });
});
afterEach(() => {
  db.close();
  compartida.db = null;
});

describe("mezcla de fuentes", () => {
  it("junta eventos, alertas, anotaciones, tareas, cultivos, reglas y copias, de lo más reciente a lo más antiguo", () => {
    evento(caja1, AHORA - 5 * H, "desconexion", "Ha dejado de responder", null, "aviso");
    evento(caja1, AHORA - 4 * H, "reconexion", "Vuelve a responder");
    alerta(caja1, AHORA - 4.5 * H, AHORA - 3.5 * H);
    anotacion(lote, AHORA - 3 * H, "cosecha", "primera oleada", 350);
    anotacion(lote, AHORA - 2.5 * H, "incidencia", "moho verde en una esquina");
    anotacion(lote, AHORA - 2.2 * H, "nota", "en la papelera", null, AHORA - H);
    tarea("Pesar la cosecha", AHORA - 1.5 * H, AHORA - 1.2 * H, lote);
    tarea("Borrada", AHORA - 1.4 * H, null, lote, AHORA - H);
    const r = db
      .prepare("INSERT INTO reglas (nombre, condicion, acciones, creada_en, actualizada_en, vigente_desde) VALUES ('Aviso de CO₂', '{}', '[]', 0, 0, 0)")
      .run();
    db.prepare("INSERT INTO regla_disparos (regla_id, ts, sujeto, estacion_id, valor) VALUES (?, ?, 'e:1', ?, '1450 ppm')").run(
      Number(r.lastInsertRowid),
      AHORA - 0.5 * H,
      caja1,
    );
    anotarSucesoWeb({ tipo: "copia", gravedad: "info", mensaje: "Copia de seguridad programada hecha: x.db" }, AHORA - 0.2 * H, db);

    const es = todas();
    expect(es.map((e) => e.tipo)).toEqual([
      "copia",
      "regla",
      "tarea_hecha",
      "tarea_creada",
      "cultivo_cierre",
      "incidencia",
      "cosecha",
      "alerta_resuelta",
      "reconexion",
      "alerta",
      "desconexion",
      "cultivo_inicio",
      "cultivo_inicio",
    ]);
    // Cada una con su caja o su cultivo, para enlazarlos.
    const cosecha = es.find((e) => e.tipo === "cosecha")!;
    expect(cosecha.texto).toBe("Cosecha de 350 g: primera oleada");
    expect(cosecha.cultivo).toEqual({ id: lote, nombre: "Ostra gris" });
    expect(cosecha.estacion).toEqual({ id: caja1, nombre: "Caja 1" });
    expect(es.find((e) => e.tipo === "cultivo_cierre")!.texto).toBe("Se cierra el cultivo (terminado)");
    expect(es.find((e) => e.tipo === "cultivo_inicio" && e.cultivo?.id === lote)!.texto).toBe(
      "Empieza el cultivo de Pleurotus ostreatus, con la receta «Ostra»",
    );
    expect(es.find((e) => e.tipo === "regla")!).toMatchObject({ texto: "Se dispara «Aviso de CO₂» (1450 ppm)", estacion: { id: caja1 } });
    expect(es.find((e) => e.tipo === "regla")!.enlace?.href).toMatch(/^\/reglas\/\d+$/);
    expect(es.find((e) => e.tipo === "alerta")!).toMatchObject({ importante: true, texto: "Humedad baja: por debajo de la banda" });
    expect(es.find((e) => e.tipo === "desconexion")!.importante).toBe(true);
    expect(es.find((e) => e.tipo === "incidencia")!.importante).toBe(true);
    expect(es.find((e) => e.tipo === "cosecha")!.importante).toBe(false);
    // Lo que está en la papelera no sale.
    expect(es.some((e) => e.texto === "en la papelera" || e.texto === "Borrada")).toBe(false);
  });

  it("el título de la alerta, con mayúscula inicial como en el resto de la web, sin tocar lo guardado", () => {
    alerta(caja1, AHORA - 2 * H, AHORA - H, "toca rellenar el depósito");
    const es = todas();
    expect(es.find((e) => e.tipo === "alerta")!.texto).toBe("Toca rellenar el depósito: por debajo de la banda");
    expect(es.find((e) => e.tipo === "alerta_resuelta")!.texto).toBe("Toca rellenar el depósito");
    expect(db.prepare("SELECT titulo FROM alertas").get()).toEqual({ titulo: "toca rellenar el depósito" });
  });

  it("da a cada evento de la caja su tipo y su nombre: consignas a mano, por fase y por ciclo; pausa; servicio; firmware", () => {
    evento(caja1, AHORA - 9 * H, "consignas", "Consignas cambiadas desde la web");
    evento(caja1, AHORA - 8 * H, "fase_programada", "Perfil programado aplicado", { cultivo: lote });
    evento(caja1, AHORA - 7 * H, "ciclo_tramo", "Ciclo día y noche: empieza la noche");
    evento(caja1, AHORA - 6 * H, "pausa", "Caja pausada");
    evento(caja1, AHORA - 5 * H, "fuera_de_servicio", "Caja fuera de servicio");
    evento(caja1, AHORA - 4 * H, "reinicio", "Se ha reiniciado", null, "aviso");
    evento(caja1, AHORA - 3 * H, "firmware", "Firmware 1.0 → 1.1", { anterior: "1.0", nuevo: "1.1" });
    evento(caja1, AHORA - 2 * H, "tiempo_maximo", "Calentador apagado por tiempo máximo", null, "aviso");
    const es = todas({ estacion: caja1 })
      .filter((e) => e.tipo !== "cultivo_inicio")
      .reverse();
    expect(es.map((e) => [e.tipo, e.nombre])).toEqual([
      ["consignas", "Consignas a mano"],
      ["consignas", "Consignas por fase"],
      ["consignas", "Consignas por ciclo"],
      ["pausa", "Pausa de mantenimiento"],
      ["servicio", "Fuera de servicio"],
      ["reinicio", "Reinicio"],
      ["firmware", "Firmware"],
      ["evento", "Tiempo máximo"],
    ]);
    // El cambio de consignas por fase es también del cultivo.
    expect(es[1].cultivo?.id).toBe(lote);
    expect(es[0].enlace?.href).toBe(`/estaciones/${caja1}/eventos`);
  });

  it("no cuenta dos veces lo mismo: el traslado, la fase solo anotada y el firmware desde la web", () => {
    const datos = { cultivo: lote, origen: caja1, destino: caja2 };
    evento(caja1, AHORA - 3 * H, "cultivo_trasladado", "Se ha trasladado a «Caja 2»", datos);
    evento(caja2, AHORA - 3 * H, "cultivo_trasladado", "Llega el cultivo «Ostra gris»", datos);
    evento(caja1, AHORA - 2 * H, "fase_programada", "Fase anotada sin cambiar las consignas", { cultivo: lote, solo_anotada: true });
    evento(caja1, AHORA - H, "firmware_web", "Firmware actualizado desde la web: 1.0 → 1.1", { resultado: "actualizada", anterior: "1.0", nuevo: "1.1" });
    evento(caja1, AHORA - H + 30, "firmware", "Firmware 1.0 → 1.1", { anterior: "1.0", nuevo: "1.1" });
    const es = todas({ tipos: ["traslado", "consignas", "firmware"] });
    expect(claves(es)).toEqual(["firmware:Firmware actualizado desde la web: 1.0 → 1.1", "traslado:Llega el cultivo «Ostra gris»"]);
    expect(es[1]).toMatchObject({ estacion: { id: caja2 }, cultivo: { id: lote } });
    expect(es[0].nombre).toBe("Firmware desde la web");
  });

  it("una anotación es de la caja en la que estaba el cultivo ese día", () => {
    // El lote pasó a la caja 2 hace un día.
    db.prepare("UPDATE estancias SET hasta = ? WHERE cultivo_id = ?").run(AHORA - 24 * H, lote);
    db.prepare("INSERT INTO estancias (cultivo_id, estacion_id, desde) VALUES (?, ?, ?)").run(lote, caja2, AHORA - 24 * H);
    db.prepare("UPDATE cultivos SET estacion_id = ? WHERE id = ?").run(caja2, lote);
    anotacion(lote, AHORA - 48 * H, "nota", "antes del traslado");
    anotacion(lote, AHORA - 2 * H, "nota", "después del traslado");
    expect(claves(todas({ estacion: caja1, tipos: ["anotacion"] }))).toEqual(["anotacion:antes del traslado"]);
    expect(claves(todas({ estacion: caja2, tipos: ["anotacion"] }))).toEqual(["anotacion:después del traslado"]);
  });
});

describe("paginación por cursor", () => {
  it("con muchos sucesos a la misma hora, recorre todo sin saltos ni repeticiones", () => {
    const T = AHORA - H;
    for (let i = 0; i < 7; i++) evento(caja1, T, "consignas", `cambio ${i}`);
    for (let i = 0; i < 5; i++) anotacion(lote, T, "nota", `nota ${i}`);
    alerta(caja2, T, T);
    tarea("a la misma hora", T, T, lote);
    const esperado = todas().map((e) => e.clave);
    expect(new Set(esperado).size).toBe(esperado.length);

    for (const limite of [1, 3, 4, 10]) {
      const vistas: string[] = [];
      let cursor = null;
      for (let vuelta = 0; vuelta < 100; vuelta++) {
        const p = listarActividad({}, { cursor, limite }, db);
        vistas.push(...p.entradas.map((e) => e.clave));
        if (!p.siguiente) break;
        // El cursor viaja por la URL.
        cursor = leerCursor(textoCursor(p.siguiente));
      }
      expect(vistas, `de ${limite} en ${limite}`).toEqual(esperado);
    }
  });

  it("lo que llega mientras se lee no desplaza las páginas siguientes", () => {
    for (let i = 0; i < 6; i++) evento(caja1, AHORA - (i + 1) * H, "consignas", `c${i}`);
    const filtro = { tipos: ["consignas" as const] };
    const primera = listarActividad(filtro, { limite: 3 }, db);
    evento(caja1, AHORA, "consignas", "nuevo");
    const segunda = listarActividad(filtro, { cursor: primera.siguiente, limite: 3 }, db);
    expect(segunda.entradas.map((e) => e.texto)).toEqual(["c3", "c4", "c5"]);
  });

  it("el cursor de la URL se valida", () => {
    expect(leerCursor("1733500000_ev000000000012")).toEqual({ ts: 1733500000, clave: "ev000000000012" });
    for (const malo of [undefined, "", "abc", "1_ev1", "1733500000_EV000000000012", "1733500000_ev000000000012'--"]) {
      expect(leerCursor(malo), String(malo)).toBeNull();
    }
  });
});

describe("filtros", () => {
  beforeEach(() => {
    evento(caja1, AHORA - 50 * H, "desconexion", "Caja 1 no responde", null, "aviso");
    evento(caja2, AHORA - 5 * H, "desconexion", "Caja 2 no responde", null, "aviso");
    alerta(caja2, AHORA - 4 * H, null, "CO₂ alto");
    anotacion(lote, AHORA - 3 * H, "incidencia", "mosquitos");
    anotacion(lote, AHORA - 2 * H, "nota", "riego con pulverizador");
    anotacion(lote, AHORA - 1 * H, "fase", "Fructificación (programado)");
  });

  it("por tipo, uno o varios", () => {
    expect(claves(todas({ tipos: ["incidencia"] }))).toEqual(["incidencia:mosquitos"]);
    expect(todas({ tipos: ["fase", "anotacion"] }).map((e) => e.tipo)).toEqual(["fase", "anotacion"]);
  });

  it("solo lo importante: alertas, incidencias y desconexiones", () => {
    expect(todas({ importante: true }).map((e) => e.tipo)).toEqual(["incidencia", "alerta", "desconexion", "desconexion"]);
    // Con un tipo que no es importante, nada.
    expect(todas({ importante: true, tipos: ["anotacion"] })).toEqual([]);
    expect(todas({ importante: true, tipos: ["alerta", "anotacion"] }).map((e) => e.tipo)).toEqual(["alerta"]);
  });

  it("por caja y por cultivo", () => {
    expect(todas({ estacion: caja2 }).map((e) => e.tipo)).toEqual(["cultivo_cierre", "alerta", "desconexion", "cultivo_inicio"]);
    expect(todas({ cultivo: lote }).map((e) => e.tipo)).toEqual(["fase", "anotacion", "incidencia", "cultivo_inicio"]);
  });

  it("por fechas (días de la zona, incluidos) y por texto", () => {
    const f = leerFiltroActividad({ desde: "2026-12-06", hasta: "2026-12-06" }, ZONA);
    expect(f.desde).toBe(Date.UTC(2026, 11, 5, 23, 0, 0) / 1000);
    expect(f.hasta).toBe(Date.UTC(2026, 11, 6, 23, 0, 0) / 1000 - 1);
    expect(todas(f).some((e) => e.texto === "Caja 1 no responde")).toBe(false);
    expect(todas(f).some((e) => e.texto === "Caja 2 no responde")).toBe(true);
    // Todas las palabras, sin distinguir mayúsculas, también en el nombre del cultivo o la caja.
    expect(claves(todas({ texto: "RIEGO pulverizador" }))).toEqual(["anotacion:riego con pulverizador"]);
    expect(todas({ texto: "ostra mosquitos" }).map((e) => e.tipo)).toEqual(["incidencia"]);
    expect(todas({ texto: "100%_" })).toEqual([]);
  });

  it("lee el filtro de la URL e ignora lo que no vale", () => {
    expect(
      leerFiltroActividad({ tipo: ["alerta", "nada", "cosecha"], importante: "1", caja: "3", cultivo: "x", q: "  moho ", desde: "2026-13-01" }, ZONA),
    ).toEqual({ tipos: ["alerta", "cosecha"], importante: true, estacion: 3, texto: "moho" });
    expect(leerFiltroActividad({}, ZONA)).toEqual({});
  });

  it("cuenta lo que pasa el filtro", () => {
    expect(contarActividad({ importante: true }, db)).toEqual({ n: 4, ultima: AHORA - 3 * H });
    expect(contarActividad({ tipos: ["copia"] }, db)).toEqual({ n: 0, ultima: null });
  });
});

describe("novedades", () => {
  it("la barra cuenta lo importante posterior a la última visita; sin visita, lo de las últimas 24 h", () => {
    evento(caja1, AHORA - 30 * H, "desconexion", "vieja", null, "aviso");
    anotacion(lote, AHORA - 3 * H, "incidencia", "mosquitos");
    anotacion(lote, AHORA - 2 * H, "nota", "no es importante");
    alerta(caja1, AHORA - H, null);
    expect(novedadesActividad(null, AHORA, db)).toEqual({ n: 2, ultima: AHORA - H });
    expect(novedadesActividad(AHORA - 2 * H, AHORA, db)).toEqual({ n: 1, ultima: AHORA - H });
    // Vista justo a la hora de la última: ya no es nueva.
    expect(novedadesActividad(AHORA - H, AHORA, db)).toEqual({ n: 0, ultima: null });
  });

  it("las cuentas de la barra usan los índices de las alertas y del diario (migración 48), no recorren las tablas", () => {
    // Se pilla la consulta que de verdad lanza la cuenta, con sus valores, y se le pide el plan.
    const capturadas: { sql: string; valores: unknown[] }[] = [];
    const preparar = db.prepare.bind(db);
    const espia = vi.spyOn(db, "prepare").mockImplementation((sql: string) => {
      const st = preparar(sql);
      return {
        get: (...valores: unknown[]) => {
          capturadas.push({ sql, valores });
          return st.get(...(valores as never[]));
        },
      } as unknown as ReturnType<DatabaseSync["prepare"]>;
    });
    novedadesActividad(AHORA - 2 * H, AHORA, db);
    contarActividad({ tipos: ["alerta_resuelta"], desde: AHORA - 24 * H }, db);
    espia.mockRestore();
    const plan = capturadas
      .flatMap(({ sql, valores }) => db.prepare(`EXPLAIN QUERY PLAN ${sql}`).all(...(valores as never[])))
      .map((f) => String((f as { detail: string }).detail));
    expect(plan).toContain("SEARCH al USING INDEX alertas_activada (activada_en>?)");
    expect(plan).toContain("SEARCH al USING INDEX alertas_resuelta (resuelta_en>?)");
    expect(plan).toContain("SEARCH a USING INDEX anotaciones_ts (ts>?)");
    expect(plan.filter((d) => /^SCAN (al|a)\b/.test(d))).toEqual([]);
  });

  it("la página separa lo nuevo del resto, cada parte por días", () => {
    anotacion(lote, AHORA - 1 * H, "nota", "hoy, nueva");
    anotacion(lote, AHORA - 3 * H, "nota", "hoy, vista");
    anotacion(lote, AHORA - 26 * H, "nota", "ayer");
    const es = todas({ tipos: ["anotacion"] });
    const s = separarNovedades(es, AHORA - 2 * H, AHORA, ZONA);
    expect(s.cuantasNuevas).toBe(1);
    expect(s.nuevas.map((d) => [d.titulo, d.entradas.map((e) => e.texto)])).toEqual([["Hoy", ["hoy, nueva"]]]);
    expect(s.anteriores.map((d) => [d.titulo, d.entradas.map((e) => e.texto)])).toEqual([
      ["Hoy", ["hoy, vista"]],
      ["Ayer", ["ayer"]],
    ]);
    expect(corteNovedades(null, AHORA)).toBe(AHORA - 86_400);
  });

  it("la visita conserva su corte mientras dura; una visita nueva corta en lo visto en la anterior", () => {
    expect(corteDeLaVisita(null, AHORA)).toEqual({ corte: AHORA - 86_400, primera: true });
    const marca = leerMarcaActividad(textoMarcaActividad({ corte: AHORA - 5 * H, visto: AHORA - 10 * 60 }));
    expect(marca).toEqual({ corte: AHORA - 5 * H, visto: AHORA - 600 });
    // Refresco o vuelta a los 10 min: misma visita, mismo corte.
    expect(corteDeLaVisita(marca, AHORA)).toEqual({ corte: AHORA - 5 * H, primera: false });
    // Vuelta pasada media hora: lo nuevo es lo posterior a lo que se vio.
    expect(corteDeLaVisita(marca, AHORA + H)).toEqual({ corte: AHORA - 600, primera: false });
    // La barra cuenta desde lo visto, no desde el corte.
    expect(leerVisto("100.200")).toBe(200);
    expect(leerMarcaActividad("300.200")).toEqual({ corte: 200, visto: 200 });
  });

  it("la cookie se valida", () => {
    expect(leerVisto("1733500000")).toBe(1733500000);
    for (const malo of [undefined, "", "-1", "1.5.3", ".5", "abc", "1".repeat(13)]) expect(leerVisto(malo), String(malo)).toBeNull();
  });
});

describe("por días y resumen", () => {
  it("titula los días: hoy, ayer y la fecha, con el año solo si es otro", () => {
    expect(tituloDia("2026-12-06", AHORA, ZONA)).toBe("Hoy");
    expect(tituloDia("2026-12-05", AHORA, ZONA)).toBe("Ayer");
    expect(tituloDia("2026-12-01", AHORA, ZONA)).toBe("martes, 1 de diciembre");
    expect(tituloDia("2025-12-31", AHORA, ZONA)).toBe("miércoles, 31 de diciembre de 2025");
    // El día es el de la zona, no el de UTC: las 00:30 de Madrid son aún el día anterior en UTC.
    const medianoche = Date.UTC(2026, 11, 5, 23, 30) / 1000;
    const e = { ts: medianoche } as EntradaActividad;
    expect(agruparPorDia([e], AHORA, ZONA).map((d) => d.dia)).toEqual(["2026-12-06"]);
  });

  it("resume las últimas 24 h: alertas, desconexiones, fases y cosechas", () => {
    evento(caja1, AHORA - 30 * H, "desconexion", "fuera de las 24 h", null, "aviso");
    evento(caja1, AHORA - 5 * H, "desconexion", "dentro", null, "aviso");
    alerta(caja1, AHORA - 4 * H, null);
    alerta(caja2, AHORA - 3 * H, AHORA - 2 * H);
    anotacion(lote, AHORA - 2 * H, "fase", "Fructificación (programado)");
    anotacion(lote, AHORA - H, "cosecha", "", 1200);
    anotacion(lote, AHORA - 0.5 * H, "cosecha", "sin pesar");
    const r = resumenActividad(AHORA, db);
    expect(r.alertas).toBe(2);
    expect(r.desconexiones).toBe(1);
    expect(r.fases).toEqual([{ cultivo: { id: lote, nombre: "Ostra gris" }, texto: "Fructificación (programado)" }]);
    expect(r.cosechas.map((c) => c.peso_g)).toEqual([null, 1200]);
    expect(textoResumenActividad(r)).toBe("2 alertas, 1 desconexión, 1 cambio de fase y 2 cosechas (1,2 kg)");
  });
});

describe("páginas", () => {
  const ahora = Math.floor(Date.now() / 1000);
  const pintar = async (parametros: Record<string, string | string[]> = {}) => {
    const { default: Actividad } = await import("@/app/actividad/page");
    return renderToStaticMarkup(await Actividad({ searchParams: Promise.resolve(parametros) }));
  };

  it("/actividad: resumen de 24 h, lo nuevo separado del resto, por días, con su caja y su cultivo enlazados", async () => {
    anotacion(lote, ahora - 3 * H, "nota", "vista ya");
    anotacion(lote, ahora - 60, "incidencia", "moho verde");
    evento(caja2, ahora - 120, "desconexion", "Ha dejado de responder", null, "aviso");
    // Una visita anterior, de hace una hora: lo nuevo es lo posterior.
    compartida.cookie = `${ahora - 5 * H}.${ahora - H}`;
    const html = await pintar();
    expect(html).toContain("<h1>Actividad</h1>");
    expect(html).toMatch(/data-resumen-texto="true">0 alertas, 1 desconexión, 0 cambios de fase y 0 cosechas\./);
    expect(html).toMatch(/<section id="nuevo"[^>]*data-nuevas="2"/);
    expect(html).toContain("Nuevo desde tu última visita (2)");
    const nuevo = html.slice(html.indexOf('id="nuevo"'), html.indexOf('id="antes"'));
    expect(nuevo).toContain("moho verde");
    expect(nuevo).toContain(`href="/cultivos/${lote}"`);
    expect(nuevo).toContain(`href="/estaciones/${caja2}"`);
    expect(nuevo).not.toContain("vista ya");
    expect(html.slice(html.indexOf('id="antes"'))).toContain("vista ya");
    // Cada entrada con su icono y su nombre.
    expect(html).toMatch(/data-icono-actividad="incidencia"[\s\S]*?<span>Incidencia<\/span>/);
  });

  it("/actividad filtra desde la URL y pagina con «Más antiguo» conservando el filtro", async () => {
    for (let i = 0; i < 60; i++) anotacion(lote, ahora - (i + 1) * 60, "nota", `nota ${i}`);
    anotacion(lote, ahora - 30, "incidencia", "moho");
    const solo = await pintar({ importante: "1" });
    expect(solo).toContain("moho");
    expect(solo).not.toContain("nota 0");
    expect(solo).toMatch(/<input type="checkbox"[^>]* name="importante" checked=""/);
    expect(solo).toContain("Quitar los filtros");

    const notas = await pintar({ tipo: "anotacion", cultivo: String(lote) });
    expect(notas.match(/data-actividad="/g)).toHaveLength(50);
    const siguiente = /data-mas-antiguo="true" href="(\/actividad\?[^"]*antes=[^"]*)"/.exec(notas)?.[1].replace(/&amp;/g, "&");
    expect(siguiente).toMatch(/tipo=anotacion/);
    expect(siguiente).toMatch(new RegExp(`cultivo=${lote}`));
    const parametros = Object.fromEntries(new URL(siguiente!, "http://x").searchParams);
    const pagina2 = await pintar(parametros);
    expect(pagina2.match(/data-actividad="/g)).toHaveLength(10);
    expect(pagina2).toContain("nota 59");
    expect(pagina2).not.toContain("data-mas-antiguo");
    expect(pagina2).toContain("Lo más reciente");
  });

  it("el panel de inicio enseña «Lo último»: las cinco entradas importantes más recientes", async () => {
    for (let i = 0; i < 7; i++) anotacion(lote, ahora - (i + 1) * 60, "incidencia", `incidencia ${i}`);
    anotacion(lote, ahora - 10, "nota", "no es importante");
    const { default: Panel } = await import("@/app/page");
    const html = renderToStaticMarkup(await Panel({ searchParams: Promise.resolve({}) }));
    const bloque = /<section id="lo-ultimo"[\s\S]*?<\/section>/.exec(html)?.[0] ?? "";
    expect(bloque).toContain('data-lo-ultimo="5"');
    expect(bloque).toContain('href="/actividad"');
    expect(bloque).toContain("incidencia 0");
    expect(bloque).not.toContain("incidencia 5");
    expect(bloque).not.toContain("no es importante");
  });

  it("«Lo último» lleva «Marcar como visto» en cada entrada y «Marcar todo como visto»; lo visto ya no sale y entra la siguiente", async () => {
    for (let i = 0; i < 7; i++) anotacion(lote, ahora - (i + 1) * 60, "incidencia", `incidencia ${i}`);
    const { default: Panel } = await import("@/app/page");
    const pintarBloque = async () => {
      const html = renderToStaticMarkup(await Panel({ searchParams: Promise.resolve({}) }));
      return /<section id="lo-ultimo"[\s\S]*?<\/section>/.exec(html)?.[0] ?? "";
    };
    let bloque = await pintarBloque();
    expect(bloque.match(/data-marcar-visto=/g)).toHaveLength(5);
    expect(bloque).toContain("data-marcar-todo-visto");
    // Formularios de verdad (sin JavaScript): cada uno con su fecha y clave.
    expect(bloque).toMatch(/<form[^>]*>[\s\S]*?name="clave"/);

    const [primera] = loUltimo(5, db);
    marcarVista(primera, db);
    bloque = await pintarBloque();
    expect(bloque).not.toContain("incidencia 0");
    expect(bloque).toContain("incidencia 5");
    expect(bloque).toContain('data-lo-ultimo="5"');

    // En /actividad sigue saliendo: es el historial.
    const { default: Actividad } = await import("@/app/actividad/page");
    const historial = renderToStaticMarkup(await Actividad({ searchParams: Promise.resolve({}) }));
    expect(historial).toContain("incidencia 0");

    const masReciente = loUltimo(5, db)[0];
    marcarTodoVisto(masReciente, db);
    bloque = await pintarBloque();
    expect(bloque).toBe("");
  });
});

describe("lo visto de «Lo último»", () => {
  const importantes = (n: number, desde = AHORA) =>
    Array.from({ length: n }, (_, i) => anotacion(lote, desde - (i + 1) * 60, "incidencia", `inc ${i}`));
  const textos = () => loUltimo(5, db).map((e) => e.texto);

  it("sin nada visto son las cinco importantes más recientes", () => {
    importantes(8);
    anotacion(lote, AHORA, "nota", "no es importante");
    expect(textos()).toEqual(["inc 0", "inc 1", "inc 2", "inc 3", "inc 4"]);
  });

  it("marcar una la quita y entra la siguiente; marcar todo deja fuera lo anterior pero no lo que llega después", () => {
    importantes(8);
    marcarVista(loUltimo(5, db)[1], db);
    expect(textos()).toEqual(["inc 0", "inc 2", "inc 3", "inc 4", "inc 5"]);
    marcarTodoVisto(loUltimo(5, db)[0], db);
    expect(textos()).toEqual([]);
    anotacion(lote, AHORA + 60, "incidencia", "nueva");
    expect(textos()).toEqual(["nueva"]);
    // Un corte más antiguo que el que ya hay no hace que vuelva nada.
    marcarTodoVisto({ ts: AHORA - 3600, clave: "an000000000001" }, db);
    expect(textos()).toEqual(["nueva"]);
  });

  it("no crece sin límite: al marcar de la más antigua hacia arriba, el corte avanza y la lista se vacía", () => {
    importantes(6);
    const todas = listarActividad({ importante: true }, { limite: 100 }, db).entradas;
    // Marcadas de una en una desde la más reciente: las excepciones se acumulan…
    marcarVista(todas[0], db);
    marcarVista(todas[1], db);
    expect(leerVistoLoUltimo(db)).toMatchObject({ corte: null });
    expect(leerVistoLoUltimo(db).vistas).toHaveLength(2);
    // …hasta que se marca la más antigua: entonces todo lo de debajo está visto y pasa al corte.
    for (const e of todas.slice(2).reverse()) marcarVista(e, db);
    const v = leerVistoLoUltimo(db);
    expect(v.vistas).toEqual([]);
    expect(v.corte).toEqual({ ts: todas[0].ts, clave: todas[0].clave });
    expect(textos()).toEqual([]);
  });

  it("la lista de excepciones tiene tope y lo guardado mal se ignora", () => {
    const entradas = Array.from({ length: MAX_VISTAS + 10 }, (_, i) => ({ ts: AHORA + i, clave: `an${String(i + 1).padStart(12, "0")}` }));
    // Una importante sin ver por debajo impide compactar.
    importantes(1, AHORA - 600);
    for (const e of entradas) marcarVista(e, db);
    expect(leerVistoLoUltimo(db).vistas).toHaveLength(MAX_VISTAS);
    db.prepare("UPDATE ajustes_web SET valor = 'no es json' WHERE clave = ?").run(AJUSTE_LO_ULTIMO_VISTO);
    expect(leerVistoLoUltimo(db)).toEqual({ corte: null, vistas: [] });
  });
});
