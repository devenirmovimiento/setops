// El tablero de cultivos por fase (`/flujo`, vista «Tablero»): una columna por clase de fase
// con una tarjeta por cultivo en curso. La clase la lleva cada fase de la receta
// (src/lib/clase-fase.ts): aquí no se mira cómo se llama.
//
// Los títulos salen del vocabulario de los cultivos que hay (`vocabularioComun`): si todos son
// setas, «Incubación», «Fructificación», «Reposo» y «Cosechado»; si todos son plantas,
// «Germinación», «Vegetativo»…; con tipos mezclados, los genéricos («Arranque»,
// «Crecimiento», «Producción»…), en un solo juego de columnas. Están las columnas habituales de
// esos tipos (`CLASES_HABITUALES`) y las que algún cultivo use o pueda usar con su receta.
//
// Cambiar de columna es cambiar de fase, y es lo mismo que mover el cultivo a otro paso de su
// flujo (`cambiarFase`, src/lib/flujo.ts): cada tarjeta sabe a qué fase de su receta va si se
// suelta en cada columna (`destinos`), y lleva todas las fases a las que se puede pasar para el
// «Pasar a…» sin arrastrar (`opciones`). Sin JavaScript, el «Pasar a…» envía `destino`
// («<receta>#<fase>», `partirDestino`) a la misma acción que el arrastre.

//
// Sin base de datos ni Node: lo importa también el «Pasar a…» del navegador (pasar-a-fase.tsx).
// La página lo arma con `tableroDeFlujo(flujoDeCultivos(…))`.

import type { CultivoEnFlujo, Flujo } from "./flujo";
import { CLASES_FASE, type ClaseFase } from "./clase-fase";
import type { Receta } from "./recetas";
import { CLASES_HABITUALES, TIPO_POR_DEFECTO, vocabularioComun, type NombreClase } from "./tipo-cultivo";

/** Cada columna es una clase de fase. */
export type IdColumna = ClaseFase;

export interface ColumnaTablero {
  id: IdColumna;
  titulo: string;
  /** Qué fases caen en ella, para la ayuda de la columna. */
  explicacion: string;
}

/** Una fase a la que se puede pasar un cultivo. */
export interface DestinoTablero {
  recetaId: string;
  recetaNombre: string;
  indice: number;
  fase: string;
  columna: IdColumna;
  /** Cómo se llama esa columna en el tablero, para el «Pasar a…». */
  titulo: string;
  /** Su fase actual tiene transición a esta en la receta: pasar a ella sigue el flujo. */
  sigue: boolean;
}

export interface TarjetaTablero {
  cultivo: CultivoEnFlujo;
  /** La receta que sigue, o `null` si ninguna (o una que ya no existe). */
  receta: { id: string; nombre: string } | null;
  /** La fase de su receta en la que está, o `null` si todavía en ninguna. */
  fase: { indice: number; nombre: string } | null;
  /** Índices de las fases a las que lleva la suya (las que «siguen la receta»). */
  siguientes: number[];
  /** A qué fase de su receta pasa si se suelta en cada columna; sin entrada, esa columna no lo admite. */
  destinos: Partial<Record<IdColumna, DestinoTablero>>;
  /** Las fases a las que puede pasar con «Pasar a…»: las de su receta o, sin receta, las de todas. */
  opciones: DestinoTablero[];
}

export interface Tablero {
  /** Las que tocan a los cultivos que hay (ver arriba), en el orden de `CLASES_FASE`. */
  columnas: (ColumnaTablero & { tarjetas: TarjetaTablero[] })[];
  /** Los que no están en ninguna fase de receta: sin receta, o con receta y aún en ninguna fase. */
  sinFase: TarjetaTablero[];
  /** Cuántos cultivos en curso hay en total. */
  total: number;
}

type NombresClases = Record<ClaseFase, NombreClase>;

/** Las fases de una receta como destinos, sabiendo desde qué fase se sale. */
function destinosDeReceta(receta: Receta, actual: number | null, nombres: NombresClases): DestinoTablero[] {
  const siguientes = new Set(actual === null ? [] : receta.transiciones.filter((t) => t.desde === actual).map((t) => t.a));
  return receta.fases.map((f, indice) => ({
    recetaId: receta.id,
    recetaNombre: receta.nombre,
    indice,
    fase: f.nombre,
    columna: f.clase,
    titulo: nombres[f.clase].titulo,
    sigue: siguientes.has(indice),
  }));
}

/**
 * La fase a la que va un cultivo si se suelta en una columna: de las de su receta en esa
 * columna (sin contar la suya), la que sigue el flujo; si ninguna, la primera por delante de
 * la suya; si tampoco, la primera.
 */
export function elegirDestino(candidatas: DestinoTablero[], actual: number | null): DestinoTablero | undefined {
  const otras = candidatas.filter((d) => d.indice !== actual);
  return otras.find((d) => d.sigue) ?? otras.find((d) => actual !== null && d.indice > actual) ?? otras[0];
}

