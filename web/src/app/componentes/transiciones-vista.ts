// Tipos de transición (`addTransitionType` de React, `transitionTypes` del `<Link>` de Next)
// que eligen qué `<ViewTransition>` se anima en una navegación. Sin React ni Next: lo usan el
// layout (servidor), las pestañas y sus flechas (cliente) y los tests.

/** Pasar de una pestaña de una sección a otra: la página se funde con la siguiente. */
export const TIPO_PESTANA = "pestana";

