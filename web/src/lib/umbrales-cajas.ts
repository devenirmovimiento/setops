// A partir de cuántas cajas cambia la forma de la web (docs/interfaz/muchas-cajas.md, «Los
// umbrales»). Todos viven aquí, con nombre, para que las pantallas cambien a la vez: un umbral
// nuevo que dependa del número de cajas se añade en este módulo, no en la pantalla que lo usa.
// Los topes de cuánto se enseña de una vez (filas por página, tarjetas por columna, cajas en
// una comparación) no son umbrales y van con lo suyo. Sin dependencias: lo usan el servidor y
// el navegador. Lo vigila tests/umbrales-cajas.test.ts.

/** Con más cajas que estas ya no se abarcan de un vistazo: hace falta algo que las resuma. */
const DE_UN_VISTAZO = 4;

/** Con más cajas que estas son «muchas»: las pantallas que las pintan una a una se compactan. */
const MUCHAS_CAJAS = 8;

/** Con más cajas que estas sale la franja de resumen del inicio. */
export const UMBRAL_RESUMEN = DE_UN_VISTAZO;
/** Con más cajas que estas, el generador de enlaces de la pared propone el mosaico: en columnas rotarían. */
export const UMBRAL_MOSAICO = DE_UN_VISTAZO;

/**
 * Con más cajas que estas, la barra lateral no las enseña todas: solo las que tienen alertas,
 * las fijadas y la abierta; las demás, tras «Todas las cajas (N)» y el filtro. El selector de
 * caja del móvil y la lista de cajas elegibles sacan su buscador con el mismo número.
 */
export const UMBRAL_CAJAS_BARRA = MUCHAS_CAJAS;
/** Con más cajas que estas, el inicio parte en «compacta» si nadie ha elegido. */
export const UMBRAL_COMPACTA = MUCHAS_CAJAS;
/** Con más cajas que estas, `/estaciones` parte en tabla si nadie ha elegido. */
export const UMBRAL_TABLA = MUCHAS_CAJAS;
/** Con más cajas que estas a la vista, las lecturas nuevas se agrupan en el refresco en vivo. */
export const CAJAS_LECTURAS_AGRUPADAS = MUCHAS_CAJAS;
/** Con más cajas que estas y sin retención, «Sistema» la recomienda. */
export const CAJAS_SIN_RETENCION = MUCHAS_CAJAS;

/**
 * Con más cajas que estas, la tira del inicio en el móvil enseña solo las primeras que piden
 * atención y cuenta las demás.
 */
export const UMBRAL_TIRA = 6;

/**
 * Con menos estaciones que estas (y alguna), la barra no lleva «Todas»: cada una ya tiene su
 * entrada.
 */
export const ESTACIONES_SIN_TODAS = 5;

/**
 * Cajas que se superponen en una gráfica: una serie por caja, cada una con su trazo y su
 * marcador. Con más, el explorador las elige en un desplegable y las compara en una rejilla.
 */
export const CAJAS_SUPERPUESTAS = 6;

/** Con más cajas con alertas que estas, el centro de alertas solo abre los grupos con algo grave. */
export const GRUPOS_ALERTAS_ABIERTOS = 3;
