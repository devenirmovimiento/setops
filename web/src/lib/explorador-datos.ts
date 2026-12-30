// Explorador de gráficas (/graficas): lo que se lee de la base. A partir del estado de la
// dirección (src/lib/explorador.ts) resuelve qué cajas se ven y en qué tramo, elige la
// resolución, lee el histórico de cada caja y junta las marcas del periodo (diario de los
// cultivos, traslados y alertas). Lo usan la página y la exportación a CSV, así que las dos
// dan siempre lo mismo.

import type { DatabaseSync } from "node:sqlite";
import { alertasPendientes } from "./alertas";
import { textoMedida, type MedidaCosecha } from "./cosecha";
import { buscarCultivo, type Cultivo } from "./cultivos";
import { db as dbCompartida } from "./db";
import { listarEstaciones } from "./estaciones";
import { tramosCultivo } from "./estadisticas";
import {
  DIAS_MAXIMOS,
  PUNTOS_REJILLA,
  acotarMarcas,
  ajustarZoom,
  cajasDePartida,
  leerEstado,
  magnitudDe,
  maximoCajas,
  resolucionBanda,
  resolucionPara,
  salidaDeSerie,
  seriesConDato,
  type EstadoExplorador,
  type IdSerie,
  type MarcaExplorador,
  type OrigenCajas,
  type Parametros,
  type RangoExplorador,
  type Resolucion,
  type Ventana,
} from "./explorador";
import { celda, isoConZona, nombreParaArchivo, rangoExportacion } from "./exportar";
import { RANGOS_HISTORICO, leerHistoricoEntre, rangoRecortado, salidasGuardadas, type PuntoHistorico } from "./historico";
import { anadirDli } from "./dli-datos";
import { anadirMicelio } from "./micelio-datos";
import { partirTextoFase } from "./nombre-fase";
import { zonaHoraria } from "./zona-horaria";

/** Lo que se ve de una caja: sus puntos en el tramo, y en qué ratos cuenta. */
export interface SerieEstacion {
  estacion: { id: number; nombre: string };
  /**
   * Posición de la caja entre las elegidas: decide su trazo, su marcador y su color, que
   * son los mismos en todas las gráficas de la página.
   */
  indice: number;
  /** Ratos del tramo en que la caja cuenta: entero, o las estancias del cultivo en ella. */
  tramos: Ventana[];
  puntos: PuntoHistorico[];
}

export interface DatosExplorador {
  /** El estado ya resuelto: con las cajas que de verdad se ven y el rango que toca. */
  estado: EstadoExplorador & { rango: RangoExplorador };
  /** Cajas dadas de alta, para el formulario. */
  estaciones: { id: number; nombre: string; zona_id: number | null }[];
  /** Si las cajas que se ven se pidieron o, si no, con qué criterio se han puesto. */
  origen: OrigenCajas;
  /** Salidas añadidas con dato de las cajas que se ven: las que se pueden elegir como serie. */
  salidas: string[];
  cultivo: Cultivo | null;
  /** El rango elegido entero, y lo que se ve de él (lo mismo si no se ha acercado). */
  rango: Ventana;
  visible: Ventana;
  resolucion: Resolucion;
  /**
   * Los puntos traen el mínimo y el máximo de cada cubo (la vista de banda, la de por
   * defecto): la gráfica dibuja la media con su banda. Sin ellos (`detalle`), solo líneas.
   */
  extremos: boolean;
  /** La retención ya borró lecturas por minuto del tramo: se leen los resúmenes por hora. */
  recortado: boolean;
  series: SerieEstacion[];
  marcas: MarcaExplorador[];
  /** Marcas del periodo que no se dibujan porque hay demasiadas. */
  marcasOmitidas: number;
  /** Lo que se pidió y no se pudo atender (una fecha que no vale, un cultivo que ya no existe). */
  avisos: string[];
}

export interface OpcionesExplorador {
  db?: DatabaseSync;
  zona?: string;
  ahora_s?: number;
  /** Las últimas cajas elegidas en este navegador: con muchas, de donde se parte sin pedir ninguna. */
  ultimas?: readonly number[];
}

const DIA_S = 86_400;

