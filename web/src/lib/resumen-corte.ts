// Resumen de un corte: al volver a ver una caja de la que faltan más de 30 minutos de lecturas (la
// web parada, la caja sin luz o sin WiFi: da igual cuál), una entrada en su registro con cuánto duró,
// lo que se ha recuperado del historial de la placa (src/lib/relleno-historial.ts) y lo peor que se
// midió en ese rato. Lo peor es lo más alejado del límite crítico de sus cultivos si se pasó, o de la
// consigna que había antes. Lo llama el recolector cuando acaba el relleno.

import type { DatabaseSync } from "node:sqlite";
import type { EstadoEstacion } from "./api-estacion/tipos";
import { db as dbCompartida } from "./db";
import { duracion } from "./duracion";
import { catalogoEspecies } from "./especies-propias";
import { anotarEvento } from "./eventos";
import { formatearFecha } from "./fechas";
import { criticosDeCaja, medidasConLimite } from "./limites-caja";
import { MAGNITUDES_LIMITE, type MagnitudLimite } from "./limites-especie";
import { REGISTRO_MAGNITUDES, sufijoUnidad } from "./magnitudes";

/** Un rato sin lecturas mayor que este se resume al volver. */
export const CORTE_LARGO_S = 30 * 60;

/** La última lectura de antes de un corte largo que acaba en `vuelta_s`, o `null` si no lo hubo. */
export function ultimaAntesDelCorte(estacionId: number, vuelta_s: number, db: DatabaseSync = dbCompartida()): number | null {
  // La del minuto en curso es la que se acaba de guardar al volver.
  const { t } = db.prepare("SELECT MAX(ts) AS t FROM lecturas WHERE estacion_id = ? AND ts < ?").get(estacionId, Math.floor(vuelta_s / 60) * 60) as { t: number | null };
  // La última lectura cubre su minuto.
  return t !== null && vuelta_s - t > CORTE_LARGO_S + 60 ? t : null;
}

/** Lo más alejado de lo que debía en el corte, de una magnitud. */
export interface PeorDelCorte {
  magnitud: MagnitudLimite;
  valor: number;
  /** El límite crítico que pasó, o `null` si no pasó ninguno (o no lo hay). */
  critico: number | null;
  /** La consigna de antes del corte, o `null` si no se regulaba. */
  consigna: number | null;
}

export interface Corte {
  /** La última lectura de antes. */
  previa_s: number;
  /** Cuándo volvió a responder. */
  vuelta_s: number;
  /** Su estado al volver. */
  estado: Pick<EstadoEstacion, "control" | "uptime_s">;
  recuperados_min: number;
}

