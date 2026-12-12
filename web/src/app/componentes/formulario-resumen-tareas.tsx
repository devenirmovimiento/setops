"use client";

// La hora del resumen de la mañana (src/lib/resumen-tareas.ts) en /sistema, «Alertas»:
// un desplegable con las 24 horas y «Sin resumen». Funciona sin JavaScript. La clave sigue
// siendo `resumen_tareas_hora`: empezó siendo solo de tareas.

import { guardarResumenTareas, type EstadoFormulario } from "../acciones";
import { MensajeResultado } from "./compartidos";
import { Boton } from "@/app/componentes/boton";
import { Campo } from "@/app/componentes/campo";
import { useAccionFormulario } from "./usar-accion-formulario";

const HORAS = Array.from({ length: 24 }, (_, h) => h);

export function FormularioResumenTareas({ hora, hayCanales }: { hora: number | null; hayCanales: boolean }) {
  const [resultado, accion, enviando] = useAccionFormulario<EstadoFormulario>(guardarResumenTareas);
  return (
    <form {...accion} className="formulario-mantenimiento" data-formulario-resumen-tareas>
      <Campo
        etiqueta="Resumen de la mañana"
        ayuda={
          <>
            Una vez al día, por los mismos canales que las alertas: las tareas vencidas y las de hoy, los cambios de fase de los próximos días, las cajas que han estado fuera de consigna, los depósitos agotados o para dos días o menos y las oleadas que ya pueden llegar o se retrasan; las alertas activas, solo contadas. Solo sale si hay algo de eso.
            {hayCanales ? "" : " Ahora no hay ningún canal configurado: no saldrá hasta que lo haya."}
          </>
        }
        accion={
          <Boton type="submit" variante="secundario" disabled={enviando}>
            {enviando ? "Guardando…" : "Guardar"}
          </Boton>
        }
      >
        <select id="resumen-tareas-hora" name="hora" defaultValue={hora === null ? "" : String(hora)}>
          <option value="">Sin resumen</option>
          {HORAS.map((h) => (
            <option key={h} value={h}>
              Cada día a las {String(h).padStart(2, "0")}:00
            </option>
          ))}
        </select>
      </Campo>
      <MensajeResultado resultado={resultado} enviando={enviando} />
    </form>
  );
}
