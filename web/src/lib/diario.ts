// El diario de cultivo como algo que se busca y se mira: la búsqueda con filtros (pestaña
// Diario de un cultivo y `/cultivos/diario`, el filtro en src/lib/diario-filtro.ts), las
// etiquetas de las anotaciones, la galería de fotos de un cultivo (por fecha y agrupada
// por fase, con el día de cultivo) y el clima de la caja en el momento de cada foto.
//
// Todo lo que lee de `anotaciones` lleva `borrada_en IS NULL`: lo que está en la papelera
// no sale ni en la búsqueda ni en la galería.

import type { DatabaseSync } from "node:sqlite";
import {
  detrasDelCursor,
  diasTranscurridos,
  leerFecha,
  type CursorAnotacion,
  type Anotacion,
  type AnotacionConEtiquetas,
  type Cultivo,
  type TipoAnotacion,
} from "./cultivos";
import { db as dbCompartida } from "./db";
import type { FiltroDiario } from "./diario-filtro";
import { FASE_INICIAL, fasesCultivo, tramosCultivo } from "./estadisticas";
import type { Foto } from "./fotos";
import { inicioHora } from "./historico";
import { textoMedidaCultivo, type CamposMedida } from "./medidas-cultivo";
import type { TipoCultivo } from "./tipo-cultivo";

/** Cuántas anotaciones devuelve como mucho una búsqueda. */
export const LIMITE_BUSQUEDA = 200;

// --- Comparar sin mayúsculas ni tildes ---------------------------------------------------

/** Quita tildes y mayúsculas: «Contaminación» y «contaminacion» se encuentran igual. */
export function sinTildes(v: string): string {
  return v.normalize("NFD").replace(/\p{M}/gu, "").toLocaleLowerCase("es-ES");
}

const conFuncion = new WeakSet<DatabaseSync>();

/** Da de alta en la conexión la función SQL `setops_sin_tildes` (una vez por conexión). */
function registrarFunciones(db: DatabaseSync): void {
  if (conFuncion.has(db)) return;
  db.function("setops_sin_tildes", { deterministic: true }, (v: unknown) => (typeof v === "string" ? sinTildes(v) : ""));
  conFuncion.add(db);
}

// --- Etiquetas -----------------------------------------------------------------------------

/** Las etiquetas de varias anotaciones, cada lista por orden alfabético. */
export function etiquetasDe(ids: number[], db: DatabaseSync = dbCompartida()): Map<number, string[]> {
  const mapa = new Map<number, string[]>();
  if (ids.length === 0) return mapa;
  const filas = db
    .prepare(
      `SELECT anotacion_id, etiqueta FROM anotacion_etiquetas
        WHERE anotacion_id IN (SELECT value FROM json_each(?)) ORDER BY anotacion_id, etiqueta`,
    )
    .all(JSON.stringify(ids)) as { anotacion_id: number; etiqueta: string }[];
  for (const f of filas) {
    const lista = mapa.get(Number(f.anotacion_id));
    if (lista) lista.push(f.etiqueta);
    else mapa.set(Number(f.anotacion_id), [f.etiqueta]);
  }
  return mapa;
}

/** Las etiquetas que se han usado en anotaciones que no están en la papelera, de la más usada a la menos. */
export function etiquetasUsadas(db: DatabaseSync = dbCompartida(), cultivoId?: number): { etiqueta: string; veces: number }[] {
  return (
    db
      .prepare(
        `SELECT e.etiqueta, COUNT(*) AS veces FROM anotacion_etiquetas e JOIN anotaciones a ON a.id = e.anotacion_id
          WHERE a.borrada_en IS NULL ${cultivoId === undefined ? "" : "AND a.cultivo_id = ?"}
          GROUP BY e.etiqueta ORDER BY veces DESC, e.etiqueta LIMIT 200`,
      )
      .all(...(cultivoId === undefined ? [] : [cultivoId])) as { etiqueta: string; veces: number }[]
  ).map((f) => ({ etiqueta: f.etiqueta, veces: Number(f.veces) }));
}

// --- Búsqueda ------------------------------------------------------------------------------

export interface AnotacionBuscada extends AnotacionConEtiquetas {
  cultivo_nombre: string;
  /** Inicio del cultivo (segundos Unix), para el día de cultivo. */
  cultivo_inicio: number;
  /** Tipo del cultivo (src/lib/tipo-cultivo.ts): con él se nombra la tanda de cada cosecha. */
  cultivo_tipo: TipoCultivo;
  fotos: Foto[];
}

