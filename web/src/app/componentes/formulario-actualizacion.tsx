"use client";

// «Firmware» de una estación, la parte sencilla: actualizar al firmware que la web tiene
// disponible con un clic (con la contraseña guardada, o escribiéndola una vez) y decidir si
// la web la recuerda y si actualiza la estación sola. El formulario de subir un archivo a
// mano (formulario-firmware.tsx) sigue aparte, para un binario que la web no tenga.

import { useActionState, useEffect, useState } from "react";
import {
  actualizarAlFirmwareDisponible,
  guardarPreferenciasOta,
  type EstadoAccionFirmware,
} from "../estaciones/[id]/acciones";
import { MensajeResultado } from "./compartidos";

function Esperando() {
  const [segundos, setSegundos] = useState(0);
  useEffect(() => {
    const t = setInterval(() => setSegundos((s) => s + 1), 1000);
    return () => clearInterval(t);
  }, []);
  return (
    <p role="status">
      Enviando el firmware y esperando a que la estación se reinicie y vuelva a responder ({segundos} s; suele tardar
      menos de un minuto). No cierres esta página ni cortes la alimentación de la caja.
    </p>
  );
}

/** Botón «Actualizar a X»: con la contraseña guardada es un clic; sin ella, se escribe y se puede recordar. */
export function FormularioActualizar({
  estacionId,
  version,
  tieneClave,
}: {
  estacionId: number;
  /** La versión a la que se actualiza. */
  version: string;
  tieneClave: boolean;
}) {
  const [resultado, accion, enviando] = useActionState<EstadoAccionFirmware | null, FormData>(
    actualizarAlFirmwareDisponible,
    null,
  );
  return (
    <form action={accion} className="formulario-firmware" data-formulario="actualizar" data-version={version}>
      <input type="hidden" name="estacion_id" value={estacionId} />
      {tieneClave ? null : (
        <>
          <div className="campo">
            <label htmlFor="actualizar-clave">Contraseña de actualización de la estación</label>
            <input
              id="actualizar-clave"
              name="clave"
              type="password"
              required
              minLength={8}
              maxLength={64}
              autoComplete="off"
              disabled={enviando}
            />
          </div>
          <label className="casilla">
            <input type="checkbox" name="recordar" value="si" defaultChecked />
            <span>Recordarla en la web, para que la próxima vez baste un clic</span>
          </label>
        </>
      )}
      <button type="submit" disabled={enviando}>
        {enviando ? "Actualizando…" : `Actualizar a la ${version}`}
      </button>
      {enviando ? <Esperando /> : null}
      <MensajeResultado resultado={resultado} />
    </form>
  );
}

/** Lo que la web recuerda de la estación para actualizarla: la contraseña y si lo hace sola. */
export function FormularioPreferenciasOta({
  estacionId,
  tieneClave,
  auto,
}: {
  estacionId: number;
  tieneClave: boolean;
  auto: boolean;
}) {
  const [resultado, accion, enviando] = useActionState<EstadoAccionFirmware | null, FormData>(guardarPreferenciasOta, null);
  return (
    <form action={accion} className="formulario-firmware" data-formulario="preferencias-ota">
      <input type="hidden" name="estacion_id" value={estacionId} />
      <div className="campo">
        <label htmlFor="ota-clave-guardada">
          {tieneClave ? "Cambiar la contraseña de actualización guardada" : "Contraseña de actualización de la estación"}
        </label>
        <input
          id="ota-clave-guardada"
          name="clave"
          type="password"
          required={!tieneClave}
          minLength={8}
          maxLength={64}
          autoComplete="off"
          disabled={enviando}
          placeholder={tieneClave ? "La web ya tiene una guardada" : undefined}
          aria-describedby="ota-clave-guardada-ayuda"
        />
        <small id="ota-clave-guardada-ayuda" className="ayuda">
          La que se puso en el portal de configuración de la caja. La web la guarda en su base de datos para no
          pedirla en cada actualización; no se enseña en ninguna página.
        </small>
      </div>
      <label className="casilla">
        <input type="checkbox" name="auto" value="si" defaultChecked={auto} />
        <span>
          Actualizar sola esta estación cuando haya un firmware nuevo (la caja deja de regular menos de un minuto
          mientras se actualiza; no lo hace si está en pausa o con una prueba en marcha)
        </span>
      </label>
      <div className="fila">
        <button type="submit" disabled={enviando}>
          {enviando ? "Guardando…" : "Guardar"}
        </button>
        {tieneClave ? (
          <button type="submit" name="orden" value="olvidar" className="secundario" disabled={enviando} formNoValidate>
            Olvidar la contraseña
          </button>
        ) : null}
      </div>
      <MensajeResultado resultado={resultado} />
    </form>
  );
}
