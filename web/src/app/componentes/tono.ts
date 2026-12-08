// El vocabulario de los estados de la interfaz, uno solo para avisos, insignias y resultados:
// información, éxito, aviso y peligro (los tokens `--info`, `--exito`, `--aviso` y
// `--peligro` de variables.css, cada uno con su `-fondo` y su `-borde`), y `neutro` para lo
// que no es ni bueno ni malo (un cultivo cerrado, una regla en pausa). Lo que antes se decía
// «bien», «mal», «grave», «error», «fuera» o «vencida» es uno de estos.

/** El tono de un aviso. */
export type Tono = "info" | "exito" | "aviso" | "peligro";

/** El tono de una insignia (`Chip`): los de un aviso y `neutro`. */
export type TonoChip = Tono | "neutro";

/** Atributos `data-*` que se pasan tal cual al elemento (los usan los tests y el e2e). */
export type AtributosData = { [k: `data-${string}`]: string | number | boolean | undefined };

/** Une las clases que llegan, sin huecos ni las que no se ponen. */
export function clases(...lista: (string | false | null | undefined)[]): string {
  return lista.filter(Boolean).join(" ");
}
