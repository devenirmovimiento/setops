/** Ancla de un perfil en /perfiles: `perfil-predefinido-girgola`, `perfil-propio-3`. */
export function anclaPerfil(id: string): string {
  return `perfil-${id.replace(":", "-")}`;
}

/** Los paneles derechos de exportar e importar un paquete de perfiles (src/lib/perfiles-archivo.ts). */
export const PANEL_EXPORTAR_PERFILES = "exportar-perfiles";
export const PANEL_IMPORTAR_PERFILES = "importar-perfiles";
/** A dónde se manda a quien tiene que importar perfiles (p. ej. antes de una receta que los usa). */
export const RUTA_IMPORTAR_PERFILES = `/perfiles?panel=${PANEL_IMPORTAR_PERFILES}`;
