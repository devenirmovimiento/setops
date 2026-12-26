// Exportación del histórico a CSV: las filas de `lecturas` de una estación tal cual (una
// por minuto, sin agregar), con la marca de tiempo en ISO 8601 con la zona de la web.
// La respuesta se genera por páginas mientras se envía, sin cargar todo en memoria. Las
// salidas añadidas con actividad en el rango (`actividad_salidas`) van detrás, una columna
// `<id>_on` cada una; sin ellas, la cabecera es `CABECERA_CSV`.

import type { DatabaseSync } from "node:sqlite";
import { db as dbCompartida } from "./db";
import { buscarEstacion } from "./estaciones";
import { primeraLecturaGuardada, rangoRecortado } from "./historico";
import { desfase, instanteLocal, partesLocales, zonaHoraria } from "./zona-horaria";

/** Días que se exportan si no se piden fechas. */
export const DIAS_POR_DEFECTO = 30;

/** Filas que se leen de la base en cada trozo de la respuesta. */
const FILAS_POR_PAGINA = 1_000;

/** Columnas de `lecturas` que se exportan, en orden (todas salvo `id` y `estacion_id`). */
export const COLUMNAS_CSV = [
  "temperatura_c",
  "humedad_pct",
  "co2_ppm",
  "hr_objetivo_pct",
  "hr_banda_pct",
  "co2_maximo_ppm",
  "t_objetivo_c",
  "t_banda_c",
  "fallos",
  "atomizador_a_on",
  "atomizador_b_on",
  "ventilador_on",
  "calentador_on",
  "scd40_temperatura_c",
  "scd40_humedad_pct",
  "wifi_rssi_dbm",
  "uptime_s",
  // Vacío en las lecturas normales; `placa` en las recuperadas del historial de la estación.
  "origen",
  // Sonda del sustrato; vacío si la caja no la lleva o no estaba bien. Al final, para no
  // mover las columnas de quien ya lee el CSV por posición.
  "sustrato_c",
  // Los máximos que ventilan; vacíos si la caja no tiene.
  "hr_maxima_pct",
  "t_maxima_c",
] as const;

export const CABECERA_CSV = ["fecha_hora", ...COLUMNAS_CSV].join(",");

/** La cabecera con las columnas de las salidas añadidas detrás (`<id>_on`). */
export function cabeceraCsv(extras: readonly string[] = []): string {
  return [CABECERA_CSV, ...extras.map((id) => `${id}_on`)].join(",");
}

/** Las salidas añadidas con actividad de una estación en `[desde_s, hasta_s)`, por orden de aparición. */
export function salidasExtraCsv(db: DatabaseSync, estacionId: number, desde_s: number, hasta_s: number): string[] {
  return (
    db
      .prepare(
        `SELECT salida FROM actividad_salidas WHERE estacion_id = ? AND ts >= ? AND ts < ?
          GROUP BY salida ORDER BY MIN(ts), salida`,
      )
      .all(estacionId, desde_s, hasta_s) as { salida: string }[]
  ).map((f) => f.salida);
}

export interface Dia {
  anio: number;
  mes: number;
  dia: number;
}

/** `AAAA-MM-DD` de un día que existe, o `null`. */
export function leerDia(texto: string): Dia | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(texto);
  if (!m) return null;
  const [anio, mes, dia] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const d = new Date(Date.UTC(anio, mes - 1, dia));
  if (d.getUTCFullYear() !== anio || d.getUTCMonth() !== mes - 1 || d.getUTCDate() !== dia) return null;
  return { anio, mes, dia };
}

const dos = (n: number) => String(n).padStart(2, "0");

export function textoDia({ anio, mes, dia }: Dia): string {
  return `${String(anio).padStart(4, "0")}-${dos(mes)}-${dos(dia)}`;
}

/** Día `n` días después (o antes, si es negativo). */
function sumarDias({ anio, mes, dia }: Dia, n: number): Dia {
  const d = new Date(Date.UTC(anio, mes - 1, dia + n));
  return { anio: d.getUTCFullYear(), mes: d.getUTCMonth() + 1, dia: d.getUTCDate() };
}

export interface RangoExportacion {
  desde: string;
  hasta: string;
  /** Primer segundo incluido (medianoche de `desde` en la zona). */
  desde_s: number;
  /** Primer segundo excluido (medianoche del día siguiente a `hasta`). */
  hasta_s: number;
}

