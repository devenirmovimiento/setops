"use client";

import { REGLAS_CLAVE } from "@/lib/api-estacion/clave";
import { cambiarClaveCaja, type EstadoAccionClave } from "../estaciones/[id]/acciones";
import { MensajeResultado } from "./compartidos";
import { Boton } from "./boton";
import { Campo, CampoCasilla } from "./campo";
import { useAccionFormulario } from "./usar-accion-formulario";

/**
 * «Cambiar la contraseña» de la caja (`PUT /api/clave`): la actual, la nueva y repetirla. La
 * que la web tiene guardada no llega nunca al navegador: aquí solo se sabe si la hay, y con el
 * campo de la actual vacío la pone el servidor. Los errores de la caja salen en su campo.
 */
export function FormularioClave({
  estacionId,
  guardada,
}: {
  estacionId: number;
  /** La web tiene guardada la contraseña de esta estación. */
  guardada: boolean;
}) {
  const [resultado, accion, enviando] = useAccionFormulario<EstadoAccionClave>(cambiarClaveCaja);
  const errores = (!enviando && resultado?.errores) || {};

  return (
    <form {...accion} className="formulario-clave" data-formulario="cambiar-clave" data-guardada={guardada ? "si" : "no"}>
      <input type="hidden" name="estacion_id" value={estacionId} />
      <Campo
        etiqueta="Contraseña actual"
        error={errores.actual}
        ayuda={
          guardada
            ? "La web la tiene guardada: deja el campo vacío para usarla, o escribe otra si la has cambiado en el portal."
            : "La que se puso en el portal de configuración de la caja."
        }
      >
        {/* `off` y no `current-password`: no es la contraseña de esta web, que es la que ofrecería el navegador. */}
        <input
          id="clave-actual"
          name="actual"
          type="password"
          required={!guardada}
          minLength={8}
          maxLength={64}
          autoComplete="off"
          disabled={enviando}
          placeholder={guardada ? "La que guarda la web" : undefined}
        />
      </Campo>
      <Campo etiqueta="Contraseña nueva" error={errores.nueva} ayuda={REGLAS_CLAVE}>
        <input
          id="clave-nueva"
          name="nueva"
          type="password"
          required
          minLength={8}
          maxLength={64}
          autoComplete="new-password"
          disabled={enviando}
        />
      </Campo>
      <Campo etiqueta="Repite la contraseña nueva" error={errores.repetir}>
        <input
          id="clave-repetir"
          name="repetir"
          type="password"
          required
          minLength={8}
          maxLength={64}
          autoComplete="new-password"
          disabled={enviando}
        />
      </Campo>
      {guardada ? null : (
        <CampoCasilla etiqueta="Recordar la nueva en la web, para actualizar, probar salidas y usar el modo manual sin escribirla">
          <input type="checkbox" name="recordar" value="si" defaultChecked />
        </CampoCasilla>
      )}
      <div className="fila">
        <Boton type="submit" disabled={enviando}>
          {enviando ? "Cambiando…" : "Cambiar la contraseña"}
        </Boton>
      </div>
      <MensajeResultado resultado={resultado ? { ok: resultado.ok, mensaje: resultado.mensaje } : null} enviando={enviando} />
    </form>
  );
}
