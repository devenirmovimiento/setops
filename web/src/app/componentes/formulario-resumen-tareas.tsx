"use client";

// La hora del resumen diario de tareas (src/lib/resumen-tareas.ts) en /sistema, «Alertas»:
// un desplegable con las 24 horas y «Sin resumen». Funciona sin JavaScript.

import { useActionState } from "react";
import { guardarResumenTareas, type EstadoFormulario } from "../acciones";
import { MensajeResultado } from "./compartidos";

const HORAS = Array.from({ length: 24 }, (_, h) => h);

export function FormularioResumenTareas({ hora, hayCanales }: { hora: number | null; hayCanales: boolean }) {
  const [resultado, accion, enviando] = useActionState<EstadoFormulario | null, FormData>(guardarResumenTareas, null);
  return (
    <form action={accion} className="formulario-mantenimiento" data-formulario-resumen-tareas>
      <div className="campo">
        <label htmlFor="resumen-tareas-hora">Resumen diario de tareas</label>
        <div className="fila">
          <select id="resumen-tareas-hora" name="hora" defaultValue={hora === null ? "" : String(hora)} aria-describedby="resumen-tareas-ayuda">
            <option value="">Sin resumen</option>
            {HORAS.map((h) => (
              <option key={h} value={h}>
                Cada día a las {String(h).padStart(2, "0")}:00
              </option>
            ))}
          </select>
          <button type="submit" className="secundario" disabled={enviando}>
            {enviando ? "Guardando…" : "Guardar"}
          </button>
        </div>
        <small id="resumen-tareas-ayuda" className="ayuda">
          Las tareas vencidas y las de hoy, una vez al día y solo si hay alguna, por los mismos canales que las alertas.
          {hayCanales ? "" : " Ahora no hay ningún canal configurado: no saldrá hasta que lo haya."}
        </small>
      </div>
      <MensajeResultado resultado={resultado} enviando={enviando} />
    </form>
  );
}
