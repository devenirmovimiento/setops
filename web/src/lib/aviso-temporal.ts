// Avisos temporales: el mensaje corto que sale abajo tras una acción («Tarea borrada.
// Deshacer», «Hecha: «Regar». Deshacer») y se va solo a los pocos segundos (src/app/componentes/aviso-temporal.tsx).
//
// El aviso viaja en una cookie de vida muy corta que pone la acción de servidor y lee el
// layout al repintar: así sale igual con JavaScript (la acción repinta la página) que sin
// él (el formulario recarga la página), y el botón «Deshacer» es un formulario más. La
// cookie caduca sola; no guarda nada que no esté ya en la base.
//
// Sin dependencias de React ni de Next: lo usan el componente (cliente), el layout, las
// acciones y los tests.

import { esTipoPapelera, type TipoPapelera } from "./papelera-tipos";

export const COOKIE_AVISO = "setops_aviso";
/** Lo que se ve un aviso antes de irse solo. */
export const DURACION_AVISO_MS = 8_000;
/** Vida de la cookie: algo más que el aviso, para que llegue a pintarse tras la acción. */
export const DURACION_COOKIE_AVISO_S = 10;
/** Tope del texto de un aviso: es una frase, no un párrafo. */
export const LARGO_AVISO = 200;

export interface AvisoTemporal {
  texto: string;
  /** Milisegundos Unix en que se creó: distingue un aviso del siguiente aunque digan lo mismo. */
  marca: number;
  /** Algo ha ido mal (no se pudo recuperar): se pinta como error. */
  error?: boolean;
  /** Lo que se puede deshacer desde el aviso: ver `DeshacerAviso`. */
  deshacer?: DeshacerAviso;
}

/**
 * Lo que deshace el «Deshacer» de un aviso: sacar de la papelera lo que se acaba de mandar a
 * ella (`tipo` de la papelera), o reabrir la tarea que se acaba de marcar hecha
 * (`tarea_hecha`), con la siguiente que se creó si se repite, para quitarla también.
 */
export type DeshacerAviso =
  | { tipo: TipoPapelera; id: number }
  | { tipo: "tarea_hecha"; id: number; siguiente: number | null };

const idValido = (n: unknown): n is number => Number.isInteger(n) && (n as number) > 0;

/** El aviso, como valor de la cookie. */
export function codificarAviso(aviso: AvisoTemporal): string {
  return JSON.stringify({
    t: aviso.texto.slice(0, LARGO_AVISO),
    m: aviso.marca,
    ...(aviso.error ? { e: 1 } : {}),
    ...(aviso.deshacer
      ? {
          d:
            aviso.deshacer.tipo === "tarea_hecha"
              ? [aviso.deshacer.tipo, aviso.deshacer.id, aviso.deshacer.siguiente ?? 0]
              : [aviso.deshacer.tipo, aviso.deshacer.id],
        }
      : {}),
  });
}

/** El aviso de la cookie, o `null` si no hay o no vale (la cookie la puede haber tocado cualquiera). */
export function leerAviso(valor: string | undefined | null): AvisoTemporal | null {
  if (!valor) return null;
  let crudo: unknown;
  try {
    crudo = JSON.parse(valor);
  } catch {
    return null;
  }
  if (typeof crudo !== "object" || crudo === null) return null;
  const { t, m, e, d } = crudo as Record<string, unknown>;
  if (typeof t !== "string" || !t.trim() || t.length > LARGO_AVISO) return null;
  if (typeof m !== "number" || !Number.isFinite(m)) return null;
  const aviso: AvisoTemporal = { texto: t, marca: m };
  if (e === 1) aviso.error = true;
  if (Array.isArray(d) && d.length === 2 && esTipoPapelera(d[0]) && idValido(d[1])) {
    aviso.deshacer = { tipo: d[0], id: d[1] };
  } else if (Array.isArray(d) && d.length === 3 && d[0] === "tarea_hecha" && idValido(d[1]) && (d[2] === 0 || idValido(d[2]))) {
    aviso.deshacer = { tipo: "tarea_hecha", id: d[1], siguiente: d[2] === 0 ? null : d[2] };
  }
  return aviso;
}

/** Lo que se dice al mandar algo a la papelera y al sacarlo de ella. */
export const TEXTOS_AVISO: Record<TipoPapelera, { borrado: string; recuperado: string }> = {
  tarea: { borrado: "Tarea borrada.", recuperado: "Tarea recuperada." },
  anotacion: { borrado: "Anotación borrada.", recuperado: "Anotación recuperada." },
  fase: { borrado: "Cambio de fase cancelado.", recuperado: "Cambio de fase recuperado: vuelve a estar pendiente." },
  especie: { borrado: "Especie borrada.", recuperado: "Especie recuperada, con sus recetas." },
};
