// Magnitudes derivadas del aire húmedo a partir de la temperatura (°C) y la humedad
// relativa (%) que mide el SHT45. No se guardan: se calculan al leer, así que valen para
// las lecturas antiguas y no hacen falta columnas nuevas. Todas devuelven `null` si falta
// un dato o no tiene sentido (humedad fuera de 0–100 %).

/** Valor numérico utilizable, o `null`. */
function dato(v: number | null | undefined): v is number {
  return typeof v === "number" && Number.isFinite(v);
}

function humedadValida(hr: number | null | undefined): hr is number {
  return dato(hr) && hr >= 0 && hr <= 100;
}

/** Presión de vapor de saturación en kPa (fórmula de Tetens). */
export function presionSaturacion_kPa(t: number | null | undefined): number | null {
  if (!dato(t)) return null;
  return 0.61078 * Math.exp((17.27 * t) / (t + 237.3));
}

/**
 * Déficit de presión de vapor en kPa: lo que le falta al aire para saturarse. Cuanto más
 * bajo, menos evapora el sustrato y el micelio; cerca de 0 el aire está saturado.
 */
export function vpd_kPa(t: number | null | undefined, hr: number | null | undefined): number | null {
  const es = presionSaturacion_kPa(t);
  if (es === null || !humedadValida(hr)) return null;
  return es * (1 - hr / 100);
}

/**
 * La humedad relativa (%) que da ese VPD a esa temperatura, entre 0 y 100: la traducción que hace
 * la caja al regular la humedad por VPD (firmware/lib/setops_core/src/vpd.cpp).
 */
export function humedadParaVpd_pct(vpd: number | null | undefined, t: number | null | undefined): number | null {
  const es = presionSaturacion_kPa(t);
  if (es === null || !dato(vpd) || vpd < 0 || !(es > 0)) return null;
  return Math.min(100, Math.max(0, 100 * (1 - vpd / es)));
}

/** Punto de rocío en °C (Magnus, con los coeficientes 17,625 y 243,04 °C). */
export function puntoRocio_c(t: number | null | undefined, hr: number | null | undefined): number | null {
  // Con 0 % el logaritmo no existe: no hay punto de rocío.
  if (!dato(t) || !humedadValida(hr) || hr === 0) return null;
  const g = Math.log(hr / 100) + (17.625 * t) / (243.04 + t);
  return (243.04 * g) / (17.625 - g);
}

/** Humedad absoluta en g/m³: gramos de agua en cada metro cúbico de aire. */
export function humedadAbsoluta_g_m3(t: number | null | undefined, hr: number | null | undefined): number | null {
  const es = presionSaturacion_kPa(t);
  if (es === null || !dato(t) || !humedadValida(hr)) return null;
  // ρ = e / (Rv · T), con e en Pa y Rv = 461,5 J/(kg·K): 1000 · 1000 / 461,5 ≈ 2166,8.
  return (2166.8 * es * (hr / 100)) / (t + 273.15);
}

/**
 * Serie de VPD de un histórico. En los rangos promediados es una aproximación: se calcula
 * con la media de temperatura y de humedad de cada cubo, no con la media de los VPD.
 */
export function serieVpd(
  puntos: { t: number; temperatura_c: number | null; humedad_pct: number | null }[],
): { t: number; v: number | null }[] {
  return puntos.map((p) => ({ t: p.t, v: vpd_kPa(p.temperatura_c, p.humedad_pct) }));
}

/** Margen (°C) entre la temperatura y el punto de rocío por debajo del cual se avisa. */
export const MARGEN_CONDENSACION_C = 1;

/** El mismo margen en una caja con aparato de frío: su lado frío está por debajo de la temperatura del aire. */
export const MARGEN_CONDENSACION_FRIO_C = 2;

/** El aire está casi saturado: el punto de rocío queda a menos de `margen_c` de la temperatura. */
export function riesgoCondensacion(
  t: number | null | undefined,
  hr: number | null | undefined,
  margen_c: number = MARGEN_CONDENSACION_C,
): boolean {
  const rocio = puntoRocio_c(t, hr);
  return rocio !== null && dato(t) && t - rocio < margen_c;
}
