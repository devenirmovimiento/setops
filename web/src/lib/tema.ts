// Tema de la interfaz: «auto» sigue al sistema (prefers-color-scheme); «claro» y «oscuro»
// lo fijan con data-tema en <html> (globals.css). La preferencia se guarda en una cookie
// para que el servidor la pinte ya en el primer HTML, sin JavaScript ni parpadeo.

export const COOKIE_TEMA = "setops_tema";

export type Tema = "auto" | "claro" | "oscuro";

export const TEMAS: readonly Tema[] = ["auto", "claro", "oscuro"];

/** Un año: es solo una preferencia de presentación. */
export const DURACION_TEMA_S = 365 * 24 * 60 * 60;

/** Interpreta el valor de la cookie o del formulario; cualquier otra cosa es «auto». */
export function leerTema(valor: unknown): Tema {
  return valor === "claro" || valor === "oscuro" ? valor : "auto";
}

/** Valor del atributo data-tema de <html>: solo cuando el tema está fijado a mano. */
export function atributoTema(tema: Tema): "claro" | "oscuro" | undefined {
  return tema === "auto" ? undefined : tema;
}
