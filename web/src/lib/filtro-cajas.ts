// El filtro común de las listas que juntan cosas de muchas cajas (/cultivos, el tablero de
// /flujo, /tareas y las alertas activas): por caja (`?caja=<id>`), por zona (`?zona=<id>`, ver
// zonas.ts) y por texto (`?q=`). Los mismos parámetros que /actividad y /calendario, así que un
// enlace filtrado se entiende igual en todas. Lo pinta `BarraFiltroCajas`
// (componentes/filtro-cajas.tsx). Una caja o una zona que ya no existe se ignora: una dirección
// antigua no deja la lista vacía.
//
// Sin React: lo prueba tests/filtro-cajas.test.ts.

import type { Estacion } from "./estaciones";
import { normalizar, type ParametrosPagina } from "./tabla";
import { filtrarPorZona, leerFiltroZona, valorFiltroZona, type FiltroZona, type Zona } from "./zonas";

type Caja = Pick<Estacion, "id" | "zona_id">;

export interface FiltroCajas {
  /** El id de la caja elegida, o `null` si todas. */
  caja: number | null;
  zona: FiltroZona;
  texto: string;
  /** Las cajas que pasan los dos filtros; `null` si no se filtra ni por caja ni por zona. */
  cajas: ReadonlySet<number> | null;
}

/** Los parámetros de la dirección que son de este filtro. */
export const PARAMETROS_FILTRO_CAJAS = ["caja", "zona", "q"] as const;

/** Lo más largo que se busca. */
export const TEXTO_MAXIMO_FILTRO = 100;

const uno = (v: string | string[] | undefined): string => (Array.isArray(v) ? v[0] : v) ?? "";

export function leerFiltroCajas(parametros: ParametrosPagina, estaciones: readonly Caja[], zonas: readonly Zona[]): FiltroCajas {
  const pedida = uno(parametros.caja);
  const caja = /^\d{1,9}$/.test(pedida) ? (estaciones.find((e) => e.id === Number(pedida))?.id ?? null) : null;
  const zona = leerFiltroZona(parametros.zona, zonas);
  const texto = uno(parametros.q).trim().replace(/\s+/g, " ").slice(0, TEXTO_MAXIMO_FILTRO).trim();
  const cajas =
    caja === null && zona.tipo === "todas"
      ? null
      : new Set(
          filtrarPorZona(estaciones, zona)
            .filter((e) => caja === null || e.id === caja)
            .map((e) => e.id),
        );
  return { caja, zona, texto, cajas };
}

export function hayFiltroCajas(f: FiltroCajas): boolean {
  return f.cajas !== null || f.texto !== "";
}

/**
 * ¿Pasa el filtro algo de la caja `cajaId` (`null`: de ninguna) con esos textos? El texto busca
 * todas sus palabras, sin tildes ni mayúsculas. Lo que no es de ninguna caja no pasa un filtro
 * por caja ni por zona, tampoco «Sin zona», que son las cajas que no tienen.
 */
export function pasaFiltroCajas(f: FiltroCajas, cajaId: number | null, textos: readonly (string | null | undefined)[]): boolean {
  if (f.cajas !== null && (cajaId === null || !f.cajas.has(cajaId))) return false;
  if (f.texto === "") return true;
  const todo = normalizar(textos.filter(Boolean).join(" "));
  return normalizar(f.texto)
    .split(" ")
    .every((palabra) => todo.includes(palabra));
}

/** Los parámetros del filtro para un enlace que lo conserve (solo lo que filtra de verdad). */
export function parametrosFiltroCajas(f: FiltroCajas): Record<(typeof PARAMETROS_FILTRO_CAJAS)[number], string | undefined> {
  return {
    caja: f.caja === null ? undefined : String(f.caja),
    zona: valorFiltroZona(f.zona) ?? undefined,
    q: f.texto || undefined,
  };
}

/** Los parámetros de la página sin los de `claves`: lo que conserva la barra, o un enlace que los cambia. */
export function sinParametros(parametros: ParametrosPagina, claves: readonly string[]): ParametrosPagina {
  return Object.fromEntries(Object.entries(parametros).filter(([clave]) => !claves.includes(clave)));
}
