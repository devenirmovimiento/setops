// Centro de actividad (/actividad): lo que ha pasado en todas las cajas y cultivos, en una
// sola línea de tiempo, del más reciente al más antiguo.
//
// No copia nada: es una consulta que une las tablas donde ya queda cada suceso y las ordena
// por fecha.
// - `eventos`: lo que ve el recolector y lo que se hace desde la web en cada estación
//   (conexión perdida y recuperada, reinicio, consignas a mano, por fase y por ciclo, pausa,
//   servicio, firmware, traslado y el resto del registro de la caja).
// - `alertas`: cuándo salta cada una y cuándo se resuelve.
// - `anotaciones` (sin las de la papelera): notas, cambios de fase, cosechas e incidencias.
// - `tareas` (sin las de la papelera): creadas y hechas.
// - `cultivos`: inicio y cierre.
// - `regla_disparos`: cada vez que una regla se dispara.
// - `sucesos_web` (src/lib/sucesos-web.ts): las copias de seguridad y la salud de los canales
//   de aviso (cuándo uno empieza a fallar, cuándo vuelve y los avisos que se abandonan).
//
// Para no contar dos veces lo mismo: un traslado se apunta en la caja de origen y en la de
// destino, y aquí sale una vez (la del destino); un cambio de fase anotado sin tocar las
// consignas sale solo como cambio de fase; y el «firmware nuevo» que ve el recolector tras
// una actualización desde la web sale solo como esa actualización.
//
// Se pagina por cursor (fecha y clave de la última entrada vista), no por número de página:
// las entradas nuevas que llegan mientras se lee no desplazan las siguientes páginas, y dos
// sucesos con la misma hora se ordenan siempre igual por su clave.

import { detalleAlerta, tituloAlerta } from "./titulo-alerta";
import {
  CODIGO_CO2_PELIGROSO,
  CODIGO_SIN_EFECTO,
  MOTIVO_TOPE_DIARIO,
  ORIGEN_HORA,
  ORIGEN_RELLENADO,
  ORIGEN_RIEGO,
  esFalloDeCorteDeLuz,
} from "./api-estacion/tipos";
import type { DatabaseSync } from "node:sqlite";
import { esMotivoCierre, motivoCorto } from "./cierre-cultivo";
import { textoMedidaCultivo, type CamposMedida } from "./medidas-cultivo";
import { sumarUnidades, textoMedida, textoTotales, type MedidaCosecha } from "./cosecha";
import { leerTipoCultivo } from "./tipo-cultivo";
import { db as dbCompartida } from "./db";
import { instanteLocal, partesLocales } from "./zona-horaria";
import { formatearFecha } from "./fechas";
import { leerFiltroZona, valorFiltroZona, type Zona } from "./zonas";

export type TipoActividad =
  | "alerta"
  | "alerta_resuelta"
  | "desconexion"
  | "reconexion"
  | "reinicio"
  | "consignas"
  | "pausa"
  | "servicio"
  | "fase"
  | "anotacion"
  | "cosecha"
  | "medida"
  | "incidencia"
  | "tarea_creada"
  | "tarea_hecha"
  | "traslado"
  | "cultivo_inicio"
  | "cultivo_cierre"
  | "firmware"
  | "copia"
  | "canal"
  | "regla"
  | "evento";

/** Cada tipo con su nombre, en el orden en que salen en el filtro. */
export const TIPOS_ACTIVIDAD: readonly { tipo: TipoActividad; nombre: string }[] = [
  { tipo: "alerta", nombre: "Alerta" },
  { tipo: "alerta_resuelta", nombre: "Alerta resuelta" },
  { tipo: "desconexion", nombre: "Conexión perdida" },
  { tipo: "reconexion", nombre: "Conexión recuperada" },
  { tipo: "reinicio", nombre: "Reinicio" },
  { tipo: "consignas", nombre: "Cambio de consignas" },
  { tipo: "pausa", nombre: "Pausa" },
  { tipo: "servicio", nombre: "Servicio" },
  { tipo: "fase", nombre: "Cambio de fase" },
  { tipo: "anotacion", nombre: "Anotación" },
  { tipo: "cosecha", nombre: "Cosecha" },
  { tipo: "medida", nombre: "Medida" },
  { tipo: "incidencia", nombre: "Incidencia" },
  { tipo: "tarea_creada", nombre: "Tarea creada" },
  { tipo: "tarea_hecha", nombre: "Tarea hecha" },
  { tipo: "traslado", nombre: "Traslado" },
  { tipo: "cultivo_inicio", nombre: "Inicio de cultivo" },
  { tipo: "cultivo_cierre", nombre: "Cierre de cultivo" },
  { tipo: "firmware", nombre: "Firmware" },
  { tipo: "copia", nombre: "Copia de seguridad" },
  { tipo: "canal", nombre: "Canal de aviso" },
  { tipo: "regla", nombre: "Regla disparada" },
  { tipo: "evento", nombre: "Otro evento de la caja" },
];

const NOMBRE_TIPO = new Map(TIPOS_ACTIVIDAD.map((t) => [t.tipo, t.nombre]));

/** Lo importante: lo que marca la barra lateral como novedad y lo que sale en «Lo último». */
export const TIPOS_IMPORTANTES: readonly TipoActividad[] = ["alerta", "incidencia", "desconexion"];

export function esTipoActividad(v: unknown): v is TipoActividad {
  return typeof v === "string" && NOMBRE_TIPO.has(v as TipoActividad);
}

/**
 * Nombre de cada entrada: el de su tipo, o uno más preciso según de dónde sale (de qué
 * evento de la caja, de qué copia). Lo que no está aquí lleva el del tipo.
 */
