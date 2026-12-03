"use client";

import { useActionState } from "react";
import { probarNotificacion, type EstadoFormulario } from "../acciones";

/** Botón «Enviar notificación de prueba» y su resultado, canal por canal. */
export function PruebaAlertas({ hayCanales }: { hayCanales: boolean }) {
  const [resultado, accion, enviando] = useActionState<EstadoFormulario | null>(probarNotificacion, null);
  return (
    <div className="alta">
      <form action={accion} className="fila">
        <button type="submit" disabled={enviando || !hayCanales} className="secundario">
          {enviando ? "Enviando…" : "Enviar notificación de prueba"}
        </button>
      </form>
      {resultado ? (
        <p className={resultado.ok ? "aviso" : "error"} role="status">
          {resultado.mensaje}
        </p>
      ) : null}
    </div>
  );
}
