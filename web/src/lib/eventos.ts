// Registro de eventos de cada estación: lo que ha pasado y cuándo. El recolector anota
// las transiciones que ve al sondear (no el estado de cada sondeo) y las acciones de la
// web anotan lo que hace la persona (cambio de consignas, alta). Se borran con la estación.

import type { DatabaseSync } from "node:sqlite";
import { VALORES_PUNTO_AGUA, nombreSondaAgua, type PeticionCalibracionAgua } from "./api-estacion/agua";
import type { CalibracionSuelo, IdSondaSuelo } from "./api-estacion/suelo";
import { nombreSalida, nombreSondaSuelo, type Ajustes, type CalibracionCo2, type Consignas, type IdActuador, type LuzAMano, type ModoManual } from "./api-estacion/tipos";
import { cambiosDeAjustes, describirCambiosAjustes } from "./ajustes-formulario";
import { LAZOS, regula } from "./api-estacion/consignas";
import { CAMPOS, CONMUTADORES, etiquetaDe, formatearValor, textoSinValor, valorConUnidad } from "./consignas-formulario";
import { db as dbCompartida } from "./db";
import { duracion } from "./duracion";
import { avisarCambio } from "./en-vivo-servidor";

export type GravedadEvento = "info" | "aviso" | "grave";

/** Tipos que anota la web. Es texto libre en la tabla: uno nuevo no necesita migración. */
export type TipoEvento =
  | "alta"
  | "desconexion"
  | "reconexion"
  | "otra_estacion"
  | "otra_estacion_fin"
  | "reinicio"
  | "firmware"
  | "fallo_sensor_inicio"
  | "fallo_sensor_fin"
  | "tiempo_maximo"
  | "consignas"
  | "ajustes"
  | "calibracion_co2"
  | "calibracion_suelo"
  | "calibracion_agua"
  | "pausa"
  | "pausa_fin"
  | "prueba_salida"
  | "fuera_de_servicio"
  | "en_servicio"
  | "nombre"
  | "historial_recuperado"
  | "resumen_corte"
  | "funciones"
  | "rellenado_rearme"
  | "riego_desbloqueo"
  | "co2_desbloqueo"
  | "manual"
  | "foto_sin_luz"
  | (string & {});

export interface NuevoEvento {
  tipo: TipoEvento;
  gravedad: GravedadEvento;
  mensaje: string;
  datos?: Record<string, unknown> | null;
}

export interface Evento {
  id: number;
  estacion_id: number;
  /** Segundos Unix. */
  ts: number;
  tipo: TipoEvento;
  gravedad: GravedadEvento;
  mensaje: string;
  datos: Record<string, unknown> | null;
}

export const EVENTOS_POR_PAGINA = 50;

/**
 * Apunta un evento. Si la estación ya no existe (se ha quitado mientras se le
 * preguntaba), no apunta nada y devuelve `null`.
 */
export function anotarEvento(
  estacionId: number,
  evento: NuevoEvento,
  ts_s: number = Math.floor(Date.now() / 1000),
  db: DatabaseSync = dbCompartida(),
): number | null {
  const r = db
    .prepare(
      `INSERT INTO eventos (estacion_id, ts, tipo, gravedad, mensaje, datos)
       SELECT id, ?, ?, ?, ?, ? FROM estaciones WHERE id = ?`,
    )
    .run(
      Math.floor(ts_s),
      evento.tipo,
      evento.gravedad,
      evento.mensaje,
      evento.datos ? JSON.stringify(evento.datos) : null,
      estacionId,
    );
  if (Number(r.changes) === 0) return null;
  avisarCambio({ tipo: "evento", estacion: estacionId });
  return Number(r.lastInsertRowid);
}

