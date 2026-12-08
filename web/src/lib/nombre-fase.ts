// Nombre corto de una fase a partir del texto de su anotación del diario. El planificador
// (src/lib/programaciones.ts) anota cada cambio de fase como «Fructificación: Fructificación
// de gírgola (programado)» o, si el cultivo no manda en su caja, con la razón detrás
// («… (programado, sin cambiar las consignas: en la caja manda «Shiitake»)»). Ese texto se
// queda tal cual en el diario; donde se nombra la fase (tablas, línea de vida, informe,
// listas) va solo «Fructificación», y el resto, aparte, como su nota.

/** Largo máximo del nombre de una fase anotada a mano; lo demás pasa a la nota. */
export const LARGO_NOMBRE_FASE = 40;

export interface NombreFase {
  /** «Fructificación», «Fructificación, 2.ª vuelta» o el texto libre, recortado. */
  nombre: string;
  /** Lo que no es el nombre: el perfil aplicado, si se aplicó o no y por qué. `null` si no hay. */
  nota: string | null;
}

// «<fase>: <perfil> (programado…)» o «<perfil> (programado…)». La fase no lleva «: »; el
// perfil, sí puede llevar paréntesis.
const PROGRAMADA = /^(?:(?<fase>[^:]+?): )?(?<perfil>.+?) \((?<estado>programad[oa](?:,[^]*)?)\)$/u;

/** Parte el texto de una anotación de fase en su nombre corto y su nota. */
export function partirTextoFase(texto: string, vacio = "Fase"): NombreFase {
  const limpio = texto.trim().replace(/\s+/g, " ");
  if (!limpio) return { nombre: vacio, nota: null };
  const m = PROGRAMADA.exec(limpio);
  if (m?.groups) {
    const { fase, perfil, estado } = m.groups;
    if (fase) return { nombre: fase, nota: `Perfil «${perfil}», ${estado}` };
    return { nombre: recortar(perfil).nombre, nota: estado.charAt(0).toUpperCase() + estado.slice(1) };
  }
  return recortar(limpio.replace(/[.,;:]+$/, ""));
}

/** Un texto libre largo: el principio como nombre y el texto entero como nota. */
function recortar(texto: string): NombreFase {
  if (texto.length <= LARGO_NOMBRE_FASE) return { nombre: texto, nota: null };
  const corte = texto.slice(0, LARGO_NOMBRE_FASE - 1);
  // Por el último espacio, si no queda demasiado corto.
  const espacio = corte.lastIndexOf(" ");
  const nombre = (espacio >= LARGO_NOMBRE_FASE / 2 ? corte.slice(0, espacio) : corte).replace(/[\s.,;:]+$/, "");
  return { nombre: `${nombre}…`, nota: texto };
}
