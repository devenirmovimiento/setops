// El riego de la estación simulada (capacidad `riego`): lo que gasta su bomba, la caja con la que
// arrancan sus escenarios y sus entradas en `fallos`, con los textos del firmware. La lógica es la
// copia de `BombaRiego` de src/lib/api-estacion/riego.ts.

import type { BombaRiego } from "../src/lib/api-estacion/riego";
import {
  CODIGO_SIN_EFECTO,
  CODIGO_SIN_SONDA,
  MOTIVO_BANDEJA_CON_AGUA,
  MOTIVO_TOPE_DIARIO,
  ORIGEN_BANDEJA,
  ORIGEN_RIEGO,
  type FalloSensor,
  type ParamRiego,
} from "../src/lib/api-estacion/tipos";

/** Una bomba pequeña de 5 V. */
export const CAUDAL_RIEGO_ML_S = 10;

export const COMPOSICION_DE_RIEGO = {
  salidasExtra: [{ id: "bomba_riego", funcion: "riego", pin: 16 }],
  sondasSuelo: { suelo_1: 34 },
};

export function fallosDeRiego(d: {
  uptime_s: number;
  /** Desde cuándo marca agua el flotador de la bandeja, o `null`. */
  bandejaDesde_s: number | null;
  riego: BombaRiego;
  /** `null` sin riego montado. */
  param: ParamRiego | null;
  sonda: "bien" | "sin_calibrar" | "falta";
}): FalloSensor[] {
  const fallos: FalloSensor[] = [];
  if (d.bandejaDesde_s !== null) {
    fallos.push({
      sensor: ORIGEN_BANDEJA,
      codigo: MOTIVO_BANDEJA_CON_AGUA,
      mensaje: "Hay agua en la bandeja, o su flotador está suelto: no se riega hasta que se vacíe",
      desde_s: d.bandejaDesde_s,
    });
  }
  if (!d.param) return fallos;
  const { param, riego } = d;
  if (riego.causa) {
    fallos.push({
      sensor: ORIGEN_RIEGO,
      codigo: CODIGO_SIN_EFECTO,
      mensaje:
        riego.causa === "ilegible"
          ? "Lo guardado del riego no se entiende y, ante la duda, no se riega: comprueba la maceta y quita el bloqueo"
          : "Se ha regado dos veces sin que suba la humedad del suelo: revisa el agua, el tubo y que la sonda esté en la maceta. No se riega hasta que quites el bloqueo",
      desde_s: riego.bloqueadaDesde_s,
    });
  }
  if (param.modo === "apagado") return fallos;
  if (riego.topeAlcanzado(param, d.uptime_s)) {
    const hace = riego.ultimoHace_s(d.uptime_s);
    fallos.push({
      sensor: ORIGEN_RIEGO,
      codigo: MOTIVO_TOPE_DIARIO,
      mensaje: `El riego ha llegado a su tope de hoy (${param.max_dia_s} s de bomba): no vuelve a regar hasta mañana`,
      desde_s: hace !== null && hace <= d.uptime_s ? d.uptime_s - hace : 0,
    });
  }
  if (param.modo === "humedad" && d.sonda !== "bien") {
    fallos.push({
      sensor: ORIGEN_RIEGO,
      codigo: CODIGO_SIN_SONDA,
      mensaje: `El riego por humedad necesita la sonda ${param.sonda} ${d.sonda === "falta" ? "montada" : "calibrada"}: hasta entonces no se riega`,
      desde_s: 0,
    });
  }
  return fallos;
}
