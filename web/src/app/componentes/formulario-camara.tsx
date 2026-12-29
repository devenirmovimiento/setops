"use client";

import { LUZ_A_MANO_BRILLO } from "@/lib/api-estacion/luces-a-mano";
import { PERIODOS_CAPTURA, textoHora, textoPeriodo } from "@/lib/camara-horario";
import { guardarCamaraDeEstacion, type EstadoAccionCamara } from "../acciones-camara";
import { Aviso } from "./aviso";
import { Boton } from "./boton";
import { Campo } from "./campo";
import { MensajeResultado } from "./compartidos";
import { useAccionFormulario } from "./usar-accion-formulario";

/** Una luz que se puede encender para la foto. */
export interface LuzParaFoto {
  id: string;
  nombre: string;
  /** Se regula por PWM. Falta si no se sabe. */
  regulable?: boolean;
}

/** Conectar la cámara de una caja y programar sus fotos (Configuración › Cámara). */
export function FormularioCamara({
  estacionId,
  url,
  periodo_min,
  desde_min,
  hasta_min,
  zona,
  luces,
  luz,
}: {
  estacionId: number;
  url: string | null;
  periodo_min: number | null;
  desde_min: number;
  hasta_min: number | null;
  zona: string;
  /** Las luces de la caja; sin ninguna no se ofrece. */
  luces: readonly LuzParaFoto[];
  /** La elegida, o `null`. */
  luz: { id: string; brillo_pct: number } | null;
}) {
  const [resultado, accion, enviando] = useAccionFormulario<EstadoAccionCamara>(guardarCamaraDeEstacion);
  const errorDe = (campo: string) => resultado?.errores.find((e) => e.campo === campo)?.mensaje;
  // Tras guardar, los campos enseñan lo que ha quedado.
  const marca = `${url ?? ""}-${periodo_min}-${desde_min}-${hasta_min}-${luz?.id ?? ""}-${luz?.brillo_pct ?? ""}`;
  const conBrillo = luces.some((l) => l.regulable !== false);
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
      {luces.length > 0 ? (
        <>
          <Campo
            etiqueta="Encender una luz para la foto"
            error={errorDe("luz")}
            ayuda="Se enciende unos segundos en cada foto, sola o a mano, y vuelve a su horario. De noche puede alterar el fotoperiodo de las plantas: limita las horas de las fotos automáticas."
          >
            <select name="luz" defaultValue={luz?.id ?? ""}>
              <option value="">Ninguna</option>
              {luces.map((l) => (
                <option key={l.id} value={l.id}>
                  {l.nombre}
                </option>
              ))}
            </select>
          </Campo>
          {conBrillo ? (
            <Campo
              etiqueta="Brillo para la foto"
              unidad="%"
              error={errorDe("luz_brillo_pct")}
              ayuda={luces.every((l) => l.regulable) ? undefined : "Solo en las que se regulan."}
            >
              <input
                name="luz_brillo_pct"
                type="number"
                inputMode="numeric"
                min={LUZ_A_MANO_BRILLO[0]}
                max={LUZ_A_MANO_BRILLO[1]}
                step={1}
                defaultValue={luz?.brillo_pct ?? LUZ_A_MANO_BRILLO[1]}
              />
            </Campo>
          ) : null}
        </>
      ) : null}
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
