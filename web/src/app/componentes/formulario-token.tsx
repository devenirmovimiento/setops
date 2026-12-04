"use client";

import { useActionState } from "react";
import { guardarTokenEstacion, type EstadoAccionToken } from "../estaciones/[id]/acciones";
import { MensajeResultado } from "./compartidos";

/**
 * Token que la estación pide en las escrituras (`auth: "token"`). El guardado no llega
 * nunca al navegador: aquí solo se sabe si lo hay.
 */
export function FormularioToken({
  estacionId,
  tieneToken,
  loPide,
}: {
  estacionId: number;
  tieneToken: boolean;
  loPide: boolean;
}) {
  const [resultado, accion, enviando] = useActionState<EstadoAccionToken | null, FormData>(
    guardarTokenEstacion,
    null,
  );

  return (
    <form action={accion} className="formulario-token" data-tiene-token={tieneToken ? "si" : "no"}>
      <input type="hidden" name="estacion_id" value={estacionId} />
      <div className="campo">
        <label htmlFor="token-estacion">{tieneToken ? "Cambiar el token guardado" : "Token de la estación"}</label>
        <input
          id="token-estacion"
          name="token"
          type="password"
          minLength={8}
          maxLength={64}
          autoComplete="off"
          disabled={enviando}
          aria-describedby="token-estacion-ayuda"
        />
        <small id="token-estacion-ayuda" className="ayuda">
          Es la contraseña de actualización que se puso en el portal de configuración de la caja. La web la guarda
          en su base de datos para mandarla con cada cambio; por la red local viaja sin cifrar.
        </small>
      </div>
      <div className="fila">
        <button type="submit" disabled={enviando}>
          {enviando ? "Comprobando…" : "Guardar el token"}
        </button>
        {tieneToken ? (
          <button type="submit" name="quitar" value="1" className="secundario" disabled={enviando} formNoValidate>
            Quitar el token guardado
          </button>
        ) : null}
      </div>
      {/* Sin token guardado en una estación que lo pide, se dice en el mismo sitio que el resultado. */}
      <MensajeResultado
        resultado={
          resultado ??
          (loPide && !tieneToken
            ? {
                ok: false,
                mensaje:
                  "Esta estación pide un token para aceptar cambios y la web no tiene ninguno guardado: hasta que lo escribas aquí no podrá cambiar sus consignas ni sus ajustes, ni calibrar el CO₂, ni pausarla.",
              }
            : null)
        }
        enviando={enviando}
      />
    </form>
  );
}