/** El rango entero que pide el estado. Lo que no vale se avisa y cae en las últimas 24 h. */
function resolverRango(
  estado: EstadoExplorador,
  cultivo: Cultivo | null,
  ahora_s: number,
  zona: string,
  avisos: string[],
): { rango: RangoExplorador; ventana: Ventana } {
  // Un día solo es una fila de un mapa de calor y poco para una distribución: esas dos
  // vistas (src/lib/patrones.ts) empiezan en 30 días.
  const pedido: RangoExplorador = estado.rango ?? (cultivo ? "cultivo" : estado.tipo === "lineas" || estado.tipo === "cajas" ? "24h" : "30d");
  if (pedido === "cultivo" && cultivo) {
    // De su inicio a su cierre (o a ahora). Como poco, una hora, para que haya algo que dibujar.
    const hasta_s = Math.max(cultivo.fin ?? ahora_s, cultivo.inicio + 3_600);
    return { rango: "cultivo", ventana: { desde_s: cultivo.inicio, hasta_s } };
  }
  if (pedido === "libre") {
    try {
      const r = rangoExportacion(estado.desde, estado.hasta, zona, ahora_s);
      let desde_s = r.desde_s;
      if (r.hasta_s - desde_s > DIAS_MAXIMOS * DIA_S) {
        desde_s = r.hasta_s - DIAS_MAXIMOS * DIA_S;
        avisos.push(`El rango libre abarca como mucho ${DIAS_MAXIMOS} días: se enseñan los últimos del que has pedido.`);
      }
      return { rango: "libre", ventana: { desde_s, hasta_s: r.hasta_s } };
    } catch (e) {
      avisos.push(`${(e as Error).message} Se enseñan las últimas 24 horas.`);
    }
  }
  const rapido = pedido === "libre" || pedido === "cultivo" ? "24h" : pedido;
  return { rango: rapido, ventana: { desde_s: ahora_s - RANGOS_HISTORICO[rapido].segundos, hasta_s: ahora_s } };
}

/** Texto de una anotación del diario como marca. */
function textoAnotacion(f: MedidaCosecha & { tipo: string; texto: string; cultivo: string }, conCultivo: boolean): string {
  const de = conCultivo ? ` de «${f.cultivo}»` : "";
  if (f.tipo === "fase") return `Fase${de}: ${partirTextoFase(f.texto).nombre}`;
  if (f.tipo === "cosecha") {
    const medida = textoMedida(f);
    return `Cosecha${de}${medida ? `: ${medida}` : ""}${f.texto ? ` (${f.texto})` : ""}`;
  }
  return `${f.tipo === "incidencia" ? "Incidencia" : "Nota"}${de}: ${f.texto}`;
}

/** Recorta un texto largo (una nota del diario) para la marca. */
function corto(texto: string, maximo = 160): string {
  const limpio = texto.replace(/\s+/g, " ").trim();
  return limpio.length > maximo ? `${limpio.slice(0, maximo - 1).trimEnd()}…` : limpio;
}

/**
 * Las marcas de las cajas en sus tramos: las anotaciones del diario de los cultivos que
 * estaban en cada caja en ese momento (las de la papelera no cuentan, y las medidas tampoco: van
 * en su propia gráfica), los traslados que
 * salen de ella o llegan a ella y las alertas que saltaron. Con `cultivoId`, solo lo de ese
 * cultivo (las alertas, las de la caja mientras estuvo en ella). Sin acotar ni ordenar.
 */
