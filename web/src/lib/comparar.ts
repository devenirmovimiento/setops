// Comparar de dos a cuatro cultivos lado a lado (en «Todos», /cultivos/todos?ids=…): qué ids se piden,
// las cifras de cada uno (duración, días hasta la primera cosecha, lo cosechado, la
// eficiencia y las estadísticas del clima de todo el cultivo) y las medias diarias del
// clima por día de cultivo, sacadas de `lecturas_hora`, para dibujar una línea por
// cultivo con el eje X en días desde el inicio.

import type { DatabaseSync } from "node:sqlite";
import type { CosteCultivo } from "./coste-cultivo";
import { costeDelCultivo } from "./coste-cultivo-datos";
import { cultivoConTotales, diasTranscurridos, listarAnotaciones, rendimiento, type CultivoConTotales, type OleadaRendimiento } from "./cultivos";
import { db as dbCompartida } from "./db";
import { estadisticasCultivo, tramosCultivo, type EstadisticasIntervalo, type VariableClima } from "./estadisticas";
import { catalogoEspecies } from "./especies-propias";
import { estresCultivo, type EstresCultivo } from "./estres-cultivo";
import { textoOrigen } from "./etiquetas";
import { ascendencia, linajes, type Linaje } from "./genealogia";
import { inicioHora } from "./historico";
import { formatoFecha } from "@/lib/fechas";
import { seCosecha } from "./tipo-cultivo";

export const MINIMO_COMPARAR = 2;
export const MAXIMO_COMPARAR = 4;

/**
 * La comparación vive en la subsección «Todos» de Cultivos, debajo de su cabecera, en el
 * ancla `#comparacion`. (/cultivos/comparar fue una subsección aparte hasta diciembre de
 * 2026; ahora redirige aquí conservando `ids`.)
 */
export const RUTA_COMPARAR = "/cultivos/todos";
export const ANCLA_COMPARACION = "comparacion";

/** Enlace a la comparación de unos cultivos (`/cultivos/todos?ids=1,2#comparacion`). */
export function enlaceComparar(ids: readonly number[]): string {
  return `${RUTA_COMPARAR}?ids=${ids.join(",")}#${ANCLA_COMPARACION}`;
}

/**
 * A dónde redirige la antigua /cultivos/comparar: a «Todos» con los mismos `ids` (tal cual
 * llegan, `?ids=1,2` o repetido) y al ancla de la comparación; sin ids, al formulario de las
 * casillas (`#comparar`).
 */
export function destinoComparar(ids: string | string[] | undefined): string {
  const lista = (Array.isArray(ids) ? ids : ids === undefined ? [] : [ids]).filter((v) => v !== "");
  if (lista.length === 0) return `${RUTA_COMPARAR}#comparar`;
  const consulta = lista.map((v) => `ids=${encodeURIComponent(v).replace(/%2C/gi, ",")}`).join("&");
  return `${RUTA_COMPARAR}?${consulta}#${ANCLA_COMPARACION}`;
}

export type PeticionComparar =
  /** Sin ids: la página enseña solo el formulario para elegir. */
  | { tipo: "vacia" }
  | { tipo: "valida"; ids: number[] }
  /** `ids`: los que sí se han leído (para dejarlos marcados al volver a elegir). */
  | { tipo: "invalida"; mensaje: string; ids: number[] };

/**
 * Lee `ids` de la dirección: `?ids=1,2,3` o repetido (`?ids=1&ids=2`, que es lo que manda
 * el formulario de casillas), o las dos cosas a la vez. Quita los repetidos y conserva el
 * orden. Tienen que quedar de dos a cuatro números de cultivo.
 */
export function leerIdsComparar(v: string | string[] | undefined): PeticionComparar {
  const trozos = (Array.isArray(v) ? v : v === undefined ? [] : [v])
    .flatMap((s) => s.split(","))
    .map((s) => s.trim())
    .filter(Boolean);
  if (trozos.length === 0) return { tipo: "vacia" };
  const malo = trozos.find((s) => !/^\d{1,9}$/.test(s) || Number(s) === 0);
  if (malo !== undefined) {
    return { tipo: "invalida", mensaje: `«${malo.slice(0, 20)}» no es un número de cultivo.`, ids: [] };
  }
  const ids = [...new Set(trozos.map(Number))];
  if (ids.length < MINIMO_COMPARAR) {
    return { tipo: "invalida", mensaje: "Para comparar hacen falta al menos dos cultivos distintos.", ids };
  }
  if (ids.length > MAXIMO_COMPARAR) {
    return {
      tipo: "invalida",
      mensaje: `Se pueden comparar como mucho ${MAXIMO_COMPARAR} cultivos a la vez, y has elegido ${ids.length}.`,
      ids,
    };
  }
  return { tipo: "valida", ids };
}

