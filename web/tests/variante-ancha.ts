// Las gráficas con variante estrecha (MarcoGrafica, `estrecha`) llevan dos dibujos: el de
// siempre y el del móvil. Lo que cuentan los tests (trazos, barras, rótulos) es del dibujo
// ancho; esto quita el estrecho del HTML.

/** El HTML sin los dibujos para el móvil (`data-variante="estrecha"`). */
export function soloAncha(html: string): string {
  return html.replace(/<div[^>]* data-variante="estrecha">[\s\S]*?<\/svg><\/div><\/div>/g, "");
}
