// Patrones del histórico (src/lib/patrones.ts): lo que se lee de la base. El mapa de calor
// sale de las medias horarias (`leerHistoricoEntre` con cubos de una hora: los resúmenes de
// `lecturas_hora` más las horas que aún no se han cerrado). La distribución, de las filas por
// minuto, contadas en SQL por valor y por su posición respecto a la consigna de ese minuto
// (no se cargan en memoria); lo que la retención ya borró se saca de los resúmenes por hora.
// Qué cajas, qué cultivo y qué tramo se resuelve igual que para las líneas
// (`resolverExplorador`, src/lib/explorador-datos.ts).

import type { DatabaseSync } from "node:sqlite";
import { estacionConCo2 } from "./co2-historico";
import { listarAnotaciones, type Cultivo } from "./cultivos";
import { db as dbCompartida } from "./db";
import { fasesCultivo, sqlVpd, tramosCultivo } from "./estadisticas";
import { MAGNITUDES, type EstadoExplorador, type IdMagnitud, type OrigenCajas, type Parametros, type RangoExplorador, type Ventana } from "./explorador";
import { leerTramo, resolverExplorador, type OpcionesExplorador } from "./explorador-datos";
import { HORA_S, inicioHora, leerAgregadosHora, primeraLecturaGuardada, type PuntoHistorico } from "./historico";
import {
  DIAS_MAXIMOS_MAPA,
  distribucion,
  escalaCalor,
  histograma,
  intervalosPara,
  magnitudesPatron,
  mapaDeCalor,
  posicionConsigna,
  type Distribucion,
  type EscalaCalor,
  type FranjaConsigna,
  type Intervalos,
  type MapaCalor,
  type Muestra,
  type PosicionConsigna,
} from "./patrones";
import { vpd_kPa } from "./psicrometria";

/** Un rato de una caja: `[desde_s, hasta_s)`. */
export interface TramoCaja extends Ventana {
  estacion_id: number;
}

// --- Distribución: muestras ---------------------------------------------------------------

/** De qué columnas sale cada magnitud y su consigna, en `lecturas` (y con `_media` en `lecturas_hora`). */
const COLUMNAS: Partial<Record<IdMagnitud, { valor: string; objetivo?: string; banda?: string; maximo?: string }>> = {
  humedad: { valor: "humedad_pct", objetivo: "hr_objetivo_pct", banda: "hr_banda_pct" },
  temperatura: { valor: "temperatura_c", objetivo: "t_objetivo_c", banda: "t_banda_c" },
  co2: { valor: "co2_ppm", maximo: "co2_maximo_ppm" },
  vpd: { valor: sqlVpd("temperatura_c", "humedad_pct") },
};

export interface MuestrasTramo {
  muestras: Muestra[];
  /** Las consignas que hubo en el tramo y los minutos que estuvo cada una. */
  consignas: { franja: FranjaConsigna; n: number }[];
  /** Parte del tramo sale de los resúmenes por hora (la retención borró sus minutos). */
  recortado: boolean;
}

function claveFranja(f: FranjaConsigna): string {
  return f.tipo === "banda" ? `b|${f.abajo}|${f.arriba}` : `m|${f.maximo}`;
}

/**
 * Las muestras de una magnitud en `[desde_s, hasta_s)` de una caja: cuántos minutos pasó en
 * cada valor (redondeado a lo que se enseña) y en cada posición respecto a la consigna que
 * había guardada en ese minuto. El VPD se calcula en cada minuto con su temperatura y su
 * humedad.
 *
 * Lo anterior a la primera fila por minuto que queda sale de `lecturas_hora`, con los mismos
 * bordes que las estadísticas del clima (src/lib/estadisticas.ts): cada hora resumida cuenta
 * como sus minutos con dato en el valor de su media, comparado con la consigna media de esa
 * hora. Es una aproximación (una media horaria no llega a los extremos de sus minutos), y el
 * resultado va marcado como `recortado`.
 */