export function marcasExplorador(
  series: Pick<SerieEstacion, "estacion" | "tramos">[],
  cultivoId: number | null,
  db: DatabaseSync = dbCompartida(),
): MarcaExplorador[] {
  const marcas: MarcaExplorador[] = [];
  const nombres = new Map(
    (db.prepare("SELECT id, nombre FROM estaciones").all() as { id: number; nombre: string }[]).map((e) => [
      Number(e.id),
      e.nombre,
    ]),
  );
  // Un traslado ya deja una nota en el diario («Trasladado de … a …»): con la marca del
  // traslado basta, así que esas notas no se repiten.
  const traslados = new Set<string>();
  const estancias = db.prepare(
    `SELECT s.cultivo_id, s.estacion_id, s.desde, c.nombre AS cultivo
       FROM estancias s JOIN cultivos c ON c.id = s.cultivo_id
      WHERE s.cultivo_id IN (SELECT cultivo_id FROM estancias WHERE estacion_id = ?)
        AND (? IS NULL OR s.cultivo_id = ?)
      ORDER BY s.cultivo_id, s.desde, s.id`,
  );
  const anotaciones = db.prepare(
    `SELECT a.cultivo_id, a.ts, a.tipo, a.texto, a.peso_g, a.cantidad, a.unidad, c.nombre AS cultivo
       FROM anotaciones a JOIN cultivos c ON c.id = a.cultivo_id
      WHERE a.borrada_en IS NULL AND a.tipo <> 'medida' AND a.ts BETWEEN ? AND ? AND (? IS NULL OR c.id = ?)
        AND EXISTS (SELECT 1 FROM estancias s
                     WHERE s.cultivo_id = c.id AND s.estacion_id = ?
                       AND a.ts >= s.desde AND (s.hasta IS NULL OR a.ts < s.hasta OR (a.ts = s.hasta AND c.fin = s.hasta)))
      ORDER BY a.ts, a.id`,
  );
  const alertas = db.prepare(
    "SELECT titulo, gravedad, activada_en FROM alertas WHERE estacion_id = ? AND activada_en BETWEEN ? AND ? ORDER BY activada_en, id",
  );

  for (const s of series) {
    const dentro = (t: number) => s.tramos.some((v) => t >= v.desde_s && t <= v.hasta_s);
    const filas = estancias.all(s.estacion.id, cultivoId, cultivoId) as {
      cultivo_id: number;
      estacion_id: number;
      desde: number;
      cultivo: string;
    }[];
    filas.forEach((f, i) => {
      const anterior = filas[i - 1];
      if (!anterior || anterior.cultivo_id !== f.cultivo_id || anterior.estacion_id === f.estacion_id) return;
      const t = Number(f.desde);
      traslados.add(`${f.cultivo_id}|${t}`);
      // Sale en la caja de la que se va y en la de llegada; no en las demás por las que pasó.
      if (Number(f.estacion_id) !== s.estacion.id && Number(anterior.estacion_id) !== s.estacion.id) return;
      if (!dentro(t)) return;
      marcas.push({
        t,
        tipo: "traslado",
        texto: `Traslado de «${f.cultivo}»: de ${nombres.get(Number(anterior.estacion_id)) ?? "otra caja"} a ${nombres.get(Number(f.estacion_id)) ?? "otra caja"}`,
        estacion_id: s.estacion.id,
      });
    });
    for (const v of s.tramos) {
      const diario = anotaciones.all(v.desde_s, v.hasta_s, cultivoId, cultivoId, s.estacion.id) as unknown as (MedidaCosecha & {
        cultivo_id: number;
        ts: number;
        tipo: "nota" | "fase" | "cosecha" | "incidencia";
        texto: string;
        cultivo: string;
      })[];
      for (const a of diario) {
        if (a.tipo === "nota" && traslados.has(`${a.cultivo_id}|${Number(a.ts)}`)) continue;
        marcas.push({
          t: Number(a.ts),
          tipo: a.tipo,
          texto: corto(textoAnotacion(a, cultivoId === null)),
          estacion_id: s.estacion.id,
        });
      }
      for (const a of alertas.all(s.estacion.id, v.desde_s, v.hasta_s) as {
        titulo: string;
        gravedad: string;
        activada_en: number;
      }[]) {
        marcas.push({
          t: Number(a.activada_en),
          tipo: "alerta",
          texto: corto(`Alerta${a.gravedad === "grave" ? " grave" : ""}: ${a.titulo}`),
          estacion_id: s.estacion.id,
        });
      }
    }
  }
  return marcas;
}

/** Lo que se resuelve de un estado antes de leer ningún punto: cajas, cultivo y tramo. */
export interface ExploradorResuelto {
  db: DatabaseSync;
  zona: string;
  ahora_s: number;
  /** El estado tal como se pidió. */
  pedido: EstadoExplorador;
  /** El estado ya resuelto, sin las cajas (las pone quien lee los puntos). */
  estado: EstadoExplorador & { rango: RangoExplorador };
  estaciones: { id: number; nombre: string; zona_id: number | null }[];
  /** Si las cajas que se ven se pidieron o, si no, con qué criterio se han puesto. */
  origen: OrigenCajas;
  cultivo: Cultivo | null;
  rango: Ventana;
  visible: Ventana;
  /** Cajas que se ven y en qué ratos de lo visible cuenta cada una. */
  cajas: { id: number; tramos: Ventana[] }[];
  /**
   * Salidas añadidas (atomizador_c, luz…) con actividad guardada en alguna de las cajas que se
   * ven, por su id y en orden alfabético: las que se pueden pedir como serie (`m=salida:<id>`).
   */
  salidas: string[];
  avisos: string[];
}