const NOMBRE_SUBTIPO: Record<string, string> = {
  consignas: "Consignas a mano",
  fase_programada: "Consignas por fase",
  ciclo_tramo: "Consignas por ciclo",
  aclimatacion_paso: "Consignas por aclimatación",
  pausa: "Pausa de mantenimiento",
  pausa_fin: "Fin de la pausa",
  fuera_de_servicio: "Fuera de servicio",
  en_servicio: "En servicio",
  manual: "Modo manual",
  firmware_web: "Firmware desde la web",
  firmware_auto_fallido: "Firmware automático",
  entrega_clave: "Preparar para entregar",
  clave_caja: "Contraseña de la caja",
  copia_fallida: "Copia fallida",
  copia_descargada: "Copia descargada",
  restablecida: "Instalación restablecida",
  canal_fallo: "Canal de aviso caído",
  canal_recuperado: "Canal de aviso recuperado",
  aviso_abandonado: "Aviso abandonado",
  envio_abandonado: "Envío abandonado",
  parada: "setops ha estado parado",
  // Los demás eventos de la caja.
  alta: "Alta",
  otra_estacion: "Otra estación responde",
  otra_estacion_fin: "Vuelve a responder",
  fallo_sensor_inicio: "Fallo de sensor",
  fallo_sensor_fin: "Sensor recuperado",
  tiempo_maximo: "Tiempo máximo",
  ajustes: "Ajustes",
  calibracion_co2: "Calibración del CO₂",
  calibracion_suelo: "Calibración del suelo",
  calibracion_agua: "Calibración de las sondas del agua",
  prueba_salida: "Prueba de salida",
  foto_sin_luz: "Foto sin luz",
  nombre: "Nombre",
  historial_recuperado: "Historial recuperado",
  resumen_corte: "Resumen del corte",
  composicion: "Composición",
  mantenimiento: "Mantenimiento",
  ciclo_parado: "Ciclo parado",
  ciclo_manual: "Ciclo en manual",
  ciclo_fallido: "Ciclo fallido",
  aclimatacion_parada: "Aclimatación parada",
  aclimatacion_manual: "Aclimatación en manual",
  aclimatacion_fallida: "Paso de aclimatación sin poner",
  aclimatacion_vuelta: "Vuelta a la aclimatación",
  fase_programada_fallida: "Fase sin aplicar",
  cultivo_borrado: "Cultivo borrado",
};

export type GravedadActividad = "info" | "aviso" | "grave";

export interface EntradaActividad {
  /** Única y estable: la fuente y el id de la fila (`ev000000000012`). Desempata la fecha. */
  clave: string;
  /** Segundos Unix. */
  ts: number;
  tipo: TipoActividad;
  /** Lo que se enseña como tipo: «Consignas por ciclo», «Alerta», «Cosecha»… */
  nombre: string;
  gravedad: GravedadActividad;
  importante: boolean;
  /** Qué pasó. En una alerta, solo su título: lo que añade su mensaje va en `detalle`. */
  texto: string;
  /** De una alerta que salta, la cifra o el motivo, sin repetir el título (`detalleAlerta`). */
  detalle: string | null;
  /**
   * Qué lo provoca, igual en una alerta, en los eventos que llevan a ella y en su resolución
   * (`tiempo_maximo:calentador`); con ella se juntan las repetidas (src/lib/grupos-actividad.ts).
   * `null` en lo que no se repite por una avería: una nota, una tarea, un cambio de consignas…
   */
  causa: string | null;
  /** Cuenta que aquello acabó (alerta resuelta, conexión o sensor recuperados), no que pasó. */
  fin: boolean;
  estacion: { id: number; nombre: string } | null;
  cultivo: { id: number; nombre: string } | null;
  /** Dónde ver el detalle, si hay un sitio mejor que la caja o el cultivo. */
  enlace: { href: string; texto: string } | null;
}

export interface FiltroActividad {
  /** Solo estos tipos; vacío o sin poner, todos. */
  tipos?: readonly TipoActividad[];
  /** Solo lo importante (alertas, incidencias y desconexiones). */
  importante?: boolean;
  estacion?: number;
  /** Solo lo de las cajas de esta zona; `0`, lo de las que no tienen zona (`?zona=`, src/lib/zonas.ts). */
  zona?: number;
  cultivo?: number;
  /** Segundos Unix, incluidos. */
  desde?: number;
  hasta?: number;
  /** Palabras que tienen que estar todas en el texto, la caja o el cultivo. */
  texto?: string;
}

export interface Cursor {
  ts: number;
  clave: string;
}

export const ACTIVIDAD_POR_PAGINA = 50;

// ----------------------------------------------------------------------- la consulta

/** `json_extract` que no falla con un `datos` que no sea JSON (da NULL). */
const json = (columna: string, ruta: string) => `(CASE WHEN json_valid(${columna}) THEN json_extract(${columna}, '${ruta}') END)`;

/** Caja en la que estaba un cultivo en el instante `ts` (por sus estancias), o la suya. */
const cajaDelCultivo = (cultivo: string, ts: string, porDefecto: string) =>
  `COALESCE((SELECT s.estacion_id FROM estancias s WHERE s.cultivo_id = ${cultivo} AND s.desde <= ${ts}
              ORDER BY s.desde DESC LIMIT 1), ${porDefecto})`;

/**
 * Una fuente de la unión. Todas dan las mismas columnas: ts, clave, tipo, subtipo, gravedad,
 * texto, estacion_id, cultivo_id, ref (un id para el enlace) y extra (un dato suelto: el
 * peso de una cosecha, el origen de un fallo, el título y la clave de una alerta).
 */
