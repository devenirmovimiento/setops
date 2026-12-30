// Qué magnitudes y salidas tienen datos en lo que se ve en el explorador (/graficas), y por qué
// no los tienen las demás: la página pone a la vista las primeras y el resto tras «Más
// magnitudes». En líneas y en «Comparar cajas» se sabe por los puntos ya leídos, que traen todas
// las columnas; en las demás vistas, por los resúmenes por hora. Solo para el servidor.

import type { DatabaseSync } from "node:sqlite";
import { estacionConMagnitud } from "./co2-historico";
import { db as dbCompartida } from "./db";
import { hayDli } from "./dli-datos";
import {
  IDS_MAGNITUD,
  MAGNITUDES_DE_SALIDA,
  magnitudDe,
  salidaDeSerie,
  serieDeSalida,
  type IdMagnitud,
  type IdSerie,
  type Ventana,
} from "./explorador";
import { HORA_S, inicioHora, salidasGuardadas, type PuntoHistorico } from "./historico";
import { REGISTRO_MAGNITUDES, definicion, esClaveMagnitud, type ClaveMagnitud } from "./magnitudes";
import { recolector } from "./recolector";
import { zonaHoraria } from "./zona-horaria";

/** Una caja de las que se ven, con los ratos en que cuenta y, si ya se han leído, sus puntos. */
export interface CajaVista {
  id: number;
  tramos: readonly Ventana[];
  puntos?: readonly PuntoHistorico[];
}

export interface SeriesDisponibles {
  /** Las que tienen algún dato, en su orden. */
  conDato: IdSerie[];
  /** Las que no, en su orden, con el motivo: «Sin su sensor en estas cajas». */
  sinDato: { serie: IdSerie; motivo: string }[];
}

/** La actividad de una salida (de siempre o añadida), y no una medida. */
export function esActividadDeSalida(serie: IdSerie): boolean {
  return salidaDeSerie(serie) !== null || MAGNITUDES_DE_SALIDA.includes(serie as IdMagnitud);
}

/** Las columnas de `lecturas` que hacen falta para tener una serie fija; el micelio y la luz diaria van aparte. */
function columnasDe(serie: IdMagnitud): string[] {
  if (!esClaveMagnitud(serie)) return [`${serie}_on`];
  const { columna } = REGISTRO_MAGNITUDES[serie];
  return columna === null ? ["temperatura_c", "humedad_pct"] : [columna];
}

const MEDIDAS = IDS_MAGNITUD.filter((m) => m !== "micelio" && m !== "dli");
const COLUMNAS = [...new Set(MEDIDAS.flatMap(columnasDe))];

/** Las series con dato en los puntos ya leídos, sin tocar la base. */
function deLosPuntos(puntos: readonly PuntoHistorico[], candidatas: readonly IdSerie[]): IdSerie[] {
  return candidatas.filter((m) => {
    const { valor } = magnitudDe(m);
    return puntos.some((p) => valor(p) !== null);
  });
}

/**
 * Las series con dato guardado de una caja en un tramo: de los resúmenes por hora y, desde la
 * última hora resumida, de las filas por minuto (las que aún no se han cerrado).
 */
function deLoGuardado(id: number, { desde_s, hasta_s }: Ventana, db: DatabaseSync): IdSerie[] {
  type Fila = Record<string, number | null>;
  const horas = db
    .prepare(
      `SELECT MAX(hora) AS ultima, ${COLUMNAS.map((c) => `MAX(${c}_n > 0) AS ${c}`).join(", ")}
         FROM lecturas_hora WHERE estacion_id = ? AND hora >= ? AND hora < ?`,
    )
    .get(id, inicioHora(desde_s), hasta_s) as Fila;
  const desde = horas.ultima === null ? desde_s : Math.max(desde_s, Number(horas.ultima) + HORA_S);
  const minutos = db
    .prepare(`SELECT ${COLUMNAS.map((c) => `MAX(${c} IS NOT NULL) AS ${c}`).join(", ")} FROM lecturas WHERE estacion_id = ? AND ts >= ? AND ts < ?`)
    .get(id, desde, hasta_s) as Fila;
  const hay = (c: string) => Number(horas[c] ?? 0) === 1 || Number(minutos[c] ?? 0) === 1;
  return [...MEDIDAS.filter((m) => columnasDe(m).every(hay)), ...salidasGuardadas(id, desde_s, hasta_s, db).map((s) => serieDeSalida(s.id))];
}

/** ¿Hay actividad del micelio calculada en alguno de los tramos? No va en los puntos si no se ha pedido. */
function hayMicelio(cajas: readonly CajaVista[], db: DatabaseSync): boolean {
  const consulta = db.prepare(
    "SELECT 1 FROM micelio_hora WHERE estacion_id = ? AND hora >= ? AND hora < ? AND pendiente_ppm_min IS NOT NULL LIMIT 1",
  );
  return cajas.some((c) => c.tramos.some((t) => consulta.get(c.id, inicioHora(t.desde_s), t.hasta_s) !== undefined));
}

/** ¿Ha dicho la caja que no lleva esa salida de siempre? Sin su estado, no se supone. */
function sinInstalar(id: number, salida: string): boolean {
  return recolector().vivo(id)?.estado?.actuadores[salida]?.instalado === false;
}

function motivoSinDato(serie: IdSerie, ids: readonly number[], db: DatabaseSync): string {
  const donde = ids.length === 1 ? "esta caja" : "estas cajas";
  if (esActividadDeSalida(serie)) {
    return ids.length > 0 && salidaDeSerie(serie) === null && ids.every((id) => sinInstalar(id, serie))
      ? `Sin instalar en ${donde}`
      : "Salidas sin actividad guardada en el periodo que se ve";
  }
  if (serie === "dli") return "Sin ningún día entero con el dato de sus lámparas (se pone en «Placa y composición»)";
  const clave = serie as ClaveMagnitud;
  const { sensor } = definicion(clave);
  return sensor && ids.length > 0 && !ids.some((id) => estacionConMagnitud(id, clave, false, db))
    ? `Sin su sensor en ${donde}`
    : "Sin datos en el periodo que se ve";
}

/** Reparte las series que se pueden elegir (las fijas y las `salidas` añadidas) según tengan o no datos. */
export function seriesDisponibles(cajas: readonly CajaVista[], salidas: readonly string[], db: DatabaseSync = dbCompartida()): SeriesDisponibles {
  const candidatas: IdSerie[] = [...IDS_MAGNITUD, ...salidas.map(serieDeSalida)];
  const hay = new Set<IdSerie>();
  for (const c of cajas) {
    const faltan = candidatas.filter((m) => !hay.has(m));
    const suyas = c.puntos ? deLosPuntos(c.puntos, faltan) : c.tramos.flatMap((t) => deLoGuardado(c.id, t, db));
    for (const m of suyas) hay.add(m);
  }
  if (!hay.has("micelio") && hayMicelio(cajas, db)) hay.add("micelio");
  if (!hay.has("dli")) {
    const [zona, ahora_s] = [zonaHoraria(), Math.floor(Date.now() / 1000)];
    if (cajas.some((c) => c.tramos.some((t) => hayDli(c.id, t.desde_s, t.hasta_s, zona, ahora_s, db)))) hay.add("dli");
  }
  const ids = cajas.map((c) => c.id);
  return {
    conDato: candidatas.filter((m) => hay.has(m)),
    sinDato: candidatas.filter((m) => !hay.has(m)).map((serie) => ({ serie, motivo: motivoSinDato(serie, ids, db) })),
  };
}
