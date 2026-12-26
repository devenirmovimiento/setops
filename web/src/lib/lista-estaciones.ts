// «Estaciones» (src/app/estaciones/page.tsx) en tarjetas o en tabla, y lo que se hace con las
// cajas elegidas en la tabla (compararlas, verlas en las gráficas, y las acciones en lote). Sin React y sin base de
// datos: también lo usa el navegador (componentes/seleccion-cajas.tsx) y lo prueba
// tests/lista-estaciones.test.ts.

import { ACCIONES_LOTE, hrefLote } from "./acciones-lote";
import { ANCLA_COMPARAR_CAJAS, MAXIMO_CAJAS, MINIMO_CAJAS, PARAMETRO_CAJAS } from "./comparar-cajas";
import { MAX_CAJAS_REJILLA } from "./explorador";
import type { ParametrosPagina } from "./tabla";
import { enlaceCon } from "./vista";

export type FormaLista = "tarjetas" | "tabla";

/** Parámetro de la dirección con la forma elegida (`?ver=tabla`). */
export const PARAMETRO_FORMA = "ver";
/** Cookie de preferencia con la forma elegida en este dispositivo. */
export const COOKIE_FORMA = "setops_estaciones_forma";
/** Con más cajas que estas, la página parte en tabla si nadie ha elegido. */
export const UMBRAL_TABLA = 8;

function unaForma(valor: unknown): FormaLista | null {
  const v = Array.isArray(valor) ? valor[0] : valor;
  return v === "tarjetas" || v === "tabla" ? v : null;
}

/**
 * La forma con la que se pinta: la de la dirección (alguien acaba de elegirla), la recordada en
 * la cookie o, si nadie ha elegido, tabla con más de `UMBRAL_TABLA` cajas. `cajas` son todas las
 * dadas de alta, no las de la zona que se mira: filtrar no cambia de forma.
 */
export function leerForma(parametro: unknown, cookie: unknown, cajas: number): { forma: FormaLista; elegida: boolean } {
  const pedida = unaForma(parametro);
  if (pedida) return { forma: pedida, elegida: true };
  return { forma: unaForma(cookie) ?? (cajas > UMBRAL_TABLA ? "tabla" : "tarjetas"), elegida: false };
}

/** Lo que se puede hacer con las cajas elegidas: un enlace a otra página con sus ids. */
export interface AccionSeleccion {
  id: string;
  texto: string;
  minimo: number;
  maximo: number;
  /** Para qué son esos límites, dentro de una frase: «comparar», «verlas en las gráficas». */
  para: string;
  href: (ids: readonly number[], donde: DondeSeElige) => string;
}

/** Dónde se están eligiendo: para volver a la misma tabla. */
export interface DondeSeElige {
  parametros: ParametrosPagina;
  /** Los ids de las cajas que pasan el filtro de zona de la página, en su orden. */
  aLaVista: readonly number[];
}

/**
 * Las acciones de la barra de selección, en su orden. Otra que solo lleve a una página se añade
 * aquí; la que haga algo por sí misma va como `children` de `BarraSeleccion`.
 */
export const ACCIONES_SELECCION: readonly AccionSeleccion[] = [
  {
    id: "comparar",
    texto: "Comparar",
    minimo: MINIMO_CAJAS,
    maximo: MAXIMO_CAJAS,
    para: "comparar",
    // La misma tabla, con su orden y sus filtros, y la comparación debajo. La zona solo se
    // conserva si están todas en ella: la página compara las cajas de la zona que se mira.
    href: (ids, { parametros, aLaVista }) =>
      enlaceCon(
        "/estaciones",
        {
          ...parametros,
          zona: ids.every((id) => aLaVista.includes(id)) ? parametros.zona : undefined,
          [PARAMETRO_CAJAS]: ids.join(","),
        },
        ANCLA_COMPARAR_CAJAS,
      ),
  },
  {
    id: "graficas",
    texto: "Ver en gráficas",
    minimo: 1,
    // Hasta seis, superpuestas; con más, el explorador las abre en «Comparar cajas».
    maximo: MAX_CAJAS_REJILLA,
    para: "verlas en las gráficas",
    href: (ids) => enlaceCon("/graficas", { e: ids.join(",") }),
  },
  // Las que cambian algo llevan a su confirmación (src/lib/lotes.ts): aquí no se escribe nada.
  ...ACCIONES_LOTE.map((a) => ({
    id: a.id,
    texto: a.texto,
    minimo: 1,
    maximo: Number.POSITIVE_INFINITY,
    para: a.texto.toLowerCase(),
    href: (ids: readonly number[]) => hrefLote(a.id, ids),
  })),
];

/** Si con `n` cajas elegidas se puede hacer eso; si no, por qué. */
export function motivoAccion(accion: Pick<AccionSeleccion, "minimo" | "maximo" | "para">, n: number): string | null {
  if (n < accion.minimo) return `Para ${accion.para} hacen falta al menos ${accion.minimo}.`;
  if (n > accion.maximo) return `Para ${accion.para}, como mucho ${accion.maximo}.`;
  return null;
}

/** «1 caja elegida», «3 cajas elegidas»; con las que no se ven en esta página, dicho. */
export function textoSeleccion(n: number, fueraDeLaPagina = 0): string {
  const base = n === 1 ? "1 caja elegida" : `${n} cajas elegidas`;
  return fueraDeLaPagina > 0 ? `${base} (${fueraDeLaPagina} fuera de esta página)` : base;
}