/**
 * Las salidas añadidas con dato de unas cajas, sin repetir y por su id. Se mira todo lo
 * guardado de cada caja y no solo el periodo: así la serie elegida no desaparece de la
 * dirección al cambiar de periodo o al acercar (sin dato en ese tramo, sale vacía).
 */
export function salidasDeCajas(ids: number[], ahora_s: number, db: DatabaseSync = dbCompartida()): string[] {
  const salidas = new Set<string>();
  for (const id of ids) {
    for (const s of salidasGuardadas(id, 0, ahora_s + DIA_S, db)) {
      // La misma criba que al leer la dirección: lo que no se podría pedir no se ofrece.
      if (salidaDeSerie(`salida:${s.id}`) !== null) salidas.add(s.id);
    }
  }
  return [...salidas].sort();
}

/**
 * Resuelve un estado contra la base: qué cajas se ven (las elegidas, o las del cultivo con
 * sus estancias), el rango entero y el tramo acercado. Es lo común a las líneas
 * (`cargarExplorador`) y al mapa de calor y la distribución (src/lib/patrones-datos.ts).
 * `parametros` son los de la dirección (o un estado ya leído).
 */
export function resolverExplorador(parametros: Parametros | EstadoExplorador, opciones: OpcionesExplorador = {}): ExploradorResuelto {
  const db = opciones.db ?? dbCompartida();
  const zona = opciones.zona ?? zonaHoraria();
  const ahora_s = Math.floor(opciones.ahora_s ?? Date.now() / 1000);
  const pedido = "magnitudes" in parametros && Array.isArray(parametros.magnitudes)
    ? (parametros as EstadoExplorador)
    : leerEstado(parametros as Parametros);
  const avisos: string[] = [];
  const estaciones = listarEstaciones(db).map((e) => ({ id: e.id, nombre: e.nombre, zona_id: e.zona_id }));
  const maximo = maximoCajas(pedido.tipo);

  let cultivo: Cultivo | null = null;
  if (pedido.cultivo !== null) {
    cultivo = buscarCultivo(pedido.cultivo, db);
    if (!cultivo) avisos.push(`No existe el cultivo n.º ${pedido.cultivo}: puede que se haya borrado. Se enseñan las estaciones.`);
  }
  const { rango: nombreRango, ventana: rango } = resolverRango(pedido, cultivo, ahora_s, zona, avisos);
  const zoom = ajustarZoom(pedido.zoom, rango);
  const visible = zoom ?? rango;

  // Qué cajas y en qué ratos: las estancias del cultivo, o las elegidas enteras.
  let cajas: { id: number; tramos: Ventana[] }[];
  let origen: OrigenCajas = cultivo ? "cultivo" : "elegidas";
  if (cultivo) {
    const porCaja = new Map<number, Ventana[]>();
    // Las estancias del rango entero deciden las cajas (y su trazo), para que no cambien al acercar.
    for (const t of tramosCultivo(cultivo, rango.desde_s, rango.hasta_s, db)) {
      if (!porCaja.has(t.estacion_id)) porCaja.set(t.estacion_id, []);
      const desde_s = Math.max(t.desde_s, visible.desde_s);
      const hasta_s = Math.min(t.hasta_s, visible.hasta_s);
      if (hasta_s > desde_s) porCaja.get(t.estacion_id)!.push({ desde_s, hasta_s });
    }
    cajas = [...porCaja].map(([id, tramos]) => ({ id, tramos })).slice(0, maximo);
  } else {
    const existentes = pedido.estaciones.filter((id) => estaciones.some((e) => e.id === id));
    if (existentes.length < pedido.estaciones.length) avisos.push("Alguna de las estaciones pedidas ya no existe.");
    let ids = existentes;
    if (ids.length === 0) {
      // Las graves primero. Con pocas cajas se ven todas y no hace falta mirar las alertas.
      const alertas = estaciones.length > maximo ? alertasPendientes(undefined, ahora_s * 1000, db) : [];
      const conAlerta = [...alertas.filter((a) => a.gravedad === "grave"), ...alertas.filter((a) => a.gravedad !== "grave")].map((a) => a.estacion_id);
      ({ ids, origen } = cajasDePartida(estaciones.map((e) => e.id), conAlerta, opciones.ultimas ?? [], maximo));
    }
    cajas = ids.map((id) => ({ id, tramos: [visible] }));
  }
  // Una serie `salida:<id>` vale si alguna de esas cajas tiene dato de la salida: la de una
  // caja que ya no se ve (o un id inventado) se ignora, como el resto de lo que no vale.
  const salidas = salidasDeCajas(cajas.map((c) => c.id), ahora_s, db);

  return {
    db,
    zona,
    ahora_s,
    pedido,
    estado: {
      ...pedido,
      magnitudes: seriesConDato(pedido.magnitudes, salidas),
      estaciones: cultivo ? [] : cajas.map((c) => c.id),
      cultivo: cultivo?.id ?? null,
      rango: nombreRango,
      desde: nombreRango === "libre" ? pedido.desde : null,
      hasta: nombreRango === "libre" ? pedido.hasta : null,
      zoom,
    },
    estaciones,
    origen,
    cultivo,
    rango,
    visible,
    cajas,
    salidas,
    avisos,
  };
}