/**
 * Rango de días locales (ambos incluidos) a partir de `desde` y `hasta` (`AAAA-MM-DD`).
 * Sin fechas, de hace 30 días a hoy; con una sola, la otra queda a 30 días de ella (o hoy).
 * Lanza `Error` con el motivo si alguna fecha no vale.
 */
export function rangoExportacion(
  desdeTexto: string | null,
  hastaTexto: string | null,
  zona: string,
  ahora_s: number,
): RangoExportacion {
  const desdeDado = desdeTexto?.trim() || null;
  const hastaDado = hastaTexto?.trim() || null;
  const desde = desdeDado === null ? null : leerDia(desdeDado);
  const hasta = hastaDado === null ? null : leerDia(hastaDado);
  if (desdeDado !== null && !desde) throw new Error(`Fecha «desde» no válida: «${desdeDado}». Usa AAAA-MM-DD.`);
  if (hastaDado !== null && !hasta) throw new Error(`Fecha «hasta» no válida: «${hastaDado}». Usa AAAA-MM-DD.`);

  const p = partesLocales(Math.floor(ahora_s), zona);
  const hoy: Dia = { anio: p.anio, mes: p.mes, dia: p.dia };
  const fin = hasta ?? (desde ? minDia(sumarDias(desde, DIAS_POR_DEFECTO), hoy, desde) : hoy);
  const inicio = desde ?? sumarDias(fin, -DIAS_POR_DEFECTO);
  if (textoDia(inicio) > textoDia(fin)) {
    throw new Error(`La fecha «desde» (${textoDia(inicio)}) es posterior a «hasta» (${textoDia(fin)}).`);
  }
  const siguiente = sumarDias(fin, 1);
  return {
    desde: textoDia(inicio),
    hasta: textoDia(fin),
    desde_s: instanteLocal(inicio.anio, inicio.mes, inicio.dia, 0, zona),
    hasta_s: instanteLocal(siguiente.anio, siguiente.mes, siguiente.dia, 0, zona),
  };
}

/** El menor de `a` y `b`, pero nunca antes de `suelo`. */
function minDia(a: Dia, b: Dia, suelo: Dia): Dia {
  const menor = textoDia(a) <= textoDia(b) ? a : b;
  return textoDia(menor) < textoDia(suelo) ? suelo : menor;
}

/** Marca de tiempo ISO 8601 con el desfase de la zona: `2026-12-03T10:15:00+01:00`. */
export function isoConZona(t_s: number, zona: string): string {
  const p = partesLocales(t_s, zona);
  const off = desfase(t_s, zona);
  const signo = off < 0 ? "-" : "+";
  const abs = Math.abs(off);
  return (
    `${textoDia({ anio: p.anio, mes: p.mes, dia: p.dia })}T${dos(p.hora)}:${dos(p.minuto)}:${dos(p.segundo)}` +
    `${signo}${dos(Math.floor(abs / 3600))}:${dos(Math.floor((abs % 3600) / 60))}`
  );
}

