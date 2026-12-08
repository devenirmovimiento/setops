// La vista de esta petición, a mano de los componentes que la necesitan sin `await`: `Seccion`,
// `SeccionPlegable` y `CabeceraSeccion` son síncronos (se pintan también en los tests con
// `renderToStaticMarkup` y desde componentes que no son asíncronos). La página la carga una
// vez al empezar con `await cargarVista()` (src/lib/vista-activa.ts), que la deja aquí, y
// ellos la leen con `estadoVista()`.
//
// El almacén es `cache()` de React: en el servidor, uno por petición (no se mezclan dos
// navegadores); fuera de un pintado de servidor (el navegador, un test) no guarda nada y
// `estadoVista()` da el estado neutro: todo visible y sin «Editar vista». Sin Next ni base de
// datos, para que lo pueda importar `compartidos.tsx`, que también va al navegador.

import { cache } from "react";
import { claveSeccion, esClaveValida, type VistaGuardada } from "./vistas-claves";

export interface EstadoVista {
  /** `false` si la página no ha cargado la vista (o fuera del servidor): todo visible, sin edición. */
  cargado: boolean;
  /** La vista en uso en este navegador. */
  vista: VistaGuardada | null;
  /** Todas, para el desplegable y el aviso de edición. */
  vistas: readonly VistaGuardada[];
  /** Lo que oculta la vista en uso. */
  ocultos: ReadonlySet<string>;
  /** La página está en modo «Editar vista» (`?editar-vista=1`). */
  editando: boolean;
  /** Se puede editar la vista en uso (todas menos «Todo»). */
  editable: boolean;
  /** La vista en uso pliega las explicaciones de las secciones tras su «?» (src/lib/vistas-claves.ts, `plegaExplicaciones`). */
  plegarExplicaciones: boolean;
  /** El ámbito de la página (src/lib/vistas-claves.ts, `ambitoDeRuta`). */
  ambito: string | null;
  /** La ruta y la búsqueda de la página, para los enlaces de «Editar vista». */
  url: string;
}

export const ESTADO_NEUTRO: EstadoVista = {
  cargado: false,
  vista: null,
  vistas: [],
  ocultos: new Set(),
  editando: false,
  editable: false,
  plegarExplicaciones: false,
  ambito: null,
  url: "/",
};

const almacen = cache((): { estado: EstadoVista | null } => ({ estado: null }));

/** Deja el estado de la vista para el resto del pintado de esta petición. */
export function fijarEstadoVista(estado: EstadoVista): void {
  almacen().estado = estado;
}

/** El estado de la vista de esta petición, o el neutro si nadie lo ha cargado. */
export function estadoVista(): EstadoVista {
  return almacen().estado ?? ESTADO_NEUTRO;
}

/** ¿Se están editando ahora las casillas de la vista? (Modo «Editar vista» y una vista que no es «Todo».) */
export function editandoVista(estado: EstadoVista = estadoVista()): boolean {
  return estado.cargado && estado.editando && estado.editable && estado.vista !== null;
}

/**
 * La clave de una sección (`seccion:<ámbito>/<id>`): la `clave` dada (sin el `seccion:`; si
 * no lleva «/», dentro del ámbito de la página, como un `id`) o, si no, la de su `id`. `null` si no tiene (sin `id`, con
 * `clave={false}` o sin vista cargada): entonces no se puede ocultar.
 */
export function claveDeSeccion(id: string | undefined, clave: string | false | undefined, estado: EstadoVista = estadoVista()): string | null {
  if (clave === false || !estado.cargado) return null;
  // Una `clave` con «/» es entera (`estacion/ahora/pausa`); sin ella, va en el ámbito de la página.
  const c =
    typeof clave === "string"
      ? clave.includes("/")
        ? `seccion:${clave}`
        : estado.ambito
          ? claveSeccion(estado.ambito, clave)
          : null
      : id && estado.ambito
        ? claveSeccion(estado.ambito, id)
        : null;
  // Un `id` con caracteres que una clave no admite (mayúsculas, `_`) no se puede ocultar.
  return c && esClaveValida(c) ? c : null;
}

/**
 * ¿Se deja de pintar la sección `id`? Sí si la vista la oculta entera y no se está editando
 * (al editar, lo oculto sale marcado para poder volver a enseñarlo). Lo usan las páginas que
 * pintan sus secciones de una lista (la de una estación, la de un cultivo) para no calcular lo
 * que no se va a ver.
 */
export function seccionOculta(id: string, clave?: string | false, estado: EstadoVista = estadoVista()): boolean {
  const c = claveDeSeccion(id, clave, estado);
  return c !== null && estado.ocultos.has(c) && !editandoVista(estado);
}