interface Fuente {
  /** Tipos que puede dar: si el filtro no pide ninguno, la fuente ni se consulta. */
  tipos: readonly TipoActividad[];
  /** Expresión de la fecha, para acotar dentro de la fuente. */
  ts: string;
  select: string;
  donde: string;
}

const FUENTES: readonly Fuente[] = [
  {
    tipos: ["desconexion", "reconexion", "reinicio", "consignas", "pausa", "servicio", "firmware", "traslado", "evento"],
    ts: "ev.ts",
    select: `SELECT ev.ts AS ts, printf('ev%012d', ev.id) AS clave,
        CASE ev.tipo
          WHEN 'desconexion' THEN 'desconexion'
          WHEN 'reconexion' THEN 'reconexion'
          WHEN 'reinicio' THEN 'reinicio'
          WHEN 'consignas' THEN 'consignas'
          WHEN 'fase_programada' THEN 'consignas'
          WHEN 'ciclo_tramo' THEN 'consignas'
          WHEN 'aclimatacion_paso' THEN 'consignas'
          WHEN 'pausa' THEN 'pausa'
          WHEN 'pausa_fin' THEN 'pausa'
          WHEN 'fuera_de_servicio' THEN 'servicio'
          WHEN 'en_servicio' THEN 'servicio'
          WHEN 'firmware' THEN 'firmware'
          WHEN 'firmware_web' THEN 'firmware'
          WHEN 'firmware_auto_fallido' THEN 'firmware'
          WHEN 'cultivo_trasladado' THEN 'traslado'
          ELSE 'evento' END AS tipo,
        ev.tipo AS subtipo, ev.gravedad AS gravedad, ev.mensaje AS texto, ev.estacion_id AS estacion_id,
        CAST(${json("ev.datos", "$.cultivo")} AS INTEGER) AS cultivo_id, NULL AS ref,
        CASE WHEN ev.tipo IN ('tiempo_maximo', 'fallo_sensor_inicio', 'fallo_sensor_fin') AND json_valid(ev.datos) THEN ev.datos END AS extra
      FROM eventos ev`,
    donde: `NOT (ev.tipo = 'cultivo_trasladado' AND ${json("ev.datos", "$.destino")} IS NOT ev.estacion_id)
      AND NOT (ev.tipo = 'fase_programada' AND ${json("ev.datos", "$.solo_anotada")} IS 1)
      AND NOT (ev.tipo = 'firmware' AND EXISTS (
        SELECT 1 FROM eventos w
         WHERE w.estacion_id = ev.estacion_id AND w.tipo = 'firmware_web' AND w.ts BETWEEN ev.ts - 900 AND ev.ts + 900
           AND ${json("w.datos", "$.resultado")} = 'actualizada'
           AND ${json("w.datos", "$.nuevo")} IS ${json("ev.datos", "$.nuevo")}))`,
  },
  {
    tipos: ["alerta"],
    ts: "al.activada_en",
    select: `SELECT al.activada_en AS ts, printf('aa%012d', al.id) AS clave, 'alerta' AS tipo, al.regla AS subtipo,
        al.gravedad AS gravedad, al.titulo || ': ' || al.mensaje AS texto, al.estacion_id AS estacion_id,
        NULL AS cultivo_id, NULL AS ref, json_object('clave', al.clave, 'titulo', al.titulo, 'mensaje', al.mensaje) AS extra
      FROM alertas al`,
    donde: "1",
  },
  {
    tipos: ["alerta_resuelta"],
    ts: "al.resuelta_en",
    select: `SELECT al.resuelta_en AS ts, printf('ar%012d', al.id) AS clave, 'alerta_resuelta' AS tipo, al.regla AS subtipo,
        'info' AS gravedad, al.titulo AS texto, al.estacion_id AS estacion_id, NULL AS cultivo_id, NULL AS ref,
        json_object('clave', al.clave, 'titulo', al.titulo, 'mensaje', al.mensaje) AS extra
      FROM alertas al`,
    donde: "al.resuelta_en IS NOT NULL",
  },
  {
    tipos: ["fase", "anotacion", "cosecha", "medida", "incidencia"],
    ts: "a.ts",
    select: `SELECT a.ts AS ts, printf('an%012d', a.id) AS clave,
        CASE a.tipo WHEN 'nota' THEN 'anotacion' ELSE a.tipo END AS tipo, a.tipo AS subtipo,
        CASE a.tipo WHEN 'incidencia' THEN 'aviso' ELSE 'info' END AS gravedad,
        CASE a.tipo WHEN 'medida' THEN a.medida || ' ' || COALESCE(a.ejemplar, '') || ' ' || a.texto ELSE a.texto END AS texto,
        ${cajaDelCultivo("a.cultivo_id", "a.ts", "c.estacion_id")} AS estacion_id, a.cultivo_id AS cultivo_id,
        a.id AS ref,
        CASE a.tipo WHEN 'cosecha' THEN json_object('peso_g', a.peso_g, 'cantidad', a.cantidad, 'unidad', a.unidad)
          WHEN 'medida' THEN json_object('medida', a.medida, 'valor', a.valor, 'unidad_medida', a.unidad_medida, 'ejemplar', a.ejemplar, 'texto', a.texto) END AS extra
      FROM anotaciones a JOIN cultivos c ON c.id = a.cultivo_id`,
    donde: "a.borrada_en IS NULL",
  },
  {
    tipos: ["tarea_creada"],
    ts: "t.creada_en",
    select: `SELECT t.creada_en AS ts, printf('tc%012d', t.id) AS clave, 'tarea_creada' AS tipo, t.tipo AS subtipo,
        'info' AS gravedad, t.titulo AS texto,
        COALESCE(t.estacion_id, (SELECT c.estacion_id FROM cultivos c WHERE c.id = t.cultivo_id)) AS estacion_id,
        t.cultivo_id AS cultivo_id, t.id AS ref, NULL AS extra
      FROM tareas t`,
    donde: "t.borrada_en IS NULL",
  },
  {
    tipos: ["tarea_hecha"],
    ts: "t.hecha_en",
    select: `SELECT t.hecha_en AS ts, printf('th%012d', t.id) AS clave, 'tarea_hecha' AS tipo, t.tipo AS subtipo,
        'info' AS gravedad, t.titulo AS texto,
        COALESCE(t.estacion_id, (SELECT c.estacion_id FROM cultivos c WHERE c.id = t.cultivo_id)) AS estacion_id,
        t.cultivo_id AS cultivo_id, t.id AS ref, NULL AS extra
      FROM tareas t`,
    donde: "t.borrada_en IS NULL AND t.hecha_en IS NOT NULL",
  },
  {
    tipos: ["cultivo_inicio"],
    ts: "c.inicio",
    select: `SELECT c.inicio AS ts, printf('ci%012d', c.id) AS clave, 'cultivo_inicio' AS tipo, NULL AS subtipo,
        'info' AS gravedad,
        'Empieza el cultivo' || CASE WHEN c.especie <> '' THEN ' de ' || c.especie ELSE '' END
          || CASE WHEN c.receta IS NOT NULL THEN ', con la receta «' || c.receta || '»' ELSE '' END AS texto,
        COALESCE((SELECT s.estacion_id FROM estancias s WHERE s.cultivo_id = c.id ORDER BY s.desde LIMIT 1), c.estacion_id) AS estacion_id,
        c.id AS cultivo_id, NULL AS ref, NULL AS extra
      FROM cultivos c`,
    donde: "1",
  },
  {
    tipos: ["cultivo_cierre"],
    ts: "c.fin",
    select: `SELECT c.fin AS ts, printf('cc%012d', c.id) AS clave, 'cultivo_cierre' AS tipo, c.cierre_motivo AS subtipo,
        'info' AS gravedad, 'Se cierra el cultivo' AS texto, c.estacion_id AS estacion_id, c.id AS cultivo_id,
        NULL AS ref, c.tipo AS extra
      FROM cultivos c`,
    donde: "c.fin IS NOT NULL",
  },
  {
    tipos: ["regla"],
    ts: "d.ts",
    select: `SELECT d.ts AS ts, printf('rd%012d', d.id) AS clave, 'regla' AS tipo, NULL AS subtipo, 'info' AS gravedad,
        'Se dispara «' || r.nombre || '»' || CASE WHEN d.valor <> '' THEN ' (' || d.valor || ')' ELSE '' END AS texto,
        d.estacion_id AS estacion_id, d.cultivo_id AS cultivo_id, d.regla_id AS ref, NULL AS extra
      FROM regla_disparos d JOIN reglas r ON r.id = d.regla_id`,
    donde: "1",
  },
  {
    tipos: ["copia"],
    ts: "s.ts",
    select: `SELECT s.ts AS ts, printf('sw%012d', s.id) AS clave, 'copia' AS tipo, s.tipo AS subtipo, s.gravedad AS gravedad,
        s.mensaje AS texto, NULL AS estacion_id, NULL AS cultivo_id, NULL AS ref, NULL AS extra
      FROM sucesos_web s`,
    donde: "s.tipo IN ('copia', 'copia_fallida', 'copia_descargada', 'restablecida')",
  },
  {
    tipos: ["canal"],
    ts: "s.ts",
    select: `SELECT s.ts AS ts, printf('sw%012d', s.id) AS clave, 'canal' AS tipo, s.tipo AS subtipo, s.gravedad AS gravedad,
        s.mensaje AS texto, NULL AS estacion_id, NULL AS cultivo_id, NULL AS ref, NULL AS extra
      FROM sucesos_web s`,
    donde: "s.tipo IN ('canal_fallo', 'canal_recuperado', 'aviso_abandonado', 'envio_abandonado', 'parada')",
  },
];