/**
 * Las medias de una caja en un tramo `[desde_s, hasta_s)`, en cubos de `cubo_s` segundos
 * (con `extremos`, también el mínimo y el máximo de cada cubo, calculados en la consulta).
 * Un cubo por hora o por día puede empezar antes del tramo: cuenta si lo toca.
 */
export function leerTramo(
  estacionId: number,
  tramo: Ventana,
  cubo_s: number,
  horario: boolean,
  db: DatabaseSync,
  zona: string,
  extremos = false,
): PuntoHistorico[] {
  // `leerHistoricoEntre` lee `(desde, hasta]`; aquí el tramo es `[desde, hasta)`.
  return leerHistoricoEntre(estacionId, tramo.desde_s - 1, tramo.hasta_s - 1, cubo_s, horario, db, zona, extremos).filter(
    (p) => p.t + cubo_s > tramo.desde_s && p.t < tramo.hasta_s,
  );
}

/**
 * Todo lo que la página necesita para un estado: cajas, tramo, resolución, puntos y marcas.
 * `parametros` son los de la dirección (o un estado ya leído).
 */
export function cargarExplorador(parametros: Parametros | EstadoExplorador, opciones: OpcionesExplorador = {}): DatosExplorador {
  const resuelto = resolverExplorador(parametros, opciones);
  const { db, zona, pedido, estaciones, cultivo, rango, visible, cajas, avisos } = resuelto;

  const duracion = visible.hasta_s - visible.desde_s;
  // Por defecto, la vista de banda: cubos más gruesos con su mínimo y su máximo. Con
  // `detalle`, la resolución más fina que cabe y solo las medias.
  // En «Comparar cajas» las minigráficas son solo la media, con menos puntos y sin marcas.
  const enRejilla = resuelto.estado.tipo === "cajas";
  const detalle = resuelto.estado.detalle && !enRejilla;
  const elegir = (recorte: boolean) =>
    detalle ? resolucionPara(duracion, cajas.length, recorte) : resolucionBanda(duracion, recorte, enRejilla ? PUNTOS_REJILLA : undefined);
  const fina = elegir(false);
  const recortado =
    fina.fuente === "lecturas" && cajas.some((c) => c.tramos.some((t) => rangoRecortado(c.id, t.desde_s, t.hasta_s, db)));
  const resolucion = recortado ? elegir(true) : fina;
  // En cubos de un minuto el mínimo y el máximo son la lectura: no hay banda que dibujar.
  const extremos = !detalle && !enRejilla && resolucion.cubo_s > 60;

  const conDli = resuelto.estado.magnitudes.includes("dli");
  const conMicelio = resuelto.estado.magnitudes.includes("micelio");
  const series: SerieEstacion[] = cajas.map((c, indice) => {
    const vistos = new Set<number>();
    const leidos = c.tramos
      .flatMap((t) => leerTramo(c.id, t, resolucion.cubo_s, resolucion.fuente === "horas", db, zona, extremos))
      // Dos estancias seguidas en la misma caja pueden compartir el cubo de en medio.
      .filter((p) => !vistos.has(p.t) && vistos.add(p.t))
      .sort((a, b) => a.t - b.t);
    // La actividad del micelio no es una columna del histórico: sale de `micelio_hora`.
    const conSuMicelio = conMicelio ? anadirMicelio(leidos, c.id, resolucion.cubo_s, resolucion.fuente === "horas", zona, db) : leidos;
    // Ni la luz diaria: sale de los días enteros.
    const puntos = conDli ? anadirDli(conSuMicelio, c.id, zona, resuelto.ahora_s, db) : conSuMicelio;
    return {
      estacion: estaciones.find((e) => e.id === c.id) ?? { id: c.id, nombre: `Estación ${c.id}` },
      indice,
      tramos: c.tramos,
      puntos,
    };
  });

  const todas = pedido.marcas && !enRejilla ? marcasExplorador(series, cultivo?.id ?? null, db) : [];
  const acotadas = acotarMarcas(todas);

  return {
    estado: resuelto.estado,
    estaciones,
    origen: resuelto.origen,
    salidas: resuelto.salidas,
    cultivo,
    rango,
    visible,
    resolucion,
    extremos,
    recortado,
    series,
    marcas: acotadas.marcas,
    marcasOmitidas: acotadas.omitidas,
    avisos,
  };
}