function tarjeta(
  cultivo: CultivoEnFlujo,
  receta: Receta | null,
  actual: number | null,
  recetas: Receta[],
  nombres: NombresClases,
): TarjetaTablero {
  const propias = receta ? destinosDeReceta(receta, actual, nombres) : [];
  const destinos: Partial<Record<IdColumna, DestinoTablero>> = {};
  for (const clase of CLASES_FASE) {
    const d = elegirDestino(
      propias.filter((x) => x.columna === clase),
      actual,
    );
    if (d) destinos[clase] = d;
  }
  return {
    cultivo,
    receta: receta ? { id: receta.id, nombre: receta.nombre } : null,
    fase: receta && actual !== null ? { indice: actual, nombre: receta.fases[actual].nombre } : null,
    siguientes: propias.filter((d) => d.sigue).map((d) => d.indice),
    destinos,
    opciones: receta ? propias.filter((d) => d.indice !== actual) : recetas.flatMap((r) => destinosDeReceta(r, null, nombres)),
  };
}

/** El tablero a partir del flujo de los cultivos (`flujoDeCultivos`). */
export function tableroDeFlujo(flujo: Flujo): Tablero {
  const recetas = flujo.carriles.map((c) => c.receta);
  const enCurso = [...flujo.carriles.flatMap((c) => [...c.nodos.flatMap((n) => n.cultivos), ...c.sinFase]), ...flujo.sinReceta];
  const tipos = [...new Set(enCurso.map((c) => c.tipo ?? TIPO_POR_DEFECTO))];
  const nombres = vocabularioComun(tipos).fases;
  const columnas = CLASES_FASE.map((id) => ({ id, ...nombres[id], tarjetas: [] as TarjetaTablero[] }));
  const porId = new Map(columnas.map((c) => [c.id, c]));
  const sinFase: TarjetaTablero[] = [];
  let total = 0;
  for (const carril of flujo.carriles) {
    for (const nodo of carril.nodos) {
      const col = porId.get(carril.receta.fases[nodo.indice].clase)!;
      for (const c of nodo.cultivos) col.tarjetas.push(tarjeta(c, carril.receta, nodo.indice, recetas, nombres));
      total += nodo.cultivos.length;
    }
    for (const c of carril.sinFase) sinFase.push(tarjeta(c, carril.receta, null, recetas, nombres));
    total += carril.sinFase.length;
  }
  for (const c of flujo.sinReceta) sinFase.push(tarjeta(c, null, null, recetas, nombres));
  total += flujo.sinReceta.length;
  // Dentro de cada columna, los más avanzados en su cultivo primero; a igualdad, por nombre.
  const orden = (a: TarjetaTablero, b: TarjetaTablero) => b.cultivo.dia - a.cultivo.dia || a.cultivo.nombre.localeCompare(b.cultivo.nombre, "es");
  for (const c of columnas) c.tarjetas.sort(orden);
  sinFase.sort(orden);
  const visibles = new Set<ClaseFase>((tipos.length > 0 ? tipos : [TIPO_POR_DEFECTO]).flatMap((t) => CLASES_HABITUALES[t]));
  for (const c of columnas) {
    if (c.tarjetas.length > 0) visibles.add(c.id);
    for (const t of [...c.tarjetas, ...sinFase]) for (const id of CLASES_FASE) if (t.destinos[id]) visibles.add(id);
  }
  return { columnas: columnas.filter((c) => visibles.has(c.id)), sinFase, total };
}

/** Cuántas tarjetas enseña de entrada una columna (o «Sin fase»); las demás, con «Ver N más». */
export const TOPE_COLUMNA = 8;

/** Una lista del tablero que se puede desplegar entera: una columna o la de los que no tienen fase. */
export type IdLista = IdColumna | "sin-fase";

/** Las listas que `?completa=` pide enteras (repetible). Lo que no es una lista se ignora. */
export function leerCompletas(valor: string | string[] | undefined): ReadonlySet<IdLista> {
  const ids: readonly IdLista[] = [...CLASES_FASE, "sin-fase"];
  const pedidas = [valor].flat();
  return new Set(ids.filter((id) => pedidas.includes(id)));
}

/** El valor de una opción de «Pasar a…»: «<receta>#<fase>». */
export function valorDestino(d: Pick<DestinoTablero, "recetaId" | "indice">): string {
  return `${d.recetaId}#${d.indice}`;
}

/** Lo contrario de `valorDestino`; `null` si no tiene esa forma. */
export function partirDestino(valor: string): { receta: string; fase: number } | null {
  const corte = valor.lastIndexOf("#");
  if (corte <= 0) return null;
  const fase = Number(valor.slice(corte + 1));
  if (!Number.isInteger(fase) || fase < 0) return null;
  return { receta: valor.slice(0, corte), fase };
}