/** Valor de una celda: vacío si es nulo, número con punto decimal. */
export function celda(v: unknown): string {
  if (v === null || v === undefined) return "";
  if (typeof v === "number" || typeof v === "bigint") return String(v);
  const s = String(v);
  return /[",\n\r]/.test(s) ? `"${s.replaceAll('"', '""')}"` : s;
}

/** Nombre de la estación apto para un nombre de archivo (`Caja 1º` → `caja-1o`). */
export function nombreParaArchivo(nombre: string, id: number): string {
  const limpio = nombre
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  return limpio || `estacion-${id}`;
}

type FilaLectura = { id: number; ts: number } & Record<(typeof COLUMNAS_CSV)[number], unknown>;

/**
 * Cuerpo del CSV como flujo: la cabecera y luego las lecturas de `[desde_s, hasta_s)`
 * por orden, leídas en páginas de `porPagina` filas (cada página es una consulta corta:
 * no queda ninguna lectura abierta entre trozo y trozo).
 */
export function flujoCsv(
  db: DatabaseSync,
  estacionId: number,
  desde_s: number,
  hasta_s: number,
  zona: string,
  porPagina: number = FILAS_POR_PAGINA,
): ReadableStream<Uint8Array> {
  const codificador = new TextEncoder();
  const consulta = db.prepare(
    `SELECT id, ts, ${COLUMNAS_CSV.join(", ")}
       FROM lecturas
      WHERE estacion_id = :estacion AND ts >= :desde AND ts < :hasta
        AND (ts > :ultimoTs OR (ts = :ultimoTs AND id > :ultimoId))
      ORDER BY ts, id
      LIMIT :limite`,
  );
  const extrasDe = db.prepare(
    "SELECT ts, salida, fraccion FROM actividad_salidas WHERE estacion_id = ? AND ts >= ? AND ts <= ?",
  );
  let cursor = { ts: desde_s - 1, id: 0 };
  let extras: string[] | null = null;
  return new ReadableStream<Uint8Array>({
    pull(controlador) {
      if (extras === null) {
        extras = salidasExtraCsv(db, estacionId, desde_s, hasta_s);
        controlador.enqueue(codificador.encode(cabeceraCsv(extras) + "\n"));
        return;
      }
      const filas = consulta.all({
        estacion: estacionId,
        desde: desde_s,
        hasta: hasta_s,
        ultimoTs: cursor.ts,
        ultimoId: cursor.id,
        limite: porPagina,
      }) as unknown as FilaLectura[];
      if (filas.length > 0) {
        const columnasExtra = extras;
        const fraccion = new Map<string, number>();
        if (columnasExtra.length > 0) {
          for (const e of extrasDe.all(estacionId, filas[0].ts, filas[filas.length - 1].ts) as {
            ts: number;
            salida: string;
            fraccion: number;
          }[]) {
            fraccion.set(`${e.ts}:${e.salida}`, e.fraccion);
          }
        }
        const lineas = filas.map((f) =>
          [
            isoConZona(f.ts, zona),
            ...COLUMNAS_CSV.map((c) => celda(f[c])),
            ...columnasExtra.map((id) => celda(fraccion.get(`${f.ts}:${id}`))),
          ].join(","),
        );
        controlador.enqueue(codificador.encode(lineas.join("\n") + "\n"));
        const ultima = filas[filas.length - 1];
        cursor = { ts: ultima.ts, id: ultima.id };
      }
      if (filas.length < porPagina) controlador.close();
    },
  });
}

function error(status: number, mensaje: string): Response {
  return Response.json({ error: mensaje }, { status, headers: { "Cache-Control": "no-store" } });
}

export interface OpcionesExportacion {
  db?: DatabaseSync;
  zona?: string;
  ahora_s?: number;
  porPagina?: number;
}

/**
 * Respuesta de `GET /estaciones/<id>/exportar.csv?desde=AAAA-MM-DD&hasta=AAAA-MM-DD`:
 * 404 si la estación no existe, 400 si las fechas no valen y si no el CSV en flujo.
 */
export function respuestaExportacion(
  idTexto: string,
  parametros: URLSearchParams,
  opciones: OpcionesExportacion = {},
): Response {
  const db = opciones.db ?? dbCompartida();
  const zona = opciones.zona ?? zonaHoraria();
  const estacion = /^\d+$/.test(idTexto) ? buscarEstacion(Number(idTexto), db) : null;
  if (!estacion) return error(404, "No existe esa estación.");

  let rango: RangoExportacion;
  try {
    rango = rangoExportacion(
      parametros.get("desde"),
      parametros.get("hasta"),
      zona,
      opciones.ahora_s ?? Date.now() / 1000,
    );
  } catch (e) {
    return error(400, (e as Error).message);
  }

  // Con la retención (SETOPS_RETENCION_DIAS) las filas por minuto antiguas ya no están:
  // se avisa en el nombre del archivo y en una cabecera con la primera lectura que queda.
  const incompleto = rangoRecortado(estacion.id, rango.desde_s, rango.hasta_s, db);
  const archivo = `setops-${nombreParaArchivo(estacion.nombre, estacion.id)}-${rango.desde}-${rango.hasta}${incompleto ? "-incompleto" : ""}.csv`;
  const cabeceras: Record<string, string> = {
    "Content-Type": "text/csv; charset=utf-8",
    "Content-Disposition": `attachment; filename="${archivo}"`,
    "Cache-Control": "no-store",
  };
  if (incompleto) {
    const primera = primeraLecturaGuardada(estacion.id, db);
    cabeceras["X-Setops-Incompleto"] =
      primera === null
        ? "no quedan lecturas por minuto"
        : `lecturas por minuto borradas por la retencion; la primera que queda es ${isoConZona(primera, zona)}`;
  }
  return new Response(flujoCsv(db, estacion.id, rango.desde_s, rango.hasta_s, zona, opciones.porPagina), {
    headers: cabeceras,
  });
}