export interface ResultadoBusqueda {
  anotaciones: AnotacionBuscada[];
  /** Cuántas cumplen el filtro (puede ser más que las devueltas, que se cortan en `limite`). */
  total: number;
}

/** `AAAA-MM-DD` del día siguiente (aritmética de calendario, sin zona). */
function diaSiguiente(fecha: string): string {
  const [a, m, d] = fecha.split("-").map(Number);
  return new Date(Date.UTC(a, m - 1, d + 1)).toISOString().slice(0, 10);
}

/**
 * Las anotaciones que cumplen un filtro, de la más reciente a la más antigua, con su
 * cultivo, sus etiquetas y sus fotos. El texto se busca sin mayúsculas ni tildes en el
 * texto de la anotación y en sus etiquetas; las fechas son días de calendario en `zona`,
 * los dos extremos incluidos. Con `filtro.cultivo`, solo las de ese cultivo.
 */
export function buscarAnotaciones(
  filtro: FiltroDiario,
  zona: string,
  {
    limite = LIMITE_BUSQUEDA,
    antes = null,
  }: {
    limite?: number;
    /** Solo las que van detrás de este cursor (las páginas del diario de un cultivo); `total` las cuenta todas. */
    antes?: CursorAnotacion | null;
  } = {},
  db: DatabaseSync = dbCompartida(),
): ResultadoBusqueda {
  registrarFunciones(db);
  const condiciones = ["a.borrada_en IS NULL"];
  const valores: (string | number)[] = [];
  if (filtro.cultivo !== null) {
    condiciones.push("a.cultivo_id = ?");
    valores.push(filtro.cultivo);
  }
  if (filtro.tipos.length > 0) {
    condiciones.push(`a.tipo IN (${filtro.tipos.map(() => "?").join(", ")})`);
    valores.push(...filtro.tipos);
  }
  if (filtro.desde) {
    condiciones.push("a.ts >= ?");
    valores.push(leerFecha(filtro.desde, zona));
  }
  if (filtro.hasta) {
    condiciones.push("a.ts < ?");
    valores.push(leerFecha(diaSiguiente(filtro.hasta), zona));
  }
  if (filtro.soloFotos) condiciones.push("EXISTS (SELECT 1 FROM fotos f WHERE f.anotacion_id = a.id)");
  if (filtro.etiqueta) {
    condiciones.push("EXISTS (SELECT 1 FROM anotacion_etiquetas e WHERE e.anotacion_id = a.id AND e.etiqueta = ?)");
    valores.push(filtro.etiqueta);
  }
  if (filtro.texto) {
    const buscado = sinTildes(filtro.texto);
    condiciones.push(
      // Lo medido también se busca: por qué es («altura») y de qué ejemplar.
      `(instr(setops_sin_tildes(a.texto || ' ' || COALESCE(a.medida, '') || ' ' || COALESCE(a.ejemplar, '')), ?) > 0
        OR EXISTS (SELECT 1 FROM anotacion_etiquetas e WHERE e.anotacion_id = a.id AND instr(setops_sin_tildes(e.etiqueta), ?) > 0))`,
    );
    valores.push(buscado, buscado);
  }
  const donde = condiciones.join(" AND ");
  const total = Number(
    (db.prepare(`SELECT COUNT(*) AS n FROM anotaciones a WHERE ${donde}`).get(...valores) as { n: number }).n,
  );
  const cursor = antes ? detrasDelCursor(antes) : null;
  const filas = db
    .prepare(
      `SELECT a.*, c.nombre AS cultivo_nombre, c.inicio AS cultivo_inicio, c.tipo AS cultivo_tipo
         FROM anotaciones a JOIN cultivos c ON c.id = a.cultivo_id
        WHERE ${donde}${cursor ? ` AND ${cursor.sql}` : ""} ORDER BY a.ts DESC, a.id DESC LIMIT ?`,
    )
    .all(...valores, ...(cursor?.valores ?? []), Math.max(1, Math.floor(limite))) as unknown as (Anotacion & {
    cultivo_nombre: string;
    cultivo_inicio: number;
    cultivo_tipo: TipoCultivo;
  })[];
  const ids = filas.map((f) => f.id);
  const etiquetas = etiquetasDe(ids, db);
  const fotos = fotosDeAnotaciones(ids, db);
  return {
    anotaciones: filas.map((f) => ({ ...f, etiquetas: etiquetas.get(f.id) ?? [], fotos: fotos.get(f.id) ?? [] })),
    total,
  };
}

