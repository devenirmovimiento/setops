"use client";

import { useEffect, useState } from "react";
import { actualizarFirmwareEstacion, type EstadoAccionFirmware } from "../estaciones/[id]/acciones";
import { MensajeResultado } from "./compartidos";
import { Boton, BotonEnlace } from "./boton";
import { Campo } from "./campo";
import { useAccionFormulario } from "./usar-accion-formulario";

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
    <p>
      Enviando el firmware y esperando a que la estación se reinicie y vuelva a responder ({segundos} s; suele
      tardar menos de un minuto). No cierres esta página ni cortes la alimentación de la caja.
    </p>
  );
}

export function FormularioFirmware({ estacionId, maximoBytes }: { estacionId: number; maximoBytes: number }) {
  const [resultado, accion, enviando] = useAccionFormulario<EstadoAccionFirmware>(actualizarFirmwareEstacion);
  const [problema, setProblema] = useState<string | null>(null);

  return (
    <form {...accion} className="formulario-firmware">
      <input type="hidden" name="estacion_id" value={estacionId} />
      <Campo
        etiqueta="Archivo del firmware (.bin)"
        // role="alert": el problema se anuncia en cuanto se elige el archivo.
        error={problema ? <span role="alert">{problema}</span> : undefined}
      >
        <input
          id="firmware-archivo"
          name="firmware"
          type="file"
          accept=".bin,application/octet-stream"
          required
          disabled={enviando}
          onChange={async (e) => {
            const archivo = e.currentTarget.files?.[0];
            setProblema(archivo ? await problemaDelArchivo(archivo, maximoBytes) : null);
          }}
        />
      </Campo>
      <Campo
        etiqueta="Contraseña de actualización de la estación"
        ayuda="La que se puso en el portal de configuración de la caja. Se usa solo para este envío: la web no la guarda."
      >
        <input
          id="firmware-clave"
          name="clave"
          type="password"
          required
          minLength={8}
          maxLength={64}
          autoComplete="off"
          disabled={enviando}
        />
      </Campo>
      <div className="fila">
        <Boton type="submit" disabled={enviando || problema !== null}>
          {enviando ? "Actualizando…" : "Actualizar el firmware"}
        </Boton>
      </div>
      <MensajeResultado resultado={resultado} enviando={enviando} esperando={<Esperando />}>
        {resultado?.registro ? (
          <p>
            <BotonEnlace href={resultado.registro} variante="secundario" data-registro-errores>
              Preparar el registro de errores
            </BotonEnlace>
          </p>
        ) : null}
      </MensajeResultado>
    </form>
  );
}
