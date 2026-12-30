// Exportación de los cultivos y de su diario a CSV, en dos archivos aparte de las
// lecturas: `cultivos.csv` (un cultivo por línea, con lo cosechado y la eficiencia, vacía en los
// que no son de setas), su coste: insumos, energía estimada, total, si está incompleto y por kilo, con la
// misma cuenta que el resumen del cultivo (src/lib/coste-cultivo.ts), y al final su `tipo`
// (src/lib/tipo-cultivo.ts), sus `ejemplares` y lo cosechado contado, una columna por unidad, y los gramos de semilla por bandeja) y
// `anotaciones.csv` (una anotación del diario por línea, con el `cultivo_id` que la une
// a la otra tabla y la oleada de cada cosecha). Y `rendimiento.csv`, la tabla de cultivos del
// tablero de rendimiento (/rendimiento) con sus mismos filtros. Mismo formato que el CSV del histórico (src/lib/exportar.ts): coma,
// punto decimal, vacío lo que no hay y fechas ISO 8601 con el desfase de la zona.

import type { DatabaseSync } from "node:sqlite";
import { costeDelCultivo } from "./coste-cultivo-datos";
import { LISTA_UNIDADES_COSECHA, totalDe } from "./cosecha";
import { listarCultivos } from "./cultivos";
import { db as dbCompartida } from "./db";
import { buscarEstacion } from "./estaciones";
import { celda, isoConZona, nombreParaArchivo } from "./exportar";
import { filtrarFichas, fichasRendimiento, leerPeticionRendimiento, type FichaRendimiento } from "./tablero-rendimiento";
import { seCosecha } from "./tipo-cultivo";
import { zonaHoraria } from "./zona-horaria";

export const CABECERA_CULTIVOS_CSV = [
  "cultivo_id",
  "estacion",
  "nombre",
  "especie",
  "sustrato",
  "sustrato_g",
  "receta",
  "inicio",
  "fin",
  "notas",
  "cosechas",
  "cosechado_g",
  "eficiencia_pct",
  "coste_insumos",
  "coste_energia",
  "coste_total",
  "coste_incompleto",
  "coste_por_kg",
  // Al final, como el coste: quien lee las columnas por posición no se descoloca.
  "tipo",
  "ejemplares",
  "cosechado_unidades",
  "cosechado_manojos",
  "cosechado_bandejas",
  "semilla_g",
].join(",");

export const CABECERA_ANOTACIONES_CSV = [
  "cultivo_id",
  "cultivo",
  "estacion",
  "fecha_hora",
  "tipo",
  "texto",
  "peso_g",
  "oleada",
  "cantidad",
  "unidad",
  // Solo en las de tipo «medida» (src/lib/medidas-cultivo.ts).
  "medida",
  "valor",
  "unidad_medida",
  "ejemplar",
].join(",");

export const CABECERA_RENDIMIENTO_CSV = [
  "cultivo_id",
  "nombre",
  "especie",
  "receta",
  "caja",
  "estado",
  "inicio",
  "fin",
  "sustrato_g",
  "cosechado_g",
  "eficiencia_pct",
  "oleadas",
  "gramos_por_oleada",
  "dias_hasta_primera_cosecha",
  "dias_entre_oleadas",
  "incidencias",
  "coste_insumos_por_kg",
  "cierre_motivo",
  "tipo",
  "ejemplares",
  "cosechado_unidades",
  "cosechado_manojos",
  "cosechado_bandejas",
].join(",");

export type ArchivoCultivos = "cultivos" | "anotaciones";

/** Redondeo a dos decimales para las sumas de gramos y la eficiencia. */
const dosDecimales = (v: number | null) => (v === null ? null : Math.round(v * 100) / 100);

const linea = (valores: unknown[]) => valores.map(celda).join(",");

/** Cultivos del más antiguo al más reciente (por inicio), de una estación o de todas. */
export function csvCultivos(
  zona: string,
  estacionId?: number,
  db: DatabaseSync = dbCompartida(),
  ahora_s: number = Math.floor(Date.now() / 1000),
): string {
  const cultivos = listarCultivos(estacionId === undefined ? {} : { estacionId }, db).sort(
    (a, b) => a.inicio - b.inicio || a.id - b.id,
  );
  const lineas = cultivos.map((c) => {
    const coste = costeDelCultivo(c.id, c.cosechado_g, { zona, ahora_s, db });
    return linea([
      c.id,
      c.estacion_nombre,
      c.nombre,
      c.especie,
      c.sustrato,
      c.sustrato_g,
      c.receta,
      isoConZona(c.inicio, zona),
      c.fin === null ? null : isoConZona(c.fin, zona),
      c.notas,
      // En un tipo que no se cosecha (una planta de colección), vacías: no es que haya cosechado cero.
      seCosecha(c.tipo) ? c.cosechas : null,
      seCosecha(c.tipo) ? dosDecimales(c.cosechado_g) : null,
      dosDecimales(c.eficiencia_pct),
      dosDecimales(coste.insumos),
      dosDecimales(coste.energia),
      coste.total,
      coste.incompleto ? 1 : 0,
      coste.por_kg,
      c.tipo,
      c.ejemplares,
      ...LISTA_UNIDADES_COSECHA.map((u) => (seCosecha(c.tipo) ? totalDe(c.cosechado_por_unidad, u) : null)),
      c.semilla_g,
    ]);
  });
  return [CABECERA_CULTIVOS_CSV, ...lineas].join("\n") + "\n";
}

interface FilaAnotacion {
  cultivo_id: number;
  cultivo: string;
  estacion: string;
  ts: number;
  tipo: string;
  texto: string;
  peso_g: number | null;
  oleada: number | null;
  cantidad: number | null;
  unidad: string | null;
  medida: string | null;
  valor: number | null;
  unidad_medida: string | null;
  ejemplar: string | null;
}