/** Los tipos que pide el filtro, contando «solo lo importante»; `null` = todos. */
function tiposPedidos(f: FiltroActividad): Set<TipoActividad> | null {
  let tipos: Set<TipoActividad> | null = f.tipos && f.tipos.length > 0 ? new Set(f.tipos) : null;
  if (f.importante) tipos = new Set(TIPOS_IMPORTANTES.filter((t) => tipos === null || tipos.has(t)));
  return tipos;
}

const SQL_IMPORTANTE = `u.tipo IN (${TIPOS_IMPORTANTES.map((t) => `'${t}'`).join(", ")})`;

/**
 * La unión de las fuentes con el filtro ya puesto, como subconsulta `u` unida a la caja y
 * al cultivo; la del cursor entra también. Las cotas de fecha (y la del cursor) se ponen dentro de cada fuente, para que
 * cada una use sus índices; lo demás, fuera.
 */
function consulta(f: FiltroActividad, cursor: Cursor | null): { sql: string; valores: (string | number)[] } | null {
  const tipos = tiposPedidos(f);
  const valores: (string | number)[] = [];
  const partes: string[] = [];
  for (const fuente of FUENTES) {
    if (tipos && !fuente.tipos.some((t) => tipos.has(t))) continue;
    const donde = [fuente.donde];
    if (f.desde !== undefined) {
      donde.push(`${fuente.ts} >= ?`);
      valores.push(Math.floor(f.desde));
    }
    const techo = Math.min(f.hasta ?? Infinity, cursor?.ts ?? Infinity);
    if (Number.isFinite(techo)) {
      donde.push(`${fuente.ts} <= ?`);
      valores.push(Math.floor(techo));
    }
    partes.push(`${fuente.select} WHERE ${donde.join(" AND ")}`);
  }
  if (partes.length === 0) return null;

  const fuera: string[] = [];
  if (tipos) {
    fuera.push(`u.tipo IN (${[...tipos].map(() => "?").join(", ")})`);
    valores.push(...tipos);
  }
  if (f.estacion !== undefined) {
    fuera.push("u.estacion_id = ?");
    valores.push(f.estacion);
  }
  if (f.zona === 0) fuera.push("e.id IS NOT NULL AND e.zona_id IS NULL");
  else if (f.zona !== undefined) {
    fuera.push("e.zona_id = ?");
    valores.push(f.zona);
  }
  if (f.cultivo !== undefined) {
    fuera.push("u.cultivo_id = ?");
    valores.push(f.cultivo);
  }
  for (const palabra of (f.texto ?? "").split(/\s+/).filter(Boolean)) {
    fuera.push("(u.texto || ' ' || COALESCE(e.nombre, '') || ' ' || COALESCE(c.nombre, '')) LIKE ? ESCAPE '\\'");
    valores.push(`%${palabra.replace(/[\\%_]/g, "\\$&")}%`);
  }
  if (cursor) {
    fuera.push("(u.ts < ? OR (u.ts = ? AND u.clave <= ?))");
    valores.push(cursor.ts, cursor.ts, cursor.clave);
  }
  const sql = `SELECT u.*, e.nombre AS estacion_nombre, c.nombre AS cultivo_nombre, ${SQL_IMPORTANTE} AS importante
      FROM (${partes.join("\nUNION ALL\n")}) u
      LEFT JOIN estaciones e ON e.id = u.estacion_id
      LEFT JOIN cultivos c ON c.id = u.cultivo_id
     ${fuera.length > 0 ? `WHERE ${fuera.join(" AND ")}` : ""}`;
  return { sql, valores };
}

