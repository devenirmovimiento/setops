// El registro de magnitudes (src/lib/magnitudes.ts) es la única lista: nadie vuelve a escribir a
// mano la suya en los módulos que salen de él, y todas las del registro llegan al histórico, los
// CSV, las métricas, /api/v1 y Home Assistant. Lo que sale, comparado entero, en
// magnitudes-salidas.test.ts.

import { readFileSync } from "node:fs";
import path from "node:path";
import ts from "typescript";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { EstadoEstacion } from "@/lib/api-estacion/tipos";
import { valoresEnVivo } from "@/lib/api-v1";
import { estacionConMagnitud } from "@/lib/co2-historico";
import { abrirBaseDeDatos } from "@/lib/db";
import { IDS_MAGNITUD, magnitudDe } from "@/lib/explorador";
import { COLUMNAS_CSV } from "@/lib/exportar";
import { entidadesDeEstacion } from "@/lib/home-assistant";
import {
  CLAVES_MAGNITUD,
  COLUMNAS_CONSIGNA,
  COLUMNAS_MEDIDAS,
  REGISTRO_MAGNITUDES,
  columnasConsigna,
  definicion,
  llevaMagnitud,
  type ClaveEnVivo,
} from "@/lib/magnitudes";
import { METRICAS } from "@/lib/metricas";
import { GRUPOS_PALETA } from "@/lib/paleta";
import * as recolector from "@/lib/recolector";
import { MEDIDAS } from "@/lib/reglas-formato";
import { EstacionSimulada } from "../simulador/estacion-simulada";

const RAIZ = path.resolve(import.meta.dirname, "..");

/** Los que derivan del registro. `paleta.ts` no está: tiene los colores, y el registro apunta a ellos. */
const DERIVADOS = [
  "src/lib/explorador.ts",
  "src/lib/reglas-formato.ts",
  "src/lib/reglas.ts",
  "src/lib/portada.ts",
  "src/lib/comparar-cajas.ts",
  "src/lib/home-assistant.ts",
  "src/lib/metricas.ts",
  "src/lib/api-v1.ts",
  "src/lib/alertas.ts",
  "src/lib/historico.ts",
  "src/lib/exportar.ts",
  "src/app/componentes/grafica.tsx",
  "src/app/componentes/medida.tsx",
  "src/app/componentes/cajas-compactas.tsx",
  "src/app/componentes/tabla-estaciones.tsx",
  "src/app/componentes/tarjeta-estado.tsx",
  "src/app/componentes/comparar-cajas.tsx",
  "src/app/panel-inicio.tsx",
  "src/app/pared/page.tsx",
];

/** Cómo se nombra cada magnitud medida: su clave, su columna o su métrica. */
const NOMBRES = new Map(
  CLAVES_MAGNITUD.filter((c) => definicion(c).columna !== null).flatMap((c) => {
    const { columna, prometheus } = definicion(c);
    return [c, columna!, ...(prometheus ? [prometheus.nombre] : [])].map((n) => [n, c] as const);
  }),
);