const COLUMNAS_FOTO =
  "id, anotacion_id, mime, ancho, alto, length(datos) AS tamano, creada_en, (miniatura IS NOT NULL) AS con_miniatura";

/** Fotos de unas anotaciones concretas (las de una página del diario), por anotación. */
export function fotosDeAnotaciones(ids: readonly number[], db: DatabaseSync = dbCompartida()): Map<number, Foto[]> {
  const mapa = new Map<number, Foto[]>();
  if (ids.length === 0) return mapa;
  const filas = db
    .prepare(`SELECT ${COLUMNAS_FOTO} FROM fotos WHERE anotacion_id IN (SELECT value FROM json_each(?)) ORDER BY id`)
    .all(JSON.stringify(ids)) as unknown as Foto[];
  for (const f of filas) {
    const lista = mapa.get(f.anotacion_id);
    if (lista) lista.push(f);
    else mapa.set(f.anotacion_id, [f]);
  }
  return mapa;
}

// --- Clima en un momento -------------------------------------------------------------------

export interface ClimaMomento {
  humedad: number | null;
  temperatura: number | null;
  co2: number | null;
  /** Segundos Unix de la lectura (o del inicio de la hora, si es la media de una hora). */
  ts: number;
  /** `true` si no había lectura por minuto cerca y es la media de esa hora. */
  media_hora: boolean;
}

/** Margen alrededor del momento para tomar una lectura por minuto como «la de entonces». */
const MARGEN_LECTURA_S = 15 * 60;

/**
 * El clima de la caja en la que estaba el cultivo en el instante `ts`: la lectura por minuto
 * más cercana (a menos de 15 minutos) o, si ya se ha recortado o no la hay, la media de esa
 * hora. `null` si no se guardó nada.
 */
export function climaEnMomento(
  cultivo: Pick<Cultivo, "id" | "estacion_id">,
  ts: number,
  db: DatabaseSync = dbCompartida(),
): ClimaMomento | null {
  const estacion = tramosCultivo(cultivo, ts, ts + 1, db)[0]?.estacion_id ?? cultivo.estacion_id;
  const lectura = db
    .prepare(
      `SELECT ts, humedad_pct, temperatura_c, co2_ppm FROM lecturas
        WHERE estacion_id = ? AND ts BETWEEN ? AND ? ORDER BY abs(ts - ?), ts LIMIT 1`,
    )
    .get(estacion, ts - MARGEN_LECTURA_S, ts + MARGEN_LECTURA_S, ts) as
    | { ts: number; humedad_pct: number | null; temperatura_c: number | null; co2_ppm: number | null }
    | undefined;
  if (lectura && (lectura.humedad_pct !== null || lectura.temperatura_c !== null || lectura.co2_ppm !== null)) {
    return {
      humedad: lectura.humedad_pct,
      temperatura: lectura.temperatura_c,
      co2: lectura.co2_ppm,
      ts: Number(lectura.ts),
      media_hora: false,
    };
  }
  const hora = db
    .prepare(
      `SELECT hora, humedad_pct_media, temperatura_c_media, co2_ppm_media FROM lecturas_hora
        WHERE estacion_id = ? AND hora = ?`,
    )
    .get(estacion, inicioHora(ts)) as
    | { hora: number; humedad_pct_media: number | null; temperatura_c_media: number | null; co2_ppm_media: number | null }
    | undefined;
  if (hora && (hora.humedad_pct_media !== null || hora.temperatura_c_media !== null || hora.co2_ppm_media !== null)) {
    return {
      humedad: hora.humedad_pct_media,
      temperatura: hora.temperatura_c_media,
      co2: hora.co2_ppm_media,
      ts: Number(hora.hora),
      media_hora: true,
    };
  }
  return null;
}

/** «87 % · 21,4 °C · 650 ppm de CO₂», con lo que haya. Vacío si no hay nada. */
export function textoClima(c: ClimaMomento | null): string {
  if (!c) return "";
  const n = (v: number, decimales: number) => v.toLocaleString("es-ES", { maximumFractionDigits: decimales });
  const partes: string[] = [];
  if (c.humedad !== null) partes.push(`${n(c.humedad, 0)} % de humedad`);
  if (c.temperatura !== null) partes.push(`${n(c.temperatura, 1)} °C`);
  if (c.co2 !== null) partes.push(`${n(c.co2, 0)} ppm de CO₂`);
  return partes.join(" · ");
}

// --- Galería -------------------------------------------------------------------------------