export function muestrasDe(
  estacionId: number,
  desde_s: number,
  hasta_s: number,
  magnitud: IdMagnitud,
  db: DatabaseSync = dbCompartida(),
): MuestrasTramo {
  const col = COLUMNAS[magnitud];
  if (!col) throw new Error(`La magnitud «${magnitud}» no tiene distribución.`);
  const u = 10 ** -MAGNITUDES[magnitud].decimales;
  const desde = Math.floor(desde_s);
  const hasta = Math.max(desde, Math.floor(hasta_s));
  const redondo = (k: number) => Number((k * u).toFixed(MAGNITUDES[magnitud].decimales));
  const v = `(${col.valor})`;
  const posicion = col.objetivo
    ? `CASE WHEN ${col.objetivo} IS NULL OR ${col.banda} IS NULL THEN NULL
            WHEN ${v} > ${col.objetivo} + ${col.banda} THEN 'encima'
            WHEN ${v} < ${col.objetivo} - ${col.banda} THEN 'debajo' ELSE 'dentro' END`
    : col.maximo
      ? `CASE WHEN ${col.maximo} IS NULL THEN NULL WHEN ${v} > ${col.maximo} THEN 'encima' ELSE 'dentro' END`
      : "NULL";

  const muestras: Muestra[] = (
    db
      .prepare(
        `SELECT ROUND(${v} / :u) AS k, ${posicion} AS posicion, COUNT(*) AS n
           FROM lecturas
          WHERE estacion_id = :estacion AND ts >= :desde AND ts < :hasta AND ${v} IS NOT NULL
          GROUP BY 1, 2`,
      )
      .all({ u, estacion: estacionId, desde, hasta }) as { k: number; posicion: PosicionConsigna | null; n: number }[]
  ).map((f) => ({ v: redondo(Number(f.k)), n: Number(f.n), posicion: f.posicion }));

  const consignas = new Map<string, { franja: FranjaConsigna; n: number }>();
  const anotar = (franja: FranjaConsigna, n: number) => {
    const clave = claveFranja(franja);
    const c = consignas.get(clave);
    if (c) c.n += n;
    else consignas.set(clave, { franja, n });
  };
  if (col.objetivo || col.maximo) {
    const a = col.objetivo ?? col.maximo!;
    const b = col.banda ?? "0";
    for (const f of db
      .prepare(
        `SELECT ${a} AS a, ${b} AS b, COUNT(*) AS n
           FROM lecturas
          WHERE estacion_id = :estacion AND ts >= :desde AND ts < :hasta
            AND ${v} IS NOT NULL AND ${a} IS NOT NULL AND ${b} IS NOT NULL
          GROUP BY 1, 2`,
      )
      .all({ estacion: estacionId, desde, hasta }) as { a: number; b: number; n: number }[]) {
      anotar(col.objetivo ? { tipo: "banda", abajo: f.a - f.b, arriba: f.a + f.b } : { tipo: "maximo", maximo: f.a }, Number(f.n));
    }
  }

  // Horas anteriores a la primera fila por minuto que queda: solo existen resumidas.
  const primera = primeraLecturaGuardada(estacionId, db);
  const topeHoras = inicioHora(primera === null ? hasta : Math.min(hasta, primera));
  const desdeHoras = inicioHora(desde);
  let recortado = false;
  if (topeHoras > desdeHoras) {
    for (const h of leerAgregadosHora(estacionId, desdeHoras, topeHoras, db)) {
      const valor =
        magnitud === "vpd" ? vpd_kPa(h.temperatura_c_media, h.humedad_pct_media) : (h[`${col.valor}_media`] as number | null);
      const n =
        magnitud === "vpd"
          ? Math.min(Number(h.temperatura_c_n ?? 0), Number(h.humedad_pct_n ?? 0))
          : Number(h[`${col.valor}_n`] ?? 0);
      recortado = true;
      if (valor === null || !Number.isFinite(valor) || n <= 0) continue;
      let franja: FranjaConsigna | null = null;
      if (col.objetivo) {
        const [o, b] = [h[`${col.objetivo}_media`], h[`${col.banda}_media`]];
        if (o !== null && b !== null) franja = { tipo: "banda", abajo: o - b, arriba: o + b };
      } else if (col.maximo) {
        const m = h[`${col.maximo}_media`];
        if (m !== null) franja = { tipo: "maximo", maximo: m };
      }
      muestras.push({ v: redondo(Math.round(valor / u)), n, posicion: franja ? posicionConsigna(valor, franja).posicion : null });
      if (franja) anotar(franja, n);
    }
  }
  return { muestras, consignas: [...consignas.values()], recortado };
}

/** Las muestras de varios ratos (las cajas por las que pasó un cultivo) juntas. */
export function muestrasDeTramos(tramos: TramoCaja[], magnitud: IdMagnitud, db: DatabaseSync = dbCompartida()): MuestrasTramo {
  const partes = tramos.map((t) => muestrasDe(t.estacion_id, t.desde_s, t.hasta_s, magnitud, db));
  const consignas = new Map<string, { franja: FranjaConsigna; n: number }>();
  for (const c of partes.flatMap((p) => p.consignas)) {
    const clave = claveFranja(c.franja);
    const ya = consignas.get(clave);
    if (ya) ya.n += c.n;
    else consignas.set(clave, { ...c });
  }
  return {
    muestras: partes.flatMap((p) => p.muestras),
    consignas: [...consignas.values()],
    recortado: partes.some((p) => p.recortado),
  };
}

