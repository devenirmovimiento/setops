/** Ancla de un perfil en /perfiles: `perfil-predefinido-girgola`, `perfil-propio-3`. */
export function anclaPerfil(id: string): string {
  return `perfil-${id.replace(":", "-")}`;
}
