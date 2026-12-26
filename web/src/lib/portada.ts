// Cálculos de la portada (panel general): la línea de resumen, el estado de cada medida
// frente a su consigna y la serie reducida de las minigráficas. Separado de los
// componentes para poder probarlo.

import { maximoDe, regula } from "./api-estacion/consignas";
import type { Consignas } from "./api-estacion/tipos";
import type { PuntoSerie } from "./grafica";

export type FrenteConsigna = "en consigna" | "por debajo" | "por encima";

export type Magnitud = "humedad" | "co2" | "temperatura";

/**
 * Dónde está un valor respecto a su consigna: HR y temperatura frente a la franja
 * objetivo ± banda (la misma que dibujan las gráficas del panel), y CO₂ frente a su
 * máximo (no tiene mínimo: por debajo del máximo está en consigna). `null` si falta el
 * valor o las consignas aún no se han leído.
 */
export function frenteConsigna(
  magnitud: Magnitud,
  valor: number | null,
  consignas: Consignas | null | undefined,
): FrenteConsigna | null {
  if (valor === null || !consignas) return null;
  if (!regula(consignas, magnitud)) {
    // Con el lazo apagado solo cuenta el máximo que ventila, si lo tiene, como en el CO₂.
    const maximo = magnitud === "co2" ? null : maximoDe(consignas, magnitud);
    return maximo === null ? null : valor > maximo ? "por encima" : "en consigna";
  }
  if (magnitud === "co2") return valor > consignas.co2.maximo_ppm ? "por encima" : "en consigna";
  const { objetivo, banda } =
    magnitud === "humedad"
      ? { objetivo: consignas.humedad.objetivo_pct, banda: consignas.humedad.banda_pct }
      : { objetivo: consignas.temperatura.objetivo_c, banda: consignas.temperatura.banda_c };
  if (valor < objetivo - banda) return "por debajo";
  if (valor > objetivo + banda) return "por encima";
  return "en consigna";
}

function num(v: number): string {
  return v.toLocaleString("es-ES", { maximumFractionDigits: 1 });
}

/**
 * El objetivo de una medida para ponerlo junto a ella: «objetivo 90 ± 5 %», «máx. 800 ppm»,
 * «objetivo 22 ± 2 °C», y con un máximo que ventila, «objetivo 90 ± 5 % · máx. 97 %». `null` si las consignas aún no se han leído.
 */
export function objetivoMedida(magnitud: Magnitud, consignas: Consignas | null | undefined): string | null {
  if (!consignas) return null;
  if (magnitud === "co2") return regula(consignas, "co2") ? `máx. ${num(consignas.co2.maximo_ppm)} ppm` : "sin límite";
  const unidad = magnitud === "humedad" ? "%" : "°C";
  const maximo = maximoDe(consignas, magnitud);
  const textoMaximo = maximo === null ? "" : `máx. ${num(maximo)} ${unidad}`;
  // Con su lazo apagado y sin máximo, la medida es solo informativa.
  if (!regula(consignas, magnitud)) return textoMaximo || "sin regular";
  const { objetivo, banda } =
    magnitud === "humedad"
      ? { objetivo: consignas.humedad.objetivo_pct, banda: consignas.humedad.banda_pct }
      : { objetivo: consignas.temperatura.objetivo_c, banda: consignas.temperatura.banda_c };
  return `objetivo ${num(objetivo)} ± ${num(banda)} ${unidad}${textoMaximo ? ` · ${textoMaximo}` : ""}`;
}

function cuenta(n: number, singular: string, plural: string): string {
  return `${n} ${n === 1 ? singular : plural}`;
}

/**
 * «2 estaciones, 1 conectada · 1 alerta activa · 2 cultivos en curso». Si alguna está
 * fuera de servicio se dice tras las conectadas: «…, 2 conectadas, 1 fuera de servicio».
 */
export function resumenPortada(r: {
  estaciones: number;
  conectadas: number;
  alertas: number;
  cultivos: number;
  fueraDeServicio?: number;
}): string {
  const fuera = r.fueraDeServicio ? `, ${r.fueraDeServicio} fuera de servicio` : "";
  return [
    `${cuenta(r.estaciones, "estación", "estaciones")}, ${cuenta(r.conectadas, "conectada", "conectadas")}${fuera}`,
    cuenta(r.alertas, "alerta activa", "alertas activas"),
    cuenta(r.cultivos, "cultivo en curso", "cultivos en curso"),
  ].join(" · ");
}

/**
 * Promedia una serie en cubos de `cubo_s` segundos (alineados al múltiplo de `cubo_s`)
 * para que la minigráfica no lleve un punto por minuto: 24 h en cubos de 15 min son 96
 * puntos en vez de 1440. Los cubos sin ningún valor no salen; `tramos` corta la línea
 * en esos huecos.
 */
export function reducirSerie(serie: PuntoSerie[], cubo_s: number): PuntoSerie[] {
  const cubos = new Map<number, { suma: number; n: number }>();
  for (const p of serie) {
    if (p.v === null) continue;
    const t = Math.floor(p.t / cubo_s) * cubo_s;
    const c = cubos.get(t);
    if (c) {
      c.suma += p.v;
      c.n += 1;
    } else cubos.set(t, { suma: p.v, n: 1 });
  }
  return [...cubos.entries()].sort((a, b) => a[0] - b[0]).map(([t, c]) => ({ t, v: c.suma / c.n }));
}