/** Diario de todos los cultivos (de una estación o de todas), cultivo a cultivo y por fecha. */
export function csvAnotaciones(zona: string, estacionId?: number, db: DatabaseSync = dbCompartida()): string {
  // Lo que está en la papelera no se exporta.
  const donde = `WHERE a.borrada_en IS NULL${estacionId === undefined ? "" : " AND c.estacion_id = ?"}`;
  const filas = db
    .prepare(
      `SELECT a.cultivo_id, c.nombre AS cultivo, e.nombre AS estacion, a.ts, a.tipo, a.texto, a.peso_g, a.oleada, a.cantidad, a.unidad,
              a.medida, a.valor, a.unidad_medida, a.ejemplar
         FROM anotaciones a
         JOIN cultivos c ON c.id = a.cultivo_id
         JOIN estaciones e ON e.id = c.estacion_id
         ${donde}
        ORDER BY c.inicio, c.id, a.ts, a.id`,
    )
    .all(...(estacionId === undefined ? [] : [estacionId])) as unknown as FilaAnotacion[];
  const lineas = filas.map((f) =>
    linea([f.cultivo_id, f.cultivo, f.estacion, isoConZona(f.ts, zona), f.tipo, f.texto, f.peso_g, f.oleada, f.cantidad, f.unidad, f.medida, f.valor, f.unidad_medida, f.ejemplar]),
  );
  return [CABECERA_ANOTACIONES_CSV, ...lineas].join("\n") + "\n";
}

/**
 * La tabla de cultivos del tablero de rendimiento: uno por línea, del más reciente al más
 * antiguo, con la caja en la que fructificó (la de su primera cosecha) y sus cifras. Al final,
 * el coste de sus insumos por kilo (sin la energía, como en el tablero) y el motivo del cierre.
 */
export function csvRendimiento(fichas: readonly FichaRendimiento[], zona: string): string {
  const lineas = fichas.map((f) =>
    linea([
      f.cultivo.id,
      f.cultivo.nombre,
      f.cultivo.especie,
      f.cultivo.receta,
      f.caja.nombre,
      f.en_curso ? "en_curso" : "cerrado",
      isoConZona(f.cultivo.inicio, zona),
      f.cultivo.fin === null ? null : isoConZona(f.cultivo.fin, zona),
      f.cultivo.sustrato_g,
      dosDecimales(f.rendimiento.total_g),
      dosDecimales(f.cultivo.eficiencia_pct),
      f.oleadas,
      dosDecimales(f.gramos_por_oleada),
      f.rendimiento.dias_hasta_primera,
      dosDecimales(f.rendimiento.dias_entre_oleadas),
      f.incidencias,
      f.coste.por_kg,
      f.cultivo.cierre_motivo,
      f.cultivo.tipo,
      f.cultivo.ejemplares,
      ...LISTA_UNIDADES_COSECHA.map((u) => totalDe(f.rendimiento.por_unidad, u)),
    ]),
  );
  return [CABECERA_RENDIMIENTO_CSV, ...lineas].join("\n") + "\n";
}

/**
 * Respuesta de `GET /rendimiento/rendimiento.csv`: con los mismos parámetros de filtro que
 * la página (`desde`, `hasta`, `especie`, `caja`); lo que no vale se ignora, como en ella.
 */
export function respuestaExportacionRendimiento(
  parametros: URLSearchParams,
  opciones: OpcionesExportacionCultivos & { ahora_s?: number } = {},
): Response {
  const db = opciones.db ?? dbCompartida();
  const zona = opciones.zona ?? zonaHoraria();
  const ahora_s = opciones.ahora_s ?? Math.floor(Date.now() / 1000);
  const peticion = leerPeticionRendimiento(Object.fromEntries(parametros), zona);
  const fichas = filtrarFichas(fichasRendimiento(zona, ahora_s, db), peticion.filtros, zona, ahora_s);
  return new Response(csvRendimiento(fichas, zona), {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": 'attachment; filename="setops-rendimiento.csv"',
      "Cache-Control": "no-store",
    },
  });
}

export interface OpcionesExportacionCultivos {
  db?: DatabaseSync;
  zona?: string;
}

function error(status: number, mensaje: string): Response {
  return Response.json({ error: mensaje }, { status, headers: { "Cache-Control": "no-store" } });
}

/**
 * Respuesta de `GET /cultivos/cultivos.csv` y `GET /cultivos/anotaciones.csv`, con
 * `?estacion=<id>` opcional para quedarse con los de una estación: 400 si el id no es un
 * número y 404 si esa estación no existe.
 */
export function respuestaExportacionCultivos(
  archivo: ArchivoCultivos,
  parametros: URLSearchParams,
  opciones: OpcionesExportacionCultivos = {},
): Response {
  const db = opciones.db ?? dbCompartida();
  const zona = opciones.zona ?? zonaHoraria();
  const pedida = parametros.get("estacion")?.trim() || null;
  let estacionId: number | undefined;
  let sufijo = "";
  if (pedida !== null) {
    if (!/^\d+$/.test(pedida)) return error(400, `Estación no válida: «${pedida}».`);
    const estacion = buscarEstacion(Number(pedida), db);
    if (!estacion) return error(404, "No existe esa estación.");
    estacionId = estacion.id;
    sufijo = `-${nombreParaArchivo(estacion.nombre, estacion.id)}`;
  }
  const cuerpo = archivo === "cultivos" ? csvCultivos(zona, estacionId, db) : csvAnotaciones(zona, estacionId, db);
  return new Response(cuerpo, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="setops${sufijo}-${archivo}.csv"`,
      "Cache-Control": "no-store",
    },
  });
}
