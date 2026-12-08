// Densidad de la interfaz, preferencia de cada dispositivo junto al tema: «cómoda», la de
// siempre, o «compacta», con menos aire entre bloques y filas más bajas. La compacta solo
// cambia tokens (data-densidad="compacta" en <html>, estilos/variables.css): las hojas no
// saben nada de ella. Se guarda en una cookie, como el tema, para que el servidor la pinte ya
// en el primer HTML, sin JavaScript ni parpadeo.

export const COOKIE_DENSIDAD = "setops_densidad";

export type Densidad = "comoda" | "compacta";

export const DENSIDADES: readonly Densidad[] = ["comoda", "compacta"];

/** Un año, como el tema: es solo una preferencia de presentación. */
export const DURACION_DENSIDAD_S = 365 * 24 * 60 * 60;

/** Interpreta el valor de la cookie o del formulario; cualquier otra cosa es «cómoda». */
export function leerDensidad(valor: unknown): Densidad {
  return valor === "compacta" ? "compacta" : "comoda";
}

/** Valor del atributo data-densidad de <html>: solo con la compacta (la cómoda es la de :root). */
export function atributoDensidad(densidad: Densidad): "compacta" | undefined {
  return densidad === "compacta" ? densidad : undefined;
}