/** Medias de un día de cultivo. */
export interface MediaDiaria {
  /** Días de calendario desde el inicio del cultivo: 0 el día en que empieza. */
  dia: number;
  humedad: number | null;
  temperatura: number | null;
  co2: number | null;
}

const COLUMNA_HORA: Record<VariableClima, string> = {
  humedad: "humedad_pct",
  temperatura: "temperatura_c",
  co2: "co2_ppm",
};

/**
 * Medias diarias del clima de un cultivo, de su inicio a `hasta_s`, a partir de las horas
 * cerradas de `lecturas_hora` (la hora en curso aún no está resumida). Cada hora cuenta
 * en el día de calendario de `zona` en que empieza (la del inicio, en el día 0), y pesa
 * por sus minutos con dato. Solo salen los días con algún dato, en orden.
 */
export function mediasDiarias(
  cultivo: { estacion_id: number; inicio: number; id?: number },
  hasta_s: number,
  zona: string,
  db: DatabaseSync = dbCompartida(),
): MediaDiaria[] {
  const consulta = db.prepare(
    `SELECT hora, ${Object.values(COLUMNA_HORA)
      .map((c) => `${c}_media AS ${c}_media, ${c}_n AS ${c}_n`)
      .join(", ")}
       FROM lecturas_hora
      WHERE estacion_id = ? AND hora >= ? AND hora < ?
      ORDER BY hora`,
  );
  // Un cultivo trasladado: cada caja, durante su estancia. La hora en la que cae un
  // traslado cuenta entera en la caja de la que sale, y no en la de llegada.
  const filas = tramosCultivo(cultivo, cultivo.inicio, hasta_s, db).flatMap(
    (t, i) =>
      consulta.all(
        t.estacion_id,
        i === 0 ? inicioHora(t.desde_s) : inicioHora(t.desde_s + 3599),
        t.hasta_s,
      ) as Record<string, number | null>[],
  );

  const dias = new Map<number, Record<VariableClima, { suma: number; n: number }>>();
  for (const f of filas) {
    const dia = diasTranscurridos(cultivo.inicio, Math.max(cultivo.inicio, Number(f.hora)), zona);
    let d = dias.get(dia);
    if (!d) {
      d = { humedad: { suma: 0, n: 0 }, temperatura: { suma: 0, n: 0 }, co2: { suma: 0, n: 0 } };
      dias.set(dia, d);
    }
    for (const [v, c] of Object.entries(COLUMNA_HORA) as [VariableClima, string][]) {
      const media = f[`${c}_media`];
      const n = Number(f[`${c}_n`] ?? 0);
      if (media !== null && n > 0) {
        d[v].suma += media * n;
        d[v].n += n;
      }
    }
  }
  const media = (a: { suma: number; n: number }) => (a.n > 0 ? a.suma / a.n : null);
  return [...dias]
    .sort(([a], [b]) => a - b)
    .map(([dia, d]) => ({ dia, humedad: media(d.humedad), temperatura: media(d.temperatura), co2: media(d.co2) }))
    .filter((d) => d.humedad !== null || d.temperatura !== null || d.co2 !== null);
}

/** Días desde el inicio hasta la primera cosecha anotada (0 si fue el mismo día), o `null`. */
export function diasHastaPrimeraCosecha(
  cultivo: { id: number; inicio: number },
  zona: string,
  db: DatabaseSync = dbCompartida(),
): number | null {
  const f = db
    .prepare("SELECT MIN(ts) AS primera FROM anotaciones WHERE cultivo_id = ? AND tipo = 'cosecha' AND borrada_en IS NULL")
    .get(cultivo.id) as { primera: number | null };
  return f.primera === null ? null : diasTranscurridos(cultivo.inicio, Math.max(cultivo.inicio, f.primera), zona);
}

/** Una oleada de un cultivo comparado, con el día de cultivo de su primera cosecha (0 el del inicio). */
export interface OleadaComparada extends OleadaRendimiento {
  dia: number;
}

export interface CultivoComparado {
  cultivo: CultivoConTotales;
  /** Días de calendario del inicio al cierre, o a hoy si sigue en curso. */
  duracion_dias: number;
  primera_cosecha_dias: number | null;
  /** Estadísticas del clima de todo el cultivo (del inicio al cierre o a ahora). */
  clima: EstadisticasIntervalo;
  /** Lo que se salió de lo que admite su especie (src/lib/estres-cultivo.ts). */
  estres: EstresCultivo;
  medias: MediaDiaria[];
  /** De dónde viene, en una frase («Inoculado con «X»», «Lote: …»), o `null` si no lo dice. */
  origen: string | null;
  /** El primero de su cadena de origen y su lote externo (src/lib/genealogia.ts). */
  linaje: Linaje;
  /** Anotaciones de incidencia (contaminación, plagas, fallos). */
  incidencias: number;
  /** Lo cosechado por oleada (src/lib/cultivos.ts, `rendimiento`); «sin oleada», si la hay, al final. */
  oleadas: OleadaComparada[];
  /** Media de días entre oleadas numeradas, o `null` con menos de dos. */
  dias_entre_oleadas: number | null;
  /** Insumos, energía estimada, total y por kilo (src/lib/coste-cultivo.ts). */
  coste: CosteCultivo;
}