interface Fila {
  ts: number;
  clave: string;
  tipo: TipoActividad;
  subtipo: string | null;
  gravedad: GravedadActividad;
  texto: string;
  estacion_id: number | null;
  cultivo_id: number | null;
  ref: number | null;
  /** En una cosecha, su medida en JSON (`MedidaCosecha`); en el cierre de un cultivo, su tipo; en una alerta, su
   * clave, título y mensaje (JSON); en un fallo o un tiempo máximo, los `datos` del evento. */
  extra: string | null;
  estacion_nombre: string | null;
  cultivo_nombre: string | null;
  importante: number;
}

function gramosTexto(g: number): string {
  return g >= 1000 ? `${(g / 1000).toLocaleString("es-ES", { maximumFractionDigits: 2 })} kg` : `${Math.round(g).toLocaleString("es-ES")} g`;
}

/** Reglas de alerta que cuentan lo mismo: cada reinicio y que se repitan. */
const CAUSA_REINICIO = "reinicio:";

/**
 * La causa de un fallo de la caja (`fallos[]`), con la regla de alerta que lo vigila: casi
 * todos, `fallo_sensor` con su origen; los que tienen regla propia, esa (src/lib/alertas.ts).
 */
function causaDeFallo(sensor: string, codigo: string): string {
  if (sensor === ORIGEN_RELLENADO && codigo === CODIGO_SIN_EFECTO) return "bomba_bloqueada:";
  if (sensor === ORIGEN_RIEGO && codigo === CODIGO_SIN_EFECTO) return "riego_bloqueado:";
  if (codigo === MOTIVO_TOPE_DIARIO) return sensor === ORIGEN_RIEGO ? "riego_tope:" : "co2_tope:";
  if (codigo === CODIGO_CO2_PELIGROSO) return "co2_peligroso:";
  if (sensor === ORIGEN_HORA) return "sin_hora:";
  if (esFalloDeCorteDeLuz({ codigo })) return `luz_cortada:${sensor}`;
  return `fallo_sensor:${sensor}`;
}

/** La causa de una fila (`EntradaActividad.causa`). */
function causaDe(f: Fila, extra: Record<string, unknown>): string | null {
  const texto = (k: string) => (typeof extra[k] === "string" ? (extra[k] as string) : "");
  if (f.tipo === "alerta" || f.tipo === "alerta_resuelta") {
    return f.subtipo === "reinicio" || f.subtipo === "reinicios_repetidos" ? CAUSA_REINICIO : `${f.subtipo}:${texto("clave")}`;
  }
  if (f.tipo === "desconexion" || f.tipo === "reconexion") return "desconectada:";
  if (f.tipo === "reinicio") return CAUSA_REINICIO;
  if (f.subtipo === "tiempo_maximo" && texto("actuador")) return `tiempo_maximo:${texto("actuador")}`;
  if ((f.subtipo === "fallo_sensor_inicio" || f.subtipo === "fallo_sensor_fin") && texto("sensor")) {
    return causaDeFallo(texto("sensor"), texto("codigo"));
  }
  return null;
}

/** El `extra` de una fila de alerta o de evento, que es un objeto JSON; vacío en las demás. */
function objetoExtra(f: Fila): Record<string, unknown> {
  if (f.extra === null || !/^(aa|ar|ev)/.test(f.clave)) return {};
  const v: unknown = JSON.parse(f.extra);
  return v !== null && typeof v === "object" ? (v as Record<string, unknown>) : {};
}