/** Lo peor de cada magnitud entre lo recuperado del corte y lo que se mide al volver. El VPD, solo si pasó de un crítico. */
export function peoresDelCorte(estacionId: number, corte: Corte, db: DatabaseSync = dbCompartida()): PeorDelCorte[] {
  const filas = db
    .prepare("SELECT temperatura_c, humedad_pct, co2_ppm FROM lecturas WHERE estacion_id = ? AND ts > ? AND ts <= ?")
    .all(estacionId, corte.previa_s, corte.vuelta_s) as unknown as Parameters<typeof medidasConLimite>[0][];
  const medidas = [...filas, corte.estado.control].map(medidasConLimite);
  const antes = db.prepare("SELECT t_objetivo_c, hr_objetivo_pct, co2_maximo_ppm FROM lecturas WHERE estacion_id = ? AND ts = ?").get(estacionId, corte.previa_s) as
    | { t_objetivo_c: number | null; hr_objetivo_pct: number | null; co2_maximo_ppm: number | null }
    | undefined;
  const consignas: Record<MagnitudLimite, number | null> = {
    temperatura: antes?.t_objetivo_c ?? null,
    humedad: antes?.hr_objetivo_pct ?? null,
    vpd: null,
    co2: antes?.co2_maximo_ppm ?? null,
  };
  const criticos = criticosDeCaja(estacionId, corte.vuelta_s, () => catalogoEspecies(db), db);
  return MAGNITUDES_LIMITE.flatMap((magnitud): PeorDelCorte[] => {
    const valores = medidas.map((m) => m[magnitud]).filter((v): v is number => v !== null);
    if (valores.length === 0) return [];
    const minimo = valores.reduce((a, b) => Math.min(a, b));
    const maximo = valores.reduce((a, b) => Math.max(a, b));
    const consigna = consignas[magnitud];
    // Lo que más pasa de un crítico, por el lado que sea.
    const pasados = criticos
      .filter((c) => c.magnitud === magnitud)
      .flatMap(({ critico: { min, max } }) => [
        ...(min !== null && minimo < min ? [{ valor: minimo, critico: min }] : []),
        ...(max !== null && maximo > max ? [{ valor: maximo, critico: max }] : []),
      ])
      .sort((a, b) => Math.abs(b.valor - b.critico) - Math.abs(a.valor - a.critico));
    if (pasados.length > 0) return [{ magnitud, ...pasados[0], consigna }];
    if (magnitud === "vpd") return [];
    // El CO₂ solo tiene máximo: lo peor es lo más alto.
    if (magnitud === "co2") return [{ magnitud, valor: maximo, critico: null, consigna }];
    if (consigna === null) return [];
    return [{ magnitud, valor: consigna - minimo > maximo - consigna ? minimo : maximo, critico: null, consigna }];
  });
}

function textoPeor(p: PeorDelCorte): string {
  const { corto, unidad, decimales } = REGISTRO_MAGNITUDES[p.magnitud];
  const cifra = (v: number) => `${v.toLocaleString("es-ES", { maximumFractionDigits: decimales, useGrouping: false })}${sufijoUnidad(unidad)}`;
  const frente = p.critico !== null ? ` (límite crítico ${cifra(p.critico)})` : p.consigna !== null ? ` (${p.magnitud === "co2" ? "máximo" : "consigna"} ${cifra(p.consigna)})` : "";
  return `${corto} ${cifra(p.valor)}${frente}`;
}

/** Anota en el registro de la caja el resumen de un corte. Grave si se pasó de un límite crítico, que es cuando hay que mirar el cultivo. */
export function anotarResumenCorte(estacionId: number, corte: Corte, zona: string, db: DatabaseSync = dbCompartida()): number | null {
  const { previa_s, vuelta_s, recuperados_min, estado } = corte;
  const dura_s = vuelta_s - previa_s;
  const peores = peoresDelCorte(estacionId, corte, db);
  const dia = formatearFecha(previa_s, "fecha", zona) === formatearFecha(vuelta_s, "fecha", zona) ? "hora" : "cortaHora";
  const cuando = `de ${formatearFecha(previa_s, dia, zona)} a ${formatearFecha(vuelta_s, dia, zona)}`;
  const recuperado =
    recuperados_min > 0
      ? `Recuperados ${duracion(recuperados_min * 60)} del historial de la placa`
      : `No se ha podido recuperar nada del historial de la placa${estado.uptime_s < dura_s ? ", que se ha reiniciado entretanto" : ""}`;
  const peor = peores.length > 0 ? `. ${recuperados_min > 0 ? "Lo peor de ese rato" : "Al volver"}: ${peores.map(textoPeor).join("; ")}` : "";
  return anotarEvento(
    estacionId,
    {
      tipo: "resumen_corte",
      gravedad: peores.some((p) => p.critico !== null) ? "grave" : "info",
      mensaje: `${duracion(Math.round(dura_s / 60) * 60)} sin lecturas, ${cuando}. ${recuperado}${peor}`,
      datos: { desde_s: previa_s, hasta_s: vuelta_s, recuperados_min, peores },
    },
    vuelta_s,
    db,
  );
}