export type Comparacion =
  | { tipo: "valida"; cultivos: CultivoComparado[] }
  | { tipo: "invalida"; mensaje: string };

/** Cifras de cada cultivo pedido, en el orden pedido. Si alguno no existe, lo dice. */
export function compararCultivos(
  ids: number[],
  ahora_s: number,
  zona: string,
  db: DatabaseSync = dbCompartida(),
): Comparacion {
  const cultivos = ids.map((id) => ({ id, c: cultivoConTotales(id, db) }));
  const faltan = cultivos.filter((x) => x.c === null).map((x) => x.id);
  if (faltan.length > 0) {
    return {
      tipo: "invalida",
      mensaje:
        faltan.length === 1
          ? `No existe el cultivo n.º ${faltan[0]}: puede que se haya borrado.`
          : `No existen los cultivos n.º ${faltan.join(", ")}: puede que se hayan borrado.`,
    };
  }
  const linajeDe = linajes(db);
  const catalogo = catalogoEspecies(db);
  const fecha = formatoFecha("fecha", zona);
  const incidencias = db.prepare(
    "SELECT COUNT(*) AS n FROM anotaciones WHERE cultivo_id = ? AND tipo = 'incidencia' AND borrada_en IS NULL",
  );
  return {
    tipo: "valida",
    cultivos: cultivos.map(({ c }) => {
      const cultivo = c!;
      const hasta = Math.max(cultivo.inicio, cultivo.fin ?? Math.floor(ahora_s));
      const r = rendimiento(cultivo.id, zona, db, Math.floor(ahora_s))!;
      return {
        cultivo,
        duracion_dias: diasTranscurridos(cultivo.inicio, hasta, zona),
        primera_cosecha_dias: seCosecha(cultivo.tipo) ? diasHastaPrimeraCosecha(cultivo, zona, db) : null,
        clima: estadisticasCultivo(cultivo, cultivo.inicio, hasta, db),
        estres: estresCultivo(cultivo, listarAnotaciones(cultivo.id, db), ahora_s, zona, db, catalogo),
        // La hora en la que cae el cierre cuenta entera, como en las estadísticas.
        medias: mediasDiarias(cultivo, hasta, zona, db),
        origen: textoOrigen(cultivo, ascendencia(cultivo.id, db), fecha),
        linaje: linajeDe.get(cultivo.id) ?? { raiz: { id: cultivo.id, nombre: cultivo.nombre }, lote: null },
        incidencias: Number((incidencias.get(cultivo.id) as { n: number }).n),
        oleadas: r.oleadas.map((o) => ({ ...o, dia: diasTranscurridos(cultivo.inicio, Math.max(cultivo.inicio, o.primera), zona) })),
        dias_entre_oleadas: r.dias_entre_oleadas,
        coste: costeDelCultivo(cultivo.id, cultivo.cosechado_g, { zona, ahora_s: Math.floor(ahora_s), db }),
      };
    }),
  };
}

/** Las oleadas que salen en alguno de los cultivos: las numeradas en orden y «sin oleada» al final. */
export function oleadasComunes(cultivos: Pick<CultivoComparado, "oleadas">[]): (number | null)[] {
  const todas = new Set(cultivos.flatMap((c) => c.oleadas.map((o) => o.oleada)));
  const numeradas = [...todas].filter((o): o is number => o !== null).sort((a, b) => a - b);
  return todas.has(null) ? [...numeradas, null] : numeradas;
}

/**
 * Marcas del eje X de una gráfica de 0 a `maxDia` días: un paso de 1, 2, 5, 7, 10, 14, 30
 * o 60 días, el menor que deja como mucho `maxMarcas` marcas.
 */
export function marcasDias(maxDia: number, maxMarcas = 10): number[] {
  const tope = Math.max(1, Math.ceil(maxDia));
  const paso = [1, 2, 5, 7, 10, 14, 30, 60].find((p) => Math.floor(tope / p) + 1 <= maxMarcas) ?? Math.ceil(tope / maxMarcas);
  const marcas: number[] = [];
  for (let d = 0; d <= tope; d += paso) marcas.push(d);
  return marcas;
}
