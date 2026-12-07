// Nivel de detalle con el que se pinta un componente: `diario`, lo necesario para el uso
// diario, o `profundo`, todo. Ya no es una preferencia del dispositivo (el conmutador «Día a
// día / En profundidad» se quitó): cada sección de la web enseña primero lo del día a día y
// lleva lo demás a sus subsecciones (web/README.md, «Secciones y subsecciones»). Una página
// le pasa `diario` a sus componentes en su primera subsección y `profundo` en las demás.
//
// También el constructor de enlaces con parámetros que usan las páginas.

export type Vista = "diario" | "profundo";

type Parametros = Record<string, string | readonly string[] | undefined | null>;

/**
 * Enlace a `ruta` con sus `parametros` (p. ej. `{ rango: "7d" }`) y, si se da, un `ancla`
 * (sin `#`). Los parámetros vacíos o `null` se omiten.
 */
export function enlaceCon(ruta: string, parametros: Parametros = {}, ancla?: string): string {
  const busqueda = new URLSearchParams();
  for (const [clave, valor] of Object.entries(parametros)) {
    if (valor === undefined || valor === null) continue;
    for (const v of typeof valor === "string" ? [valor] : valor) if (v !== "") busqueda.append(clave, v);
  }
  const consulta = busqueda.toString();
  return `${ruta}${consulta ? `?${consulta}` : ""}${ancla ? `#${ancla}` : ""}`;
}
