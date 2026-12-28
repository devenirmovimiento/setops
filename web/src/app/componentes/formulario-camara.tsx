"use client";

import { PERIODOS_CAPTURA, textoHora, textoPeriodo } from "@/lib/camara-horario";
import { guardarCamaraDeEstacion, type EstadoAccionCamara } from "../acciones-camara";
import { Aviso } from "./aviso";
import { Boton } from "./boton";
import { Campo } from "./campo";
import { MensajeResultado } from "./compartidos";
import { useAccionFormulario } from "./usar-accion-formulario";

/** Conectar la cámara de una caja y programar sus fotos (Configuración › Cámara). */
export function FormularioCamara({
  estacionId,
  url,
  periodo_min,
  desde_min,
  hasta_min,
  zona,
}: {
  estacionId: number;
  url: string | null;
  periodo_min: number | null;
  desde_min: number;
  hasta_min: number | null;
  zona: string;
}) {
  const [resultado, accion, enviando] = useAccionFormulario<EstadoAccionCamara>(guardarCamaraDeEstacion);
  const errorDe = (campo: string) => resultado?.errores.find((e) => e.campo === campo)?.mensaje;
  // Tras guardar, los campos enseñan lo que ha quedado.
  const marca = `${url ?? ""}-${periodo_min}-${desde_min}-${hasta_min}`;
  return (
    <form {...accion} className="formulario-camara" data-formulario="camara" key={marca}>
      <input type="hidden" name="estacion_id" value={estacionId} />
      <Campo
        etiqueta="Dirección de la foto"
        error={errorDe("url")}
        ayuda="La que devuelve una foto, no la del vídeo. Vacía, la caja no tiene cámara."
      >
        <input
          name="url"
          type="text"
          inputMode="url"
          defaultValue={url ?? ""}
          placeholder="http://192.168.1.50:8095/snapshot"
          autoComplete="off"
          autoCapitalize="none"
          spellCheck={false}
        />
      </Campo>
      <Campo
        etiqueta="Fotos automáticas"
        error={errorDe("periodo")}
        ayuda="Con ellas se arma el timelapse del cultivo. Solo se hacen con un cultivo en la caja."
      >
        <select name="periodo" defaultValue={periodo_min ?? ""}>
          <option value="">No hacer fotos solas</option>
          {PERIODOS_CAPTURA.map((p) => (
            <option key={p} value={p}>
              {textoPeriodo(p).replace(/^./, (c) => c.toUpperCase())}
            </option>
          ))}
        </select>
      </Campo>
      <div className="campos">
        <Campo etiqueta="Hora de la primera" error={errorDe("desde")} ayuda={`Hora de ${zona}. Las demás se cuentan desde ella.`}>
          <input name="desde" type="time" defaultValue={textoHora(desde_min)} />
        </Campo>
        <Campo etiqueta="Hasta las (opcional)" error={errorDe("hasta")} ayuda="Vacía, todo el día. Úsala si por la noche la caja está a oscuras.">
          <input name="hasta" type="time" defaultValue={hasta_min === null ? "" : textoHora(hasta_min)} />
        </Campo>
      </div>
      <p className="fila hueco-2">
        <Boton type="submit" disabled={enviando}>
          {enviando ? "Guardando y probando…" : "Guardar la cámara"}
        </Boton>
      </p>
      <MensajeResultado resultado={resultado} enviando={enviando}>
        {resultado?.aviso ? (
          <Aviso tono="aviso" como="p">
            {resultado.aviso}
          </Aviso>
        ) : null}
      </MensajeResultado>
    </form>
  );
}