function deFila(f: Fila): EntradaActividad {
  let texto = f.texto;
  let detalle: string | null = null;
  let enlace: EntradaActividad["enlace"] = null;
  const extra = objetoExtra(f);
  if (f.tipo === "cosecha") {
    const medida = f.extra === null ? null : textoMedida(JSON.parse(f.extra) as MedidaCosecha, gramosTexto);
    const cosecha = medida ? `Cosecha de ${medida}` : "Cosecha sin pesar";
    texto = texto ? `${cosecha}: ${texto}` : cosecha;
  } else if (f.tipo === "medida") {
    // El `texto` de la consulta es donde busca el filtro; lo que se lee sale de sus campos.
    texto = [textoMedidaCultivo(extra as CamposMedida), extra.texto].filter(Boolean).join(" · ");
  } else if (f.tipo === "cultivo_cierre" && esMotivoCierre(f.subtipo)) {
    texto = `${texto} (${motivoCorto(f.subtipo, leerTipoCultivo(f.extra))})`;
  } else if (f.tipo === "alerta" || f.tipo === "alerta_resuelta") {
    // El título solo, como en el resto de la web; al saltar, además, lo que añade su mensaje.
    // (El `texto` de la consulta lleva los dos: es donde busca el filtro.)
    const titulo = String(extra.titulo ?? "");
    texto = tituloAlerta(titulo);
    if (f.tipo === "alerta") detalle = detalleAlerta(titulo, String(extra.mensaje ?? ""));
  } else if ((f.tipo === "anotacion" || f.tipo === "fase" || f.tipo === "incidencia") && !texto) {
    texto = "(sin texto)";
  }
  if (f.tipo === "regla" && f.ref !== null) enlace = { href: `/reglas/${f.ref}`, texto: "Ver la regla" };
  else if (f.tipo === "tarea_creada" || f.tipo === "tarea_hecha") enlace = { href: "/tareas", texto: "Tareas" };
  else if (f.tipo === "copia") enlace = { href: "/sistema#copia", texto: "Copias" };
  else if (f.tipo === "canal") enlace = { href: "/sistema#alertas", texto: "Canales de aviso" };
  else if (f.estacion_id !== null && f.estacion_nombre !== null && f.clave.startsWith("ev")) {
    enlace = { href: `/estaciones/${f.estacion_id}/eventos`, texto: "Registro de la caja" };
  }
  return {
    clave: f.clave,
    ts: f.ts,
    tipo: f.tipo,
    nombre: (f.subtipo !== null && f.tipo !== "alerta" && f.tipo !== "alerta_resuelta" && NOMBRE_SUBTIPO[f.subtipo]) || NOMBRE_TIPO.get(f.tipo) || f.tipo,
    gravedad: f.gravedad,
    importante: f.importante === 1,
    texto,
    detalle,
    causa: causaDe(f, extra),
    fin: f.tipo === "alerta_resuelta" || f.tipo === "reconexion" || f.subtipo === "fallo_sensor_fin",
    estacion: f.estacion_id !== null && f.estacion_nombre !== null ? { id: f.estacion_id, nombre: f.estacion_nombre } : null,
    cultivo: f.cultivo_id !== null && f.cultivo_nombre !== null ? { id: f.cultivo_id, nombre: f.cultivo_nombre } : null,
    enlace,
  };
}

export interface PaginaActividad {
  entradas: EntradaActividad[];
  /** Para pedir la página siguiente (más antigua); `null` si no hay más. */
  siguiente: Cursor | null;
  /** Las que quedan justo fuera, antes y después: para saber si algo repetido se parte entre páginas. */
  fuera: { anterior: EntradaActividad | null; siguiente: EntradaActividad | null };
}

/**
 * Las entradas que pasan el filtro, de la más reciente a la más antigua (a igual hora, por
 * su clave, también de mayor a menor), a partir del cursor si lo hay (sin incluirlo).
 */
export function listarActividad(
  filtro: FiltroActividad = {},
  opciones: { cursor?: Cursor | null; limite?: number } = {},
  db: DatabaseSync = dbCompartida(),
): PaginaActividad {
  const limite = Math.max(1, Math.floor(opciones.limite ?? ACTIVIDAD_POR_PAGINA));
  const cursor = opciones.cursor ?? null;
  const q = consulta(filtro, cursor);
  if (!q) return { entradas: [], siguiente: null, fuera: { anterior: null, siguiente: null } };
  // Con cursor, la consulta lo incluye: esa fila es la última de la página anterior.
  const filas = db.prepare(`${q.sql} ORDER BY u.ts DESC, u.clave DESC LIMIT ?`).all(...q.valores, limite + (cursor ? 2 : 1)) as unknown as Fila[];
  const previa = cursor && filas[0]?.ts === cursor.ts && filas[0].clave === cursor.clave ? filas.shift()! : null;
  const entradas = filas.slice(0, limite).map(deFila);
  const ultima = entradas[entradas.length - 1];
  return {
    entradas,
    siguiente: filas.length > limite && ultima ? { ts: ultima.ts, clave: ultima.clave } : null,
    fuera: { anterior: previa ? deFila(previa) : null, siguiente: filas.length > limite ? deFila(filas[limite]) : null },
  };
}

/** Cuántas entradas pasan el filtro y la fecha de la más reciente (`null` si ninguna). */
export function contarActividad(filtro: FiltroActividad = {}, db: DatabaseSync = dbCompartida()): { n: number; ultima: number | null } {
  const q = consulta(filtro, null);
  if (!q) return { n: 0, ultima: null };
  const r = db.prepare(`SELECT COUNT(*) AS n, MAX(ts) AS ultima FROM (${q.sql})`).get(...q.valores) as { n: number; ultima: number | null };
  return { n: Number(r.n), ultima: r.ultima === null ? null : Number(r.ultima) };
}

// ----------------------------------------------------------------------- el cursor

/** El cursor como va en la URL: `1733500000_ev000000000012`. */
export function textoCursor(c: Cursor): string {
  return `${c.ts}_${c.clave}`;
}