function leerDatos(json: string | null): Record<string, unknown> | null {
  if (json === null) return null;
  try {
    const v: unknown = JSON.parse(json);
    return v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

export interface PaginaEventos {
  eventos: Evento[];
  /** Los que pasan el filtro (todos, si no hay filtro). */
  total: number;
  /** Los que tiene la estación, sin filtrar. */
  sinFiltrar: number;
  /** Página pedida, desde 1, ajustada al rango que existe. */
  pagina: number;
  paginas: number;
  porPagina: number;
}

export interface OpcionesEventos {
  pagina?: number;
  porPagina?: number;
  /** Por qué se ordena: la fecha (por defecto) o la gravedad (a igual gravedad, el más nuevo antes). */
  orden?: "fecha" | "gravedad";
  /** `desc` (por defecto): del más nuevo al más viejo, o del más grave al más leve. */
  sentido?: "asc" | "desc";
  /** Solo los de esa gravedad. */
  gravedad?: GravedadEvento;
  /** Solo los que llevan todas estas palabras en el mensaje (sin distinguir mayúsculas). */
  texto?: string;
}

const PESO_GRAVEDAD = "CASE gravedad WHEN 'grave' THEN 3 WHEN 'aviso' THEN 2 ELSE 1 END";

/**
 * Eventos de una estación por páginas (desde 1), del más nuevo al más viejo si no se pide
 * otro orden. El orden, el filtro y la página los resuelve la consulta: el registro puede
 * tener miles de filas.
 */
export function listarEventos(
  estacionId: number,
  opciones: OpcionesEventos = {},
  db: DatabaseSync = dbCompartida(),
): PaginaEventos {
  const porPagina = Math.max(1, Math.floor(opciones.porPagina ?? EVENTOS_POR_PAGINA));
  const condiciones = ["estacion_id = ?"];
  const valores: (string | number)[] = [estacionId];
  if (opciones.gravedad) {
    condiciones.push("gravedad = ?");
    valores.push(opciones.gravedad);
  }
  for (const palabra of (opciones.texto ?? "").split(/\s+/).filter(Boolean)) {
    condiciones.push("mensaje LIKE ? ESCAPE '\\'");
    valores.push(`%${palabra.replace(/[\\%_]/g, "\\$&")}%`);
  }
  const donde = condiciones.join(" AND ");
  const contar = (sql: string, ...v: (string | number)[]) => Number((db.prepare(sql).get(...v) as { n: number }).n);
  const sinFiltrar = contar("SELECT COUNT(*) AS n FROM eventos WHERE estacion_id = ?", estacionId);
  const total = condiciones.length > 1 ? contar(`SELECT COUNT(*) AS n FROM eventos WHERE ${donde}`, ...valores) : sinFiltrar;
  const paginas = Math.max(1, Math.ceil(total / porPagina));
  const pedida = Math.floor(opciones.pagina ?? 1);
  const pagina = Number.isFinite(pedida) ? Math.min(Math.max(1, pedida), paginas) : 1;
  const sentido = opciones.sentido === "asc" ? "ASC" : "DESC";
  const orden =
    opciones.orden === "gravedad" ? `${PESO_GRAVEDAD} ${sentido}, ts DESC, id DESC` : `ts ${sentido}, id ${sentido}`;
  const filas = db
    .prepare(
      `SELECT id, estacion_id, ts, tipo, gravedad, mensaje, datos FROM eventos
        WHERE ${donde} ORDER BY ${orden} LIMIT ? OFFSET ?`,
    )
    .all(...valores, porPagina, (pagina - 1) * porPagina) as (Omit<Evento, "datos"> & { datos: string | null })[];
  return {
    eventos: filas.map((f) => ({ ...f, datos: leerDatos(f.datos) })),
    total,
    sinFiltrar,
    pagina,
    paginas,
    porPagina,
  };
}

/** Campos de consignas que cambian entre `anteriores` y `nuevas`, por ruta (`humedad.objetivo_pct`). */
export function cambiosDeConsignas(
  anteriores: Consignas,
  nuevas: Consignas,
): { anterior: Record<string, number | boolean | null>; nuevo: Record<string, number | boolean | null> } {
  const anterior: Record<string, number | boolean | null> = {};
  const nuevo: Record<string, number | boolean | null> = {};
  // Un lazo que se apaga o se vuelve a regular (firmware con la capacidad `lazos_apagables`).
  for (const lazo of LAZOS) {
    if (regula(anteriores, lazo) === regula(nuevas, lazo)) continue;
    anterior[`${lazo}.regular`] = regula(anteriores, lazo);
    nuevo[`${lazo}.regular`] = regula(nuevas, lazo);
  }
  for (const c of CAMPOS) {
    // Un máximo que no hay es `null`, o falta en un firmware que no los conoce.
    const a = (anteriores[c.grupo] as unknown as Record<string, number | null>)[c.campo] ?? null;
    const b = (nuevas[c.grupo] as unknown as Record<string, number | null>)[c.campo] ?? null;
    if (a !== b) {
      anterior[c.ruta] = a;
      nuevo[c.ruta] = b;
    }
  }
  return { anterior, nuevo };
}

/**
 * Apunta un cambio de consignas hecho desde la web con los valores anterior y nuevo de
 * cada campo que ha cambiado. Si no cambia ninguno, no apunta nada.
 */
export function anotarCambioConsignas(
  estacionId: number,
  anteriores: Consignas,
  nuevas: Consignas,
  ts_s?: number,
  db?: DatabaseSync,
): number | null {
  const { anterior, nuevo } = cambiosDeConsignas(anteriores, nuevas);
  const rutas = Object.keys(nuevo);
  if (rutas.length === 0) return null;
  const partes = rutas.map((ruta) => {
    const lazo = LAZOS.find((l) => ruta === `${l}.regular`);
    if (lazo) return `${etiquetaDe(lazo)}: ${CONMUTADORES[lazo][nuevo[ruta] ? "encendido" : "apagado"]}`;
    const c = CAMPOS.find((x) => x.ruta === ruta)!;
    const antes = anterior[ruta] === null ? textoSinValor(ruta) : formatearValor(anterior[ruta] as number);
    return `${c.etiqueta} ${antes} → ${valorConUnidad(nuevo[ruta] as number | null, c.unidad, ruta)}`;
  });
  return anotarEvento(
    estacionId,
    {
      tipo: "consignas",
      gravedad: "info",
      mensaje: `Consignas cambiadas desde la web: ${partes.join(", ")}`,
      datos: { anterior, nuevo },
    },
    ts_s,
    db,
  );
}

/**
 * Apunta un cambio de los ajustes de la instalación hecho desde la web, con los valores
 * anterior y nuevo de cada campo que ha cambiado. Si no cambia ninguno, no apunta nada.
 */
export function anotarCambioAjustes(
  estacionId: number,
  anteriores: Ajustes,
  nuevos: Ajustes,
  ts_s?: number,
  db?: DatabaseSync,
): number | null {
  const { anterior, nuevo } = cambiosDeAjustes(anteriores, nuevos);
  if (Object.keys(nuevo).length === 0) return null;
  return anotarEvento(
    estacionId,
    {
      tipo: "ajustes",
      gravedad: "info",
      mensaje: `Ajustes de la instalación cambiados desde la web: ${describirCambiosAjustes(anteriores, nuevos).join(", ")}`,
      datos: { anterior, nuevo },
    },
    ts_s,
    db,
  );
}

/**
 * Apunta una recalibración del CO₂ pedida desde la web: hecha (con su corrección) o
 * con resultado incierto (la estación no contestó bien y no se sabe si se aplicó).
 */
export function anotarCalibracionCo2(
  estacionId: number,
  resultado: { hecha: CalibracionCo2 } | { referencia_ppm: number; incierta: string },
  ts_s?: number,
  db?: DatabaseSync,
): number | null {
  const ppm = (v: number) => `${v > 0 ? "+" : ""}${v.toLocaleString("es-ES")} ppm`;
  const evento: NuevoEvento =
    "hecha" in resultado
      ? {
          tipo: "calibracion_co2",
          gravedad: "info",
          mensaje:
            `Sensor de CO₂ recalibrado desde la web con una referencia de ${resultado.hecha.referencia_ppm} ppm: ` +
            `corrección de ${ppm(resultado.hecha.correccion_ppm)}`,
          datos: { ...resultado.hecha },
        }
      : {
          tipo: "calibracion_co2",
          gravedad: "aviso",
          mensaje:
            `Recalibración del CO₂ pedida desde la web con ${resultado.referencia_ppm} ppm sin respuesta clara ` +
            `de la estación: no se sabe si se ha aplicado`,
          datos: { referencia_ppm: resultado.referencia_ppm, codigo: resultado.incierta },
        };
  return anotarEvento(estacionId, evento, ts_s, db);
}

/** Apunta la calibración de una sonda de humedad del suelo hecha desde la web, con sus dos puntos. */
export function anotarCalibracionSuelo(estacionId: number, sonda: IdSondaSuelo, puntos: CalibracionSuelo, ts_s?: number, db?: DatabaseSync): number | null {
  return anotarEvento(
    estacionId,
    {
      tipo: "calibracion_suelo",
      gravedad: "info",
      mensaje: `${nombreSondaSuelo(sonda)} calibrada desde la web: ${puntos.seco_mv} mV al aire y ${puntos.mojado_mv} mV en agua`,
      datos: { sonda, ...puntos },
    },
    ts_s,
    db,
  );
}

/** El punto de una calibración, dicho: «en pH 7», «en seco», «con un patrón de 1.413 µS/cm». */
export function textoPuntoAgua({ punto, valor }: PeticionCalibracionAgua): string {
  const v = (valor ?? VALORES_PUNTO_AGUA[punto]?.fabrica ?? 0).toLocaleString("es-ES", { maximumFractionDigits: 2 });
  if (punto === "seco") return "en seco";
  return punto === "patron" ? `con un patrón de ${v} µS/cm` : `en pH ${v}`;
}

/** Apunta un punto de calibración de una sonda del agua puesto desde la web. */
export function anotarCalibracionAgua(estacionId: number, peticion: PeticionCalibracionAgua, ts_s?: number, db?: DatabaseSync): number | null {
  return anotarEvento(
    estacionId,
    {
      tipo: "calibracion_agua",
      gravedad: "info",
      mensaje: `${nombreSondaAgua(peticion.sonda)} calibrada desde la web ${textoPuntoAgua(peticion)}`,
      datos: { ...peticion },
    },
    ts_s,
    db,
  );
}

/** «10 min», «1 min 30 s» o «45 s», para los eventos de la pausa. */
function minutosYSegundos(segundos: number): string {
  const s = Math.max(0, Math.round(segundos));
  const min = Math.floor(s / 60);
  if (min === 0) return `${s} s`;
  return s % 60 === 0 ? `${min} min` : `${min} min ${s % 60} s`;
}

/**
 * Apunta que la caja queda en pausa de mantenimiento (`POST /api/pausa`): pedida desde la
 * web, con lo que se pidió, o vista por el recolector (`origen: "estacion"`) cuando alguien
 * la empezó por otro lado. `restante_s` es lo que le queda según la estación.
 */
export function anotarPausa(
  estacionId: number,
  pausa: { origen: "web"; duracion_s: number; restante_s: number } | { origen: "estacion"; restante_s: number },
  ts_s?: number,
  db?: DatabaseSync,
): number | null {
  const queda = minutosYSegundos(pausa.restante_s);
  const mensaje =
    pausa.origen === "estacion"
      ? `Caja en pausa de mantenimiento (no pedida desde la web): atomizadores, ventilador y calentador apagados; quedan ${queda}`
      : pausa.restante_s > pausa.duracion_s
        ? `Pausa de ${minutosYSegundos(pausa.duracion_s)} pedida desde la web: la caja ya estaba en una más larga y le quedan ${queda}`
        : `Caja pausada desde la web durante ${minutosYSegundos(pausa.duracion_s)}: atomizadores, ventilador y calentador apagados`;
  return anotarEvento(estacionId, { tipo: "pausa", gravedad: "info", mensaje, datos: { ...pausa } }, ts_s, db);
}

/**
 * Apunta el final de la pausa de mantenimiento: reanudada desde la web (`DELETE
 * /api/pausa`) o vista por el recolector, cuando se acaba sola o por un reinicio.
 */
export function anotarFinPausa(
  estacionId: number,
  origen: "web" | "estacion",
  ts_s?: number,
  db?: DatabaseSync,
  /** La pausa se acabó porque la caja pasó a fuera de servicio: no vuelve a regular. */
  fueraDeServicio = false,
): number | null {
  return anotarEvento(
    estacionId,
    {
      tipo: "pausa_fin",
      gravedad: "info",
      mensaje:
        origen === "web"
          ? "Caja reanudada desde la web: vuelve a regular"
          : fueraDeServicio
            ? "Fin de la pausa de mantenimiento: la caja queda fuera de servicio"
            : "Fin de la pausa de mantenimiento: la caja vuelve a regular",
      datos: { origen },
    },
    ts_s,
    db,
  );
}

/**
 * El último evento de pausa (`pausa` o `pausa_fin`) de una estación, o `null`. Con él el
 * recolector no repite lo que ya anotó la acción del panel.
 */
export function ultimoEventoDePausa(
  estacionId: number,
  db: DatabaseSync = dbCompartida(),
): { tipo: "pausa" | "pausa_fin"; ts: number } | null {
  const fila = db
    .prepare(
      `SELECT tipo, ts FROM eventos WHERE estacion_id = ? AND tipo IN ('pausa', 'pausa_fin')
        ORDER BY ts DESC, id DESC LIMIT 1`,
    )
    .get(estacionId) as { tipo: "pausa" | "pausa_fin"; ts: number } | undefined;
  return fila ?? null;
}

/**
 * Apunta una prueba de salida pedida desde el panel (`POST /api/prueba`) y aceptada por la
 * estación: qué actuador, cuántos segundos encendido y cuántas veces.
 */
export function anotarPruebaSalida(
  estacionId: number,
  prueba: { actuador: string; duracion_s: number; repeticiones: number },
  ts_s?: number,
  db?: DatabaseSync,
): number | null {
  const nombre = nombreSalida(prueba.actuador);
  const mensaje =
    prueba.repeticiones > 1
      ? `Prueba de salida desde la web: ${nombre} encendido ${prueba.repeticiones} veces, ${prueba.duracion_s} s cada una`
      : `Prueba de salida desde la web: ${nombre} encendido ${prueba.duracion_s} s`;
  return anotarEvento(
    estacionId,
    { tipo: "prueba_salida", gravedad: "info", mensaje, datos: { origen: "web", ...prueba } },
    ts_s,
    db,
  );
}

/**
 * Apunta que la caja queda fuera de servicio o vuelve a estar en servicio (`PUT
 * /api/servicio`): pedido desde la web o visto por el recolector (`origen: "estacion"`)
 * cuando alguien lo cambió por otro lado (el portal de la placa, otra web).
 */
export function anotarServicio(
  estacionId: number,
  fuera: boolean,
  origen: "web" | "estacion",
  ts_s?: number,
  db?: DatabaseSync,
): number | null {
  const como = origen === "web" ? "desde la web" : "(no pedido desde la web)";
  return anotarEvento(
    estacionId,
    {
      tipo: fuera ? "fuera_de_servicio" : "en_servicio",
      gravedad: "info",
      mensaje: fuera
        ? `Caja fuera de servicio ${como}: no regula nada hasta que se reactive; los sensores siguen midiendo`
        : `Caja en servicio otra vez ${como}: vuelve a regular con sus consignas`,
      datos: { origen },
    },
    ts_s,
    db,
  );
}

/** Apunta que la estación se ha renombrado desde la web (`PUT /api/nombre`). */
export function anotarNombre(
  estacionId: number,
  anterior: string,
  nuevo: string,
  ts_s?: number,
  db?: DatabaseSync,
): number | null {
  return anotarEvento(
    estacionId,
    {
      tipo: "nombre",
      gravedad: "info",
      mensaje: `Renombrada desde la web: «${anterior}» pasa a llamarse «${nuevo}» (setops-${nuevo}.local)`,
      datos: { anterior, nuevo },
    },
    ts_s,
    db,
  );
}

/**
 * El último evento de servicio (`fuera_de_servicio` o `en_servicio`) de una estación, o
 * `null`. Con él el recolector no repite lo que ya anotó la acción del panel.
 */
export function ultimoEventoDeServicio(
  estacionId: number,
  db: DatabaseSync = dbCompartida(),
): { tipo: "fuera_de_servicio" | "en_servicio"; ts: number } | null {
  const fila = db
    .prepare(
      `SELECT tipo, ts FROM eventos WHERE estacion_id = ? AND tipo IN ('fuera_de_servicio', 'en_servicio')
        ORDER BY ts DESC, id DESC LIMIT 1`,
    )
    .get(estacionId) as { tipo: "fuera_de_servicio" | "en_servicio"; ts: number } | undefined;
  return fila ?? null;
}

/**
 * Apunta que una de las cuatro salidas de siempre cambia de modo manual (`PUT /api/manual`):
 * pedido desde la web o visto por el recolector (`origen: "estacion"`) cuando cambia sin pasar
 * por ella; lo normal, que un reinicio de la placa lo devuelva todo a `auto`. Encender a mano
 * es un aviso: no se apaga solo por tiempo.
 */
export function anotarManual(
  estacionId: number,
  actuador: IdActuador,
  modo: ModoManual,
  origen: "web" | "estacion",
  ts_s?: number,
  db?: DatabaseSync,
): number | null {
  const nombre = nombreSalida(actuador);
  const como = origen === "web" ? "desde la web" : "(no pedido desde la web)";
  const mensaje =
    modo === "encendido"
      ? `${nombre} encendido a mano ${como}: no se apaga solo por tiempo hasta volver a automático`
      : modo === "apagado"
        ? `${nombre} apagado a mano ${como}: no regula hasta volver a automático`
        : origen === "web"
          ? `${nombre} vuelve a automático desde la web: regula con sus consignas`
          : `${nombre} vuelve a automático (no pedido desde la web; un reinicio de la placa lo vuelve todo a automático)`;
  return anotarEvento(
    estacionId,
    { tipo: "manual", gravedad: modo === "encendido" ? "aviso" : "info", mensaje, datos: { origen, actuador, modo } },
    ts_s,
    db,
  );
}

/** Apunta que alguien enciende o apaga una luz a mano desde la web, o la devuelve a su horario. */
export function anotarLuzAMano(
  estacionId: number,
  id: string,
  luz: LuzAMano,
  ts_s?: number,
  db?: DatabaseSync,
): number | null {
  const nombre = nombreSalida(id);
  const brillo = luz.modo === "encendido" && luz.brillo_pct !== null && luz.brillo_pct < 100 ? ` al ${luz.brillo_pct} %` : "";
  const mensaje =
    luz.modo === "auto"
      ? `${nombre} vuelve a su horario desde la web`
      : `${nombre} ${luz.modo === "encendido" ? "encendida" : "apagada"} a mano desde la web${brillo}, durante ${duracion(luz.restante_s)}`;
  return anotarEvento(
    estacionId,
    { tipo: "manual", gravedad: "info", mensaje, datos: { origen: "web", actuador: id, modo: luz.modo, duracion_s: luz.restante_s, brillo_pct: luz.brillo_pct } },
    ts_s,
    db,
  );
}

/** El modo del último evento `manual` de esa salida, o `null` si no hay ninguno. */
export function ultimoModoManual(estacionId: number, actuador: IdActuador, db: DatabaseSync = dbCompartida()): ModoManual | null {
  const fila = db
    .prepare(
      `SELECT json_extract(datos, '$.modo') AS modo FROM eventos
        WHERE estacion_id = ? AND tipo = 'manual' AND json_extract(datos, '$.actuador') = ?
        ORDER BY ts DESC, id DESC LIMIT 1`,
    )
    .get(estacionId, actuador) as { modo: unknown } | undefined;
  const modo = fila?.modo;
  return modo === "auto" || modo === "encendido" || modo === "apagado" ? modo : null;
}
