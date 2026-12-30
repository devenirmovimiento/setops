// Datos de ejemplo del catálogo que usan varias secciones: fijos, para que el catálogo se
// vea igual siempre (nada de la hora actual ni de la base).

import type { PuntoHistorico } from "@/lib/historico";

/** La dirección del catálogo entero; cada sección tiene además la suya, `${RUTA_CATALOGO}/<id>`. */
export const RUTA_CATALOGO = "/referencia/componentes";

export const ZONA = "Europe/Madrid";

/** 5 de diciembre de 2026, 12:00 en Madrid: el «ahora» de todos los ejemplos. */
export const AHORA_S = Date.UTC(2026, 11, 5, 11, 0) / 1000;

/** Medianoche de ese día en Madrid. */
export const HOY_S = Date.UTC(2026, 11, 4, 23, 0) / 1000;

export const DIA_S = 86_400;

export const CUBO_S = 15 * 60;

/** Las últimas 24 h de una caja, un punto cada 15 minutos, con un hueco de una hora. */
export const PUNTOS: PuntoHistorico[] = Array.from({ length: 96 }, (_, i) => {
  const hueco = i >= 40 && i < 44;
  const onda = Math.sin((i / 96) * Math.PI * 4);
  return {
    t: AHORA_S - DIA_S + i * CUBO_S,
    temperatura_c: hueco ? null : Math.round((19.5 + onda * 0.8) * 10) / 10,
    humedad_pct: hueco ? null : Math.round((90 + onda * 4) * 10) / 10,
    co2_ppm: hueco ? null : Math.round(720 + Math.cos((i / 96) * Math.PI * 6) * 90),
    sustrato_c: null,
    luz_lux: null,
    suelo_1_pct: null,
    suelo_2_pct: null,
    ph: null,
    ec_us_cm: null, temperatura_2_c: null, humedad_2_pct: null,
    hr_objetivo_pct: 90,
    hr_banda_pct: 3,
    co2_maximo_ppm: 800,
    t_objetivo_c: 19.5,
    t_banda_c: 1,
    atomizador_a_on: null,
    atomizador_b_on: null,
    ventilador_on: null,
    calentador_on: null,
  };
});