/** Lee el cursor de la URL; `null` si no hay o no vale. */
export function leerCursor(v: unknown): Cursor | null {
  if (typeof v !== "string") return null;
  const m = /^(\d{1,12})_([a-z]{2}\d{12})$/.exec(v);
  return m ? { ts: Number(m[1]), clave: m[2] } : null;
}

// ----------------------------------------------------------------------- novedades

// La cookie con la última visita (COOKIE_ACTIVIDAD) está en src/lib/navegacion.ts, que no
// depende de la base: la escribe un componente de cliente (componentes/marcar-actividad.tsx).

/** Sin cookie (nunca se ha mirado), cuenta como nuevo lo importante de las últimas 24 h. */
export const NOVEDADES_SIN_VISITA_S = 86_400;

/**
 * Una visita dura mientras la página siga abierta o se vuelva a ella antes de este rato:
 * hasta entonces, lo nuevo se sigue separando desde el mismo corte aunque la página se
 * refresque sola o se recargue.
 */
export const VISITA_S = 30 * 60;

/**
 * Lo que guarda la cookie, `corte.visto` (segundos Unix): el corte con el que la visita en
 * curso separa lo nuevo y hasta cuándo se ha mirado. La escribe /actividad al entrar y la
 * renueva mientras sigue abierta (componentes/marcar-actividad.tsx).
 */
export interface MarcaActividad {
  corte: number;
  visto: number;
}

/** Lee la cookie; `null` si no hay o no vale. Admite solo un número (lo visto). */
export function leerMarcaActividad(v: unknown): MarcaActividad | null {
  if (typeof v !== "string") return null;
  const m = /^(?:(\d{1,12})\.)?(\d{1,12})$/.exec(v);
  if (!m) return null;
  const visto = Number(m[2]);
  return { corte: m[1] !== undefined ? Math.min(Number(m[1]), visto) : visto, visto };
}

/** Lee de la cookie hasta cuándo se ha mirado la actividad (para la barra), o `null`. */
export function leerVisto(v: unknown): number | null {
  return leerMarcaActividad(v)?.visto ?? null;
}

/**
 * Corte con el que la página separa lo nuevo en esta visita. Si la visita sigue (lo visto
 * es de hace menos de `VISITA_S`), el mismo que tenía; si es una visita nueva, lo visto en
 * la anterior; la primera vez, las últimas 24 h (`primera`).
 */
export function corteDeLaVisita(marca: MarcaActividad | null, ahora_s: number): { corte: number; primera: boolean } {
  if (!marca) return { corte: ahora_s - NOVEDADES_SIN_VISITA_S, primera: true };
  return { corte: ahora_s - marca.visto <= VISITA_S ? marca.corte : marca.visto, primera: false };
}

/** El valor de la cookie: `corte.visto`. */
export function textoMarcaActividad(m: MarcaActividad): string {
  return `${Math.floor(m.corte)}.${Math.floor(m.visto)}`;
}

/** Desde cuándo cuenta algo como nuevo: la última visita o, sin ella, las últimas 24 h. */
export function corteNovedades(visto: number | null, ahora_s: number): number {
  return visto ?? ahora_s - NOVEDADES_SIN_VISITA_S;
}

/**
 * Lo importante nuevo desde la última visita, para la barra lateral: cuántas entradas y la
 * fecha de la más reciente (con ella la barra sabe si ya lo ha visto).
 */
export function novedadesActividad(visto: number | null, ahora_s: number, db: DatabaseSync = dbCompartida()): { n: number; ultima: number | null } {
  return contarActividad({ importante: true, desde: corteNovedades(visto, ahora_s) + 1 }, db);
}

// ----------------------------------------------------------------------- agrupar por día

export interface DiaActividad {
  /** `2026-12-06`, en la zona de la web. */
  dia: string;
  /** «Hoy», «Ayer» o «sábado, 5 de diciembre». */
  titulo: string;
  entradas: EntradaActividad[];
}

const dos = (n: number) => String(n).padStart(2, "0");

/** El día de un instante en la zona de la web: `2026-12-06`. */
export function diaDe(t_s: number, zona: string): string {
  const p = partesLocales(t_s, zona);
  return `${p.anio}-${dos(p.mes)}-${dos(p.dia)}`;
}

/** Título de un día: «Hoy», «Ayer» o la fecha (con el año si no es el de ahora). */
export function tituloDia(dia: string, ahora_s: number, zona: string): string {
  const [anio, mes, d] = dia.split("-").map(Number);
  const hoy = partesLocales(ahora_s, zona);
  const mediodia = instanteLocal(anio, mes, d, 12, zona);
  const hoyMediodia = instanteLocal(hoy.anio, hoy.mes, hoy.dia, 12, zona);
  const diferencia = Math.round((hoyMediodia - mediodia) / 86_400);
  if (diferencia === 0) return "Hoy";
  if (diferencia === 1) return "Ayer";
  return formatearFecha(mediodia, anio !== hoy.anio ? "diaLargoAnio" : "diaLargo", zona);
}

/** Agrupa las entradas (ya ordenadas) por día de la zona, conservando el orden. */
export function agruparPorDia(entradas: readonly EntradaActividad[], ahora_s: number, zona: string): DiaActividad[] {
  const dias: DiaActividad[] = [];
  for (const e of entradas) {
    const dia = diaDe(e.ts, zona);
    let grupo = dias[dias.length - 1];
    if (!grupo || grupo.dia !== dia) {
      grupo = { dia, titulo: tituloDia(dia, ahora_s, zona), entradas: [] };
      dias.push(grupo);
    }
    grupo.entradas.push(e);
  }
  return dias;
}

/**
 * Separa lo nuevo desde la última visita del resto, cada parte agrupada por día. Como las
 * entradas van de la más reciente a la más antigua, lo nuevo es siempre el principio.
 */