// --- Lo que la página necesita --------------------------------------------------------------

/** Un mapa de calor: de una caja, o de un cultivo siguiendo sus cajas. */
export interface MapaDeSujeto {
  /** Único en la página. */
  id: string;
  /** Nombre de la caja o del cultivo. */
  nombre: string;
  mapa: MapaCalor;
}

/** El histograma de una caja o de una fase del cultivo. */
export interface DistribucionDeSujeto {
  id: string;
  /** Nombre de la caja o de la fase. */
  nombre: string;
  /** El rato que abarca. */
  ventana: Ventana;
  cifras: Distribucion;
  /** Porcentaje del tiempo en cada intervalo (los de `intervalos` de su magnitud). */
  barras: number[];
  /** La consigna que más tiempo estuvo puesta: la que se marca en el dibujo. */
  franja: FranjaConsigna | null;
  /** Hubo más de una consigna en el rato. */
  variasConsignas: boolean;
  recortado: boolean;
}

export interface PatronMagnitud {
  magnitud: IdMagnitud;
  /** Mapa de calor: la misma escala para todas las cajas, así se comparan. */
  escala: EscalaCalor | null;
  mapas: MapaDeSujeto[];
  /** Distribución: los mismos intervalos y la misma altura para todos los histogramas. */
  intervalos: Intervalos | null;
  barraMaxima: number;
  distribuciones: DistribucionDeSujeto[];
}

export interface DatosPatrones {
  estado: EstadoExplorador & { rango: RangoExplorador };
  estaciones: { id: number; nombre: string; zona_id: number | null }[];
  origen: OrigenCajas;
  /** Salidas añadidas con dato de las cajas que se ven (para el formulario, al volver a líneas). */
  salidas: string[];
  cultivo: Cultivo | null;
  rango: Ventana;
  /** Lo que se enseña: el rango, o el tramo acercado si la dirección trae uno. */
  visible: Ventana;
  /** Las cajas que se ven y en qué ratos (para saber qué magnitudes tienen datos). */
  vistas: { id: number; tramos: Ventana[] }[];
  /** Hay algo que enseñar (alguna caja). */
  hayCajas: boolean;
  /** Una entrada por magnitud elegida que tenga estas vistas. */
  magnitudes: PatronMagnitud[];
  /** Días del principio que no caben en el mapa de calor. */
  diasOmitidos: number;
  avisos: string[];
}

/**
 * Todo lo que la página necesita para el mapa de calor o la distribución de un estado.
 *
 * - Mapa de calor: uno por caja y magnitud; con un cultivo, uno solo por magnitud, que en
 *   cada rato lee la caja en la que estaba.
 * - Distribución: un histograma por caja y magnitud; con un cultivo, uno por fase (los
 *   tramos entre cambios de fase del diario) y otro de todo el periodo si hay varias.
 */
