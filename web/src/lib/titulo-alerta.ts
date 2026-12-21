// El título de una alerta tal como se enseña en la web. Las reglas lo guardan en minúscula
// («toca rellenar el depósito», «humedad fuera de consigna») porque también se encadena en
// frases («Caja 1: toca rellenar el depósito», src/lib/canales-alerta.ts); al pintarlo como
// título, con mayúscula inicial y igual en todas partes: centro de alertas, avisos del panel,
// «Lo último» y el centro de actividad, la vista de pared y «Mantenimiento». No cambia lo
// guardado ni lo que se manda por los canales de aviso.

/** «toca rellenar el depósito» → «Toca rellenar el depósito». Vacío, vacío. */
export function tituloAlerta(titulo: string): string {
  if (!titulo) return titulo;
  const [primera] = titulo;
  return primera.toLocaleUpperCase("es-ES") + titulo.slice(primera.length);
}