export function separarNovedades(
  entradas: readonly EntradaActividad[],
  visto: number | null,
  ahora_s: number,
  zona: string,
): { nuevas: DiaActividad[]; anteriores: DiaActividad[]; cuantasNuevas: number } {
  const corte = corteNovedades(visto, ahora_s);
  const nuevas = entradas.filter((e) => e.ts > corte);
  const anteriores = entradas.filter((e) => e.ts <= corte);
  return { nuevas: agruparPorDia(nuevas, ahora_s, zona), anteriores: agruparPorDia(anteriores, ahora_s, zona), cuantasNuevas: nuevas.length };
}

// ----------------------------------------------------------------------- resumen de 24 h

export interface ResumenActividad {
  alertas: number;
  desconexiones: number;
  fases: { cultivo: { id: number; nombre: string }; texto: string }[];
  cosechas: ({ cultivo: { id: number; nombre: string } } & MedidaCosecha)[];
}

/** Lo de las últimas 24 h (hasta `ahora_s`): alertas, desconexiones, fases y cosechas. */
export function resumenActividad(ahora_s: number, db: DatabaseSync = dbCompartida()): ResumenActividad {
  const desde = ahora_s - 86_400;
  const fila = (tipo: "fase" | "cosecha") =>
    db
      .prepare(
        `SELECT a.texto, a.peso_g, a.cantidad, a.unidad, c.id, c.nombre FROM anotaciones a JOIN cultivos c ON c.id = a.cultivo_id
          WHERE a.tipo = ? AND a.borrada_en IS NULL AND a.ts > ? AND a.ts <= ? ORDER BY a.ts DESC, a.id DESC LIMIT 50`,
      )
      .all(tipo, desde, ahora_s) as unknown as (MedidaCosecha & { texto: string; id: number; nombre: string })[];
  return {
    alertas: contarActividad({ tipos: ["alerta"], desde: desde + 1, hasta: ahora_s }, db).n,
    desconexiones: contarActividad({ tipos: ["desconexion"], desde: desde + 1, hasta: ahora_s }, db).n,
    fases: fila("fase").map((f) => ({ cultivo: { id: f.id, nombre: f.nombre }, texto: f.texto })),
    cosechas: fila("cosecha").map((f) => ({ cultivo: { id: f.id, nombre: f.nombre }, peso_g: f.peso_g, cantidad: f.cantidad, unidad: f.unidad })),
  };
}

/** El resumen en una frase: «2 alertas, 1 desconexión, 1 cambio de fase y 2 cosechas (1,2 kg)». */
export function textoResumenActividad(r: ResumenActividad): string {
  const n = (k: number, uno: string, varios: string) => `${k} ${k === 1 ? uno : varios}`;
  const pesado = r.cosechas.reduce((s, c) => s + (c.peso_g ?? 0), 0);
  const contado = sumarUnidades(r.cosechas);
  const partes = [
    n(r.alertas, "alerta", "alertas"),
    n(r.desconexiones, "desconexión", "desconexiones"),
    n(r.fases.length, "cambio de fase", "cambios de fase"),
    `${n(r.cosechas.length, "cosecha", "cosechas")}${pesado > 0 || contado.length > 0 ? ` (${textoTotales(pesado, contado, gramosTexto)})` : ""}`,
  ];
  return `${partes.slice(0, -1).join(", ")} y ${partes[partes.length - 1]}`;
}

// ----------------------------------------------------------------------- filtros de la URL

/** Lee el filtro de los parámetros de la URL de /actividad. Lo que no vale se ignora. */
export function leerFiltroActividad(
  p: Record<string, string | string[] | undefined>,
  zona: string,
  /** Las zonas que hay: sin ellas, `?zona=` se ignora. */
  zonas: readonly Zona[] = [],
): FiltroActividad {
  const uno = (k: string) => {
    const v = p[k];
    return Array.isArray(v) ? v[0] : v;
  };
  const varios = (k: string) => {
    const v = p[k];
    return v === undefined ? [] : Array.isArray(v) ? v : [v];
  };
  const id = (k: string) => {
    const v = uno(k);
    return v && /^\d{1,9}$/.test(v) && Number(v) > 0 ? Number(v) : undefined;
  };
  const fecha = (k: string, finDelDia: boolean) => {
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(uno(k) ?? "");
    if (!m) return undefined;
    const [anio, mes, dia] = [Number(m[1]), Number(m[2]), Number(m[3])];
    if (mes < 1 || mes > 12 || dia < 1 || dia > 31) return undefined;
    return finDelDia ? instanteLocal(anio, mes, dia + 1, 0, zona) - 1 : instanteLocal(anio, mes, dia, 0, zona);
  };
  const tipos = varios("tipo").filter(esTipoActividad);
  const texto = (uno("q") ?? "").trim().slice(0, 200);
  const f: FiltroActividad = {};
  if (tipos.length > 0) f.tipos = tipos;
  if (uno("importante") === "1") f.importante = true;
  const estacion = id("caja");
  if (estacion !== undefined) f.estacion = estacion;
  const deZona = valorFiltroZona(leerFiltroZona(p.zona, zonas));
  if (deZona !== null) f.zona = Number(deZona);
  const cultivo = id("cultivo");
  if (cultivo !== undefined) f.cultivo = cultivo;
  const desde = fecha("desde", false);
  if (desde !== undefined) f.desde = desde;
  const hasta = fecha("hasta", true);
  if (hasta !== undefined) f.hasta = hasta;
  if (texto) f.texto = texto;
  return f;
}

/** ¿El filtro pide algo (para ofrecer «Quitar los filtros»)? */
export function hayFiltro(f: FiltroActividad): boolean {
  return Object.keys(f).length > 0;
}
