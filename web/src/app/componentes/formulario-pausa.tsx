"use client";

import { useActionState } from "react";
import { MINUTOS_DE_PAUSA } from "@/lib/api-estacion/pausa";
import type { Pausa } from "@/lib/api-estacion/tipos";
import { pausarCaja, type EstadoAccionPausa } from "../estaciones/[id]/acciones";
import { duracion } from "./tarjeta-estado";

/**
 * Botones de la pausa de mantenimiento (`POST` y `DELETE /api/pausa`): 10, 20 o 30
 * minutos y «Reanudar». `pausa` es la del último estado leído de la estación.
 */
export function FormularioPausa({ estacionId, pausa }: { estacionId: number; pausa: Pausa }) {
  const [resultado, accion, enviando] = useActionState<EstadoAccionPausa | null, FormData>(pausarCaja, null);

  return (
    <form action={accion} className="formulario-pausa" data-pausa={pausa.activa ? "activa" : "no"}>
      <input type="hidden" name="estacion_id" value={estacionId} />
      {pausa.activa ? (
        <p className="nota-pausa">
          <strong>La caja está en pausa:</strong> atomizadores, ventilador y calentador apagados. Vuelve a regular
          sola en unos {duracion(pausa.restante_s)}.
        </p>
      ) : null}
      <div className="fila" role="group" aria-label={pausa.activa ? "Alargar la pausa o reanudar" : "Duración de la pausa"}>
        {pausa.activa ? (
          <button type="submit" name="reanudar" value="1" disabled={enviando}>
            Reanudar
          </button>
        ) : null}
        {MINUTOS_DE_PAUSA.map((minutos) => (
          <button
            key={minutos}
            type="submit"
            name="minutos"
            value={minutos}
            className={pausa.activa ? "secundario" : undefined}
            // Pedir menos de lo que queda no la acorta: para eso está «Reanudar».
            disabled={enviando || (pausa.activa && minutos * 60 <= pausa.restante_s)}
          >
            {pausa.activa ? `Alargar a ${minutos} min` : `Pausar ${minutos} min`}
          </button>
        ))}
      </div>
      {/* Región estable: el resultado se anuncia al llegar. */}
      <div role="status">
        {resultado && !enviando ? (
          <p className={`resultado ${resultado.ok ? "ok" : "mal"}`}>{resultado.mensaje}</p>
        ) : null}
      </div>
    </form>
  );
}