export function cargarPatrones(parametros: Parametros | EstadoExplorador, opciones: OpcionesExplorador = {}): DatosPatrones {
  const r = resolverExplorador(parametros, opciones);
  const { db, zona, cultivo, visible } = r;
  const nombreDe = (id: number) => r.estaciones.find((e) => e.id === id)?.nombre ?? `Estación ${id}`;
  const magnitudes = magnitudesPatron(r.estado.magnitudes);
  const estado = { ...r.estado, magnitudes };
  // El CO₂ de una caja sin sensor (y sin datos de cuando lo llevara) no tiene vista.
  const conVista = (magnitud: IdMagnitud, cajas: number[], hayDatos: boolean) =>
    magnitud !== "co2" || hayDatos || cajas.length === 0 || cajas.some((id) => estacionConCo2(id, false, db));
  const base = { estado, estaciones: r.estaciones, origen: r.origen, salidas: r.salidas, cultivo, rango: r.rango, visible, vistas: r.cajas, hayCajas: r.cajas.length > 0, avisos: r.avisos };

  if (estado.tipo === "distribucion") {
    // De quién es cada histograma: de cada caja, o de cada fase del cultivo.
    let sujetos: { id: string; nombre: string; ventana: Ventana; tramos: TramoCaja[] }[];
    if (cultivo) {
      const fases = fasesCultivo(cultivo, listarAnotaciones(cultivo.id, db), r.ahora_s)
        .map((f) => ({ nombre: f.nombre, desde_s: Math.max(f.desde_s, visible.desde_s), hasta_s: Math.min(f.hasta_s, visible.hasta_s) }))
        .filter((f) => f.hasta_s > f.desde_s);
      sujetos = fases.map((f, i) => ({
        id: `fase-${i + 1}`,
        nombre: `Fase «${f.nombre}»`,
        ventana: { desde_s: f.desde_s, hasta_s: f.hasta_s },
        tramos: tramosCultivo(cultivo, f.desde_s, f.hasta_s, db),
      }));
      if (sujetos.length !== 1) {
        sujetos.push({ id: "todo", nombre: "Todo el periodo", ventana: visible, tramos: tramosCultivo(cultivo, visible.desde_s, visible.hasta_s, db) });
      }
    } else {
      sujetos = r.cajas.map((c) => ({
        id: `e${c.id}`,
        nombre: nombreDe(c.id),
        ventana: visible,
        tramos: c.tramos.map((t) => ({ estacion_id: c.id, ...t })),
      }));
    }
    return {
      ...base,
      diasOmitidos: 0,
      magnitudes: magnitudes.map((magnitud) => {
        const leidas = sujetos
          .map((s) => ({ s, ...muestrasDeTramos(s.tramos, magnitud, db) }))
          .filter((l) => conVista(magnitud, l.s.tramos.map((t) => t.estacion_id), l.muestras.length > 0));
        const cifras = leidas.map((l) => distribucion(l.muestras));
        const minimos = cifras.flatMap((c) => (c.minimo === null ? [] : [c.minimo]));
        const maximos = cifras.flatMap((c) => (c.maximo === null ? [] : [c.maximo]));
        const intervalos =
          minimos.length > 0 ? intervalosPara(Math.min(...minimos), Math.max(...maximos), MAGNITUDES[magnitud].decimales) : null;
        const distribuciones = leidas.map((l, i): DistribucionDeSujeto => {
          const consignas = [...l.consignas].sort((a, b) => b.n - a.n);
          return {
            id: `${magnitud}-${l.s.id}`,
            nombre: l.s.nombre,
            ventana: l.s.ventana,
            cifras: cifras[i],
            barras: intervalos ? histograma(l.muestras, intervalos) : [],
            franja: consignas[0]?.franja ?? null,
            variasConsignas: consignas.length > 1,
            recortado: l.recortado,
          };
        });
        return {
          magnitud,
          escala: null,
          mapas: [],
          intervalos,
          barraMaxima: Math.max(0, ...distribuciones.flatMap((d) => d.barras)),
          distribuciones,
        };
      }).filter((m) => m.magnitud !== "co2" || m.distribuciones.length > 0),
    };
  }

  // Mapa de calor: como mucho los últimos `DIAS_MAXIMOS_MAPA` días de lo visible.
  const horas = (c: { id: number; tramos: Ventana[] }): PuntoHistorico[] =>
    c.tramos.flatMap((t) => leerTramo(c.id, t, HORA_S, true, db, zona));
  const sujetos: { id: string; nombre: string; cajas: number[]; puntos: PuntoHistorico[] }[] = cultivo
    ? [{ id: "cultivo", nombre: cultivo.nombre, cajas: r.cajas.map((c) => c.id), puntos: r.cajas.flatMap(horas).sort((a, b) => a.t - b.t) }]
    : r.cajas.map((c) => ({ id: `e${c.id}`, nombre: nombreDe(c.id), cajas: [c.id], puntos: horas(c) }));
  let diasOmitidos = 0;
  const porMagnitud = magnitudes.map((magnitud): PatronMagnitud => {
    const mapas = sujetos.filter((s) => conVista(magnitud, s.cajas, s.puntos.some((p) => p.co2_ppm !== null))).map((s) => ({ id: `${magnitud}-${s.id}`, nombre: s.nombre, mapa: mapaDeCalor(s.puntos, magnitud, visible, zona) }));
    diasOmitidos = Math.max(diasOmitidos, ...mapas.map((m) => m.mapa.diasOmitidos));
    const valores = mapas.flatMap((m) => m.mapa.filas.flatMap((f) => f.celdas.flatMap((c) => (c.v === null ? [] : [c.v]))));
    return {
      magnitud,
      escala: escalaCalor(valores, MAGNITUDES[magnitud].decimales),
      mapas,
      intervalos: null,
      barraMaxima: 0,
      distribuciones: [],
    };
  }).filter((m) => m.magnitud !== "co2" || m.mapas.length > 0);
  if (diasOmitidos > 0) {
    r.avisos.push(
      `El mapa de calor lleva como mucho ${DIAS_MAXIMOS_MAPA} días: se enseñan los últimos del periodo. Para ver los anteriores, elige un rango entre dos fechas.`,
    );
  }
  return { ...base, diasOmitidos, magnitudes: porMagnitud };
}