/** Las listas escritas a mano: un array, un objeto, un tipo o una cadena (SQL) con tres magnitudes o más. */
function listasAMano(codigo: string, archivo = "x.tsx"): string[] {
  const fuente = ts.createSourceFile(archivo, codigo, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const encontradas: string[] = [];
  const nombreDe = (n: ts.Node | undefined): string[] => {
    if (!n) return [];
    if (ts.isLiteralTypeNode(n)) return nombreDe(n.literal);
    if (ts.isIdentifier(n) || ts.isStringLiteralLike(n)) return [n.text];
    // `[{ magnitud: "humedad", … }, …]`: cuenta lo que nombra cada elemento.
    if (ts.isObjectLiteralExpression(n)) return n.properties.flatMap((p) => (ts.isPropertyAssignment(p) ? nombreDe(ts.isStringLiteralLike(p.initializer) ? p.initializer : undefined) : []));
    return [];
  };
  const mirar = (nodo: ts.Node) => {
    let nombres: string[] = [];
    if (ts.isArrayLiteralExpression(nodo)) nombres = nodo.elements.flatMap(nombreDe);
    else if (ts.isObjectLiteralExpression(nodo)) nombres = nodo.properties.flatMap((p) => nombreDe(p.name));
    else if (ts.isInterfaceDeclaration(nodo) || ts.isTypeLiteralNode(nodo)) nombres = nodo.members.flatMap((m) => nombreDe(m.name));
    else if (ts.isUnionTypeNode(nodo)) nombres = nodo.types.flatMap(nombreDe);
    else if (ts.isStringLiteralLike(nodo) || ts.isTemplateExpression(nodo)) nombres = nodo.getText().match(/\w+/g) ?? [];
    const magnitudes = new Set(nombres.flatMap((n) => NOMBRES.get(n) ?? []));
    if (magnitudes.size >= 3) encontradas.push(`${archivo}:${fuente.getLineAndCharacterOfPosition(nodo.getStart()).line + 1} (${[...magnitudes].join(", ")})`);
    ts.forEachChild(nodo, mirar);
  };
  mirar(fuente);
  return encontradas;
}

describe("nadie vuelve a escribir a mano una lista de magnitudes", () => {
  it.each(DERIVADOS)("%s", (archivo) => {
    expect(listasAMano(readFileSync(path.join(RAIZ, archivo), "utf8"), archivo), "sácala de src/lib/magnitudes.ts").toEqual([]);
  });

  it("la búsqueda encuentra las que había", () => {
    for (const codigo of [
      'const A = ["temperatura_c", "humedad_pct", "co2_ppm", "sustrato_c"];',
      'const A = { humedad: "humedad_pct", co2: "co2_ppm", temperatura: "temperatura_c" };',
      'const A = [{ magnitud: "humedad" }, { magnitud: "co2" }, { magnitud: "temperatura" }];',
      'type A = "humedad" | "co2" | "temperatura";',
      "interface A { temperatura_c: number; humedad_pct: number; co2_ppm: number }",
      "const A = { setops_humedad_pct: 1, setops_temperatura_c: 2, setops_co2_ppm: 3 };",
      "const A = `SELECT temperatura_c, humedad_pct, co2_ppm FROM ${t}`;",
    ]) {
      expect(listasAMano(codigo), codigo).toHaveLength(1);
    }
    expect(listasAMano('const A = ["humedad", "temperatura"];')).toEqual([]);
  });
});

/** Lo que no sale en alguna integración, a propósito. Una magnitud nueva sale en todas o se apunta aquí con su motivo. */
const SIN_METRICA = [
  "rocio", // Se calcula con dos que ya van; nunca tuvo métrica.
  "sustrato", // Va en /api/v1 y en Home Assistant; nunca tuvo métrica.
  "micelio", // Una estimación por horas: no hay valor de ahora.
  "dli", // Una estimación por días: tampoco.
];
const SIN_VALOR_EN_VIVO = ["micelio", "dli"];

describe("todas las del registro salen fuera", () => {
  const db = abrirBaseDeDatos(":memory:");
  const columnasDe = (tabla: string) => (db.prepare(`SELECT name FROM pragma_table_info('${tabla}')`).all() as { name: string }[]).map((c) => c.name);
  const estado = new EstacionSimulada({ nombre: "caja1", sondaSustrato: true, sensorLuz: true, sondasSuelo: { suelo_1: 34, suelo_2: 35 }, sondasAgua: true, clima2: { modelo: "sht31" } }).estado() as EstadoEstacion;

  it("en la base: su columna en `lecturas` y su resumen en `lecturas_hora`", () => {
    const minuto = columnasDe("lecturas");
    const hora = columnasDe("lecturas_hora");
    for (const c of COLUMNAS_MEDIDAS) {
      expect(minuto).toContain(c);
      for (const s of ["media", "min", "max", "n"]) expect(hora).toContain(`${c}_${s}`);
    }
    for (const c of COLUMNAS_CONSIGNA) {
      expect(minuto).toContain(c);
      for (const s of ["media", "n"]) expect(hora).toContain(`${c}_${s}`);
    }
  });

  it("en el CSV del histórico, sin repetir ninguna columna, y en el del explorador", () => {
    expect(new Set(COLUMNAS_CSV).size).toBe(COLUMNAS_CSV.length);
    for (const c of CLAVES_MAGNITUD) {
      const { columna, csv } = definicion(c);
      if (columna !== null) for (const x of [columna, ...columnasConsigna(c)]) expect(COLUMNAS_CSV).toContain(x);
      expect(IDS_MAGNITUD).toContain(c);
      expect(magnitudDe(c).columna).toBe(csv.columna);
    }
  });

  it("en las métricas de Prometheus", () => {
    expect(CLAVES_MAGNITUD.filter((c) => definicion(c).prometheus === null)).toEqual(SIN_METRICA);
    for (const c of CLAVES_MAGNITUD) {
      const { prometheus } = definicion(c);
      if (prometheus) expect(METRICAS).toHaveProperty(prometheus.nombre, prometheus.ayuda);
    }
  });

  it("en /api/v1 y en Home Assistant", () => {
    expect(CLAVES_MAGNITUD.filter((c) => definicion(c).api === null)).toEqual(SIN_VALOR_EN_VIVO);
    expect(CLAVES_MAGNITUD.filter((c) => definicion(c).homeAssistant === null)).toEqual(SIN_VALOR_EN_VIVO);
    const valores = valoresEnVivo(estado);
    const entidades = entidadesDeEstacion({ id: 1, mac: "", nombre: "Caja", actuadores: [], sustrato: true, sensorLuz: true, segundoClima: true, sondasSuelo: ["suelo_1", "suelo_2"], sondasAgua: ["ph", "ec"], deposito: false, conocido: true });
    for (const c of CLAVES_MAGNITUD.filter((c) => !SIN_VALOR_EN_VIVO.includes(c))) {
      expect(valores[c as ClaveEnVivo], c).toEqual(expect.any(Number));
      const { homeAssistant, unidad } = definicion(c);
      expect(entidades.find((e) => e.unique_id === `setops_estacion_1_${homeAssistant!.clave}`)?.unidad, c).toBe(unidad);
    }
  });

  it("los colores: cada `--serie-*` de la paleta es de una magnitud, y de una sola", () => {
    const usados = CLAVES_MAGNITUD.flatMap((c) => definicion(c).color ?? []);
    expect([...usados].sort()).toEqual(Object.keys(GRUPOS_PALETA.series.colores).sort());
  });

  it("los topes de las reglas son su rango plausible", () => {
    for (const c of CLAVES_MAGNITUD) {
      const { regla, plausible } = definicion(c);
      if (regla) expect(MEDIDAS).toHaveProperty(c, expect.objectContaining(plausible!));
    }
  });
});

describe("una caja sin el sensor de una magnitud no la enseña", () => {
  afterEach(() => vi.restoreAllMocks());
  const estado = (opciones: object) => new EstacionSimulada({ nombre: "caja1", ...opciones }).estado() as EstadoEstacion;

  it("el sustrato, sin la sonda o con un firmware que no la anuncia; el CO₂, si dice que no lo lleva", () => {
    expect(llevaMagnitud(estado({ sondaSustrato: true }), "sustrato")).toBe(true);
    expect(llevaMagnitud(estado({}), "sustrato")).toBe(false);
    expect(llevaMagnitud(estado({ sinSustrato: true }), "sustrato")).toBe(false);
    expect(llevaMagnitud(estado({}), "co2")).toBe(true);
    for (const c of ["co2", "micelio"] as const) expect(llevaMagnitud(estado({ sinScd40: true }), c)).toBe(false);
    // Sin saber nada de la caja, o de un firmware que no dice `instalado`, no se oculta.
    for (const c of CLAVES_MAGNITUD) expect(llevaMagnitud(null, c)).toBe(true);
    expect(llevaMagnitud({ sensores: {} }, "co2")).toBe(true);
    // Una sonda que falla sigue estando.
    const caida = estado({ sondaSustrato: true });
    caida.sensores.sustrato = { ...caida.sensores.sustrato!, ok: false, temperatura_c: null };
    expect(llevaMagnitud(caida, "sustrato")).toBe(true);
  });

  it("la luz, sin el sensor o con un firmware que no lo conoce", () => {
    expect(llevaMagnitud(estado({ sensorLuz: true }), "luz")).toBe(true);
    expect(llevaMagnitud(estado({}), "luz")).toBe(false);
    expect(llevaMagnitud(estado({ sensorLuz: true, sinBh1750: true }), "luz")).toBe(false);
  });

  it("cada sonda de humedad del suelo, por separado", () => {
    const una = estado({ sondasSuelo: { suelo_1: 34 } });
    expect([llevaMagnitud(una, "suelo_1"), llevaMagnitud(una, "suelo_2")]).toEqual([true, false]);
    expect(llevaMagnitud(estado({}), "suelo_1")).toBe(false);
    expect(llevaMagnitud(estado({ sondasSuelo: { suelo_1: 34 }, sinSuelo: true }), "suelo_1")).toBe(false);
  });

  it("en un periodo pasado, solo si no hay datos de cuando lo llevaba", () => {
    const sinSonda = estado({});
    vi.spyOn(recolector, "recolector").mockReturnValue({ vivo: () => ({ estado: sinSonda }) } as unknown as ReturnType<typeof recolector.recolector>);
    expect(estacionConMagnitud(1, "sustrato", false)).toBe(false);
    expect(estacionConMagnitud(1, "sustrato", true)).toBe(true);
    expect(estacionConMagnitud(1, "co2", false)).toBe(true);
    expect(estacionConMagnitud(1, "humedad", false)).toBe(true);
    // Sin haber leído la caja no se supone un sensor opcional.
    vi.spyOn(recolector, "recolector").mockReturnValue({ vivo: () => undefined } as unknown as ReturnType<typeof recolector.recolector>);
    expect(estacionConMagnitud(1, "luz", false)).toBe(false);
    expect(estacionConMagnitud(1, "luz", true)).toBe(true);
    expect(estacionConMagnitud(1, "humedad", false)).toBe(true);
  });

  it("cada sensor que puede faltar tiene nombre para decirlo", () => {
    for (const { sensor } of Object.values(REGISTRO_MAGNITUDES)) if (sensor) expect(sensor.nombre).not.toBe("");
  });
});
