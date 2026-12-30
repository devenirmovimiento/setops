// Informe de un cultivo (/cultivos/<id>/informe): todo lo que se quiere guardar de él al
// cerrarlo, en una página para imprimir o guardar como PDF. Junta lo que ya calculan otras
// piezas: la ficha y el origen (src/lib/genealogia.ts), las cosechas por oleada
// (`rendimiento`), el clima por fase (`climaCultivo`) y las medias diarias para las gráficas
// (src/lib/comparar.ts), la línea de vida, las incidencias y las notas destacadas del diario,
// una selección de fotos (la galería, src/lib/diario.ts), los insumos y la energía
// (src/lib/inventario.ts y src/lib/actividad-datos.ts) y la valoración escrita al cerrarlo.
// Sin React: lo usan la página y los tests.

import type { DatabaseSync } from "node:sqlite";
import { consumoDeCultivo, leerPrecioKwh } from "./actividad-datos";
import { costeCultivo, type CosteCultivo } from "./coste-cultivo";
import { textoMedida } from "./cosecha";
import { HECHOS_PLANTA, hechoDeEtiquetas, tieneHechos } from "./hechos-planta";
import { mediasDiarias, type MediaDiaria } from "./comparar";
import {
  cultivoConTotales,
  diasTranscurridos,
  estanciasDe,
  rendimiento,
  type AnotacionConEtiquetas,
  type CultivoConTotales,
  type EstanciaConNombre,
  type Rendimiento,
} from "./cultivos";
import { db as dbCompartida } from "./db";
import { etiquetasDe, galeriaDeCultivo, type FotoGaleria } from "./diario";
import { portadaDeCultivo, type FotoPortada } from "./fotos";
import { catalogoEspecies } from "./especies-propias";
import { climaCultivo, type ClimaCultivo } from "./estadisticas";
import { estresCultivo, tieneConQueComparar, type EstresCultivo } from "./estres-cultivo";
import { textoOrigen } from "./etiquetas";
import { ascendencia } from "./genealogia";
import { costeDeCultivo, type CosteDeCultivo } from "./inventario";
import { partirTextoFase } from "./nombre-fase";
import type { ConsumoCultivo } from "./actividad";
import { formatoFecha } from "@/lib/fechas";
import { seCosecha, vocabulario } from "./tipo-cultivo";

/** Fotos que entran en el informe, como mucho. */
export const FOTOS_EN_INFORME = 8;
/** Notas destacadas, como mucho. */
export const NOTAS_EN_INFORME = 8;

export interface EntradaCronologia {
  ts: number;
  tipo: "inicio" | "fase" | "traslado" | "cosecha" | "incidencia" | "hecho" | "cierre";
  texto: string;
  /** En un `hecho` de una planta de colección (src/lib/hechos-planta.ts), cuál: «Floración», «Poda»… */
  hecho?: string;
}

export interface InformeCultivo {
  cultivo: CultivoConTotales;
  /** Cerrado; si no, el informe es provisional (hasta hoy). */
  cerrado: boolean;
  /** Días de calendario del inicio al cierre (o a hoy). */
  duracion_dias: number;
  /** Las cajas por las que pasó, en orden. */
  estancias: EstanciaConNombre[];
  /** «Inoculado con «X»», «Lote: …», o `null`. */
  origen: string | null;
  rendimiento: Rendimiento;
  clima: ClimaCultivo;
  /** Lo que se salió de lo que admite su especie (src/lib/estres-cultivo.ts); `null` si no dice ningún límite. */
  estres: EstresCultivo | null;
  /** Medias de cada día de cultivo, para las gráficas. */
  medias: MediaDiaria[];
  /** Lo que pasó, por orden: inicio, cambios de fase, traslados, cosechas, incidencias y cierre. */
  cronologia: EntradaCronologia[];
  incidencias: AnotacionConEtiquetas[];
  destacadas: AnotacionConEtiquetas[];
  /** La foto de portada (la elegida o la más reciente), arriba del informe; `null` sin fotos. */
  portada: FotoPortada | null;
  /** La selección de fotos, de la más antigua a la más reciente, y cuántas hay en total. */
  fotos: FotoGaleria[];
  total_fotos: number;
  insumos: CosteDeCultivo;
  /** La energía y el agua que le tocan (con el precio del kWh, su coste); `null` sin datos. */
  consumo: ConsumoCultivo | null;
  /** Total y por kilo, con la misma cuenta que el resumen y la comparación (src/lib/coste-cultivo.ts). */
  coste: CosteCultivo;
}

/**
 * Hasta `n` elementos repartidos a lo largo de la lista, con el primero y el último: para las
 * fotos de un cultivo, una muestra de toda su vida y no solo del principio.
 */
export function repartir<T>(lista: readonly T[], n: number): T[] {
  if (n <= 0) return [];
  if (lista.length <= n) return [...lista];
  if (n === 1) return [lista[lista.length - 1]];
  const indices = new Set<number>();
  for (let i = 0; i < n; i++) indices.add(Math.round((i * (lista.length - 1)) / (n - 1)));
  return [...indices].sort((a, b) => a - b).map((i) => lista[i]);
}

/**
 * Las notas que merecen ir en el informe: las que tienen etiquetas o fotos (alguien las marcó
 * o las documentó) y, si no hay ninguna así, las más largas. Por orden de fecha.
 */
