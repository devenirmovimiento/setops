"use client";

import { useActionState, useEffect, useState } from "react";
import { actualizarFirmwareEstacion, type EstadoAccionFirmware } from "../estaciones/[id]/acciones";

/** Comprobación en el navegador, para no subir a la web algo que la estación no aceptará. */
async function problemaDelArchivo(archivo: File, maximo: number): Promise<string | null> {
  if (archivo.size === 0) return "El archivo está vacío.";
  if (archivo.size > maximo) {
    return `Ocupa ${archivo.size.toLocaleString("es-ES")} bytes y en la estación caben como mucho ${maximo.toLocaleString("es-ES")}.`;
  }
  const primero = new Uint8Array(await archivo.slice(0, 1).arrayBuffer())[0];
  if (primero !== 0xe9) {
    return "No parece un firmware de ESP32 (no empieza por el byte 0xE9). Usa setops-firmware-X.Y.Z.bin, no firmware-completo.bin.";
  }
  return null;
}

function Esperando() {
  const [segundos, setSegundos] = useState(0);
  useEffect(() => {
    const t = setInterval(() => setSegundos((s) => s + 1), 1000);
    return () => clearInterval(t);
  }, []);
  return (
    <p className="aviso">
      Enviando el firmware y esperando a que la estación se reinicie y vuelva a responder ({segundos} s; suele
      tardar menos de un minuto). No cierres esta página ni cortes la alimentación de la caja.
    </p>
  );
}

export function FormularioFirmware({ estacionId, maximoBytes }: { estacionId: number; maximoBytes: number }) {
  const [resultado, accion, enviando] = useActionState<EstadoAccionFirmware | null, FormData>(
    actualizarFirmwareEstacion,
    null,
  );
  const [problema, setProblema] = useState<string | null>(null);

  return (
    <form action={accion} className="formulario-firmware">
      <input type="hidden" name="estacion_id" value={estacionId} />
      <div className="campo">
        <label htmlFor="firmware-archivo">Archivo del firmware (.bin)</label>
        <input
          id="firmware-archivo"
          name="firmware"
          type="file"
          accept=".bin,application/octet-stream"
          required
          disabled={enviando}
          aria-invalid={problema ? true : undefined}
          aria-describedby={problema ? "firmware-problema" : undefined}
          onChange={async (e) => {
            const archivo = e.currentTarget.files?.[0];
            setProblema(archivo ? await problemaDelArchivo(archivo, maximoBytes) : null);
          }}
        />
        {problema ? (
          <p className="error" id="firmware-problema" role="alert">
            {problema}
          </p>
        ) : null}
      </div>
      <div className="campo">
        <label htmlFor="firmware-clave">Contraseña de actualización de la estación</label>
        <input
          id="firmware-clave"
          name="clave"
          type="password"
          required
          minLength={8}
          maxLength={64}
          autoComplete="off"
          disabled={enviando}
          aria-describedby="firmware-clave-ayuda"
        />
        <small id="firmware-clave-ayuda" className="ayuda">
          La que se puso en el portal de configuración de la caja. Se usa solo para este envío: la web no la guarda.
        </small>
      </div>
      <div className="fila">
        <button type="submit" disabled={enviando || problema !== null}>
          {enviando ? "Actualizando…" : "Actualizar el firmware"}
        </button>
      </div>
      {/* Región estable: el progreso y el resultado se anuncian al llegar. */}
      <div role="status">
        {enviando ? (
          <Esperando />
        ) : resultado ? (
          <p className={`resultado ${resultado.ok ? "ok" : "mal"}`}>{resultado.mensaje}</p>
        ) : null}
      </div>
    </form>
  );
}
