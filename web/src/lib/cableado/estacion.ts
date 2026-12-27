// La configuración de caja de una estación dada de alta, para «Partir de mi estación» en
// /referencia/cableado y para su «Armado» (/estaciones/<id>/composicion/armado): su composición y sus
// ajustes, de la misma caché de un minuto que la subsección «Placa y composición»
// (src/lib/ajustes-en-cache.ts), y las piezas que la web tiene apuntadas. Solo en el servidor.

import { ajustesDelPanel } from "@/lib/ajustes-en-cache";
import { leerPiezas } from "@/lib/composicion";
import { nombresSensoresDelBus } from "@/lib/equipo";
import type { Estacion } from "@/lib/estaciones";
import { recolector } from "@/lib/recolector";
import { configuracionDeEstacion, type ConfiguracionDeEstacion } from "./configurador";

export interface ArmadoDeEstacion {
  resultado: ConfiguracionDeEstacion | null;
  /** Por qué no se ha podido leer de la placa (no responde…), o `null`. */
  error: string | null;
}

export async function armadoDeEstacion(estacion: Estacion): Promise<ArmadoDeEstacion> {
  const { conexion } = await recolector().instantanea(estacion);
  const { ajustes, error, composicion } = await ajustesDelPanel(estacion, conexion);
  return {
    resultado: configuracionDeEstacion({
      ajustes,
      composicion: composicion ?? null,
      piezas: leerPiezas(estacion.id),
      modeloCo2: nombresSensoresDelBus(estacion.id).scd40.toLowerCase(),
    }),
    error,
  };
}
