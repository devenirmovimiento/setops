// El CO₂ para plantas de la estación simulada (capacidad `co2`): lo que sube la caja con la válvula
// abierta, la caja con la que arrancan sus escenarios y sus entradas en `fallos`, con los textos del
// firmware. La lógica es la copia de `DosificadorCo2` de src/lib/api-estacion/co2.ts.

import { CO2_PELIGRO_PPM, CO2_PULSOS_SIN_SUBIDA, type DosificadorCo2 } from "../src/lib/api-estacion/co2";
import {
  CODIGO_CO2_PELIGROSO,
  CODIGO_SIN_EFECTO,
  CODIGO_SIN_SENSOR,
  MOTIVO_LECTURA_DUDOSA,
  MOTIVO_TOPE_DIARIO,
  type Consignas,
  type FalloSensor,
  type ParamCo2,
} from "../src/lib/api-estacion/tipos";

/**
 * Lo que sube el CO₂ por segundo con gas entrando: unos 6 ml/s (20 L/h) en una caja de 100 l. Con la
 * válvula clavada abierta, el ventilador no da abasto y la caja pasa de 2000 ppm.
 */
export const GAS_PPM_S = 60;

/** La caja de sus escenarios: la válvula y la luz con la que dosifica, 20 h al día para verla a casi cualquier hora. */
export const COMPOSICION_DE_CO2 = [
  { id: "luz", funcion: "luz", pin: 13 },
  { id: "valvula_co2", funcion: "co2", pin: 16 },
];
export const LUZ_DE_CO2 = { encender_min: 4 * 60, apagar_min: 0 };
export const CONSIGNA_CO2: Pick<Consignas["co2"], "maximo_ppm" | "minimo_ppm"> = { maximo_ppm: 1200, minimo_ppm: 900 };
export const CAUDAL_DE_CO2_L_H = 20;

export function fallosDeCo2(d: {
  id: string;
  uptime_s: number;
  co2: DosificadorCo2;
  param: ParamCo2;
  /** Hay CO₂ mínimo, de día o de noche. */
  activo: boolean;
  conSensor: boolean;
  autocalibracion: boolean;
}): FalloSensor[] {
  const { co2, param } = d;
  const fallos: FalloSensor[] = [];
  const anadir = (codigo: string, mensaje: string, desde_s: number) => fallos.push({ sensor: d.id, codigo, mensaje, desde_s });
  if (co2.peligro) {
    anadir(
      CODIGO_CO2_PELIGROSO,
      `El CO₂ de la caja ha pasado de ${CO2_PELIGRO_PPM} ppm: ventila la habitación y cierra la botella. El CO₂ es un gas asfixiante y no huele`,
      co2.peligroDesde_s,
    );
  }
  if (co2.causa) {
    anadir(
      CODIGO_SIN_EFECTO,
      co2.causa === "ilegible"
        ? "La placa no puede leer o guardar lo que lleva dosificado de CO₂ y, ante la duda, no abre la válvula: revisa la botella y quita el bloqueo"
        : `Se ha abierto la válvula ${CO2_PULSOS_SIN_SUBIDA} veces sin que suba el CO₂: la botella está vacía o cerrada, o el gas se escapa a la habitación. Ventílala, cierra la botella y revisa el tubo. No se abre hasta que quites el bloqueo`,
      co2.bloqueadaDesde_s,
    );
  }
  if (!d.activo) return fallos;
  if (co2.topeAlcanzado(param, d.uptime_s)) {
    anadir(
      MOTIVO_TOPE_DIARIO,
      `El CO₂ ha llegado a su tope de hoy (${param.max_dia_s} s de válvula abierta): no vuelve a abrirse hasta mañana`,
      Math.min(co2.fin_s, d.uptime_s),
    );
  }
  if (!d.conSensor) {
    anadir(CODIGO_SIN_SENSOR, "Para dosificar CO₂ hace falta el SCD4x: hasta entonces no se abre la válvula", 0);
  } else if (d.autocalibracion) {
    anadir(
      MOTIVO_LECTURA_DUDOSA,
      "La autocalibración del SCD4x está activada y con CO₂ añadido mide de menos: apágala en los ajustes. Hasta entonces no se abre la válvula",
      0,
    );
  }
  return fallos;
}

/** «la luz queda apagada, no se riega y no se dosifica CO₂», como `hora_a_fallos` del firmware. */
export function mensajeSinHora(luz: boolean, riego: boolean, co2: boolean): string {
  const partes = [luz ? "la luz queda apagada" : "", riego ? "no se riega" : "", co2 ? "no se dosifica CO₂" : ""].filter(Boolean);
  const que = partes.length > 1 ? `${partes.slice(0, -1).join(", ")} y ${partes.at(-1)}` : partes[0];
  return `La placa no tiene hora: ${que} hasta que la web se la ponga`;
}