export function notasDestacadas(
  notas: readonly AnotacionConEtiquetas[],
  conFoto: ReadonlySet<number>,
  maximo = NOTAS_EN_INFORME,
): AnotacionConEtiquetas[] {
  const marcadas = notas.filter((a) => a.etiquetas.length > 0 || conFoto.has(a.id));
  const elegidas =
    marcadas.length > 0
      ? repartir([...marcadas].sort((a, b) => a.ts - b.ts || a.id - b.id), maximo)
      : [...notas]
          .filter((a) => a.texto.trim().length > 0)
          .sort((a, b) => b.texto.length - a.texto.length || a.ts - b.ts)
          .slice(0, Math.min(3, maximo));
  return elegidas.sort((a, b) => a.ts - b.ts || a.id - b.id);
}

/** El informe de un cultivo; `null` si no existe. */
export function informeCultivo(
  id: number,
  ahora_s: number,
  zona: string,
  db: DatabaseSync = dbCompartida(),
): InformeCultivo | null {
  const cultivo = cultivoConTotales(id, db);
  if (!cultivo) return null;
  const hasta = cultivo.fin ?? ahora_s;
  const catalogo = catalogoEspecies(db);
  const estancias = estanciasDe(id, db);
  const anotaciones = (
    db
      .prepare("SELECT * FROM anotaciones WHERE cultivo_id = ? AND borrada_en IS NULL ORDER BY ts, id")
      .all(id) as unknown as Omit<AnotacionConEtiquetas, "etiquetas">[]
  ).map((a) => ({ ...a, ts: Number(a.ts), id: Number(a.id) }));
  const etiquetas = etiquetasDe(anotaciones.map((a) => a.id), db);
  const conEtiquetas: AnotacionConEtiquetas[] = anotaciones.map((a) => ({ ...a, etiquetas: etiquetas.get(a.id) ?? [] }));
  const galeria = galeriaDeCultivo(cultivo, zona, ahora_s, db, { conClima: false });
  const conFoto = new Set(galeria.fotos.map((f) => f.anotacion_id));
  const fecha = formatoFecha("fecha", zona);

  const cronologia: EntradaCronologia[] = [
    { ts: cultivo.inicio, tipo: "inicio", texto: `Empieza en ${estancias[0]?.estacion_nombre ?? cultivo.estacion_nombre}` },
  ];
  for (const a of conEtiquetas) {
    if (a.tipo === "fase") cronologia.push({ ts: a.ts, tipo: "fase", texto: `Pasa a «${partirTextoFase(a.texto, "otra fase").nombre}»` });
    // Lo que le pasa a una planta de colección: sus floraciones, trasplantes, podas y divisiones.
    const hecho = a.tipo === "nota" && tieneHechos(cultivo.tipo) ? hechoDeEtiquetas(a.etiquetas) : null;
    if (hecho) cronologia.push({ ts: a.ts, tipo: "hecho", texto: a.texto, hecho: HECHOS_PLANTA[hecho].nombre });
    // Las cosechas, solo en lo que se cosecha.
    if (a.tipo === "cosecha" && seCosecha(cultivo.tipo)) {
      const medida = textoMedida(a, (g) => `${g.toLocaleString("es-ES")} g`);
      cronologia.push({
        ts: a.ts,
        tipo: "cosecha",
        texto: `Cosecha${a.oleada !== null ? `, ${vocabulario(cultivo.tipo).tanda.singular} ${a.oleada}` : ""}${medida ? `: ${medida}` : ""}`,
      });
    }
    if (a.tipo === "incidencia") cronologia.push({ ts: a.ts, tipo: "incidencia", texto: a.texto });
  }
  for (const e of estancias.slice(1)) {
    cronologia.push({ ts: e.desde, tipo: "traslado", texto: `Se traslada a ${e.estacion_nombre}` });
  }
  if (cultivo.fin !== null) cronologia.push({ ts: cultivo.fin, tipo: "cierre", texto: "Se cierra" });
  const orden = { inicio: 0, traslado: 1, fase: 2, cosecha: 3, hecho: 3, incidencia: 4, cierre: 5 } as const;
  cronologia.sort((a, b) => a.ts - b.ts || orden[a.tipo] - orden[b.tipo]);

  // La energía y el agua estimadas: solo si hay algo (sin actividad guardada, no se dice nada).
  let consumo: ConsumoCultivo | null = null;
  try {
    const c = consumoDeCultivo(id, { zona, ahora_s, db });
    consumo = c.energia_kwh !== null || c.agua_l !== null ? { ...c, coste: leerPrecioKwh(db) === null ? null : c.coste } : null;
  } catch (e) {
    console.error(`[setops] No se pudo calcular el consumo del cultivo ${id}: ${(e as Error).message}`);
  }

  const insumos = costeDeCultivo(id, db);
  return {
    cultivo,
    cerrado: cultivo.fin !== null,
    duracion_dias: diasTranscurridos(cultivo.inicio, hasta, zona),
    estancias,
    origen: textoOrigen(cultivo, ascendencia(id, db), fecha),
    rendimiento: rendimiento(id, zona, db, ahora_s)!,
    clima: climaCultivo(cultivo, conEtiquetas, ahora_s, db),
    estres: tieneConQueComparar(cultivo, catalogo) ? estresCultivo(cultivo, conEtiquetas, ahora_s, zona, db, catalogo) : null,
    medias: mediasDiarias(cultivo, hasta, zona, db),
    cronologia,
    incidencias: conEtiquetas.filter((a) => a.tipo === "incidencia"),
    destacadas: notasDestacadas(conEtiquetas.filter((a) => a.tipo === "nota"), conFoto),
    portada: portadaDeCultivo(id, db),
    fotos: repartir(galeria.fotos, FOTOS_EN_INFORME),
    total_fotos: galeria.fotos.length,
    insumos,
    consumo,
    coste: costeCultivo({ insumos, energia: consumo?.coste ?? null, gramos: cultivo.cosechado_g }),
  };
}
