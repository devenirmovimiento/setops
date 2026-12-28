"use client";

import { ALTOS_TIMELAPSE, ALTO_POR_DEFECTO, FPS_POR_DEFECTO, FPS_TIMELAPSE } from "@/lib/timelapse-opciones";
import { crearTimelapse, type EstadoAccionCamara } from "../acciones-camara";
import { Boton } from "./boton";
import { Campo } from "./campo";
import { MensajeResultado } from "./compartidos";
import { useAccionFormulario } from "./usar-accion-formulario";

const NOMBRE_ALTO: Record<(typeof ALTOS_TIMELAPSE)[number], string> = { 720: "720p, ligero", 1080: "1080p", 2160: "4K, el que más tarda" };

/** Crear el vídeo de un cultivo con sus fotos automáticas. `fotos`: cuántas lleva. */
export function FormularioTimelapse({ cultivoId, fotos }: { cultivoId: number; fotos: number }) {
  const [resultado, accion, enviando] = useAccionFormulario<EstadoAccionCamara>(crearTimelapse);
  const dura = (fps: number) => (fotos / fps).toLocaleString("es-ES", { maximumFractionDigits: fotos / fps < 10 ? 1 : 0 });
  return (
    <form {...accion} className="formulario-camara" data-formulario="timelapse">
      <input type="hidden" name="cultivo" value={cultivoId} />
      <div className="campos">
        <Campo etiqueta="Fotos por segundo">
          <select name="fps" defaultValue={FPS_POR_DEFECTO}>
            {FPS_TIMELAPSE.map((f) => (
              <option key={f} value={f}>
                {f} por segundo · {dura(f)} s
              </option>
            ))}
          </select>
        </Campo>
        <Campo etiqueta="Tamaño">
          <select name="alto" defaultValue={ALTO_POR_DEFECTO}>
            {ALTOS_TIMELAPSE.map((a) => (
              <option key={a} value={a}>
                {NOMBRE_ALTO[a]}
              </option>
            ))}
          </select>
        </Campo>
      </div>
      <p className="fila hueco-2">
        <Boton type="submit" disabled={enviando}>
          {enviando ? "Pidiéndolo…" : "Crear el timelapse"}
        </Boton>
      </p>
      <MensajeResultado resultado={resultado} enviando={enviando} />
    </form>
  );
}
