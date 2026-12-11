"use client";

import { MINUTOS_DE_PAUSA } from "@/lib/api-estacion/pausa";
import type { Pausa } from "@/lib/api-estacion/tipos";
import { pausarCaja, type EstadoAccionPausa } from "../estaciones/[id]/acciones";
import { duracion } from "@/lib/duracion";
import { MensajeResultado } from "./compartidos";
import { Boton } from "./boton";
import { Aviso } from "./aviso";
import { useAccionFormulario } from "./usar-accion-formulario";

/**
 * Botones de la pausa de mantenimiento (`POST` y `DELETE /api/pausa`): 10, 20 o 30
 * minutos y «Reanudar». `pausa` es la del último estado leído de la estación.
 */
export function FormularioPausa({ estacionId, pausa }: { estacionId: number; pausa: Pausa }) {
  const [resultado, accion, enviando] = useAccionFormulario<EstadoAccionPausa>(pausarCaja);

  return (
    <form {...accion} className="formulario-pausa pila" data-pausa={pausa.activa ? "activa" : "no"}>
      <input type="hidden" name="estacion_id" value={estacionId} />
      {pausa.activa ? (
        <Aviso tono="aviso" como="p" className="nota-pausa">
          <strong>La caja está en pausa:</strong> atomizadores, ventilador y calentador apagados. Vuelve a regular
          sola en unos {duracion(pausa.restante_s)}.
        </Aviso>
      ) : null}
      <div className="fila" role="group" aria-label={pausa.activa ? "Alargar la pausa o reanudar" : "Duración de la pausa"}>
        {pausa.activa ? (
          <Boton type="submit" name="reanudar" value="1" disabled={enviando}>
            Reanudar
          </Boton>
        ) : null}
        {MINUTOS_DE_PAUSA.map((minutos) => (
          <Boton
            key={minutos}
            type="submit"
            name="minutos"
            value={minutos}
            variante={pausa.activa ? "secundario" : "primario"}
            // Pedir menos de lo que queda no la acorta: para eso está «Reanudar».
            disabled={enviando || (pausa.activa && minutos * 60 <= pausa.restante_s)}
          >
            {pausa.activa ? `Alargar a ${minutos} min` : `Pausar ${minutos} min`}
          </Boton>
        ))}
      </div>
      <MensajeResultado resultado={resultado} enviando={enviando} />
    </form>
  );
}
