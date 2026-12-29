"use client";

// «Firmware» de una estación, la parte sencilla: actualizar al firmware que la web tiene
// disponible con un clic (con la contraseña guardada, o escribiéndola una vez) y decidir si
// la web la recuerda y si actualiza la estación sola. El formulario de subir un archivo a
// mano (formulario-firmware.tsx) sigue aparte, para un binario que la web no tenga.

import { useEffect, useState } from "react";
import {
  actualizarAlFirmwareDisponible,
  guardarPreferenciasOta,
  type EstadoAccionFirmware,
} from "../estaciones/[id]/acciones";
import { MensajeResultado } from "./compartidos";
import { Boton } from "./boton";
import { Campo, CampoCasilla } from "./campo";
import { useAccionFormulario } from "./usar-accion-formulario";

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
  otraVez = false,
}: {
  estacionId: number;
  /** La versión a la que se actualiza. */
  version: string;
  tieneClave: boolean;
  /** Esa versión ya falló en la caja: es una opción secundaria. */
  otraVez?: boolean;
}) {
  const [resultado, accion, enviando] = useAccionFormulario<EstadoAccionFirmware>(actualizarAlFirmwareDisponible);
  return (
    <form {...accion} className="formulario-firmware" data-formulario="actualizar" data-version={version}>
      <input type="hidden" name="estacion_id" value={estacionId} />
      {tieneClave ? null : (
        <>
          <Campo etiqueta="Contraseña de actualización de la estación">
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
          </Campo>
          <CampoCasilla etiqueta="Recordarla en la web, para que la próxima vez baste un clic">
            <input type="checkbox" name="recordar" value="si" defaultChecked />
          </CampoCasilla>
        </>
      )}
      {otraVez ? (
        <div className="fila">
          <Boton type="submit" variante="secundario" disabled={enviando}>
            {enviando ? "Actualizando…" : "Intentarlo otra vez"}
          </Boton>
        </div>
      ) : (
        <Boton type="submit" disabled={enviando}>
          {enviando ? "Actualizando…" : `Actualizar a la ${version}`}
        </Boton>
      )}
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
  const [resultado, accion, enviando] = useAccionFormulario<EstadoAccionFirmware>(guardarPreferenciasOta);
  return (
    <form {...accion} className="formulario-firmware" data-formulario="preferencias-ota">
      <input type="hidden" name="estacion_id" value={estacionId} />
      <Campo
        etiqueta={tieneClave ? "Cambiar la contraseña de actualización guardada" : "Contraseña de actualización de la estación"}
        ayuda={
          <>
            La del portal de configuración de la caja. La web la guarda y no la enseña en ninguna página.
          </>
        }
      >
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
        />
      </Campo>
      <CampoCasilla etiqueta="Actualizar sola esta estación cuando haya un firmware nuevo (nunca en pausa ni con una prueba en marcha)">
        <input type="checkbox" name="auto" value="si" defaultChecked={auto} />
      </CampoCasilla>
      <div className="fila">
        <Boton type="submit" disabled={enviando}>
          {enviando ? "Guardando…" : "Guardar"}
        </Boton>
        {tieneClave ? (
          <Boton type="submit" name="orden" value="olvidar" variante="secundario" disabled={enviando} formNoValidate>
            Olvidar la contraseña
          </Boton>
        ) : null}
      </div>
      <MensajeResultado resultado={resultado} />
    </form>
  );
}
