// Qué secciones del panel tiene una estación: las mismas condiciones con las que su componente
// no pinta nada. Sin React: la usan el panel (src/app/estaciones/[id]/panel.tsx) y el buscador
// (src/lib/busqueda.ts), que así no ofrece «Token» ni «Luz, aire y bomba» donde no están.

import { IDS_SONDAS_AGUA } from "./api-estacion/agua";
import { IDS_SONDAS_SUELO } from "./api-estacion/suelo";
import { salidasInstaladas } from "./api-estacion/salidas";
import { CAPACIDADES, type EstadoEstacion } from "./api-estacion/tipos";
import { pideToken, tieneCapacidad, type Estacion } from "./estaciones";
import type { IdSeccionEstacion } from "./secciones-estacion";

export type SeccionesPresentes = Partial<Record<IdSeccionEstacion, boolean>>;

/**
 * Las secciones que esta estación no tiene, a `false` (lo que no se nombra, está; lo lee
 * `seccionesDe`). `capacidades` null = aún sin leer (alta anterior). `conCultivo`: tiene un
 * cultivo en curso (la sección «Anotar»). `estado`: el último leído, que dice si lleva sondas de suelo o del agua, bomba de riego, válvula de CO₂ y luces.
 */
export function seccionesPresentes(
  estacion: Pick<Estacion, "capacidades" | "auth" | "tiene_token" | "tiene_camara">,
  conCultivo: boolean,
  estado: Pick<EstadoEstacion, "sensores" | "riego" | "co2" | "actuadores"> | null = null,
): SeccionesPresentes {
  return {
    pausa: tieneCapacidad(estacion, CAPACIDADES.pausa),
    servicio: estacion.capacidades !== null,
    camara: estacion.tiene_camara === true,
    anotar: conCultivo,
    riego: estado?.riego !== undefined,
    co2: estado?.co2 !== undefined,
    suelo: IDS_SONDAS_SUELO.some((id) => estado?.sensores[id] !== undefined),
    agua: IDS_SONDAS_AGUA.some((id) => estado?.sensores[id] !== undefined),
    lamparas: estado !== null && salidasInstaladas(estado).some((s) => s.funcion === "luz"),
    token: pideToken(estacion) || estacion.tiene_token,
    arranques: tieneCapacidad(estacion, CAPACIDADES.registro),
    funciones: [CAPACIDADES.luz, CAPACIDADES.recirculacion, CAPACIDADES.rellenado, CAPACIDADES.riego, CAPACIDADES.secado, CAPACIDADES.frio, CAPACIDADES.co2].some((x) => tieneCapacidad(estacion, x)),
  };
}
