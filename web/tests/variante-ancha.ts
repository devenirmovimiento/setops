// Las gráficas con variante estrecha (MarcoGrafica, `estrecha`) llevan dos dibujos: el de
// siempre y el del móvil; la que va sola en su sección, además el panorámico. Lo que cuentan
// los tests (trazos, barras, rótulos) es del dibujo ancho; esto quita los otros del HTML.

/** El HTML sin los dibujos para el móvil ni el panorámico (`data-variante`). */
export function soloAncha(html: string): string {
  return html.replace(/<div[^>]* data-variante="(?:estrecha|panoramica)">[\s\S]*?<\/svg><\/div><\/div>/g, "");
}
