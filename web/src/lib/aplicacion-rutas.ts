// Las rutas de la web instalada (src/lib/aplicacion.ts), sin dependencias: las usa también el
// navegador (src/app/componentes/registro-service-worker.tsx).

/** Lo que abre el icono de la aplicación: el `start_url` del manifiesto. */
export const RUTA_ABRIR = "/abrir";
/** El service worker. En la raíz, para que su alcance sea toda la web. */
export const RUTA_SW = "/sw.js";
/** La página sin conexión, la única que guarda el service worker. */
export const RUTA_SIN_CONEXION = "/sin-conexion";