/**
 * El CSV de lo que se ve: una fila por caja e instante (inicio de cada cubo), con una
 * columna por magnitud elegida. Los números, con punto decimal y un decimal más que en
 * pantalla; vacío donde no hay dato. Las filas van por tiempo y, a igual tiempo, en el
 * orden de las cajas. La actividad de una salida añadida (`salida_<id>_pct`) queda vacía en
 * las cajas que no la tienen. Fechas en ISO 8601 con el desfase de la zona, como el CSV del histórico.
 */
export function csvExplorador(
  series: { nombre: string; puntos: PuntoHistorico[] }[],
  magnitudes: IdSerie[],
  zona: string,
): string {
  const cabecera = ["fecha_hora", "estacion", ...magnitudes.map((m) => magnitudDe(m).columna)].join(",");
  const filas = series.flatMap((s, orden) => s.puntos.map((p) => ({ s, orden, p })));
  filas.sort((a, b) => a.p.t - b.p.t || a.orden - b.orden);
  const lineas = filas.map(({ s, p }) =>
    [
      isoConZona(p.t, zona),
      celda(s.nombre),
      ...magnitudes.map((m) => {
        const mag = magnitudDe(m);
        const v = mag.valor(p);
        return celda(v === null || !Number.isFinite(v) ? null : Number(v.toFixed(mag.decimales + 1)));
      }),
    ].join(","),
  );
  return [cabecera, ...lineas].join("\n") + "\n";
}

/**
 * Respuesta de `GET /graficas/exportar.csv?…` con los mismos parámetros que la página: las
 * series que se están viendo (cajas, magnitudes, tramo acercado y resolución), en CSV.
 */
export function respuestaCsvExplorador(parametros: URLSearchParams, opciones: OpcionesExplorador = {}): Response {
  const zona = opciones.zona ?? zonaHoraria();
  const p: Parametros = {};
  for (const clave of new Set(parametros.keys())) p[clave] = parametros.getAll(clave);
  // Las marcas no van en el CSV: no hace falta leerlas.
  const datos = cargarExplorador({ ...leerEstado(p), marcas: false }, { ...opciones, zona });
  const dia = (t: number) => isoConZona(t, zona).slice(0, 10);
  const que = datos.cultivo
    ? nombreParaArchivo(datos.cultivo.nombre, datos.cultivo.id).replace(/^estacion-/, "cultivo-")
    : datos.series.length === 1
      ? nombreParaArchivo(datos.series[0].estacion.nombre, datos.series[0].estacion.id)
      : `${datos.series.length}-estaciones`;
  // El último día es el del último segundo incluido.
  const archivo = `setops-graficas-${que}-${dia(datos.visible.desde_s)}-${dia(datos.visible.hasta_s - 1)}.csv`;
  return new Response(
    csvExplorador(
      datos.series.map((s) => ({ nombre: s.estacion.nombre, puntos: s.puntos })),
      datos.estado.magnitudes,
      zona,
    ),
    {
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": `attachment; filename="${archivo}"`,
        "Cache-Control": "no-store",
        "X-Setops-Resolucion": `${datos.resolucion.cubo_s} s`,
      },
    },
  );
}
