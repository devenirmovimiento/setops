// `InsigniaManual`, la etiqueta que recuerda en cabeceras y tarjetas que algo está a mano
// (`PUT /api/manual`, firmware 0.22.0). El modo de cada salida se cambia en su menú
// (`MenuSalida`): se toca su nombre en «Ahora» o en «Placa y composición».

import { resumenManual, salidasEnManual } from "@/lib/api-estacion/manual";
import { lucesEnManual, resumenLuzEnManual } from "@/lib/api-estacion/luces-a-mano";
import type { EstadoEstacion } from "@/lib/api-estacion/tipos";
import { Chip } from "./chip";

/**
 * Etiqueta «Manual» para cabeceras y tarjetas: alguna salida está encendida o apagada a mano y
 * no vuelve sola a automático. Lleva en el `title` y para el lector cuáles. Sin ninguna, nada.
 */
export function InsigniaManual({ estado }: { estado: Pick<EstadoEstacion, "manual" | "luces_a_mano"> | null | undefined }) {
  const salidas = salidasEnManual(estado);
  const luces = lucesEnManual(estado);
  if (salidas.length === 0 && luces.length === 0) return null;
  // Una luz a mano vuelve sola a su horario: se dice, pero no es un aviso.
  const encendida = salidas.some((s) => s.modo === "encendido");
  const resumen = [resumenManual(salidas), ...luces.map(resumenLuzEnManual)].filter(Boolean).join(", ");
  return (
    <Chip tono={encendida ? "aviso" : "info"} data-insignia-manual={encendida ? "encendido" : "apagado"}>
      <span title={resumen}>
        Manual
        <span className="solo-lector">{`: ${resumen}`}</span>
      </span>
    </Chip>
  );
}
