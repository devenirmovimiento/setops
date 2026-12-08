"use client";

import { useActionState } from "react";
import { probarNotificacion, type EstadoFormulario } from "../acciones";
import { MensajeResultado } from "./compartidos";
import { Boton } from "./boton";

/** Botón «Enviar notificación de prueba» y su resultado, canal por canal. */
export function PruebaAlertas({ hayCanales }: { hayCanales: boolean }) {
  const [resultado, accion, enviando] = useActionState<EstadoFormulario | null>(probarNotificacion, null);
  return (
    <div className="alta pila hueco-4">
      <form action={accion} className="fila">
        <Boton type="submit" disabled={enviando || !hayCanales} variante="secundario">
          {enviando ? "Enviando…" : "Enviar notificación de prueba"}
        </Boton>
      </form>
      <MensajeResultado resultado={resultado} enviando={enviando} />
    </div>
  );
}