export interface FotoGaleria {
  id: number;
  anotacion_id: number;
  ancho: number;
  alto: number;
  /** Si tiene miniatura propia (si no, la galería carga la original). */
  con_miniatura: boolean;
  /** Momento de su anotación, segundos Unix. */
  ts: number;
  tipo: TipoAnotacion;
  texto: string;
  etiquetas: string[];
  /** Día de cultivo (0 el día del inicio) y la fase en la que estaba. */
  dia: number;
  fase: string;
  /** Posición de su fase en el cultivo (0 la primera), para agruparlas. */
  fase_indice: number;
  clima: ClimaMomento | null;
}

export interface GrupoGaleria {
  fase: string;
  fase_indice: number;
  fotos: FotoGaleria[];
}

export interface Galeria {
  /** Todas, de la más antigua a la más reciente (el orden del visor y de la evolución). */
  fotos: FotoGaleria[];
  /** Las mismas, en tramos seguidos de la misma fase. */
  grupos: GrupoGaleria[];
}

/**
 * Las fotos de un cultivo para su galería: por el momento de su anotación (y, dentro de una
 * anotación, por el orden en que se subieron), cada una con su día de cultivo, su fase, su
 * anotación y el clima de la caja en ese momento. Las fases son las del diario
 * (`fasesCultivo`); una foto de antes del inicio cuenta en la primera y una de después del
 * cierre, en la última.
 */
export function galeriaDeCultivo(
  cultivo: Pick<Cultivo, "id" | "estacion_id" | "inicio" | "fin">,
  zona: string,
  ahora_s: number,
  db: DatabaseSync = dbCompartida(),
  { conClima = true }: { conClima?: boolean } = {},
): Galeria {
  const filas = db
    .prepare(
      `SELECT f.id, f.anotacion_id, f.ancho, f.alto, (f.miniatura IS NOT NULL) AS con_miniatura,
              a.ts, a.tipo, a.texto, a.medida, a.valor, a.unidad_medida, a.ejemplar
         FROM fotos f JOIN anotaciones a ON a.id = f.anotacion_id
        WHERE a.cultivo_id = ? AND a.borrada_en IS NULL
        ORDER BY a.ts, a.id, f.id`,
    )
    .all(cultivo.id) as unknown as ({
    id: number;
    anotacion_id: number;
    ancho: number;
    alto: number;
    con_miniatura: number;
    ts: number;
    tipo: TipoAnotacion;
    texto: string;
  } & CamposMedida)[];
  if (filas.length === 0) return { fotos: [], grupos: [] };
  const cambios = db
    .prepare("SELECT id, ts, tipo, texto FROM anotaciones WHERE cultivo_id = ? AND tipo = 'fase' AND borrada_en IS NULL")
    .all(cultivo.id) as Pick<Anotacion, "id" | "ts" | "tipo" | "texto">[];
  const fases = fasesCultivo(cultivo, cambios, ahora_s);
  const etiquetas = etiquetasDe([...new Set(filas.map((f) => Number(f.anotacion_id)))], db);
  const climas = new Map<number, ClimaMomento | null>();
  const fotos: FotoGaleria[] = filas.map((f) => {
    const ts = Number(f.ts);
    let indice = fases.findIndex((x) => ts >= x.desde_s && ts < x.hasta_s);
    if (indice < 0) indice = fases.length > 0 && ts >= fases[fases.length - 1].hasta_s ? fases.length - 1 : 0;
    const anotacion = Number(f.anotacion_id);
    if (conClima && !climas.has(anotacion)) climas.set(anotacion, climaEnMomento(cultivo, ts, db));
    return {
      id: Number(f.id),
      anotacion_id: anotacion,
      ancho: Number(f.ancho),
      alto: Number(f.alto),
      con_miniatura: Number(f.con_miniatura) === 1,
      ts,
      tipo: f.tipo,
      texto: [textoMedidaCultivo(f), f.texto].filter(Boolean).join(" · "),
      etiquetas: etiquetas.get(anotacion) ?? [],
      dia: diasTranscurridos(cultivo.inicio, ts, zona),
      fase: fases[indice]?.nombre ?? FASE_INICIAL,
      fase_indice: indice,
      clima: climas.get(anotacion) ?? null,
    };
  });
  const grupos: GrupoGaleria[] = [];
  for (const f of fotos) {
    const ultimo = grupos.at(-1);
    if (ultimo && ultimo.fase_indice === f.fase_indice) ultimo.fotos.push(f);
    else grupos.push({ fase: f.fase, fase_indice: f.fase_indice, fotos: [f] });
  }
  return { fotos, grupos };
}
