// Lo que se repite en la actividad, junto: las entradas seguidas de la misma caja y la misma
// causa (una alerta, los eventos que la provocan y su resolución) se enseñan como una, con
// cuántas veces ha pasado y cuándo fue la última, y se despliegan para verlas todas.
//
// Es solo presentación (/actividad y «Lo último» del panel): agrupa lo que ya ha dado
// src/lib/centro-actividad.ts, sin tocar la base, el CSV ni la API. La causa de cada entrada
// la pone esa consulta (`causa`); lo que no la tiene (una nota, una tarea) nunca se junta.
//
// La página se corta cada 50 entradas, así que un grupo puede quedar partido: cada parte
// cuenta solo lo suyo y lleva `sigue` o `viene` para decirlo.

import type { EntradaActividad } from "./centro-actividad";

export interface GrupoActividad {
  /** La de su entrada más antigua: no cambia cuando llega otra más. */
  clave: string;
  /** De la más reciente a la más antigua, como en la lista. Una sola si no se repite. */
  entradas: EntradaActividad[];
  /** La que da el nombre: la última alerta o, sin ninguna, la última vez que pasó. */
  principal: EntradaActividad;
  /**
   * Cuántas veces ha pasado. La alerta, sus eventos y su resolución cuentan lo mismo cada uno a
   * su manera: es la mayor de esas cuentas, no la suma (una alerta con su resolución es una vez).
   */
  veces: number;
  /** Cuándo pasó por última vez (segundos Unix), sin contar la resolución. */
  ultima: number;
  /** Lo último del grupo es que se resolvió. */
  resuelto: boolean;
  gravedad: EntradaActividad["gravedad"];
  importante: boolean;
  /** Hay más de lo mismo en la página siguiente (más antigua). */
  sigue: boolean;
  /** Hay más de lo mismo en la página anterior (más reciente). */
  viene: boolean;
}

/** ¿Son lo mismo, en la misma caja? Sin causa o sin caja, no. */
export function mismaCausa(a: EntradaActividad, b: EntradaActividad): boolean {
  return a.causa !== null && a.causa === b.causa && a.estacion !== null && a.estacion.id === b.estacion?.id;
}

const GRAVEDADES: readonly EntradaActividad["gravedad"][] = ["info", "aviso", "grave"];

function componer(entradas: EntradaActividad[]): GrupoActividad {
  const cuentas = new Map<string, number>();
  for (const e of entradas) {
    const que = `${e.tipo === "alerta" || e.tipo === "alerta_resuelta" ? "alerta" : "evento"}:${e.fin}`;
    cuentas.set(que, (cuentas.get(que) ?? 0) + 1);
  }
  const ultimaVez = entradas.find((e) => !e.fin) ?? entradas[0];
  return {
    clave: entradas[entradas.length - 1].clave,
    entradas,
    principal: entradas.find((e) => e.tipo === "alerta") ?? ultimaVez,
    veces: Math.max(...cuentas.values()),
    ultima: ultimaVez.ts,
    resuelto: entradas[0].fin,
    gravedad: GRAVEDADES[Math.max(...entradas.map((e) => GRAVEDADES.indexOf(e.gravedad)))],
    importante: entradas.some((e) => e.importante),
    sigue: false,
    viene: false,
  };
}

/**
 * Junta las entradas seguidas (ya ordenadas) de la misma causa y caja; un cambio de causa o de
 * caja, aunque sea por una entrada suelta en medio, corta el grupo. `anterior` y `siguiente`
 * son las entradas que quedan justo fuera de la página, si las hay: con ellas se sabe si el
 * primer o el último grupo está partido.
 */
export function agruparRepetidas(
  entradas: readonly EntradaActividad[],
  fuera: { anterior?: EntradaActividad | null; siguiente?: EntradaActividad | null } = {},
): GrupoActividad[] {
  const tramos: EntradaActividad[][] = [];
  for (const e of entradas) {
    const tramo = tramos[tramos.length - 1];
    if (tramo && mismaCausa(tramo[0], e)) tramo.push(e);
    else tramos.push([e]);
  }
  const grupos = tramos.map(componer);
  const primero = grupos[0];
  const ultimo = grupos[grupos.length - 1];
  if (primero && fuera.anterior) primero.viene = mismaCausa(fuera.anterior, primero.entradas[0]);
  if (ultimo && fuera.siguiente) ultimo.sigue = mismaCausa(ultimo.entradas[0], fuera.siguiente);
  return grupos;
}

/** El título de un grupo: el de su entrada, sin el «una y otra vez» que ya dice la cuenta. */
export function tituloGrupo(g: GrupoActividad): string {
  return g.veces > 1 ? g.principal.texto.replace(/ una y otra vez$/, "") : g.principal.texto;
}

/** «Sigue en la página siguiente», si el grupo está partido; `null` si está entero. */
export function textoCorte(g: GrupoActividad): string | null {
  if (g.viene && g.sigue) return "Viene de la página anterior y sigue en la siguiente";
  if (g.viene) return "Viene de la página anterior";
  return g.sigue ? "Sigue en la página siguiente" : null;
}
