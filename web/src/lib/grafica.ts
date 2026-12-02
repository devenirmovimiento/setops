// Geometría de las gráficas del histórico: tramos continuos, escala del eje Y y marcas
// del eje X. Separado del componente para poder probarlo.

export interface PuntoSerie {
  t: number;
  v: number | null;
}

/**
 * Parte la serie en tramos continuos. Un valor nulo o un salto de más de `huecoMax_s`
 * entre dos puntos (estación caída, web apagada) corta la línea.
 */
export function tramos<P extends PuntoSerie>(puntos: P[], huecoMax_s: number): P[][] {
  const resultado: P[][] = [];
  let actual: P[] = [];
  let anterior: P | null = null;
  for (const p of puntos) {
    if (p.v === null) {
      if (actual.length) resultado.push(actual);
      actual = [];
      anterior = null;
      continue;
    }
    if (anterior && p.t - anterior.t > huecoMax_s) {
      resultado.push(actual);
      actual = [];
    }
    actual.push(p);
    anterior = p;
  }
  if (actual.length) resultado.push(actual);
  return resultado;
}

/** Paso «bonito» (1, 2, 2,5 o 5 × 10ⁿ) para unas `n` divisiones. */
function pasoBonito(rango: number, n: number): number {
  const bruto = rango / n;
  const base = 10 ** Math.floor(Math.log10(bruto));
  for (const m of [1, 2, 2.5, 5, 10]) if (m * base >= bruto) return m * base;
  return 10 * base;
}

/** Dominio y marcas del eje Y que abarcan todos los valores, con algo de margen. */
export function escalaY(valores: number[], minimoRango: number): { min: number; max: number; marcas: number[] } {
  if (valores.length === 0) return { min: 0, max: 1, marcas: [0, 1] };
  let min = Math.min(...valores);
  let max = Math.max(...valores);
  if (max - min < minimoRango) {
    const centro = (max + min) / 2;
    min = centro - minimoRango / 2;
    max = centro + minimoRango / 2;
  }
  const paso = pasoBonito(max - min, 4);
  min = Math.floor(min / paso) * paso;
  max = Math.ceil(max / paso) * paso;
  const marcas: number[] = [];
  for (let v = min; v <= max + paso / 2; v += paso) marcas.push(Number(v.toFixed(6)));
  return { min, max, marcas };
}

/**
 * Marcas del eje X en hora local: cada 4 h en 24 h, cada día en 7 días y cada 5 días en
 * 30 días. Devuelve segundos Unix.
 */
export function marcasX(desde_s: number, hasta_s: number): number[] {
  const duracion = hasta_s - desde_s;
  const marcas: number[] = [];
  const d = new Date(desde_s * 1000);
  if (duracion <= 2 * 86_400) {
    d.setMinutes(0, 0, 0);
    d.setHours(Math.ceil(d.getHours() / 4) * 4);
    for (; d.getTime() / 1000 <= hasta_s; d.setHours(d.getHours() + 4)) {
      if (d.getTime() / 1000 >= desde_s) marcas.push(d.getTime() / 1000);
    }
  } else {
    const cada = duracion <= 10 * 86_400 ? 1 : 5;
    d.setHours(0, 0, 0, 0);
    d.setDate(d.getDate() + 1);
    for (; d.getTime() / 1000 <= hasta_s; d.setDate(d.getDate() + cada)) marcas.push(d.getTime() / 1000);
  }
  return marcas;
}
