"use client";

import { useActionState, useState } from "react";
import { cambiarServicio, type EstadoAccionServicio } from "../estaciones/[id]/acciones";

/**
 * Interruptor «En servicio / Fuera de servicio» (`PUT /api/servicio`). En dos pasos: el
 * primer botón solo enseña lo que va a pasar y pide confirmación; el cambio lo envía el
 * segundo. `fuera` es lo que dice el último estado leído de la estación.
 */
export function FormularioServicio({ estacionId, fuera }: { estacionId: number; fuera: boolean }) {
  const [resultado, accion, enviando] = useActionState<EstadoAccionServicio | null, FormData>(cambiarServicio, null);
  const [confirmando, setConfirmando] = useState(false);

  return (
    <form
      action={(datos) => {
        setConfirmando(false);
        accion(datos);
      }}
      className="formulario-servicio"
      data-servicio={fuera ? "fuera" : "en-servicio"}
    >
      <input type="hidden" name="estacion_id" value={estacionId} />
      <input type="hidden" name="fuera" value={fuera ? "0" : "1"} />
      <p className={fuera ? "estado-servicio fuera" : "estado-servicio"} data-estado-servicio>
        Estado: <strong>{fuera ? "Fuera de servicio" : "En servicio"}</strong>
        {fuera
          ? " · no nebuliza, no ventila y no calienta; los sensores siguen midiendo."
          : " · regula con sus consignas."}
      </p>
      {confirmando ? (
        <div className="confirmacion" role="group" aria-labelledby="servicio-confirmar">
          <p id="servicio-confirmar">
            {fuera ? (
              <>
                <strong>¿Volver a ponerla en servicio?</strong> La caja volverá a nebulizar, ventilar y calentar según
                sus consignas, empezando por una renovación de aire. Comprueba antes que tiene agua y que la tapa está
                cerrada.
              </>
            ) : (
              <>
                <strong>¿Poner la caja fuera de servicio?</strong> Se apagan los atomizadores, el ventilador y el
                calentador y la caja deja de regular hasta que la reactives, aunque se reinicie o se actualice. No lo
                hagas con un cultivo dentro.
              </>
            )}
          </p>
          <div className="fila">
            <button type="submit" disabled={enviando} data-confirmar-servicio>
              {fuera ? "Sí, poner en servicio" : "Sí, poner fuera de servicio"}
            </button>
            <button type="button" className="secundario" onClick={() => setConfirmando(false)}>
              Cancelar
            </button>
          </div>
        </div>
      ) : (
        <div className="fila">
          <button
            type="button"
            className={fuera ? undefined : "secundario"}
            disabled={enviando}
            onClick={() => setConfirmando(true)}
            data-cambiar-servicio
          >
            {enviando ? "Cambiando…" : fuera ? "Poner en servicio…" : "Poner fuera de servicio…"}
          </button>
        </div>
      )}
      {/* Región estable: el resultado se anuncia al llegar. */}
      <div role="status">
        {resultado && !enviando && !confirmando ? (
          <p className={`resultado ${resultado.ok ? "ok" : "mal"}`}>{resultado.mensaje}</p>
        ) : null}
      </div>
    </form>
  );
}
